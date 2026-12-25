import { describe, expect, it } from 'vitest';
import {
  BOTTOM_INSET,
  computeFolderLayout,
  computeLayout,
  folderColumnCount,
  ICON_PX,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  TOP_INSET,
} from './layout';
import type { LayoutMetrics } from './layout';

function widthUsed(layout: LayoutMetrics): number {
  return layout.cols * layout.cellW + (layout.cols - 1) * layout.colGap;
}

function heightUsed(layout: LayoutMetrics): number {
  return layout.rows * (layout.icon + layout.labelH) + (layout.rows - 1) * layout.rowGap;
}

function budget(width: number, height: number, layout: LayoutMetrics) {
  return {
    usableW: width - layout.sidePad * 2,
    usableH: Math.max(120, height - TOP_INSET - BOTTOM_INSET),
  };
}

describe('computeLayout · automatic defaults', () => {
  it('matches the Launchpad-like 7×5 grid on a 1102×717 logical viewport', () => {
    const layout = computeLayout(1102, 717, {
      iconSize: 'md',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    expect(layout.cols).toBe(7);
    expect(layout.rows).toBe(5);
    expect(layout.pageSize).toBe(35);
    expect(layout.icon).toBe(ICON_PX.md);
  });

  it('expands to 8×6 on 1440×900', () => {
    const layout = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    expect(layout).toMatchObject({ cols: 8, rows: 6, pageSize: 48, icon: 70, sidePad: 56 });
  });

  it('keeps the automatic default at 8 columns and 8 rows on very large screens', () => {
    const layout = computeLayout(2560, 1440, {
      iconSize: 'md',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    expect(layout.cols).toBe(8);
    expect(layout.rows).toBe(8);
    expect(layout.pageSize).toBe(64);
  });

  it('shrinks to 6×4 on the minimum Tauri window size', () => {
    const layout = computeLayout(960, 640, {
      iconSize: 'md',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    expect(layout).toMatchObject({ cols: 6, rows: 4, pageSize: 24, sidePad: 40 });
  });

  it('changes automatic rows and page capacity with icon size', () => {
    const small = computeLayout(1440, 900, {
      iconSize: 'sm',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    const large = computeLayout(1440, 900, {
      iconSize: 'lg',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    expect(small.icon).toBeLessThan(large.icon);
    expect(small.pageSize).toBeGreaterThan(large.pageSize);
    expect(small.rows).toBe(7);
    expect(large.rows).toBe(5);
  });

  it('fits more automatic rows when labels are hidden', () => {
    const withLabels = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    const withoutLabels = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 'auto',
      rows: 'auto',
      showLabels: false,
    });
    expect(withoutLabels.rows).toBeGreaterThan(withLabels.rows);
    expect(withoutLabels.labelH).toBe(0);
  });

  it('reserves safeBottom for Sidebar bottom bar without changing width capacity', () => {
    const base = { iconSize: 'lg' as const, columns: 11 as const, rows: 'auto' as const, showLabels: true };
    const full = computeLayout(2056, 1329, base);
    const withSidebar = computeLayout(2056, 1329, { ...base, safeBottom: 160 });
    expect(full.rows).toBe(8);
    expect(withSidebar.rows).toBe(7);
    expect(withSidebar.cols).toBe(full.cols);
  });

  it('keeps reasonable minimums for tiny viewports', () => {
    const layout = computeLayout(200, 200, {
      iconSize: 'lg',
      columns: 'auto',
      rows: 'auto',
      showLabels: true,
    });
    expect(layout.cols).toBeGreaterThanOrEqual(3);
    expect(layout.rows).toBeGreaterThanOrEqual(2);
    expect(layout.pageSize).toBe(layout.cols * layout.rows);
  });

  it('reserves the macOS notch safe area before fitting automatic rows', () => {
    const base = {
      iconSize: 'md' as const,
      columns: 'auto' as const,
      rows: 'auto' as const,
      showLabels: true,
    };
    const normal = computeLayout(1440, 500, base);
    const notched = computeLayout(1440, 500, { ...base, safeTop: 38 });
    expect(normal.rows).toBe(3);
    expect(notched.rows).toBe(2);
    expect(heightUsed(notched)).toBeLessThanOrEqual(500 - TOP_INSET - 38 - BOTTOM_INSET + 0.01);
  });

  it('automatic page content fits in the viewport budget', () => {
    for (const [width, height] of [
      [960, 640],
      [1102, 717],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      const layout = computeLayout(width, height, {
        iconSize: 'md',
        columns: 'auto',
        rows: 'auto',
        showLabels: true,
      });
      const { usableW, usableH } = budget(width, height, layout);
      expect(widthUsed(layout)).toBeLessThanOrEqual(usableW + 0.01);
      expect(heightUsed(layout)).toBeLessThanOrEqual(usableH + 0.01);
    }
  });
});

describe('computeLayout · manual columns / rows', () => {
  it('honors an explicit column preference without shrinking icons when it fits', () => {
    const layout = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 5,
      rows: 'auto',
      showLabels: true,
    });
    expect(layout.cols).toBe(5);
    expect(layout.icon).toBe(70);
    expect(layout.pageSize).toBe(30);
  });

  it('supports more than 8 apps per row by shrinking icons to fit the width', () => {
    const layout = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 12,
      rows: 'auto',
      showLabels: true,
    });
    expect(layout.cols).toBe(12);
    expect(layout.icon).toBeLessThan(70);
    expect(layout.icon).toBeGreaterThanOrEqual(36);
    expect(layout.cellW).toBe(layout.icon + 44);
    const { usableW, usableH } = budget(1440, 900, layout);
    expect(widthUsed(layout)).toBeLessThanOrEqual(usableW + 0.01);
    expect(heightUsed(layout)).toBeLessThanOrEqual(usableH + 0.01);
    expect(layout.pageSize).toBe(12 * layout.rows);
  });

  it('honors an explicit 8 columns on the minimum window by shrinking icons', () => {
    const layout = computeLayout(960, 640, {
      iconSize: 'md',
      columns: 8,
      rows: 'auto',
      showLabels: true,
    });
    expect(layout.cols).toBe(8);
    expect(layout.icon).toBeLessThan(70);
    expect(layout.icon).toBeGreaterThanOrEqual(36);
    const { usableW, usableH } = budget(960, 640, layout);
    expect(widthUsed(layout)).toBeLessThanOrEqual(usableW + 0.01);
    expect(heightUsed(layout)).toBeLessThanOrEqual(usableH + 0.01);
  });

  it('supports an explicit row count and shrinks icons when needed', () => {
    const layout = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 'auto',
      rows: 8,
      showLabels: true,
    });
    expect(layout.cols).toBe(8);
    expect(layout.rows).toBe(8);
    expect(layout.pageSize).toBe(64);
    expect(layout.icon).toBeLessThan(70);
    const { usableW, usableH } = budget(1440, 900, layout);
    expect(widthUsed(layout)).toBeLessThanOrEqual(usableW + 0.01);
    expect(heightUsed(layout)).toBeLessThanOrEqual(usableH + 0.01);
  });

  it('supports dense manual columns and rows together on a large screen', () => {
    // 本机实际窗口约 2056×1215 CSS 像素。
    const width = 2056;
    const height = 1215;
    const layout = computeLayout(width, height, {
      iconSize: 'md',
      columns: 12,
      rows: 8,
      showLabels: true,
    });
    expect(layout.cols).toBe(12);
    expect(layout.rows).toBe(8);
    expect(layout.pageSize).toBe(96);
    expect(layout.icon).toBeGreaterThanOrEqual(36);
    const { usableW, usableH } = budget(width, height, layout);
    expect(widthUsed(layout)).toBeLessThanOrEqual(usableW + 0.01);
    expect(heightUsed(layout)).toBeLessThanOrEqual(usableH + 0.01);
  });

  it('clamps extreme manual requests to what fits at the minimum icon size', () => {
    const columnsLayout = computeLayout(960, 640, {
      iconSize: 'md',
      columns: MAX_COLUMNS,
      rows: 'auto',
      showLabels: true,
    });
    expect(columnsLayout.cols).toBeLessThan(MAX_COLUMNS);
    expect(columnsLayout.cols).toBeGreaterThanOrEqual(8);
    expect(columnsLayout.icon).toBeGreaterThanOrEqual(36);
    const { usableW, usableH } = budget(960, 640, columnsLayout);
    expect(widthUsed(columnsLayout)).toBeLessThanOrEqual(usableW + 0.01);
    expect(heightUsed(columnsLayout)).toBeLessThanOrEqual(usableH + 0.01);

    const rowsLayout = computeLayout(960, 640, {
      iconSize: 'md',
      columns: 'auto',
      rows: MAX_ROWS,
      showLabels: true,
    });
    expect(rowsLayout.rows).toBeLessThan(MAX_ROWS);
    expect(rowsLayout.rows).toBeGreaterThanOrEqual(4);
    expect(rowsLayout.icon).toBeGreaterThanOrEqual(36);
    const rowsBudget = budget(960, 640, rowsLayout);
    expect(widthUsed(rowsLayout)).toBeLessThanOrEqual(rowsBudget.usableW + 0.01);
    expect(heightUsed(rowsLayout)).toBeLessThanOrEqual(rowsBudget.usableH + 0.01);
  });

  it('locks grid height to the configured row count so pages stay equal-height', () => {
    const fiveRows = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 'auto',
      rows: 5,
      showLabels: true,
    });
    expect(fiveRows.rows).toBe(5);
    expect(fiveRows.gridHeight).toBe(
      5 * (fiveRows.icon + fiveRows.labelH) + 4 * fiveRows.rowGap,
    );
    expect(fiveRows.gridHeight).toBeLessThanOrEqual(
      budget(1440, 900, fiveRows).usableH + 0.01,
    );
    const fiveCols = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 5,
      rows: 'auto',
      showLabels: true,
    });
    expect(fiveCols.cols).toBe(5);
    expect(fiveCols.gridHeight).toBe(
      fiveCols.rows * (fiveCols.icon + fiveCols.labelH) + (fiveCols.rows - 1) * fiveCols.rowGap,
    );
  });

  it('never drops below the defined manual bounds', () => {
    const layout = computeLayout(1440, 900, {
      iconSize: 'md',
      columns: 1,
      rows: 1,
      showLabels: true,
    });
    expect(layout.cols).toBe(MIN_COLUMNS);
    expect(layout.rows).toBe(2);
  });
});

