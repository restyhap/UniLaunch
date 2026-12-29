import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  X,
} from 'lucide-react';
import {
  formatError,
  getAutostartEnabled,
  getGestureStatus,
  getRuntimeInfo,
  hideWindow,
  isTauriRuntime,
  launchApp,
  listApps,
  loadPersistedState,
  onRescanRequested,
  onScrollPhase,
  onWindowHiding,
  onWindowShowing,
  openConfigDir,
  openGestureSettings,
  openTrackpadSettings,
  quitApp,
  requestGesturePermission,
  restoreLauncherWindow,
  restoreSystemGestures,
  revealApp,
  savePersistedState,
  setAutostartEnabled,
  setFrostedBlur,
  setWindowAppearance,
  setGestureEnabled,
  setFrostedClarity,
  setGlobalHotkey,
  takeoverSystemGestures,
  trashApp,
} from './lib/api';
import { buildCatalogView, displayName, searchCatalog, suggestFolderName } from './lib/catalog';
import { I18nProvider } from './lib/i18n';
import { translate } from './lib/i18nCore';
import type { MessageKey } from './lib/i18nCore';
import type { CatalogView, ShelfItem } from './lib/catalog';
import { DEFAULT_SETTINGS } from './lib/defaults';
import { formatHotkey, modifierKeyLabel } from './lib/format';
import { effectiveFrostValues } from './lib/frost';
import { shouldDismissGesturePermissionPrompt, shouldPromptGesturePermission } from './lib/gesturePermission';
import { computeFolderLayout, computeLayout } from './lib/layout';
import { paginate } from './lib/pagination';
import { mergeSettings, serializeState } from './lib/settings';
import { createWheelState, wheelGestureDirection } from './lib/wheel';
import {
  applyNativeScrollPhase,
  createNativeWheelState,
  nativeWheelDirection,
  nativeWheelOwnsEvent,
} from './lib/nativeWheel';
import type { AppEntry, GestureStatus, RuntimeInfo, Settings, ToastMessage } from './lib/types';
import { useToasts } from './hooks/useToasts';
import { BootScreen } from './components/BootScreen';
import { BrandMark } from './components/BrandMark';
import { ContextMenu } from './components/ContextMenu';
import { DeleteDialog } from './components/DeleteDialog';
import { FolderNameDialog } from './components/FolderNameDialog';
import { LauncherGrid } from './components/LauncherGrid';
import type { DropMode, DropTarget, GridEntry } from './components/LauncherGrid';
import { PermissionDialog } from './components/PermissionDialog';
import { RenameDialog } from './components/RenameDialog';
import { SearchBar } from './components/SearchBar';
import { SettingsDrawer } from './components/SettingsDrawer';
import { Toasts } from './components/Toasts';

type CssVars = CSSProperties & Record<`--${string}`, string | number>;
type ViewMode = 'pages' | 'search' | 'empty';

interface ContextMenuState {
  x: number;
  y: number;
  entry: GridEntry;
}

interface PendingFolderState {
  sourceId: string;
  targetId: string;
  sourceName: string;
  targetName: string;
  defaultName: string;
  /** 要放入新文件夹的全部成员（含目标应用），按目标应用在最前排列。 */
  memberIds: string[];
  appNames: string[];
}

type FolderRect = { left: number; top: number; width: number; height: number };
type DragEdgeHint = 'previous' | 'next';

/** 当前顶层顺序的 token 列表：应用 id、自定义文件夹 id，以及文件夹成员的 id（用于回退排序）。 */
function orderedViewTokens(view: CatalogView): string[] {
  const ids: string[] = [];
  for (const item of view.items) {
    if (item.kind === 'app') {
      ids.push(item.id);
    } else {
      ids.push(item.id);
      for (const app of item.apps) {
        ids.push(app.id);
      }
    }
  }
  return ids;
}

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
  // 文件夹弹窗优先：背景页面仍挂载在 DOM 中，但键盘焦点必须落在最上层弹窗内。
  const folderTile = document.querySelector<HTMLElement>(`.folder-modal-card [data-grid-index="${index}"]`);
  if (folderTile) {
    folderTile.focus();
    return;
  }
  const selector = `.pages-slide.is-active [data-grid-index="${index}"], .search-view [data-grid-index="${index}"]`;
  document.querySelector<HTMLElement>(selector)?.focus();
}

