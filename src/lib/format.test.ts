import { describe, expect, it } from 'vitest';
import { formatHotkey, modifierKeyLabel, parseVersion, platformLabel, revealLabel } from './format';

describe('format helpers', () => {
  it('renders Tauri accelerators for macOS and other platforms', () => {
    expect(formatHotkey('Alt+Space', 'macos')).toBe('⌥ Space');
    expect(formatHotkey('Ctrl+Shift+Space', 'macos')).toBe('⌃ ⇧ Space');
    expect(formatHotkey('Alt+Shift+Space', 'windows')).toBe('Alt + Shift + Space');
    expect(formatHotkey('Ctrl+Alt+Space', 'linux')).toBe('Ctrl + Alt + Space');
    expect(modifierKeyLabel('macos')).toBe('⌘');
    expect(modifierKeyLabel('windows')).toBe('Ctrl');
  });

  it('labels platforms and reveal actions', () => {
    expect(platformLabel('macos')).toBe('macOS');
    expect(platformLabel('windows')).toBe('Windows');
    expect(platformLabel('linux')).toBe('Linux');
    expect(platformLabel('web')).toBe('浏览器演示');
    expect(platformLabel(undefined)).toBe('未知平台');
    expect(revealLabel('macos')).toBe('在访达中显示');
    expect(revealLabel('windows')).toBe('在文件资源管理器中显示');
    expect(revealLabel('linux')).toBe('在文件管理器中显示');
  });

  it('parses semver-ish versions defensively', () => {
    expect(parseVersion('0.1.0')).toEqual({ major: 0, minor: 1, patch: 0 });
    expect(parseVersion('v2.4')).toEqual({ major: 2, minor: 4, patch: 0 });
    expect(parseVersion('nonsense')).toEqual({ major: 0, minor: 0, patch: 0 });
  });
});
