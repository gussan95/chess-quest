import type { ISrsScheduler, SrsInitialScheduleInput, SrsScheduleOutput } from './types';

function addDaysIso(base: Date, days: number): string {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

/**
 * 習熟度・初回正解率・ヒント使用状況・スキップ有無を考慮した適応型 SRS スケジューラ (v1)。
 * 全教材を一律1日後に固定せず、理解度に応じて初回復習間隔を調整する。
 */
export class BasicAdaptiveSrsScheduler implements ISrsScheduler {
  readonly schedulerId = 'basic-adaptive-v1';

  scheduleInitialLessonReview(input: SrsInitialScheduleInput): SrsScheduleOutput {
    const now = input.completedAt ?? new Date();
    let intervalDays = 1;
    let easeFactor = 2.5;
    let repetition = 0;

    if (input.completionMethod === 'manual-skip') {
      intervalDays = 7;
      easeFactor = 2.6;
      repetition = 1;
    } else if (input.completionMethod === 'test-skip') {
      intervalDays = 14;
      easeFactor = 2.7;
      repetition = 2;
    } else {
      const acc = input.firstAttemptAccuracy ?? input.mastery;
      if (acc >= 95 && input.hintUsedCount === 0 && input.skippedCount === 0) {
        intervalDays = 3;
        easeFactor = 2.6;
        repetition = 1;
      } else if (acc >= 70 && input.skippedCount === 0 && input.hintUsedCount <= 1) {
        intervalDays = 2;
        easeFactor = 2.5;
        repetition = 1;
      } else {
        intervalDays = 1;
        easeFactor = 2.3;
        repetition = 0;
      }
    }

    return {
      schedulerId: this.schedulerId,
      intervalDays,
      easeFactor,
      repetition,
      nextReviewAt: addDaysIso(now, intervalDays),
    };
  }
}

export const defaultSrsScheduler: ISrsScheduler = new BasicAdaptiveSrsScheduler();
