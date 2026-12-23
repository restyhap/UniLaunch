import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, WheelEvent as ReactWheelEvent } from 'react';
import { Check, ChevronLeft, Pencil, RefreshCw, Search, Settings as SettingsIcon, Sparkles } from 'lucide-react';
import {
  formatError,
  getGestureStatus,
  getRuntimeInfo,
  hideWindow,
  isTauriRuntime,
  launchApp,
  listApps,
  loadPersistedState,
  onRescanRequested,
  openConfigDir,
  openGestureSettings,
  openTrackpadSettings,
  quitApp,
  requestGesturePermission,
  restoreSystemGestures,
  revealApp,
  savePersistedState,
  setGestureEnabled,
  setGlobalHotkey,
  takeoverSystemGestures,
  trashApp,
} from './lib/api';
import { buildCatalogView, displayName, searchCatalog } from './lib/catalog';
import type { ShelfItem } from './lib/catalog';
import { DEFAULT_SETTINGS } from './lib/defaults';
import { formatHotkey, modifierKeyLabel } from './lib/format';
import { computeLayout } from './lib/layout';
import { paginate } from './lib/pagination';
import { mergeSettings, serializeState } from './lib/settings';
import type { AppEntry, GestureStatus, RuntimeInfo, Settings, ToastMessage } from './lib/types';
import { useToasts } from './hooks/useToasts';
import { BootScreen } from './components/BootScreen';
import { BrandMark } from './components/BrandMark';
import { ContextMenu } from './components/ContextMenu';
import { DeleteDialog } from './components/DeleteDialog';
import { LauncherGrid } from './components/LauncherGrid';
import type { GridEntry } from './components/LauncherGrid';
import { RenameDialog } from './components/RenameDialog';
import { SearchBar } from './components/SearchBar';
import { SettingsDrawer } from './components/SettingsDrawer';
import { Toasts } from './components/Toasts';

type CssVars = CSSProperties & Record<`--${string}`, string | number>;
type ViewMode = 'pages' | 'search' | 'folder' | 'empty';

interface ContextMenuState {
  x: number;
  y: number;
  entry: GridEntry;
}

interface PageTransitionState {
  from: number;
  dir: 'next' | 'prev';
  token: number;
}

const PAGE_TRANSITION_MS = 280;

function cloneDefaultSettings(): Settings {
  return {
    ...DEFAULT_SETTINGS,
    customOrder: [],
    hidden: [],
    renamed: {},
    usage: {},
  };
}

function appToGridEntry(app: AppEntry, settings: Settings, badge: string | null): GridEntry {
  return {
    key: app.id,
    kind: 'app',
    id: app.id,
    label: displayName(app, settings),
    app,
    folder: null,
    badge,
  };
}

function shelfToGridEntry(item: ShelfItem): GridEntry {
  if (item.kind === 'folder') {
    return {
      key: item.id,
      kind: 'folder',
      id: item.id,
      label: item.name,
      app: null,
      folder: item,
      badge: null,
    };
  }
  return {
    key: item.id,
    kind: 'app',
    id: item.id,
    label: item.displayName,
    app: item.app,
    folder: null,
    badge: null,
  };
}

function focusGridTile(index: number): void {
  document.querySelector<HTMLElement>(`.launcher-grid [data-grid-index="${index}"]`)?.focus();
}

