/** macOS 后端通过本地 NSEvent 监听转发的触控板滚动相位。 */
export type ScrollPhase = 'finger-began' | 'finger-ended' | 'momentum-began' | 'momentum-ended';

export interface NativeWheelState {
  /** 手指是否正按在触控板上并驱动本轮滚动。 */
  fingerActive: boolean;
  /** 手指已抬起，正处于系统惯性滚动阶段。 */
  momentum: boolean;
  /** 当前这一轮手指手势是否已经翻过一页；一轮最多翻一页。 */
  fired: boolean;
  /** 本轮手指手势累计的横向位移。 */
  accum: number;
  /** 手指抬起后短暂阻止鼠标 fallback 误吃惯性尾的时间戳。 */
  blockUntil: number;
}

const TAIL_BLOCK_AFTER_FINGER_MS = 240;
const TAIL_BLOCK_AFTER_MOMENTUM_MS = 80;

export function createNativeWheelState(): NativeWheelState {
  return { fingerActive: false, momentum: false, fired: false, accum: 0, blockUntil: 0 };
}

export function applyNativeScrollPhase(
  state: NativeWheelState,
  phase: ScrollPhase,
  now: number,
): void {
  switch (phase) {
    case 'finger-began':
      // 新手指导替可能尚未结束的惯性，开启全新一轮；上一轮的 fired 不会带进来。
      state.fingerActive = true;
      state.momentum = false;
      state.fired = false;
      state.accum = 0;
      state.blockUntil = 0;
      return;
    case 'finger-ended':
      state.fingerActive = false;
      state.accum = 0;
      // 后面的 DOM wheel 可能是惯性尾；先挡住 fallback，等 momentum 事件或超时。
      state.blockUntil = now + TAIL_BLOCK_AFTER_FINGER_MS;
      return;
    case 'momentum-began':
      state.fingerActive = false;
      state.momentum = true;
      state.blockUntil = 0;
      return;
    case 'momentum-ended':
      state.momentum = false;
      state.blockUntil = now + TAIL_BLOCK_AFTER_MOMENTUM_MS;
      return;
  }
}

/** 原生相位已接管当前事件（手指中、惯性中或惯性尾保护期）时返回 true，不应走鼠标波形 fallback。 */
export function nativeWheelOwnsEvent(state: NativeWheelState, now: number): boolean {
  return state.fingerActive || state.momentum || now < state.blockUntil;
}

/**
 * 原生手指相位下累计横向位移：整轮手指手势只允许触发一次翻页，
 * 与划动持续多久、途中是否加速/减速/抖动完全无关；惯性阶段永远返回 0。
 */
export function nativeWheelDirection(
  state: NativeWheelState,
  horizontal: number,
  threshold = 48,
): -1 | 0 | 1 {
  if (!state.fingerActive || state.fired || !Number.isFinite(horizontal) || horizontal === 0) {
    return 0;
  }
  const sign: -1 | 1 = horizontal > 0 ? 1 : -1;
  if (state.accum !== 0 && Math.sign(state.accum) !== sign) {
    state.accum = 0;
  }
  state.accum += horizontal;
  if (Math.abs(state.accum) < threshold) {
    return 0;
  }
  state.fired = true;
  state.accum = 0;
  return sign;
}
