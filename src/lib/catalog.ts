import { CATEGORY_ORDER } from './defaults';
import { categoryLabel, translate } from './i18nCore';
import type { LanguageCode } from './i18nCore';
import type { AppEntry, Category, Settings } from './types';

export { CATEGORY_ORDER };

export interface AppItem {
  kind: 'app';
  id: string;
  app: AppEntry;
  displayName: string;
}

export interface FolderItem {
  kind: 'folder';
  id: string;
  name: string;
  category: Category;
  apps: AppEntry[];
  /** 用户拖拽创建的虚拟文件夹（区别于旧版自动分类文件夹）。 */
  custom?: boolean;
}

export type ShelfItem = AppItem | FolderItem;

export interface CatalogView {
  /** 顶层条目：默认平铺下自定义文件夹出现在其锚点应用的位置；旧版自动分组文件夹在末尾。 */
  items: ShelfItem[];
  folders: FolderItem[];
  appCount: number;
  /** 被折叠进文件夹的应用 → 文件夹显示名，用于搜索结果角标。 */
  folderLabelByApp: Record<string, string>;
}

export interface SearchHit {
  item: AppItem;
  folderLabel: string | null;
  score: number;
}

const collator = new Intl.Collator(['zh-Hans-CN', 'en'], {
  numeric: true,
  sensitivity: 'base',
});

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function displayName(app: AppEntry, settings: Settings): string {
  const custom = settings.renamed[app.id];
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom.trim();
  }
  // 优先系统/第三方 bundle 的本地化名称（后端已对同名应用做消歧，如 微信 / 微信 SIP）。
  const localized = app.localizedNames?.[settings.language];
  if (typeof localized === 'string' && localized.trim().length > 0) {
    return localized.trim();
  }
  return app.name;
}

export function toAppItem(app: AppEntry, settings: Settings): AppItem {
  return { kind: 'app', id: app.id, app, displayName: displayName(app, settings) };
}

function compareNames(settings: Settings) {
  return (a: AppEntry, b: AppEntry): number =>
    collator.compare(displayName(a, settings), displayName(b, settings));
}

function byDefault(settings: Settings) {
  const names = compareNames(settings);
  return (a: AppEntry, b: AppEntry): number => {
    if (a.isSystem !== b.isSystem) {
      return a.isSystem ? -1 : 1;
    }
    return names(a, b);
  };
}

function sortDirect(apps: AppEntry[], settings: Settings): AppEntry[] {
  const names = compareNames(settings);
  const fallback = byDefault(settings);
  switch (settings.sortBy) {
    case 'name':
      return [...apps].sort(names);
    case 'recent': {
      const lastUsed = (app: AppEntry): number => settings.usage[app.id]?.lastUsedAt ?? 0;
      return [...apps].sort((a, b) => {
        const delta = lastUsed(b) - lastUsed(a);
        return delta !== 0 ? delta : names(a, b);
      });
    }
    case 'frequency': {
      // 按使用次数降序；次数相同按最近使用时间，再按名称稳定排序。
      const stat = (app: AppEntry) => settings.usage[app.id];
      return [...apps].sort((a, b) => {
        const countDelta = (stat(b)?.count ?? 0) - (stat(a)?.count ?? 0);
        if (countDelta !== 0) return countDelta;
        const recentDelta = (stat(b)?.lastUsedAt ?? 0) - (stat(a)?.lastUsedAt ?? 0);
        if (recentDelta !== 0) return recentDelta;
        return names(a, b);
      });
    }
    case 'custom': {
      const rank = new Map<string, number>();
      settings.customOrder.forEach((id, index) => rank.set(id, index));
      return [...apps].sort((a, b) => {
        const ra = rank.get(a.id);
        const rb = rank.get(b.id);
        if (ra !== undefined && rb !== undefined) {
          return ra - rb;
        }
        if (ra !== undefined) {
          return -1;
        }
        if (rb !== undefined) {
          return 1;
        }
        return fallback(a, b);
      });
    }
    case 'default':
    default:
      return [...apps].sort(fallback);
  }
}

/** 依据应用类别与实际特性给出默认文件夹名（同类别用类别名，混合类别用主导类别 + 合集）。 */
export function suggestFolderName(
  apps: readonly AppEntry[],
  locale: LanguageCode = 'zh-CN',
): string {
  if (apps.length === 0) {
    return translate(locale, 'folder.newDefault');
  }
  const categories = new Set(apps.map((app) => app.category));
  if (categories.size === 1) {
    return categoryLabel(locale, apps[0].category);
  }
  return translate(locale, 'folder.collection', {
    category: categoryLabel(locale, dominantCategory(apps)),
  });
}