export default function App() {
  const { toasts, pushToast, dismissToast } = useToasts();

  const [settings, setSettings] = useState<Settings>(cloneDefaultSettings);
  const [hydrated, setHydrated] = useState(false);
  const [apps, setApps] = useState<AppEntry[] | null>(null);
  const [platform, setPlatform] = useState<string>(() => (isTauriRuntime() ? '' : 'web'));
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [scanning, setScanning] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [gestureStatus, setGestureStatus] = useState<GestureStatus | null>(null);

  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [pageDir, setPageDir] = useState<'next' | 'prev'>('next');
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renameTarget, setRenameTarget] = useState<AppEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AppEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pageTransition, setPageTransition] = useState<PageTransitionState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === 'undefined' ? 1440 : window.innerWidth,
    height: typeof window === 'undefined' ? 900 : window.innerHeight,
  }));
  const [systemDark, setSystemDark] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<number | null>(null);
  const initialFocusRef = useRef(false);
  const scanningRef = useRef(false);
  const launchBusyRef = useRef(false);
  const saveErrorShownRef = useRef(false);
  const gestureEnabledRef = useRef(true);
  const gestureNoticeRef = useRef(false);
  const gestureConflictNoticeRef = useRef(false);
  const wheelRef = useRef({ accum: 0, lastNav: 0 });
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const scanAppsRef = useRef<(options: { force: boolean; announce: boolean }) => Promise<void>>(
    async () => undefined,
  );
  const previousPageRef = useRef(0);
  const pageTransitionTokenRef = useRef(0);
  gestureEnabledRef.current = settings.gestureEnabled;

  const refreshGestureStatus = useCallback(async (): Promise<GestureStatus | null> => {
    if (!isTauriRuntime()) {
      return null;
    }
    try {
      const status = await getGestureStatus();
      setGestureStatus(status);
      return status;
    } catch (error) {
      console.warn('读取触控板手势状态失败', error);
      return null;
    }
  }, []);

  // ---------------------------------------------------------------------------
  // 启动：读取设置 / 运行信息 / 首次扫描
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let raw: unknown = null;
      let info: RuntimeInfo | null = null;
      let loadError: unknown = null;
      try {
        raw = await loadPersistedState();
      } catch (error) {
        loadError = error;
      }
      try {
        info = await getRuntimeInfo();
      } catch (error) {
        console.warn('读取运行信息失败', error);
      }
      if (cancelled) {
        return;
      }
      if (loadError !== null) {
        pushToast({ tone: 'error', message: `读取设置失败，已使用默认设置：${formatError(loadError)}` });
      } else if (raw !== null) {
        setSettings(mergeSettings(raw));
      }
      if (info) {
        setRuntime(info);
        if (info.platform) {
          setPlatform(info.platform);
        }
      }
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [pushToast]);

  // 设置变更后防抖写回本地（Rust 原子写 / 浏览器 localStorage）。
  useEffect(() => {
    if (!hydrated) {
      return;
    }
    const timer = window.setTimeout(() => {
      savePersistedState(serializeState(settings)).catch((error: unknown) => {
        if (saveErrorShownRef.current) {
          return;
        }
        saveErrorShownRef.current = true;
        pushToast({ tone: 'error', message: `保存设置失败：${formatError(error)}` });
        window.setTimeout(() => {
          saveErrorShownRef.current = false;
        }, 4000);
      });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [settings, hydrated, pushToast]);

  const scanApps = useCallback(
    async (options: { force: boolean; announce: boolean }): Promise<void> => {
      if (scanningRef.current) {
        return;
      }
      scanningRef.current = true;
      setScanning(true);
      if (!options.announce) {
        setBootError(null);
      }
      try {
        const result = await listApps(options.force);
        setApps(result.apps);
        setPlatform(result.platform);
        setBootError(null);
        if (options.announce) {
          pushToast({ tone: 'success', message: `已刷新应用列表，共 ${result.apps.length} 个应用` });
        }
      } catch (error) {
        const message = formatError(error);
        if (options.announce) {
          pushToast({ tone: 'error', message: `扫描失败：${message}` });
        } else {
          setBootError(message);
        }
      } finally {
        scanningRef.current = false;
        setScanning(false);
      }
    },
    [pushToast],
  );
  scanAppsRef.current = scanApps;

  useEffect(() => {
    void scanApps({ force: false, announce: false });
  }, [scanApps]);

  useEffect(() => {
    return onRescanRequested(() => {
      const target = scanAppsRef.current;
      void target({ force: true, announce: true });
    });
  }, []);

  // macOS 触控板手势：启动后读取一次状态；未授权时提醒一次（不主动弹系统授权框）。
  useEffect(() => {
    if (!hydrated || platform !== 'macos' || !isTauriRuntime()) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const status = await refreshGestureStatus();
      if (cancelled || status === null) {
        return;
      }
      if (
        gestureEnabledRef.current &&
        status.supported &&
        status.systemConflicts.length > 0 &&
        !gestureConflictNoticeRef.current
      ) {
        gestureConflictNoticeRef.current = true;
        pushToast({
          tone: 'info',
          message: '系统默认四指手势仍开启：「App」「显示桌面」会抢占 UniLaunch',
          durationMs: 7500,
          action: {
            label: '去接管',
            onClick: () => setSettingsOpen(true),
          },
        });
      }
      if (
        gestureEnabledRef.current &&
        status.supported &&
        status.permission !== 'granted' &&
        !gestureNoticeRef.current
      ) {
        gestureNoticeRef.current = true;
        pushToast({
          tone: 'info',
          message: '四指手势需要辅助功能权限：请在系统提示中打开设置并开启 UniLaunch',
          durationMs: 7000,
          action: {
            label: '去设置',
            onClick: () => setSettingsOpen(true),
          },
        });
        // 主动触发一次系统辅助功能授权提示，减少用户找不到入口的情况。
        try {
          const next = await requestGesturePermission();
          if (!cancelled) {
            setGestureStatus(next);
          }
        } catch (error) {
          console.warn('请求辅助功能权限失败', error);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrated, platform, refreshGestureStatus, pushToast]);

  // 设置抽屉打开期间轮询手势状态，用户从系统设置授权回来后会即时看到变化。
  useEffect(() => {
    if (!settingsOpen || platform !== 'macos' || !isTauriRuntime()) {
      return;
    }
    void refreshGestureStatus();
    const timer = window.setInterval(() => {
      void refreshGestureStatus();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [settingsOpen, platform, refreshGestureStatus]);

  // 视口尺寸（驱动网格行列与分页容量）。
  useEffect(() => {
    let frame = 0;
    const handleResize = (): void => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        setViewport({ width: window.innerWidth, height: window.innerHeight });
      });
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // 系统深浅色（主题 = system 时跟随）。
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent): void => {
      setSystemDark(event.matches);
    };
    setSystemDark(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  // 窗口重新获得焦点时回到干净的首页（隐藏后再唤起 / 从其他应用切回）。
  useEffect(() => {
    const handleFocus = (): void => {
      if (renameTarget !== null || deleteTarget !== null || settingsOpen) {
        return;
      }
      setQuery('');
      setOpenFolderId(null);
      setEditMode(false);
      setContextMenu(null);
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [renameTarget, deleteTarget, settingsOpen]);

  useEffect(() => {
    if (apps !== null && !initialFocusRef.current) {
      initialFocusRef.current = true;
      searchInputRef.current?.focus();
    }
  }, [apps]);

  // ---------------------------------------------------------------------------
  // 派生数据
  // ---------------------------------------------------------------------------
  const layout = useMemo(
    () =>
      computeLayout(viewport.width, viewport.height, {
        iconSize: settings.iconSize,
        columns: settings.columns,
        rows: settings.rows,
        showLabels: settings.showLabels,
      }),
    [
      viewport.width,
      viewport.height,
      settings.iconSize,
      settings.columns,
      settings.rows,
      settings.showLabels,
    ],
  );

  const effectiveTheme = settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : settings.theme;

  const view = useMemo(() => buildCatalogView(apps ?? [], settings), [apps, settings]);
  const searchHits = useMemo(
    () => (query.trim().length > 0 ? searchCatalog(view, settings, query) : []),
    [view, settings, query],
  );
  const activeFolder = useMemo(
    () => (openFolderId !== null ? view.folders.find((folder) => folder.id === openFolderId) ?? null : null),
    [openFolderId, view.folders],
  );
  const pageSlice = useMemo(
    () => paginate(view.items, layout.pageSize, page),
    [view.items, layout.pageSize, page],
  );
  const totalPages = pageSlice.totalPages;
  const safePage = pageSlice.page;
  const mode: ViewMode =
    apps === null
      ? 'empty'
      : query.trim().length > 0
        ? 'search'
        : activeFolder
          ? 'folder'
          : view.items.length === 0
            ? 'empty'
            : 'pages';

  const pageEntries = useMemo<GridEntry[]>(
    () => pageSlice.items.map(shelfToGridEntry),
    [pageSlice.items],
  );
  const folderEntries = useMemo<GridEntry[]>(
    () => (activeFolder ? activeFolder.apps.map((app) => appToGridEntry(app, settings, null)) : []),
    [activeFolder, settings],
  );
  const searchEntries = useMemo<GridEntry[]>(
    () =>
      searchHits.map((hit) => ({
        key: hit.item.id,
        kind: 'app',
        id: hit.item.id,
        label: hit.item.displayName,
        app: hit.item.app,
        folder: null,
        badge: hit.folderLabel,
      })),
    [searchHits],
  );
  const gridEntries = mode === 'search' ? searchEntries : mode === 'folder' ? folderEntries : pageEntries;

  // 翻页时保留上一页作为离场层，让整页所有应用同步滑出、新页所有应用同步滑入。
  const outgoingEntries = useMemo<GridEntry[]>(() => {
    if (!pageTransition || mode !== 'pages') {
      return [];
    }
    return paginate(view.items, layout.pageSize, pageTransition.from).items.map(shelfToGridEntry);
  }, [pageTransition, mode, view.items, layout.pageSize]);

  useLayoutEffect(() => {
    const previous = previousPageRef.current;
    if (mode !== 'pages') {
      previousPageRef.current = safePage;
      setPageTransition((current) => (current === null ? current : null));
      return;
    }
    if (previous === safePage) {
      return;
    }
    previousPageRef.current = safePage;
    const dir: 'next' | 'prev' = safePage > previous ? 'next' : 'prev';
    setPageDir(dir);
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setPageTransition(null);
      return;
    }
    const token = ++pageTransitionTokenRef.current;
    setPageTransition({ from: previous, dir, token });
    const timer = window.setTimeout(() => {
      setPageTransition((current) => (current && current.token === token ? null : current));
    }, PAGE_TRANSITION_MS);
    return () => window.clearTimeout(timer);
  }, [mode, safePage]);

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage);
    }
  }, [page, safePage]);

  useEffect(() => {
    if (openFolderId !== null && activeFolder === null) {
      setOpenFolderId(null);
    }
  }, [openFolderId, activeFolder]);

  useEffect(() => {
    if (mode !== 'pages' && editMode) {
      setEditMode(false);
      setDraggingId(null);
      setDropTargetId(null);
    }
  }, [mode, editMode]);

  // 翻页 / 进入文件夹 / 退出文件夹后，把焦点还给对应格子。
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (pending === null) {
      return;
    }
    pendingFocusRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      focusGridTile(pending);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mode, safePage, query, openFolderId, layout.pageSize]);

  // ---------------------------------------------------------------------------
  // 操作
  // ---------------------------------------------------------------------------
  const goToPage = useCallback(
    (target: number): void => {
      const clamped = Math.min(Math.max(0, target), Math.max(0, totalPages - 1));
      if (clamped === safePage) {
        return;
      }
      setPageDir(clamped > safePage ? 'next' : 'prev');
      setPage(clamped);
    },
    [safePage, totalPages],
  );

  function focusAbsoluteItem(absoluteIndex: number): void {
    const targetPage = Math.floor(absoluteIndex / layout.pageSize);
    const targetIndex = absoluteIndex % layout.pageSize;
    if (targetPage !== safePage) {
      pendingFocusRef.current = targetIndex;
      setPageDir(targetPage > safePage ? 'next' : 'prev');
      setPage(targetPage);
    } else {
      focusGridTile(targetIndex);
    }
  }

  function handleQueryChange(value: string): void {
    setQuery(value);
    pendingFocusRef.current = null;
    if (value.length > 0) {
      setOpenFolderId(null);
      setEditMode(false);
      setContextMenu(null);
    }
  }

  function clearQuery(): void {
    setQuery('');
    pendingFocusRef.current = null;
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  }

  function closeFolder(): void {
    if (activeFolder) {
      const index = view.items.findIndex((item) => item.id === activeFolder.id);
      if (index >= 0) {
        const itemPage = Math.floor(index / layout.pageSize);
        if (itemPage !== safePage) {
          pendingFocusRef.current = 0;
          setPageDir(itemPage > safePage ? 'next' : 'prev');
          setPage(itemPage);
        } else {
          pendingFocusRef.current = index % layout.pageSize;
        }
      }
    }
    setOpenFolderId(null);
  }

  function startArrange(): void {
    setQuery('');
    setOpenFolderId(null);
    setContextMenu(null);
    setEditMode(true);
  }

  function toggleEditMode(): void {
    if (editMode) {
      setEditMode(false);
      setDraggingId(null);
      setDropTargetId(null);
      return;
    }
    if (query.trim().length > 0 || activeFolder !== null) {
      return;
    }
    setContextMenu(null);
    setEditMode(true);
  }

  async function handleLaunch(app: AppEntry): Promise<void> {
    if (launchBusyRef.current) {
      return;
    }
    launchBusyRef.current = true;
    setLaunchingId(app.id);
    const label = displayName(app, settings);
    try {
      await launchApp(app.id);
      const now = Date.now();
      setSettings((previous) => ({
        ...previous,
        usage: {
          ...previous.usage,
          [app.id]: {
            count: (previous.usage[app.id]?.count ?? 0) + 1,
            lastUsedAt: now,
          },
        },
      }));
      if (isTauriRuntime() && settings.hideOnLaunch) {
        setQuery('');
        setOpenFolderId(null);
        setEditMode(false);
        setSettingsOpen(false);
        setContextMenu(null);
        try {
          await hideWindow();
        } catch (hideError) {
          console.warn('隐藏启动台窗口失败', hideError);
        }
      } else {
        pushToast({ tone: 'success', message: `已启动「${label}」` });
      }
    } catch (error) {
      pushToast({ tone: 'error', message: `无法启动「${label}」：${formatError(error)}` });
    } finally {
      launchBusyRef.current = false;
      setLaunchingId(null);
    }
  }

  function activateEntry(entry: GridEntry, force = false): void {
    if (editMode && !force) {
      return;
    }
    if (entry.kind === 'folder' && entry.folder) {
      pendingFocusRef.current = 0;
      setQuery('');
      setOpenFolderId(entry.folder.id);
      setContextMenu(null);
      return;
    }
    if (entry.kind === 'app' && entry.app) {
      void handleLaunch(entry.app);
    }
  }

  function hideApplication(entry: GridEntry): void {
    const app = entry.app;
    if (!app) {
      return;
    }
    const label = displayName(app, settings);
    setSettings((previous) =>
      previous.hidden.includes(app.id)
        ? previous
        : { ...previous, hidden: [...previous.hidden, app.id] },
    );
    pushToast({
      tone: 'info',
      message: `已隐藏「${label}」`,
      action: {
        label: '撤销',
        onClick: () => {
          setSettings((previous) => ({
            ...previous,
            hidden: previous.hidden.filter((id) => id !== app.id),
          }));
        },
      },
    });
  }

  async function confirmDeleteApplication(): Promise<void> {
    const app = deleteTarget;
    if (!app || deleting) {
      return;
    }
    const label = displayName(app, settings);
    setDeleting(true);
    try {
      await trashApp(app.id);
      setApps((previous) => (previous ? previous.filter((item) => item.id !== app.id) : previous));
      setSettings((previous) => {
        const renamed = { ...previous.renamed };
        const usage = { ...previous.usage };
        delete renamed[app.id];
        delete usage[app.id];
        return {
          ...previous,
          hidden: previous.hidden.filter((id) => id !== app.id),
          customOrder: previous.customOrder.filter((id) => id !== app.id),
          renamed,
          usage,
        };
      });
      setDeleteTarget(null);
      pushToast({ tone: 'success', message: `已将「${label}」移到废纸篓` });
    } catch (error) {
      pushToast({ tone: 'error', message: `无法删除「${label}」：${formatError(error)}` });
    } finally {
      setDeleting(false);
    }
  }

  function saveRename(nextName: string): void {
    const app = renameTarget;
    if (!app) {
      return;
    }
    const next = nextName.trim();
    setSettings((previous) => {
      const renamed = { ...previous.renamed };
      if (next.length === 0 || next === app.name) {
        delete renamed[app.id];
      } else {
        renamed[app.id] = next;
      }
      return { ...previous, renamed };
    });
    setRenameTarget(null);
  }

  async function revealApplication(app: AppEntry): Promise<void> {
    try {
      await revealApp(app.id);
    } catch (error) {
      pushToast({ tone: 'error', message: `无法定位「${displayName(app, settings)}」：${formatError(error)}` });
    }
  }

  async function handleHotkeyChange(accelerator: string): Promise<void> {
    try {
      const applied = await setGlobalHotkey(accelerator);
      setSettings((previous) => ({ ...previous, globalHotkey: applied }));
      setRuntime((previous) => (previous ? { ...previous, hotkey: applied } : previous));
      pushToast({ tone: 'success', message: `全局快捷键已更新为 ${formatHotkey(applied, platform)}` });
    } catch (error) {
      pushToast({ tone: 'error', message: `切换快捷键失败：${formatError(error)}` });
    }
  }

  async function handleOpenConfigDir(): Promise<void> {
    try {
      await openConfigDir();
    } catch (error) {
      pushToast({ tone: 'error', message: `无法打开配置目录：${formatError(error)}` });
    }
  }

  async function handleGestureToggle(enabled: boolean): Promise<void> {
    setSettings((previous) => ({ ...previous, gestureEnabled: enabled }));
    try {
      const status = await setGestureEnabled(enabled);
      setGestureStatus(status);
      if (enabled) {
        if (!status.supported) {
          pushToast({ tone: 'error', message: '当前系统不支持触控板手势监听' });
        } else if (!status.running) {
          pushToast({ tone: 'error', message: `四指手势未启动：${status.lastError ?? '监听启动失败'}` });
        } else if (status.permission === 'granted') {
          pushToast({ tone: 'success', message: '四指手势已开启：收缩显示，张开隐藏' });
        } else {
          pushToast({
            tone: 'info',
            message: '四指手势已开启；还需授予辅助功能权限才能可靠读取触控板',
          });
        }
      }
    } catch (error) {
      setSettings((previous) => ({ ...previous, gestureEnabled: !enabled }));
      pushToast({ tone: 'error', message: `切换四指手势失败：${formatError(error)}` });
    }
  }

  async function handleGestureRequestPermission(): Promise<void> {
    try {
      const status = await requestGesturePermission();
      setGestureStatus(status);
      if (status.permission === 'granted') {
        pushToast({ tone: 'success', message: '已获得辅助功能权限' });
      } else {
        pushToast({
          tone: 'info',
          message: '请在系统设置中打开 UniLaunch 的辅助功能开关，再点「重新检测」',
          durationMs: 5600,
        });
      }
    } catch (error) {
      pushToast({ tone: 'error', message: `请求辅助功能权限失败：${formatError(error)}` });
    }
  }

  async function handleGestureRefresh(): Promise<void> {
    try {
      if (!gestureEnabledRef.current) {
        const status = await getGestureStatus();
        setGestureStatus(status);
        pushToast({ tone: 'info', message: '四指手势当前已关闭' });
        return;
      }
      // 重新检测时重走一次启停，确保授权后设备回调重新注册。
      const status = await setGestureEnabled(true);
      setGestureStatus(status);
      if (status.permission === 'granted' && status.running) {
        pushToast({ tone: 'success', message: `触控板监听运行中（${status.devices} 个设备）` });
      } else if (status.permission !== 'granted') {
        pushToast({ tone: 'info', message: '仍未获得辅助功能权限' });
      } else {
        pushToast({ tone: 'error', message: status.lastError ?? '触控板监听尚未运行' });
      }
    } catch (error) {
      pushToast({ tone: 'error', message: `重新检测触控板手势失败：${formatError(error)}` });
    }
  }

  async function handleGestureOpenSettings(): Promise<void> {
    try {
      await openGestureSettings();
    } catch (error) {
      pushToast({ tone: 'error', message: `无法打开系统设置：${formatError(error)}` });
    }
  }

  async function handleSystemGestureTakeover(): Promise<void> {
    try {
      const status = await takeoverSystemGestures();
      setGestureStatus(status);
      if (status.systemConflicts.length === 0) {
        pushToast({
          tone: 'success',
          message: '已接管四指手势：系统默认的 App / 显示桌面手势已关闭',
          durationMs: 4500,
        });
      } else {
        pushToast({
          tone: 'error',
          message: `仍有系统手势未关闭：${status.systemConflicts.join('、')}`,
        });
      }
    } catch (error) {
      pushToast({ tone: 'error', message: `接管四指手势失败：${formatError(error)}` });
    }
  }

  async function handleSystemGestureRestore(): Promise<void> {
    try {
      const status = await restoreSystemGestures();
      setGestureStatus(status);
      pushToast({ tone: 'success', message: '已恢复系统默认四指手势' });
    } catch (error) {
      pushToast({ tone: 'error', message: `恢复系统默认手势失败：${formatError(error)}` });
    }
  }

  async function handleOpenTrackpadSettings(): Promise<void> {
    try {
      await openTrackpadSettings();
    } catch (error) {
      pushToast({ tone: 'error', message: `无法打开触控板设置：${formatError(error)}` });
    }
  }

  async function handleQuit(): Promise<void> {
    try {
      await savePersistedState(serializeState(settings));
    } catch (error) {
      pushToast({ tone: 'error', message: `退出前保存设置失败：${formatError(error)}` });
      return;
    }
    try {
      await quitApp();
    } catch (error) {
      pushToast({ tone: 'error', message: `退出失败：${formatError(error)}` });
    }
  }

  function handleContextMenu(entry: GridEntry, event: ReactMouseEvent<HTMLDivElement>): void {
    setContextMenu({ x: event.clientX, y: event.clientY, entry });
  }

  function handleDragStart(entry: GridEntry): void {
    if (entry.kind !== 'app') {
      return;
    }
    setDraggingId(entry.id);
    setDropTargetId(null);
    setContextMenu(null);
  }

  function handleDragOver(entry: GridEntry): void {
    if (entry.kind === 'app') {
      setDropTargetId(entry.id);
    }
  }

  function handleDragEnd(): void {
    setDraggingId(null);
    setDropTargetId(null);
  }

  function handleDrop(entry: GridEntry): void {
    const sourceId = draggingId;
    setDraggingId(null);
    setDropTargetId(null);
    if (!sourceId || sourceId === entry.id || entry.kind !== 'app') {
      return;
    }
    const directIds = view.items
      .filter((item) => item.kind === 'app')
      .map((item) => item.id);
    const from = directIds.indexOf(sourceId);
    const to = directIds.indexOf(entry.id);
    if (from < 0 || to < 0) {
      return;
    }
    const nextOrder = [...directIds];
    nextOrder.splice(from, 1);
    nextOrder.splice(Math.min(to, nextOrder.length), 0, sourceId);
    setSettings((previous) => ({ ...previous, sortBy: 'custom', customOrder: nextOrder }));
  }

  function handleDragOverEvent(event: React.DragEvent<HTMLElement>): void {
    event.preventDefault();
  }

  function handleStageClick(event: ReactMouseEvent<HTMLElement>): void {
    // 点击启动台的空白区域隐藏界面；图块、按钮、输入框、空状态内容和文件夹标题不动。
    if (launchBusyRef.current) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target) {
      return;
    }
    if (
      target.closest(
        '[data-tile-id], button, a, input, select, textarea, .empty-state, .folder-head, .context-menu, .modal-card',
      )
    ) {
      return;
    }
    setQuery('');
    setOpenFolderId(null);
    setEditMode(false);
    setContextMenu(null);
    void hideWindow().catch((error: unknown) => {
      console.warn('点击空白隐藏窗口失败', error);
    });
  }

  function handleStageWheel(event: ReactWheelEvent<HTMLElement>): void {
    if (
      mode !== 'pages' ||
      settingsOpen ||
      contextMenu !== null ||
      renameTarget !== null ||
      deleteTarget !== null
    ) {
      return;
    }
    const horizontal =
      Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.shiftKey ? event.deltaY : 0;
    if (horizontal === 0) {
      return;
    }
    const wheel = wheelRef.current;
    if (wheel.accum !== 0 && Math.sign(wheel.accum) !== Math.sign(horizontal)) {
      wheel.accum = 0;
    }
    wheel.accum += horizontal;
    const now = performance.now();
    if (Math.abs(wheel.accum) >= 36 && now - wheel.lastNav > 240) {
      const direction = wheel.accum > 0 ? 1 : -1;
      wheel.accum = 0;
      wheel.lastNav = now;
      goToPage(safePage + direction);
    }
  }

  function handleToastAction(toast: ToastMessage): void {
    toast.action?.onClick();
    dismissToast(toast.id);
  }

  // ---------------------------------------------------------------------------
  // 键盘
  // ---------------------------------------------------------------------------
  function handleWindowKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) {
      return;
    }
    const target = event.target instanceof HTMLElement ? event.target : null;
    const tagName = target?.tagName ?? '';
    const isTextTarget =
      tagName === 'INPUT' ||
      tagName === 'TEXTAREA' ||
      tagName === 'SELECT' ||
      Boolean(target?.isContentEditable);

    if (renameTarget !== null || deleteTarget !== null) {
      return;
    }
    if (settingsOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSettingsOpen(false);
      }
      return;
    }
    if (contextMenu !== null) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setContextMenu(null);
      }
      return;
    }
    if (apps === null) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      if (query.length > 0) {
        clearQuery();
      } else if (openFolderId !== null) {
        closeFolder();
      } else if (editMode) {
        setEditMode(false);
        setDraggingId(null);
        setDropTargetId(null);
      } else if (isTauriRuntime()) {
        void hideWindow();
      }
      return;
    }

    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (openFolderId !== null) {
        setOpenFolderId(null);
      }
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }
    if (mod && event.key === ',') {
      event.preventDefault();
      setSettingsOpen(true);
      return;
    }
    if (mod && event.key.toLowerCase() === 'q') {
      event.preventDefault();
      void handleQuit();
      return;
    }
    if (mod || event.altKey) {
      return;
    }

    if (isTextTarget) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (gridEntries.length === 0) {
          return;
        }
        event.preventDefault();
        focusGridTile(event.key === 'ArrowDown' ? 0 : gridEntries.length - 1);
      } else if (event.key === 'Enter' && mode === 'search' && searchHits.length > 0) {
        event.preventDefault();
        void handleLaunch(searchHits[0].item.app);
      }
      return;
    }

    const activeTile = target?.closest<HTMLElement>('[data-grid-index]') ?? null;
    const activeIndex = activeTile ? Number(activeTile.dataset.gridIndex) : -1;
    const total = gridEntries.length;
    const cols = layout.cols;
    const pagesMode = mode === 'pages';

    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp'
    ) {
      event.preventDefault();
      if (total === 0) {
        return;
      }
      if (activeIndex < 0) {
        focusGridTile(0);
        return;
      }
      const deltaX = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      const deltaY = event.key === 'ArrowDown' ? cols : event.key === 'ArrowUp' ? -cols : 0;
      if (pagesMode) {
        const absolute = safePage * layout.pageSize + activeIndex;
        const next = absolute + deltaX + deltaY;
        if (next < 0 || next >= view.items.length) {
          return;
        }
        focusAbsoluteItem(next);
      } else {
        const next = activeIndex + deltaX + deltaY;
        if (next < 0 || next >= total) {
          return;
        }
        focusGridTile(next);
      }
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      if (total === 0) {
        return;
      }
      if (pagesMode) {
        focusAbsoluteItem(event.key === 'Home' ? 0 : view.items.length - 1);
      } else {
        focusGridTile(event.key === 'Home' ? 0 : total - 1);
      }
      return;
    }

    if (event.key === 'PageDown' || event.key === 'PageUp') {
      if (!pagesMode) {
        return;
      }
      event.preventDefault();
      const targetPage = Math.min(
        Math.max(0, safePage + (event.key === 'PageDown' ? 1 : -1)),
        totalPages - 1,
      );
      if (targetPage === safePage) {
        return;
      }
      pendingFocusRef.current = 0;
      goToPage(targetPage);
      return;
    }

    if (event.key === 'Backspace') {
      event.preventDefault();
      searchInputRef.current?.focus();
      if (query.length > 0) {
        setQuery((previous) => previous.slice(0, -1));
      }
      return;
    }

    if (event.key === ' ') {
      return;
    }

    if (event.key.length === 1) {
      event.preventDefault();
      if (event.key === '/') {
        if (openFolderId !== null) {
          setOpenFolderId(null);
        }
        searchInputRef.current?.focus();
        return;
      }
      if (openFolderId !== null) {
        setOpenFolderId(null);
      }
      setEditMode(false);
      setQuery((previous) => previous + event.key);
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }

  keyHandlerRef.current = handleWindowKeyDown;

  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      keyHandlerRef.current(event);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // ---------------------------------------------------------------------------
  // 渲染
  // ---------------------------------------------------------------------------
  const appStyle: CssVars = {
    '--wall-blur': `${settings.backgroundBlur}px`,
    '--side-pad': `${layout.sidePad}px`,
  };
  const modifier = modifierKeyLabel(platform);
  const ready = apps !== null;

  const gridProps = {
    layout,
    showLabels: settings.showLabels,
    launchingId,
    draggingId,
    dropTargetId,
    onActivate: activateEntry,
    onContextMenu: handleContextMenu,
    onHide: hideApplication,
    onDragStart: handleDragStart,
    onDragOver: handleDragOver,
    onDrop: handleDrop,
    onDragEnd: handleDragEnd,
  };

  return (
    <div
      className="app"
      data-theme={effectiveTheme}
      data-wp={settings.wallpaper}
      style={appStyle}
      onDragOver={handleDragOverEvent}
    >
      <div className="backdrop" aria-hidden="true">
        <div className="wallpaper" />
        <div className="wallpaper-grain" />
        <div className="wallpaper-shade" />
      </div>

      {!ready ? (
        <BootScreen
          error={bootError}
          scanning={scanning}
          onRetry={() => {
            void scanApps({ force: true, announce: false });
          }}
        />
      ) : (
        <>
          <header className="topbar">
            <div className="topbar-left">
              {editMode ? (
                <div className="edit-banner" role="status">
                  <span className="edit-dot" aria-hidden="true" />
                  <span className="edit-banner-title">整理模式</span>
                  <span className="edit-banner-sub">拖动排序 · 点 × 隐藏</span>
                </div>
              ) : (
                <div className="brand-chip">
                  <BrandMark size={24} />
                  <span className="brand-name">UniLaunch</span>
                </div>
              )}
            </div>
            <div className="topbar-center">
              <SearchBar
                query={query}
                inputRef={searchInputRef}
                shortcutLabel={`${modifier} K`}
                onQueryChange={handleQueryChange}
                onClear={clearQuery}
              />
            </div>
            <div className="topbar-right">
              {editMode ? (
                <button
                  type="button"
                  className="glass-button glass-button-text is-active"
                  onClick={toggleEditMode}
                  aria-label="完成整理"
                  title="完成整理 (Esc)"
                >
                  <Check size={16} aria-hidden="true" />
                  <span>完成</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="glass-button"
                  onClick={toggleEditMode}
                  disabled={query.trim().length > 0 || activeFolder !== null}
                  aria-label="整理布局"
                  title="整理布局：拖动排序、隐藏应用"
                >
                  <Pencil size={17} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="glass-button"
                onClick={() => {
                  void scanApps({ force: true, announce: true });
                }}
                disabled={scanning}
                aria-label="重新扫描应用"
                title="重新扫描应用"
              >
                <RefreshCw size={18} className={scanning ? 'is-spinning' : ''} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="glass-button"
                onClick={() => setSettingsOpen(true)}
                aria-label="设置"
                title={`设置 (${modifier} ,)`}
              >
                <SettingsIcon size={18} aria-hidden="true" />
              </button>
            </div>
          </header>

          <main className="stage" onWheel={handleStageWheel} onClick={handleStageClick}>
            {mode === 'pages' ? (
              <div className="pages-view">
                <div
                  className={`pages-layer is-active dir-${pageTransition?.dir ?? pageDir}`}
                  key={`page-${safePage}`}
                >
                  <LauncherGrid
                    {...gridProps}
                    entries={pageEntries}
                    editing={editMode}
                    draggableApps={editMode}
                    animateIn={false}
                  />
                </div>
                {pageTransition && outgoingEntries.length > 0 ? (
                  <div
                    className={`pages-layer is-leaving dir-${pageTransition.dir}`}
                    key={`leaving-${pageTransition.from}-${pageTransition.token}`}
                    aria-hidden="true"
                    inert
                  >
                    <LauncherGrid
                      {...gridProps}
                      entries={outgoingEntries}
                      editing={editMode}
                      draggableApps={false}
                      animateIn={false}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {mode === 'search' ? (
              <div className="search-view">
                {searchEntries.length > 0 ? (
                  <LauncherGrid
                    {...gridProps}
                    entries={searchEntries}
                    editing={false}
                    draggableApps={false}
                    animateIn={false}
                  />
                ) : (
                  <div className="empty-state" role="status">
                    <div className="empty-icon">
                      <Search size={26} aria-hidden="true" />
                    </div>
                    <h2>没有找到「{query.trim()}」</h2>
                    <p>试试更短的关键词、应用名称的一部分，或者检查拼写。</p>
                    <button type="button" className="btn btn-soft" onClick={clearQuery}>
                      清空搜索
                    </button>
                  </div>
                )}
              </div>
            ) : null}

            {mode === 'folder' && activeFolder ? (
              <div className="folder-view" key={activeFolder.id}>
                <div className="folder-head">
                  <button
                    type="button"
                    className="glass-button folder-back"
                    onClick={closeFolder}
                    aria-label="返回上一级"
                    title="返回 (Esc)"
                  >
                    <ChevronLeft size={20} aria-hidden="true" />
                  </button>
                  <div className="folder-title-group">
                    <h2 className="folder-title">{activeFolder.name}</h2>
                    <p className="folder-count">{activeFolder.apps.length} 个应用</p>
                  </div>
                </div>
                <div className="folder-scroll">
                  <div className="folder-grid-wrap">
                    <LauncherGrid
                      {...gridProps}
                      entries={folderEntries}
                      editing={false}
                      draggableApps={false}
                      animateIn
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {mode === 'empty' ? (
              <div className="empty-state empty-state-page" role="status">
                <div className="empty-icon">
                  <Sparkles size={26} aria-hidden="true" />
                </div>
                <h2>还没有可显示的启动项</h2>
                <p>可能是应用列表为空，或所有应用都被隐藏了。可以重新扫描，或到设置里恢复隐藏的应用。</p>
                <div className="empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      void scanApps({ force: true, announce: true });
                    }}
                    disabled={scanning}
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    重新扫描
                  </button>
                  <button type="button" className="btn btn-soft" onClick={() => setSettingsOpen(true)}>
                    <SettingsIcon size={15} aria-hidden="true" />
                    打开设置
                  </button>
                </div>
              </div>
            ) : null}
          </main>

          <footer className="footer">
            {mode === 'pages' && totalPages > 1 ? (
              <div className="pager" role="group" aria-label="分页">
                {Array.from({ length: totalPages }, (_, index) => {
                  const active = index === safePage;
                  return (
                    <button
                      key={index}
                      type="button"
                      className={`page-dot ${active ? 'is-active' : ''}`}
                      aria-label={`第 ${index + 1} 页`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => goToPage(index)}
                    />
                  );
                })}
              </div>
            ) : null}
            {mode === 'pages' && totalPages <= 1 ? (
              <p className="footer-hint">
                {editMode ? '拖动图标调整顺序 · 点 × 隐藏应用 · Esc 完成' : '共 ' + view.items.length + ' 项 · 右键应用可管理'}
              </p>
            ) : null}
            {mode === 'search' ? (
              <p className="footer-hint">
                {searchHits.length > 0
                  ? `找到 ${searchHits.length} 个应用 · Enter 打开第一个`
                  : '按 Esc 清空搜索'}
              </p>
            ) : null}
            {mode === 'folder' ? (
              <p className="footer-hint">Esc 返回 · ↑ ↓ ← → 移动 · 右键可管理</p>
            ) : null}
            {mode === 'pages' && totalPages > 1 && editMode ? (
              <p className="footer-hint footer-hint-overlay">拖动排序 · 点 × 隐藏 · Esc 完成</p>
            ) : null}
            {scanning && ready ? (
              <span className="scan-pill" role="status">
                <RefreshCw size={12} className="is-spinning" aria-hidden="true" />
                扫描中…
              </span>
            ) : null}
          </footer>

          {settingsOpen ? (
            <SettingsDrawer
              settings={settings}
              runtime={runtime}
              apps={apps ?? []}
              layout={layout}
              scanning={scanning}
              onChange={setSettings}
              onHotkeyChange={handleHotkeyChange}
              onRescan={() => {
                void scanApps({ force: true, announce: true });
              }}
              onOpenConfigDir={() => {
                void handleOpenConfigDir();
              }}
              onQuit={() => {
                void handleQuit();
              }}
              onClose={() => setSettingsOpen(false)}
              gestureStatus={gestureStatus}
              onGestureToggle={(enabled) => {
                void handleGestureToggle(enabled);
              }}
              onGestureRequestPermission={() => {
                void handleGestureRequestPermission();
              }}
              onGestureOpenSettings={() => {
                void handleGestureOpenSettings();
              }}
              onGestureRefresh={() => {
                void handleGestureRefresh();
              }}
              onSystemGestureTakeover={() => {
                void handleSystemGestureTakeover();
              }}
              onSystemGestureRestore={() => {
                void handleSystemGestureRestore();
              }}
              onOpenTrackpadSettings={() => {
                void handleOpenTrackpadSettings();
              }}
            />
          ) : null}

          {contextMenu ? (
            <ContextMenu
              x={contextMenu.x}
              y={contextMenu.y}
              entry={contextMenu.entry}
              platform={platform}
              onClose={() => setContextMenu(null)}
              onOpen={() => {
                activateEntry(contextMenu.entry, true);
              }}
              onReveal={() => {
                const app = contextMenu.entry.app;
                if (app) {
                  void revealApplication(app);
                }
              }}
              onRename={() => {
                const app = contextMenu.entry.app;
                if (app) {
                  setRenameTarget(app);
                }
              }}
              onHide={() => hideApplication(contextMenu.entry)}
              onTrash={() => {
                const app = contextMenu.entry.app;
                if (app) {
                  setDeleteTarget(app);
                }
              }}
              onArrange={startArrange}
            />
          ) : null}

          {renameTarget ? (
            <RenameDialog
              initialName={displayName(renameTarget, settings)}
              onCancel={() => setRenameTarget(null)}
              onSave={saveRename}
            />
          ) : null}

          {deleteTarget ? (
            <DeleteDialog
              appName={displayName(deleteTarget, settings)}
              busy={deleting}
              onCancel={() => {
                if (!deleting) {
                  setDeleteTarget(null);
                }
              }}
              onConfirm={() => {
                void confirmDeleteApplication();
              }}
            />
          ) : null}
        </>
      )}

      <Toasts toasts={toasts} onDismiss={dismissToast} onAction={handleToastAction} />
    </div>
  );
}
