import {
  ColorMode,
  DEFAULT_EXPORT_OPTIONS,
  ExportOptions,
  LocaleCode,
  ThemePreset,
  UserPreferences,
} from '../../core/schema';
import { storageGet, storageSet } from '../../platform/browser-api';
import { detectDefaultLocale } from '../i18n';

const PREFS_KEY = 'user_preferences_v1';

export function getDefaultPreferences(): UserPreferences {
  const { selectedMessageIds: _s, themePreset, colorMode, locale: _l, ...rest } =
    DEFAULT_EXPORT_OPTIONS;
  return {
    themePreset,
    colorMode,
    locale: detectDefaultLocale(),
    captureMode: 'auto',
    exportOptions: rest,
  };
}

export async function loadPreferences(): Promise<UserPreferences> {
  const defaults = getDefaultPreferences();
  try {
    const saved = await storageGet<Partial<UserPreferences>>(PREFS_KEY);
    if (!saved) return defaults;
    return {
      themePreset: saved.themePreset === 'antigravity' ? 'antigravity' : 'aistudio',
      colorMode: saved.colorMode === 'light' ? 'light' : 'dark',
      locale: saved.locale === 'en' ? 'en' : saved.locale === 'tr' ? 'tr' : defaults.locale,
      captureMode: saved.captureMode === 'dom' ? 'dom' : 'auto',
      exportOptions: {
        ...defaults.exportOptions,
        ...(saved.exportOptions ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

export async function savePreferences(prefs: UserPreferences): Promise<void> {
  await storageSet(PREFS_KEY, prefs);
}

export function applyThemeAttributes(style: ThemePreset, mode: ColorMode, locale: LocaleCode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-style', style);
    document.documentElement.setAttribute('data-mode', mode);
    document.documentElement.setAttribute('lang', locale);
  }
}

export function buildExportOptions(
  prefs: UserPreferences,
  selectedMessageIds?: string[]
): ExportOptions {
  return {
    ...prefs.exportOptions,
    themePreset: prefs.themePreset,
    colorMode: prefs.colorMode,
    locale: prefs.locale,
    selectedMessageIds,
  };
}
