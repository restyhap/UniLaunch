import { describe, expect, it } from 'vitest';
import { autoFrostValues, effectiveFrostValues } from './frost';
import { DEFAULT_SETTINGS } from './defaults';
import { mergeSettings } from './settings';

describe('frosted wallpaper parameters', () => {
  it('derives automatic opacity from background blur and keeps balanced clarity', () => {
    expect(autoFrostValues(0)).toEqual({ opacity: 14, clarity: 55 });
    expect(autoFrostValues(16)).toEqual({ opacity: 30, clarity: 55 });
    expect(autoFrostValues(36)).toEqual({ opacity: 50, clarity: 55 });
    expect(autoFrostValues(100)).toEqual({ opacity: 50, clarity: 55 });
    expect(effectiveFrostValues(DEFAULT_SETTINGS)).toEqual({ opacity: 30, clarity: 55 });
  });

  it('uses manual values with clamping when auto tune is off', () => {
    expect(
      effectiveFrostValues({ ...DEFAULT_SETTINGS, frostAuto: false, frostOpacity: 68, frostClarity: 82 }),
    ).toEqual({ opacity: 68, clarity: 82 });
    expect(
      effectiveFrostValues({ ...DEFAULT_SETTINGS, frostAuto: false, frostOpacity: -5, frostClarity: 140 }),
    ).toEqual({ opacity: 0, clarity: 100 });
  });

  it('merges persisted frost parameters with defaults and clamps invalid values', () => {
    const merged = mergeSettings({
      frostAuto: false,
      frostOpacity: 150,
      frostClarity: -20,
    });
    expect(merged.frostAuto).toBe(false);
    expect(merged.frostOpacity).toBe(100);
    expect(merged.frostClarity).toBe(0);
    expect(mergeSettings({}).frostAuto).toBe(true);
  });
});
