import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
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
import { scheduleLessonReview } from '@/storage/repositories/reviewQueueRepository';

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

  const loadData = useCallback(async () => {
    const [progressList, sessions] = await Promise.all([
      listAllLessonProgress(db),
      listActiveLessonSessions(db),
    ]);
    setProgressMap(new Map(progressList.map((p) => [p.lessonId, p])));
    setSessionMap(new Map(sessions.map((s) => [s.lessonId, s])));
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleManualSkip = async (lesson: Lesson) => {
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
    await loadData();
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent">
          <BookOpen className="w-3.5 h-3.5" />
          Phase 2：インタラクティブ学習エンジン検証教材
        </div>
        <h1 className="text-2xl font-bold tracking-tight">チェスアカデミー</h1>
        <p className="text-sm text-text-secondary">
          解説・手順再現・多様な問題形式（Type A〜H）を体験できるサンプル教材です。どのレッスンからでも自由に学習でき、途中離脱しても直前の盤面・試行回数から再開できます。
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {lessons.map((lesson) => {
          const progress = progressMap.get(lesson.lessonId);
          const activeSession = sessionMap.get(lesson.lessonId);
          const playlistLen = buildLessonPlaylist(lesson).length;
          const isCompleted =
            progress?.status === 'completed' || progress?.status === 'mastered';

          return (
            <article
              key={lesson.lessonId}
              className="rounded-xl border border-border-subtle bg-bg-secondary p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded bg-bg-elevated px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                    {DIFFICULTY_LABELS[lesson.difficulty]}
                  </span>

                  {activeSession ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                      <Clock className="w-3 h-3" />
                      学習中 ({activeSession.currentIndex + 1}/{playlistLen})
                    </span>
                  ) : isCompleted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      {progress?.completionMethod === 'manual-skip'
                        ? '学習済み（手動設定）'
                        : `学習済み（習熟度 ${progress?.mastery ?? 100}%）`}
                    </span>
                  ) : (
                    <span className="rounded-full bg-bg-elevated px-2.5 py-0.5 text-[11px] text-text-muted">
                      未学習
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="text-lg font-bold">{lesson.title}</h2>
                  <p className="text-xs text-text-muted">{lesson.titleEn}</p>
                </div>

                <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
                  {lesson.description}
                </p>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="rounded bg-bg-primary px-2 py-0.5 text-[10px] text-text-muted">
                    全 {playlistLen} ステップ/問題
                  </span>
                  {Array.from(new Set(lesson.questions.map((q) => q.type))).map((t) => (
                    <span
                      key={t}
                      className="rounded bg-bg-primary px-2 py-0.5 text-[10px] font-mono text-text-secondary"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border-subtle">
                <Link
                  to={`/academy/lesson/${encodeURIComponent(lesson.lessonId)}`}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-bold text-slate-950"
                >
                  <Play className="w-3.5 h-3.5" />
                  {activeSession ? '続きから再開' : isCompleted ? 'もう一度学習' : '学習を始める'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>

                {!isCompleted && !activeSession && (
                  <button
                    type="button"
                    onClick={() => void handleManualSkip(lesson)}
                    title="既に理解している場合は学習済みに設定"
                    className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-3 py-2 text-xs text-text-secondary cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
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
