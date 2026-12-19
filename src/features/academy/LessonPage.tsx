import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LessonPlayer } from '@/components/LessonPlayer/LessonPlayer';
import { getLessonById } from '@/data/lessonRepository';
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

export const LessonPage: React.FC = () => {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();

  const lesson = useMemo(() => (lessonId ? getLessonById(lessonId) : undefined), [lessonId]);
  const courseCtx = useMemo(
    () => (lesson ? getCourseForLesson(lesson.lessonId) : null),
    [lesson],
  );
  const nextMeta = useMemo(
    () => (lesson ? getNextLessonMetadataInCourse(lesson.lessonId) : null),
    [lesson],
  );
  const nextLesson = useMemo(
    () => (nextMeta ? (getLessonById(nextMeta.lessonId) ?? null) : null),
    [nextMeta],
  );
  const backPath = courseCtx
    ? `/academy/course/${encodeURIComponent(courseCtx.course.courseId)}`
    : '/academy';

  const [loadedState, setLoadedState] = useState<{
    lessonId: string;
    snapshot: LessonSessionSnapshot | null;
    drawnQuestionIds?: string[];
    unseenQuestionIds?: string[];
  } | null>(null);

  const loadSession = useCallback(
    async (forceFreshAssessment = false) => {
      if (!lessonId || !lesson) return;
      const snap = forceFreshAssessment ? null : await loadActiveLessonSession(lessonId, db);

      let drawnQuestionIds: string[] | undefined;
      let unseenQuestionIds: string[] | undefined;

      if (lesson.lessonKind === 'mastery_assessment') {
        if (snap?.drawnQuestionIds && snap.drawnQuestionIds.length > 0) {
          drawnQuestionIds = snap.drawnQuestionIds;
          unseenQuestionIds = snap.unseenQuestionIds ?? [];
        } else {
          // 直近1回だけでなく全受験履歴・関連回答履歴から既出問題IDを取得
          const targetId = lesson.assessmentConfig?.targetCourseId ?? courseCtx?.course.courseId;
          const courseLessonIds = courseCtx
            ? courseCtx.course.lessons.map((l) => l.lessonId)
            : [lesson.lessonId];
          const seen = await getPreviouslySeenQuestionIds(
            { lessonIds: courseLessonIds, targetId },
            db,
          );
          const picked = selectAssessmentQuestions(lesson, seen);
          drawnQuestionIds = picked.drawnQuestionIds;
          unseenQuestionIds = picked.unseenQuestionIds;
        }
      }

      setLoadedState({
        lessonId,
        snapshot: snap,
        drawnQuestionIds,
        unseenQuestionIds,
      });
    },
    [lessonId, lesson, courseCtx],
  );

  useEffect(() => {
    void loadSession(false);
  }, [loadSession]);

  if (!lesson) {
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

  if (!loadedState || loadedState.lessonId !== lesson.lessonId) {
    return (
      <div className="py-12 text-center text-sm text-text-muted">
        学習データを読み込んでいます...
      </div>
    );
  }

  const handleManualSkipLesson = async () => {
    await forceCloseActiveLessonSession(lesson.lessonId, db);
    await clearLessonReview(lesson.lessonId, db);
    await markLessonManualSkip(lesson.lessonId, lesson.contentVersion, db);
    navigate(backPath);
  };

  const handleRetakeAssessment = async () => {
    await forceCloseActiveLessonSession(lesson.lessonId, db);
    await loadSession(true);
  };

  return (
    <LessonPlayer
      key={`${lesson.lessonId}-${loadedState.drawnQuestionIds?.join(',') ?? 'std'}`}
      lesson={lesson}
      initialSnapshot={loadedState.snapshot}
      nextLesson={nextLesson}
      backPath={backPath}
      courseId={courseCtx?.course.courseId}
      assessmentDrawnQuestionIds={loadedState.drawnQuestionIds}
      assessmentUnseenQuestionIds={loadedState.unseenQuestionIds}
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
