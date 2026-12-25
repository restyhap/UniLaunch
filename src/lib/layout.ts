import type { IconSize } from './types';

export const ICON_PX: Record<IconSize, number> = { sm: 56, md: 70, lg: 86 };

/** 与 CSS 对应的垂直预留：顶栏（搜索框 + 上下留白）与底栏（分页点）。 */
export const TOP_INSET = 84;
export const BOTTOM_INSET = 44;

/** 设置里可手动选择的每行 / 每列应用数范围。 */
export const MIN_COLUMNS = 4;
export const MAX_COLUMNS = 16;
export const MIN_ROWS = 3;
export const MAX_ROWS = 12;

/** 自动模式保持启动台原生观感：最多 8 列、8 行。 */
const AUTO_MAX_COLUMNS = 8;
const AUTO_MAX_ROWS = 8;

/** 用户手动要求很密的网格时，图标最多缩小到这个尺寸；再小就限制行列数。 */
const MIN_ICON_PX = 36;
const LABEL_HEIGHT = 28;

export interface LayoutOptions {
  iconSize: IconSize;
  columns: number | 'auto';
  rows: number | 'auto';
  showLabels: boolean;
  /** 屏幕顶部安全区高度（刘海/菜单栏区域，pts），避免顶栏搜索框被遮挡。 */
  safeTop?: number;
  /** macOS 使用 Sidebar 等底栏替代工具时，为底部浮层预留的像素高度。 */
  safeBottom?: number;
}

export interface LayoutMetrics {
  cols: number;
  rows: number;
  pageSize: number;
  /** 实际用于渲染的图标边长；手动增大行列数时可能小于 ICON_PX[iconSize]。 */
  icon: number;
  cellW: number;
  rowGap: number;
  colGap: number;
  labelH: number;
  sidePad: number;
  /** 按配置行数计算出的固定网格高度（含行距），用于上下居中且分页高度不随内容跳动。 */
  gridHeight: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function columnGapFor(icon: number): number {
  return clamp(Math.round(icon * 0.4), 6, 32);
}

function rowGapFor(icon: number): number {
  return clamp(Math.round(icon * 0.34), 6, 28);
}

function cellWidthFor(icon: number): number {
  return icon + 44;
}

/**
 * 由视口尺寸 + 外观/布局设置推导网格行列数与实际图标尺寸。
 * - `auto` 行列沿用原始自动算法（最多 8×8）；
 * - 手动指定更多行列时，优先缩小图标与间距以塞进屏幕，最小 36px；仍放不下则夹紧到可容纳的行列数。
 * grid 的 CSS 变量与分页 pageSize 共用这一份计算，避免「显示 35 格却按 40 分页」。
 */
export function computeLayout(
  width: number,
  height: number,
  options: LayoutOptions,
): LayoutMetrics {
  const safeWidth = Math.max(320, width);
  const safeHeight = Math.max(480, height);
  const baseIcon = ICON_PX[options.iconSize];
  const sidePad = safeWidth < 720 ? 24 : safeWidth < 1000 ? 40 : safeWidth < 1500 ? 56 : 80;
  const labelH = options.showLabels ? LABEL_HEIGHT : 0;
  const safeTop = Math.max(0, Math.min(120, Math.round(options.safeTop ?? 0)));
  const safeBottom = Math.max(0, Math.min(200, Math.round(options.safeBottom ?? 0)));
  const usableW = Math.max(0, safeWidth - sidePad * 2);
  const usableH = Math.max(120, safeHeight - TOP_INSET - safeTop - BOTTOM_INSET - safeBottom);

  const baseColGap = columnGapFor(baseIcon);
  const baseRowGap = rowGapFor(baseIcon);
  const baseCellW = cellWidthFor(baseIcon);
  const minCols = safeWidth < 620 ? 3 : MIN_COLUMNS;

  const autoCols = clamp(
    Math.floor((usableW + baseColGap) / (baseCellW + baseColGap)),
    minCols,
    AUTO_MAX_COLUMNS,
  );
  const autoRows = clamp(
    Math.floor((usableH + baseRowGap) / (baseIcon + labelH + baseRowGap)),
    2,
    AUTO_MAX_ROWS,
  );

  let cols =
    options.columns === 'auto'
      ? autoCols
      : clamp(Math.floor(options.columns), minCols, MAX_COLUMNS);
  let rows =
    options.rows === 'auto' ? autoRows : clamp(Math.floor(options.rows), 2, MAX_ROWS);

  const fits = (icon: number): boolean => {
    const colGap = columnGapFor(icon);
    const rowGap = rowGapFor(icon);
    const cellW = cellWidthFor(icon);
    const widthNeeded = cols * cellW + (cols - 1) * colGap;
    const heightNeeded = rows * (icon + labelH) + (rows - 1) * rowGap;
    return widthNeeded <= usableW + 0.01 && heightNeeded <= usableH + 0.01;
  };

  let icon = baseIcon;
  if (!fits(baseIcon)) {
    // 极端手动设置：先夹紧到最小图标仍能容纳的行列数，再找能同时容纳行列的最大图标。
    const minColGap = columnGapFor(MIN_ICON_PX);
    const minCellW = cellWidthFor(MIN_ICON_PX);
    const minRowGap = rowGapFor(MIN_ICON_PX);
    if (options.columns !== 'auto') {
      const maxColsAtMin = Math.max(
        minCols,
        Math.floor((usableW + minColGap) / (minCellW + minColGap)),
      );
      cols = Math.min(cols, maxColsAtMin);
    }
    if (options.rows !== 'auto') {
      const maxRowsAtMin = Math.max(
        2,
        Math.floor((usableH + minRowGap) / (MIN_ICON_PX + labelH + minRowGap)),
      );
      rows = Math.min(rows, maxRowsAtMin);
    }
    icon = MIN_ICON_PX;
    for (let candidate = baseIcon; candidate >= MIN_ICON_PX; candidate -= 1) {
      if (fits(candidate)) {
        icon = candidate;
        break;
      }
    }
  }

  const colGap = columnGapFor(icon);
  const rowGap = rowGapFor(icon);
  const cellW = cellWidthFor(icon);
  const gridHeight = rows * (icon + labelH) + (rows - 1) * rowGap;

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
    gridHeight,
  };
}

