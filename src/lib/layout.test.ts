import { describe, expect, it } from 'vitest';
import { computeLayout, ICON_PX, TOP_INSET, BOTTOM_INSET } from './layout';

describe('computeLayout', () => {
  it('matches the Launchpad-like 7×5 grid on a 1102×717 logical viewport', () => {
    const layout = computeLayout(1102, 717, { iconSize: 'md', columns: 'auto', showLabels: true });
    expect(layout.cols).toBe(7);
    expect(layout.rows).toBe(5);
    expect(layout.pageSize).toBe(35);
    expect(layout.icon).toBe(ICON_PX.md);
  });

  it('expands to 8×6 on 1440×900', () => {
    const layout = computeLayout(1440, 900, { iconSize: 'md', columns: 'auto', showLabels: true });
    expect(layout).toMatchObject({ cols: 8, rows: 6, pageSize: 48, icon: 70, sidePad: 56 });
  });

  it('caps at 8 columns on very wide screens', () => {
    const layout = computeLayout(2560, 1440, { iconSize: 'md', columns: 'auto', showLabels: true });
    expect(layout.cols).toBe(8);
    expect(layout.rows).toBe(8);
    expect(layout.pageSize).toBe(64);
  });

  it('shrinks to 6×4 on the minimum Tauri window size', () => {
    const layout = computeLayout(960, 640, { iconSize: 'md', columns: 'auto', showLabels: true });
    expect(layout).toMatchObject({ cols: 6, rows: 4, pageSize: 24, sidePad: 40 });
  });

  it('respects an explicit column preference', () => {
    const layout = computeLayout(1440, 900, { iconSize: 'md', columns: 5, showLabels: true });
    expect(layout.cols).toBe(5);
    expect(layout.pageSize).toBe(30);
  });

  it('clamps an explicit column preference that cannot fit the window', () => {
    const layout = computeLayout(960, 640, { iconSize: 'md', columns: 8, showLabels: true });
    expect(layout.cols).toBe(6);
  });

  it('changes rows and page capacity with icon size', () => {
    const small = computeLayout(1440, 900, { iconSize: 'sm', columns: 'auto', showLabels: true });
    const large = computeLayout(1440, 900, { iconSize: 'lg', columns: 'auto', showLabels: true });
    expect(small.icon).toBeLessThan(large.icon);
    expect(small.pageSize).toBeGreaterThan(large.pageSize);
    expect(small.rows).toBe(7);
    expect(large.rows).toBe(5);
  });

  it('fits more rows when labels are hidden', () => {
    const withLabels = computeLayout(1440, 900, { iconSize: 'md', columns: 'auto', showLabels: true });
    const withoutLabels = computeLayout(1440, 900, { iconSize: 'md', columns: 'auto', showLabels: false });
    expect(withoutLabels.rows).toBeGreaterThan(withLabels.rows);
    expect(withoutLabels.labelH).toBe(0);
  });

  it('keeps reasonable minimums for tiny viewports', () => {
    const layout = computeLayout(200, 200, { iconSize: 'lg', columns: 'auto', showLabels: true });
    expect(layout.cols).toBeGreaterThanOrEqual(3);
    expect(layout.rows).toBeGreaterThanOrEqual(2);
    expect(layout.pageSize).toBe(layout.cols * layout.rows);
  });

  it('the page content height fits in the vertical budget', () => {
    for (const [width, height] of [
      [960, 640],
      [1102, 717],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      const layout = computeLayout(width, height, { iconSize: 'md', columns: 'auto', showLabels: true });
      const contentHeight =
        layout.rows * layout.icon +
        layout.rows * layout.labelH +
        (layout.rows - 1) * layout.rowGap;
      expect(contentHeight).toBeLessThanOrEqual(height - TOP_INSET - BOTTOM_INSET + layout.rowGap);
    }
  });
});
