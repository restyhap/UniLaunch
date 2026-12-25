import { describe, expect, it } from 'vitest';
import type { AppEntry, Category, Settings } from './types';
import { DEFAULT_SETTINGS } from './defaults';
import {
  displayName,
  normalizeSearchText,
  buildCatalogView,
  searchCatalog,
  suggestFolderName,
} from './catalog';

function makeApp(
  id: string,
  name: string,
  category: Category,
  options: { system?: boolean; icon?: string | null } = {},
): AppEntry {
  return {
    id,
    name,
    path: `/Applications/${name}.app`,
    bundleId: `com.test.${id}`,
    icon: options.icon ?? null,
    category,
    isSystem: Boolean(options.system),
    source: 'test',
  };
}

function withSettings(patch: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, ...patch };
}

const APPS: AppEntry[] = [
  makeApp('safari', 'Safari', 'other', { system: true }),
  makeApp('mail', 'Mail', 'social', { system: true }),
  makeApp('terminal', 'Terminal', 'utilities', { system: true }),
  makeApp('disk', 'Disk Utility', 'utilities', { system: true }),
  makeApp('vscode', 'Visual Studio Code', 'developer'),
  makeApp('xcode', 'Xcode', 'developer'),
  makeApp('figma', 'Figma', 'media'),
  makeApp('spotify', 'Spotify', 'media'),
  makeApp('notion', 'Notion', 'productivity'),
  makeApp('linear', 'Linear', 'productivity'),
  makeApp('raycast', 'Raycast', 'utilities'),
  makeApp('slack', 'Slack', 'social'),
  makeApp('éclair', 'Éclair', 'media'),
  makeApp('solo', 'Solo', 'games'),
];

describe('displayName', () => {
  it('prefers a trimmed custom rename and falls back to the bundle name', () => {
    const settings = withSettings({ renamed: { vscode: '  代码编辑器  ' } });
    const vscode = APPS.find((app) => app.id === 'vscode');
    ensure(vscode);
    expect(displayName(vscode, settings)).toBe('代码编辑器');
    expect(displayName(vscode, DEFAULT_SETTINGS)).toBe('Visual Studio Code');
  });
});

describe('buildCatalogView · classic grouping', () => {
  const classic = withSettings({ grouping: 'classic' });

  it('folds only system utilities into a trailing folder', () => {
    const view = buildCatalogView(APPS, classic);
    const folders = view.items.filter((item) => item.kind === 'folder');
    const apps = view.items.filter((item) => item.kind === 'app');

    expect(folders).toHaveLength(1);
    expect(folders[0]?.id).toBe('folder:utilities');
    expect(folders[0]?.name).toBe('实用工具');
    expect(folders[0]?.kind === 'folder' ? folders[0].apps.map((app) => app.id) : []).toEqual([
      'disk',
      'terminal',
    ]);
    // 文件夹固定在末尾。
    expect(view.items[view.items.length - 1]?.kind).toBe('folder');
    // 第三方工具类应用不被折叠。
    expect(apps.some((item) => item.id === 'raycast')).toBe(true);
    expect(view.appCount).toBe(APPS.length);
    expect(view.folderLabelByApp).toMatchObject({ terminal: '实用工具', disk: '实用工具' });
    expect(view.folderLabelByApp.raycast).toBeUndefined();
  });

  it('sorts system apps before user apps under the default sort', () => {
    const view = buildCatalogView(APPS, classic);
    const ids = view.items.filter((item) => item.kind === 'app').map((item) => item.id);
    const firstNonSystem = ids.findIndex((id) => id === 'figma' || id === 'notion' || id === 'vscode');
    const systemIds = new Set(['safari', 'mail']);
    const lastSystem = Math.max(...ids.map((id, index) => (systemIds.has(id) ? index : -1)));
    expect(lastSystem).toBeLessThan(firstNonSystem);
  });
});

