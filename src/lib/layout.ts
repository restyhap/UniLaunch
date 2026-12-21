import type { IconSize } from './types';

export const ICON_PX: Record<IconSize, number> = { sm: 56, md: 70, lg: 86 };

/** 与 CSS 对应的垂直预留：顶栏（搜索框 + 上下留白）与底栏（分页点）。 */
export const TOP_INSET = 84;
export const BOTTOM_INSET = 44;

export interface LayoutOptions {
  iconSize: IconSize;
  columns: number | 'auto';
  showLabels: boolean;
}

export interface LayoutMetrics {
  cols: number;
  rows: number;
  pageSize: number;
  icon: number;
  cellW: number;
  rowGap: number;
  colGap: number;
  labelH: number;
  sidePad: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 由视口尺寸 + 外观设置推导网格行列数。
 * grid 的 CSS 变量与分页 pageSize 共用这一份计算，避免「显示 35 格却按 40 分页」。
 */
export function computeLayout(
  width: number,
  height: number,
  options: LayoutOptions,
): LayoutMetrics {
  const safeWidth = Math.max(320, width);
  const safeHeight = Math.max(480, height);
  const icon = ICON_PX[options.iconSize];
  const sidePad = safeWidth < 720 ? 24 : safeWidth < 1000 ? 40 : safeWidth < 1500 ? 56 : 80;
  const colGap = options.iconSize === 'sm' ? 24 : options.iconSize === 'lg' ? 32 : 28;
  const rowGap = options.iconSize === 'sm' ? 20 : options.iconSize === 'lg' ? 28 : 24;
  const labelH = options.showLabels ? 28 : 0;
  const cellW = Math.max(icon + 44, 96);

  const minCols = safeWidth < 620 ? 3 : 4;
  const usableW = safeWidth - sidePad * 2;
  const maxCols = clamp(Math.floor((usableW + colGap) / (cellW + colGap)), minCols, 8);
  const cols =
    options.columns === 'auto'
      ? maxCols
      : clamp(Math.floor(options.columns), minCols, maxCols);

  const usableH = Math.max(120, safeHeight - TOP_INSET - BOTTOM_INSET);
  const rowUnit = icon + labelH + rowGap;
  const rows = clamp(Math.floor((usableH + rowGap) / rowUnit), 2, 8);

  return {
    cols,
    rows,
    pageSize: cols * rows,
    icon,
    cellW,
    rowGap,
    colGap,
    labelH,
    sidePad,
  };
}
