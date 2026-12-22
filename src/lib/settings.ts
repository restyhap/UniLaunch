import {
  DEFAULT_SETTINGS,
  GROUPING_MODES,
  ICON_SIZES,
  SETTINGS_STORAGE_VERSION,
  SORT_MODES,
  THEMES,
  WALLPAPERS,
} from './defaults';
import type { PersistedState, Settings, ThemeMode, UsageStat } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickOne<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const match = allowed.find((option) => option === value);
  return match ?? fallback;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0 && item.length <= 200 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function renamedMap(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) {
    return out;
  }
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw !== 'string') {
      continue;
    }
    const name = raw.trim().slice(0, 80);
    if (key.length > 0 && key.length <= 200 && name.length > 0) {
      out[key] = name;
    }
  }
  return out;
}

function usageMap(value: unknown): Record<string, UsageStat> {
  const out: Record<string, UsageStat> = {};
  if (!isRecord(value)) {
    return out;
  }
  for (const [key, raw] of Object.entries(value)) {
    if (!isRecord(raw) || key.length === 0 || key.length > 200) {
      continue;
    }
    const count = raw.count;
    const lastUsedAt = raw.lastUsedAt;
    if (
      typeof count === 'number' &&
      Number.isFinite(count) &&
      count >= 0 &&
      typeof lastUsedAt === 'number' &&
      Number.isFinite(lastUsedAt) &&
      lastUsedAt >= 0
    ) {
      out[key] = { count: Math.floor(count), lastUsedAt: Math.floor(lastUsedAt) };
    }
  }
  return out;
}

function columnsValue(value: unknown): number | 'auto' {
  if (value === 'auto') {
    return 'auto';
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 4 && value <= 16) {
    return value;
  }
  return DEFAULT_SETTINGS.columns;
}

function rowsValue(value: unknown): number | 'auto' {
  if (value === 'auto') {
    return 'auto';
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 3 && value <= 12) {
    return value;
  }
  return DEFAULT_SETTINGS.rows;
}

/**
 * 把任意来源（旧版本配置、损坏字段、null）合并为完整 Settings。
 * 缺失或类型错误的字段静默回退默认值，不让一次升级毁掉所有设置。
 */
export function mergeSettings(raw: unknown): Settings {
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    customOrder: [...DEFAULT_SETTINGS.customOrder],
    hidden: [...DEFAULT_SETTINGS.hidden],
    renamed: { ...DEFAULT_SETTINGS.renamed },
    usage: { ...DEFAULT_SETTINGS.usage },
  };
  if (!isRecord(raw)) {
    return settings;
  }
  // 兼容裸 settings 或 { version, settings } 两种形态。
  const source = isRecord(raw.settings) ? raw.settings : raw;

  settings.theme = pickOne<ThemeMode>(source.theme, THEMES, settings.theme);
  settings.wallpaper = pickOne(source.wallpaper, WALLPAPERS, settings.wallpaper);
  settings.iconSize = pickOne(source.iconSize, ICON_SIZES, settings.iconSize);
  settings.grouping = pickOne(source.grouping, GROUPING_MODES, settings.grouping);
  settings.sortBy = pickOne(source.sortBy, SORT_MODES, settings.sortBy);

  if (typeof source.backgroundBlur === 'number' && Number.isFinite(source.backgroundBlur)) {
    settings.backgroundBlur = Math.min(36, Math.max(0, Math.round(source.backgroundBlur)));
  }
  if (typeof source.showLabels === 'boolean') {
    settings.showLabels = source.showLabels;
  }
  if (typeof source.hideOnLaunch === 'boolean') {
    settings.hideOnLaunch = source.hideOnLaunch;
  }
  if (typeof source.gestureEnabled === 'boolean') {
    settings.gestureEnabled = source.gestureEnabled;
  }
  if (typeof source.globalHotkey === 'string') {
    const hotkey = source.globalHotkey.trim();
    if (hotkey.length > 0 && hotkey.length <= 64) {
      settings.globalHotkey = hotkey;
    }
  }
  settings.columns = columnsValue(source.columns);
  settings.rows = rowsValue(source.rows);
  settings.customOrder = stringList(source.customOrder);
  settings.hidden = stringList(source.hidden);
  settings.renamed = renamedMap(source.renamed);
  settings.usage = usageMap(source.usage);
  return settings;
}

export function serializeState(settings: Settings): PersistedState {
  return { version: SETTINGS_STORAGE_VERSION, settings };
}