describe('buildCatalogView · category / flat grouping', () => {
  it('groups categories with at least two apps and keeps singletons direct', () => {
    const view = buildCatalogView(APPS, withSettings({ grouping: 'category' }));
    const folderIds = view.folders.map((folder) => folder.id);
    expect(folderIds).toEqual([
      'folder:developer',
      'folder:media',
      'folder:productivity',
      'folder:social',
      'folder:utilities',
    ]);
    // games 只有 1 个 → 直接展示；social 只有 Mail(系统) + Slack → 文件夹。
    const directIds = view.items.filter((item) => item.kind === 'app').map((item) => item.id);
    expect(directIds).toContain('solo');
    expect(directIds).toContain('safari');
    expect(directIds).not.toContain('slack');
    const media = view.folders.find((folder) => folder.id === 'folder:media');
    expect(media?.apps.map((app) => app.id)).toEqual(['éclair', 'figma', 'spotify']);
  });

  it('never folds anything in flat grouping', () => {
    const view = buildCatalogView(APPS, withSettings({ grouping: 'flat' }));
    expect(view.folders).toHaveLength(0);
    expect(view.items.every((item) => item.kind === 'app')).toBe(true);
    expect(view.items).toHaveLength(APPS.length);
  });
});

describe('buildCatalogView · default flat + custom folders', () => {
  it('defaults to all apps flat with no auto folders', () => {
    const view = buildCatalogView(APPS, DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.grouping).toBe('flat');
    expect(view.folders).toHaveLength(0);
    expect(view.items.every((item) => item.kind === 'app')).toBe(true);
    expect(view.items).toHaveLength(APPS.length);
  });

  it('renders a custom folder at its member anchor and removes member apps from top level', () => {
    const settings = withSettings({
      customFolders: [
        { id: 'custom:media', name: '影音创作组', appIds: ['figma', 'spotify'] },
      ],
    });
    const view = buildCatalogView(APPS, settings);
    const folder = view.folders.find((item) => item.id === 'custom:media');
    expect(folder).toMatchObject({ name: '影音创作组', custom: true, category: 'media' });
    expect(folder?.apps.map((app) => app.id)).toEqual(['figma', 'spotify']);
    const directIds = view.items.filter((item) => item.kind === 'app').map((item) => item.id);
    expect(directIds).not.toContain('figma');
    expect(directIds).not.toContain('spotify');
    expect(view.items.some((item) => item.kind === 'folder' && item.id === 'custom:media')).toBe(true);
    expect(view.folderLabelByApp).toMatchObject({ figma: '影音创作组', spotify: '影音创作组' });
    expect(view.appCount).toBe(APPS.length);
  });

  it('places a legacy folder (no folder token) at its first member position in custom order', () => {
    const settings = withSettings({
      sortBy: 'custom',
      customFolders: [{ id: 'custom:media', name: '影音组', appIds: ['figma', 'spotify'] }],
      customOrder: ['safari', 'vscode', 'figma', 'xcode', 'spotify'],
    });
    const view = buildCatalogView(APPS, settings);
    expect(view.items.slice(0, 4).map((item) => item.id)).toEqual([
      'safari',
      'vscode',
      'custom:media',
      'xcode',
    ]);
  });

  it('honors explicit folder tokens in customOrder so folders can be reordered freely', () => {
    const settings = withSettings({
      sortBy: 'custom',
      customFolders: [{ id: 'custom:media', name: '影音组', appIds: ['figma', 'spotify'] }],
      customOrder: ['safari', 'custom:media', 'raycast', 'figma', 'spotify'],
    });
    const view = buildCatalogView(APPS, settings);
    const topIds = view.items.slice(0, 3).map((item) => item.id);
    expect(topIds).toEqual(['safari', 'custom:media', 'raycast']);
  });

  it('keeps explicit folder token authoritative even when member app tokens appear earlier', () => {
    const settings = withSettings({
      sortBy: 'custom',
      customFolders: [{ id: 'custom:media', name: '影音组', appIds: ['figma', 'spotify'] }],
      // 文件夹 token 在成员 token 和 raycast 之后：不能被 figma/spotify 抢先渲染到前面。
      customOrder: ['figma', 'spotify', 'safari', 'raycast', 'custom:media'],
    });
    const view = buildCatalogView(APPS, settings);
    expect(view.items.slice(0, 3).map((item) => item.id)).toEqual([
      'safari',
      'raycast',
      'custom:media',
    ]);
  });

  it('auto-dissolves a one-member custom folder so the remaining app stays visible on the grid', () => {
    const settings = withSettings({
      grouping: 'flat',
      sortBy: 'custom',
      customOrder: ['custom:one', 'notion', 'linear'],
      customFolders: [{ id: 'custom:one', name: '电话和密码', appIds: ['notion'] }],
    });
    const view = buildCatalogView(APPS, settings);
    expect(view.items.some((item) => item.kind === 'folder' && item.id === 'custom:one')).toBe(false);
    const directIds = view.items.flatMap((item) => (item.kind === 'app' ? [item.id] : []));
    expect(directIds).toContain('notion');
    expect(directIds).toContain('linear');
  });

  it('suggests a folder name from application characteristics', () => {
    const vscode = APPS.find((app) => app.id === 'vscode');
    const xcode = APPS.find((app) => app.id === 'xcode');
    const figma = APPS.find((app) => app.id === 'figma');
    ensure(vscode);
    ensure(xcode);
    ensure(figma);
    expect(suggestFolderName([vscode, xcode])).toBe('开发工具');
    expect(suggestFolderName([vscode, figma])).toBe('开发工具合集');
    expect(suggestFolderName([])).toBe('新建文件夹');
  });
});

