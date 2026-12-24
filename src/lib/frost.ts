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
export function autoFrostValues(_backgroundBlur: number): FrostValues {
  // 自动调节锁定为用户确认的默认质感预设；旧状态里的隐藏 backgroundBlur
  // 不再影响默认显示，确保自动/手动默认都精确是 30px / 34% / 55% / 14%。
  return { opacity: 55, clarity: 14, blur: 30, texture: 34 };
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
