import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { enPack, type TranslationDict } from './locales/en';
import { frPack } from './locales/fr';

export type LocaleCode = 'en' | 'fr';

export interface LanguagePackInfo {
  code: LocaleCode;
  name: string;
  shortLabel: string;
  dict: TranslationDict;
}

export const LANGUAGE_PACKS: Record<LocaleCode, LanguagePackInfo> = {
  en: { code: 'en', name: 'English', shortLabel: 'EN', dict: enPack },
  fr: { code: 'fr', name: 'Français', shortLabel: 'FR', dict: frPack },
};

export const AVAILABLE_LANGUAGE_PACKS: LanguagePackInfo[] = Object.values(LANGUAGE_PACKS);

const STORAGE_KEY = 'termind:locale';
export const DEFAULT_LOCALE: LocaleCode = 'en';

function readInitialLocale(): LocaleCode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && saved in LANGUAGE_PACKS) {
      return saved as LocaleCode;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_LOCALE;
}

export function formatTemplate(
  template: string,
  vars?: Record<string, string | number>
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`
  );
}

interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (code: LocaleCode) => void;
  t: TranslationDict;
  packs: LanguagePackInfo[];
  fmt: (template: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
  t: enPack,
  packs: AVAILABLE_LANGUAGE_PACKS,
  fmt: formatTemplate,
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<LocaleCode>(readInitialLocale);

  const setLocale = useCallback((code: LocaleCode) => {
    if (!(code in LANGUAGE_PACKS)) return;
    setLocaleState(code);
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: LANGUAGE_PACKS[locale].dict,
      packs: AVAILABLE_LANGUAGE_PACKS,
      fmt: formatTemplate,
    }),
    [locale, setLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
