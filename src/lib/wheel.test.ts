import { describe, expect, it } from 'vitest';
import { createWheelState, wheelGestureDirection } from './wheel';

describe('wheelGestureDirection', () => {
  it('accumulates small deltas and fires once when reaching threshold', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 20, 1000)).toBe(0);
    expect(wheelGestureDirection(state, 20, 1016)).toBe(0);
    expect(wheelGestureDirection(state, 20, 1032)).toBe(1);
    expect(state.consumed).toBe(true);
  });

  it('ignores inertia tail events from the same swipe so it never skips a page', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 60, 1000)).toBe(1);
    // 触控板惯性/平滑滚轮持续每 30ms 到来：恒定幅度不会重新武装，全部忽略。
    for (let i = 1; i <= 20; i += 1) {
      expect(wheelGestureDirection(state, 60, 1000 + i * 30)).toBe(0);
    }
    // 真正停手超过 140ms 后的下一次手势才开始累计并翻下一页。
    expect(wheelGestureDirection(state, 60, 1900)).toBe(1);
  });

  it('does not let an immediate opposite jitter or reversal flip another page', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 60, 1000)).toBe(1);
    // 惯性阶段单帧反号尖峰属于抖动，不是第二次滑动。
    expect(wheelGestureDirection(state, -60, 1016)).toBe(0);
    expect(wheelGestureDirection(state, 55, 1032)).toBe(0);
  });

  it('accepts a sustained opposite swipe after inertia decays without waiting for long quiet', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 60, 1000)).toBe(1);
    // 惯性衰减：60 -> 30 -> 15 -> 8。
    expect(wheelGestureDirection(state, 30, 1016)).toBe(0);
    expect(wheelGestureDirection(state, 15, 1032)).toBe(0);
    expect(wheelGestureDirection(state, 8, 1048)).toBe(0);
    // 反向新滑动 -20 x3：前两帧只积累，第三帧越过阈值只触发一次反向翻页。
    expect(wheelGestureDirection(state, -20, 1064)).toBe(0);
    expect(wheelGestureDirection(state, -20, 1080)).toBe(0);
    expect(wheelGestureDirection(state, -20, 1096)).toBe(-1);
    expect(wheelGestureDirection(state, -30, 1112)).toBe(0);
  });

  it('allows a new gesture after a real quiet gap', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 60, 1000)).toBe(1);
    expect(wheelGestureDirection(state, -60, 1200)).toBe(-1);
    expect(wheelGestureDirection(state, 60, 1400)).toBe(1);
  });

  it('detects a fresh swipe re-accelerating after a decaying inertia tail', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 90, 1000)).toBe(1);
    // 惯性衰减：60 -> 45 -> 30 -> 18 -> 10 -> 4，均被忽略。
    for (const [index, delta] of [60, 45, 30, 18, 10, 4].entries()) {
      expect(wheelGestureDirection(state, delta, 1000 + (index + 1) * 20)).toBe(0);
    }
    // 新滑动重新加速：24 只建立候选，34 与候选累计越过阈值才触发第二页。
    expect(wheelGestureDirection(state, 24, 1130)).toBe(0);
    expect(wheelGestureDirection(state, 34, 1140)).toBe(1);
    // 新手势自己的惯性尾巴继续被忽略。
    expect(wheelGestureDirection(state, 30, 1150)).toBe(0);
  });

  it('reaches the third page with two consecutive swipes without a long pause', () => {
    const state = createWheelState();
    // 第一次滑动触发后仍有惯性尾 50 -> 30 -> 20 -> 10 -> 5。
    expect(wheelGestureDirection(state, 90, 1000)).toBe(1);
    for (const [index, delta] of [50, 30, 20, 10, 5].entries()) {
      expect(wheelGestureDirection(state, delta, 1000 + (index + 1) * 16)).toBe(0);
    }
    // 不等 140ms 静默，手指马上再次滑动：12 -> 18 -> 26 逐帧加速累计越过阈值。
    expect(wheelGestureDirection(state, 12, 1096)).toBe(0);
    expect(wheelGestureDirection(state, 18, 1112)).toBe(0);
    expect(wheelGestureDirection(state, 26, 1128)).toBe(1);
    expect(wheelGestureDirection(state, 20, 1144)).toBe(0);
  });

  it('ignores noisy inertia bursts that briefly rise without a real new swipe', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 90, 1000)).toBe(1);
    const noisyTail = [
      55, 40, 25, 15, 8, 6, 9, 5, 8, 13, 7, 5, 9, 11, 6, 4, 6, 8, 13, 6, 5, 9, 7, 4, 6,
    ];
    for (const [index, delta] of noisyTail.entries()) {
      expect(wheelGestureDirection(state, delta, 1000 + (index + 1) * 16)).toBe(0);
    }
  });
});
