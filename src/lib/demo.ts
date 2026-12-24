import type { AppEntry, Category } from './types';

interface DemoSeed {
  slug: string;
  name: string;
  category: Category;
  system?: boolean;
}

const SYSTEM_APPS: DemoSeed[] = [
  { slug: 'app-store', name: 'App Store', category: 'productivity', system: true },
  { slug: 'safari', name: 'Safari', category: 'other', system: true },
  { slug: 'mail', name: 'Mail', category: 'social', system: true },
  { slug: 'calendar', name: 'Calendar', category: 'productivity', system: true },
  { slug: 'reminders', name: 'Reminders', category: 'productivity', system: true },
  { slug: 'notes', name: 'Notes', category: 'productivity', system: true },
  { slug: 'messages', name: 'Messages', category: 'social', system: true },
  { slug: 'maps', name: 'Maps', category: 'media', system: true },
  { slug: 'photos', name: 'Photos', category: 'media', system: true },
  { slug: 'music', name: 'Music', category: 'media', system: true },
  { slug: 'podcasts', name: 'Podcasts', category: 'media', system: true },
  { slug: 'tv', name: 'TV', category: 'media', system: true },
  { slug: 'preview', name: 'Preview', category: 'media', system: true },
  { slug: 'contacts', name: 'Contacts', category: 'social', system: true },
  { slug: 'pages', name: 'Pages', category: 'productivity', system: true },
  { slug: 'numbers', name: 'Numbers', category: 'productivity', system: true },
  { slug: 'keynote', name: 'Keynote', category: 'productivity', system: true },
  { slug: 'freeform', name: 'Freeform', category: 'productivity', system: true },
  // 系统「实用工具」：默认被收纳进文件夹。
  { slug: 'terminal', name: 'Terminal', category: 'utilities', system: true },
  { slug: 'system-settings', name: 'System Settings', category: 'utilities', system: true },
  { slug: 'activity-monitor', name: 'Activity Monitor', category: 'utilities', system: true },
  { slug: 'disk-utility', name: 'Disk Utility', category: 'utilities', system: true },
  { slug: 'calculator', name: 'Calculator', category: 'utilities', system: true },
  { slug: 'font-book', name: 'Font Book', category: 'utilities', system: true },
  { slug: 'clock', name: 'Clock', category: 'utilities', system: true },
];

const THIRD_PARTY_APPS: DemoSeed[] = [
  { slug: 'chrome', name: 'Google Chrome', category: 'social' },
  { slug: 'arc', name: 'Arc', category: 'social' },
  { slug: 'firefox', name: 'Firefox', category: 'social' },
  { slug: 'vscode', name: 'Visual Studio Code', category: 'developer' },
  { slug: 'cursor', name: 'Cursor', category: 'developer' },
  { slug: 'xcode', name: 'Xcode', category: 'developer' },
  { slug: 'iterm', name: 'iTerm2', category: 'developer' },
  { slug: 'docker', name: 'Docker Desktop', category: 'developer' },
  { slug: 'postman', name: 'Postman', category: 'developer' },
  { slug: 'github-desktop', name: 'GitHub Desktop', category: 'developer' },
  { slug: 'warp', name: 'Warp', category: 'developer' },
  { slug: 'figma', name: 'Figma', category: 'media' },
  { slug: 'sketch', name: 'Sketch', category: 'media' },
  { slug: 'blender', name: 'Blender', category: 'media' },
  { slug: 'spotify', name: 'Spotify', category: 'media' },
  { slug: 'ableton', name: 'Ableton Live', category: 'media' },
  { slug: 'obs', name: 'OBS Studio', category: 'media' },
  { slug: 'notion', name: 'Notion', category: 'productivity' },
  { slug: 'obsidian', name: 'Obsidian', category: 'productivity' },
  { slug: 'linear', name: 'Linear', category: 'productivity' },
  { slug: 'craft', name: 'Craft', category: 'productivity' },
  { slug: 'raycast', name: 'Raycast', category: 'utilities' },
  { slug: 'one-password', name: '1Password', category: 'utilities' },
  { slug: 'clean-shot', name: 'CleanShot X', category: 'utilities' },
  { slug: 'monitor-control', name: 'MonitorControl', category: 'utilities' },
  { slug: 'slack', name: 'Slack', category: 'social' },
  { slug: 'discord', name: 'Discord', category: 'social' },
  { slug: 'wechat', name: '微信', category: 'social' },
  { slug: 'telegram', name: 'Telegram', category: 'social' },
  { slug: 'zoom', name: 'Zoom', category: 'social' },
  { slug: 'steam', name: 'Steam', category: 'games' },
  { slug: 'minecraft', name: 'Minecraft', category: 'games' },
];

/**
 * 浏览器预览（`npm run dev` 非 Tauri 环境）使用的示例应用。
 * 只用于让 UI 可独立开发与截图；真实数据一律由 Rust 扫描得到。
 */
const DEMO_ZH_NAMES: Record<string, string> = {"app-store": "App Store", "safari": "Safari浏览器", "mail": "邮件", "calendar": "日历", "reminders": "提醒事项", "notes": "备忘录", "messages": "信息", "maps": "地图", "photos": "照片", "music": "音乐", "podcasts": "播客", "tv": "TV", "preview": "预览", "contacts": "通讯录", "pages": "Pages文稿", "numbers": "Numbers表格", "keynote": "Keynote讲演", "freeform": "无边记", "terminal": "终端", "system-settings": "系统设置", "activity-monitor": "活动监视器", "disk-utility": "磁盘工具", "calculator": "计算器", "font-book": "字体册", "clock": "时钟"};

export const DEMO_APPS: AppEntry[] = [...SYSTEM_APPS, ...THIRD_PARTY_APPS].map((seed) => ({
  id: `demo-${seed.slug}`,
  name: seed.name,
  localizedNames: DEMO_ZH_NAMES[seed.slug] ? { 'zh-CN': DEMO_ZH_NAMES[seed.slug] } : undefined,
  path: `/Applications/${seed.name}.app`,
  bundleId: `com.demo.${seed.slug.replace(/-/g, '')}`,
  icon: null,
  category: seed.category,
  isSystem: Boolean(seed.system),
  source: 'demo',
}));
