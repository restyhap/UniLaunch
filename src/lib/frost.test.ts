import { describe, expect, it } from 'vitest';
import { autoFrostValues, effectiveFrostValues } from './frost';
import { DEFAULT_SETTINGS } from './defaults';
import { mergeSettings } from './settings';

describe('frosted wallpaper parameters', () => {
  it('locks automatic light values to the confirmed preset and gives dark its own calibrated preset', () => {
    const light = { opacity: 55, clarity: 14, blur: 30, texture: 34 };
    const dark = { opacity: 38, clarity: 20, blur: 32, texture: 22 };
    expect(autoFrostValues(0)).toEqual(light);
    expect(autoFrostValues(15)).toEqual(light);
    expect(autoFrostValues(36)).toEqual(light);
    expect(autoFrostValues(100)).toEqual(light);
    expect(autoFrostValues(0, 'dark')).toEqual(dark);
    expect(autoFrostValues(36, 'dark')).toEqual(dark);
    expect(effectiveFrostValues(DEFAULT_SETTINGS)).toEqual(light);
    expect(effectiveFrostValues(DEFAULT_SETTINGS, 'dark')).toEqual(dark);
    expect(effectiveFrostValues({ ...DEFAULT_SETTINGS, frostAuto: true })).toEqual(light);
    expect(effectiveFrostValues({ ...DEFAULT_SETTINGS, frostAuto: true }, 'dark')).toEqual(dark);
    expect(
      effectiveFrostValues({ ...DEFAULT_SETTINGS, frostAuto: true, backgroundBlur: 36 }, 'dark'),
    ).toEqual(dark);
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

  it('uses separate manual parameters per theme without leaking light values into dark', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      frostAuto: false,
      frostOpacity: 68,
      frostClarity: 82,
      frostBlur: 7,
      frostTexture: 90,
      frostDarkOpacity: 31,
      frostDarkClarity: 27,
      frostDarkBlur: 41,
      frostDarkTexture: 18,
    };
    expect(effectiveFrostValues(settings, 'light')).toEqual({ opacity: 68, clarity: 82, blur: 7, texture: 90 });
    expect(effectiveFrostValues(settings, 'dark')).toEqual({ opacity: 31, clarity: 27, blur: 41, texture: 18 });
    expect(
      effectiveFrostValues(
        { ...settings, frostDarkOpacity: -5, frostDarkClarity: 140, frostDarkBlur: 120, frostDarkTexture: -20 },
        'dark',
      ),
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
    const mergedDark = mergeSettings({
      frostDarkOpacity: 150,
      frostDarkClarity: -20,
      frostDarkBlur: 120,
      frostDarkTexture: -20,
    });
    expect(mergedDark.frostDarkOpacity).toBe(100);
    expect(mergedDark.frostDarkClarity).toBe(0);
    expect(mergedDark.frostDarkBlur).toBe(60);
    expect(mergedDark.frostDarkTexture).toBe(0);
    expect(mergeSettings({}).frostDarkOpacity).toBe(38);
    expect(mergeSettings({}).frostDarkClarity).toBe(20);
    expect(mergeSettings({}).frostDarkBlur).toBe(32);
    expect(mergeSettings({}).frostDarkTexture).toBe(22);
    // 旧配置只有浅色字段时，浅色保持用户值，深色回退独立默认值。
    const legacy = mergeSettings({ frostOpacity: 72, frostTexture: 12 });
    expect(legacy.frostOpacity).toBe(72);
    expect(legacy.frostDarkTexture).toBe(22);
  });
});
