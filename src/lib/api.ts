import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { DEMO_APPS } from './demo';
import type { GestureStatus, PersistedState, RuntimeInfo, ScanResult, ThemeMode } from './types';
import type { ScrollPhase } from './nativeWheel';
import { getActiveLocale, translate } from './i18nCore';

const PREVIEW_STATE_KEY = 'unilaunch.preview.state.v1';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') {
      return message;
    }
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function listApps(force = false): Promise<ScanResult> {
  if (isTauriRuntime()) {
    return invoke<ScanResult>('list_apps', { force });
  }
  await delay(force ? 520 : 360);
  return { apps: DEMO_APPS, scannedAt: Date.now(), platform: 'web' };
}

export async function launchApp(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('launch_app', { id });
    return;
  }
  await delay(90);
  void id;
}

export async function revealApp(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('reveal_app', { id });
    return;
  }
  throw new Error(translate(getActiveLocale(), 'api.revealUnsupported'));
}

/** 把应用移入系统废纸篓/回收站（仅接受扫描结果中的 id；系统应用由后端拒绝）。 */
export async function trashApp(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('trash_app', { id });
    return;
  }
  // 浏览器演示模式：仅等待一小段时间，由页面在本地状态中移除示例应用。
  await delay(90);
  void id;
}

export async function loadPersistedState(): Promise<unknown> {
  if (isTauriRuntime()) {
    return invoke<unknown>('load_state');
  }
  try {
    const raw = window.localStorage.getItem(PREVIEW_STATE_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export async function savePersistedState(state: PersistedState): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('save_state', { value: state });
    return;
  }
  window.localStorage.setItem(PREVIEW_STATE_KEY, JSON.stringify(state));
}

export async function getRuntimeInfo(): Promise<RuntimeInfo> {
  if (isTauriRuntime()) {
    return invoke<RuntimeInfo>('runtime_info');
  }
  return {
    version: '0.3.21',
    platform: 'web',
    arch: 'web',
    sidebarActive: false,
    safeTop: 0,
    configDir: translate(getActiveLocale(), 'api.webConfigDir'),
    cacheDir: '—',
    hotkey: 'Alt+Space',
    defaultHotkey: 'Alt+Space',
  };
}

let previewAutostart = false;

/** 查询系统登录项/LaunchAgent 是否已开启开机自启动。 */
export async function getAutostartEnabled(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('autostart_enabled');
  }
  return previewAutostart;
}

/** 开启/关闭开机自启动，返回系统确认后的状态。 */
export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('set_autostart_enabled', { enabled });
  }
  previewAutostart = enabled;
  return previewAutostart;
}

export async function getGestureStatus(): Promise<GestureStatus> {
  if (isTauriRuntime()) {
    return invoke<GestureStatus>('gesture_status');
  }
  return unsupportedGestureStatus();
}

export async function setGestureEnabled(enabled: boolean): Promise<GestureStatus> {
  if (isTauriRuntime()) {
    return invoke<GestureStatus>('set_gesture_enabled', { enabled });
  }
  return unsupportedGestureStatus();
}

export async function requestGesturePermission(): Promise<GestureStatus> {
  if (isTauriRuntime()) {
    return invoke<GestureStatus>('request_gesture_permission');
  }
  return unsupportedGestureStatus();
}

export async function openGestureSettings(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('open_gesture_settings');
    return;
  }
  throw new Error(translate(getActiveLocale(), 'api.settingsUnsupported'));
}

/** 从系统权限提示 / 系统设置返回后，恢复启动台全屏层级与焦点。 */
export async function restoreLauncherWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('restore_launcher_window');
  }
}

function unsupportedGestureStatus(): GestureStatus {
  return {
    supported: false,
    enabled: false,
    permission: 'unavailable',
    running: false,
    devices: 0,
    framesSeen: 0,
    lastError: null,
    systemConflicts: [],
    takeoverActive: false,
  };
}

