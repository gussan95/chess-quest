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
} from 'lucide-react';
import {
  buildAcademyProgressSnapshot,
  resolveAcademyCategories,
  resolveRecommendedActions,
  type AcademyOverviewStats,
  type RecommendedActions,
} from '@/engine/academy/curriculumService';
import { db } from '@/storage/database/db';
import type { GameRecord } from '@/storage/database/types';
import { listGames } from '@/storage/repositories/gamesRepository';
import { listActiveLessonSessions } from '@/storage/repositories/lessonSessionRepository';
import { listMasteryAssessments } from '@/storage/repositories/masteryAssessmentRepository';
import { listAllLessonProgress } from '@/storage/repositories/progressRepository';
import { listReviewQueueItems } from '@/storage/repositories/reviewQueueRepository';

export const HomePage: React.FC = () => {
  const [recentGames, setRecentGames] = useState<GameRecord[]>([]);
  const [overview, setOverview] = useState<AcademyOverviewStats | null>(null);
  const [actions, setActions] = useState<RecommendedActions | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    void Promise.all([
      listGames(db),
      listActiveLessonSessions(db),
      listAllLessonProgress(db),
      listReviewQueueItems(db),
      listMasteryAssessments(db),
    ]).then(([games, sessions, progress, reviews, assessments]) => {
      const snap = buildAcademyProgressSnapshot(progress, sessions, reviews, assessments);
      setRecentGames(games.slice(0, 3));
      setOverview(resolveAcademyCategories(snap).overview);
      setActions(resolveRecommendedActions(snap));
      setIsLoaded(true);
    });
  }, []);

  const completedCount = overview?.completedCount ?? 0;
  const masteredCount = overview?.masteredCount ?? 0;
  const publishedCount = overview?.publishedLessonCount ?? 0;

  const latestSession = actions?.resumeSession?.session ?? null;
  const latestLesson = actions?.resumeSession?.metadata ?? null;
  const recommendedLesson = actions?.recommendedLesson?.metadata ?? null;
  const reviewLesson = !recommendedLesson ? (actions?.reviewLessons[0]?.metadata ?? null) : null;

  return (
    <div className="h-full flex flex-col justify-between gap-3">
      {/* 1. コンパクトヒーローバー */}
      <section className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                <CheckCircle2 className="h-3 w-3" />
                Phase 3 稼働中
              </span>
              <span className="text-xs text-text-muted">
                受講: <strong className="text-text-primary">{completedCount} / {publishedCount}</strong>
                {' '}・ 習得: <strong className="text-emerald-300">{masteredCount}</strong>
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">
              Chess Quest — 体験型チェス学習
            </h1>
            <p className="text-xs text-text-secondary line-clamp-1 sm:line-clamp-none">
              駒を動かしながら戦術・戦略・定跡を体系的に習得できます。
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/academy"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs sm:text-sm font-bold text-slate-950 transition-colors"
            >
              <BookOpen className="h-4 w-4" />
              学習を始める
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/board-lab"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-3 py-2 text-xs sm:text-sm font-semibold transition-colors"
            >
              <FlaskConical className="h-4 w-4" />
              ボードラボ
            </Link>
          </div>
        </div>
      </section>

      {/* 2. 中段 2カラム（前回の続き / おすすめ ＋ 最近の棋譜） */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 flex-1 min-h-0">
        {!isLoaded ? (
          <section className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 sm:p-4 flex items-center justify-center">
            <span className="text-xs text-text-muted">学習状況を読み込んでいます...</span>
          </section>
        ) : latestSession && latestLesson ? (
          <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 sm:p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Clock className="w-3.5 h-3.5" />
                前回の続きから再開できます
              </div>
              <h2 className="text-base font-bold">{latestLesson.title}</h2>
              <p className="text-xs text-text-secondary">
                進捗: {latestSession.currentIndex + 1} /{' '}
                {latestSession.drawnQuestionIds
                  ? latestSession.drawnQuestionIds.length + latestLesson.stepCount
                  : latestLesson.playlistCount}{' '}
                ・ {new Date(latestSession.updatedAt).toLocaleString('ja-JP')}
              </p>
            </div>
            <Link
              to={`/academy/lesson/${encodeURIComponent(latestLesson.lessonId)}`}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2 text-xs font-bold text-slate-950 w-full sm:w-fit"
            >
              <Play className="w-3.5 h-3.5" />
              途中から再開する
            </Link>
          </section>
        ) : recommendedLesson ? (
          <section className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 sm:p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-accent">おすすめの次のレッスン</div>
              <h2 className="text-base font-bold">{recommendedLesson.title}</h2>
              <p className="text-xs text-text-muted line-clamp-2">{recommendedLesson.description}</p>
            </div>
            <Link
              to={`/academy/lesson/${encodeURIComponent(recommendedLesson.lessonId)}`}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-bold text-slate-950 w-full sm:w-fit"
            >
              <Play className="w-3.5 h-3.5" />
              このレッスンを開く
            </Link>
          </section>
        ) : reviewLesson ? (
          <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 sm:p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <RefreshCw className="w-3.5 h-3.5" />
                弱点の復習おすすめ
              </div>
              <h2 className="text-base font-bold">{reviewLesson.title}</h2>
              <p className="text-xs text-text-muted line-clamp-2">{reviewLesson.description}</p>
            </div>
            <Link
              to={`/academy/lesson/${encodeURIComponent(reviewLesson.lessonId)}`}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2 text-xs font-bold text-slate-950 w-full sm:w-fit"
            >
              <Play className="w-3.5 h-3.5" />
              復習する
            </Link>
          </section>
        ) : (
          <section className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 sm:p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                すべてのレッスンを学習済みです！
              </div>
              <p className="text-xs text-text-secondary leading-relaxed">
                収録中の全レッスンを完了しました。ボードラボで自由検討を行うか、アカデミーから内容を振り返れます。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                to="/academy"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-3.5 py-2 text-xs font-semibold text-text-primary"
              >
                <BookOpen className="w-3.5 h-3.5" />
                アカデミー一覧
              </Link>
              <Link
                to="/board-lab"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3.5 py-2 text-xs font-bold text-slate-950"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                ボードラボへ
              </Link>
            </div>
          </section>
        )}

        <section className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 sm:p-4 flex flex-col justify-between gap-2 min-h-0">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <Database className="h-4 w-4 text-accent" />
              保存済みの棋譜
            </h2>
            <Link to="/board-lab" className="text-xs font-medium text-accent hover:underline">
              ボードラボへ →
            </Link>
          </div>

          {recentGames.length === 0 ? (
            <p className="text-xs text-text-muted my-auto">
              保存された棋譜はまだありません。「ボードラボ」で対局や PGN を保存できます。
            </p>
          ) : (
            <ul className="divide-y divide-border-subtle overflow-y-auto">
              {recentGames.map((g) => (
                <li key={g.gameId} className="py-1.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{g.title}</div>
                    <div className="text-[11px] text-text-muted truncate">
                      {g.result} ・ {new Date(g.playedAt).toLocaleDateString('ja-JP')}
                    </div>
                  </div>
                  <Link
                    to={`/board-lab?gameId=${encodeURIComponent(g.gameId)}`}
                    className="shrink-0 rounded border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-[11px] font-medium"
                  >
                    開く
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* 3. 下段コンパクト機能タイル */}
      <section className="shrink-0 grid grid-cols-3 sm:grid-cols-6 gap-2">
        {[
          { to: '/academy', icon: BookOpen, label: 'アカデミー', status: '稼働中', active: true },
          { to: '/board-lab', icon: FlaskConical, label: 'ボードラボ', status: '稼働中', active: true },
          { to: '/openings', icon: Compass, label: '定跡', status: 'P4予定', active: false },
          { to: '/puzzles', icon: Puzzle, label: '問題演習', status: 'P5予定', active: false },
          { to: '/review', icon: RefreshCw, label: '復習SRS', status: 'P5予定', active: false },
          { to: '/play', icon: Cpu, label: 'COM対戦', status: 'P6予定', active: false },
        ].map((tile) => {
          const Icon = tile.icon;
          return (
            <Link
              key={tile.to}
              to={tile.to}
              className={`rounded-lg border px-2.5 py-2 flex flex-col gap-0.5 transition-colors ${
                tile.active
                  ? 'border-accent/40 bg-bg-secondary hover:border-accent'
                  : 'border-border-subtle bg-bg-secondary/50 hover:bg-bg-secondary'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`h-3.5 w-3.5 ${tile.active ? 'text-accent' : 'text-text-muted'}`} />
                <span
                  className={`text-[10px] font-semibold ${
                    tile.active ? 'text-accent' : 'text-text-muted'
                  }`}
                >
                  {tile.status}
                </span>
              </div>
              <div className="text-xs font-semibold truncate">{tile.label}</div>
            </Link>
          );
        })}
      </section>
    </div>
  );
};
