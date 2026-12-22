import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  Lock,
  Play,
  RefreshCw,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { getLessonMetadataById, getSkillTagLabel } from '@/data/lessonRepository';
import {
  buildAcademyProgressSnapshot,
  DIFFICULTY_LEVEL_LABELS,
  findCategoryById,
  findCourseById,
  type ResolvedCourse,
} from '@/engine/academy/curriculumService';
import { db } from '@/storage/database/db';
import {
  forceCloseActiveLessonSession,
  listActiveLessonSessions,
} from '@/storage/repositories/lessonSessionRepository';
import { listMasteryAssessments } from '@/storage/repositories/masteryAssessmentRepository';
import {
  listAllLessonProgress,
  markLessonManualSkip,
} from '@/storage/repositories/progressRepository';
import {
  clearLessonReview,
  listReviewQueueItems,
} from '@/storage/repositories/reviewQueueRepository';

export const CoursePage: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const [resolved, setResolved] = useState<ResolvedCourse | null>(null);
  const [childCourses, setChildCourses] = useState<ResolvedCourse[]>([]);
  const [loaded, setLoaded] = useState(false);

  const loadData = useCallback(async () => {
    if (!courseId) return;
    const [progressList, sessions, reviews, assessments] = await Promise.all([
      listAllLessonProgress(db),
      listActiveLessonSessions(db),
      listReviewQueueItems(db),
      listMasteryAssessments(db),
    ]);
    const snap = buildAcademyProgressSnapshot(progressList, sessions, reviews, assessments);
    const found = findCourseById(courseId, snap) ?? null;
    setResolved(found);
    if (found) {
      const cat = findCategoryById(found.category.categoryId, snap);
      setChildCourses(
        (cat?.courses ?? []).filter((c) => c.course.parentCourseId === found.course.courseId),
      );
    } else {
      setChildCourses([]);
    }
    setLoaded(true);
  }, [courseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleManualSkip = async (lessonId: string, contentVersion: number) => {
    await forceCloseActiveLessonSession(lessonId, db);
    await clearLessonReview(lessonId, db);
    await markLessonManualSkip(lessonId, contentVersion, db);
    await loadData();
  };

  if (!loaded) {
    return (
      <div className="py-12 text-center text-sm text-text-muted">コースを読み込んでいます...</div>
    );
  }

  if (!resolved) {
    return (
      <div className="max-w-lg rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-3">
        <h1 className="text-lg font-bold">コースが見つかりません</h1>
        <Link
          to="/academy"
          className="inline-block rounded-lg bg-accent px-4 py-2 text-xs font-bold text-slate-950"
        >
          アカデミートップへ戻る
        </Link>
      </div>
    );
  }

  const { category, course, lessons, stats } = resolved;
  const assessmentLessonId = course.masteryAssessmentLessonId;
  const assessmentMeta = assessmentLessonId ? getLessonMetadataById(assessmentLessonId) : undefined;

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="shrink-0 space-y-1.5">
        <nav className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
          <Link to="/academy" className="inline-flex items-center gap-1 hover:text-accent">
            <ArrowLeft className="w-3.5 h-3.5" />
            アカデミー
          </Link>
          <span>/</span>
          <Link
            to={`/academy/category/${encodeURIComponent(category.categoryId)}`}
            className="hover:text-accent"
          >
            {category.title}
          </Link>
          <span>/</span>
          <span className="text-text-primary font-medium">{course.title}</span>
        </nav>

        <div className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-bg-elevated px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                  Lv.{course.difficultyRange[0]}〜{course.difficultyRange[1]}
                </span>
                {stats.courseMastered && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <Award className="w-3 h-3" />
                    コース習得確認済み
                  </span>
                )}
              </div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight">{course.title}</h1>
              <p className="text-xs text-text-secondary leading-relaxed">{course.description}</p>
            </div>
            <div className="text-left sm:text-right text-xs shrink-0 space-y-0.5">
              <div className="text-text-muted">
                公開教材 <strong className="text-text-primary">{stats.publishedLessonCount}</strong> 本
              </div>
              <div className="text-accent font-semibold">
                受講 {stats.completedCount}/{stats.publishedLessonCount} ({stats.completionPercent}%)
              </div>
              <div className="text-emerald-300 font-semibold">
                習得確認 {stats.masteredCount}/{stats.publishedLessonCount} ({stats.masteryPercent}%)
              </div>
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-bg-elevated overflow-hidden flex">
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

          {assessmentMeta && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3">
              <div className="space-y-0.5 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  総合習得確認テスト（飛び級受験可）
                </div>
                <p className="text-[11px] text-text-secondary leading-relaxed">
                  ヒント・解答表示なしの未見問題中心テスト（{assessmentMeta.assessmentDrawCount ?? 8}問出題 / プール{assessmentMeta.questionCount}問・{assessmentMeta.assessmentPassThresholdPercent ?? 80}%以上＋必須目標クリアで認定）。
                  {stats.bestAssessmentScore !== null && (
                    <span className="ml-1 font-semibold text-text-primary">
                      最高スコア: {stats.bestAssessmentScore}%
                    </span>
                  )}
                  {stats.bestAssessmentScore === null &&
                    stats.latestAssessment?.evaluationStatus === 'invalidated' && (
                      <span className="ml-1 inline-flex items-center rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                        旧受験は問題修正により評価対象外
                      </span>
                    )}
                </p>
              </div>
              <Link
                to={`/academy/lesson/${encodeURIComponent(assessmentMeta.lessonId)}`}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950"
              >
                <Play className="w-3.5 h-3.5" />
                {stats.courseMastered ? '別問題で再挑戦' : '確認テストを受ける'}
              </Link>
            </div>
          )}

          {childCourses.length > 0 && (
            <div className="space-y-2 pt-0.5">
              {childCourses.map((child) => (
                <div
                  key={child.course.courseId}
                  data-testid={`child-course-card-${child.course.courseId}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 p-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-sky-300">
                      <span>発展コース: {child.course.title}</span>
                      <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-text-secondary">
                        Lv.{child.course.difficultyRange[0]}〜{child.course.difficultyRange[1]}
                      </span>
                      {child.stats.courseMastered && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          <Award className="w-3 h-3" />
                          習得確認済み
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-text-secondary leading-relaxed">
                      基礎コースの習得認定とは独立して管理されます（受講 {child.stats.completedCount}/
                      {child.stats.publishedLessonCount}・習得確認 {child.stats.masteredCount}/
                      {child.stats.publishedLessonCount}）。
                    </p>
                  </div>
                  <Link
                    to={`/academy/course/${encodeURIComponent(child.course.courseId)}`}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 px-3.5 py-2 text-xs font-bold text-slate-950"
                  >
                    発展コースへ進む
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* レッスン一覧（推奨学習順） */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pb-2">
        {lessons.map((rl) => {
          const { entry, metadata, state, isAvailable, orderNumber } = rl;

          if (!isAvailable || !metadata || !state) {
            return (
              <article
                key={entry.lessonId}
                className="rounded-xl border border-border-subtle/60 bg-bg-secondary/50 p-3.5 opacity-75 flex items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px] text-text-muted">
                    <span className="font-mono">#{orderNumber}</span>
                    {entry.difficultyLevel && (
                      <span className="rounded bg-bg-elevated px-1.5 py-0.5">
                        {DIFFICULTY_LEVEL_LABELS[entry.difficultyLevel]}
                      </span>
                    )}
                    <span className="rounded-full bg-bg-elevated px-2 py-0.5 font-semibold">
                      準備中
                    </span>
                  </div>
                  <h2 className="text-sm font-bold text-text-secondary">
                    {entry.placeholderTitle ?? entry.lessonId}
                  </h2>
                  {entry.placeholderDescription && (
                    <p className="text-xs text-text-muted">{entry.placeholderDescription}</p>
                  )}
                </div>
                <Lock className="w-4 h-4 text-text-muted shrink-0" />
              </article>
            );
          }

          const prereqLabels = metadata.prerequisites.map(
            (pid) => getLessonMetadataById(pid)?.title ?? pid,
          );
          const isAssessment = metadata.lessonKind === 'mastery_assessment';

          return (
            <article
              key={metadata.lessonId}
              className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isAssessment
                  ? 'border-amber-500/40 bg-amber-500/5'
                  : state.status === 'review_due'
                    ? 'border-amber-500/40 bg-bg-secondary'
                    : 'border-border-subtle bg-bg-secondary'
              }`}
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="font-mono font-semibold text-text-muted">
                    Lesson {orderNumber}
                  </span>
                  <span className="rounded bg-bg-elevated px-1.5 py-0.5 font-medium text-text-secondary">
                    {DIFFICULTY_LEVEL_LABELS[metadata.difficultyLevel]}
                  </span>

                  {state.status === 'in_progress' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
                      <Clock className="w-3 h-3" />
                      学習中
                    </span>
                  )}
                  {state.status === 'review_due' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-300">
                      <RefreshCw className="w-3 h-3" />
                      要復習
                    </span>
                  )}
                  {state.status === 'mastered' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300">
                      <Award className="w-3 h-3" />
                      習得確認済み
                      {state.completionMethod === 'test-skip' ? '（飛び級）' : ''}
                    </span>
                  )}
                  {state.status === 'completed' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-300">
                      <CheckCircle2 className="w-3 h-3" />
                      {state.completionMethod === 'manual-skip'
                        ? '受講完了（手動スキップ）'
                        : '受講完了'}
                    </span>
                  )}
                  {state.status === 'unstarted' && (
                    <span className="rounded-full bg-bg-elevated px-2 py-0.5 text-text-muted">
                      未学習
                    </span>
                  )}
                  {state.hasContentUpdate && (
                    <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-300">
                      教材更新あり
                    </span>
                  )}
                </div>

                <h2 className="text-sm sm:text-base font-bold leading-snug">{metadata.title}</h2>
                <p className="text-xs text-text-secondary leading-relaxed">
                  {metadata.description}
                </p>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-text-muted">
                  <span>
                    {isAssessment
                      ? `確認テスト（プール${metadata.questionCount}問中 ${metadata.assessmentDrawCount ?? 8}問）`
                      : `解説 ${metadata.stepCount}・問題 ${metadata.questionCount}`}
                  </span>
                  {!isAssessment && (metadata.reviewOnlyQuestionCount ?? 0) > 0 && (
                    <span className="text-text-muted/80">
                      反復用 {metadata.reviewOnlyQuestionCount} 問
                    </span>
                  )}
                  {prereqLabels.length > 0 && (
                    <span>推奨前提: {prereqLabels.join('、')}</span>
                  )}
                </div>

                {metadata.objectives.length > 0 && (
                  <p className="text-[11px] text-text-muted line-clamp-1">
                    目標: {metadata.objectives[0]}
                  </p>
                )}

                {!metadata.hideThemeLabel &&
                  course.courseId !== 'course-tactics-mixed' &&
                  metadata.skillTags.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {metadata.skillTags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-bg-primary px-1.5 py-0.5 text-[10px] text-text-muted"
                      >
                        {getSkillTagLabel(tag)}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex sm:flex-col items-stretch sm:items-end gap-1.5 shrink-0 sm:min-w-[140px]">
                <Link
                  to={`/academy/lesson/${encodeURIComponent(metadata.lessonId)}`}
                  className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                    state.status === 'review_due' || isAssessment
                      ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                      : state.status === 'mastered' || state.status === 'completed'
                        ? 'border border-border-subtle bg-bg-elevated hover:bg-border-subtle text-text-primary font-semibold'
                        : 'bg-accent hover:bg-accent-hover text-slate-950'
                  }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  {state.hasActiveSession
                    ? '続きから再開'
                    : state.status === 'review_due'
                      ? '復習する'
                      : state.status === 'mastered' || state.status === 'completed'
                        ? isAssessment
                          ? '別問題で再受験'
                          : '再確認する'
                        : isAssessment
                          ? 'テスト開始'
                          : '学習を始める'}
                </Link>

                {!isAssessment &&
                  state.status === 'unstarted' && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleManualSkip(metadata.lessonId, metadata.contentVersion)
                      }
                      title="手動スキップ（習熟度100%・習得確認済みにはなりません）"
                      className="inline-flex items-center justify-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1.5 text-[11px] text-text-secondary cursor-pointer"
                    >
                      <SkipForward className="w-3 h-3" />
                      手動スキップ
                    </button>
                  )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
