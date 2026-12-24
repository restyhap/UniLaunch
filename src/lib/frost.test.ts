import { describe, expect, it } from 'vitest';
import { autoFrostValues, effectiveFrostValues } from './frost';
import { DEFAULT_SETTINGS } from './defaults';
import { mergeSettings } from './settings';

describe('frosted wallpaper parameters', () => {
  it('locks automatic values to the confirmed screenshot preset so default look never drifts', () => {
    const confirmed = { opacity: 55, clarity: 14, blur: 30, texture: 34 };
    expect(autoFrostValues(0)).toEqual(confirmed);
    expect(autoFrostValues(15)).toEqual(confirmed);
    expect(autoFrostValues(36)).toEqual(confirmed);
    expect(autoFrostValues(100)).toEqual(confirmed);
    expect(effectiveFrostValues(DEFAULT_SETTINGS)).toEqual(confirmed);
    expect(effectiveFrostValues({ ...DEFAULT_SETTINGS, frostAuto: true })).toEqual(confirmed);
    expect(
      effectiveFrostValues({ ...DEFAULT_SETTINGS, frostAuto: true, backgroundBlur: 36 }),
    ).toEqual(confirmed);
  });

  it('keeps manual blur and grain independent from brightness and clamps ranges', () => {
    expect(
      effectiveFrostValues({
        ...DEFAULT_SETTINGS,
        frostAuto: false,
        frostOpacity: 68,
        frostClarity: 82,
        frostBlur: 7,
        frostTexture: 90,
      }),
    ).toEqual({ opacity: 68, clarity: 82, blur: 7, texture: 90 });
    expect(
      effectiveFrostValues({
        ...DEFAULT_SETTINGS,
        frostAuto: false,
        frostOpacity: -5,
        frostClarity: 140,
        frostBlur: 120,
        frostTexture: -20,
      }),
    ).toEqual({ opacity: 0, clarity: 100, blur: 60, texture: 0 });
  });

  it('merges persisted frost parameters with defaults and clamps invalid values', () => {
    const merged = mergeSettings({
      frostAuto: false,
      frostOpacity: 150,
      frostClarity: -20,
      frostBlur: 120,
      frostTexture: -20,
    });
    expect(merged.frostAuto).toBe(false);
    expect(merged.frostOpacity).toBe(100);
    expect(merged.frostClarity).toBe(0);
    expect(merged.frostBlur).toBe(60);
    expect(merged.frostTexture).toBe(0);
    expect(mergeSettings({}).frostAuto).toBe(false);
    expect(mergeSettings({}).frostBlur).toBe(30);
    expect(mergeSettings({}).frostTexture).toBe(34);
    expect(mergeSettings({}).frostOpacity).toBe(55);
    expect(mergeSettings({}).frostClarity).toBe(14);
  });
});
