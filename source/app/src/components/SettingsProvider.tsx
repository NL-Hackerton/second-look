import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { translator } from '../i18n/index.ts';
import { loadSettings, SETTINGS_KEY, SettingsContext, storage, type Settings, type SettingsContextValue } from '../settings.ts';

/** Holds UI settings, persists them, and mirrors them on <html> (lang, text size, contrast). */
export function SettingsProvider({ children, initial }: { children: ReactNode; initial?: Settings }) {
  const [settings, setSettings] = useState<Settings>(() => initial ?? loadSettings());

  useEffect(() => {
    storage()?.setItem(SETTINGS_KEY, JSON.stringify(settings));
    const root = document.documentElement;
    root.lang = settings.lang;
    root.dataset.textSize = settings.textSize;
    root.dataset.contrast = settings.highContrast ? 'high' : 'normal';
  }, [settings]);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      update: (patch) => setSettings((s) => ({ ...s, ...patch })),
      t: translator(settings.lang),
    }),
    [settings],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

