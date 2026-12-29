import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ITheme } from '@xterm/xterm';

export type ThemeId = 'midnight' | 'emerald' | 'amber' | 'violet' | 'nord' | 'daylight' | 'sand';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  mode: 'dark' | 'light';
  swatchBg: string;
  swatchSurface: string;
  swatchText: string;
  swatchAccent: string;
  swatchSecondary: string;
  terminalTheme: ITheme;
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'midnight',
    name: 'Midnight Cyan',
    mode: 'dark',
    swatchBg: '#080c12',
    swatchSurface: '#121a27',
    swatchText: '#f8fafc',
    swatchAccent: '#22d3ee',
    swatchSecondary: '#818cf8',
    terminalTheme: {
      background: '#070b11',
      foreground: '#e2e8f0',
      cursor: '#22d3ee',
      cursorAccent: '#070b11',
      selectionBackground: 'rgba(34, 211, 238, 0.28)',
      black: '#0f172a',
      red: '#fb7185',
      green: '#34d399',
      yellow: '#fbbf24',
      blue: '#38bdf8',
      magenta: '#c084fc',
      cyan: '#22d3ee',
      white: '#e2e8f0',
      brightBlack: '#475569',
      brightRed: '#fda4af',
      brightGreen: '#6ee7b7',
      brightYellow: '#fde68a',
      brightBlue: '#7dd3fc',
      brightMagenta: '#d8b4fe',
      brightCyan: '#67e8f9',
      brightWhite: '#f8fafc',
    },
  },
  {
    id: 'emerald',
    name: 'Emerald Ops',
    mode: 'dark',
    swatchBg: '#070d0b',
    swatchSurface: '#101d18',
    swatchText: '#f4fbf7',
    swatchAccent: '#10b981',
    swatchSecondary: '#2dd4bf',
    terminalTheme: {
      background: '#050a08',
      foreground: '#e2f1ea',
      cursor: '#10b981',
      cursorAccent: '#050a08',
      selectionBackground: 'rgba(16, 185, 129, 0.28)',
      black: '#0c1713',
      red: '#fb7185',
      green: '#34d399',
      yellow: '#fbbf24',
      blue: '#38bdf8',
      magenta: '#c084fc',
      cyan: '#2dd4bf',
      white: '#e2f1ea',
      brightBlack: '#4d665c',
      brightRed: '#fda4af',
      brightGreen: '#6ee7b7',
      brightYellow: '#fde68a',
      brightBlue: '#7dd3fc',
      brightMagenta: '#d8b4fe',
      brightCyan: '#5eead4',
      brightWhite: '#f4fbf7',
    },
  },
  {
    id: 'amber',
    name: 'Solar Amber',
    mode: 'dark',
    swatchBg: '#0f0c08',
    swatchSurface: '#1c1710',
    swatchText: '#fffbf5',
    swatchAccent: '#f59e0b',
    swatchSecondary: '#fb923c',
    terminalTheme: {
      background: '#0c0906',
      foreground: '#f3ece2',
      cursor: '#f59e0b',
      cursorAccent: '#0c0906',
      selectionBackground: 'rgba(245, 158, 11, 0.28)',
      black: '#1c1610',
      red: '#fb7185',
      green: '#4ade80',
      yellow: '#fbbf24',
      blue: '#60a5fa',
      magenta: '#e879f9',
      cyan: '#22d3ee',
      white: '#f3ece2',
      brightBlack: '#6b5f52',
      brightRed: '#fda4af',
      brightGreen: '#86efac',
      brightYellow: '#fde68a',
      brightBlue: '#93c5fd',
      brightMagenta: '#f0abfc',
      brightCyan: '#67e8f9',
      brightWhite: '#fffbf5',
    },
  },
  {
    id: 'violet',
    name: 'Nebula Violet',
    mode: 'dark',
    swatchBg: '#0b0914',
    swatchSurface: '#161228',
    swatchText: '#faf5ff',
    swatchAccent: '#a855f7',
    swatchSecondary: '#38bdf8',
    terminalTheme: {
      background: '#080610',
      foreground: '#ede9fe',
      cursor: '#a855f7',
      cursorAccent: '#080610',
      selectionBackground: 'rgba(168, 85, 247, 0.3)',
      black: '#171329',
      red: '#fb7185',
      green: '#34d399',
      yellow: '#fbbf24',
      blue: '#60a5fa',
      magenta: '#c084fc',
      cyan: '#22d3ee',
      white: '#ede9fe',
      brightBlack: '#615680',
      brightRed: '#fda4af',
      brightGreen: '#6ee7b7',
      brightYellow: '#fde68a',
      brightBlue: '#93c5fd',
      brightMagenta: '#d8b4fe',
      brightCyan: '#67e8f9',
      brightWhite: '#faf5ff',
    },
  },
  {
    id: 'nord',
    name: 'Nord Frost',
    mode: 'dark',
    swatchBg: '#1c212b',
    swatchSurface: '#262d3b',
    swatchText: '#eceff4',
    swatchAccent: '#88c0d0',
    swatchSecondary: '#81a1c1',
    terminalTheme: {
      background: '#191e27',
      foreground: '#eceff4',
      cursor: '#88c0d0',
      cursorAccent: '#191e27',
      selectionBackground: 'rgba(136, 192, 208, 0.28)',
      black: '#2e3440',
      red: '#bf616a',
      green: '#a3be8c',
      yellow: '#ebcb8b',
      blue: '#81a1c1',
      magenta: '#b48ead',
      cyan: '#88c0d0',
      white: '#e5e9f0',
      brightBlack: '#4c566a',
      brightRed: '#d08770',
      brightGreen: '#a3be8c',
      brightYellow: '#ebcb8b',
      brightBlue: '#81a1c1',
      brightMagenta: '#b48ead',
      brightCyan: '#8fbcbb',
      brightWhite: '#eceff4',
    },
  },
  {
    id: 'daylight',
    name: 'Daylight',
    mode: 'light',
    swatchBg: '#f4f7fb',
    swatchSurface: '#ffffff',
    swatchText: '#0f172a',
    swatchAccent: '#0284c7',
    swatchSecondary: '#4f46e5',
    terminalTheme: {
      background: '#f8fafc',
      foreground: '#0f172a',
      cursor: '#0284c7',
      cursorAccent: '#f8fafc',
      selectionBackground: 'rgba(2, 132, 199, 0.22)',
      black: '#0f172a',
      red: '#dc2626',
      green: '#059669',
      yellow: '#b45309',
      blue: '#2563eb',
      magenta: '#7c3aed',
      cyan: '#0891b2',
      white: '#cbd5e1',
      brightBlack: '#64748b',
      brightRed: '#ef4444',
      brightGreen: '#10b981',
      brightYellow: '#d97706',
      brightBlue: '#3b82f6',
      brightMagenta: '#8b5cf6',
      brightCyan: '#06b6d4',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'sand',
    name: 'Warm Paper',
    mode: 'light',
    swatchBg: '#f8f4ec',
    swatchSurface: '#fffdf8',
    swatchText: '#292118',
    swatchAccent: '#c2410c',
    swatchSecondary: '#7c3aed',
    terminalTheme: {
      background: '#fbf8f2',
      foreground: '#292118',
      cursor: '#c2410c',
      cursorAccent: '#fbf8f2',
      selectionBackground: 'rgba(194, 65, 12, 0.2)',
      black: '#292118',
      red: '#b91c1c',
      green: '#15803d',
      yellow: '#a16207',
      blue: '#1d4ed8',
      magenta: '#7e22ce',
      cyan: '#0f766e',
      white: '#e7dfd3',
      brightBlack: '#786b5c',
      brightRed: '#dc2626',
      brightGreen: '#16a34a',
      brightYellow: '#ca8a04',
      brightBlue: '#2563eb',
      brightMagenta: '#9333ea',
      brightCyan: '#0d9488',
      brightWhite: '#ffffff',
    },
  },
];

const THEME_MAP: Record<ThemeId, ThemeDefinition> = Object.fromEntries(
  THEMES.map((t) => [t.id, t])
) as Record<ThemeId, ThemeDefinition>;

const STORAGE_KEY = 'termind:theme';
export const DEFAULT_THEME: ThemeId = 'midnight';

function readInitialTheme(): ThemeId {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw && raw in THEME_MAP) return raw as ThemeId;
  } catch {
    // ignore
  }
  return DEFAULT_THEME;
}

interface ThemeContextValue {
  themeId: ThemeId;
  theme: ThemeDefinition;
  themes: ThemeDefinition[];
  setThemeId: (id: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  themeId: DEFAULT_THEME,
  theme: THEME_MAP[DEFAULT_THEME],
  themes: THEMES,
  setThemeId: () => undefined,
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeId, setThemeIdState] = useState<ThemeId>(readInitialTheme);

  const setThemeId = useCallback((id: ThemeId) => {
    if (!(id in THEME_MAP)) return;
    setThemeIdState(id);
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeId);
  }, [themeId]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId,
      theme: THEME_MAP[themeId],
      themes: THEMES,
      setThemeId,
    }),
    [themeId, setThemeId]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