describe('computeFolderLayout · dynamic square folder grid', () => {
  it('grows columns as near-square: 9→3×3, 16→4×4, 25→5×5', () => {
    for (const [count, cols, rows] of [
      [2, 2, 1],
      [3, 2, 2],
      [9, 3, 3],
      [10, 4, 3],
      [16, 4, 4],
      [17, 5, 4],
      [25, 5, 5],
      [36, 6, 6],
    ] as const) {
      expect(folderColumnCount(count)).toBe(cols);
      const layout = computeFolderLayout(count, 1440, { iconSize: 'md', showLabels: true });
      expect(layout.cols).toBe(cols);
      expect(layout.rows).toBe(rows);
      expect(layout.icon).toBe(ICON_PX.md);
    }
  });

  it('widens the folder grid with member count', () => {
    const nine = computeFolderLayout(9, 1440, { iconSize: 'md', showLabels: true });
    const sixteen = computeFolderLayout(16, 1440, { iconSize: 'md', showLabels: true });
    const twentyFive = computeFolderLayout(25, 1440, { iconSize: 'md', showLabels: true });
    expect(widthUsed(nine)).toBeLessThan(widthUsed(sixteen));
    expect(widthUsed(sixteen)).toBeLessThan(widthUsed(twentyFive));
    expect(widthUsed(twentyFive)).toBeLessThanOrEqual(1400 - 52);
  });

  it('shrinks and clamps columns on a narrow window instead of overflowing the card', () => {
    const narrow = computeFolderLayout(25, 480, { iconSize: 'lg', showLabels: true });
    expect(narrow.cols).toBeLessThanOrEqual(4);
    expect(narrow.rows).toBe(Math.ceil(25 / narrow.cols));
    expect(widthUsed(narrow)).toBeLessThanOrEqual(480 - 64 - 52 + 0.01);
    expect(narrow.icon).toBeGreaterThanOrEqual(36);
  });
});