export async function takeoverSystemGestures(): Promise<GestureStatus> {
  if (isTauriRuntime()) {
    return invoke<GestureStatus>('takeover_system_gestures');
  }
  return unsupportedGestureStatus();
}

export async function restoreSystemGestures(): Promise<GestureStatus> {
  if (isTauriRuntime()) {
    return invoke<GestureStatus>('restore_system_gestures');
  }
  return unsupportedGestureStatus();
}

export async function openTrackpadSettings(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('open_trackpad_settings');
    return;
  }
  throw new Error(translate(getActiveLocale(), 'api.trackpadUnsupported'));
}

export async function setGlobalHotkey(accelerator: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('set_global_hotkey', { accelerator });
  }
  return accelerator;
}

export async function hideWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('hide_window');
    return;
  }
  // 浏览器演示模式：派发事件便于 E2E 验证“点击空白隐藏”逻辑。
  window.dispatchEvent(new CustomEvent('unilaunch:preview-hide'));
}

export async function quitApp(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('quit_app');
  }
}

export async function openConfigDir(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('open_config_dir');
    return;
  }
  throw new Error(translate(getActiveLocale(), 'api.configUnsupported'));
}

const SCROLL_PHASES: readonly ScrollPhase[] = [
  'finger-began',
  'finger-ended',
  'momentum-began',
  'momentum-ended',
];

/** macOS 后端转发触控板手指/惯性相位；返回取消监听函数。 */
export function onScrollPhase(handler: (phase: ScrollPhase) => void): () => void {
  if (!isTauriRuntime()) {
    return () => undefined;
  }
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void listen<string>('unilaunch://scroll-phase', (event) => {
    const phase = SCROLL_PHASES.find((item) => item === event.payload);
    if (phase) {
      handler(phase);
    }
  }).then((off) => {
    if (disposed) {
      off();
    } else {
      unlisten = off;
    }
  });
  return () => {
    disposed = true;
    unlisten?.();
    unlisten = null;
  };
}

/** 主窗口即将显示（后端已开始整窗淡入），用于触发前端内容入场动画。 */
export function onWindowShowing(handler: () => void): () => void {
  if (!isTauriRuntime()) {
    return () => undefined;
  }
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void listen('unilaunch://window-showing', () => handler()).then((off) => {
    if (disposed) {
      off();
    } else {
      unlisten = off;
    }
  });
  return () => {
    disposed = true;
    unlisten?.();
    unlisten = null;
  };
}

/** 主窗口开始淡出隐藏。 */
export function onWindowHiding(handler: () => void): () => void {
  if (!isTauriRuntime()) {
    return () => undefined;
  }
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void listen('unilaunch://window-hiding', () => handler()).then((off) => {
    if (disposed) {
      off();
    } else {
      unlisten = off;
    }
  });
  return () => {
    disposed = true;
    unlisten?.();
    unlisten = null;
  };
}

/** 托盘菜单「重新扫描应用」触发；返回取消监听函数。 */
export function onRescanRequested(handler: () => void): () => void {
  if (!isTauriRuntime()) {
    return () => undefined;
  }
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void listen('unilaunch://rescan', () => {
    handler();
  }).then((off) => {
    if (disposed) {
      off();
    } else {
      unlisten = off;
    }
  });
  return () => {
    disposed = true;
    unlisten?.();
    unlisten = null;
  };
}

/** 同步原生窗口外观（NSAppearance）：显式深/浅色强制外观，system 清除强制以跟随系统。 */
export async function setWindowAppearance(theme: ThemeMode): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('set_window_appearance', { theme });
  }
}

/** 调整透明磨砂壁纸的原生桌面清晰度（0–100，仅 macOS Tauri）。 */
export async function setFrostedClarity(clarity: number): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('set_frosted_clarity', { clarity });
  }
}

/** 调整透明磨砂壁纸的真实背景高斯模糊半径（px，0–60，仅 macOS Tauri）。 */
export async function setFrostedBlur(blur: number): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>('set_frosted_blur', { blur });
  }
}