/** 文件夹弹窗网格的最大列数（更大的文件夹继续增加行数并允许滚动）。 */
export const MAX_FOLDER_COLUMNS = 12;

/** 文件夹弹窗按成员数取近似方阵列数：9→3、16→4、25→5、10→4×3。 */
export function folderColumnCount(count: number): number {
  const safe = Math.max(1, Math.floor(count));
  return Math.min(MAX_FOLDER_COLUMNS, Math.ceil(Math.sqrt(safe)));
}

/**
 * 文件夹弹窗专用布局：列数随成员数增长，宽度随列数增长；极窄视口或超大文件夹时
 * 先缩小图标，仍放不下则夹紧列数，保证卡片不超过窗口宽度。
 */
export function computeFolderLayout(
  count: number,
  viewportWidth: number,
  options: { iconSize: IconSize; showLabels: boolean },
): LayoutMetrics {
  const safeCount = Math.max(1, Math.floor(count));
  const cardMaxWidth = Math.max(320, Math.min(viewportWidth - 64, 1400));
  // 卡片左右内边距 24*2 + 滚动区左右 2*2。
  const contentMaxWidth = Math.max(200, cardMaxWidth - 52);
  let cols = folderColumnCount(safeCount);

  const minColGap = columnGapFor(MIN_ICON_PX);
  const minCellW = cellWidthFor(MIN_ICON_PX);
  const maxColsAtMin = Math.max(
    1,
    Math.floor((contentMaxWidth + minColGap) / (minCellW + minColGap)),
  );
  cols = Math.min(cols, maxColsAtMin, MAX_FOLDER_COLUMNS);

  const fits = (candidateIcon: number): boolean => {
    const colGap = columnGapFor(candidateIcon);
    const cellW = cellWidthFor(candidateIcon);
    return cols * cellW + (cols - 1) * colGap <= contentMaxWidth + 0.01;
  };

  const baseIcon = ICON_PX[options.iconSize];
  let icon = baseIcon;
  if (!fits(icon)) {
    icon = MIN_ICON_PX;
    for (let candidate = baseIcon; candidate >= MIN_ICON_PX; candidate -= 1) {
      if (fits(candidate)) {
        icon = candidate;
        break;
      }
    }
  }

  const colGap = columnGapFor(icon);
  const rowGap = rowGapFor(icon);
  const cellW = cellWidthFor(icon);
  const labelH = options.showLabels ? LABEL_HEIGHT : 0;
  const rows = Math.max(1, Math.ceil(safeCount / cols));
  const gridHeight = rows * (icon + labelH) + (rows - 1) * rowGap;

  return {
    cols,
    rows,
    pageSize: cols * rows,
    icon,
    cellW,
    rowGap,
    colGap,
    labelH,
    sidePad: 0,
    gridHeight,
  };
}
