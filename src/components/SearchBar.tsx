import { Search, X } from 'lucide-react';
import type { RefObject } from 'react';

interface SearchBarProps {
  query: string;
  inputRef: RefObject<HTMLInputElement | null>;
  shortcutLabel: string;
  onQueryChange: (value: string) => void;
  onClear: () => void;
}

export function SearchBar({ query, inputRef, shortcutLabel, onQueryChange, onClear }: SearchBarProps) {
  return (
    <div className="search-field" role="search">
      <Search size={18} strokeWidth={2.2} className="search-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        className="search-input"
        type="text"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="搜索应用"
        aria-label="搜索应用"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="go"
      />
      {query.length > 0 ? (
        <button
          type="button"
          className="search-clear"
          aria-label="清空搜索"
          title="清空搜索 (Esc)"
          onClick={onClear}
        >
          <X size={15} strokeWidth={2.6} aria-hidden="true" />
        </button>
      ) : (
        <kbd className="search-kbd" aria-hidden="true">
          {shortcutLabel}
        </kbd>
      )}
    </div>
  );
}
