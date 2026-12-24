import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentType, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { EyeOff, FolderOpen, PencilLine, Play, Trash2 } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import type { GridEntry } from './LauncherGrid';

interface ContextMenuProps {
  x: number;
  y: number;
  entry: GridEntry;
  platform?: string;
  onClose: () => void;
  onOpen: () => void;
  onReveal: () => void;
  onRename: () => void;
  onHide: () => void;
  onTrash: () => void;
}

interface MenuAction {
  id: string;
  label: string;
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  onSelect: () => void;
}

const VIEWPORT_PADDING = 8;

export function ContextMenu({
  x,
  y,
  entry,
  platform,
  onClose,
  onOpen,
  onReveal,
  onRename,
  onHide,
  onTrash,
}: ContextMenuProps) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const isApp = entry.kind === 'app';

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) {
      return;
    }
    const rect = menu.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - rect.width - VIEWPORT_PADDING);
    const maxTop = Math.max(VIEWPORT_PADDING, window.innerHeight - rect.height - VIEWPORT_PADDING);
    setPosition({
      left: Math.min(Math.max(VIEWPORT_PADDING, x), maxLeft),
      top: Math.min(Math.max(VIEWPORT_PADDING, y), maxTop),
    });
  }, [x, y]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    firstItemRef.current?.focus();
    const handlePointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) {
        return;
      }
      if (!menuRef.current?.contains(event.target)) {
        onCloseRef.current();
      }
    };
    const handleBlur = (): void => {
      onCloseRef.current();
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  const run = (action: () => void): void => {
    action();
    onClose();
  };

  const systemApp = entry.kind === 'app' && entry.app?.isSystem === true;
  const revealKey =
    platform === 'macos'
      ? 'context.revealFinder'
      : platform === 'windows'
        ? 'context.revealExplorer'
        : 'context.revealFileManager';
  const actions: MenuAction[] = isApp
    ? [
        { id: 'open', label: t('context.open'), icon: Play, onSelect: () => run(onOpen) },
        { id: 'reveal', label: t(revealKey), icon: FolderOpen, onSelect: () => run(onReveal) },
        { id: 'rename', label: t('context.rename'), icon: PencilLine, onSelect: () => run(onRename) },
        { id: 'hide', label: t('context.hide'), icon: EyeOff, onSelect: () => run(onHide) },
        {
          id: 'trash',
          label: systemApp ? t('context.systemNoDelete') : t('context.delete'),
          icon: Trash2,
          danger: !systemApp,
          disabled: systemApp,
          title: systemApp ? t('context.systemProtected') : t('context.trashTitle'),
          onSelect: () => run(onTrash),
        },
      ]
    : [{ id: 'open-folder', label: t('context.openFolder'), icon: FolderOpen, onSelect: () => run(onOpen) }];

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
    );
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (buttons.length === 0) {
        return;
      }
      const active = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === 'ArrowDown'
          ? (active + 1) % buttons.length
          : (active - 1 + buttons.length) % buttons.length;
      buttons[next]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      (event.key === 'Home' ? buttons[0] : buttons[buttons.length - 1])?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  let actionIndex = 0;

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label={t('context.actions', { name: entry.label })}
      style={{ left: position.left, top: position.top }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
    >
      <div className="context-heading" aria-hidden="true">
        {entry.label}
      </div>
      {actions.map((action) => {
        const Icon = action.icon;
        const isFirst = actionIndex === 0;
        actionIndex += 1;
        return (
          <button
            key={action.id}
            ref={isFirst ? firstItemRef : undefined}
            type="button"
            role="menuitem"
            className={`context-item ${action.danger ? 'is-danger' : ''}`}
            onClick={action.onSelect}
            disabled={action.disabled}
            title={action.title}
          >
            <Icon size={16} aria-hidden />
            <span>{action.label}</span>
          </button>
        );
      })}
    </div>
  );
}
