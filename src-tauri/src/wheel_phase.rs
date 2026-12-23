//! macOS 触控板滚动相位桥接。
//!
//! DOM 的 `WheelEvent` 在 WKWebView 里不暴露 `NSEvent.phase/momentumPhase`，前端只能凭
//! 位移波形猜测“惯性尾巴”和“第二次滑动”。这里用一个只读的本地 NSEvent 监听，把
//! 手指按下 / 抬起 / 惯性开始 / 惯性结束的相位边界发给前端；组件本身不消费也不修改
//! 系统滚动事件，真实方向和位移仍由浏览器的 DOM wheel 事件（已按自然滚动方向换算）提供。

use block2::RcBlock;
use objc2::msg_send;
use objc2::runtime::AnyObject;
use std::cell::Cell;
use tauri::{AppHandle, Emitter};

const PHASE_BEGAN: usize = 1;
const PHASE_ENDED: usize = 8;
const PHASE_CANCELLED: usize = 16;
const PHASE_MAY_BEGIN: usize = 32;
const MOMENTUM_BEGAN: usize = 1;
const MOMENTUM_ENDED: usize = 8;
const MOMENTUM_CANCELLED: usize = 16;
/// `NSEventMaskScrollWheel = 1 << NSEventTypeScrollWheel`，NSEventTypeScrollWheel = 22。
const SCROLL_WHEEL_EVENT_MASK: usize = 1 << 22;

#[derive(Default)]
struct PhaseTracker {
    finger_active: bool,
    momentum_active: bool,
}

impl PhaseTracker {
    fn push(&mut self, phase: usize, momentum: usize) -> Vec<&'static str> {
        let mut events = Vec::new();
        let finger_began = phase & (PHASE_BEGAN | PHASE_MAY_BEGIN) != 0;
        let finger_ended = phase & (PHASE_ENDED | PHASE_CANCELLED) != 0;
        if finger_began && !self.finger_active {
            // 新手指导替旧惯性：先清掉旧 momentum 状态，下一次惯性开始才会重新发事件。
            self.momentum_active = false;
            self.finger_active = true;
            events.push("finger-began");
        }
        if finger_ended && self.finger_active {
            self.finger_active = false;
            events.push("finger-ended");
        }
        let momentum_began = momentum & MOMENTUM_BEGAN != 0;
        let momentum_ended = momentum & (MOMENTUM_ENDED | MOMENTUM_CANCELLED) != 0;
        if momentum_began && !self.momentum_active {
            self.momentum_active = true;
            events.push("momentum-began");
        }
        if momentum_ended && self.momentum_active {
            self.momentum_active = false;
            events.push("momentum-ended");
        }
        events
    }
}

pub fn install(app: AppHandle) {
    let tracker = Cell::new(PhaseTracker::default());
    let block = RcBlock::new(move |event: *mut AnyObject| -> *mut AnyObject {
        if !event.is_null() {
            let (phase, momentum): (usize, usize) = unsafe {
                (msg_send![event, phase], msg_send![event, momentumPhase])
            };
            let mut state = tracker.take();
            let events = state.push(phase, momentum);
            tracker.set(state);
            for kind in events {
                let _ = app.emit("unilaunch://scroll-phase", kind);
            }
        }
        event
    });
    // 监听随应用生命周期存在；不按单次手势移除/重装，也不拦截原始事件返回 nil。
    let block = Box::leak(Box::new(block));
    let handler_ptr = RcBlock::as_ptr(block) as *mut AnyObject;
    unsafe {
        let cls = objc2::class!(NSEvent);
        let monitor: *mut AnyObject = msg_send![
            cls,
            addLocalMonitorForEventsMatchingMask: SCROLL_WHEEL_EVENT_MASK,
            handler: handler_ptr
        ];
        if !monitor.is_null() {
            // 本地监听 token 由 AppKit 在 removeMonitor 前持有；这里显式 retain 保底。
            let _: *mut AnyObject = msg_send![monitor, retain];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::PhaseTracker;

    #[test]
    fn finger_phases_emit_one_begin_and_one_end_even_with_may_begin() {
        let mut tracker = PhaseTracker::default();
        assert_eq!(tracker.push(32, 0), vec!["finger-began"]);
        assert!(tracker.push(1, 0).is_empty());
        assert!(tracker.push(4, 0).is_empty());
        assert_eq!(tracker.push(8, 0), vec!["finger-ended"]);
    }

    #[test]
    fn momentum_starts_after_finger_end_and_ends_once() {
        let mut tracker = PhaseTracker::default();
        assert_eq!(tracker.push(1, 0), vec!["finger-began"]);
        assert_eq!(tracker.push(8, 1), vec!["finger-ended", "momentum-began"]);
        assert!(tracker.push(0, 4).is_empty());
        assert_eq!(tracker.push(0, 8), vec!["momentum-ended"]);
        assert!(tracker.push(0, 8).is_empty());
    }

    #[test]
    fn new_finger_interrupting_momentum_resets_momentum_state() {
        let mut tracker = PhaseTracker::default();
        assert_eq!(tracker.push(1, 0), vec!["finger-began"]);
        assert_eq!(tracker.push(8, 1), vec!["finger-ended", "momentum-began"]);
        assert_eq!(tracker.push(1, 0), vec!["finger-began"]);
        assert_eq!(tracker.push(8, 1), vec!["finger-ended", "momentum-began"]);
    }
}
