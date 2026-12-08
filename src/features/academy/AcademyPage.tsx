import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Play,
  SkipForward,
} from 'lucide-react';
import { getAllLessons } from '@/data/lessonRepository';
import type { Lesson } from '@/data/schemas';
import { buildLessonPlaylist } from '@/engine/lesson/lessonSession';
import { db } from '@/storage/database/db';
import type { LessonProgressRecord, LessonSessionSnapshot } from '@/storage/database/types';
import { listActiveLessonSessions } from '@/storage/repositories/lessonSessionRepository';
import {
  listAllLessonProgress,
  upsertLessonProgress,
} from '@/storage/repositories/progressRepository';
import {
  clearLessonReview,
  listReviewQueueItems,
} from '@/storage/repositories/reviewQueueRepository';

const DIFFICULTY_LABELS: Record<Lesson['difficulty'], string> = {
  beginner: '初級',
  intermediate: '中級',
  advanced: '上級',
  master: 'マスター',
};

export const AcademyPage: React.FC = () => {
  const lessons = getAllLessons();
  const [progressMap, setProgressMap] = useState<Map<string, LessonProgressRecord>>(new Map());
  const [sessionMap, setSessionMap] = useState<Map<string, LessonSessionSnapshot>>(new Map());
  const [reviewTargetIds, setReviewTargetIds] = useState<Set<string>>(new Set());

  const loadData = useCallback(async () => {
    const [progressList, sessions, reviewItems] = await Promise.all([
      listAllLessonProgress(db),
      listActiveLessonSessions(db),
      listReviewQueueItems(db),
    ]);
    setProgressMap(new Map(progressList.map((p) => [p.lessonId, p])));
    setSessionMap(new Map(sessions.map((s) => [s.lessonId, s])));
    setReviewTargetIds(
      new Set(reviewItems.filter((r) => r.itemType === 'lesson').map((r) => r.targetId)),
    );
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleManualSkip = async (lesson: Lesson) => {
    await clearLessonReview(lesson.lessonId, db);

    await upsertLessonProgress(
      {
        lessonId: lesson.lessonId,
        status: 'completed',
        completionMethod: 'manual-skip',
        contentVersion: lesson.contentVersion,
        mastery: 100,
        lastStudiedAt: new Date().toISOString(),
        nextReviewAt: null,
      },
      db,
    );
    await loadData();
  };

  return (
    <div className="h-full flex flex-col gap-3">
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-accent" />
            チェスアカデミー
          </h1>
          <p className="text-xs text-text-muted">
            解説・手順再現・問題演習 (Type A〜H) を体験できるサンプル教材（途中再開対応）。
          </p>
        </div>
        <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
          {lessons.length} レッスン収録
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto grid gap-3 sm:grid-cols-2 lg:grid-cols-3 content-start">
        {lessons.map((lesson) => {
          const progress = progressMap.get(lesson.lessonId);
          const activeSession = sessionMap.get(lesson.lessonId);
          const playlistLen = buildLessonPlaylist(lesson).length;
          const isCompleted =
            progress?.status === 'completed' || progress?.status === 'mastered';
          const needsReview = reviewTargetIds.has(lesson.lessonId);

          return (
            <article
              key={lesson.lessonId}
              className="rounded-xl border border-border-subtle bg-bg-secondary p-3.5 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-bg-elevated px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                    {DIFFICULTY_LABELS[lesson.difficulty]}
                  </span>

                  {activeSession ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      <Clock className="w-3 h-3" />
                      学習中 ({activeSession.currentIndex + 1}/{playlistLen})
                    </span>
                  ) : isCompleted && needsReview ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      <Clock className="w-3 h-3" />
                      要復習
                    </span>
                  ) : isCompleted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      学習済み
                    </span>
                  ) : (
                    <span className="rounded-full bg-bg-elevated px-2 py-0.5 text-[10px] text-text-muted">
                      未学習
                    </span>
                  )}
                </div>

                <h2 className="text-sm sm:text-base font-bold leading-snug">{lesson.title}</h2>
                <p className="text-xs text-text-secondary line-clamp-2 leading-relaxed">
                  {lesson.description}
                </p>

                <div className="flex flex-wrap gap-1">
                  <span className="rounded bg-bg-primary px-1.5 py-0.5 text-[10px] text-text-muted">
                    {playlistLen}項目
                  </span>
                  {Array.from(new Set(lesson.questions.map((q) => q.type))).map((t) => (
                    <span
                      key={t}
                      className="rounded bg-bg-primary px-1.5 py-0.5 text-[10px] font-mono text-text-secondary"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 pt-2 border-t border-border-subtle">
                <Link
                  to={`/academy/lesson/${encodeURIComponent(lesson.lessonId)}`}
                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    isCompleted && !activeSession && !needsReview
                      ? 'border border-border-subtle bg-bg-elevated hover:bg-border-subtle text-text-secondary font-semibold'
                      : isCompleted && needsReview && !activeSession
                        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                        : 'bg-accent hover:bg-accent-hover text-slate-950'
                  }`}
                >
                  <Play className="w-3 h-3" />
                  {activeSession
                    ? '続きから再開'
                    : isCompleted && needsReview
                      ? '復習する'
                      : isCompleted
                        ? '内容を見る'
                        : '学習を始める'}
                </Link>

                {!isCompleted && !activeSession && (
                  <button
                    type="button"
                    onClick={() => void handleManualSkip(lesson)}
                    title="既に理解している場合は学習済みに設定"
                    className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1.5 text-[11px] text-text-secondary cursor-pointer"
                  >
                    <SkipForward className="w-3 h-3" />
                    スキップ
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
