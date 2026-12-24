import type { Settings } from './types';

export interface FrostValues {
  opacity: number;
  clarity: number;
  blur: number;
  texture: number;
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function clampBlur(value: number): number {
  return Math.min(60, Math.max(0, Math.round(value)));
}

/**
 * 自动模式：参考 LaunchOS 的“背景模糊半径 + 玻璃材质”分离思路，
 * 真实高斯模糊、颗粒纹理与雾面亮度各自独立计算，不再用单一透明度伪装成全部质感。
 */
export function autoFrostValues(backgroundBlur: number): FrostValues {
  const blur = Math.min(36, Math.max(0, backgroundBlur));
  const ratio = blur / 36;
  return {
    opacity: clampPercent(14 + ratio * 24),
    clarity: 55,
    blur: clampBlur(8 + ratio * 32),
    texture: clampPercent(30 + ratio * 30),
  };
}

export function effectiveFrostValues(
  settings: Pick<
    Settings,
    'backgroundBlur' | 'frostAuto' | 'frostOpacity' | 'frostClarity' | 'frostBlur' | 'frostTexture'
  >,
): FrostValues {
  if (settings.frostAuto) {
    return autoFrostValues(settings.backgroundBlur);
  }
  return {
    opacity: clampPercent(settings.frostOpacity),
    clarity: clampPercent(settings.frostClarity),
    blur: clampBlur(settings.frostBlur),
    texture: clampPercent(settings.frostTexture),
  };
}
