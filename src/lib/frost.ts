import type { Settings } from './types';

export type FrostTheme = 'light' | 'dark';

export interface FrostValues {
  opacity: number;
  clarity: number;
  blur: number;
  texture: number;
}

/** 用户确认的浅色默认质感（30px / 34% / 55% / 14%）。 */
export const LIGHT_AUTO_FROST: FrostValues = { opacity: 55, clarity: 14, blur: 30, texture: 34 };
/** 深色主题：压低白色雾面与颗粒，略提高桌面透出与模糊，避免暗底发灰发白。 */
export const DARK_AUTO_FROST: FrostValues = { opacity: 38, clarity: 20, blur: 32, texture: 22 };

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function clampBlur(value: number): number {
  return Math.min(60, Math.max(0, Math.round(value)));
}

/**
 * 自动模式：参考 LaunchOS 的“背景模糊半径 + 玻璃材质”分离思路，
 * 真实高斯模糊、颗粒纹理与雾面亮度各自独立计算；明暗主题各用一套校准预设。
 */
export function autoFrostValues(_backgroundBlur: number, theme: FrostTheme = 'light'): FrostValues {
  // 自动调节锁定为按主题校准的预设；旧状态里的隐藏 backgroundBlur 不再影响显示。
  return theme === 'dark' ? { ...DARK_AUTO_FROST } : { ...LIGHT_AUTO_FROST };
}

export function effectiveFrostValues(
  settings: Pick<
    Settings,
    | 'backgroundBlur'
    | 'frostAuto'
    | 'frostOpacity'
    | 'frostClarity'
    | 'frostBlur'
    | 'frostTexture'
    | 'frostDarkOpacity'
    | 'frostDarkClarity'
    | 'frostDarkBlur'
    | 'frostDarkTexture'
  >,
  theme: FrostTheme = 'light',
): FrostValues {
  if (settings.frostAuto) {
    return autoFrostValues(settings.backgroundBlur, theme);
  }
  if (theme === 'dark') {
    return {
      opacity: clampPercent(settings.frostDarkOpacity),
      clarity: clampPercent(settings.frostDarkClarity),
      blur: clampBlur(settings.frostDarkBlur),
      texture: clampPercent(settings.frostDarkTexture),
    };
  }
  return {
    opacity: clampPercent(settings.frostOpacity),
    clarity: clampPercent(settings.frostClarity),
    blur: clampBlur(settings.frostBlur),
    texture: clampPercent(settings.frostTexture),
  };
}
