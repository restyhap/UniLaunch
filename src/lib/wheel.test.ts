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
    // 触控板惯性事件持续每 30ms 到来：全部忽略，不会在 240ms 后再次翻页。
    for (let i = 1; i <= 20; i += 1) {
      expect(wheelGestureDirection(state, 60, 1000 + i * 30)).toBe(0);
    }
    // 停止超过 180ms 后的新手势才开始累计并翻下一页。
    expect(wheelGestureDirection(state, 60, 1900)).toBe(1);
  });

  it('allows a new gesture after quiet gap or direction reversal', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 60, 1000)).toBe(1);
    expect(wheelGestureDirection(state, -60, 1030)).toBe(-1);
    expect(wheelGestureDirection(state, 60, 1300)).toBe(1);
  });

  it('detects a fresh swipe re-accelerating after a decaying inertia tail', () => {
    const state = createWheelState();
    expect(wheelGestureDirection(state, 90, 1000)).toBe(1);
    // 惯性衰减：60 -> 45 -> 30 -> 18 -> 10 -> 4，均被忽略。
    for (const delta of [60, 45, 30, 18, 10, 4]) {
      expect(wheelGestureDirection(state, delta, 1000 + 20)).toBe(0);
    }
    // 仍未静默 180ms，但新的滑动让事件幅度重新增大（4 -> 24 -> 34）：开启第二页翻页。
    expect(wheelGestureDirection(state, 24, 1000 + 30)).toBe(0);
    expect(wheelGestureDirection(state, 34, 1000 + 40)).toBe(1);
    // 新手势内后续惯性尾事件继续被忽略。
    expect(wheelGestureDirection(state, 30, 1000 + 50)).toBe(0);
  });
});
