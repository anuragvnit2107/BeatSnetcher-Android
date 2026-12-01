import type { ThemeMode } from '../types/player';

export interface ThemeOption {
  id: ThemeMode;
  label: string;
  subtitle: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'translucent',
    label: 'Dark Translucent',
    subtitle: 'Frosted dark glass with adaptive album glow',
  },
  {
    id: 'light',
    label: 'Light',
    subtitle: 'Crisp frosted daylight surface for outdoor legibility',
  },
];

export function getNextTheme(current: ThemeMode): ThemeMode {
  return current === 'light' ? 'translucent' : 'light';
}

export function getThemeLabel(theme: ThemeMode): string {
  return theme === 'light' ? 'Light' : 'Dark Translucent';
}

export function isLightSurface(theme: ThemeMode): boolean {
  return theme === 'light';
}