describe('visibility and rename', () => {
  it('removes hidden apps from pages, folders and counts', () => {
    const view = buildCatalogView(
      APPS,
      withSettings({ grouping: 'classic', hidden: ['raycast', 'terminal', 'nope'] }),
    );
    const directIds = view.items.filter((item) => item.kind === 'app').map((item) => item.id);
    expect(directIds).not.toContain('raycast');
    expect(view.folders[0]?.apps.map((app) => app.id)).toEqual(['disk']);
    expect(view.appCount).toBe(APPS.length - 2);
  });

  it('uses renamed titles for ordering and search', () => {
    const settings = withSettings({ sortBy: 'name', renamed: { notion: 'AAA Notes' } });
    const view = buildCatalogView(APPS, settings);
    const first = view.items.find((item) => item.kind === 'app');
    expect(first?.kind === 'app' ? first.id : null).toBe('notion');
    expect(first?.kind === 'app' ? first.displayName : null).toBe('AAA Notes');
  });
});

describe('sort modes', () => {
  it('sorts alphabetically by display name', () => {
    const view = buildCatalogView(APPS, withSettings({ sortBy: 'name', grouping: 'flat' }));
    const names = view.items.map((item) => (item.kind === 'app' ? item.displayName : item.name));
    const sorted = [...names].sort((a, b) =>
      new Intl.Collator(['zh-Hans-CN', 'en'], { numeric: true, sensitivity: 'base' }).compare(a, b),
    );
    expect(names).toEqual(sorted);
  });

  it('sorts recently used apps first and leaves unused apps alphabetical', () => {
    const settings = withSettings({
      sortBy: 'recent',
      grouping: 'flat',
      usage: {
        spotify: { count: 2, lastUsedAt: 5000 },
        notion: { count: 9, lastUsedAt: 9000 },
        linear: { count: 1, lastUsedAt: 1000 },
      },
    });
    const view = buildCatalogView(APPS, settings);
    const ids = view.items.filter((item) => item.kind === 'app').map((item) => item.id);
    expect(ids.slice(0, 3)).toEqual(['notion', 'spotify', 'linear']);
    // 未使用过的应用排在后面且保持名称顺序。
    expect(ids[3]).toBe('disk');
  });

  it('applies custom order only to listed ids and appends unknown ones', () => {
    const settings = withSettings({
      sortBy: 'custom',
      grouping: 'flat',
      customOrder: ['figma', 'safari', 'ghost'],
    });
    const view = buildCatalogView(APPS, settings);
    const ids = view.items.filter((item) => item.kind === 'app').map((item) => item.id);
    expect(ids.slice(0, 2)).toEqual(['figma', 'safari']);
    expect(ids).toHaveLength(APPS.length);
    expect(ids).not.toContain('ghost');
  });
});

