import { describe, expect, it } from 'vitest';
import {
  applyNativeScrollPhase,
  createNativeWheelState,
  nativeWheelDirection,
  nativeWheelOwnsEvent,
} from './nativeWheel';

describe('nativeWheel gesture phase gating', () => {
  it('long single finger swipe never flips more than one page even with sustained rising deltas', () => {
    const state = createNativeWheelState();
    applyNativeScrollPhase(state, 'finger-began', 1000);
    let turns = 0;
    // 远超阈值的长划动：幅度持续增大、持续数秒，仍只能翻一页。
    for (let i = 0; i < 80; i += 1) {
      const delta = Math.min(12 + i * 4, 180);
      if (nativeWheelDirection(state, delta) !== 0) {
        turns += 1;
      }
    }
    expect(state.fired).toBe(true);
    expect(turns).toBe(1);
    applyNativeScrollPhase(state, 'finger-ended', 4000);
    expect(nativeWheelDirection(state, 220)).toBe(0);
  });

  it('ignores momentum tail and only a new finger-began can flip the next page', () => {
    const state = createNativeWheelState();
    applyNativeScrollPhase(state, 'finger-began', 1000);
    expect(nativeWheelDirection(state, 60)).toBe(1);
    applyNativeScrollPhase(state, 'finger-ended', 1050);
    applyNativeScrollPhase(state, 'momentum-began', 1050);
    for (const delta of [140, 120, 100, 80, 60, 50]) {
      expect(nativeWheelDirection(state, delta)).toBe(0);
    }
    applyNativeScrollPhase(state, 'momentum-ended', 1500);
    expect(nativeWheelOwnsEvent(state, 1510)).toBe(true);
    // 第二阶段的新手指按下（即使旧惯性还未完全结束）可立即开始累积并翻到第三页。
    applyNativeScrollPhase(state, 'finger-began', 1520);
    expect(nativeWheelOwnsEvent(state, 1520)).toBe(true);
    expect(nativeWheelDirection(state, 30)).toBe(0);
    expect(nativeWheelDirection(state, 30)).toBe(1);
    expect(nativeWheelDirection(state, 90)).toBe(0);
  });

  it('reverses accumulation before firing but never fires twice in one gesture', () => {
    const state = createNativeWheelState();
    applyNativeScrollPhase(state, 'finger-began', 1000);
    expect(nativeWheelDirection(state, 40)).toBe(0);
    expect(nativeWheelDirection(state, -50)).toBe(-1);
    // 已经触发后，即使继续反方向大幅划动也仍属于同一轮手指接触。
    expect(nativeWheelDirection(state, -120)).toBe(0);
    applyNativeScrollPhase(state, 'finger-began', 1200);
    expect(nativeWheelDirection(state, -55)).toBe(-1);
  });

  it('protects against stray tail events before momentum-began arrives without blocking mouse forever', () => {
    const state = createNativeWheelState();
    applyNativeScrollPhase(state, 'finger-began', 1000);
    applyNativeScrollPhase(state, 'finger-ended', 1050);
    expect(nativeWheelOwnsEvent(state, 1060)).toBe(true);
    expect(nativeWheelDirection(state, 80)).toBe(0);
    expect(nativeWheelOwnsEvent(state, 1300)).toBe(false);
    applyNativeScrollPhase(state, 'momentum-began', 1300);
    applyNativeScrollPhase(state, 'momentum-ended', 1400);
    expect(nativeWheelOwnsEvent(state, 1410)).toBe(true);
    expect(nativeWheelOwnsEvent(state, 1500)).toBe(false);
  });
});
