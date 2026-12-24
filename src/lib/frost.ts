import type { Settings } from './types';

export interface FrostValues {
  opacity: number;
  clarity: number;
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** 自动模式：磨砂浓度跟随“背景磨砂”滑块，桌面清晰度采用平衡值。 */
export function autoFrostValues(backgroundBlur: number): FrostValues {
  const blur = Math.min(36, Math.max(0, backgroundBlur));
  return {
    opacity: clampPercent(14 + (blur / 36) * 36),
    clarity: 55,
  };
}

export function effectiveFrostValues(
  settings: Pick<Settings, 'backgroundBlur' | 'frostAuto' | 'frostOpacity' | 'frostClarity'>,
): FrostValues {
  if (settings.frostAuto) {
    return autoFrostValues(settings.backgroundBlur);
  }
  return {
    opacity: clampPercent(settings.frostOpacity),
    clarity: clampPercent(settings.frostClarity),
  };
}
