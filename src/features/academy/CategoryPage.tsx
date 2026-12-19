import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Award, BookOpen, Clock, Lock } from 'lucide-react';
import {
  buildAcademyProgressSnapshot,
  DIFFICULTY_LEVEL_LABELS,
  findCategoryById,
  type ResolvedCategory,
} from '@/engine/academy/curriculumService';
import { db } from '@/storage/database/db';
import { listActiveLessonSessions } from '@/storage/repositories/lessonSessionRepository';
import { listMasteryAssessments } from '@/storage/repositories/masteryAssessmentRepository';
import { listAllLessonProgress } from '@/storage/repositories/progressRepository';
import { listReviewQueueItems } from '@/storage/repositories/reviewQueueRepository';

const COURSE_STATUS_BADGE = {
  published: { label: '公開中', cls: 'bg-accent/15 text-accent' },
  beta: { label: '一部公開', cls: 'bg-sky-500/15 text-sky-300' },
  coming_soon: { label: '準備中', cls: 'bg-bg-elevated text-text-muted' },
} as const;

export const CategoryPage: React.FC = () => {
  const { categoryId } = useParams<{ categoryId: string }>();
  const [resolved, setResolved] = useState<ResolvedCategory | null>(null);
  const [loaded, setLoaded] = useState(false);

  const loadData = useCallback(async () => {
    if (!categoryId) return;
    const [progressList, sessions, reviews, assessments] = await Promise.all([
      listAllLessonProgress(db),
      listActiveLessonSessions(db),
      listReviewQueueItems(db),
      listMasteryAssessments(db),
    ]);
    const snap = buildAcademyProgressSnapshot(progressList, sessions, reviews, assessments);
    setResolved(findCategoryById(categoryId, snap) ?? null);
    setLoaded(true);
  }, [categoryId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!loaded) {
    return (
      <div className="py-12 text-center text-sm text-text-muted">コース情報を読み込んでいます...</div>
    );
  }

  if (!resolved) {
    return (
      <div className="max-w-lg rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-3">
        <h1 className="text-lg font-bold">ジャンルが見つかりません</h1>
        <Link
          to="/academy"
          className="inline-block rounded-lg bg-accent px-4 py-2 text-xs font-bold text-slate-950"
        >
          アカデミートップへ戻る
        </Link>
      </div>
    );
  }

  const { category, courses, stats } = resolved;

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="shrink-0 space-y-1.5">
        <nav className="flex items-center gap-1.5 text-xs text-text-muted">
          <Link to="/academy" className="inline-flex items-center gap-1 hover:text-accent">
            <ArrowLeft className="w-3.5 h-3.5" />
            アカデミー
          </Link>
          <span>/</span>
          <span className="text-text-primary font-medium">{category.title}</span>
        </nav>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight">{category.title}</h1>
            <p className="text-xs text-text-secondary">{category.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-full bg-bg-secondary border border-border-subtle px-2.5 py-0.5 text-text-secondary">
              公開教材: <strong className="text-text-primary">{stats.publishedLessonCount}</strong>
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-emerald-300 font-semibold">
              受講 {stats.completedCount} / 習得 {stats.masteredCount}
            </span>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto grid gap-3 sm:grid-cols-2 lg:grid-cols-3 content-start pb-2">
        {courses.map((rc) => {
          const { course, stats: cStats } = rc;
          const isComingSoon = course.status === 'coming_soon' || cStats.publishedLessonCount === 0;
          const badge = COURSE_STATUS_BADGE[course.status];
          const [minLv, maxLv] = course.difficultyRange;
          const lvLabel =
            minLv === maxLv
              ? DIFFICULTY_LEVEL_LABELS[minLv]
              : `Lv.${minLv}〜${maxLv}`;

          const cardContent = (
            <div className="h-full flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-bg-elevated px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                    {lvLabel}
                  </span>
                  <div className="flex items-center gap-1">
                    {cStats.courseMastered && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        <Award className="w-3 h-3" />
                        習得確認済み
                      </span>
                    )}
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                </div>

                <h2 className="text-sm sm:text-base font-bold leading-snug">{course.title}</h2>
                <p className="text-xs text-text-secondary leading-relaxed line-clamp-3">
                  {course.description}
                </p>
              </div>

              <div className="space-y-2 pt-2 border-t border-border-subtle">
                {!isComingSoon ? (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-text-muted">
                      <span className="inline-flex items-center gap-1">
                        <BookOpen className="w-3 h-3" />
                        {cStats.publishedLessonCount} レッスン
                        {cStats.comingSoonLessonCount > 0 && ` (+準備中${cStats.comingSoonLessonCount})`}
                      </span>
                      <span>
                        受講 {cStats.completionPercent}% / 習得 {cStats.masteryPercent}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-bg-elevated overflow-hidden flex">
                      <div
                        className="h-full bg-emerald-400 transition-all"
                        style={{ width: `${cStats.masteryPercent}%` }}
                      />
                      <div
                        className="h-full bg-accent/70 transition-all"
                        style={{
                          width: `${Math.max(0, cStats.completionPercent - cStats.masteryPercent)}%`,
                        }}
                      />
                    </div>
                    <div className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                      コースを開く
                      <ArrowRight className="w-3.5 h-3.5" />
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between text-[11px] text-text-muted">
                    <span className="inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      教材制作予定
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      進捗集計対象外
                    </span>
                  </div>
                )}
              </div>
            </div>
          );

          return isComingSoon ? (
            <article
              key={course.courseId}
              className="rounded-xl border border-border-subtle/60 bg-bg-secondary/50 p-3.5 opacity-75"
            >
              {cardContent}
            </article>
          ) : (
            <Link
              key={course.courseId}
              to={`/academy/course/${encodeURIComponent(course.courseId)}`}
              className="rounded-xl border border-border-subtle bg-bg-secondary hover:border-accent/60 p-3.5 transition-colors"
            >
              {cardContent}
            </Link>
          );
        })}
      </div>
    </div>
  );
};
