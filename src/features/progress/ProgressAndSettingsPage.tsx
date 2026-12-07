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
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold">学習記録・設定</h1>
        <p className="text-xs sm:text-sm text-text-muted">
          表示設定・盤面設定と IndexedDB バックアップのエクスポート／復元を管理します。
        </p>
      </div>

      {/* 保存データサマリー */}
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-border-subtle bg-bg-secondary p-4">
          <div className="text-xs text-text-muted">保存済み棋譜</div>
          <div className="text-2xl font-bold mt-1">{gameCount}</div>
        </div>
        <div className="rounded-xl border border-border-subtle bg-bg-secondary p-4">
          <div className="text-xs text-text-muted">学習履歴レコード</div>
          <div className="text-2xl font-bold mt-1">{progressCount}</div>
        </div>
        <div className="rounded-xl border border-border-subtle bg-bg-secondary p-4 col-span-2 sm:col-span-1">
          <div className="text-xs text-text-muted">保存方式</div>
          <div className="text-sm font-semibold mt-2 flex items-center gap-1.5 text-accent">
            <HardDrive className="w-4 h-4" />
            IndexedDB (ローカル完結)
          </div>
        </div>
      </section>

      {/* 盤面・UI 設定 */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-5 space-y-4">
        <h2 className="text-base font-bold">表示・操作設定</h2>
        <div className="grid sm:grid-cols-3 gap-4 text-sm">
          <div>
            <label className="block text-xs font-medium text-text-secondary mb-1.5">
              カラーテーマ
            </label>
            <select
              value={settings.theme}
              onChange={(e) =>
                void updateAppSettings({ theme: e.target.value as 'dark' | 'light' })
              }
              className="w-full rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 text-sm"
            >
              <option value="dark">ダークモード（推奨）</option>
              <option value="light">ライトモード</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-text-secondary mb-1.5">
              盤面カラー
            </label>
            <select
              value={settings.boardTheme}
              onChange={(e) =>
                void updateAppSettings({ boardTheme: e.target.value as BoardThemeId })
              }
              className="w-full rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 text-sm"
            >
              {Object.values(BOARD_THEMES).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-text-secondary mb-1.5">
              駒デザイン
            </label>
            <select
              value={settings.pieceSet}
              onChange={(e) =>
                void updateAppSettings({ pieceSet: e.target.value as PieceSetId })
              }
              className="w-full rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 text-sm"
            >
              {Object.values(PIECE_SETS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 pt-2 text-sm">
          <label className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-primary/50 px-3.5 py-2.5 cursor-pointer">
            <span>座標表示 (a-h / 1-8)</span>
            <input
              type="checkbox"
              checked={settings.showCoordinates}
              onChange={(e) => void updateAppSettings({ showCoordinates: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-primary/50 px-3.5 py-2.5 cursor-pointer">
            <span>効果音</span>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => void updateAppSettings({ soundEnabled: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-primary/50 px-3.5 py-2.5 cursor-pointer">
            <span>着手アニメーション</span>
            <input
              type="checkbox"
              checked={settings.animationEnabled}
              onChange={(e) => void updateAppSettings({ animationEnabled: e.target.checked })}
            />
          </label>
        </div>
      </section>

      {/* バックアップ・復元 */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-accent" />
          <h2 className="text-base font-bold">バックアップ・復元（データ保護）</h2>
        </div>
        <p className="text-xs text-text-secondary leading-relaxed">
          復元時は事前スキーマ検証と IndexedDB トランザクションを実行し、不正ファイルによる既存データの破損を防止します。
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            JSONバックアップをエクスポート
          </button>

          <select
            value={importMode}
            onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
            aria-label="復元モード"
            className="rounded-lg border border-border-subtle bg-bg-primary px-3 py-2 text-xs"
          >
            <option value="merge">既存データと統合（マージ・推奨）</option>
            <option value="replace">すべて置換</option>
          </select>

          <label className="inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-2 text-xs font-semibold cursor-pointer">
            <Upload className="w-4 h-4" />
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
            className={`rounded-lg border px-3.5 py-2.5 text-xs ${
              backupMessage.type === 'error'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {backupMessage.text}
          </div>
        )}
      </section>

      {/* アプリ情報・アップデート・PWAインストール */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Smartphone className="w-5 h-5 text-accent" />
          <h2 className="text-base font-bold">アプリ情報・アップデート・インストール</h2>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-border-subtle bg-bg-primary/50 p-3">
            <div className="text-text-muted">バージョン</div>
            <div className="font-mono font-bold text-sm mt-1">v{currentBuild.version}</div>
          </div>
          <div className="rounded-lg border border-border-subtle bg-bg-primary/50 p-3">
            <div className="text-text-muted">ビルド ID</div>
            <div className="font-mono font-bold text-sm mt-1">{currentBuild.buildId}</div>
          </div>
          <div className="rounded-lg border border-border-subtle bg-bg-primary/50 p-3">
            <div className="text-text-muted">実行モード</div>
            <div className="font-semibold text-sm mt-1">
              {isStandalone ? 'インストール済みアプリ' : 'ブラウザ表示'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={checkStatus === 'checking'}
            onClick={() => void checkForUpdates()}
            className="inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${checkStatus === 'checking' ? 'animate-spin' : ''}`}
            />
            {checkStatus === 'checking' ? '確認中...' : 'アップデートを確認'}
          </button>

          {updateAvailable && (
            <button
              type="button"
              disabled={isApplyingUpdate}
              onClick={() => void applyUpdate()}
              className="inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
              今すぐアプリ内更新
              {remoteBuild ? ` (v${remoteBuild.version})` : ''}
            </button>
          )}

          {canInstallPwa && (
            <button
              type="button"
              onClick={() => void promptInstallPwa()}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Smartphone className="w-4 h-4" />
              アプリとしてインストール
            </button>
          )}
        </div>

        {checkMessage && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs ${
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

        {!isStandalone && !canInstallPwa && (
          <p className="text-xs text-text-muted leading-relaxed">
            スマホのブラウザメニュー（「ホーム画面に追加」／「アプリをインストール」）、または PC のアドレスバー右端のインストールアイコンから、ネイティブアプリのようにホーム画面やデスクトップへ追加できます。更新時も IndexedDB の学習履歴は維持されます。
          </p>
        )}
      </section>
    </div>
  );
};
