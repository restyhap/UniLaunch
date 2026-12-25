//! 四指捏合手势的纯状态机。
//!
//! 输入是来自触控板桥接层的「已落下手指」归一化坐标帧，输出只有
//! `PinchIn` / `PinchOut` 两种离散事件。所有阈值与时间逻辑都集中在这里，
//! 不依赖 macOS API，因而可以在任何平台用合成帧做单元测试。
//!
//! 手势是「流体」的：一次四指收缩触发 `PinchIn` 后不强制抬手，继续张开
//! 超过阈值即可触发 `PinchOut`，再收缩又能触发 `PinchIn`——与系统 Launchpad
//! 捏合手势的连续开合体验一致。

/// 四指捏合的方向。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GestureDirection {
    /// 四指向内收缩：显示 UniLaunch。
    PinchIn,
    /// 四指向外张开：隐藏 UniLaunch。
    PinchOut,
}

impl GestureDirection {
    fn opposite(self) -> Self {
        match self {
            GestureDirection::PinchIn => GestureDirection::PinchOut,
            GestureDirection::PinchOut => GestureDirection::PinchIn,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TouchPoint {
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone)]
pub struct PinchConfig {
    /// 触发所需的有效手指数。
    pub fingers: usize,
    /// 当前平均指间距 / 跟踪期间最大参考间距 ≤ 该值 → PinchIn。
    pub pinch_in_ratio: f32,
    /// 当前平均指间距 / 跟踪期间最小参考间距 ≥ 该值 → PinchOut。
    pub pinch_out_ratio: f32,
    /// 从开始跟踪/反向触发到允许触发的最短时间（过滤落指瞬间的抖动）。
    pub min_duration_secs: f64,
    /// 超过这个时长仍未触发（或反向手势没有出现）则重置基准。
    pub max_duration_secs: f64,
    /// 每次触发后的短暂冷却，避免同一瞬间的帧抖动重复触发。
    pub cooldown_secs: f64,
    /// 起始时四指平均间距过小（已经捏在一起）就不开始跟踪。
    pub min_start_spread: f32,
}

impl Default for PinchConfig {
    fn default() -> Self {
        Self {
            fingers: 4,
            // 14% 收缩即触发：贴近系统 Launchpad 的轻捏手感，避免自然四指收缩需要压得很紧；
            // 10% 以内的落指/悬停抖动仍不会触发。张开阈值保持 125%，暂不执行隐藏。
            pinch_in_ratio: 0.86,
            pinch_out_ratio: 1.25,
            // 约 1 帧（125Hz）去抖，降低触发延迟。
            min_duration_secs: 0.012,
            // 给「放上四指后停顿一下再捏」留足窗口，避免在 0.7s 边界丢失进度。
            max_duration_secs: 1.20,
            cooldown_secs: 0.10,
            min_start_spread: 0.02,
        }
    }
}

/// 落指/抬指瞬间偶尔出现的单帧手指数抖动；短暂容忍，避免一次丢帧就清空已达成的收缩进度。
const FINGER_COUNT_GRACE_SECS: f64 = 0.08;

/// 超过时间窗时，收缩不足 6% 视为停留/缓慢漂移并重置基准；已明显开始收缩则保留进度。
const TIMEOUT_PROGRESS_RATIO: f32 = 0.94;

#[derive(Debug, Clone, Copy)]
enum Phase {
    /// 等待四指落下，以当前指间距作为基准。
    Idle,
    /// 正在检测首次收缩或张开；同时记录期间的最大/最小间距作为动态基准。
    Tracking {
        max_spread: f32,
        min_spread: f32,
        start_time: f64,
    },
    /// 已经触发过一次，等待**反向**手势；同方向继续移动不会重复触发。
    /// 基准固定在触发时的指间距上，因此张开需要回到接近原始宽度。
    Reversed {
        next: GestureDirection,
        anchor_spread: f32,
        anchor_time: f64,
    },
}

pub struct PinchDetector {
    config: PinchConfig,
    phase: Phase,
    cooldown_until: f64,
    invalid_fingers_since: Option<f64>,
}

impl Default for PinchDetector {
    fn default() -> Self {
        Self::new(PinchConfig::default())
    }
}

impl PinchDetector {
    pub fn new(config: PinchConfig) -> Self {
        Self {
            config,
            phase: Phase::Idle,
            cooldown_until: 0.0,
            invalid_fingers_since: None,
        }
    }

    /// 处理一帧「有效手指」坐标，必要时返回一次手势事件。
    ///
    /// 调用方负责只传入 `touching`（落下的）手指；桥接层已经做了状态过滤。
    pub fn on_frame(&mut self, timestamp: f64, touches: &[TouchPoint]) -> Option<GestureDirection> {
        if !timestamp.is_finite() {
            self.reset_tracking();
            return None;
        }

        if touches.is_empty() {
            // 明确抬指：立即结束本次手势，冷却后重新建立基准。
            self.reset_tracking();
            return None;
        }

        if touches.len() != self.config.fingers {
            // 落指/松指瞬间偶尔会有一两帧手指数不足或偏多；短暂保留已跟踪的
            // 基线，避免用户已经捏到一半却因一次丢帧被迫从头开始。
            if matches!(self.phase, Phase::Idle) {
                self.invalid_fingers_since = None;
                return None;
            }
            if let Some(since) = self.invalid_fingers_since {
                if timestamp >= since && timestamp - since <= FINGER_COUNT_GRACE_SECS {
                    return None;
                }
                self.reset_tracking();
                return None;
            }
            self.invalid_fingers_since = Some(timestamp);
            return None;
        }
        self.invalid_fingers_since = None;

        if !touches
            .iter()
            .all(|point| point.x.is_finite() && point.y.is_finite())
        {
            self.reset_tracking();
            return None;
        }

        let spread = average_pairwise_distance(touches);
        if !spread.is_finite() {
            self.reset_tracking();
            return None;
        }

        match self.phase {
            Phase::Idle => {
                if timestamp < self.cooldown_until || spread < self.config.min_start_spread {
                    return None;
                }
                self.phase = Phase::Tracking {
                    max_spread: spread,
                    min_spread: spread,
                    start_time: timestamp,
                };
                None
            }
            Phase::Tracking {
                max_spread,
                min_spread,
                start_time,
            } => {
                let elapsed = timestamp - start_time;
                if elapsed < 0.0 {
                    // 时钟回退：以当前姿态作为新基准，不触发。
                    self.phase = Phase::Tracking {
                        max_spread: spread,
                        min_spread: spread,
                        start_time: timestamp,
                    };
                    return None;
                }
                // 跟踪期间的极值作为基准：落指时手指还在舒展/移动也不会把基准
                // 卡在偏窄处，回弹后再次捏合也能在正确基准上触发。
                let max_spread = max_spread.max(spread);
                let min_spread = min_spread.min(spread);
                self.phase = Phase::Tracking {
                    max_spread,
                    min_spread,
                    start_time,
                };

                if elapsed >= self.config.min_duration_secs
                    && max_spread > f32::EPSILON
                    && min_spread > f32::EPSILON
                {
                    let in_ratio = spread / max_spread;
                    let out_ratio = spread / min_spread;
                    if in_ratio <= self.config.pinch_in_ratio {
                        self.arm_reverse(GestureDirection::PinchIn, spread, timestamp);
                        return Some(GestureDirection::PinchIn);
                    }
                    if out_ratio >= self.config.pinch_out_ratio {
                        self.arm_reverse(GestureDirection::PinchOut, spread, timestamp);
                        return Some(GestureDirection::PinchOut);
                    }
                }

                if elapsed > self.config.max_duration_secs {
                    if spread >= max_spread * TIMEOUT_PROGRESS_RATIO {
                        // 四指基本停在原位：以当前姿态重新起算，避免缓慢漂移无限累积。
                        self.phase = Phase::Tracking {
                            max_spread: spread,
                            min_spread: spread,
                            start_time: timestamp,
                        };
                    } else {
                        // 已经明显收缩但还没到阈值（例如捏得比较慢）：保留基准与已完成进度，
                        // 只刷新时间窗，避免在 1.2s 边界把用户捏到一半的动作清零。
                        self.phase = Phase::Tracking {
                            max_spread,
                            min_spread,
                            start_time: timestamp,
                        };
                    }
                }
                None
            }
            Phase::Reversed {
                next,
                anchor_spread,
                anchor_time,
            } => {
                let elapsed = timestamp - anchor_time;
                if elapsed < 0.0 {
                    self.reset_tracking();
                    return None;
                }
                if elapsed > self.config.max_duration_secs || anchor_spread <= f32::EPSILON {
                    self.reset_tracking();
                    return None;
                }
                if elapsed < self.config.min_duration_secs || timestamp < self.cooldown_until {
                    return None;
                }
                let ratio = spread / anchor_spread;
                let fired = match next {
                    GestureDirection::PinchIn => ratio <= self.config.pinch_in_ratio,
                    GestureDirection::PinchOut => ratio >= self.config.pinch_out_ratio,
                };
                if fired {
                    self.arm_reverse(next, spread, timestamp);
                    Some(next)
                } else {
                    None
                }
            }
        }
    }

    fn reset_tracking(&mut self) {
        self.phase = Phase::Idle;
        self.invalid_fingers_since = None;
    }

    fn arm_reverse(&mut self, triggered: GestureDirection, spread: f32, timestamp: f64) {
        self.cooldown_until = timestamp + self.config.cooldown_secs;
        self.invalid_fingers_since = None;
        self.phase = Phase::Reversed {
            next: triggered.opposite(),
            anchor_spread: spread,
            anchor_time: timestamp,
        };
    }
}

/// 四个点的 6 个两两距离的平均值：平移不变，对非对称捏合也比质心半径稳定。
fn average_pairwise_distance(touches: &[TouchPoint]) -> f32 {
    if touches.len() < 2 {
        return 0.0;
    }
    let mut sum = 0.0_f32;
    let mut pairs = 0_u32;
    for i in 0..touches.len() {
        for j in (i + 1)..touches.len() {
            let dx = touches[i].x - touches[j].x;
            let dy = touches[i].y - touches[j].y;
            sum += (dx * dx + dy * dy).sqrt();
            pairs += 1;
        }
    }
    if pairs == 0 {
        0.0
    } else {
        sum / pairs as f32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ring(radius: f32, center_x: f32, center_y: f32) -> Vec<TouchPoint> {
        vec![
            TouchPoint {
                x: center_x + radius,
                y: center_y,
            },
            TouchPoint {
                x: center_x,
                y: center_y + radius,
            },
            TouchPoint {
                x: center_x - radius,
                y: center_y,
            },
            TouchPoint {
                x: center_x,
                y: center_y - radius,
            },
        ]
    }

    fn no_fingers() -> Vec<TouchPoint> {
        Vec::new()
    }

    #[test]
    fn fluid_pinch_in_then_out_then_in_without_lifting() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.08, &ring(0.28, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.16, &ring(0.20, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
        // 同方向继续收缩不重复触发。
        assert_eq!(detector.on_frame(1.20, &ring(0.12, 0.5, 0.5)), None);
        // 反向张开：基准固定在触发时的 0.20，需要 ≥ 0.25 才触发；
        // 回到 0.20 时比例 1.0 不触发。
        assert_eq!(detector.on_frame(1.30, &ring(0.20, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.38, &ring(0.30, 0.5, 0.5)),
            Some(GestureDirection::PinchOut)
        );
        // 再次收缩：基准固定在 0.30，≤ 0.258 触发；0.27 尚未达到 14%。
        assert_eq!(detector.on_frame(1.46, &ring(0.27, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.56, &ring(0.25, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn same_direction_does_not_repeat_while_fingers_stay_down() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.10, &ring(0.20, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
        assert_eq!(detector.on_frame(1.16, &ring(0.10, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.22, &ring(0.05, 0.5, 0.5)), None);
        // 抬指后可以开始全新的收缩。
        assert_eq!(detector.on_frame(1.26, &no_fingers()), None);
        assert_eq!(detector.on_frame(1.60, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.72, &ring(0.19, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn pinch_out_then_reverse_after_cooldown() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(2.0, &ring(0.10, 0.5, 0.5)), None);
        // 0.13 / 0.10 = 1.30 ≥ 1.25：第一帧就触发 PinchOut。
        assert_eq!(
            detector.on_frame(2.04, &ring(0.13, 0.5, 0.5)),
            Some(GestureDirection::PinchOut)
        );
        // 紧接着的反向收缩落在冷却时间内（2.04 + 0.10 = 2.14）：不触发。
        assert_eq!(detector.on_frame(2.08, &ring(0.08, 0.5, 0.5)), None);
        // 冷却结束后，同一次四指接触继续收缩可触发 PinchIn。
        assert_eq!(
            detector.on_frame(2.15, &ring(0.08, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn wrong_finger_counts_never_fire() {
        for count in [0_usize, 1, 2, 3, 5] {
            let mut detector = PinchDetector::default();
            let make = |radius: f32| -> Vec<TouchPoint> {
                (0..count)
                    .map(|index| {
                        let angle = std::f32::consts::TAU * index as f32 / count.max(1) as f32;
                        TouchPoint {
                            x: 0.5 + radius * angle.cos(),
                            y: 0.5 + radius * angle.sin(),
                        }
                    })
                    .collect()
            };
            assert_eq!(detector.on_frame(1.0, &make(0.30)), None);
            assert_eq!(detector.on_frame(1.1, &make(0.12)), None);
            assert_eq!(detector.on_frame(1.2, &make(0.05)), None);
        }
    }

    #[test]
    fn small_jitter_does_not_fire() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        // 只收缩约 10%——低于 14% 阈值；恢复原位也未达到 25% 张开阈值。
        assert_eq!(detector.on_frame(1.1, &ring(0.27, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.2, &ring(0.26, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.3, &ring(0.30, 0.5, 0.5)), None);
    }

    #[test]
    fn fourteen_percent_shrink_triggers_reliably() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        // 自然轻捏收缩约 14% 即触发，不必把四指压到 30% 以内。
        assert_eq!(
            detector.on_frame(1.08, &ring(0.256, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn peak_spread_during_settle_is_used_as_baseline() {
        let mut detector = PinchDetector::default();
        // 落指时只有 0.26，随后舒展开到 0.30，再捏到 0.22（相对 0.30 收缩 26.7%）。
        assert_eq!(detector.on_frame(1.0, &ring(0.26, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.04, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.10, &ring(0.22, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn brief_finger_count_jitter_does_not_reset_pinch() {
        let mut detector = PinchDetector::default();
        let three_fingers: Vec<TouchPoint> = ring(0.20, 0.5, 0.5).into_iter().take(3).collect();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.08, &ring(0.28, 0.5, 0.5)), None);
        // 一帧丢指（3 指）后立刻恢复 4 指：保留原基线，继续完成捏合。
        assert_eq!(detector.on_frame(1.10, &three_fingers), None);
        assert_eq!(detector.on_frame(1.12, &ring(0.262, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.16, &ring(0.25, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn slow_hold_does_not_fire_and_resets_baseline() {
        let mut detector = PinchDetector::default();
        // 1.35s 内仅缓慢漂移约 10.7%（低于 14% 触发线），超过时间窗时重置基准。
        let radii = [
            0.30, 0.2965, 0.293, 0.2895, 0.286, 0.2825, 0.279, 0.2755, 0.272, 0.268,
        ];
        for (index, radius) in radii.iter().enumerate() {
            let timestamp = 1.0 + index as f64 * 0.15;
            assert_eq!(detector.on_frame(timestamp, &ring(*radius, 0.5, 0.5)), None);
        }
        // 重置后新一轮快速捏合可正常触发。
        assert_eq!(
            detector.on_frame(2.45, &ring(0.19, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn slow_intentional_pinch_keeps_progress_past_window() {
        let mut detector = PinchDetector::default();
        // 每 150ms 收缩约 1.33%，超过 1.2s 时间窗后才达到 14%；不能在边界把进度清零。
        let radii = [
            0.300, 0.296, 0.292, 0.288, 0.284, 0.280, 0.276, 0.272, 0.268, 0.264, 0.260,
        ];
        for (index, radius) in radii.iter().enumerate() {
            let timestamp = 1.0 + index as f64 * 0.15;
            assert_eq!(detector.on_frame(timestamp, &ring(*radius, 0.5, 0.5)), None);
        }
        assert_eq!(
            detector.on_frame(2.65, &ring(0.256, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn fires_after_long_rest_or_rebaselined_window() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        // 停留超过 1.2s：新基准仍是 0.30。
        assert_eq!(detector.on_frame(2.3, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(2.36, &ring(0.22, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn reverse_window_expires_back_to_idle() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.1, &ring(0.20, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
        // 保持收缩姿态超过 max_duration（1.1 + 1.2 = 2.3）：Reversed 过期回 Idle。
        assert_eq!(detector.on_frame(2.4, &ring(0.20, 0.5, 0.5)), None);
        // 此时已按 Idle 重新建立基准（0.20）；新的收缩可再次触发。
        assert_eq!(detector.on_frame(2.5, &ring(0.20, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(2.6, &ring(0.12, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn translation_and_rotation_do_not_fire() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.25, 0.2, 0.2)), None);
        // 平移：间距不变。
        assert_eq!(detector.on_frame(1.1, &ring(0.25, 0.65, 0.55)), None);
        // 旋转 45°：间距不变。
        let rotated: Vec<TouchPoint> = ring(0.25, 0.65, 0.55)
            .into_iter()
            .map(|point| TouchPoint {
                x: 0.65 + (point.x - 0.65) * 0.7071 - (point.y - 0.55) * 0.7071,
                y: 0.55 + (point.x - 0.65) * 0.7071 + (point.y - 0.55) * 0.7071,
            })
            .collect();
        assert_eq!(detector.on_frame(1.2, &rotated), None);
    }

    #[test]
    fn cooldown_blocks_a_second_gesture_until_elapsed() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.10, &ring(0.18, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
        // 冷却截止 = 1.10 + 0.10 = 1.20
        assert_eq!(detector.on_frame(1.15, &no_fingers()), None);
        // 1.20 处于冷却内：不建立基准，因此这次收缩不触发。
        assert_eq!(detector.on_frame(1.20, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.21, &ring(0.18, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.22, &no_fingers()), None);
        // 冷却结束后的新手势正常触发。
        assert_eq!(detector.on_frame(1.30, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.42, &ring(0.18, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn starts_too_close_are_ignored() {
        let mut detector = PinchDetector::default();
        // 平均间距低于 min_start_spread（0.02）：不建立基准。
        assert_eq!(detector.on_frame(1.0, &ring(0.002, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(1.1, &ring(0.0005, 0.5, 0.5)), None);
    }

    #[test]
    fn invalid_input_resets_tracking() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(1.0, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(detector.on_frame(f64::NAN, &ring(0.20, 0.5, 0.5)), None);
        let bad = vec![
            TouchPoint {
                x: f32::NAN,
                y: 0.1,
            },
            TouchPoint { x: 0.2, y: 0.3 },
            TouchPoint { x: 0.4, y: 0.1 },
            TouchPoint { x: 0.6, y: 0.2 },
        ];
        assert_eq!(detector.on_frame(1.1, &bad), None);
        // 重新建立基准后正常触发。
        assert_eq!(detector.on_frame(1.2, &ring(0.30, 0.5, 0.5)), None);
        assert_eq!(
            detector.on_frame(1.3, &ring(0.18, 0.5, 0.5)),
            Some(GestureDirection::PinchIn)
        );
    }

    #[test]
    fn timestamp_rollback_rebaselines_instead_of_firing() {
        let mut detector = PinchDetector::default();
        assert_eq!(detector.on_frame(5.0, &ring(0.30, 0.5, 0.5)), None);
        // 时间回退：以当前姿态为新基准，不触发。
        assert_eq!(detector.on_frame(4.0, &ring(0.15, 0.5, 0.5)), None);
        // 新基准是回退帧的 0.15；下一帧仅缩小到 0.13（比例 0.87），不应触发。
        assert_eq!(detector.on_frame(4.1, &ring(0.13, 0.5, 0.5)), None);
    }
}
