import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { FolderPlus } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { listSeparator } from '../lib/i18nCore';

interface FolderNameDialogProps {
  initialName: string;
  appNames: string[];
  onCancel: () => void;
  onSave: (name: string) => void;
}

/** 拖拽合并应用后命名新文件夹；只影响 UniLaunch 内的虚拟分组。 */
export function FolderNameDialog({ initialName, appNames, onCancel, onSave }: FolderNameDialogProps) {
  const { t, locale } = useI18n();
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
        aria-labelledby="folder-name-title"
        aria-describedby="folder-name-desc"
        onKeyDown={handleKeyDown}
      >
        <div className="modal-icon" aria-hidden="true">
          <FolderPlus size={19} />
        </div>
        <h2 id="folder-name-title" className="modal-title">
          {t('dialog.folderTitle')}
        </h2>
        <p id="folder-name-desc" className="modal-desc">
          {t('dialog.folderDesc', { apps: appNames.join(listSeparator(locale)) })}
        </p>
        <form onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            className="text-input"
            type="text"
            value={value}
            maxLength={40}
            onChange={(event) => setValue(event.target.value)}
            aria-label={t('dialog.folderInput')}
            placeholder={t('dialog.folderPlaceholder')}
          />
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={trimmed.length === 0}>
              {t('dialog.folderCreate')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
