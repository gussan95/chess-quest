import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  CalendarClock,
  FlaskConical,
  List,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { Lesson } from '@/data/schemas';
import type { LessonCompletionSummary } from '@/engine/lesson/lessonSession';

interface LessonSummaryProps {
  lesson: Lesson;
  summary: LessonCompletionSummary;
  nextReviewAt: string | null;
  nextLesson: { lessonId: string; title: string } | null;
  courseId?: string;
  assessmentLessonId?: string;
  onRestartLesson: () => void;
}

export const LessonSummary: React.FC<LessonSummaryProps> = ({
  lesson,
  summary,
  nextReviewAt,
  nextLesson,
  courseId,
  assessmentLessonId,
  onRestartLesson,
}) => {
  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-6">
      <div className="text-center space-y-2">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sky-500/20 text-sky-300">
          <Award className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold">受講完了！</h1>
        <p className="text-sm text-text-secondary">{lesson.title}</p>
        <p className="text-[11px] text-text-muted">
          通常レッスンの完了は「受講完了」として記録されます。「習得確認済み」の認定には総合習得確認テストの合格が必要です。
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">正解問題数</div>
          <div className="text-xl font-bold mt-1">
            {summary.correctCount} / {summary.totalQuestions}
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">初回正解率</div>
          <div className="text-xl font-bold mt-1">
            {summary.firstAttemptAccuracy !== null ? `${summary.firstAttemptAccuracy}%` : '-'}
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">ヒント使用</div>
          <div className="text-xl font-bold mt-1">{summary.totalHintsUsed}回</div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">習熟度</div>
          <div className="text-xl font-bold mt-1 text-accent">{summary.mastery}%</div>
        </div>
      </div>

      {nextReviewAt ? (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            誤答・見逃しがあったため復習対象に登録しました（目安:{' '}
            <strong className="text-text-primary">
              {new Date(nextReviewAt).toLocaleDateString('ja-JP')}
            </strong>
            ）
          </span>
        </div>
      ) : (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            受講完了として記録しました。今後の確認テストや実戦問題で見逃しがあった際に自動で復習提案されます。
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-2.5 pt-2">
        {nextLesson && (
          <Link
            to={`/academy/lesson/${encodeURIComponent(nextLesson.lessonId)}`}
            className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2.5 text-xs font-bold text-slate-950"
          >
            <span>次のレッスン: {nextLesson.title}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        )}

        {assessmentLessonId && assessmentLessonId !== nextLesson?.lessonId && (
          <Link
            to={`/academy/lesson/${encodeURIComponent(assessmentLessonId)}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950"
          >
            <Sparkles className="w-4 h-4" />
            習得確認テストへ
          </Link>
        )}

        <button
          type="button"
          onClick={onRestartLesson}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-2.5 text-xs font-semibold cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          もう一度解く
        </button>

        <Link
          to={`/board-lab?fen=${encodeURIComponent(lesson.steps[0].fen)}`}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-2.5 text-xs font-semibold"
        >
          <FlaskConical className="w-4 h-4" />
          ボードラボで自由検討
        </Link>

        <Link
          to={courseId ? `/academy/course/${encodeURIComponent(courseId)}` : '/academy'}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-2.5 text-xs font-semibold"
        >
          <List className="w-4 h-4" />
          {courseId ? 'コースへ戻る' : '一覧へ戻る'}
        </Link>
      </div>
    </div>
  );
};
