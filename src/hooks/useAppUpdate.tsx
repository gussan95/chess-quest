import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  type AppBuildInfo,
  fetchRemoteVersionInfo,
  getCurrentBuildInfo,
  isRemoteNewer,
} from '@/utils/appUpdate';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type UpdateCheckStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'update-available'
  | 'error';

interface AppUpdateContextValue {
  currentBuild: AppBuildInfo;
  remoteBuild: AppBuildInfo | null;
  updateAvailable: boolean;
  isApplyingUpdate: boolean;
  checkStatus: UpdateCheckStatus;
  checkMessage: string | null;
  bannerDismissed: boolean;
  canInstallPwa: boolean;
  isStandalone: boolean;
  dismissBanner: () => void;
  checkForUpdates: () => Promise<void>;
  applyUpdate: () => Promise<void>;
  promptInstallPwa: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

const AppUpdateContext = createContext<AppUpdateContextValue | null>(null);

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function buildCacheBustedUrl(tag: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('v', tag);
  return url.toString();
}

export const AppUpdateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const currentBuild = getCurrentBuildInfo();
  const [remoteBuild, setRemoteBuild] = useState<AppBuildInfo | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const [checkStatus, setCheckStatus] = useState<UpdateCheckStatus>('idle');
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);

  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const isCheckingRef = useRef<boolean>(false);
  const userRequestedUpdateRef = useRef<boolean>(false);
  const remoteBuildRef = useRef<AppBuildInfo | null>(null);

  const checkForUpdates = useCallback(async () => {
    if (isCheckingRef.current) return;
    isCheckingRef.current = true;
    lastCheckAtRef.current = Date.now();
    setCheckStatus('checking');

    try {
      try {
        await swRegRef.current?.update();
        if (swRegRef.current?.waiting) {
          setUpdateAvailable(true);
          setBannerDismissed(false);
          setCheckStatus('update-available');
          setCheckMessage('新しいバージョンがダウンロード済みです。今すぐ更新できます。');
          return;
        }
      } catch {
        // SW update チェック失敗時は version.json の確認へ進む
      }

      if (!import.meta.env.PROD) {
        setCheckStatus('up-to-date');
        setCheckMessage('開発モードで実行中です。');
        return;
      }

      const res = await fetchRemoteVersionInfo();
      if (!res.ok) {
        setCheckStatus('error');
        setCheckMessage(res.error);
        return;
      }

      remoteBuildRef.current = res.info;
      setRemoteBuild(res.info);

      if (isRemoteNewer(currentBuild, res.info)) {
        setUpdateAvailable(true);
        setBannerDismissed(false);
        setCheckStatus('update-available');
        setCheckMessage(
          `新しいバージョン v${res.info.version} (${res.info.buildId}) が公開されています。`,
        );
      } else {
        setUpdateAvailable(false);
        setCheckStatus('up-to-date');
        setCheckMessage('お使いのアプリは最新バージョンです。');
      }
    } finally {
      isCheckingRef.current = false;
    }
  }, [currentBuild]);

  const checkForUpdatesRef = useRef(checkForUpdates);
  checkForUpdatesRef.current = checkForUpdates;

  // 一時的な ?v=... クエリパラメータを URL からクリーンアップ
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('v')) {
        url.searchParams.delete('v');
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  // Service Worker 登録はマウント時 1 回のみ実行
  useEffect(() => {
    if (typeof window === 'undefined' || !import.meta.env.PROD || !('serviceWorker' in navigator)) {
      return;
    }

    let cancelled = false;
    let reloaded = false;

    const navigateToLatest = () => {
      if (reloaded) return;
      reloaded = true;
      const tag = remoteBuildRef.current?.buildId ?? String(Date.now());
      window.location.replace(buildCacheBustedUrl(tag));
    };

    const onControllerChange = () => {
      // ユーザーが明示的に「今すぐ更新」を押した場合のみページ切り替えを実行
      if (!userRequestedUpdateRef.current) return;
      navigateToLatest();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    void navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (cancelled) return;
        swRegRef.current = reg;

        if (reg.waiting) {
          setUpdateAvailable(true);
          setCheckStatus('update-available');
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              setUpdateAvailable(true);
              setBannerDismissed(false);
              setCheckStatus('update-available');
              setCheckMessage('新しいバージョンの準備が整いました。');
            }
          });
        });

        void checkForUpdatesRef.current();
      })
      .catch(() => {
        void checkForUpdatesRef.current();
      });

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckAtRef.current > 60_000) {
        void checkForUpdatesRef.current();
      }
    };
    const onOnline = () => {
      void checkForUpdatesRef.current();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const applyUpdate = useCallback(async () => {
    if (isApplyingUpdate) return;
    userRequestedUpdateRef.current = true;
    setIsApplyingUpdate(true);

    const tag = remoteBuildRef.current?.buildId ?? String(Date.now());

    try {
      // 古いアプリシェルキャッシュのみ削除（IndexedDB は一切変更しない）
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith('chess-quest-cache-'))
            .map((k) => caches.delete(k)),
        );
      }

      const reg = swRegRef.current;
      if (reg) {
        await reg.update().catch(() => {});
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          setTimeout(() => {
            window.location.replace(buildCacheBustedUrl(tag));
          }, 1200);
          return;
        }
      }

      window.location.replace(buildCacheBustedUrl(tag));
    } catch {
      window.location.replace(buildCacheBustedUrl(tag));
    }
  }, [isApplyingUpdate]);

  const promptInstallPwa = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'unavailable'
  > => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
    return outcome;
  }, [deferredPrompt]);

  return (
    <AppUpdateContext.Provider
      value={{
        currentBuild,
        remoteBuild,
        updateAvailable,
        isApplyingUpdate,
        checkStatus,
        checkMessage,
        bannerDismissed,
        canInstallPwa: Boolean(deferredPrompt) && !isStandalone,
        isStandalone,
        dismissBanner: () => setBannerDismissed(true),
        checkForUpdates,
        applyUpdate,
        promptInstallPwa,
      }}
    >
      {children}
    </AppUpdateContext.Provider>
  );
};

export function useAppUpdate(): AppUpdateContextValue {
  const ctx = useContext(AppUpdateContext);
  if (!ctx) {
    throw new Error('useAppUpdate は AppUpdateProvider の内部で使用してください。');
  }
  return ctx;
}
