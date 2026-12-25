import type { GestureStatus } from './types';

export interface GesturePermissionPromptContext {
  hydrated: boolean;
  platform: string;
  tauri: boolean;
  gestureEnabled: boolean;
}

/** 首次启动（或状态首次可用）时，只有 macOS 原生环境、手势开启、系统支持且未授权才弹权限窗。 */
export function shouldPromptGesturePermission(
  status: GestureStatus | null,
  context: GesturePermissionPromptContext,
): boolean {
  if (
    !context.hydrated ||
    !context.tauri ||
    context.platform !== 'macos' ||
    !context.gestureEnabled ||
    !status?.supported
  ) {
    return false;
  }
  return status.permission !== 'granted';
}

/** 权限已授予或用户关闭四指手势后，权限弹窗应立即隐藏。 */
export function shouldDismissGesturePermissionPrompt(
  status: GestureStatus | null,
  gestureEnabled: boolean,
): boolean {
  return !gestureEnabled || status?.permission === 'granted';
}
