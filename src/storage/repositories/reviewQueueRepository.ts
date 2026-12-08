import { defaultSrsScheduler } from '@/engine/srs/basicSrsScheduler';
import type { ISrsScheduler, SrsInitialScheduleInput } from '@/engine/srs/types';
import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { ReviewQueueRecord } from '../database/types';

export async function scheduleLessonReview(
  input: SrsInitialScheduleInput,
  scheduler: ISrsScheduler = defaultSrsScheduler,
  database: ChessQuestDB = defaultDb,
): Promise<ReviewQueueRecord> {
  const now = (input.completedAt ?? new Date()).toISOString();
  const reviewId = `lesson:${input.lessonId}`;
  const schedule = scheduler.scheduleInitialLessonReview(input);

  const record: ReviewQueueRecord = {
    reviewId,
    itemType: 'lesson',
    targetId: input.lessonId,
    intervalDays: schedule.intervalDays,
    easeFactor: schedule.easeFactor,
    repetition: schedule.repetition,
    nextReviewAt: schedule.nextReviewAt,
    lastReviewedAt: now,
    updatedAt: now,
  };

  await database.reviewQueue.put(record);
  return record;
}

/** 学習済みレッスンから不要な復習予約を解除する */
export async function clearLessonReview(
  lessonId: string,
  database: ChessQuestDB = defaultDb,
): Promise<void> {
  await database.reviewQueue.delete(`lesson:${lessonId}`);
}

/** 復習キューに登録されている全項目を取得する */
export async function listReviewQueueItems(
  database: ChessQuestDB = defaultDb,
): Promise<ReviewQueueRecord[]> {
  return database.reviewQueue.toArray();
}

/** 総合問題・実戦等で見逃し・弱点が検出されたテーマレッスンを復習キューへ登録する */
export async function enqueueWeaknessReview(
  lessonId: string,
  database: ChessQuestDB = defaultDb,
): Promise<ReviewQueueRecord> {
  return scheduleLessonReview(
    {
      lessonId,
      mastery: 50,
      firstAttemptAccuracy: 0,
      hintUsedCount: 0,
      skippedCount: 0,
      completionMethod: 'completed',
    },
    defaultSrsScheduler,
    database,
  );
}

export async function getReviewQueueItem(
  reviewId: string,
  database: ChessQuestDB = defaultDb,
): Promise<ReviewQueueRecord | undefined> {
  return database.reviewQueue.get(reviewId);
}
