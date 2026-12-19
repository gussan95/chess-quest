import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  Brain,
  CheckCircle2,
  Clock,
  Compass,
  Flag,
  GraduationCap,
  Layers,
  Play,
  RefreshCw,
  Shield,
  Swords,
} from 'lucide-react';
import {
  buildAcademyProgressSnapshot,
  DIFFICULTY_LEVEL_LABELS,
  resolveAcademyCategories,
  resolveRecommendedActions,
  type AcademyOverviewStats,
  type RecommendedActions,
  type ResolvedCategory,
} from '@/engine/academy/curriculumService';
import { db } from '@/storage/database/db';
import { listActiveLessonSessions } from '@/storage/repositories/lessonSessionRepository';
import { listMasteryAssessments } from '@/storage/repositories/masteryAssessmentRepository';
import { listAllLessonProgress } from '@/storage/repositories/progressRepository';
import { listReviewQueueItems } from '@/storage/repositories/reviewQueueRepository';

const CATEGORY_ICONS: Record<string, React.FC<{ className?: string }>> = {
  'graduation-cap': GraduationCap,
  swords: Swords,
  shield: Shield,
  compass: Compass,
  layers: Layers,
  flag: Flag,
  brain: Brain,
};

export const AcademyPage: React.FC = () => {
  const [categories, setCategories] = useState<ResolvedCategory[]>([]);
  const [overview, setOverview] = useState<AcademyOverviewStats | null>(null);
  const [actions, setActions] = useState<RecommendedActions | null>(null);
  const [loaded, setLoaded] = useState(false);

  const loadData = useCallback(async () => {
    const [progressList, sessions, reviewItems, assessments] = await Promise.all([
      listAllLessonProgress(db),
      listActiveLessonSessions(db),
      listReviewQueueItems(db),
      listMasteryAssessments(db),
    ]);
    const snap = buildAcademyProgressSnapshot(progressList, sessions, reviewItems, assessments);
    const resolved = resolveAcademyCategories(snap);
    setCategories(resolved.categories);
    setOverview(resolved.overview);
    setActions(resolveRecommendedActions(snap));
    setLoaded(true);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="shrink-0 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-accent" />
            チェスアカデミー
          </h1>
          <p className="text-xs text-text-muted">
            原理・戦術・防御・戦略を7ジャンルから体系的に学べます（準備中教材は進捗分母から除外）。
          </p>
        </div>

        {overview && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-full bg-accent/15 px-2.5 py-0.5 font-semibold text-accent">
              公開 {overview.publishedLessonCount} レッスン
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2.5 py-0.5 font-semibold text-sky-300">
              <CheckCircle2 className="w-3 h-3" />
              受講 {overview.completedCount}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-300">
              <Award className="w-3 h-3" />
              習得 {overview.masteredCount}
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pb-2">
        {/* 上段アクションカード（前回の続き・おすすめ・要復習） */}
        {loaded && actions && (
          <div className="grid gap-2.5 md:grid-cols-2">
            {actions.resumeSession ? (
              <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                    <Clock className="w-3.5 h-3.5" />
                    前回の学習の続き
                  </div>
                  <h2 className="text-sm font-bold">{actions.resumeSession.metadata.title}</h2>
                  <p className="text-[11px] text-text-secondary">
                    進捗: {actions.resumeSession.session.currentIndex + 1} /{' '}
                    {actions.resumeSession.session.drawnQuestionIds
                      ? actions.resumeSession.session.drawnQuestionIds.length +
                        actions.resumeSession.metadata.stepCount
                      : actions.resumeSession.metadata.playlistCount}
                    {actions.resumeSession.courseTitle
                      ? ` ・ ${actions.resumeSession.courseTitle}`
                      : ''}
                  </p>
                </div>
                <Link
                  to={`/academy/lesson/${encodeURIComponent(actions.resumeSession.metadata.lessonId)}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 px-3.5 py-1.5 text-xs font-bold text-slate-950 w-fit"
                >
                  <Play className="w-3.5 h-3.5" />
                  続きから再開する
                </Link>
              </section>
            ) : actions.recommendedLesson ? (
              <section className="rounded-xl border border-accent/35 bg-bg-secondary p-3.5 flex flex-col justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-semibold text-accent">
                    おすすめの次のレッスン
                  </div>
                  <h2 className="text-sm font-bold">{actions.recommendedLesson.metadata.title}</h2>
                  <p className="text-[11px] text-text-muted">
                    {DIFFICULTY_LEVEL_LABELS[actions.recommendedLesson.metadata.difficultyLevel]}
                    {actions.recommendedLesson.courseTitle
                      ? ` ・ ${actions.recommendedLesson.courseTitle}`
                      : ''}
                  </p>
                </div>
                <Link
                  to={`/academy/lesson/${encodeURIComponent(actions.recommendedLesson.metadata.lessonId)}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3.5 py-1.5 text-xs font-bold text-slate-950 w-fit"
                >
                  <Play className="w-3.5 h-3.5" />
                  学習を始める
                </Link>
              </section>
            ) : (
              <section className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 flex items-center gap-2 text-xs text-emerald-200">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                公開中のすべてのレッスンを受講済みです！
              </section>
            )}

            {actions.reviewLessons.length > 0 ? (
              <section className="rounded-xl border border-amber-500/40 bg-bg-secondary p-3.5 flex flex-col justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                    <RefreshCw className="w-3.5 h-3.5" />
                    復習対象（{actions.reviewLessons.length}件）
                  </div>
                  <h2 className="text-sm font-bold">{actions.reviewLessons[0].metadata.title}</h2>
                  <p className="text-[11px] text-text-muted">
                    確認テストや実戦問題で見逃しが検出されたテーマです。
                  </p>
                </div>
                <Link
                  to={`/academy/lesson/${encodeURIComponent(actions.reviewLessons[0].metadata.lessonId)}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 px-3.5 py-1.5 text-xs font-bold text-slate-950 w-fit"
                >
                  <Play className="w-3.5 h-3.5" />
                  復習する
                </Link>
              </section>
            ) : (
              <section className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 flex flex-col justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-[11px] font-semibold text-text-secondary">
                    まずは正式コースから
                  </div>
                  <h2 className="text-sm font-bold">フォーク習得コース（全11レッスン）</h2>
                  <p className="text-[11px] text-text-muted">
                    攻撃・成立条件・準備・誘導・予測・防御・実戦応用・確認テストまで完結。
                  </p>
                </div>
                <Link
                  to="/academy/course/course-tactics-fork"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline w-fit"
                >
                  フォークコースを開く
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </section>
            )}
          </div>
        )}

        {/* 7ジャンル一覧 */}
        <section className="space-y-2">
          <h2 className="text-xs font-bold text-text-secondary">ジャンル一覧</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((rc) => {
              const { category, stats } = rc;
              const Icon = CATEGORY_ICONS[category.icon ?? ''] ?? BookOpen;
              const hasPublished = stats.publishedLessonCount > 0;

              return (
                <Link
                  key={category.categoryId}
                  to={`/academy/category/${encodeURIComponent(category.categoryId)}`}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                    hasPublished
                      ? 'border-border-subtle bg-bg-secondary hover:border-accent/60'
                      : 'border-border-subtle/60 bg-bg-secondary/50 hover:bg-bg-secondary/80'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                            hasPublished
                              ? 'bg-accent/15 text-accent'
                              : 'bg-bg-elevated text-text-muted'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <h3 className="text-sm sm:text-base font-bold">{category.title}</h3>
                      </div>

                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          hasPublished
                            ? 'bg-accent/15 text-accent'
                            : 'bg-bg-elevated text-text-muted'
                        }`}
                      >
                        {hasPublished ? `${stats.publishedLessonCount}教材` : '準備中'}
                      </span>
                    </div>

                    <p className="text-xs text-text-secondary leading-relaxed line-clamp-2">
                      {category.description}
                    </p>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-border-subtle">
                    {hasPublished ? (
                      <>
                        <div className="flex items-center justify-between text-[11px] text-text-muted">
                          <span>
                            受講 {stats.completedCount}/{stats.publishedLessonCount} ・ 習得{' '}
                            {stats.masteredCount}/{stats.publishedLessonCount}
                          </span>
                          <span className="font-semibold text-accent">
                            {stats.completionPercent}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-bg-elevated overflow-hidden flex">
                          <div
                            className="h-full bg-emerald-400 transition-all"
                            style={{ width: `${stats.masteryPercent}%` }}
                          />
                          <div
                            className="h-full bg-accent/70 transition-all"
                            style={{
                              width: `${Math.max(0, stats.completionPercent - stats.masteryPercent)}%`,
                            }}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="text-[11px] text-text-muted flex items-center justify-between">
                        <span>予定コース {rc.courses.length} 本</span>
                        <span>ロードマップを見る →</span>
                      </div>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
