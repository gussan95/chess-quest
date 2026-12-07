import { type ChessQuestDB, db as defaultDb } from '../database/db';
import { DEFAULT_APP_SETTINGS, type AppSettings, type AppThemeMode } from '../database/types';

const THEME_CACHE_KEY = 'chess-quest:theme';

export function syncThemeToLocalCache(theme: AppThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_CACHE_KEY, theme);
  } catch {
    // localStorage が制限されている環境でもエラーにしない
  }
  const root = document.documentElement;
  if (theme === 'light') {
    root.classList.remove('dark');
    root.classList.add('light');
  } else {
    root.classList.add('dark');
    root.classList.remove('light');
  }
}

export async function getSettings(database: ChessQuestDB = defaultDb): Promise<AppSettings> {
  const rec = await database.settings.get('app_settings');
  if (!rec) return { ...DEFAULT_APP_SETTINGS };
  return {
    ...DEFAULT_APP_SETTINGS,
    ...rec.value,
  };
}

export async function updateSettings(
  patch: Partial<AppSettings>,
  database: ChessQuestDB = defaultDb,
): Promise<AppSettings> {
  const current = await getSettings(database);
  const next: AppSettings = { ...current, ...patch };
  await database.settings.put({
    key: 'app_settings',
    value: next,
    updatedAt: new Date().toISOString(),
  });
  syncThemeToLocalCache(next.theme);
  return next;
}
