export interface WheelGestureState {
  accum: number;
  lastEventAt: number;
  consumed: boolean;
  direction: -1 | 0 | 1;
}

export function createWheelState(): WheelGestureState {
  return { accum: 0, lastEventAt: 0, consumed: false, direction: 0 };
}

/**
 * 把连续的横向滚轮/触控板事件归并为一个手势：
 * - 达到阈值时只返回一次翻页方向；
 * - 同一手势的剩余惯性事件被忽略；
 * - 事件间隔超过 quietMs（默认 180ms）或方向反转后才允许下一次翻页。
 * 这样一次横向滑动不会因为惯性事件连续积累而直接跳过第二页。
 */
export function wheelGestureDirection(
  state: WheelGestureState,
  horizontal: number,
  now: number,
  threshold = 48,
  quietMs = 180,
): -1 | 0 | 1 {
  if (!Number.isFinite(horizontal) || horizontal === 0) {
    return 0;
  }
  const sign: -1 | 1 = horizontal > 0 ? 1 : -1;
  const newGesture = now - state.lastEventAt > quietMs;
  const reversed =
    (state.consumed && state.direction !== 0 && sign !== state.direction) ||
    (!state.consumed && state.accum !== 0 && Math.sign(state.accum) !== sign);
  if (newGesture || reversed) {
    state.accum = 0;
    state.consumed = false;
    state.direction = 0;
  }
  state.lastEventAt = now;
  if (state.consumed) {
    return 0;
  }
  state.accum += horizontal;
  if (Math.abs(state.accum) >= threshold) {
    const direction: -1 | 1 = state.accum > 0 ? 1 : -1;
    state.accum = 0;
    state.consumed = true;
    state.direction = direction;
    return direction;
  }
  return 0;
}
