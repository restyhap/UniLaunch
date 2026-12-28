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
import { LANGUAGE_OPTIONS } from '../lib/i18nCore';
import { displayName } from '../lib/catalog';
import { effectiveFrostValues } from '../lib/frost';
import { useI18n } from '../lib/i18n';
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
  effectiveTheme: 'light' | 'dark';
  runtime: RuntimeInfo | null;
  apps: AppEntry[];
  layout: LayoutMetrics;
  scanning: boolean;
  onChange: (updater: (previous: Settings) => Settings) => void;
  onHotkeyChange: (accelerator: string) => Promise<void>;
  autostartEnabled: boolean;
  autostartBusy: boolean;
  onAutostartToggle: (enabled: boolean) => void;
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
  disabled?: boolean;
}

function Switch({ checked, onChange, label, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? 'is-on' : ''}`}
      disabled={disabled}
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
  effectiveTheme,
  runtime,
  apps,
  layout,
  scanning,
  onChange,
  onHotkeyChange,
  autostartEnabled,
  autostartBusy,
  onAutostartToggle,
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
  const { t, locale } = useI18n();
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [hotkeyBusy, setHotkeyBusy] = useState(false);
  const platform = runtime?.platform;
  const activeHotkey = runtime?.hotkey ?? null;
  const groupingOption = GROUPING_OPTIONS.find((option) => option.value === settings.grouping);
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
    gestureTitle = t('gesture.off');
    gestureDetail = t('gesture.offDetail');
  } else if (gestureStatus === null) {
    gestureTone = 'idle';
    gestureTitle = t('gesture.detecting');
  } else if (!gestureStatus.supported) {
    gestureTone = 'bad';
    gestureTitle = t('gesture.unsupported');
    gestureDetail = gestureStatus.lastError ?? t('gesture.unsupportedDetail');
  } else if (gestureStatus.permission !== 'granted') {
    gestureTone = 'warn';
    gestureTitle = t('gesture.noPermission');
    gestureDetail = gestureStatus.running
      ? t('gesture.noPermissionRunning')
      : t('gesture.noPermissionDetail');
  } else if (gestureStatus.running) {
    gestureTone = 'ok';
    gestureTitle = t('gesture.running', { devices: gestureStatus.devices });
    gestureDetail =
      gestureStatus.framesSeen > 0
        ? t('gesture.frames', { frames: gestureStatus.framesSeen })
        : t('gesture.awaiting');
  } else {
    gestureTone = 'bad';
    gestureTitle = t('gesture.notRunning');
    gestureDetail = gestureStatus.lastError ?? t('gesture.notRunningDetail');
  }
  const themeOptions = THEME_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }));
  const iconSizeOptions = ICON_SIZE_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }));
  const separator = locale === 'zh-CN' || locale === 'ko' ? '、' : ', ';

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
  const frostValues = effectiveFrostValues(settings, effectiveTheme);
  const updateFrostValue = (field: 'opacity' | 'clarity' | 'blur' | 'texture', value: number): void => {
    onChange((previous) => {
      if (effectiveTheme === 'dark') {
        switch (field) {
          case 'opacity':
            return { ...previous, frostAuto: false, frostDarkOpacity: value };
          case 'clarity':
            return { ...previous, frostAuto: false, frostDarkClarity: value };
          case 'blur':
            return { ...previous, frostAuto: false, frostDarkBlur: value };
          case 'texture':
            return { ...previous, frostAuto: false, frostDarkTexture: value };
        }
      }
      switch (field) {
        case 'opacity':
          return { ...previous, frostAuto: false, frostOpacity: value };
        case 'clarity':
          return { ...previous, frostAuto: false, frostClarity: value };
        case 'blur':
          return { ...previous, frostAuto: false, frostBlur: value };
        case 'texture':
          return { ...previous, frostAuto: false, frostTexture: value };
      }
    });
  };

  const frostOpacityStyle: RangeStyle = { '--range-fill': `${frostValues.opacity}%` };
  const frostClarityStyle: RangeStyle = { '--range-fill': `${frostValues.clarity}%` };
  const frostBlurStyle: RangeStyle = {
    '--range-fill': `${Math.round((frostValues.blur / 60) * 100)}%`,
  };
  const frostTextureStyle: RangeStyle = { '--range-fill': `${frostValues.texture}%` };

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
              {t('settings.aria')}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-button"
            aria-label={t('settings.closeAria')}
            title={t('settings.closeTitle')}
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="drawer-body">
          <section className="settings-section" aria-labelledby="sec-appearance">
            <h3 id="sec-appearance" className="section-label">
              {t('settings.appearance')}
            </h3>
            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('language')}</span>
                <span className="setting-hint">{t('languageHint')}</span>
              </div>
              <SelectShell>
                <select
                  className="select"
                  aria-label={t('language')}
                  value={settings.language}
                  onChange={(event) => {
                    const next = LANGUAGE_OPTIONS.find((option) => option.value === event.target.value);
                    if (next) {
                      onChange((previous) => ({ ...previous, language: next.value }));
                    }
                  }}
                >
                  {LANGUAGE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </SelectShell>
            </div>
            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('theme')}</span>
                <span className="setting-hint">{t('themeHint')}</span>
              </div>
              <Segmented
                ariaLabel={t('theme')}
                value={settings.theme}
                options={themeOptions}
                onChange={(value: ThemeMode) => onChange((previous) => ({ ...previous, theme: value }))}
              />
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('wallpaper')}</span>
                <span className="setting-hint">{t('wallpaperHint')}</span>
              </div>
              <div className="wp-grid" role="group" aria-label={t('wallpaper')}>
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
                      <span className="wp-label">{t(option.labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="frost-panel">
                <div className="frost-panel-head">
                  <span className="frost-panel-title">{t('frostTitle')}</span>
                  <span className="setting-hint">
                    {t('frostThemeScope', {
                      theme: t(effectiveTheme === 'dark' ? 'theme.dark' : 'theme.light'),
                    })}
                    {settings.frostAuto
                      ? ` · ${t('frostAutoValues', {
                          blur: frostValues.blur,
                          texture: frostValues.texture,
                          opacity: frostValues.opacity,
                        })}`
                      : ''}
                  </span>
                </div>
                <div className="setting-item is-inline">
                  <div className="setting-meta">
                    <span className="setting-name">{t('frostAuto')}</span>
                    <span className="setting-hint">{t('frostAutoHint')}</span>
                  </div>
                  <Switch
                    label={t('frostAuto')}
                    checked={settings.frostAuto}
                    onChange={(next) =>
                      onChange((previous) => ({
                        ...previous,
                        frostAuto: next,
                        ...(next
                          ? {}
                          : effectiveTheme === 'dark'
                            ? {
                                frostDarkOpacity: frostValues.opacity,
                                frostDarkClarity: frostValues.clarity,
                                frostDarkBlur: frostValues.blur,
                                frostDarkTexture: frostValues.texture,
                              }
                            : {
                                frostOpacity: frostValues.opacity,
                                frostClarity: frostValues.clarity,
                                frostBlur: frostValues.blur,
                                frostTexture: frostValues.texture,
                              }),
                      }))
                    }
                  />
                </div>
                <div className="setting-item">
                  <div className="setting-meta">
                    <span className="setting-name">{t('frostBlur')}</span>
                    <span className="setting-hint">{t('frostBlurHint')}</span>
                  </div>
                  <div className="range-row">
                    <input
                      type="range"
                      className="range"
                      min={0}
                      max={60}
                      step={1}
                      value={frostValues.blur}
                      disabled={settings.frostAuto}
                      style={frostBlurStyle}
                      aria-label={t('frostBlur')}
                      onChange={(event) => updateFrostValue('blur', Number(event.target.value))}
                    />
                    <span className="range-value">{frostValues.blur}px</span>
                  </div>
                </div>
                <div className="setting-item">
                  <div className="setting-meta">
                    <span className="setting-name">{t('frostTexture')}</span>
                    <span className="setting-hint">{t('frostTextureHint')}</span>
                  </div>
                  <div className="range-row">
                    <input
                      type="range"
                      className="range"
                      min={0}
                      max={100}
                      step={1}
                      value={frostValues.texture}
                      disabled={settings.frostAuto}
                      style={frostTextureStyle}
                      aria-label={t('frostTexture')}
                      onChange={(event) => updateFrostValue('texture', Number(event.target.value))}
                    />
                    <span className="range-value">{frostValues.texture}%</span>
                  </div>
                </div>
                <div className="setting-item">
                  <div className="setting-meta">
                    <span className="setting-name">{t('frostOpacity')}</span>
                    <span className="setting-hint">{t('frostOpacityHint')}</span>
                  </div>
                  <div className="range-row">
                    <input
                      type="range"
                      className="range"
                      min={0}
                      max={100}
                      step={1}
                      value={frostValues.opacity}
                      disabled={settings.frostAuto}
                      style={frostOpacityStyle}
                      aria-label={t('frostOpacity')}
                      onChange={(event) => updateFrostValue('opacity', Number(event.target.value))}
                    />
                    <span className="range-value">{frostValues.opacity}%</span>
                  </div>
                </div>
                <div className="setting-item">
                  <div className="setting-meta">
                    <span className="setting-name">{t('frostClarity')}</span>
                    <span className="setting-hint">{t('frostClarityHint')}</span>
                  </div>
                  <div className="range-row">
                    <input
                      type="range"
                      className="range"
                      min={0}
                      max={100}
                      step={1}
                      value={frostValues.clarity}
                      disabled={settings.frostAuto}
                      style={frostClarityStyle}
                      aria-label={t('frostClarity')}
                      onChange={(event) => updateFrostValue('clarity', Number(event.target.value))}
                    />
                    <span className="range-value">{frostValues.clarity}%</span>
                  </div>
                </div>
              </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('iconSize')}</span>
                <span className="setting-hint">{t('iconSizeHint')}</span>
              </div>
              <Segmented
                ariaLabel={t('iconSize')}
                value={settings.iconSize}
                options={iconSizeOptions}
                onChange={(value: IconSize) => onChange((previous) => ({ ...previous, iconSize: value }))}
              />
            </div>

            <div className="setting-item is-inline">
              <div className="setting-meta">
                <span className="setting-name">{t('showLabels')}</span>
                <span className="setting-hint">{t('showLabelsHint')}</span>
              </div>
              <Switch
                label={t('showLabels')}
                checked={settings.showLabels}
                onChange={(next) => onChange((previous) => ({ ...previous, showLabels: next }))}
              />
            </div>
          </section>

          <section className="settings-section" aria-labelledby="sec-layout">
            <h3 id="sec-layout" className="section-label">
              {t('settings.layout')}
            </h3>
            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('columns')}</span>
                <span className="setting-hint">
                  {t('columnsHint', { cols: layout.cols, min: MIN_COLUMNS, max: MAX_COLUMNS })}
                </span>
              </div>
              <div className="stepper-row">
                <button
                  type="button"
                  className="stepper-button"
                  aria-label={t('columnsDecrease')}
                  disabled={currentColumns <= MIN_COLUMNS}
                  onClick={() => stepColumns(-1)}
                >
                  −
                </button>
                <span className="stepper-value" aria-live="polite">
                  {settings.columns === 'auto' ? t('columnsAuto', { cols: layout.cols }) : t('columnsValue', { cols: settings.columns })}
                </span>
                <button
                  type="button"
                  className="stepper-button"
                  aria-label={t('columnsIncrease')}
                  disabled={currentColumns >= MAX_COLUMNS}
                  onClick={() => stepColumns(1)}
                >
                  +
                </button>
                {settings.columns === 'auto' ? (
                  <span className="stepper-auto-hint">{t('stepperHint')}</span>
                ) : (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() =>
                      onChange((previous) => ({ ...previous, columns: 'auto' }))
                    }
                  >
                    {t('restoreAuto')}
                  </button>
                )}
              </div>
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('rows')}</span>
                <span className="setting-hint">
                  {t('rowsHint', { rows: layout.rows, min: MIN_ROWS, max: MAX_ROWS })}
                </span>
              </div>
              <div className="stepper-row">
                <button
                  type="button"
                  className="stepper-button"
                  aria-label={t('rowsDecrease')}
                  disabled={currentRows <= MIN_ROWS}
                  onClick={() => stepRows(-1)}
                >
                  −
                </button>
                <span className="stepper-value" aria-live="polite">
                  {settings.rows === 'auto' ? t('rowsAuto', { rows: layout.rows }) : t('rowsValue', { rows: settings.rows })}
                </span>
                <button
                  type="button"
                  className="stepper-button"
                  aria-label={t('rowsIncrease')}
                  disabled={currentRows >= MAX_ROWS}
                  onClick={() => stepRows(1)}
                >
                  +
                </button>
                {settings.rows === 'auto' ? (
                  <span className="stepper-auto-hint">{t('stepperHint')}</span>
                ) : (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => onChange((previous) => ({ ...previous, rows: 'auto' }))}
                  >
                    {t('restoreAuto')}
                  </button>
                )}
              </div>
            </div>

            <p className="setting-footnote">
              {t('gridFootnote', { cols: layout.cols, rows: layout.rows, pageSize: layout.pageSize })}
              {iconScaled ? t('gridScaled', { icon: layout.icon }) : ''}
            </p>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('grouping')}</span>
                <span className="setting-hint">{groupingOption ? t(groupingOption.hintKey) : ''}</span>
              </div>
              <SelectShell>
                <select
                  className="select"
                  aria-label={t('grouping')}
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
                      {t(option.labelKey)}
                    </option>
                  ))}
                </select>
              </SelectShell>
            </div>

            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('sort')}</span>
                <span className="setting-hint">
                  {settings.sortBy === 'custom' ? t('sortHintCustom') : t('sortHintDefault')}
                </span>
              </div>
              <SelectShell>
                <select
                  className="select"
                  aria-label={t('sort')}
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
                      {t(option.labelKey)}
                    </option>
                  ))}
                </select>
              </SelectShell>
            </div>
          </section>

          <section className="settings-section" aria-labelledby="sec-launch">
            <h3 id="sec-launch" className="section-label">
              {t('settings.launch')}
            </h3>
            <div className="setting-item">
              <div className="setting-meta">
                <span className="setting-name">{t('hotkey')}</span>
                <span className="setting-hint">{t('hotkeyHint')}</span>
              </div>
              <SelectShell>
                <select
                  className="select"
                  aria-label={t('hotkey')}
                  value={activeHotkey ?? ''}
                  disabled={hotkeyBusy}
                  onChange={(event) => {
                    void handleHotkeySelect(event.target.value);
                  }}
                >
                  {activeHotkey === null ? (
                    <option value="" disabled>
                      {t('hotkeyDisabled')}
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
                  {t('hotkeyUnavailable')}
                </p>
              ) : (
                <p className="setting-footnote">
                  {t('hotkeyCurrent', { hotkey: formatHotkey(activeHotkey, platform) })}
                  {hotkeyBusy ? t('hotkeyRegistering') : ''}
                </p>
              )}
            </div>

            <div className="setting-item is-inline">
              <div className="setting-meta">
                <span className="setting-name">{t('hideOnLaunch')}</span>
                <span className="setting-hint">{t('hideOnLaunchHint')}</span>
              </div>
              <Switch
                label={t('hideOnLaunch')}
                checked={settings.hideOnLaunch}
                onChange={(next) => onChange((previous) => ({ ...previous, hideOnLaunch: next }))}
              />
            </div>

            <div className="setting-item is-inline">
              <div className="setting-meta">
                <span className="setting-name">{t('autostart')}</span>
                <span className="setting-hint">{t('autostartHint')}</span>
              </div>
              <Switch
                label={t('autostart')}
                checked={autostartEnabled}
                disabled={autostartBusy}
                onChange={onAutostartToggle}
              />
            </div>
          </section>

          {isMacos ? (
            <section className="settings-section" aria-labelledby="sec-gesture">
              <h3 id="sec-gesture" className="section-label">
                {t('settings.gesture')}
              </h3>
              <div className="setting-item is-inline">
                <div className="setting-meta">
                  <span className="setting-name">{t('gesture.enable')}</span>
                  <span className="setting-hint">{t('gesture.enableHint')}</span>
                </div>
                <Switch
                  label={t('gesture.enable')}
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
                      {t('gesture.authorize')}
                    </button>
                  ) : null}
                  {gestureStatus && gestureStatus.supported && gestureStatus.permission !== 'granted' ? (
                    <button type="button" className="btn btn-ghost" onClick={onGestureOpenSettings}>
                      {t('gesture.openSystem')}
                    </button>
                  ) : null}
                  <button type="button" className="btn btn-ghost" onClick={onGestureRefresh}>
                    <RefreshCw size={14} aria-hidden="true" />
                    {t('gesture.recheck')}
                  </button>
                </div>
              </div>
              {settings.gestureEnabled && gestureStatus && gestureStatus.systemConflicts.length > 0 ? (
                <div className="gesture-conflict" role="alert">
                  <div className="gesture-status-line">
                    <span className="gesture-dot is-warn" aria-hidden="true" />
                    <span className="gesture-status-text">
                      <span className="gesture-status-title">{t('gesture.conflictTitle')}</span>
                      <span className="gesture-status-detail">
                        {gestureStatus.systemConflicts.join(separator)}
                        {t('gesture.conflictTail')}
                      </span>
                    </span>
                  </div>
                  <div className="gesture-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={onSystemGestureTakeover}
                    >
                      {gestureStatus.takeoverActive ? t('gesture.takeoverAgain') : t('gesture.takeover')}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={onOpenTrackpadSettings}>
                      {t('gesture.openTrackpad')}
                    </button>
                    {gestureStatus.takeoverActive ? (
                      <button type="button" className="btn btn-ghost" onClick={onSystemGestureRestore}>
                        {t('gesture.restore')}
                      </button>
                    ) : null}
                  </div>
                  <p className="gesture-help">
                    {t('gesture.helpTakeover')}
                  </p>
                </div>
              ) : null}
              {gestureStatus?.takeoverActive && gestureStatus.systemConflicts.length === 0 ? (
                <div className="manage-row gesture-takeover-row">
                  <span className="manage-text">
                    {t('gesture.takeoverRow')}
                  </span>
                  <button type="button" className="link-button" onClick={onSystemGestureRestore}>
                    {t('gesture.restore')}
                  </button>
                </div>
              ) : null}
              <p className="gesture-help">
                {t('gesture.helpPermission')}
              </p>
            </section>
          ) : null}

          <section className="settings-section" aria-labelledby="sec-apps">
            <h3 id="sec-apps" className="section-label">
              {t('settings.apps')}
            </h3>
            <div className="app-stats">
              <div className="stat-card">
                <span className="stat-value">{apps.length}</span>
                <span className="stat-label">{t('stat.discovered')}</span>
              </div>
              <div className="stat-card">
                <span className="stat-value">{hiddenApps.length}</span>
                <span className="stat-label">{t('stat.hidden')}</span>
              </div>
              <div className="stat-card">
                <span className="stat-value">{renamedCount}</span>
                <span className="stat-label">{t('stat.renamed')}</span>
              </div>
            </div>
            <div className="button-row">
              <button type="button" className="btn btn-soft" onClick={onRescan} disabled={scanning}>
                <RefreshCw size={15} className={scanning ? 'spin' : ''} aria-hidden="true" />
                {scanning ? t('apps.scanning') : t('apps.rescan')}
              </button>
              <button type="button" className="btn btn-soft" onClick={onOpenConfigDir}>
                <FolderOpen size={15} aria-hidden="true" />
                {t('apps.openConfig')}
              </button>
            </div>
            {renamedCount > 0 ? (
              <div className="manage-row">
                <span className="manage-text">{t('apps.renamedSummary', { count: renamedCount })}</span>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => onChange((previous) => ({ ...previous, renamed: {} }))}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  {t('apps.resetAll')}
                </button>
              </div>
            ) : null}
            {hiddenApps.length > 0 ? (
              <ul className="hidden-list" aria-label={t('apps.hiddenListAria')}>
                {hiddenApps.map((app) => (
                  <li key={app.id} className="hidden-row">
                    <span className="hidden-glyph" aria-hidden="true">
                      <AppGlyph app={app} />
                    </span>
                    <span className="hidden-text">
                      <span className="hidden-name">{displayName(app, settings)}</span>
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
                      {t('apps.restore')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="setting-footnote">{t('apps.noHidden')}</p>
            )}
          </section>

          <section className="settings-section" aria-labelledby="sec-about">
            <h3 id="sec-about" className="section-label">
              {t('settings.about')}
            </h3>
            <div className="about-brand">
              <BrandMark size={46} />
              <div>
                <div className="about-name">
                  UniLaunch <span className="about-version">v{runtime?.version ?? '0.1.0'}</span>
                </div>
                <div className="about-desc">{t('about.desc')}</div>
              </div>
            </div>
            <dl className="about-meta">
              <div className="about-meta-row">
                <dt>{t('about.platform')}</dt>
                <dd>
                  {platformLabel(platform, locale)}
                  {runtime?.arch && runtime.arch !== 'web' ? ` · ${runtime.arch}` : ''}
                  {isDemo ? <span className="demo-pill">{t('demoData')}</span> : null}
                </dd>
              </div>
              <div className="about-meta-row">
                <dt>{t('about.configDir')}</dt>
                <dd className="about-path" title={runtime?.configDir ?? ''}>
                  {runtime?.configDir ?? t('about.loading')}
                </dd>
              </div>
            </dl>
            <div className="shortcut-grid" aria-label={t('about.shortcutsAria')}>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>↑</kbd>
                  <kbd>↓</kbd>
                  <kbd>←</kbd>
                  <kbd>→</kbd>
                </span>
                <span>{t('shortcut.move')}</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>Enter</kbd>
                </span>
                <span>{t('shortcut.open')}</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>Esc</kbd>
                </span>
                <span>{t('shortcut.esc')}</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>{mod} K</kbd>
                </span>
                <span>{t('shortcut.search')}</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>{t('shortcut.contextKey')}</kbd>
                </span>
                <span>{t('shortcut.context')}</span>
              </div>
              <div className="shortcut-row">
                <span className="shortcut-keys">
                  <kbd>{t('shortcut.typeKey')}</kbd>
                </span>
                <span>{t('shortcut.type')}</span>
              </div>
            </div>
            <div className="button-row">
              <button type="button" className="btn btn-soft" onClick={onQuit}>
                {t('about.quit')}
              </button>
            </div>
            <p className="setting-footnote about-privacy">
              {t('about.privacy')}
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
}
