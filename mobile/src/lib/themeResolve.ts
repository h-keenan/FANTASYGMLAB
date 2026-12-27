import type { ThemeMode } from './themeCopy.ts';

/** Whether the app draws dark: Night is dark, Day is light, Auto follows the device (a device that reports nothing reads as dark). */
export function resolveIsDark(mode: ThemeMode, systemScheme: 'light' | 'dark' | 'unspecified' | null | undefined): boolean {
  if (mode === 'auto') return systemScheme !== 'light';
  return mode === 'dark';
}