export default function App() {
  const { toasts, pushToast, dismissToast } = useToasts();

  const [settings, setSettings] = useState<Settings>(cloneDefaultSettings);
  const t = useMemo(
    () => (key: MessageKey, vars?: Record<string, string | number>) => translate(settings.language, key, vars),
    [settings.language],
  );
  const [hydrated, setHydrated] = useState(false);
  const [apps, setApps] = useState<AppEntry[] | null>(null);
  const [platform, setPlatform] = useState<string>(() => (isTauriRuntime() ? '' : 'web'));
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [scanning, setScanning] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [gestureStatus, setGestureStatus] = useState<GestureStatus | null>(null);
  const [autostartEnabled, setAutostartEnabledState] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [permissionDialogOpen, setPermissionDialogOpen] = useState(false);

  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [folderDragOutside, setFolderDragOutside] = useState(false);
  const [mountedPages, setMountedPages] = useState<Set<number>>(() => new Set([0]));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renameTarget, setRenameTarget] = useState<AppEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AppEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pendingFolder, setPendingFolder] = useState<PendingFolderState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [dragEdgeHint, setDragEdgeHint] = useState<DragEdgeHint | null>(null);
  const [dragPageResetSignal, setDragPageResetSignal] = useState(0);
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

  const effectiveTheme = settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : settings.theme;
  const frostValues = useMemo(
    () => effectiveFrostValues(settings, effectiveTheme),
    [
      effectiveTheme,
      settings.backgroundBlur,
      settings.frostAuto,
      settings.frostOpacity,
      settings.frostClarity,
      settings.frostBlur,
      settings.frostTexture,
      settings.frostDarkOpacity,
      settings.frostDarkClarity,
      settings.frostDarkBlur,
      settings.frostDarkTexture,
    ],
  );

  // 同步原生窗口外观：显式深浅色强制外观；跟随系统时清除强制，交由系统决定。
  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    void setWindowAppearance(settings.theme)
      .then(() => {
        // 从显式主题切回跟随系统后，原生外观已释放，重新读取系统的深浅色。
        if (settings.theme === 'system' && typeof window.matchMedia === 'function') {
          setSystemDark(window.matchMedia('(prefers-color-scheme: dark)').matches);
        }
      })
      .catch((error: unknown) => {
        console.warn('同步窗口外观失败', error);
      });
  }, [settings.theme]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const folderCardRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<number | null>(null);
  // 从文件夹弹窗拖出应用后弹窗会立即卸载，浏览器随后补发的 click 可能落到背景图块上；
  // 只拦截这一次补发的 click，下一次 pointerdown 会立即解除。
  const suppressSyntheticClickRef = useRef(false);
  const folderSourceRectRef = useRef<FolderRect | null>(null);
  const folderClosingRef = useRef(false);
  const autoPageTimerRef = useRef<number | null>(null);
  const autoPageDirRef = useRef<-1 | 0 | 1>(0);
  const autoPageLastFlipRef = useRef(0);
  const totalPagesRef = useRef(1);
  const initialFocusRef = useRef(false);
  const scanningRef = useRef(false);
  const launchBusyRef = useRef(false);
  const saveErrorShownRef = useRef(false);
  const gestureEnabledRef = useRef(true);
  const gesturePermissionPromptedRef = useRef(false);
  const gestureConflictNoticeRef = useRef(false);
  const wheelRef = useRef(createWheelState());
  const nativeWheelRef = useRef(createNativeWheelState());
  const lastDiscreteWheelAtRef = useRef(0);
  const pageRef = useRef(0);
  const appRootRef = useRef<HTMLDivElement>(null);
  const windowAnimTimerRef = useRef<number | null>(null);
  const focusRefreshTimerRef = useRef<number | null>(null);
  const gestureSystemActionAtRef = useRef(0);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const scanAppsRef = useRef<
    (options: { force: boolean; announce: boolean; silent?: boolean }) => Promise<void>
  >(async () => undefined);
  const lastAutoRefreshRef = useRef(0);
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
        pushToast({ tone: 'error', message: t('toast.loadFailed', { error: formatError(loadError) }) });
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

  // 开机自启动以系统登录项/LaunchAgent 为真源，加载完成后读取一次。
  useEffect(() => {
    if (!hydrated) {
      return;
    }
    let cancelled = false;
    void getAutostartEnabled()
      .then((enabled) => {
        if (!cancelled) {
          setAutostartEnabledState(enabled);
        }
      })
      .catch((error: unknown) => {
        console.warn('读取开机自启动状态失败', error);
      });
    return () => {
      cancelled = true;
    };
  }, [hydrated]);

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
        pushToast({ tone: 'error', message: t('toast.saveFailed', { error: formatError(error) }) });
        window.setTimeout(() => {
          saveErrorShownRef.current = false;
        }, 4000);
      });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [settings, hydrated, pushToast]);

  const scanApps = useCallback(
    async (options: { force: boolean; announce: boolean; silent?: boolean }): Promise<void> => {
      if (scanningRef.current) {
        return;
      }
      scanningRef.current = true;
      setScanning(true);
      if (!options.announce && !options.silent) {
        setBootError(null);
      }
      try {
        const result = await listApps(options.force);
        if (options.silent) {
          // 后台焦点刷新不阻塞首屏入场/翻页动画，用低优先级 transition 应用结果。
          startTransition(() => {
            setApps(result.apps);
            setPlatform(result.platform);
          });
        } else {
          setApps(result.apps);
          setPlatform(result.platform);
        }
        setBootError(null);
        if (options.announce) {
          pushToast({ tone: 'success', message: t('toast.refreshed', { count: result.apps.length }) });
        }
      } catch (error) {
        const message = formatError(error);
        if (options.announce) {
          pushToast({ tone: 'error', message: t('toast.scanFailed', { error: message }) });
        } else if (!options.silent) {
          setBootError(message);
        } else {
          console.warn('自动刷新应用列表失败', error);
        }
      } finally {
        scanningRef.current = false;
        lastAutoRefreshRef.current = Date.now();
        setScanning(false);
      }
    },
    [pushToast],
  );
  scanAppsRef.current = scanApps;

  // 首次打开即强制扫描一次；焦点刷新改在唤出动画结束后的后台静默执行（且有 30s 冷却），
  // 避免首次显示时立刻重扫并回传数 MB 图标数据阻塞首屏。
  useEffect(() => {
    void scanApps({ force: true, announce: false });
  }, [scanApps]);

  useEffect(() => {
    return onRescanRequested(() => {
      const target = scanAppsRef.current;
      void target({ force: true, announce: true });
    });
  }, []);

  // macOS 原生 NSEvent 相位：一次手指按下到抬起固定只允许翻一页，长划动/惯性尾不会再触发第二页。
  useEffect(() => {
    return onScrollPhase((phase) => {
      const now = performance.now();
      applyNativeScrollPhase(nativeWheelRef.current, phase, now);
      if (phase === 'finger-began' || phase === 'finger-ended' || phase === 'momentum-ended') {
        wheelRef.current = createWheelState();
      }
    });
  }, []);

  // 后端整窗淡入/淡出时，内容层同步做轻微位移/缩放；只动 transform/opacity，单层合成。
  useEffect(() => {
    const offShowing = onWindowShowing(() => {
      playWindowAnimation('is-revealing', 230);
      // 窗口隐藏期间 WKWebView 定时器可能被节流；每次重新显示都同步权限/监听状态。
      void refreshGestureStatus();
    });
    const offHiding = onWindowHiding(() => {
      if (focusRefreshTimerRef.current !== null) {
        window.clearTimeout(focusRefreshTimerRef.current);
        focusRefreshTimerRef.current = null;
      }
      playWindowAnimation('is-leaving', 130);
    });
    return () => {
      offShowing();
      offHiding();
      if (windowAnimTimerRef.current !== null) {
        window.clearTimeout(windowAnimTimerRef.current);
        windowAnimTimerRef.current = null;
      }
      if (focusRefreshTimerRef.current !== null) {
        window.clearTimeout(focusRefreshTimerRef.current);
        focusRefreshTimerRef.current = null;
      }
    };
  }, [refreshGestureStatus]);

  // 所有壁纸共用同一套质感参数：桌面透出（原生 alpha）与真实高斯模糊半径同步到原生层。
  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    void setFrostedClarity(frostValues.clarity).catch((error: unknown) => {
      console.warn('调整壁纸桌面透出失败', error);
    });
  }, [settings.wallpaper, frostValues.clarity]);

  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    void setFrostedBlur(frostValues.blur).catch((error: unknown) => {
      console.warn('调整壁纸模糊半径失败', error);
    });
  }, [settings.wallpaper, frostValues.blur]);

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
          message: t('toast.gestureConflict'),
          durationMs: 7500,
          action: {
            label: t('action.takeover'),
            onClick: () => setSettingsOpen(true),
          },
        });
      }
      if (
        !gesturePermissionPromptedRef.current &&
        shouldPromptGesturePermission(status, {
          hydrated: true,
          platform,
          tauri: isTauriRuntime(),
          gestureEnabled: gestureEnabledRef.current,
        })
      ) {
        gesturePermissionPromptedRef.current = true;
        setPermissionDialogOpen(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrated, platform, refreshGestureStatus, pushToast]);

  // 授权完成后自动收起权限弹窗；关闭四指手势时也不再提示。
  useEffect(() => {
    if (!permissionDialogOpen) {
      return;
    }
    if (shouldDismissGesturePermissionPrompt(gestureStatus, settings.gestureEnabled)) {
      setPermissionDialogOpen(false);
    }
  }, [permissionDialogOpen, settings.gestureEnabled, gestureStatus]);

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

  // 未授权期间保持轻量轮询：用户从系统设置授权/重新添加当前应用后，后端会立即重挂监听器，
  // 不必等到重新打开设置或重启应用。
  useEffect(() => {
    if (
      !hydrated ||
      settingsOpen ||
      platform !== 'macos' ||
      !isTauriRuntime() ||
      !settings.gestureEnabled ||
      gestureStatus?.permission === 'granted'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshGestureStatus();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [
    hydrated,
    settingsOpen,
    platform,
    settings.gestureEnabled,
    gestureStatus?.permission,
    refreshGestureStatus,
  ]);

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
      if (isTauriRuntime()) {
        void restoreLauncherWindow().catch((error: unknown) => {
          console.warn('恢复启动台窗口层级失败', error);
        });
        void refreshGestureStatus();
      }
      if (
        renameTarget !== null ||
        deleteTarget !== null ||
        pendingFolder !== null ||
        settingsOpen
      ) {
        return;
      }
      setQuery('');
      setFolderDragOutside(false);
      setOpenFolderId(null);
      setContextMenu(null);
      setSelectedIds((previous) => (previous.size > 0 ? new Set() : previous));
      clearAutoPageTimer();
      if (appRootRef.current?.classList.contains('is-leaving')) {
        playWindowAnimation('is-revealing', 230);
      }
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
      const now = Date.now();
      if (now - lastAutoRefreshRef.current > 30_000) {
        if (focusRefreshTimerRef.current !== null) {
          window.clearTimeout(focusRefreshTimerRef.current);
        }
        // 等整窗淡入/内容入场完成后再静默刷新，第一次唤出不会触发重扫。
        focusRefreshTimerRef.current = window.setTimeout(() => {
          focusRefreshTimerRef.current = null;
          const scheduledAt = Date.now();
          if (scheduledAt - lastAutoRefreshRef.current <= 30_000) {
            return;
          }
          lastAutoRefreshRef.current = scheduledAt;
          void scanAppsRef.current({ force: true, announce: false, silent: true });
          if (isTauriRuntime()) {
            void getRuntimeInfo()
              .then((info) => setRuntime(info))
              .catch((error: unknown) => console.warn('刷新运行信息失败', error));
          }
        }, 1100);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      if (focusRefreshTimerRef.current !== null) {
        window.clearTimeout(focusRefreshTimerRef.current);
        focusRefreshTimerRef.current = null;
      }
    };
  }, [renameTarget, deleteTarget, pendingFolder, settingsOpen, refreshGestureStatus]);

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
        safeTop: runtime?.safeTop ?? 0,
      }),
    [
      viewport.width,
      viewport.height,
      settings.iconSize,
      settings.columns,
      settings.rows,
      settings.showLabels,
      runtime?.safeTop,
    ],
  );


  const view = useMemo(() => buildCatalogView(apps ?? [], settings), [apps, settings]);
  const searchHits = useMemo(
    () => (query.trim().length > 0 ? searchCatalog(view, settings, query) : []),
    [view, settings, query],
  );
  const activeFolder = useMemo(
    () => (openFolderId !== null ? view.folders.find((folder) => folder.id === openFolderId) ?? null : null),
    [openFolderId, view.folders],
  );
  const folderLayout = useMemo(
    () =>
      computeFolderLayout(activeFolder?.apps.length ?? 0, viewport.width, {
        iconSize: settings.iconSize,
        showLabels: settings.showLabels,
      }),
    [activeFolder?.apps.length, viewport.width, settings.iconSize, settings.showLabels],
  );
  const pageSlice = useMemo(
    () => paginate(view.items, layout.pageSize, page),
    [view.items, layout.pageSize, page],
  );
  const totalPages = pageSlice.totalPages;
  const safePage = pageSlice.page;
  pageRef.current = safePage;
  totalPagesRef.current = totalPages;
  const mode: ViewMode =
    apps === null
      ? 'empty'
      : query.trim().length > 0
        ? 'search'
        : view.items.length === 0
          ? 'empty'
          : 'pages';

  const pageEntriesList = useMemo<GridEntry[][]>(
    () =>
      Array.from({ length: pageSlice.totalPages }, (_, index) =>
        paginate(view.items, layout.pageSize, index).items.map(shelfToGridEntry),
      ),
    [view.items, layout.pageSize, pageSlice.totalPages],
  );
  const pageEntries = pageEntriesList[safePage] ?? [];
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
  const gridEntries = mode === 'search' ? searchEntries : pageEntries;
  const dragEntryLookup = useMemo(() => {
    const map = new Map<string, GridEntry>();
    for (const entries of pageEntriesList) {
      for (const entry of entries) {
        map.set(entry.id, entry);
      }
    }
    for (const entry of folderEntries) {
      map.set(entry.id, entry);
    }
    return map;
  }, [pageEntriesList, folderEntries]);
  const resolveExternalDragEntry = useCallback(
    (id: string): GridEntry | null => dragEntryLookup.get(id) ?? null,
    [dragEntryLookup],
  );

  // 首屏只挂载当前页；翻页时同步挂载目标页，剩余页面等真正空闲时再预挂载。
  // 这样首次显示只解码/布局当前页图标，也不会在用户翻页动画进行中批量渲染其它页造成掉帧。
  const mountPage = useCallback((target: number, count: number): void => {
    if (target < 0 || target >= count) {
      return;
    }
    setMountedPages((previous) => {
      if (previous.has(target)) {
        return previous;
      }
      const next = new Set(previous);
      next.add(target);
      return next;
    });
  }, []);

  useEffect(() => {
    mountPage(safePage, totalPages);
  }, [safePage, totalPages, mountPage]);

  useEffect(() => {
    if (totalPages <= 1) {
      return;
    }
    let cancelled = false;
    const timers: number[] = [];
    // 首屏展示与入场动画完成后再逐页预挂载（每次只挂一页），
    // 避免 WKWebView 无 requestIdleCallback 时 320ms 一次性渲染剩余所有页面造成首次显示卡顿。
    const scheduleNext = (delay: number, remaining: number): void => {
      if (remaining <= 0) {
        return;
      }
      const timer = window.setTimeout(() => {
        if (cancelled) {
          return;
        }
        startTransition(() => {
          setMountedPages((previous) => {
            if (previous.size >= totalPages) {
              return previous;
            }
            let nextIndex = -1;
            for (let index = 0; index < totalPages; index += 1) {
              if (!previous.has(index)) {
                nextIndex = index;
                break;
              }
            }
            if (nextIndex < 0) {
              return previous;
            }
            const next = new Set(previous);
            next.add(nextIndex);
            return next;
          });
        });
        scheduleNext(320, remaining - 1);
      }, delay);
      timers.push(timer);
    };
    scheduleNext(1100, totalPages - 1);
    return () => {
      cancelled = true;
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [totalPages]);

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage);
    }
  }, [page, safePage]);

  // 选择集合只保留当前顶层可见项；切换搜索/空态/打开文件夹时清空多选。
  useEffect(() => {
    setSelectedIds((previous) => {
      if (previous.size === 0) {
        return previous;
      }
      const valid = new Set(view.items.map((item) => item.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of previous) {
        if (valid.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [view.items]);

  useEffect(() => {
    if (mode !== 'pages' || activeFolder !== null) {
      setSelectedIds((previous) => (previous.size > 0 ? new Set() : previous));
    }
  }, [mode, activeFolder]);

  // 文件夹从源图标位置展开：测量最终卡片位置后，用 FLIP（仅 transform/opacity）从源图标矩形放大到居中弹窗。
  // 只依赖 openFolderId：文件夹内部排序会刷新 activeFolder 对象，但弹窗必须保持打开，不能重播入场动画。
  useLayoutEffect(() => {
    if (openFolderId === null) {
      return;
    }
    const card = folderCardRef.current;
    if (!card) {
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const finalRect = card.getBoundingClientRect();
    if (finalRect.width <= 0 || finalRect.height <= 0) {
      return;
    }
    const source = folderSourceRectRef.current;
    if (source) {
      const dx = source.left - finalRect.left;
      const dy = source.top - finalRect.top;
      const sx = Math.max(0.04, source.width / finalRect.width);
      const sy = Math.max(0.04, source.height / finalRect.height);
      card.animate(
        [
          {
            transformOrigin: '0 0',
            transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
            opacity: 0.2,
          },
          {
            transformOrigin: '0 0',
            transform: 'translate3d(0, 0, 0) scale(1, 1)',
            opacity: 1,
          },
        ],
        { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    } else {
      card.animate(
        [
          { transform: 'translate3d(0, 14px, 0) scale(0.94)', opacity: 0 },
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
  }, [openFolderId]);

  useEffect(() => {
    if (openFolderId !== null && activeFolder === null) {
      setFolderDragOutside(false);
      setOpenFolderId(null);
    }
  }, [openFolderId, activeFolder]);

  useEffect(() => {
    if (mode !== 'pages' && (draggingId !== null || dropTarget !== null)) {
      setDraggingId(null);
      setDropTarget(null);
    }
  }, [mode, draggingId, dropTarget]);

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
      // 用 ref 记录当前/已排队的目标页：连续两个滑动即使落在同一帧，也会按第 2、3 页依次前进。
      if (clamped === pageRef.current) {
        return;
      }
      pageRef.current = clamped;
      mountPage(clamped, totalPages);
      setPage(clamped);
    },
    [totalPages, mountPage],
  );

  function focusAbsoluteItem(absoluteIndex: number): void {
    const targetPage = Math.floor(absoluteIndex / layout.pageSize);
    const targetIndex = absoluteIndex % layout.pageSize;
    if (targetPage !== safePage) {
      pendingFocusRef.current = targetIndex;
      mountPage(targetPage, totalPages);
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
      setContextMenu(null);
    }
  }

  function clearQuery(): void {
    setQuery('');
    pendingFocusRef.current = null;
    window.requestAnimationFrame(() => searchInputRef.current?.focus());
  }

  function closeFolderImmediate(): void {
    if (activeFolder) {
      const index = view.items.findIndex((item) => item.id === activeFolder.id);
      if (index >= 0) {
        const itemPage = Math.floor(index / layout.pageSize);
        if (itemPage !== safePage) {
          pendingFocusRef.current = 0;
          mountPage(itemPage, totalPages);
          setPage(itemPage);
        } else {
          pendingFocusRef.current = index % layout.pageSize;
        }
      }
    }
    folderClosingRef.current = false;
    folderSourceRectRef.current = null;
    setFolderDragOutside(false);
    setOpenFolderId(null);
  }

  function closeFolder(): void {
    const card = folderCardRef.current;
    const source = folderSourceRectRef.current;
    if (folderClosingRef.current) {
      return;
    }
    if (
      !card ||
      !source ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      closeFolderImmediate();
      return;
    }
    const finalRect = card.getBoundingClientRect();
    if (finalRect.width <= 0 || finalRect.height <= 0) {
      closeFolderImmediate();
      return;
    }
    folderClosingRef.current = true;
    card.classList.add('is-closing');
    const dx = source.left - finalRect.left;
    const dy = source.top - finalRect.top;
    const sx = Math.max(0.04, source.width / finalRect.width);
    const sy = Math.max(0.04, source.height / finalRect.height);
    const animation = card.animate(
      [
        {
          transformOrigin: '0 0',
          transform: 'translate3d(0, 0, 0) scale(1, 1)',
          opacity: 1,
        },
        {
          transformOrigin: '0 0',
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
          opacity: 0.15,
        },
      ],
      { duration: 190, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
    );
    let settled = false;
    const finish = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      closeFolderImmediate();
    };
    animation.addEventListener('finish', finish);
    animation.addEventListener('cancel', finish);
    // 极端情况下 Web Animations finish 未触发时兜底。
    window.setTimeout(finish, 240);
  }

  function playWindowAnimation(className: 'is-revealing' | 'is-leaving', durationMs: number): void {
    const root = appRootRef.current;
    if (!root) {
      return;
    }
    if (root.classList.contains(className)) {
      return;
    }
    window.clearTimeout(windowAnimTimerRef.current ?? undefined);
    const wasAnimating = root.classList.contains('is-revealing') || root.classList.contains('is-leaving');
    root.classList.remove('is-revealing', 'is-leaving');
    // 仅在连续显示/隐藏切换时强制一帧 reflow 以重启动画；首次显示不强制整页重排。
    if (wasAnimating) {
      void root.offsetWidth;
    }
    root.classList.add(className);
    windowAnimTimerRef.current = window.setTimeout(() => {
      root.classList.remove(className);
      windowAnimTimerRef.current = null;
    }, durationMs);
  }

  function dismissLauncher(): void {
    // 先在本地立刻启动内容退场（不等 IPC），后端收到 invoke 后同步开始整窗淡出。
    playWindowAnimation('is-leaving', 130);
    void hideWindow().catch((error: unknown) => {
      console.warn('隐藏启动台窗口失败', error);
    });
  }

  async function handleLaunch(app: AppEntry): Promise<void> {
    if (launchBusyRef.current) {
      return;
    }
    launchBusyRef.current = true;
    const startedAt = performance.now();
    setLaunchingId(app.id);
    const label = displayName(app, settings);
    try {
      // 应用打开与点击反馈并行启动：先让图标播完一次短促的启动反馈，
      // 再在反馈结束时隐藏整窗，避免为了等动画而延迟程序启动。
      await launchApp(app.id);
      const reduceMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const feedbackMs = reduceMotion ? 0 : 170;
      const remaining = feedbackMs - (performance.now() - startedAt);
      if (remaining > 0) {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, remaining);
        });
      }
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
        setSettingsOpen(false);
        setContextMenu(null);
        dismissLauncher();
      } else {
        pushToast({ tone: 'success', message: t('toast.launched', { app: label }) });
      }
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.launchFailed', { app: label, error: formatError(error) }) });
    } finally {
      launchBusyRef.current = false;
      setLaunchingId(null);
    }
  }

  function activateEntry(entry: GridEntry): void {
    if (selectedIds.size > 0) {
      setSelectedIds(new Set());
    }
    if (entry.kind === 'folder' && entry.folder) {
      // 记录文件夹图标当前矩形，供弹窗 FLIP 从源位置展开/收回。
      const tile = Array.from(
        document.querySelectorAll<HTMLElement>('.pages-slide.is-active .tile'),
      ).find((element) => element.dataset.tileId === entry.id);
      const iconRect = tile?.querySelector<HTMLElement>('.tile-icon-wrap')?.getBoundingClientRect();
      folderSourceRectRef.current = iconRect
        ? { left: iconRect.left, top: iconRect.top, width: iconRect.width, height: iconRect.height }
        : null;
      folderClosingRef.current = false;
      pendingFocusRef.current = 0;
      setQuery('');
      setFolderDragOutside(false);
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
      message: t('toast.hidden', { app: label }),
      action: {
        label: t('action.undo'),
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
          customFolders: previous.customFolders
            .map((folder) => ({
              ...folder,
              appIds: folder.appIds.filter((id) => id !== app.id),
            }))
            .filter((folder) => folder.appIds.length > 0),
          renamed,
          usage,
        };
      });
      setDeleteTarget(null);
      pushToast({ tone: 'success', message: t('toast.trashed', { app: label }) });
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.trashFailed', { app: label, error: formatError(error) }) });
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

  /**
   * 取当前顺序表的稳定底稿：已处于自定义排序时直接沿用 customOrder，
   * 保留被文件夹藏起来的成员 token 的原位置；只有从默认排序首次切换时才由当前视图展开生成。
   */
  function currentOrderBase(): string[] {
    const viewTokens = orderedViewTokens(view);
    if (settings.sortBy === 'custom' && settings.customOrder.length > 0) {
      const base = [...settings.customOrder];
      const seen = new Set(base);
      for (const token of viewTokens) {
        if (!seen.has(token)) {
          base.push(token);
          seen.add(token);
        }
      }
      return base;
    }
    const tail = settings.customOrder.filter((token) => !viewTokens.includes(token));
    return [...viewTokens, ...tail];
  }

  function saveNewFolder(name: string): void {
    const pending = pendingFolder;
    if (!pending) {
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return;
    }
    const folderId = `custom:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // 保留源/目标应用在 customOrder 里原本的 token 位置，只把文件夹 token 插到目标位置。
    // 成员期间这些 token 被文件夹 claim 隐藏；拖出文件夹后会自动回到原来的位置。
    const nextOrder = currentOrderBase();
    const targetIndex = nextOrder.indexOf(pending.targetId);
    if (targetIndex >= 0) {
      nextOrder.splice(targetIndex, 0, folderId);
    } else {
      nextOrder.push(folderId);
    }
    setSettings((previous) => ({
      ...previous,
      sortBy: 'custom',
      customOrder: nextOrder,
      customFolders: [
        ...previous.customFolders,
        {
          id: folderId,
          name: trimmed,
          appIds: [...pending.memberIds],
        },
      ],
    }));
    setPendingFolder(null);
    setSelectedIds(new Set());
    pushToast({ tone: 'success', message: t('toast.folderCreated', { name: trimmed }) });
  }

  async function revealApplication(app: AppEntry): Promise<void> {
    try {
      await revealApp(app.id);
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.revealFailed', { app: displayName(app, settings), error: formatError(error) }) });
    }
  }

  async function handleHotkeyChange(accelerator: string): Promise<void> {
    try {
      const applied = await setGlobalHotkey(accelerator);
      setSettings((previous) => ({ ...previous, globalHotkey: applied }));
      setRuntime((previous) => (previous ? { ...previous, hotkey: applied } : previous));
      pushToast({ tone: 'success', message: t('toast.hotkeyUpdated', { hotkey: formatHotkey(applied, platform) }) });
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.hotkeyFailed', { error: formatError(error) }) });
    }
  }

  async function handleOpenConfigDir(): Promise<void> {
    try {
      await openConfigDir();
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.configFailed', { error: formatError(error) }) });
    }
  }

  async function handleAutostartToggle(enabled: boolean): Promise<void> {
    if (autostartBusy) {
      return;
    }
    setAutostartBusy(true);
    try {
      const next = await setAutostartEnabled(enabled);
      setAutostartEnabledState(next);
      pushToast({
        tone: 'success',
        message: next ? t('toast.autostartEnabled') : t('toast.autostartDisabled'),
      });
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.autostartFailed', { error: formatError(error) }) });
      try {
        setAutostartEnabledState(await getAutostartEnabled());
      } catch (refreshError) {
        console.warn('刷新开机自启动状态失败', refreshError);
      }
    } finally {
      setAutostartBusy(false);
    }
  }

  async function handleGestureToggle(enabled: boolean): Promise<void> {
    setSettings((previous) => ({ ...previous, gestureEnabled: enabled }));
    try {
      const status = await setGestureEnabled(enabled);
      setGestureStatus(status);
      if (enabled) {
        if (!status.supported) {
          pushToast({ tone: 'error', message: t('toast.gestureUnsupported') });
        } else if (!status.running) {
          pushToast({ tone: 'error', message: t('toast.gestureNotStarted', { reason: status.lastError ?? t('gesture.notRunning') }) });
        } else if (status.permission === 'granted') {
          pushToast({ tone: 'success', message: t('toast.gestureStarted') });
        } else {
          pushToast({
            tone: 'info',
            message: t('toast.gesturePermissionHint'),
          });
        }
      }
    } catch (error) {
      setSettings((previous) => ({ ...previous, gestureEnabled: !enabled }));
      pushToast({ tone: 'error', message: t('toast.gestureToggleFailed', { error: formatError(error) }) });
    }
  }

  function claimGestureSystemAction(): boolean {
    const now = Date.now();
    if (now - gestureSystemActionAtRef.current < 1300) {
      return false;
    }
    gestureSystemActionAtRef.current = now;
    return true;
  }

  async function handleGestureRequestPermission(): Promise<void> {
    if (!claimGestureSystemAction()) {
      return;
    }
    try {
      const status = await requestGesturePermission();
      setGestureStatus(status);
      if (status.permission === 'granted') {
        setPermissionDialogOpen(false);
        pushToast({ tone: 'success', message: t('toast.permissionGranted') });
        return;
      }
      // 后端会先隐藏启动台，再打开系统「辅助功能 / 设备控制与数据访问」设置页。
      await openGestureSettings();
    } catch (error) {
      gestureSystemActionAtRef.current = 0;
      pushToast({ tone: 'error', message: t('toast.permissionRequestFailed', { error: formatError(error) }) });
    }
  }

  async function handleGestureRefresh(): Promise<void> {
    try {
      if (!gestureEnabledRef.current) {
        const status = await getGestureStatus();
        setGestureStatus(status);
        pushToast({ tone: 'info', message: t('toast.gestureOff') });
        return;
      }
      // 重新检测时重走一次启停，确保授权后设备回调重新注册。
      const status = await setGestureEnabled(true);
      setGestureStatus(status);
      if (status.permission === 'granted' && status.running) {
        pushToast({ tone: 'success', message: t('toast.gestureRunning', { devices: status.devices }) });
      } else if (status.permission !== 'granted') {
        pushToast({ tone: 'info', message: t('toast.permissionMissing') });
      } else {
        pushToast({ tone: 'error', message: status.lastError ?? t('toast.gestureNotRunning') });
      }
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.gestureRefreshFailed', { error: formatError(error) }) });
    }
  }

  async function handleGestureOpenSettings(): Promise<void> {
    if (!claimGestureSystemAction()) {
      return;
    }
    try {
      await openGestureSettings();
    } catch (error) {
      gestureSystemActionAtRef.current = 0;
      pushToast({ tone: 'error', message: t('toast.systemSettingsFailed', { error: formatError(error) }) });
    }
  }

  async function handleSystemGestureTakeover(): Promise<void> {
    try {
      const status = await takeoverSystemGestures();
      setGestureStatus(status);
      if (status.systemConflicts.length === 0) {
        pushToast({
          tone: 'success',
          message: t('toast.takeoverSuccess'),
          durationMs: 4500,
        });
      } else {
        pushToast({
          tone: 'error',
          message: t('toast.takeoverConflicts', { conflicts: status.systemConflicts.join(', ') }),
        });
      }
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.takeoverFailed', { error: formatError(error) }) });
    }
  }

  async function handleSystemGestureRestore(): Promise<void> {
    try {
      const status = await restoreSystemGestures();
      setGestureStatus(status);
      pushToast({ tone: 'success', message: t('toast.restoreSuccess') });
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.restoreFailed', { error: formatError(error) }) });
    }
  }

  async function handleOpenTrackpadSettings(): Promise<void> {
    if (!claimGestureSystemAction()) {
      return;
    }
    try {
      await openTrackpadSettings();
    } catch (error) {
      gestureSystemActionAtRef.current = 0;
      pushToast({ tone: 'error', message: t('toast.trackpadFailed', { error: formatError(error) }) });
    }
  }

  async function handleQuit(): Promise<void> {
    try {
      await savePersistedState(serializeState(settings));
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.quitSaveFailed', { error: formatError(error) }) });
      return;
    }
    try {
      await quitApp();
    } catch (error) {
      pushToast({ tone: 'error', message: t('toast.quitFailed', { error: formatError(error) }) });
    }
  }

  function handleContextMenu(entry: GridEntry, event: ReactMouseEvent<HTMLDivElement>): void {
    setContextMenu({ x: event.clientX, y: event.clientY, entry });
  }

  function clearAutoPageTimer(resetHint = true): void {
    if (autoPageTimerRef.current !== null) {
      window.clearTimeout(autoPageTimerRef.current);
      autoPageTimerRef.current = null;
    }
    autoPageDirRef.current = 0;
    if (resetHint) {
      setDragEdgeHint((previous) => (previous === null ? previous : null));
    }
  }

  function toggleSelection(entry: GridEntry): void {
    if (!(entry.kind === 'app' || (entry.kind === 'folder' && entry.folder?.custom === true))) {
      return;
    }
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(entry.id)) {
        next.delete(entry.id);
      } else {
        next.add(entry.id);
      }
      return next;
    });
    setContextMenu(null);
  }

  function handleDragStart(entry: GridEntry): void {
    if (entry.kind === 'folder' && entry.folder?.custom !== true) {
      return;
    }
    const validIds = new Set(view.items.map((item) => item.id));
    const dragFromSelection = selectedIds.has(entry.id) && selectedIds.size > 0;
    const batch = dragFromSelection
      ? Array.from(selectedIds).filter((id) => validIds.has(id))
      : [entry.id];
    if (!dragFromSelection && selectedIds.size > 0) {
      setSelectedIds(new Set());
    }
    clearAutoPageTimer();
    setDraggingIds(batch.length > 0 ? batch : [entry.id]);
    setDraggingId(entry.id);
    setDropTarget(null);
    setContextMenu(null);
  }

  function handleDragOver(entry: GridEntry, mode: DropMode): void {
    if (
      draggingId === null ||
      draggingId === entry.id ||
      draggingIds.includes(entry.id)
    ) {
      return;
    }
    setDropTarget((previous) =>
      previous && previous.id === entry.id && previous.mode === mode
        ? previous
        : { id: entry.id, mode },
    );
  }

  function handleDragLeave(): void {
    setDropTarget(null);
  }

  function handleDragEnd(): void {
    clearAutoPageTimer();
    setDraggingId(null);
    setDraggingIds([]);
    setDropTarget(null);
    setFolderDragOutside(false);
  }

  /**
   * 拖拽靠近主舞台左右边缘时，停留约 420ms 自动翻到上/下一页；
   * 翻页后清空旧页落点，并让源网格重置目标，随后可继续拖到新页目标上。
   */
  function handlePageDragPointerMove(
    clientX: number,
    _clientY: number,
    hasTileTarget: boolean,
  ): void {
    if (draggingId === null || mode !== 'pages' || activeFolder !== null) {
      clearAutoPageTimer();
      return;
    }
    const now = performance.now();
    if (now - autoPageLastFlipRef.current < 300) {
      clearAutoPageTimer();
      return;
    }
    const edgeWidth = 72;
    let direction: -1 | 1 | null = null;
    if (!hasTileTarget) {
      if (clientX <= edgeWidth) {
        direction = -1;
      } else if (clientX >= viewport.width - edgeWidth) {
        direction = 1;
      }
    }
    if (direction === null) {
      clearAutoPageTimer();
      return;
    }
    const targetPage = pageRef.current + direction;
    if (targetPage < 0 || targetPage >= totalPagesRef.current) {
      clearAutoPageTimer();
      return;
    }
    const hint: DragEdgeHint = direction > 0 ? 'next' : 'previous';
    setDragEdgeHint((previous) => (previous === hint ? previous : hint));
    if (autoPageDirRef.current === direction && autoPageTimerRef.current !== null) {
      return;
    }
    if (autoPageTimerRef.current !== null) {
      window.clearTimeout(autoPageTimerRef.current);
    }
    autoPageDirRef.current = direction;
    autoPageTimerRef.current = window.setTimeout(() => {
      autoPageTimerRef.current = null;
      autoPageDirRef.current = 0;
      const from = pageRef.current;
      const target = from + direction;
      if (target < 0 || target >= totalPagesRef.current) {
        setDragEdgeHint(null);
        return;
      }
      goToPage(target);
      autoPageLastFlipRef.current = performance.now();
      setDropTarget(null);
      setDragPageResetSignal((value) => value + 1);
      setDragEdgeHint(null);
    }, 420);
  }

  function reorderTokens(sourceTokens: readonly string[], targetToken: string, mode: DropMode): void {
    if (mode === 'combine' || sourceTokens.length === 0) {
      return;
    }
    const base = currentOrderBase();
    const sourceSet = new Set(sourceTokens);
    const moving = base.filter((token) => sourceSet.has(token));
    if (moving.length === 0) {
      return;
    }
    const withoutSource = base.filter((token) => !sourceSet.has(token));
    const targetIndex = withoutSource.indexOf(targetToken);
    if (targetIndex < 0) {
      return;
    }
    const insertAt = mode === 'before' ? targetIndex : targetIndex + 1;
    withoutSource.splice(insertAt, 0, ...moving);
    // 落点与当前顺序一致时不写设置、不强制切到自定义排序，避免无意义重渲染。
    if (
      withoutSource.length === base.length &&
      withoutSource.every((token, index) => token === base[index])
    ) {
      return;
    }
    setSettings((previous) => ({
      ...previous,
      sortBy: 'custom',
      customOrder: withoutSource,
    }));
  }

  function handleDrop(entry: GridEntry, mode: DropMode): void {
    const sourceIds =
      draggingIds.length > 0 ? [...draggingIds] : draggingId !== null ? [draggingId] : [];
    clearAutoPageTimer();
    setDraggingId(null);
    setDraggingIds([]);
    setDropTarget(null);
    setFolderDragOutside(false);
    if (sourceIds.length === 0 || sourceIds.includes(entry.id) || apps === null) {
      return;
    }
    const sourceId = draggingId ?? sourceIds[0];
    const sourceEntries = new Map<string, GridEntry>();
    for (const id of sourceIds) {
      const found = dragEntryLookup.get(id);
      if (found) {
        sourceEntries.set(id, found);
      }
    }
    const validIds = sourceIds.filter((id) => sourceEntries.has(id));
    if (validIds.length === 0) {
      return;
    }
    const includesFolder = validIds.some((id) => sourceEntries.get(id)?.kind !== 'app');
    const sourceAppIds = validIds.filter((id) => sourceEntries.get(id)?.kind === 'app');
    const singleSourceApp = sourceId ? apps.find((app) => app.id === sourceId) ?? null : null;

    // 含文件夹的多选只做整体排序；把连续拖拽的文件夹/应用一起移动到目标前/后。
    if (includesFolder) {
      if (mode === 'combine') {
        return;
      }
      reorderTokens(validIds, entry.id, mode);
      setSelectedIds(new Set());
      return;
    }

    if (entry.kind === 'folder' && entry.folder) {
      if (mode !== 'combine') {
        reorderTokens(validIds, entry.id, mode);
        setSelectedIds(new Set());
        return;
      }
      if (!entry.folder.custom) {
        pushToast({ tone: 'info', message: t('toast.builtInFolderNoAdd') });
        return;
      }
      const folderId = entry.folder.id;
      const order = currentOrderBase();
      setSettings((previous) => ({
        ...previous,
        sortBy: 'custom',
        customOrder: order,
        customFolders: previous.customFolders.map((folder) => {
          if (folder.id !== folderId) {
            return folder;
          }
          const additions = sourceAppIds.filter((id) => !folder.appIds.includes(id));
          return additions.length > 0 ? { ...folder, appIds: [...folder.appIds, ...additions] } : folder;
        }),
      }));
      const addedCount = sourceAppIds.filter(
        (id) => !settings.customFolders.find((folder) => folder.id === folderId)?.appIds.includes(id),
      ).length;
      if (addedCount > 0) {
        pushToast({
          tone: 'success',
          message:
            addedCount === 1 && singleSourceApp
              ? t('toast.addedSingle', { app: displayName(singleSourceApp, settings), folder: entry.folder.name })
              : t('toast.addedMany', { count: addedCount, folder: entry.folder.name }),
        });
      }
      setSelectedIds(new Set());
      return;
    }

    if (entry.kind !== 'app' || !entry.app) {
      return;
    }

    if (mode === 'combine') {
      const targetApp = entry.app;
      // 目标应用排最前，其余应用按顺序表顺序进入新文件夹。
      const orderedSourceIds = currentOrderBase().filter(
        (token) => sourceAppIds.includes(token) && token !== targetApp.id,
      );
      const memberIds = [targetApp.id, ...orderedSourceIds];
      if (memberIds.length < 2) {
        return;
      }
      const memberApps = memberIds
        .map((id) => apps.find((app) => app.id === id))
        .filter((app): app is AppEntry => app !== undefined);
      const single = orderedSourceIds.length === 1 && singleSourceApp !== null;
      setPendingFolder({
        sourceId: orderedSourceIds[0] ?? targetApp.id,
        targetId: targetApp.id,
        sourceName:
          single && singleSourceApp
            ? displayName(singleSourceApp, settings)
             : t('folder.count', { count: orderedSourceIds.length }),
        targetName: displayName(targetApp, settings),
        defaultName: suggestFolderName(memberApps, settings.language),
        memberIds,
        appNames: memberApps.map((app) => displayName(app, settings)),
      });
      return;
    }

    reorderTokens(validIds, entry.id, mode);
    setSelectedIds(new Set());
  }

  function handleFolderDrop(entry: GridEntry, mode: DropMode): void {
    const sourceId = draggingId;
    setDraggingId(null);
    setDraggingIds([]);
    setDropTarget(null);
    setFolderDragOutside(false);
    if (!sourceId || sourceId === entry.id || !activeFolder || mode === 'combine') {
      return;
    }
    const folderId = activeFolder.id;
    setSettings((previous) => {
      const folder = previous.customFolders.find((item) => item.id === folderId);
      if (!folder) {
        return previous;
      }
      const ids = [...folder.appIds];
      const from = ids.indexOf(sourceId);
      if (from < 0 || !ids.includes(entry.id)) {
        return previous;
      }
      ids.splice(from, 1);
      const targetIndex = ids.indexOf(entry.id);
      ids.splice(mode === 'before' ? targetIndex : targetIndex + 1, 0, sourceId);
      return {
        ...previous,
        customFolders: previous.customFolders.map((item) =>
          item.id === folderId ? { ...item, appIds: ids } : item,
        ),
      };
    });
  }

  function handleFolderDragPointerMove(
    clientX: number,
    clientY: number,
    hasTileTarget: boolean,
  ): void {
    if (draggingId === null || !activeFolder) {
      return;
    }
    const card = folderCardRef.current;
    if (!card) {
      return;
    }
    const rect = card.getBoundingClientRect();
    // 拖出滞回：至少离开卡片 24px 才算真正移出，避免贴边抖动误把应用移出文件夹。
    const margin = 24;
    const outside =
      !hasTileTarget &&
      (clientX < rect.left - margin ||
        clientX > rect.right + margin ||
        clientY < rect.top - margin ||
        clientY > rect.bottom + margin);
    setFolderDragOutside((previous) => (previous === outside ? previous : outside));
  }

  function handleFolderDropOutside(source: GridEntry, clientX: number, clientY: number): void {
    setDraggingId(null);
    setDraggingIds([]);
    setDropTarget(null);
    setFolderDragOutside(false);
    if (source.kind !== 'app' || !activeFolder) {
      return;
    }
    const card = folderCardRef.current;
    if (card) {
      const rect = card.getBoundingClientRect();
      const margin = 24;
      const inside =
        clientX >= rect.left - margin &&
        clientX <= rect.right + margin &&
        clientY >= rect.top - margin &&
        clientY <= rect.bottom + margin;
      if (inside) {
        return;
      }
    }
    suppressSyntheticClickRef.current = true;
    const folderId = activeFolder.id;
    const folderName = activeFolder.name;
    const appId = source.id;
    const label = source.label;
    // 拖出的应用按默认排序（系统优先 + 名称）重新插回当前顶层网格：
    // 找到默认顺序里最近的、仍在顶层的直接应用，插到它后面/前面；
    // 这样即使文件夹是旧版本展平过的顺序，也能回到按默认排序的原本位置。
    const defaultView = buildCatalogView(apps ?? [], {
      ...settings,
      grouping: 'flat',
      sortBy: 'default',
      customFolders: [],
    });
    const defaultOrder = defaultView.items.flatMap((item) => (item.kind === 'app' ? [item.id] : []));
    const claimed = new Set<string>();
    for (const folder of settings.customFolders) {
      for (const memberId of folder.appIds) {
        if (folder.id === folderId && memberId === appId) {
          continue;
        }
        claimed.add(memberId);
      }
    }
    const defaultIndex = defaultOrder.indexOf(appId);
    let previousDefaultId: string | null = null;
    let nextDefaultId: string | null = null;
    for (let index = defaultIndex - 1; index >= 0; index -= 1) {
      const candidate = defaultOrder[index];
      if (!claimed.has(candidate)) {
        previousDefaultId = candidate;
        break;
      }
    }
    for (let index = defaultIndex + 1; index < defaultOrder.length; index += 1) {
      const candidate = defaultOrder[index];
      if (!claimed.has(candidate)) {
        nextDefaultId = candidate;
        break;
      }
    }
    const placedOrder = currentOrderBase().filter((token) => token !== appId);
    const anchorId = previousDefaultId ?? nextDefaultId;
    if (anchorId !== null) {
      const anchorIndex = placedOrder.indexOf(anchorId);
      if (anchorIndex >= 0) {
        placedOrder.splice(previousDefaultId !== null ? anchorIndex + 1 : anchorIndex, 0, appId);
      } else {
        placedOrder.push(appId);
      }
    } else {
      placedOrder.push(appId);
    }
    setSettings((previous) => {
      const folder = previous.customFolders.find((item) => item.id === folderId);
      if (!folder || !folder.appIds.includes(appId)) {
        return previous;
      }
      const remaining = folder.appIds.filter((id) => id !== appId);
      // 与 LaunchOS 的 Dissolve Folders 一致：拖出后只剩 0 或 1 个成员时自动解散，
      // 剩余成员在其保留 token 的位置恢复为普通顶层应用。
      if (remaining.length <= 1) {
        const withoutFolder = placedOrder.filter((token) => token !== folderId);
        // 即使旧配置里剩余成员的 token 丢失，也要把它补在文件夹 token 原位置，
        // 保证自动解散后剩余应用立即回到主网格，而不是被丢到末尾或消失。
        const missing = remaining.filter((id) => !withoutFolder.includes(id));
        if (missing.length > 0) {
          const folderIndex = placedOrder.indexOf(folderId);
          const insertAt =
            folderIndex >= 0
              ? placedOrder
                  .slice(0, folderIndex)
                  .filter((token) => withoutFolder.includes(token)).length
              : withoutFolder.length;
          withoutFolder.splice(insertAt, 0, ...missing);
        }
        return {
          ...previous,
          customFolders: previous.customFolders.filter((item) => item.id !== folderId),
          customOrder: withoutFolder,
        };
      }
      return {
        ...previous,
        customFolders: previous.customFolders.map((item) =>
          item.id === folderId ? { ...item, appIds: remaining } : item,
        ),
        customOrder: placedOrder,
      };
    });
    folderClosingRef.current = false;
    folderSourceRectRef.current = null;
    setOpenFolderId(null);
    pushToast({
      tone: 'success',
      message: t('toast.movedOut', { app: label, folder: folderName }),
    });
  }

  function handleDragOverEvent(event: React.DragEvent<HTMLElement>): void {
    event.preventDefault();
  }

  function handleStagePointerDown(event: ReactPointerEvent<HTMLElement>): void {
    // 点击/按下启动台空白区域立即开始隐藏：在 pointerdown 就响应，不等 mouseup/click。
    if (event.button !== 0 || !event.isPrimary || launchBusyRef.current) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target) {
      return;
    }
    if (
      target.closest(
        '[data-tile-id], button, a, input, select, textarea, .search-field, .brand-chip, .pager, .empty-state, .folder-head, .context-menu, .modal-card',
      )
    ) {
      return;
    }
    setQuery('');
    setOpenFolderId(null);
    setContextMenu(null);
    dismissLauncher();
  }

  function handleStageWheel(event: ReactWheelEvent<HTMLElement>): void {
    if (
      mode !== 'pages' ||
      activeFolder !== null ||
      settingsOpen ||
      contextMenu !== null ||
      renameTarget !== null ||
      deleteTarget !== null ||
      pendingFolder !== null
    ) {
      return;
    }
    // 不同设备的 wheel 单位不同：触控板/平滑滚轮为像素；普通滚轮为行/页，统一折算成像素阈值。
    const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 320 : 1;
    const deltaX = event.deltaX * unit;
    const deltaY = event.deltaY * unit;
    const horizontal =
      Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : event.shiftKey ? deltaY : 0;
    if (horizontal === 0) {
      return;
    }
    const now = performance.now();
    const nativeWheel = nativeWheelRef.current;
    if (nativeWheelOwnsEvent(nativeWheel, now)) {
      // 原生触控板相位接管：同一轮手指接触最多翻一页，惯性阶段与尾事件直接忽略。
      const direction = nativeWheelDirection(nativeWheel, horizontal);
      if (direction !== 0) {
        goToPage(pageRef.current + direction);
      }
      return;
    }
    if (event.deltaMode !== 0) {
      // 离散滚轮没有惯性阶段：一次有效拨动翻一页，仅防抖 90ms，避免和触控板状态机互相锁死。
      if (Math.abs(horizontal) < 24 || now - lastDiscreteWheelAtRef.current < 90) {
        return;
      }
      lastDiscreteWheelAtRef.current = now;
      goToPage(pageRef.current + (horizontal > 0 ? 1 : -1));
      return;
    }
    const direction = wheelGestureDirection(wheelRef.current, horizontal, now);
    if (direction !== 0) {
      goToPage(pageRef.current + direction);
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

    if (renameTarget !== null || deleteTarget !== null || pendingFolder !== null) {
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
      } else if (selectedIds.size > 0) {
        setSelectedIds(new Set());
      } else if (isTauriRuntime()) {
        dismissLauncher();
      }
      return;
    }

    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (openFolderId !== null) {
        folderClosingRef.current = false;
        folderSourceRectRef.current = null;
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

    if (openFolderId !== null && activeFolder) {
      const count = folderEntries.length;
      const activeTile = target?.closest<HTMLElement>('.folder-modal-card [data-grid-index]') ?? null;
      const activeIndex = activeTile ? Number(activeTile.dataset.gridIndex) : -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (count === 0) {
          return;
        }
        if (activeIndex < 0) {
          focusGridTile(0);
          return;
        }
        const deltaX = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        const deltaY = event.key === 'ArrowDown' ? folderLayout.cols : event.key === 'ArrowUp' ? -folderLayout.cols : 0;
        const next = activeIndex + deltaX + deltaY;
        if (next >= 0 && next < count) {
          focusGridTile(next);
        }
        return;
      }
      if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        if (count > 0) {
          focusGridTile(event.key === 'Home' ? 0 : count - 1);
        }
        return;
      }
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

  // 输入方式感知：鼠标移动/点击切换到悬停焦点模式；按键切换到键盘焦点模式。
  // 交点环跟随 .tile-slot:hover，键盘焦点环只在键盘导航后显示，避免点击文件夹后焦点环残留。
  useEffect(() => {
    const root = appRootRef.current;
    if (!root) {
      return;
    }
    const switchToPointer = (): void => {
      root.classList.remove('is-keyboard-nav');
    };
    const switchToKeyboard = (): void => {
      root.classList.add('is-keyboard-nav');
    };
    window.addEventListener('pointerdown', switchToPointer, true);
    window.addEventListener('pointermove', switchToPointer, { passive: true });
    window.addEventListener('wheel', switchToPointer, { passive: true });
    window.addEventListener('keydown', switchToKeyboard, true);
    return () => {
      window.removeEventListener('pointerdown', switchToPointer, true);
      window.removeEventListener('pointermove', switchToPointer);
      window.removeEventListener('wheel', switchToPointer);
      window.removeEventListener('keydown', switchToKeyboard, true);
    };
  }, []);

  useEffect(() => {
    const handleClick = (event: MouseEvent): void => {
      if (suppressSyntheticClickRef.current) {
        suppressSyntheticClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const handlePointerDown = (): void => {
      suppressSyntheticClickRef.current = false;
    };
    window.addEventListener('click', handleClick, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      window.removeEventListener('click', handleClick, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 渲染
  // ---------------------------------------------------------------------------
  const frostedWallpaper = settings.wallpaper === 'frosted';
  const safeTop = Math.max(0, Math.min(120, runtime?.safeTop ?? 0));
  const appStyle: CssVars = {
    // 刘海屏/菜单栏顶部安全区：顶栏整体下移，搜索框不再被刘海遮挡。
    '--safe-top': `${safeTop}px`,
    // 同一套真实模糊/颗粒/亮度/透出参数适用于透明磨砂与其余 CSS 壁纸。
    '--wall-blur': `${frostValues.blur}px`,
    '--wall-frost': (frostValues.opacity / 100).toFixed(3),
    '--wall-shade': (0.35 + (1 - frostValues.clarity / 100) * 0.35).toFixed(3),
    // 磨砂颗粒/霜纹强度独立于雾面亮度，避免调整亮度时把纹理一起冲淡。
    '--wall-texture': (frostValues.texture / 100).toFixed(3),
    // 非透明磨砂壁纸也支持“桌面透出”：仅让 backdrop 部分透明，原生层继续提供真实模糊。
    '--wall-show': frostedWallpaper
      ? '1.000'
      : (1 - (frostValues.clarity / 100) * 0.55).toFixed(3),
    '--side-pad': `${layout.sidePad}px`,
  };
  const modifier = modifierKeyLabel(platform);
  const ready = apps !== null;

  const draggingIdSet = new Set(draggingIds);
  const dragContainsFolder = draggingIds.some(
    (id) => id.startsWith('custom:') || id.startsWith('folder:'),
  );
  const gridProps = {
    layout,
    showLabels: settings.showLabels,
    launchingId,
    draggingId,
    draggingIds: draggingIdSet,
    draggingCount: Math.max(1, draggingIds.length),
    allowCombine: !dragContainsFolder,
    dragResetSignal: dragPageResetSignal,
    selectedIds,
    dropTarget,
    onActivate: activateEntry,
    onContextMenu: handleContextMenu,
    onToggleSelect: toggleSelection,
    resolveExternalEntry: resolveExternalDragEntry,
    onDragStart: handleDragStart,
    onDragOver: handleDragOver,
    onDragLeave: handleDragLeave,
    onDrop: handleDrop,
    onDragEnd: handleDragEnd,
    onDragPointerMove: handlePageDragPointerMove,
  };

  return (
    <I18nProvider locale={settings.language}>
    <div
      ref={appRootRef}
      className={`app ${draggingId !== null ? 'is-dragging-item' : ''}`}
      data-theme={effectiveTheme}
      data-wp={settings.wallpaper}
      data-runtime={isTauriRuntime() ? 'tauri' : 'web'}
      style={appStyle}
      onDragOver={handleDragOverEvent}
    >
      <div className="backdrop" aria-hidden="true">
        <div className="wallpaper" />
        <div className="wallpaper-frost" />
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
          <header
            className="topbar"
            inert={activeFolder !== null}
            onPointerDown={handleStagePointerDown}
          >
            <div className="topbar-left">
              <div className="brand-chip">
                <BrandMark size={24} />
                <span className="brand-name">UniLaunch</span>
              </div>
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
              <button
                type="button"
                className="glass-button"
                onClick={() => setSettingsOpen(true)}
                aria-label={t('settings.aria')}
                title={`${t('settings.aria')} (${modifier} ,)`}
              >
                <SettingsIcon size={18} aria-hidden="true" />
              </button>
            </div>
          </header>

          <main className="stage" inert={activeFolder !== null} onWheel={handleStageWheel} onPointerDown={handleStagePointerDown}>
            {mode === 'pages' ? (
              <div className="pages-view">
                <div
                  className="pages-track"
                  style={{ transform: `translate3d(-${safePage * 100}%, 0, 0)` }}
                >
                  {pageEntriesList.map((entries, index) => (
                    <div
                      key={index}
                      className={`pages-slide ${index === safePage ? 'is-active' : ''}`}
                      data-page={index}
                      aria-hidden={index !== safePage}
                      inert={index !== safePage}
                    >
                      {mountedPages.has(index) ? (
                        <LauncherGrid
                          {...gridProps}
                          entries={entries}
                          draggableApps={index === safePage}
                          animateIn={false}
                        />
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {mode === 'search' ? (
              <div className="search-view">
                {searchEntries.length > 0 ? (
                  <LauncherGrid
                    {...gridProps}
                    entries={searchEntries}
                    draggableApps={false}
                    animateIn={false}
                  />
                ) : (
                  <div className="empty-state" role="status">
                    <div className="empty-icon">
                      <Search size={26} aria-hidden="true" />
                    </div>
                    <h2>{t('empty.noResultsTitle', { query: query.trim() })}</h2>
                    <p>{t('empty.noResultsDesc')}</p>
                    <button type="button" className="btn btn-soft" onClick={clearQuery}>
                      {t('empty.clear')}
                    </button>
                  </div>
                )}
              </div>
            ) : null}

            {mode === 'empty' ? (
              <div className="empty-state empty-state-page" role="status">
                <div className="empty-icon">
                  <Sparkles size={26} aria-hidden="true" />
                </div>
                <h2>{t('empty.noAppsTitle')}</h2>
                <p>{t('empty.noAppsDesc')}</p>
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
                    {t('empty.rescan')}
                  </button>
                  <button type="button" className="btn btn-soft" onClick={() => setSettingsOpen(true)}>
                    <SettingsIcon size={15} aria-hidden="true" />
                    {t('empty.openSettings')}
                  </button>
                </div>
              </div>
            ) : null}
          </main>

          <footer
            className="footer"
            inert={activeFolder !== null}
            onPointerDown={handleStagePointerDown}
          >
            {mode === 'pages' && totalPages > 1 ? (
              <div className="pager" role="group" aria-label={t('footer.pagesAria')}>
                {Array.from({ length: totalPages }, (_, index) => {
                  const active = index === safePage;
                  return (
                    <button
                      key={index}
                      type="button"
                      className={`page-dot ${active ? 'is-active' : ''}`}
                      aria-label={t('footer.pageLabel', { page: index + 1 })}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => goToPage(index)}
                    />
                  );
                })}
              </div>
            ) : null}
            {mode === 'pages' && totalPages <= 1 ? (
              <p className="footer-hint">
                {t('footer.total', { count: view.items.length })}
              </p>
            ) : null}
            {mode === 'pages' && selectedIds.size > 0 ? (
              <p className="footer-hint footer-selection-hint">
                {t('footer.selected', { count: selectedIds.size })}
              </p>
            ) : null}
            {mode === 'search' ? (
              <p className="footer-hint">
                {searchHits.length > 0
                  ? t('footer.searchFound', { count: searchHits.length })
                  : t('footer.searchEsc')}
              </p>
            ) : null}
            {scanning && ready ? (
              <span className="scan-pill" role="status">
                <RefreshCw size={12} className="is-spinning" aria-hidden="true" />
                {t('footer.scanning')}
              </span>
            ) : null}
          </footer>

          {dragEdgeHint && draggingId !== null ? (
            <div
              className={`drag-edge-indicator is-${dragEdgeHint}`}
              role="status"
              aria-live="polite"
            >
              {dragEdgeHint === 'previous' ? (
                <ChevronLeft size={20} aria-hidden="true" />
              ) : (
                <ChevronRight size={20} aria-hidden="true" />
              )}
              <span>{dragEdgeHint === 'previous' ? t('drag.edgePrevious') : t('drag.edgeNext')}</span>
            </div>
          ) : null}

          {activeFolder ? (
            <div
              className={`folder-modal-layer ${folderDragOutside ? 'is-drag-out' : ''}`}
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  closeFolder();
                }
              }}
            >
              <div
                ref={folderCardRef}
                className={`folder-modal-card ${folderDragOutside ? 'is-drop-out' : ''}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="folder-modal-title"
                key={activeFolder.id}
              >
                <div className="folder-modal-head">
                  <div className="folder-title-group">
                    <h2 id="folder-modal-title" className="folder-title">
                      {activeFolder.name}
                    </h2>
                    <p className="folder-count">{t('folder.count', { count: activeFolder.apps.length })}</p>
                  </div>
                  <button
                    type="button"
                    className="glass-button folder-modal-close"
                    onClick={closeFolder}
                    aria-label={t('folder.closeAria')}
                    title={t('folder.closeTitle')}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
                <div className="folder-modal-scroll">
                  <LauncherGrid
                    layout={folderLayout}
                    showLabels={settings.showLabels}
                    launchingId={launchingId}
                    draggingId={draggingId}
                    dropTarget={dropTarget}
                    onActivate={activateEntry}
                    onContextMenu={handleContextMenu}
                    onDragStart={handleDragStart}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleFolderDrop}
                    onDragEnd={handleDragEnd}
                    combineEnabled={false}
                    onDragPointerMove={handleFolderDragPointerMove}
                    onDropOutside={handleFolderDropOutside}
                    entries={folderEntries}
                    draggableApps
                    animateIn={false}
                  />
                </div>
                {folderDragOutside ? null : (
                  <p className="folder-modal-tip">{t('folder.tip')}</p>
                )}
              </div>
              {folderDragOutside ? (
                <div className="folder-drop-out-hint" role="status">
                  {t('folder.dropOutHint')}
                </div>
              ) : null}
            </div>
          ) : null}

          {settingsOpen ? (
            <SettingsDrawer
              settings={settings}
              effectiveTheme={effectiveTheme}
              runtime={runtime}
              apps={apps ?? []}
              layout={layout}
              scanning={scanning}
              onChange={setSettings}
              onHotkeyChange={handleHotkeyChange}
              autostartEnabled={autostartEnabled}
              autostartBusy={autostartBusy}
              onAutostartToggle={(enabled) => {
                void handleAutostartToggle(enabled);
              }}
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
                activateEntry(contextMenu.entry);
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

          {pendingFolder ? (
            <FolderNameDialog
              initialName={pendingFolder.defaultName}
              appNames={pendingFolder.appNames}
              onCancel={() => setPendingFolder(null)}
              onSave={saveNewFolder}
            />
          ) : null}

          {permissionDialogOpen ? (
            <PermissionDialog
              onLater={() => setPermissionDialogOpen(false)}
              onOpenSettings={() => {
                void handleGestureRequestPermission();
              }}
            />
          ) : null}
        </>
      )}

      <Toasts toasts={toasts} onDismiss={dismissToast} onAction={handleToastAction} />
    </div>
    </I18nProvider>
  );
}
