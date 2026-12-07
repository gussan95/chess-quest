import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import { db } from '@/storage/database/db';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '@/storage/database/types';
import {
  getSettings,
  syncThemeToLocalCache,
  updateSettings,
} from '@/storage/repositories/settingsRepository';

interface SettingsContextValue {
  settings: AppSettings;
  isLoaded: boolean;
  updateAppSettings: (patch: Partial<AppSettings>) => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [isLoaded, setIsLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      await ensureDatabaseInitialized(db);
      const loaded = await getSettings(db);
      setSettings(loaded);
      syncThemeToLocalCache(loaded.theme);
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateAppSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const next = await updateSettings(patch, db);
    setSettings(next);
  }, []);

  return (
    <SettingsContext.Provider
      value={{
        settings,
        isLoaded,
        updateAppSettings,
        refreshSettings: load,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings は SettingsProvider の内部で使用してください。');
  }
  return ctx;
}
