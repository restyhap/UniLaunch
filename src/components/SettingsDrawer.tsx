import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { AlertCircle, ChevronDown, FolderOpen, RefreshCw, RotateCcw, X } from 'lucide-react';
import {
  GROUPING_OPTIONS,
  HOTKEY_PRESETS,
  ICON_SIZE_OPTIONS,
  SORT_OPTIONS,
  THEME_OPTIONS,
  WALLPAPER_OPTIONS,
} from '../lib/defaults';
import { formatHotkey, modifierKeyLabel, platformLabel } from '../lib/format';
import {
  ICON_PX,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  MIN_ROWS,
  type LayoutMetrics,
} from '../lib/layout';
import type {
  AppEntry,
  GestureStatus,
  GroupingMode,
  IconSize,
  RuntimeInfo,
  Settings,
  SortMode,
  ThemeMode,
} from '../lib/types';
import { AppGlyph } from './AppGlyph';
import { BrandMark } from './BrandMark';

interface SettingsDrawerProps {
  settings: Settings;
  runtime: RuntimeInfo | null;
  apps: AppEntry[];
  layout: LayoutMetrics;
  scanning: boolean;
  onChange: (updater: (previous: Settings) => Settings) => void;
  onHotkeyChange: (accelerator: string) => Promise<void>;
  onRescan: () => void;
  onOpenConfigDir: () => void;
  onQuit: () => void;
  onClose: () => void;
  gestureStatus: GestureStatus | null;
  onGestureToggle: (enabled: boolean) => void;
  onGestureRequestPermission: () => void;
  onGestureOpenSettings: () => void;
  onGestureRefresh: () => void;
  onSystemGestureTakeover: () => void;
  onSystemGestureRestore: () => void;
  onOpenTrackpadSettings: () => void;
}

type RangeStyle = CSSProperties & Record<`--${string}`, string | number>;

function pickOption<T extends string>(raw: string, options: readonly { value: T }[]): T | null {
  const found = options.find((option) => option.value === raw);
  return found ? found.value : null;
}

interface SegmentedProps<T extends string> {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel: string;
}

function Segmented<T extends string>({ value, options, onChange, ariaLabel }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            className={`segment ${active ? 'is-active' : ''}`}
            aria-pressed={active}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}

function Switch({ checked, onChange, label }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" aria-hidden="true" />
    </button>
  );
}

function SelectShell({ children }: { children: ReactNode }) {
  return (
    <div className="select-wrap">
      {children}
      <ChevronDown size={15} className="select-chevron" aria-hidden="true" />
    </div>
  );
}

