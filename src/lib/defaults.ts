import type { MessageKey } from './i18nCore';
import type {
  Category,
  GroupingMode,
  IconSize,
  Settings,
  SortMode,
  ThemeMode,
  WallpaperId,
} from './types';

export const THEME_OPTIONS: readonly { value: ThemeMode; labelKey: MessageKey }[] = [
  { value: 'system', labelKey: 'theme.system' },
  { value: 'light', labelKey: 'theme.light' },
  { value: 'dark', labelKey: 'theme.dark' },
];

export const WALLPAPER_OPTIONS: readonly { value: WallpaperId; labelKey: MessageKey }[] = [
  { value: 'frosted', labelKey: 'wp.frosted' },
  { value: 'aurora', labelKey: 'wp.aurora' },
  { value: 'dawn', labelKey: 'wp.dawn' },
  { value: 'dusk', labelKey: 'wp.dusk' },
];

export const ICON_SIZE_OPTIONS: readonly { value: IconSize; labelKey: MessageKey }[] = [
  { value: 'sm', labelKey: 'icon.sm' },
  { value: 'md', labelKey: 'icon.md' },
  { value: 'lg', labelKey: 'icon.lg' },
];

export const GROUPING_OPTIONS: readonly {
  value: GroupingMode;
  labelKey: MessageKey;
  hintKey: MessageKey;
}[] = [
  { value: 'classic', labelKey: 'groupingClassic', hintKey: 'groupingHintClassic' },
  { value: 'category', labelKey: 'groupingCategory', hintKey: 'groupingHintCategory' },
  { value: 'flat', labelKey: 'groupingFlat', hintKey: 'groupingHintFlat' },
];

export const SORT_OPTIONS: readonly { value: SortMode; labelKey: MessageKey }[] = [
  { value: 'default', labelKey: 'sort.default' },
  { value: 'name', labelKey: 'sort.name' },
  { value: 'recent', labelKey: 'sort.recent' },
  { value: 'frequency', labelKey: 'sort.frequency' },
  { value: 'custom', labelKey: 'sort.custom' },
];

export const HOTKEY_PRESETS: readonly { value: string; label: string }[] = [
  { value: 'Alt+Space', label: 'Option / Alt + Space' },
  { value: 'Ctrl+Shift+Space', label: 'Ctrl + Shift + Space' },
  { value: 'Alt+Shift+Space', label: 'Alt + Shift + Space' },
  { value: 'Ctrl+Alt+Space', label: 'Ctrl + Alt + Space' },
];

/** 分类模式下的文件夹排列顺序。 */
export const CATEGORY_ORDER: readonly Category[] = [
  'games',
  'developer',
  'media',
  'productivity',
  'social',
  'utilities',
  'other',
];

export const THEMES: readonly ThemeMode[] = ['system', 'light', 'dark'];
export const WALLPAPERS: readonly WallpaperId[] = ['frosted', 'aurora', 'dawn', 'dusk'];
export const ICON_SIZES: readonly IconSize[] = ['sm', 'md', 'lg'];
export const GROUPING_MODES: readonly GroupingMode[] = ['classic', 'category', 'flat'];
export const SORT_MODES: readonly SortMode[] = ['default', 'name', 'recent', 'frequency', 'custom'];

export const SETTINGS_STORAGE_VERSION = 2 as const;

export const DEFAULT_SETTINGS: Settings = {
  language: 'zh-CN',
  theme: 'system',
  wallpaper: 'frosted',
  // 默认使用用户当前调校的透明磨砂参数（2026-12-24）。
  frostAuto: false,
  frostOpacity: 55,
  frostClarity: 14,
  frostBlur: 30,
  frostTexture: 34,
  // 深色主题单独校准：低雾面亮度、弱白色颗粒、略高桌面透出与模糊，避免发灰发白。
  frostDarkOpacity: 38,
  frostDarkClarity: 20,
  frostDarkBlur: 32,
  frostDarkTexture: 22,
  backgroundBlur: 15,
  iconSize: 'md',
  showLabels: true,
  columns: 'auto',
  rows: 'auto',
  // 0.2.6 起初始默认全部平铺；文件夹由用户拖动应用自行创建。
  grouping: 'flat',
  sortBy: 'default',
  globalHotkey: 'Alt+Space',
  hideOnLaunch: true,
  gestureEnabled: true,
  customOrder: [],
  customFolders: [],
  hidden: [],
  renamed: {},
  usage: {},
};
