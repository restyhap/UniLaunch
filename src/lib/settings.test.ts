import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './defaults';
import { mergeSettings, serializeState } from './settings';

describe('mergeSettings', () => {
  it('returns defaults for null, primitives and arrays', () => {
    for (const raw of [null, undefined, 1, 'x', true, []]) {
      expect(mergeSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('returns fresh nested containers every call', () => {
    const first = mergeSettings({ customFolders: [{ id: 'custom:a', name: '组', appIds: ['x'] }] });
    first.customOrder.push('y');
    first.customFolders[0]?.appIds.push('z');
    first.hidden.push('y');
    first.renamed.z = 'Z';
    const second = mergeSettings(null);
    expect(second.customOrder).toEqual([]);
    expect(second.customFolders).toEqual([]);
    expect(second.hidden).toEqual([]);
    expect(second.renamed).toEqual({});
  });

  it('keeps valid values from a wrapped persisted state', () => {
    const raw = {
      version: 1,
      settings: {
        theme: 'dark',
        wallpaper: 'dusk',
        backgroundBlur: 24,
        iconSize: 'lg',
        showLabels: false,
        columns: 6,
        rows: 8,
        grouping: 'category',
        sortBy: 'recent',
        globalHotkey: 'Ctrl+Shift+Space',
        hideOnLaunch: false,
        gestureEnabled: false,
        customOrder: ['a', 'b', 'a'],
        hidden: ['c', 'c', 42],
        renamed: { a: '  Alpha  ', bad: 5, empty: '   ' },
        usage: {
          a: { count: 3, lastUsedAt: 1234 },
          bad: { count: -1, lastUsedAt: 0 },
          nan: { count: 'x', lastUsedAt: 0 },
        },
      },
    };
    const settings = mergeSettings(raw);
    expect(settings).toMatchObject({
      theme: 'dark',
      wallpaper: 'dusk',
      backgroundBlur: 24,
      iconSize: 'lg',
      showLabels: false,
      columns: 6,
      rows: 8,
      grouping: 'category',
      sortBy: 'recent',
      globalHotkey: 'Ctrl+Shift+Space',
      hideOnLaunch: false,
      gestureEnabled: false,
      customOrder: ['a', 'b'],
      hidden: ['c'],
      renamed: { a: 'Alpha' },
      usage: { a: { count: 3, lastUsedAt: 1234 } },
    });
  });

  it('defaults the trackpad gesture flag to enabled and rejects non-booleans', () => {
    expect(mergeSettings({}).gestureEnabled).toBe(true);
    expect(mergeSettings({ gestureEnabled: false }).gestureEnabled).toBe(false);
    expect(mergeSettings({ gestureEnabled: true }).gestureEnabled).toBe(true);
    expect(mergeSettings({ gestureEnabled: 'no' }).gestureEnabled).toBe(true);
    expect(mergeSettings({ gestureEnabled: 0 }).gestureEnabled).toBe(true);
  });

  it('accepts a bare settings object for forward compatibility', () => {
    expect(mergeSettings({ theme: 'light', iconSize: 'sm' })).toMatchObject({
      theme: 'light',
      iconSize: 'sm',
    });
  });

  it('falls back on unknown enum values and invalid numbers', () => {
    const settings = mergeSettings({
      theme: 'neon',
      wallpaper: 'void',
      iconSize: 'xl',
      grouping: 'chaos',
      sortBy: 'magic',
      backgroundBlur: 999,
      columns: 99,
      globalHotkey: '   ',
    });
    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(settings.wallpaper).toBe(DEFAULT_SETTINGS.wallpaper);
    expect(settings.iconSize).toBe(DEFAULT_SETTINGS.iconSize);
    expect(settings.grouping).toBe(DEFAULT_SETTINGS.grouping);
    expect(settings.sortBy).toBe(DEFAULT_SETTINGS.sortBy);
    expect(settings.backgroundBlur).toBe(36);
    expect(settings.columns).toBe('auto');
    expect(settings.globalHotkey).toBe(DEFAULT_SETTINGS.globalHotkey);
  });

  it('clamps blur and only permits columns 4–16 and rows 3–12', () => {
    expect(mergeSettings({ backgroundBlur: -10 }).backgroundBlur).toBe(0);
    expect(mergeSettings({ backgroundBlur: 12.6 }).backgroundBlur).toBe(13);
    expect(mergeSettings({ columns: 3 }).columns).toBe('auto');
    expect(mergeSettings({ columns: 17 }).columns).toBe('auto');
    expect(mergeSettings({ columns: 4 }).columns).toBe(4);
    expect(mergeSettings({ columns: 12 }).columns).toBe(12);
    expect(mergeSettings({ columns: 16 }).columns).toBe(16);
    expect(mergeSettings({ columns: 6.5 }).columns).toBe('auto');
    expect(mergeSettings({ rows: 2 }).rows).toBe('auto');
    expect(mergeSettings({ rows: 13 }).rows).toBe('auto');
    expect(mergeSettings({ rows: 3 }).rows).toBe(3);
    expect(mergeSettings({ rows: 8 }).rows).toBe(8);
    expect(mergeSettings({ rows: 12 }).rows).toBe(12);
    expect(mergeSettings({ rows: 5.5 }).rows).toBe('auto');
    expect(mergeSettings({}).rows).toBe('auto');
  });

  it('serializes a versioned payload that round-trips', () => {
    const settings = mergeSettings({
      theme: 'light',
      hidden: ['a'],
      customFolders: [{ id: 'custom:1', name: ' 设计组 ', appIds: ['a', 'b', 'a'] }],
    });
    const payload = serializeState(settings);
    expect(payload.version).toBe(2);
    expect(settings.customFolders).toEqual([{ id: 'custom:1', name: '设计组', appIds: ['a', 'b'] }]);
    expect(mergeSettings(payload)).toEqual(settings);
  });

  it('migrates legacy v1 default classic grouping to flat and validates custom folders', () => {
    const migrated = mergeSettings({
      version: 1,
      settings: { grouping: 'classic' },
    });
    expect(migrated.grouping).toBe('flat');
    expect(mergeSettings({ version: 1, settings: { grouping: 'category' } }).grouping).toBe('category');

    const sanitized = mergeSettings({
      customFolders: [
        { id: 'custom:a', name: '  工作  ', appIds: ['one', 'two', 'one'] },
        { id: 'custom:a', name: '重复 id', appIds: ['three'] },
        { id: 'custom:b', name: '   ', appIds: ['four'] },
        { id: 'custom:c', name: '空成员', appIds: [] },
        { id: 'custom:d', name: '去重', appIds: ['two', 42, 'three'] },
        'bad',
      ],
    });
    expect(sanitized.customFolders).toEqual([
      { id: 'custom:a', name: '工作', appIds: ['one', 'two'] },
      { id: 'custom:d', name: '去重', appIds: ['three'] },
    ]);
  });
});
