import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';

interface RenameDialogProps {
  initialName: string;
  onCancel: () => void;
  onSave: (nextName: string) => void;
}

export function RenameDialog({ initialName, onCancel, onSave }: RenameDialogProps) {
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
          重命名应用
        </h2>
        <p className="modal-desc">只修改在 UniLaunch 中显示的名称，不会更改应用本身。</p>
        <form onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            className="text-input"
            type="text"
            value={value}
            maxLength={40}
            onChange={(event) => setValue(event.target.value)}
            aria-label="新的显示名称"
            placeholder="输入显示名称"
          />
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={trimmed.length === 0}>
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
