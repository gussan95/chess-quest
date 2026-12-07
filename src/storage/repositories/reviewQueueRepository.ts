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

export async function getReviewQueueItem(
  reviewId: string,
  database: ChessQuestDB = defaultDb,
): Promise<ReviewQueueRecord | undefined> {
  return database.reviewQueue.get(reviewId);
}
