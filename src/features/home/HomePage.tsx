import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Compass,
  Cpu,
  Database,
  FlaskConical,
  Play,
  Puzzle,
  RefreshCw,
  SearchCheck,
} from 'lucide-react';
import { getAllLessons, getLessonById } from '@/data/lessonRepository';
import { buildLessonPlaylist } from '@/engine/lesson/lessonSession';
import { db } from '@/storage/database/db';
import type {
  GameRecord,
  LessonProgressRecord,
  LessonSessionSnapshot,
} from '@/storage/database/types';
import { listGames } from '@/storage/repositories/gamesRepository';
import { listActiveLessonSessions } from '@/storage/repositories/lessonSessionRepository';
import { listAllLessonProgress } from '@/storage/repositories/progressRepository';

export const HomePage: React.FC = () => {
  const [recentGames, setRecentGames] = useState<GameRecord[]>([]);
  const [activeSessions, setActiveSessions] = useState<LessonSessionSnapshot[]>([]);
  const [progressList, setProgressList] = useState<LessonProgressRecord[]>([]);
  const lessons = getAllLessons();

  useEffect(() => {
    void Promise.all([
      listGames(db),
      listActiveLessonSessions(db),
      listAllLessonProgress(db),
    ]).then(([games, sessions, progress]) => {
      setRecentGames(games.slice(0, 5));
      setActiveSessions(sessions);
      setProgressList(progress);
    });
  }, []);

  const completedCount = progressList.filter(
    (p) => p.status === 'completed' || p.status === 'mastered',
  ).length;

  const latestSession = activeSessions[0] ?? null;
  const latestLesson = latestSession ? getLessonById(latestSession.lessonId) : undefined;
  const recommendedLesson =
    lessons.find((l) => {
      const p = progressList.find((pr) => pr.lessonId === l.lessonId);
      return !p || (p.status !== 'completed' && p.status !== 'mastered');
    }) ?? lessons[0];

  return (
    <div className="space-y-6">
      {/* ヒーローカード */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Phase 2：インタラクティブ学習エンジン稼働中
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Chess Quest へようこそ
            </h1>
            <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
              実際に駒を動かしながら、チェスの知識・戦術・戦略を体系的に習得する体験型チェス学習アプリです。
              学習進捗: <strong className="text-text-primary">{completedCount} / {lessons.length}</strong> レッスン完了
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            <Link
              to="/academy"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-5 py-3 text-sm font-bold text-slate-950 transition-colors"
            >
              <BookOpen className="h-4 w-4" />
              学習を始める
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/board-lab"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-3 text-sm font-semibold transition-colors"
            >
              <FlaskConical className="h-4 w-4" />
              ボードラボ
            </Link>
          </div>
        </div>
      </section>

      {/* 前回の続き（途中再開）または おすすめレッスン */}
      {latestSession && latestLesson ? (
        <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Clock className="w-3.5 h-3.5" />
              前回の続きから再開できます
            </div>
            <h2 className="text-base font-bold">{latestLesson.title}</h2>
            <p className="text-xs text-text-secondary">
              進捗: {latestSession.currentIndex + 1} / {buildLessonPlaylist(latestLesson).length}{' '}
              ・ 更新日時: {new Date(latestSession.updatedAt).toLocaleString('ja-JP')}
            </p>
          </div>
          <Link
            to={`/academy/lesson/${encodeURIComponent(latestLesson.lessonId)}`}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 shrink-0"
          >
            <Play className="w-4 h-4" />
            途中から再開する
          </Link>
        </section>
      ) : recommendedLesson ? (
        <section className="rounded-xl border border-border-subtle bg-bg-secondary p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-accent">おすすめの次のレッスン</div>
            <h2 className="text-base font-bold">{recommendedLesson.title}</h2>
            <p className="text-xs text-text-muted">{recommendedLesson.description}</p>
          </div>
          <Link
            to={`/academy/lesson/${encodeURIComponent(recommendedLesson.lessonId)}`}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2.5 text-xs font-bold text-slate-950 shrink-0"
          >
            <Play className="w-4 h-4" />
            このレッスンを開く
          </Link>
        </section>
      ) : null}

      {/* 保存済み棋譜（最近の棋譜） */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Database className="h-4 w-4 text-accent" />
            保存済みの棋譜（IndexedDB）
          </h2>
          <Link
            to="/board-lab"
            className="text-xs font-medium text-accent hover:underline"
          >
            ボードラボで管理 →
          </Link>
        </div>

        {recentGames.length === 0 ? (
          <p className="text-sm text-text-muted py-2">
            まだ保存された棋譜はありません。「ボードラボ」で対局または PGN を読み込んで保存すると、ここに表示されます。
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle">
            {recentGames.map((g) => (
              <li key={g.gameId} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{g.title}</div>
                  <div className="text-xs text-text-muted">
                    {g.whiteName} vs {g.blackName} ・ 結果: {g.result} ・{' '}
                    {new Date(g.playedAt).toLocaleString('ja-JP')}
                  </div>
                </div>
                <Link
                  to={`/board-lab?gameId=${encodeURIComponent(g.gameId)}`}
                  className="shrink-0 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-3 py-1.5 text-xs font-medium"
                >
                  盤面で開く
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 開発ロードマップ一覧 */}
      <section className="space-y-3">
        <h2 className="text-base font-bold">カリキュラム・機能ロードマップ</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              to: '/academy',
              icon: BookOpen,
              title: 'チェスアカデミー（Phase 2 稼働中）',
              desc: 'Type A〜H の多様な問題形式・解説デモ・途中再開対応のサンプル教材を学習可能。',
              active: true,
            },
            {
              to: '/board-lab',
              icon: FlaskConical,
              title: 'ボードラボ（Phase 1 稼働中）',
              desc: '通常対局、FEN/PGN 読み込み、引き分け申請判定、非破壊検討ブランチ、盤面モード検証。',
              active: true,
            },
            {
              to: '/openings',
              icon: Compass,
              title: 'オープニング（Phase 4 予定）',
              desc: '分岐ツリー・暗記/トラップ/定跡外対応モードとマイレパートリー管理。',
              active: false,
            },
            {
              to: '/puzzles',
              icon: Puzzle,
              title: '問題演習（Phase 5 予定）',
              desc: '詰めチェス・戦術・戦略問題を回数無制限で演習。',
              active: false,
            },
            {
              to: '/review',
              icon: RefreshCw,
              title: '復習 SRS（Phase 5 予定）',
              desc: '間隔反復学習により学習済み知識の定着をサポート。',
              active: false,
            },
            {
              to: '/play',
              icon: Cpu,
              title: 'COM対戦 & 局後検討（Phase 6〜7 予定）',
              desc: '端末内 Stockfish WASM による無制限対戦と棋譜解析。',
              active: false,
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.to}
                to={card.to}
                className={`rounded-xl border p-4 transition-colors ${
                  card.active
                    ? 'border-accent/40 bg-bg-secondary hover:border-accent'
                    : 'border-border-subtle bg-bg-secondary/60 hover:bg-bg-secondary'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-sm mb-1.5">
                  <Icon className={`h-4 w-4 ${card.active ? 'text-accent' : 'text-text-muted'}`} />
                  <span>{card.title}</span>
                </div>
                <p className="text-xs text-text-muted leading-relaxed">{card.desc}</p>
              </Link>
            );
          })}
        </div>

        <div className="rounded-lg border border-border-subtle bg-bg-secondary/60 p-3 text-xs text-text-muted flex items-center gap-2">
          <SearchCheck className="h-4 w-4 shrink-0 text-text-muted" />
          <span>
            バックアップ・テーマ・盤面カラー・駒デザインの設定は「記録・設定」メニューから行えます。
          </span>
        </div>
      </section>
    </div>
  );
};
