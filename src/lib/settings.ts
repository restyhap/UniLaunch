import {
  DEFAULT_SETTINGS,
  GROUPING_MODES,
  ICON_SIZES,
  SETTINGS_STORAGE_VERSION,
  SORT_MODES,
  THEMES,
  WALLPAPERS,
} from './defaults';
import type { CustomFolder, PersistedState, Settings, ThemeMode, UsageStat } from './types';
import { LANGUAGE_CODES } from './i18nCore';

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

function customFoldersList(value: unknown): CustomFolder[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seenFolderIds = new Set<string>();
  const claimedApps = new Set<string>();
  const out: CustomFolder[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') {
      continue;
    }
    const id = raw.id.trim().slice(0, 80);
    const name = raw.name.trim().slice(0, 40);
    if (id.length === 0 || name.length === 0 || seenFolderIds.has(id)) {
      continue;
    }
    const appIds = stringList(raw.appIds).filter((appId) => !claimedApps.has(appId));
    if (appIds.length === 0) {
      continue;
    }
    seenFolderIds.add(id);
    for (const appId of appIds) {
      claimedApps.add(appId);
    }
    out.push({ id, name, appIds });
    if (out.length >= 100) {
      break;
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
    customFolders: DEFAULT_SETTINGS.customFolders.map((folder) => ({
      ...folder,
      appIds: [...folder.appIds],
    })),
    hidden: [...DEFAULT_SETTINGS.hidden],
    renamed: { ...DEFAULT_SETTINGS.renamed },
    usage: { ...DEFAULT_SETTINGS.usage },
  };
  if (!isRecord(raw)) {
    return settings;
  }
  // 兼容裸 settings 或 { version, settings } 两种形态。
  const source = isRecord(raw.settings) ? raw.settings : raw;
  const wrappedVersion =
    isRecord(raw.settings) && typeof raw.version === 'number' ? raw.version : null;

  settings.language = pickOne(source.language, LANGUAGE_CODES, settings.language);
  settings.theme = pickOne<ThemeMode>(source.theme, THEMES, settings.theme);
  // 旧版「石墨」壁纸已移除，迁移到透明磨砂效果。
  settings.wallpaper =
    source.wallpaper === 'graphite'
      ? 'frosted'
      : pickOne(source.wallpaper, WALLPAPERS, settings.wallpaper);
  settings.iconSize = pickOne(source.iconSize, ICON_SIZES, settings.iconSize);
  // 旧版本（v1）默认会折叠「实用工具」；v2 迁移为默认全部平铺，用户之后仍可在设置里改回经典。
  settings.grouping =
    wrappedVersion !== null && wrappedVersion < 2 && source.grouping === 'classic'
      ? 'flat'
      : pickOne(source.grouping, GROUPING_MODES, settings.grouping);
  settings.sortBy = pickOne(source.sortBy, SORT_MODES, settings.sortBy);

  if (typeof source.backgroundBlur === 'number' && Number.isFinite(source.backgroundBlur)) {
    settings.backgroundBlur = Math.min(36, Math.max(0, Math.round(source.backgroundBlur)));
  }
  if (typeof source.frostAuto === 'boolean') {
    settings.frostAuto = source.frostAuto;
  }
  if (typeof source.frostOpacity === 'number' && Number.isFinite(source.frostOpacity)) {
    settings.frostOpacity = Math.min(100, Math.max(0, Math.round(source.frostOpacity)));
  }
  if (typeof source.frostClarity === 'number' && Number.isFinite(source.frostClarity)) {
    settings.frostClarity = Math.min(100, Math.max(0, Math.round(source.frostClarity)));
  }
  if (typeof source.frostBlur === 'number' && Number.isFinite(source.frostBlur)) {
    settings.frostBlur = Math.min(60, Math.max(0, Math.round(source.frostBlur)));
  }
  if (typeof source.frostTexture === 'number' && Number.isFinite(source.frostTexture)) {
    settings.frostTexture = Math.min(100, Math.max(0, Math.round(source.frostTexture)));
  }
  if (typeof source.frostDarkOpacity === 'number' && Number.isFinite(source.frostDarkOpacity)) {
    settings.frostDarkOpacity = Math.min(100, Math.max(0, Math.round(source.frostDarkOpacity)));
  }
  if (typeof source.frostDarkClarity === 'number' && Number.isFinite(source.frostDarkClarity)) {
    settings.frostDarkClarity = Math.min(100, Math.max(0, Math.round(source.frostDarkClarity)));
  }
  if (typeof source.frostDarkBlur === 'number' && Number.isFinite(source.frostDarkBlur)) {
    settings.frostDarkBlur = Math.min(60, Math.max(0, Math.round(source.frostDarkBlur)));
  }
  if (typeof source.frostDarkTexture === 'number' && Number.isFinite(source.frostDarkTexture)) {
    settings.frostDarkTexture = Math.min(100, Math.max(0, Math.round(source.frostDarkTexture)));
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
  settings.customFolders = customFoldersList(source.customFolders);
  settings.hidden = stringList(source.hidden);
  settings.renamed = renamedMap(source.renamed);
  settings.usage = usageMap(source.usage);
  return settings;
}

export function serializeState(settings: Settings): PersistedState {
  return { version: SETTINGS_STORAGE_VERSION, settings };
}