function dominantCategory(apps: readonly AppEntry[]): Category {
  const counts = new Map<Category, number>();
  for (const app of apps) {
    counts.set(app.category, (counts.get(app.category) ?? 0) + 1);
  }
  let best: Category = 'other';
  let bestCount = -1;
  for (const category of CATEGORY_ORDER) {
    const count = counts.get(category) ?? 0;
    if (count > bestCount) {
      best = category;
      bestCount = count;
    }
  }
  return best;
}

function buildCustomFolders(
  visible: readonly AppEntry[],
  settings: Settings,
): { folders: FolderItem[]; claimed: Set<string> } {
  const byId = new Map(visible.map((app) => [app.id, app]));
  const claimed = new Set<string>();
  const folders: FolderItem[] = [];
  for (const spec of settings.customFolders) {
    const folderApps: AppEntry[] = [];
    const localSeen = new Set<string>();
    for (const appId of spec.appIds) {
      const app = byId.get(appId);
      if (app && !claimed.has(appId) && !localSeen.has(appId)) {
        localSeen.add(appId);
        folderApps.push(app);
      }
    }
    // 只剩 0 或 1 个可见成员的文件夹视为已解散：不要 claim 最后一个应用，
    // 让它按原 token 位置回到普通顶层网格，避免“移出电话后密码被空文件夹藏住”。
    if (folderApps.length < 2) {
      continue;
    }
    for (const app of folderApps) {
      claimed.add(app.id);
    }
    folders.push({
      kind: 'folder',
      id: spec.id,
      name: spec.name,
      category: dominantCategory(folderApps),
      apps: folderApps,
      custom: true,
    });
  }
  return { folders, claimed };
}

function finishView(
  items: ShelfItem[],
  folders: FolderItem[],
  appCount: number,
): CatalogView {
  const folderLabelByApp: Record<string, string> = {};
  for (const folder of folders) {
    for (const app of folder.apps) {
      folderLabelByApp[app.id] = folder.name;
    }
  }
  return { items, folders, appCount, folderLabelByApp };
}

/**
 * 依据设置把可见应用组织成「直接应用 + 文件夹」。
 * - 用户自定义文件夹始终优先，成员从直接应用中取出（只在本程序内虚拟分组）；
 * - flat（默认）：所有剩余应用平铺，自定义文件夹出现在其首个成员在排序中的位置；
 * - classic / category：保留旧版自动折叠逻辑（仅对未进自定义文件夹的应用生效）。
 */
