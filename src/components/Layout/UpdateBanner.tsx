import React from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { useAppUpdate } from '@/hooks/useAppUpdate';

export const UpdateBanner: React.FC = () => {
  const {
    updateAvailable,
    remoteBuild,
    isApplyingUpdate,
    bannerDismissed,
    dismissBanner,
    applyUpdate,
  } = useAppUpdate();

  if (!updateAvailable || bannerDismissed) return null;

  return (
    <div
      role="status"
      className="border-b border-accent/40 bg-accent/15 px-3 py-2.5 sm:px-6 text-xs sm:text-sm"
    >
      <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-accent shrink-0" />
          <span className="font-medium text-text-primary">
            新しいバージョン
            {remoteBuild ? ` (v${remoteBuild.version} / ${remoteBuild.buildId})` : ''}
            が利用可能です。学習履歴を保持したまま更新できます。
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isApplyingUpdate}
            onClick={() => void applyUpdate()}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent hover:bg-accent-hover px-3 py-1 text-xs font-bold text-slate-950 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
            {isApplyingUpdate ? '更新中...' : '今すぐ更新'}
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="更新通知を閉じる"
            className="rounded p-1 text-text-secondary hover:bg-bg-elevated cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