describe('searchCatalog', () => {
  it('finds apps inside folders and attaches the folder badge', () => {
    const settings = withSettings({ grouping: 'classic' });
    const view = buildCatalogView(APPS, settings);
    const hits = searchCatalog(view, settings, 'term');
    expect(hits.map((hit) => hit.item.id)).toEqual(['terminal']);
    expect(hits[0]?.folderLabel).toBe('实用工具');
  });

  it('ranks prefix before word-start before substring', () => {
    const apps = [
      makeApp('sub', 'Superstudio', 'developer'),
      makeApp('word', 'Visual Studio Code', 'developer'),
      makeApp('prefix', 'Studio One', 'media'),
    ];
    const view = buildCatalogView(apps, DEFAULT_SETTINGS);
    const hits = searchCatalog(view, DEFAULT_SETTINGS, 'studio');
    expect(hits.map((hit) => hit.item.id)).toEqual(['prefix', 'word', 'sub']);
    expect(hits.map((hit) => hit.score)).toEqual([0, 1, 2]);
  });

  it('breaks equal score ties by usage count, then name', () => {
    const apps = [makeApp('a', 'Notes Alpha', 'productivity'), makeApp('b', 'Notes Beta', 'productivity')];
    const view = buildCatalogView(apps, DEFAULT_SETTINGS);
    const usage = withSettings({ usage: { b: { count: 4, lastUsedAt: 10 } } });
    expect(searchCatalog(view, usage, 'notes').map((hit) => hit.item.id)).toEqual(['b', 'a']);
  });

  it('matches diacritics-insensitively, uses renamed titles, and skips hidden apps', () => {
    const settings = withSettings({
      renamed: { vscode: '代码编辑器' },
      hidden: ['éclair'],
    });
    const view = buildCatalogView(APPS, settings);
    expect(searchCatalog(view, settings, 'eclair')).toHaveLength(0);
    expect(searchCatalog(view, settings, '代码').map((hit) => hit.item.id)).toEqual(['vscode']);
    expect(searchCatalog(view, settings, '   ')).toEqual([]);
    expect(normalizeSearchText('  ÉCLAIR  ')).toBe('eclair');
  });

  it('returns nothing when no visible app matches', () => {
    const view = buildCatalogView(APPS, DEFAULT_SETTINGS);
    expect(searchCatalog(view, DEFAULT_SETTINGS, 'zzz-not-found')).toEqual([]);
  });
});

describe('sort modes · frequency', () => {
  it('sorts by usage count, then last used time, then localized name', () => {
    const apps = [
      makeApp('low', 'Alpha', 'productivity'),
      makeApp('high-old', 'Beta', 'productivity'),
      makeApp('high-new', 'Gamma', 'productivity'),
      makeApp('high-newer', 'Delta', 'productivity'),
    ];
    const settings = withSettings({
      sortBy: 'frequency',
      usage: {
        low: { count: 1, lastUsedAt: 500 },
        'high-old': { count: 5, lastUsedAt: 100 },
        'high-new': { count: 5, lastUsedAt: 200 },
        'high-newer': { count: 5, lastUsedAt: 300 },
      },
    });
    const view = buildCatalogView(apps, settings);
    expect(view.items.map((item) => item.id)).toEqual(['high-newer', 'high-new', 'high-old', 'low']);
  });
});

function ensure(app: AppEntry | undefined): asserts app is AppEntry {
  if (!app) {
    throw new Error('fixture app missing');
  }
}
