import { CATEGORY_LABEL, CATEGORY_ORDER } from './defaults';
import type { AppEntry, Category, Settings } from './types';

export { CATEGORY_LABEL, CATEGORY_ORDER };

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
}

export type ShelfItem = AppItem | FolderItem;

export interface CatalogView {
  /** 顶层条目：直接应用在前，文件夹在后。 */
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

/**
 * 依据设置把可见应用组织成「直接应用 + 文件夹」。
 * - classic：仅把系统 Utilities 折叠为文件夹；
 * - category：同类 ≥2 个折叠，单个保持平铺；
 * - flat：全部平铺。
 */
export function buildCatalogView(apps: readonly AppEntry[], settings: Settings): CatalogView {
  const hidden = new Set(settings.hidden);
  const visible = apps.filter((app) => !hidden.has(app.id));
  const names = compareNames(settings);
  const folderSpecs: { category: Category; apps: AppEntry[] }[] = [];

  if (settings.grouping === 'category') {
    const byCategory = new Map<Category, AppEntry[]>();
    for (const app of visible) {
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
    const direct = sortDirect(flat, settings).map((app) => toAppItem(app, settings));
    return assembleView(direct, folderSpecs, visible.length);
  }

  let directApps: AppEntry[];
  if (settings.grouping === 'classic') {
    const utilities: AppEntry[] = [];
    const rest: AppEntry[] = [];
    for (const app of visible) {
      if (app.isSystem && app.category === 'utilities') {
        utilities.push(app);
      } else {
        rest.push(app);
      }
    }
    if (utilities.length > 0) {
      folderSpecs.push({ category: 'utilities', apps: [...utilities].sort(names) });
    }
    directApps = rest;
  } else {
    directApps = [...visible];
  }
  const direct = sortDirect(directApps, settings).map((app) => toAppItem(app, settings));
  return assembleView(direct, folderSpecs, visible.length);
}

function assembleView(
  direct: AppItem[],
  folderSpecs: { category: Category; apps: AppEntry[] }[],
  appCount: number,
): CatalogView {
  const folders: FolderItem[] = [];
  const folderLabelByApp: Record<string, string> = {};
  for (const spec of folderSpecs) {
    const name = CATEGORY_LABEL[spec.category];
    const folder: FolderItem = {
      kind: 'folder',
      id: `folder:${spec.category}`,
      name,
      category: spec.category,
      apps: spec.apps,
    };
    folders.push(folder);
    for (const app of spec.apps) {
      folderLabelByApp[app.id] = name;
    }
  }
  return { items: [...direct, ...folders], folders, appCount, folderLabelByApp };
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
    const name = displayName(app, settings);
    const normalized = normalizeSearchText(name);
    const index = normalized.indexOf(needle);
    if (index < 0) {
      return;
    }
    let score = 2;
    if (index === 0) {
      score = 0;
    } else if (
      normalized
        .split(/[\s\-_./·]+/)
        .some((word) => word.startsWith(needle))
    ) {
      score = 1;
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