export function SettingsDrawer({
  settings,
  runtime,
  apps,
  layout,
  scanning,
  onChange,
  onHotkeyChange,
  onRescan,
  onOpenConfigDir,
  onQuit,
  onClose,
  gestureStatus,
  onGestureToggle,
  onGestureRequestPermission,
  onGestureOpenSettings,
  onGestureRefresh,
  onSystemGestureTakeover,
  onSystemGestureRestore,
  onOpenTrackpadSettings,
}: SettingsDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [hotkeyBusy, setHotkeyBusy] = useState(false);
  const platform = runtime?.platform;
  const activeHotkey = runtime?.hotkey ?? null;
  const grouping = GROUPING_OPTIONS.find((option) => option.value === settings.grouping);
  const isDemo = platform === 'web';
  const isMacos = platform === 'macos';
  const currentColumns = settings.columns === 'auto' ? layout.cols : settings.columns;
  const currentRows = settings.rows === 'auto' ? layout.rows : settings.rows;
  const iconScaled = layout.icon < ICON_PX[settings.iconSize];
  const stepColumns = (delta: number): void => {
    const next = Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, currentColumns + delta));
    onChange((previous) => ({ ...previous, columns: next }));
  };
  const stepRows = (delta: number): void => {
    const next = Math.min(MAX_ROWS, Math.max(MIN_ROWS, currentRows + delta));
    onChange((previous) => ({ ...previous, rows: next }));
  };

  let gestureTone: 'ok' | 'warn' | 'bad' | 'idle' = 'idle';
  let gestureTitle = '';
  let gestureDetail = '';
  if (!settings.gestureEnabled) {
    gestureTone = 'idle';
    gestureTitle = '已关闭';
    gestureDetail = '开启后四指收缩显示 UniLaunch，并自动屏蔽系统默认四指手势。';
  } else if (gestureStatus === null) {
    gestureTone = 'idle';
    gestureTitle = '正在检测监听状态…';
  } else if (!gestureStatus.supported) {
    gestureTone = 'bad';
    gestureTitle = '当前系统不支持';
    gestureDetail = gestureStatus.lastError ?? '未找到触控板多点触控接口。';
  } else if (gestureStatus.permission !== 'granted') {
    gestureTone = 'warn';
    gestureTitle = '尚未授予辅助功能权限';
    gestureDetail = gestureStatus.running
      ? '监听已启动，但 macOS 可能拦截原始触控板数据；请授权辅助功能后重试。'
      : 'macOS 需要辅助功能权限才能可靠读取触控板手势。';
  } else if (gestureStatus.running) {
    gestureTone = 'ok';
    gestureTitle = `运行中 · ${gestureStatus.devices} 个触控板设备`;
    gestureDetail =
      gestureStatus.framesSeen > 0
        ? `已收到 ${gestureStatus.framesSeen} 帧触控板数据；在任意界面四指收缩显示 UniLaunch（张开隐藏暂未启用）。`
        : '等待第一次触控板输入；在任意界面四指收缩显示 UniLaunch（张开隐藏暂未启用）。';
  } else {
    gestureTone = 'bad';
    gestureTitle = '监听未运行';
    gestureDetail = gestureStatus.lastError ?? '触控板监听启动失败，可尝试重新检测或重启应用。';
  }

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => {
      previous?.focus();
    };
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') {
      return;
    }
    const drawer = drawerRef.current;
    if (!drawer) {
      return;
    }
    const focusables = Array.from(
      drawer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((node) => node.getClientRects().length > 0);
    if (focusables.length === 0) {
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    }
  };

  const handleHotkeySelect = async (raw: string): Promise<void> => {
    if (!raw || hotkeyBusy) {
      return;
    }
    setHotkeyBusy(true);
    try {
      await onHotkeyChange(raw);
    } finally {
      setHotkeyBusy(false);
    }
  };

  const hotkeyOptions = [...HOTKEY_PRESETS];
  const presetHasActive = activeHotkey !== null && hotkeyOptions.some((option) => option.value === activeHotkey);
  if (activeHotkey && !presetHasActive) {
    hotkeyOptions.push({ value: activeHotkey, label: formatHotkey(activeHotkey, platform) });
  }

  const hiddenApps = apps.filter((app) => settings.hidden.includes(app.id));
  const renamedCount = Object.keys(settings.renamed).length;
  const mod = modifierKeyLabel(platform);
  const rangeStyle: RangeStyle = {
    '--range-fill': `${Math.round((settings.backgroundBlur / 36) * 100)}%`,
  };

  return (
    <div className="drawer-layer">
      <div className="drawer-scrim" aria-hidden="true" onMouseDown={onClose} />
      <aside
        ref={drawerRef}
        className="settings-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-drawer-title"
        onKeyDown={handleKeyDown}
      >
        <header className="drawer-head">
          <div>
            <p className="eyebrow">UniLaunch</p>
            <h2 id="settings-drawer-title" className="drawer-title">
              设置
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-button"
            aria-label="关闭设置"
            title="关闭设置 (Esc)"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="drawer-body">
          <section className="settings-section" aria-labelledby="sec-appearance">
            <h3 id="sec-appearance" className="section-label">
              外观
            </h3>
            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">主题</span>
                <span className="setting-hint">决定玻璃面板与文字的明暗</span>
              </div>
              <Segmented
                ariaLabel="主题"
                value={settings.theme}
                options={THEME_OPTIONS}
                onChange={(value: ThemeMode) => onChange((previous) => ({ ...previous, theme: value }))}
              />
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">壁纸</span>
                <span className="setting-hint">启动台背景，不改变系统桌面</span>
              </div>
              <div className="wp-grid" role="group" aria-label="壁纸">
                {WALLPAPER_OPTIONS.map((option) => {
                  const active = settings.wallpaper === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`wp-option ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => onChange((previous) => ({ ...previous, wallpaper: option.value }))}
                    >
                      <span className="wp-preview" data-wp={option.value} aria-hidden="true" />
                      <span className="wp-label">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">背景磨砂</span>
                <span className="setting-hint">数值越大，壁纸越柔和</span>
              </div>
              <div className="range-row">
                <input
                  type="range"
                  className="range"
                  min={0}
                  max={36}
                  step={1}
                  value={settings.backgroundBlur}
                  style={rangeStyle}
                  aria-label="背景磨砂强度"
                  onChange={(event) =>
                    onChange((previous) => ({
                      ...previous,
                      backgroundBlur: Number(event.target.value),
                    }))
                  }
                />
                <span className="range-value">{settings.backgroundBlur}px</span>
              </div>
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">图标大小</span>
                <span className="setting-hint">默认图标尺寸；手动增加行列时图标会按密度自动缩小以适配</span>
              </div>
              <Segmented
                ariaLabel="图标大小"
                value={settings.iconSize}
                options={ICON_SIZE_OPTIONS}
                onChange={(value: IconSize) => onChange((previous) => ({ ...previous, iconSize: value }))}
              />
            </div>

            <div className="setting-item is-inline">
              <div className="setting-meta">
                <span className="setting-name">显示应用名称</span>
                <span className="setting-hint">关闭后只显示图标，悬停仍可查看名称</span>
              </div>
              <Switch
                label="显示应用名称"
                checked={settings.showLabels}
                onChange={(next) => onChange((previous) => ({ ...previous, showLabels: next }))}
              />
            </div>
          </section>

          <section className="settings-section" aria-labelledby="sec-layout">
            <h3 id="sec-layout" className="section-label">
              布局
            </h3>
            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">每行应用数</span>
                <span className="setting-hint">
                  默认自动（当前 {layout.cols} 个）；可手动设为 {MIN_COLUMNS}–{MAX_COLUMNS} 个，超过默认的 8
                  个时图标会自动缩小以适配窗口。
                </span>
              </div>
              <div className="stepper-row">
                <button
                  type="button"
                  className="stepper-button"
                  aria-label="减少每行应用数"
                  disabled={currentColumns <= MIN_COLUMNS}
                  onClick={() => stepColumns(-1)}
                >
                  −
                </button>
                <span className="stepper-value" aria-live="polite">
                  {settings.columns === 'auto' ? `自动（${layout.cols}）` : `${settings.columns} 个`}
                </span>
                <button
                  type="button"
                  className="stepper-button"
                  aria-label="增加每行应用数"
                  disabled={currentColumns >= MAX_COLUMNS}
                  onClick={() => stepColumns(1)}
                >
                  +
                </button>
                {settings.columns === 'auto' ? (
                  <span className="stepper-auto-hint">点 ± 改为手动</span>
                ) : (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() =>
                      onChange((previous) => ({ ...previous, columns: 'auto' }))
                    }
                  >
                    恢复自动
                  </button>
                )}
              </div>
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">每列应用数</span>
                <span className="setting-hint">
                  即每页显示多少行，也决定整块网格高度；网格自动在顶栏与底栏之间上下居中，应用仍在块内从顶部向下排列。默认自动（当前 {layout.rows} 行），可手动设为 {MIN_ROWS}–{MAX_ROWS} 个。
                </span>
              </div>
              <div className="stepper-row">
                <button
                  type="button"
                  className="stepper-button"
                  aria-label="减少每列应用数"
                  disabled={currentRows <= MIN_ROWS}
                  onClick={() => stepRows(-1)}
                >
                  −
                </button>
                <span className="stepper-value" aria-live="polite">
                  {settings.rows === 'auto' ? `自动（${layout.rows}）` : `${settings.rows} 行`}
                </span>
                <button
                  type="button"
                  className="stepper-button"
                  aria-label="增加每列应用数"
                  disabled={currentRows >= MAX_ROWS}
                  onClick={() => stepRows(1)}
                >
                  +
                </button>
                {settings.rows === 'auto' ? (
                  <span className="stepper-auto-hint">点 ± 改为手动</span>
                ) : (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => onChange((previous) => ({ ...previous, rows: 'auto' }))}
                  >
                    恢复自动
                  </button>
                )}
              </div>
            </div>

            <p className="setting-footnote">
              当前网格：{layout.cols} 列 × {layout.rows} 行，每页 {layout.pageSize} 格
              {iconScaled ? ` · 图标已自动缩放至 ${layout.icon}px 以适配` : ''}
            </p>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">自动分组 / 平铺</span>
                <span className="setting-hint">{grouping?.hint ?? ''}</span>
              </div>
              <SelectShell>
                <select
                  className="select"
                  aria-label="自动分组 / 平铺"
                  value={settings.grouping}
                  onChange={(event) => {
                    const next = pickOption<GroupingMode>(event.target.value, GROUPING_OPTIONS);
                    if (next) {
                      onChange((previous) => ({ ...previous, grouping: next }));
                    }
                  }}
                >
                  {GROUPING_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </SelectShell>
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">排序方式</span>
                <span className="setting-hint">
                  {settings.sortBy === 'custom'
                    ? '顺序来自「整理」模式中的拖动，可在主界面继续调整。'
                    : '「最近使用」与「自定义顺序」会随你的操作即时更新。'}
                </span>
              </div>
              <SelectShell>
                <select
                  className="select"
                  aria-label="排序方式"
                  value={settings.sortBy}
                  onChange={(event) => {
                    const next = pickOption<SortMode>(event.target.value, SORT_OPTIONS);
                    if (next) {
                      onChange((previous) => ({ ...previous, sortBy: next }));
                    }
                  }}
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </SelectShell>
            </div>
          </section>

          <section className="settings-section" aria-labelledby="sec-launch">
            <h3 id="sec-launch" className="section-label">
              唤醒与启动
            </h3>
            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">全局唤醒快捷键</span>
                <span className="setting-hint">窗口隐藏时也能随时唤出；已占用会提示失败</span>
              </div>
              <SelectShell>
                <select
                  className="select"
                  aria-label="全局唤醒快捷键"
                  value={activeHotkey ?? ''}
                  disabled={hotkeyBusy}
                  onChange={(event) => {
                    void handleHotkeySelect(event.target.value);
                  }}
                >
                  {activeHotkey === null ? (
                    <option value="" disabled>
                      未启用
                    </option>
                  ) : null}
                  {hotkeyOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {formatHotkey(option.value, platform)}
                    </option>
                  ))}
                </select>
              </SelectShell>
              {activeHotkey === null ? (
                <p className="setting-warning" role="status">
                  <AlertCircle size={14} aria-hidden="true" />
                  当前没有可用的全局快捷键；仍可从托盘图标或重新打开应用唤出。
                </p>
              ) : (
                <p className="setting-footnote">
                  当前生效：{formatHotkey(activeHotkey, platform)}
                  {hotkeyBusy ? ' · 正在注册…' : ''}
                </p>
              )}
            </div>

            <div className="setting-item is-inline">
              <div className="setting-meta">
                <span className="setting-name">启动后隐藏启动台</span>
                <span className="setting-hint">像原生 Launchpad 一样，打开应用后自动收起</span>
              </div>
              <Switch
                label="启动后隐藏启动台"
                checked={settings.hideOnLaunch}
                onChange={(next) => onChange((previous) => ({ ...previous, hideOnLaunch: next }))}
              />
            </div>
          </section>

          {isMacos ? (
            <section className="settings-section" aria-labelledby="sec-gesture">
              <h3 id="sec-gesture" className="section-label">
                触控板手势
              </h3>
              <div className="setting-item is-inline">
                <div className="setting-meta">
                  <span className="setting-name">四指捏合手势</span>
                  <span className="setting-hint">四指收缩显示 UniLaunch（张开隐藏暂未启用）；开启时自动屏蔽系统四指默认手势，所有界面与桌面均生效</span>
                </div>
                <Switch
                  label="四指捏合手势"
                  checked={settings.gestureEnabled}
                  onChange={onGestureToggle}
                />
              </div>
              <div className="gesture-card" role="status" aria-live="polite">
                <div className="gesture-status-line">
                  <span className={`gesture-dot is-${gestureTone}`} aria-hidden="true" />
                  <span className="gesture-status-text">
                    <span className="gesture-status-title">{gestureTitle}</span>
                    {gestureDetail.length > 0 ? (
                      <span className="gesture-status-detail">{gestureDetail}</span>
                    ) : null}
                  </span>
                </div>
                <div className="gesture-actions">
                  {gestureStatus && gestureStatus.supported && gestureStatus.permission !== 'granted' ? (
                    <button type="button" className="btn btn-primary" onClick={onGestureRequestPermission}>
                      授权辅助功能
                    </button>
                  ) : null}
                  {gestureStatus && gestureStatus.supported && gestureStatus.permission !== 'granted' ? (
                    <button type="button" className="btn btn-ghost" onClick={onGestureOpenSettings}>
                      打开系统设置
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-ghost" onClick={onGestureRefresh}>
                    <RefreshCw size={14} aria-hidden="true" />
                    重新检测
                  </button>
                </div>
              </div>
              {settings.gestureEnabled && gestureStatus && gestureStatus.systemConflicts.length > 0 ? (
                <div className="gesture-conflict" role="alert">
                  <div className="gesture-status-line">
                    <span className="gesture-dot is-warn" aria-hidden="true" />
                    <span className="gesture-status-text">
                      <span className="gesture-status-title">系统默认四指手势会抢占操作</span>
                      <span className="gesture-status-detail">
                        {gestureStatus.systemConflicts.join('、')}
                        仍处于开启状态。四指捏合时系统会先执行默认动作，UniLaunch 可能无法显示。
                      </span>
                    </span>
                  </div>
                  <div className="gesture-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={onSystemGestureTakeover}
                    >
                      {gestureStatus.takeoverActive ? '重新接管四指手势' : '关闭系统默认并接管四指手势'}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={onOpenTrackpadSettings}>
                      打开触控板设置
                    </button>
                    {gestureStatus.takeoverActive ? (
                      <button type="button" className="btn btn-ghost" onClick={onSystemGestureRestore}>
                        恢复系统默认
                      </button>
                    ) : null}
                  </div>
                  <p className="gesture-help">
                    开启四指手势时 UniLaunch 会自动备份并关闭系统默认的「App（四指捏拢）」和「显示桌面（四指张开）」手势，避免两边同时触发；若自动接管失败，可点上方按钮重试，或点「打开触控板设置」手动关闭。接管会短暂重启 Dock，可随时恢复。
                  </p>
                </div>
              ) : null}
              {gestureStatus?.takeoverActive && gestureStatus.systemConflicts.length === 0 ? (
                <div className="manage-row gesture-takeover-row">
                  <span className="manage-text">
                    已接管四指手势：系统的「App / 显示桌面」默认手势已关闭。
                  </span>
                  <button type="button" className="link-button" onClick={onSystemGestureRestore}>
                    恢复系统默认
                  </button>
                </div>
              ) : null}
              <p className="gesture-help">
                首次使用需在「系统设置 → 隐私与安全性 → 辅助功能」中打开 UniLaunch（macOS 27.3
                及以后版本显示为「设备控制与数据访问」）。更新或重装安装包后，系统可能要求重新授权。开启手势时（UniLaunch
                运行期间）会自动屏蔽系统「App / 显示桌面」四指手势；退出 UniLaunch、关闭手势开关或点击「恢复系统默认」时会自动还原系统默认四指手势。
              </p>
            </section>
          ) : null}

          <section className="settings-section" aria-labelledby="sec-apps">
            <h3 id="sec-apps" className="section-label">
              应用管理
            </h3>
            <div className="app-stats">
              <div className="stat-card">
                <span className="stat-value">{apps.length}</span>
                <span className="stat-label">已发现应用</span>
              </div>
              <div className="stat-card">
                <span className="stat-value">{hiddenApps.length}</span>
                <span className="stat-label">已隐藏</span>
              </div>
              <div className="stat-card">
                <span className="stat-value">{renamedCount}</span>
                <span className="stat-label">已重命名</span>
              </div>
            </div>
            <div className="button-row">
              <button type="button" className="btn btn-soft" onClick={onRescan} disabled={scanning}>
                <RefreshCw size={15} className={scanning ? 'spin' : ''} aria-hidden="true" />
                {scanning ? '正在扫描…' : '重新扫描应用'}
              </button>
              <button type="button" className="btn btn-soft" onClick={onOpenConfigDir}>
                <FolderOpen size={15} aria-hidden="true" />
                打开配置目录
              </button>
            </div>
            {renamedCount > 0 ? (
              <div className="manage-row">
                <span className="manage-text">已自定义 {renamedCount} 个应用的显示名称</span>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => onChange((previous) => ({ ...previous, renamed: {} }))}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  全部还原
                </button>
              </div>
            ) : null}
            {hiddenApps.length > 0 ? (
              <ul className="hidden-list" aria-label="已隐藏的应用">
                {hiddenApps.map((app) => (
                  <li key={app.id} className="hidden-row">
                    <span className="hidden-glyph" aria-hidden="true">
                      <AppGlyph app={app} />
                    </span>
                    <span className="hidden-text">
                      <span className="hidden-name">{settings.renamed[app.id] ?? app.name}</span>
                      <span className="hidden-path" title={app.path}>
                        {app.path}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() =>
                        onChange((previous) => ({
                          ...previous,
                          hidden: previous.hidden.filter((id) => id !== app.id),
                        }))
                      }
                    >
                      恢复
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="setting-footnote">没有隐藏的应用。可在主界面右键应用，或进入「整理」后点 × 隐藏。</p>
            )}
          </section>

          <section className="settings-section" aria-labelledby="sec-about">
            <h3 id="sec-about" className="section-label">
              关于
            </h3>
            <div className="about-brand">
              <BrandMark size={46} />
              <div>
                <div className="about-name">
                  UniLaunch <span className="about-version">v{runtime?.version ?? '0.1.0'}</span>
                </div>
                <div className="about-desc">跨平台 Launchpad 风格启动台 · Tauri 2 + React</div>
              </div>
            </div>
            <dl className="about-meta">
              <div className="about-meta-row">
                <dt>运行平台</dt>
                <dd>
                  {platformLabel(platform)}
                  {runtime?.arch && runtime.arch !== 'web' ? ` · ${runtime.arch}` : ''}
                  {isDemo ? <span className="demo-pill">示例数据</span> : null}
                </dd>
              </div>
              <div className="about-meta-row">
                <dt>配置目录</dt>
                <dd className="about-path" title={runtime?.configDir ?? ''}>
                  {runtime?.configDir ?? '加载中…'}
                </dd>
              </div>
            </dl>
            <div className="shortcut-grid" aria-label="快捷键速查">
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>↑</kbd>
                  <kbd>↓</kbd>
                  <kbd>←</kbd>
                  <kbd>→</kbd>
                </span>
                <span>在应用间移动</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>Enter</kbd>
                </span>
                <span>打开选中的应用</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>Esc</kbd>
                </span>
                <span>清空 → 返回 → 收起</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>{mod} K</kbd>
                </span>
                <span>聚焦搜索框</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>右键</kbd>
                </span>
                <span>打开应用操作菜单</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>直接输入</kbd>
                </span>
                <span>立即搜索应用</span>
              </div>
            </div>
            <div className="button-row">
              <button type="button" className="btn btn-soft" onClick={onQuit}>
                退出 UniLaunch
              </button>
            </div>
            <p className="setting-footnote about-privacy">
              应用列表来自本机扫描；设置与使用统计只保存在本机，不会上传到任何服务器。
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
}
