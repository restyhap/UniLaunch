import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { ArrowUpRight, ShieldAlert } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface PermissionDialogProps {
  busy?: boolean;
  onLater: () => void;
  onOpenSettings: () => void;
}

/** 首次启动缺少辅助功能权限时的弹窗：主操作「去设置」会隐藏启动台并打开系统设置。 */
export function PermissionDialog({ busy = false, onLater, onOpenSettings }: PermissionDialogProps) {
  const { t } = useI18n();
  const primaryRef = useRef<HTMLButtonElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => primaryRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      previousFocus.current?.focus?.();
    };
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) {
        onLater();
      }
      return;
    }
    if (event.key === 'Tab') {
      const first = laterRef.current;
      const last = primaryRef.current;
      if (!first || !last) {
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  return (
    <div
      className="modal-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onLater();
        }
      }}
    >
      <div
        className="modal-card permission-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="permission-title"
        aria-describedby="permission-desc"
        onKeyDown={handleKeyDown}
      >
        <div className="modal-icon is-warning" aria-hidden="true">
          <ShieldAlert size={20} />
        </div>
        <h2 id="permission-title" className="modal-title">
          {t('permission.title')}
        </h2>
        <p id="permission-desc" className="modal-desc">
          {t('permission.desc')}
        </p>
        <p className="modal-desc is-hint">{t('permission.hint')}</p>
        <div className="modal-actions">
          <button
            ref={laterRef}
            type="button"
            className="btn btn-ghost"
            onClick={onLater}
            disabled={busy}
          >
            {t('permission.later')}
          </button>
          <button
            ref={primaryRef}
            type="button"
            className="btn btn-primary"
            onClick={onOpenSettings}
            disabled={busy}
          >
            {t('permission.goSettings')}
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
