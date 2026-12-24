import { Search, X } from 'lucide-react';
import type { RefObject } from 'react';
import { useI18n } from '../lib/i18n';

interface SearchBarProps {
  query: string;
  inputRef: RefObject<HTMLInputElement | null>;
  shortcutLabel: string;
  onQueryChange: (value: string) => void;
  onClear: () => void;
}

export function SearchBar({ query, inputRef, shortcutLabel, onQueryChange, onClear }: SearchBarProps) {
  const { t } = useI18n();
  return (
    <div className="search-field" role="search">
      <Search size={18} strokeWidth={2.2} className="search-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        className="search-input"
        type="text"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder={t('search.placeholder')}
        aria-label={t('search.placeholder')}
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
          aria-label={t('search.clear')}
          title={t('search.clearTitle')}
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
