import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LessonPlayer } from '@/components/LessonPlayer/LessonPlayer';
import { getAllLessons, getLessonById } from '@/data/lessonRepository';
import { db } from '@/storage/database/db';
import type { LessonSessionSnapshot } from '@/storage/database/types';
import {
  closeLessonSession,
  loadActiveLessonSession,
} from '@/storage/repositories/lessonSessionRepository';
import { upsertLessonProgress } from '@/storage/repositories/progressRepository';
import { scheduleLessonReview } from '@/storage/repositories/reviewQueueRepository';

export const LessonPage: React.FC = () => {
  const { lessonId } = useParams<{ lessonId: string }>();
  const navigate = useNavigate();

  const lesson = lessonId ? getLessonById(lessonId) : undefined;
  const allLessons = getAllLessons();
  const nextLesson = lesson
    ? allLessons[allLessons.findIndex((l) => l.lessonId === lesson.lessonId) + 1] ?? null
    : null;

  const [loadedState, setLoadedState] = useState<{
    lessonId: string;
    snapshot: LessonSessionSnapshot | null;
  } | null>(null);

  useEffect(() => {
    if (!lessonId) return;
    let cancelled = false;
    void loadActiveLessonSession(lessonId, db).then((snap) => {
      if (!cancelled) {
        setLoadedState({ lessonId, snapshot: snap });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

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
    if (loadedState.snapshot) {
      await closeLessonSession(
        lesson.lessonId,
        loadedState.snapshot.sessionId,
        loadedState.snapshot.startedAt,
        db,
      );
    }

    const review = await scheduleLessonReview(
      {
        lessonId: lesson.lessonId,
        mastery: 100,
        firstAttemptAccuracy: null,
        hintUsedCount: 0,
        skippedCount: 0,
        completionMethod: 'manual-skip',
      },
      undefined,
      db,
    );

    await upsertLessonProgress(
      {
        lessonId: lesson.lessonId,
        status: 'completed',
        completionMethod: 'manual-skip',
        contentVersion: lesson.contentVersion,
        mastery: 100,
        lastStudiedAt: new Date().toISOString(),
        nextReviewAt: review.nextReviewAt,
      },
      db,
    );

    navigate('/academy');
  };

  return (
    <LessonPlayer
      key={lesson.lessonId}
      lesson={lesson}
      initialSnapshot={loadedState.snapshot}
      nextLesson={nextLesson}
      onManualSkipLesson={handleManualSkipLesson}
    />
  );
};
