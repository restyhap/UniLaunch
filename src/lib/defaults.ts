import type {
  Category,
  GroupingMode,
  IconSize,
  Settings,
  SortMode,
  ThemeMode,
  WallpaperId,
} from './types';

export const THEME_OPTIONS: readonly { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

export const WALLPAPER_OPTIONS: readonly { value: WallpaperId; label: string }[] = [
  { value: 'aurora', label: '极光' },
  { value: 'dawn', label: '晨雾' },
  { value: 'dusk', label: '暮色' },
  { value: 'graphite', label: '石墨' },
];

export const ICON_SIZE_OPTIONS: readonly { value: IconSize; label: string }[] = [
  { value: 'sm', label: '小' },
  { value: 'md', label: '中' },
  { value: 'lg', label: '大' },
];

export const GROUPING_OPTIONS: readonly { value: GroupingMode; label: string; hint: string }[] = [
  {
    value: 'classic',
    label: '经典自动分组',
    hint: '旧版方式：只把系统「实用工具」自动折叠为文件夹；不影响手动创建的自定义文件夹。',
  },
  {
    value: 'category',
    label: '按类别自动分组',
    hint: '旧版方式：同一类别达到 2 个应用时自动折叠；不影响手动创建的自定义文件夹。',
  },
  {
    value: 'flat',
    label: '全部平铺（默认）',
    hint: '所有应用平铺显示；拖动应用图标到另一个应用上即可创建自定义文件夹（仅保存在 UniLaunch，不修改系统布局）。',
  },
];

export const SORT_OPTIONS: readonly { value: SortMode; label: string }[] = [
  { value: 'default', label: '推荐顺序' },
  { value: 'name', label: '名称 A → Z' },
  { value: 'recent', label: '最近使用' },
  { value: 'custom', label: '自定义顺序' },
];

export const HOTKEY_PRESETS: readonly { value: string; label: string }[] = [
  { value: 'Alt+Space', label: '默认（Option / Alt + Space）' },
  { value: 'Ctrl+Shift+Space', label: 'Ctrl + Shift + Space' },
  { value: 'Alt+Shift+Space', label: 'Alt + Shift + Space' },
  { value: 'Ctrl+Alt+Space', label: 'Ctrl + Alt + Space' },
];

export const CATEGORY_LABEL: Record<Category, string> = {
  productivity: '效率办公',
  developer: '开发工具',
  utilities: '实用工具',
  games: '游戏娱乐',
  media: '影音创作',
  social: '社交通讯',
  other: '其他应用',
};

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
export const WALLPAPERS: readonly WallpaperId[] = ['aurora', 'dawn', 'dusk', 'graphite'];
export const ICON_SIZES: readonly IconSize[] = ['sm', 'md', 'lg'];
export const GROUPING_MODES: readonly GroupingMode[] = ['classic', 'category', 'flat'];
export const SORT_MODES: readonly SortMode[] = ['default', 'name', 'recent', 'custom'];

export const SETTINGS_STORAGE_VERSION = 2 as const;

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  wallpaper: 'aurora',
  backgroundBlur: 16,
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
