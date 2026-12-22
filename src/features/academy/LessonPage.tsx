import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { LessonPlayer } from '@/components/LessonPlayer/LessonPlayer';
import {
  getLessonMetadataById,
  hasLessonEntry,
  loadLessonById,
} from '@/data/lessonRepository';
import type { Lesson } from '@/data/schemas';
import {
  getCourseForLesson,
  getNextLessonMetadataInCourse,
} from '@/engine/academy/curriculumService';
import { selectAssessmentQuestions } from '@/engine/academy/masteryEvaluator';
import { db } from '@/storage/database/db';
import type { LessonSessionSnapshot } from '@/storage/database/types';
import {
  forceCloseActiveLessonSession,
  loadActiveLessonSession,
} from '@/storage/repositories/lessonSessionRepository';
import { getPreviouslySeenQuestionIds } from '@/storage/repositories/masteryAssessmentRepository';
import { markLessonManualSkip } from '@/storage/repositories/progressRepository';
import { clearLessonReview } from '@/storage/repositories/reviewQueueRepository';

type LoadStatus = 'loading' | 'ready' | 'error' | 'not-found';

export const LessonPage: React.FC = () => {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();

  const meta = useMemo(() => (lessonId ? getLessonMetadataById(lessonId) : undefined), [lessonId]);
  const courseCtx = useMemo(
    () => (lessonId ? getCourseForLesson(lessonId) : null),
    [lessonId],
  );
  const nextMeta = useMemo(
    () => (lessonId ? getNextLessonMetadataInCourse(lessonId) : null),
    [lessonId],
  );
  const backPath = courseCtx
    ? `/academy/course/${encodeURIComponent(courseCtx.course.courseId)}`
    : '/academy';

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadedState, setLoadedState] = useState<{
    lessonId: string;
    lesson: Lesson;
    snapshot: LessonSessionSnapshot | null;
    drawnQuestionIds?: string[];
    unseenQuestionIds?: string[];
    assessmentType?: 'formal' | 'review-check';
    insufficientUnseenReason?: string;
  } | null>(null);

  const requestIdRef = useRef(0);

  const loadLessonAndSession = useCallback(
    async (options: { forceFreshAssessment?: boolean; forceReload?: boolean } = {}) => {
      if (!lessonId) {
        setStatus('not-found');
        return;
      }

      if (!meta && !hasLessonEntry(lessonId)) {
        setStatus('not-found');
        setLoadedState(null);
        return;
      }

      const reqId = ++requestIdRef.current;
      setStatus('loading');
      setErrorMessage(null);

      try {
        const lesson = await loadLessonById(lessonId, { forceReload: options.forceReload });
        if (requestIdRef.current !== reqId) return;

        if (!lesson) {
          setStatus('not-found');
          setLoadedState(null);
          return;
        }

        const snap = options.forceFreshAssessment
          ? null
          : await loadActiveLessonSession(lessonId, db);
        if (requestIdRef.current !== reqId) return;

        let drawnQuestionIds: string[] | undefined;
        let unseenQuestionIds: string[] | undefined;
        let assessmentType: 'formal' | 'review-check' | undefined;
        let insufficientUnseenReason: string | undefined;

        if (lesson.lessonKind === 'mastery_assessment') {
          if (snap?.drawnQuestionIds && snap.drawnQuestionIds.length > 0) {
            drawnQuestionIds = snap.drawnQuestionIds;
            unseenQuestionIds = snap.unseenQuestionIds ?? [];
            assessmentType = snap.assessmentType ?? 'formal';
            insufficientUnseenReason = snap.insufficientUnseenReason;
          } else {
            // コース横断の全履歴を参照して実質的な未見判定を行う
            const seen = await getPreviouslySeenQuestionIds({}, db);
            if (requestIdRef.current !== reqId) return;
            const picked = selectAssessmentQuestions(lesson, seen);
            drawnQuestionIds = picked.drawnQuestionIds;
            unseenQuestionIds = picked.unseenQuestionIds;
            assessmentType = picked.assessmentType;
            insufficientUnseenReason = picked.insufficientReason;
          }
        }

        setLoadedState({
          lessonId,
          lesson,
          snapshot: snap,
          drawnQuestionIds,
          unseenQuestionIds,
          assessmentType,
          insufficientUnseenReason,
        });
        setStatus('ready');
      } catch (err) {
        if (requestIdRef.current !== reqId) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : '教材データの読み込みに失敗しました。通信状況を確認してください。',
        );
        setStatus('error');
      }
    },
    [lessonId, meta, courseCtx],
  );

  useEffect(() => {
    void loadLessonAndSession({ forceFreshAssessment: false, forceReload: false });
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadLessonAndSession]);

  if (status === 'not-found') {
    return (
      <div className="max-w-lg rounded-xl border border-border-subtle bg-bg-secondary p-6 space-y-3">
        <h1 className="text-lg font-bold">教材が見つかりません</h1>
        <p className="text-sm text-text-muted">
          指定された教材ID ({lessonId ?? '不明'}) は存在しません。
        </p>
        <Link
          to="/academy"
          className="inline-block rounded-lg bg-accent px-4 py-2 text-xs font-bold text-slate-950"
        >
          アカデミー一覧へ戻る
        </Link>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div
        data-testid="lesson-load-error"
        className="max-w-lg rounded-xl border border-rose-500/40 bg-bg-secondary p-6 space-y-4"
      >
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-rose-300">教材の読み込みに失敗しました</h1>
          {meta && <p className="text-xs font-semibold text-text-primary">{meta.title}</p>}
          <p className="text-xs text-text-secondary leading-relaxed">
            {errorMessage ?? '一時的な通信エラーまたはデータ読み込みエラーが発生しました。'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadLessonAndSession({ forceReload: true })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            再試行
          </button>
          <Link
            to={backPath}
            className="inline-flex items-center rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-4 py-2 text-xs font-semibold text-text-primary"
          >
            コースへ戻る
          </Link>
        </div>
      </div>
    );
  }

  if (status === 'loading' || !loadedState || loadedState.lessonId !== lessonId) {
    return (
      <div
        data-testid="lesson-loading"
        className="py-16 text-center space-y-2 text-sm text-text-muted"
      >
        <div className="inline-flex h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        {meta && <div className="text-xs font-bold text-text-primary">{meta.title}</div>}
        <p className="text-xs">教材と学習データを読み込んでいます...</p>
      </div>
    );
  }

  const { lesson } = loadedState;

  const handleManualSkipLesson = async () => {
    await forceCloseActiveLessonSession(lesson.lessonId, db);
    await clearLessonReview(lesson.lessonId, db);
    await markLessonManualSkip(lesson.lessonId, lesson.contentVersion, db);
    navigate(backPath);
  };

  const handleRetakeAssessment = async () => {
    await forceCloseActiveLessonSession(lesson.lessonId, db);
    await loadLessonAndSession({ forceFreshAssessment: true, forceReload: false });
  };

  return (
    <LessonPlayer
      key={`${lesson.lessonId}-${loadedState.drawnQuestionIds?.join(',') ?? 'std'}`}
      lesson={lesson}
      initialSnapshot={loadedState.snapshot}
      nextLesson={nextMeta}
      backPath={backPath}
      courseId={courseCtx?.course.courseId}
      assessmentDrawnQuestionIds={loadedState.drawnQuestionIds}
      assessmentUnseenQuestionIds={loadedState.unseenQuestionIds}
      assessmentType={loadedState.assessmentType}
      insufficientUnseenReason={loadedState.insufficientUnseenReason}
      onRetakeAssessment={
        lesson.lessonKind === 'mastery_assessment'
          ? () => void handleRetakeAssessment()
          : undefined
      }
      onManualSkipLesson={
        lesson.lessonKind === 'mastery_assessment' ? undefined : handleManualSkipLesson
      }
    />
  );
};
