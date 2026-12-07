import React, { useEffect, useState } from 'react';
import { Download, HardDrive, RefreshCw, ShieldCheck, Smartphone, Upload } from 'lucide-react';
import { PIECE_SETS } from '@/components/ChessBoard/pieces';
import { BOARD_THEMES } from '@/components/ChessBoard/themes';
import type { BoardThemeId, PieceSetId } from '@/components/ChessBoard/types';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { useSettings } from '@/hooks/useSettings';
import { exportAllData, importBackupData } from '@/storage/backup/backupService';
import { db } from '@/storage/database/db';
import { listGames } from '@/storage/repositories/gamesRepository';
import { listAllLessonProgress } from '@/storage/repositories/progressRepository';

export const ProgressAndSettingsPage: React.FC = () => {
  const { settings, updateAppSettings, refreshSettings } = useSettings();
  const {
    currentBuild,
    remoteBuild,
    updateAvailable,
    isApplyingUpdate,
    checkStatus,
    checkMessage,
    canInstallPwa,
    isStandalone,
    checkForUpdates,
    applyUpdate,
    promptInstallPwa,
  } = useAppUpdate();
  const [gameCount, setGameCount] = useState(0);
  const [progressCount, setProgressCount] = useState(0);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [backupMessage, setBackupMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadStats = async () => {
    const [games, progress] = await Promise.all([listGames(db), listAllLessonProgress(db)]);
    setGameCount(games.length);
    setProgressCount(progress.length);
  };

  useEffect(() => {
    void loadStats();
  }, []);

  const handleExport = async () => {
    const json = await exportAllData(db);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-quest-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMessage({ type: 'success', text: 'バックアップファイルを出力しました。' });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await importBackupData(text, importMode, db);
    e.target.value = '';
    if (!res.ok) {
      setBackupMessage({ type: 'error', text: res.error });
      return;
    }
    await Promise.all([refreshSettings(), loadStats()]);
    setBackupMessage({
      type: 'success',
      text: `復元完了（${res.mode === 'merge' ? '統合' : '置換'}）: 棋譜 ${res.counts.games}件 / 学習履歴 ${res.counts.lessonProgress}件`,
    });
  };

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg sm:text-xl font-bold">学習記録・設定</h1>
          <p className="text-xs text-text-muted">
            表示設定・バックアップ・アプリ更新を管理します。
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg border border-border-subtle bg-bg-secondary px-2.5 py-1">
            棋譜: <strong>{gameCount}</strong>
          </span>
          <span className="rounded-lg border border-border-subtle bg-bg-secondary px-2.5 py-1">
            学習履歴: <strong>{progressCount}</strong>
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary px-2.5 py-1 text-accent">
            <HardDrive className="w-3.5 h-3.5" />
            IndexedDB
          </span>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-3 content-start">
        {/* 盤面・UI 設定 */}
        <section className="rounded-xl border border-border-subtle bg-bg-secondary p-4 space-y-3">
          <h2 className="text-sm font-bold">表示・操作設定</h2>
          <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                カラーテーマ
              </label>
              <select
                value={settings.theme}
                onChange={(e) =>
                  void updateAppSettings({ theme: e.target.value as 'dark' | 'light' })
                }
                className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs"
              >
                <option value="dark">ダークモード</option>
                <option value="light">ライトモード</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                盤面カラー
              </label>
              <select
                value={settings.boardTheme}
                onChange={(e) =>
                  void updateAppSettings({ boardTheme: e.target.value as BoardThemeId })
                }
                className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs"
              >
                {Object.values(BOARD_THEMES).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                駒デザイン
              </label>
              <select
                value={settings.pieceSet}
                onChange={(e) =>
                  void updateAppSettings({ pieceSet: e.target.value as PieceSetId })
                }
                className="w-full rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs"
              >
                {Object.values(PIECE_SETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-2 text-xs">
            <label className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-primary/50 px-3 py-2 cursor-pointer">
              <span>座標表示</span>
              <input
                type="checkbox"
                checked={settings.showCoordinates}
                onChange={(e) => void updateAppSettings({ showCoordinates: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-primary/50 px-3 py-2 cursor-pointer">
              <span>効果音</span>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => void updateAppSettings({ soundEnabled: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-primary/50 px-3 py-2 cursor-pointer">
              <span>アニメーション</span>
              <input
                type="checkbox"
                checked={settings.animationEnabled}
                onChange={(e) => void updateAppSettings({ animationEnabled: e.target.checked })}
              />
            </label>
          </div>
        </section>

        {/* アプリ情報・アップデート・PWAインストール */}
        <section className="rounded-xl border border-border-subtle bg-bg-secondary p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-bold">アプリ情報・アップデート・インストール</h2>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-lg border border-border-subtle bg-bg-primary/50 p-2.5">
              <div className="text-[11px] text-text-muted">バージョン</div>
              <div className="font-mono font-bold text-xs sm:text-sm mt-0.5">v{currentBuild.version}</div>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-primary/50 p-2.5">
              <div className="text-[11px] text-text-muted">ビルド ID</div>
              <div className="font-mono font-bold text-xs sm:text-sm mt-0.5 truncate">{currentBuild.buildId}</div>
            </div>
            <div className="rounded-lg border border-border-subtle bg-bg-primary/50 p-2.5">
              <div className="text-[11px] text-text-muted">実行モード</div>
              <div className="font-semibold text-xs sm:text-sm mt-0.5 truncate">
                {isStandalone ? 'アプリ' : 'ブラウザ'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checkStatus === 'checking'}
              onClick={() => void checkForUpdates()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkStatus === 'checking' ? 'animate-spin' : ''}`}
              />
              {checkStatus === 'checking' ? '確認中...' : 'アップデートを確認'}
            </button>

            {updateAvailable && (
              <button
                type="button"
                disabled={isApplyingUpdate}
                onClick={() => void applyUpdate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3 py-1.5 text-xs font-bold text-slate-950 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
                今すぐアプリ内更新
                {remoteBuild ? ` (v${remoteBuild.version})` : ''}
              </button>
            )}

            {canInstallPwa && (
              <button
                type="button"
                onClick={() => void promptInstallPwa()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 px-3 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                アプリとしてインストール
              </button>
            )}
          </div>

          {checkMessage && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                checkStatus === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : checkStatus === 'update-available'
                    ? 'border-accent/40 bg-accent/15 text-accent font-medium'
                    : 'border-border-subtle bg-bg-primary/50 text-text-secondary'
              }`}
            >
              {checkMessage}
            </div>
          )}
        </section>

        {/* バックアップ・復元 */}
        <section className="lg:col-span-2 rounded-xl border border-border-subtle bg-bg-secondary p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-accent" />
              <h2 className="text-sm font-bold">バックアップ・復元（データ保護）</h2>
            </div>
            <span className="text-[11px] text-text-muted">
              復元時は事前検証とトランザクションを実行します
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3.5 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              JSONバックアップをエクスポート
            </button>

            <select
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
              aria-label="復元モード"
              className="rounded-lg border border-border-subtle bg-bg-primary px-2.5 py-1.5 text-xs"
            >
              <option value="merge">既存データと統合（マージ・推奨）</option>
              <option value="replace">すべて置換</option>
            </select>

            <label className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-3.5 py-1.5 text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              バックアップJSONをインポート
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
              />
            </label>
          </div>

          {backupMessage && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                backupMessage.type === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {backupMessage.text}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
