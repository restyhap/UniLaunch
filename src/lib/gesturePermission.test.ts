import { describe, expect, it } from 'vitest';
import { shouldDismissGesturePermissionPrompt, shouldPromptGesturePermission } from './gesturePermission';
import type { GestureStatus } from './types';

const DENIED: GestureStatus = {
  supported: true,
  enabled: true,
  permission: 'denied',
  running: false,
  devices: 1,
  framesSeen: 0,
  lastError: null,
  systemConflicts: [],
  takeoverActive: true,
};

const GRANTED: GestureStatus = { ...DENIED, permission: 'granted', running: true };

const CONTEXT = { hydrated: true, platform: 'macos', tauri: true, gestureEnabled: true };

describe('gesture permission dialog decisions', () => {
  it('prompts on startup only when macOS, Tauri, gesture enabled, supported and not granted', () => {
    expect(shouldPromptGesturePermission(DENIED, CONTEXT)).toBe(true);
    expect(shouldPromptGesturePermission(GRANTED, CONTEXT)).toBe(false);
    expect(shouldPromptGesturePermission({ ...DENIED, permission: 'unavailable' }, CONTEXT)).toBe(true);
    expect(shouldPromptGesturePermission(DENIED, { ...CONTEXT, hydrated: false })).toBe(false);
    expect(shouldPromptGesturePermission(DENIED, { ...CONTEXT, platform: 'web' })).toBe(false);
    expect(shouldPromptGesturePermission(DENIED, { ...CONTEXT, tauri: false })).toBe(false);
    expect(shouldPromptGesturePermission(DENIED, { ...CONTEXT, gestureEnabled: false })).toBe(false);
    expect(shouldPromptGesturePermission({ ...DENIED, supported: false }, CONTEXT)).toBe(false);
    expect(shouldPromptGesturePermission(null, CONTEXT)).toBe(false);
  });

  it('hides the prompt as soon as permission is granted or gesture is disabled', () => {
    expect(shouldDismissGesturePermissionPrompt(GRANTED, true)).toBe(true);
    expect(shouldDismissGesturePermissionPrompt(DENIED, false)).toBe(true);
    expect(shouldDismissGesturePermissionPrompt(DENIED, true)).toBe(false);
    expect(shouldDismissGesturePermissionPrompt(null, true)).toBe(false);
  });
});
