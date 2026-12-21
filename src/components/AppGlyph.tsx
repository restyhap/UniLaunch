import { useState } from 'react';
import type { AppEntry } from '../lib/types';

const ICON_PALETTES: readonly [string, string][] = [
  ['#FF8A5B', '#E23D68'],
  ['#5B8DEF', '#3D3FCF'],
  ['#34D399', '#0E9F6E'],
  ['#B06CFF', '#6D28D9'],
  ['#FBBF24', '#EA580C'],
  ['#22D3EE', '#2563EB'],
  ['#F472B6', '#BE185D'],
  ['#2DD4BF', '#0F766E'],
  ['#A78BFA', '#4F46E5'],
  ['#94A3B8', '#334155'],
];

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export function gradientForApp(app: Pick<AppEntry, 'name' | 'id'>): string {
  const pair = ICON_PALETTES[hashString(`${app.name}:${app.id}`) % ICON_PALETTES.length];
  return `linear-gradient(145deg, ${pair[0]} 0%, ${pair[1]} 100%)`;
}

export function fallbackInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return '?';
  }
  if (words.length >= 2) {
    const first = Array.from(words[0])[0] ?? '';
    const second = Array.from(words[1])[0] ?? '';
    return `${first}${second}`.toUpperCase();
  }
  return Array.from(words[0]).slice(0, 2).join('').toUpperCase();
}

interface AppGlyphProps {
  app: AppEntry;
}

/** 应用图标：优先使用后端提取的真实图标，加载失败 / 缺失时退化为渐变字母块。 */
export function AppGlyph({ app }: AppGlyphProps) {
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  const icon = app.icon;
  if (icon && failedIcon !== icon) {
    return (
      <img
        className="app-glyph-img"
        src={icon}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
        onError={() => setFailedIcon(icon)}
      />
    );
  }
  return (
    <span className="app-glyph-fallback" style={{ background: gradientForApp(app) }} aria-hidden="true">
      <span className="app-glyph-initials">{fallbackInitials(app.name)}</span>
    </span>
  );
}
