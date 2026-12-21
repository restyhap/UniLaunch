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

export function platformLabel(platform?: string): string {
  switch (platform) {
    case 'macos':
      return 'macOS';
    case 'windows':
      return 'Windows';
    case 'linux':
      return 'Linux';
    case 'web':
      return '浏览器演示';
    default:
      return platform && platform.length > 0 ? platform : '未知平台';
  }
}

export function revealLabel(platform?: string): string {
  if (platform === 'macos') {
    return '在访达中显示';
  }
  if (platform === 'windows') {
    return '在文件资源管理器中显示';
  }
  return '在文件管理器中显示';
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
