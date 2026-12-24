import { describe, expect, it } from 'vitest';
import { autoFrostValues, effectiveFrostValues } from './frost';
import { DEFAULT_SETTINGS } from './defaults';
import { mergeSettings } from './settings';

describe('frosted wallpaper parameters', () => {
  it('derives real blur, grain texture and mist brightness independently from background blur', () => {
    expect(autoFrostValues(0)).toEqual({ opacity: 14, clarity: 55, blur: 8, texture: 30 });
    expect(autoFrostValues(16)).toEqual({ opacity: 25, clarity: 55, blur: 22, texture: 43 });
    expect(autoFrostValues(36)).toEqual({ opacity: 38, clarity: 55, blur: 40, texture: 60 });
    expect(autoFrostValues(100)).toEqual({ opacity: 38, clarity: 55, blur: 40, texture: 60 });
    expect(effectiveFrostValues(DEFAULT_SETTINGS)).toEqual({
      opacity: 51,
      clarity: 20,
      blur: 20,
      texture: 30,
    });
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
    expect(mergeSettings({}).frostBlur).toBe(20);
    expect(mergeSettings({}).frostTexture).toBe(30);
    expect(mergeSettings({}).frostOpacity).toBe(51);
    expect(mergeSettings({}).frostClarity).toBe(20);
  });
});
