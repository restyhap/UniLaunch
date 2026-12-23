import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Trash2 } from 'lucide-react';

interface DeleteDialogProps {
  appName: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** 删除应用确认弹窗：危险操作默认聚焦「取消」，说明会移入废纸篓而非不可恢复删除。 */
export function DeleteDialog({ appName, busy, onCancel, onConfirm }: DeleteDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => cancelRef.current?.focus());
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
        onCancel();
      }
    }
  };

  return (
    <div
      className="modal-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        className="modal-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-title"
        aria-describedby="delete-desc"
        onKeyDown={handleKeyDown}
      >
        <div className="modal-icon is-danger" aria-hidden="true">
          <Trash2 size={20} />
        </div>
        <h2 id="delete-title" className="modal-title">
          删除应用？
        </h2>
        <p id="delete-desc" className="modal-desc">
          将把「{appName}」移到废纸篓，可从废纸篓中恢复。UniLaunch 中关于它的重命名、隐藏与使用记录也会一并清除。
        </p>
        <div className="modal-actions">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
            disabled={busy}
          >
            取消
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={onConfirm}
            disabled={busy}
          >
            <Trash2 size={15} aria-hidden="true" />
            {busy ? '正在移到废纸篓…' : '移到废纸篓'}
          </button>
        </div>
      </div>
    </div>
  );
}
