import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { setActiveLocale, translate } from './i18nCore';
import type { LanguageCode, MessageKey } from './i18nCore';

export type TranslateFn = (key: MessageKey, vars?: Record<string, string | number>) => string;

interface I18nContextValue {
  locale: LanguageCode;
  t: TranslateFn;
}

const fallbackValue: I18nContextValue = {
  locale: 'zh-CN',
  t: (key, vars) => translate('zh-CN', key, vars),
};

const I18nContext = createContext<I18nContextValue>(fallbackValue);

export function I18nProvider({ locale, children }: { locale: LanguageCode; children: ReactNode }) {
  const value = useMemo<I18nContextValue>(
    () => ({ locale, t: (key, vars) => translate(locale, key, vars) }),
    [locale],
  );
  useEffect(() => {
    setActiveLocale(locale);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
