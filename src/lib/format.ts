import { translate } from './i18nCore';
import type { LanguageCode } from './i18nCore';

const MAC_KEY_LABEL: Record<string, string> = {
  Alt: '⌥',
  Option: '⌥',
  Ctrl: '⌃',
  Control: '⌃',
  Shift: '⇧',
  Cmd: '⌘',
  Command: '⌘',
  Super: '⌘',
};

export function isMacPlatform(platform?: string): boolean {
  if (platform === 'macos') {
    return true;
  }
  if (platform === 'windows' || platform === 'linux') {
    return false;
  }
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);
}

/** 把 Tauri accelerator（"Alt+Space"）转成符合平台的显示文本。 */
export function formatHotkey(accelerator: string, platform?: string): string {
  const parts = accelerator
    .split('+')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (isMacPlatform(platform)) {
    return parts.map((part) => MAC_KEY_LABEL[part] ?? part).join(' ');
  }
  return parts.join(' + ');
}

export function modifierKeyLabel(platform?: string): string {
  return isMacPlatform(platform) ? '⌘' : 'Ctrl';
}

export function platformLabel(platform?: string, locale: LanguageCode = 'zh-CN'): string {
  switch (platform) {
    case 'macos':
      return 'macOS';
    case 'windows':
      return 'Windows';
    case 'linux':
      return 'Linux';
    case 'web':
      return translate(locale, 'platform.web');
    default:
      return platform && platform.length > 0 ? platform : translate(locale, 'platform.unknown');
  }
}

export function revealLabel(platform?: string, locale: LanguageCode = 'zh-CN'): string {
  if (platform === 'macos') {
    return translate(locale, 'context.revealFinder');
  }
  if (platform === 'windows') {
    return translate(locale, 'context.revealExplorer');
  }
  return translate(locale, 'context.revealFileManager');
}

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
}

export function parseVersion(version: string): ParsedVersion {
  const [major = '0', minor = '0', patch = '0'] = version.replace(/^v/, '').split('.');
  return {
    major: Number.parseInt(major, 10) || 0,
    minor: Number.parseInt(minor, 10) || 0,
    patch: Number.parseInt(patch, 10) || 0,
  };
}
