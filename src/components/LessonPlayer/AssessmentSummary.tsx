import React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Award, CheckCircle2, List, RotateCcw, XCircle } from 'lucide-react';
import { getLessonMetadataById, getSkillTagLabel } from '@/data/lessonRepository';
import type { Lesson } from '@/data/schemas';
import type { MasteryAssessmentRecord } from '@/storage/database/types';

interface AssessmentSummaryProps {
  lesson: Lesson;
  record: MasteryAssessmentRecord;
  recommendedReviewLessonIds: string[];
  courseId?: string;
  onRetakeAssessment: () => void;
}

export const AssessmentSummary: React.FC<AssessmentSummaryProps> = ({
  lesson,
  record,
  recommendedReviewLessonIds,
  courseId,
  onRetakeAssessment,
}) => {
  const passThreshold = lesson.assessmentConfig?.passThresholdPercent ?? 80;
  const unseenCount = record.unseenQuestionIds.length;
  const reusedCount = Math.max(0, record.totalQuestions - unseenCount);

  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-border-subtle bg-bg-secondary p-5 sm:p-6 space-y-5">
      <div className="text-center space-y-2">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${
            record.passed
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-amber-500/20 text-amber-300'
          }`}
        >
          {record.passed ? <Award className="h-6 w-6" /> : <AlertCircle className="h-6 w-6" />}
        </div>
        <h1 className="text-xl sm:text-2xl font-bold">
          {record.assessmentType === 'review-check'
            ? '復習確認 完了（正式な習得認定対象外）'
            : record.passed
              ? '習得確認テスト 合格！'
              : '今回は合格基準に届きませんでした'}
        </h1>
        {record.assessmentType === 'review-check' && (
          <div className="mx-auto inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-[11px] font-semibold text-sky-300">
            未見の独立問題が不足していたため、復習確認として記録しました（既存認定は保持）
          </div>
        )}
        {record.evaluationStatus === 'invalidated' && (
          <div className="mx-auto inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-[11px] font-semibold text-sky-300">
            旧版問題の修正により評価対象外（履歴は保持）
          </div>
        )}
        <p className="text-xs sm:text-sm text-text-secondary">
          {lesson.title}（合格基準: ヒント・解答表示なし 初回正答率 {passThreshold}% 以上＋必須目標クリア）
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">初回正答率</div>
          <div
            className={`text-xl font-bold mt-1 ${
              record.scorePercent >= passThreshold ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            {record.scorePercent}%
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">初回正解数</div>
          <div className="text-xl font-bold mt-1">
            {record.firstAttemptCorrectCount} / {record.totalQuestions}
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">未見問題数</div>
          <div className="text-xl font-bold mt-1">{unseenCount}問</div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-3 text-center">
          <div className="text-[11px] text-text-muted">既出（補完）</div>
          <div className="text-xl font-bold mt-1">{reusedCount}問</div>
        </div>
      </div>

      {record.objectiveResults.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-bold text-text-secondary">学習目標別の達成状況</h2>
          <ul className="space-y-1.5">
            {record.objectiveResults.map((obj) => (
              <li
                key={obj.objectiveId}
                className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-primary/40 px-3 py-2 text-xs"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {obj.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                  <span className="truncate">{obj.label}</span>
                  {obj.required && (
                    <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-muted shrink-0">
                      必須
                    </span>
                  )}
                </span>
                <span className="font-mono text-[11px] shrink-0 text-text-secondary">
                  {obj.total > 0 ? `${obj.correct}/${obj.total}` : '未出題'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {record.weakSkillTags.length > 0 && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2">
          <div className="text-xs font-bold text-amber-300">復習をおすすめする観点</div>
          <div className="flex flex-wrap gap-1.5">
            {record.weakSkillTags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-amber-500/30 bg-bg-secondary px-2.5 py-0.5 text-[11px] text-text-primary"
              >
                {getSkillTagLabel(tag)}
              </span>
            ))}
          </div>
          {recommendedReviewLessonIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {recommendedReviewLessonIds.map((lid) => {
                const meta = getLessonMetadataById(lid);
                return (
                  <Link
                    key={lid}
                    to={`/academy/lesson/${encodeURIComponent(lid)}`}
                    className="rounded-lg bg-amber-400 hover:bg-amber-300 px-3 py-1.5 text-[11px] font-bold text-slate-950"
                  >
                    {meta?.title ?? lid} を復習
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          onClick={onRetakeAssessment}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          別問題（未見優先）で再受験する
        </button>

        <Link
          to={courseId ? `/academy/course/${encodeURIComponent(courseId)}` : '/academy'}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-2.5 text-xs font-semibold"
        >
          <List className="w-4 h-4" />
          {courseId ? 'コース画面へ戻る' : 'アカデミーへ戻る'}
        </Link>
      </div>
    </div>
  );
};
