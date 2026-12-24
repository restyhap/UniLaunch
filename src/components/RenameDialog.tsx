import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { useI18n } from '../lib/i18n';

interface RenameDialogProps {
  initialName: string;
  onCancel: () => void;
  onSave: (nextName: string) => void;
}

export function RenameDialog({ initialName, onCancel, onSave }: RenameDialogProps) {
  const { t } = useI18n();
  const [value, setValue] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const trimmed = value.trim();

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => {
      cancelAnimationFrame(frame);
      previousFocus.current?.focus?.();
    };
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (trimmed.length === 0) {
      return;
    }
    onSave(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <div
      className="modal-layer"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-title"
        onKeyDown={handleKeyDown}
      >
        <h2 id="rename-title" className="modal-title">
          {t('dialog.renameTitle')}
        </h2>
        <p className="modal-desc">{t('dialog.renameDesc')}</p>
        <form onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            className="text-input"
            type="text"
            value={value}
            maxLength={40}
            onChange={(event) => setValue(event.target.value)}
            aria-label={t('dialog.renameInput')}
            placeholder={t('dialog.renamePlaceholder')}
          />
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={trimmed.length === 0}>
              {t('common.save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
