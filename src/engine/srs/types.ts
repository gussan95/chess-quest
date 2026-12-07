import type { CompletionMethod } from '@/storage/database/types';

export interface SrsInitialScheduleInput {
  lessonId: string;
  mastery: number;
  firstAttemptAccuracy: number | null;
  hintUsedCount: number;
  skippedCount: number;
  completionMethod: CompletionMethod;
  completedAt?: Date;
}

export interface SrsScheduleOutput {
  schedulerId: string;
  intervalDays: number;
  easeFactor: number;
  repetition: number;
  nextReviewAt: string;
}

/**
 * 将来（Phase 5）で FSRS 等に差し替え可能な独立 SRS スケジューラ契約
 */
export interface ISrsScheduler {
  readonly schedulerId: string;
  scheduleInitialLessonReview(input: SrsInitialScheduleInput): SrsScheduleOutput;
}
