export type Category =
  | 'productivity'
  | 'developer'
  | 'utilities'
  | 'games'
  | 'media'
  | 'social'
  | 'other';

export interface AppEntry {
  id: string;
  name: string;
  /** 按 UniLaunch 语言代码索引的 app bundle 本地化名称（macOS: loctable / lproj）。 */
  localizedNames?: Record<string, string>;
  path: string;
  bundleId: string | null;
  icon: string | null;
  category: Category;
  isSystem: boolean;
  source: string;
}

export interface ScanResult {
  apps: AppEntry[];
  scannedAt: number;
  platform: string;
}

import type { LanguageCode } from './i18nCore';

export type ThemeMode = 'system' | 'light' | 'dark';
export type WallpaperId = 'aurora' | 'dawn' | 'dusk' | 'frosted';

/** 透明磨砂壁纸参数（0–100）。 */
export interface FrostSettings {
  frostAuto: boolean;
  /** 透明磨砂：雾面亮度（0–100，仅白雾明暗，不改变模糊/颗粒）。 */
  frostOpacity: number;
  /** 透明磨砂：桌面透出（0–100，原生毛玻璃层 alpha 与暗角）。 */
  frostClarity: number;
  /** 透明磨砂：真实背景高斯模糊半径（px，0–60）。 */
  frostBlur: number;
  /** 透明磨砂：磨砂颗粒与霜纹强度（0–100）。 */
  frostTexture: number;
  /** 深色主题：雾面亮度 / 桌面透出 / 背景模糊 / 颗粒霜纹。 */
  frostDarkOpacity: number;
  frostDarkClarity: number;
  frostDarkBlur: number;
  frostDarkTexture: number;
}
export type IconSize = 'sm' | 'md' | 'lg';
export type SortMode = 'default' | 'name' | 'recent' | 'frequency' | 'custom';
export type GroupingMode = 'classic' | 'category' | 'flat';

export interface UsageStat {
  count: number;
  lastUsedAt: number;
}

/** 用户拖拽创建的自定义文件夹：只保存在 UniLaunch 设置中，不移动应用或改变系统布局。 */
export interface CustomFolder {
  id: string;
  name: string;
  appIds: string[];
}

export interface Settings {
  /** 界面语言（9 种常用语言，不含日文）。 */
  language: LanguageCode;
  theme: ThemeMode;
  wallpaper: WallpaperId;
  /** 透明磨砂参数；仅 wallpaper==='frosted' 时显示并可调。 */
  frostAuto: boolean;
  /** 雾面亮度（0–100，仅白雾明暗，不改变模糊/颗粒）。 */
  frostOpacity: number;
  /** 桌面透出（0–100，原生毛玻璃层 alpha 与暗角）。 */
  frostClarity: number;
  /** 真实背景高斯模糊半径（px，0–60）。 */
  frostBlur: number;
  /** 磨砂颗粒与霜纹强度（0–100）。 */
  frostTexture: number;
  /** 深色主题单独保存的雾面亮度（浅色使用上方 frostOpacity，旧配置自动迁移为浅色）。 */
  frostDarkOpacity: number;
  /** 深色主题：桌面透出（0–100）。 */
  frostDarkClarity: number;
  /** 深色主题：真实背景高斯模糊半径（px，0–60）。 */
  frostDarkBlur: number;
  /** 深色主题：磨砂颗粒与霜纹强度（0–100）。 */
  frostDarkTexture: number;
  /** 背景磨砂模糊半径（px），0–36。 */
  backgroundBlur: number;
  iconSize: IconSize;
  showLabels: boolean;
  /** 每行应用数；'auto' 由窗口宽度决定（默认最多 8 个）。 */
  columns: number | 'auto';
  /** 每列应用数（即每页行数）；'auto' 由窗口高度决定（默认最多 8 行）。 */
  rows: number | 'auto';
  grouping: GroupingMode;
  sortBy: SortMode;
  globalHotkey: string;
  hideOnLaunch: boolean;
  /** 是否启用全局四指捏合手势（macOS：收缩显示、张开隐藏）。 */
  gestureEnabled: boolean;
  /** 整理模式拖出的直接应用顺序。 */
  customOrder: string[];
  /** 用户在 UniLaunch 中拖拽创建的自定义文件夹（虚拟分组）。 */
  customFolders: CustomFolder[];
  /** 用户在 UniLaunch 中隐藏的应用 id。 */
  hidden: string[];
  /** appId → 自定义显示名（仅本应用内生效）。 */
  renamed: Record<string, string>;
  /** appId → 使用次数与最近使用时间。 */
  usage: Record<string, UsageStat>;
}

export interface PersistedState {
  version: 2;
  settings: Settings;
}

export interface RuntimeInfo {
  version: string;
  platform: string;
  arch: string;
  configDir: string;
  cacheDir: string;
  hotkey: string | null;
  defaultHotkey: string;
  /** macOS 检测到 Sidebar（底栏替代工具）正在运行，底栏需预留安全区。 */
  sidebarActive: boolean;
  /** 屏幕顶部安全区高度（pts）：刘海屏/菜单栏区域，用于下移顶栏并避免搜索框被遮挡。 */
  safeTop: number;
}

export type GesturePermission = 'granted' | 'denied' | 'unavailable';

/** 后端返回的 macOS 全局触控板手势状态。 */
export interface GestureStatus {
  supported: boolean;
  enabled: boolean;
  permission: GesturePermission;
  running: boolean;
  devices: number;
  framesSeen: number;
  lastError: string | null;
  /** 仍会抢占四指捏合的系统默认手势（例如系统「App」「显示桌面」）。 */
  systemConflicts: string[];
  /** 是否已通过 UniLaunch 接管并关闭了冲突的系统手势（可恢复）。 */
  takeoverActive: boolean;
}

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastMessage {
  id: number;
  tone: ToastTone;
  message: string;
  action?: ToastAction;
}
