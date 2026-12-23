export interface WheelGestureState {
  /** 尚未触发翻页前累计的方向位移。 */
  accum: number;
  lastEventAt: number;
  consumed: boolean;
  direction: -1 | 0 | 1;
  /** 当前手势已见的最大单事件幅度，用来判断惯性是否衰减。 */
  peakAbs: number;
  /** 触发翻页后惯性衰减到的最低幅度；新滑动需明显高于这个地量。 */
  floorAbs: number;
  /** 上次事件幅度。 */
  lastAbs: number;
  /** 惯性是否已衰减到允许识别下一次滑动。 */
  armed: boolean;
  /** 衰减后新滑动的候选累计位移 / 方向 / 有效事件数。 */
  candidateSum: number;
  candidateSign: -1 | 0 | 1;
  candidateCount: number;
  /** 上次触发时间，防止同一物理手势末尾的短暂回弹立即开启第二页。 */
  consumedAt: number;
}

/** 触发后至少经过这么久，才把“惯性衰减后重新加速”视为下一次滑动。 */
const MIN_REARM_MS = 72;
/** 惯性衰减到峰值的这个比例以下，才开始等待下一次滑动。 */
const DECAY_RATIO = 0.55;
/** 极小的惯性尾巴仍必须衰减到至少这个幅度，避免尾部噪声误触发。 */
const MIN_DECAY_FLOOR = 10;
/** 新滑动的事件幅度必须明显高于衰减地量，且保持同方向多帧累计。 */
const REBOUND_RATIO = 1.35;
const MIN_REBOUND_ABS = 6;

export function createWheelState(): WheelGestureState {
  return {
    accum: 0,
    lastEventAt: 0,
    consumed: false,
    direction: 0,
    peakAbs: 0,
    floorAbs: 0,
    lastAbs: 0,
    armed: false,
    candidateSum: 0,
    candidateSign: 0,
    candidateCount: 0,
    consumedAt: 0,
  };
}

function resetGesture(state: WheelGestureState): void {
  state.accum = 0;
  state.consumed = false;
  state.direction = 0;
  state.peakAbs = 0;
  state.floorAbs = 0;
  state.lastAbs = 0;
  state.armed = false;
  state.candidateSum = 0;
  state.candidateSign = 0;
  state.candidateCount = 0;
  state.consumedAt = 0;
}

function startGesture(
  state: WheelGestureState,
  direction: -1 | 1,
  abs: number,
  now: number,
): -1 | 1 {
  state.accum = 0;
  state.consumed = true;
  state.direction = direction;
  state.peakAbs = abs;
  state.floorAbs = abs;
  state.lastAbs = abs;
  state.armed = false;
  state.candidateSum = 0;
  state.candidateSign = 0;
  state.candidateCount = 0;
  state.consumedAt = now;
  return direction;
}

/**
 * 把连续的横向滚轮/触控板事件归并为一个滑动，并保证一次滑动最多翻一页。
 *
 * 触发后进入惯性锁：
 * - 惯性尾巴只会被忽略，不会因为幅度抖动/方向小抖立即重新累计；
 * - 待单帧幅度衰减到峰值一半左右后，才“武装”候选新滑动；
 * - 候选新滑动必须在明显高于惯性地量的位置连续同向加速，并累计够阈值后才触发；
 * - 两次滑动之间不需要等待长静默间隔；连续两次快速滑动也能各翻一页；
 * - 真正停顿超过 quietMs 后，下一次独立事件直接作为新手势处理（适配离散滚轮）。
 */
export function wheelGestureDirection(
  state: WheelGestureState,
  horizontal: number,
  now: number,
  threshold = 48,
  quietMs = 140,
): -1 | 0 | 1 {
  if (!Number.isFinite(horizontal) || horizontal === 0) {
    return 0;
  }
  const sign: -1 | 1 = horizontal > 0 ? 1 : -1;
  const abs = Math.abs(horizontal);

  // 真正停手（包含离散滚轮逐格滚动）后开启全新手势；连续惯性事件不会走到这里。
  if (state.lastEventAt === 0 || now - state.lastEventAt > quietMs) {
    resetGesture(state);
  }
  state.lastEventAt = now;

  if (!state.consumed) {
    // 尚未触发：方向改变则丢弃旧方向累计，避免对角线小抖动凑出两页。
    if (state.accum !== 0 && Math.sign(state.accum) !== sign) {
      state.accum = 0;
    }
    state.accum += horizontal;
    state.lastAbs = abs;
    if (Math.abs(state.accum) >= threshold) {
      return startGesture(state, state.accum > 0 ? 1 : -1, abs, now);
    }
    return 0;
  }

  const since = now - state.consumedAt;
  state.peakAbs = Math.max(state.peakAbs, abs);

  if (!state.armed) {
    state.lastAbs = abs;
    const decayLimit = Math.max(MIN_DECAY_FLOOR, state.peakAbs * DECAY_RATIO);
    if (abs > decayLimit) {
      return 0;
    }
    // 惯性已明显衰减：以当前幅度为新地量，下一帧起才考察是否重新加速。
    // 注意不能沿用触发瞬间的小地量，否则衰减中的 52 -> 38 也会被误当成新滑动。
    state.armed = true;
    state.floorAbs = abs;
    state.candidateSum = 0;
    state.candidateSign = 0;
    state.candidateCount = 0;
    return 0;
  }

  // 仍在衰减或继续走低：更新地量，候选作废。
  if (abs < state.floorAbs) {
    state.floorAbs = abs;
    state.candidateSum = 0;
    state.candidateSign = 0;
    state.candidateCount = 0;
    state.lastAbs = abs;
    return 0;
  }

  const liftFloor = Math.max(MIN_REBOUND_ABS, state.floorAbs * REBOUND_RATIO);
  if (abs < liftFloor) {
    // 不足以脱离惯性地量的微小波动：归零候选，防止噪声逐帧累积成第二页。
    state.candidateSum = 0;
    state.candidateSign = 0;
    state.candidateCount = 0;
    state.lastAbs = abs;
    return 0;
  }

  if (state.candidateCount > 0 && abs < state.lastAbs) {
    // 候选不能逐帧走弱；惯性尾巴的脉搏式回落会清空候选。
    state.candidateSum = 0;
    state.candidateSign = 0;
    state.candidateCount = 0;
    state.lastAbs = abs;
    return 0;
  }

  if (state.candidateSign !== sign) {
    // 反向抖动必须自己连续多帧达到阈值，单个反号尖峰不会伪造一次翻页。
    state.candidateSign = sign;
    state.candidateSum = 0;
    state.candidateCount = 0;
  }
  state.candidateSum += horizontal;
  state.candidateCount += 1;
  state.lastAbs = abs;

  if (
    since >= MIN_REARM_MS &&
    state.candidateCount >= 2 &&
    Math.sign(state.candidateSum) === sign &&
    Math.abs(state.candidateSum) >= threshold
  ) {
    return startGesture(state, sign, abs, now);
  }
  return 0;
}