export function buildCatalogView(apps: readonly AppEntry[], settings: Settings): CatalogView {
  const hidden = new Set(settings.hidden);
  const visible = apps.filter((app) => !hidden.has(app.id));
  const names = compareNames(settings);
  const { folders: customFolders, claimed } = buildCustomFolders(visible, settings);

  if (settings.grouping === 'category' || settings.grouping === 'classic') {
    const remaining = visible.filter((app) => !claimed.has(app.id));
    const folderSpecs: { category: Category; apps: AppEntry[] }[] = [];
    let directApps: AppEntry[];
    if (settings.grouping === 'category') {
      const byCategory = new Map<Category, AppEntry[]>();
      for (const app of remaining) {
        const bucket = byCategory.get(app.category) ?? [];
        bucket.push(app);
        byCategory.set(app.category, bucket);
      }
      const flat: AppEntry[] = [];
      for (const category of CATEGORY_ORDER) {
        const bucket = byCategory.get(category) ?? [];
        if (bucket.length >= 2) {
          folderSpecs.push({ category, apps: [...bucket].sort(names) });
        } else {
          flat.push(...bucket);
        }
      }
      directApps = sortDirect(flat, settings);
    } else {
      const utilities: AppEntry[] = [];
      const rest: AppEntry[] = [];
      for (const app of remaining) {
        if (app.isSystem && app.category === 'utilities') {
          utilities.push(app);
        } else {
          rest.push(app);
        }
      }
      if (utilities.length > 0) {
        folderSpecs.push({ category: 'utilities', apps: [...utilities].sort(names) });
      }
      directApps = sortDirect(rest, settings);
    }
    const direct: AppItem[] = directApps.map((app) => toAppItem(app, settings));
    const autoFolders: FolderItem[] = folderSpecs.map((spec) => ({
      kind: 'folder',
      id: `folder:${spec.category}`,
      name: categoryLabel(settings.language, spec.category),
      category: spec.category,
      apps: spec.apps,
    }));
    return finishView([...direct, ...autoFolders, ...customFolders], [...autoFolders, ...customFolders], visible.length);
  }

  const ordered = sortDirect(visible, settings);
  const orderedById = new Map(ordered.map((app) => [app.id, app]));
  const customByApp = new Map<string, FolderItem>();
  for (const folder of customFolders) {
    for (const app of folder.apps) {
      customByApp.set(app.id, folder);
    }
  }
  const customById = new Map(customFolders.map((folder) => [folder.id, folder]));
  const emittedFolders = new Set<string>();
  const emittedApps = new Set<string>();
  const items: ShelfItem[] = [];
  // 只有顺序表里明确写了文件夹 token 时，文件夹位置才完全由该 token 决定；
  // 其成员 app token 不再抢先输出文件夹（否则文件夹向后拖过自己的成员时会看起来没动）。
  const explicitFolderTokens =
    settings.sortBy === 'custom'
      ? new Set(settings.customOrder.filter((token) => customById.has(token)))
      : new Set<string>();
  const emitFolder = (folder: FolderItem): void => {
    if (emittedFolders.has(folder.id)) {
      return;
    }
    emittedFolders.add(folder.id);
    items.push(folder);
    for (const app of folder.apps) {
      emittedApps.add(app.id);
    }
  };
  const emitApp = (app: AppEntry): void => {
    if (emittedApps.has(app.id)) {
      return;
    }
    const folder = customByApp.get(app.id);
    if (folder) {
      if (!explicitFolderTokens.has(folder.id)) {
        // 旧版配置没有文件夹 token：沿用「首个成员出现的位置」摆放文件夹。
        emitFolder(folder);
      }
      return;
    }
    emittedApps.add(app.id);
    items.push(toAppItem(app, settings));
  };

  // 自定义顺序里允许直接存放文件夹 id（如 custom:xxx）：这样拖动文件夹本身也能自由排序；
  // 旧配置没有文件夹 token 时，仍在其首个成员出现的位置输出文件夹。
  if (settings.sortBy === 'custom') {
    for (const token of settings.customOrder) {
      const folder = customById.get(token);
      if (folder) {
        emitFolder(folder);
        continue;
      }
      const app = orderedById.get(token);
      if (app) {
        emitApp(app);
      }
    }
  }
  for (const app of ordered) {
    emitApp(app);
  }
  for (const folder of customFolders) {
    emitFolder(folder);
  }
  return finishView(items, customFolders, visible.length);
}

function usageCount(settings: Settings, appId: string): number {
  return settings.usage[appId]?.count ?? 0;
}

/**
 * 搜索所有可见应用（包括被折叠进文件夹的）。按前缀 > 词首 > 包含排序，
 * 同分时常用应用在前，再按名称稳定排序。
 */
export function searchCatalog(view: CatalogView, settings: Settings, query: string): SearchHit[] {
  const needle = normalizeSearchText(query);
  if (needle.length === 0) {
    return [];
  }
  const hits: SearchHit[] = [];
  const consider = (app: AppEntry, folderLabel: string | null): void => {
    // 同时匹配当前语言显示名与 bundle 原始名称：中文界面里仍可用英文原名搜索。
    const names = [displayName(app, settings), app.name];
    let index = -1;
    let score = 2;
    for (const name of names) {
      const normalized = normalizeSearchText(name);
      const found = normalized.indexOf(needle);
      if (found < 0) {
        continue;
      }
      let candidateScore = 2;
      if (found === 0) {
        candidateScore = 0;
      } else if (
        normalized
          .split(/[\s\-_./·]+/)
          .some((word) => word.startsWith(needle))
      ) {
        candidateScore = 1;
      }
      if (index < 0 || candidateScore < score) {
        index = found;
        score = candidateScore;
      }
    }
    if (index < 0) {
      return;
    }
    hits.push({ item: toAppItem(app, settings), folderLabel, score });
  };

  for (const item of view.items) {
    if (item.kind === 'app') {
      consider(item.app, null);
    } else {
      for (const app of item.apps) {
        consider(app, item.name);
      }
    }
  }
  return hits.sort(
    (a, b) =>
      a.score - b.score ||
      usageCount(settings, b.item.id) - usageCount(settings, a.item.id) ||
      collator.compare(a.item.displayName, b.item.displayName),
  );
}
