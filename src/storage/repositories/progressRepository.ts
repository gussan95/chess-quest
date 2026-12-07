import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { CompletionMethod, LessonProgressRecord, LessonStatus } from '../database/types';

export interface UpsertLessonProgressInput {
  lessonId: string;
  status?: LessonStatus;
  studyCountDelta?: number;
  correctCountDelta?: number;
  incorrectCountDelta?: number;
  hintUsedCountDelta?: number;
  firstAttemptAccuracy?: number | null;
  completionMethod?: CompletionMethod;
  contentVersion: number;
  lastStepIndex?: number;
  lastItemId?: string;
  mastery?: number;
  lastStudiedAt?: string | null;
  nextReviewAt?: string | null;
}

export async function getLessonProgress(
  lessonId: string,
  database: ChessQuestDB = defaultDb,
): Promise<LessonProgressRecord | undefined> {
  return database.lessonProgress.get(lessonId);
}

export async function listAllLessonProgress(
  database: ChessQuestDB = defaultDb,
): Promise<LessonProgressRecord[]> {
  return database.lessonProgress.toArray();
}

/**
 * 学習進捗を更新する。
 * 教材の contentVersion が上がっても既存の習熟度や学習回数を初期化せず引き継ぐ。
 */
export async function upsertLessonProgress(
  input: UpsertLessonProgressInput,
  database: ChessQuestDB = defaultDb,
): Promise<LessonProgressRecord> {
  const now = new Date().toISOString();
  const existing = await database.lessonProgress.get(input.lessonId);

  const next: LessonProgressRecord = {
    lessonId: input.lessonId,
    status: input.status ?? existing?.status ?? 'in_progress',
    studyCount: (existing?.studyCount ?? 0) + (input.studyCountDelta ?? 0),
    correctCount: (existing?.correctCount ?? 0) + (input.correctCountDelta ?? 0),
    incorrectCount: (existing?.incorrectCount ?? 0) + (input.incorrectCountDelta ?? 0),
    hintUsedCount: (existing?.hintUsedCount ?? 0) + (input.hintUsedCountDelta ?? 0),
    firstAttemptAccuracy:
      input.firstAttemptAccuracy !== undefined
        ? input.firstAttemptAccuracy
        : (existing?.firstAttemptAccuracy ?? null),
    completionMethod:
      input.completionMethod !== undefined
        ? input.completionMethod
        : (existing?.completionMethod ?? null),
    lastContentVersion: Math.max(existing?.lastContentVersion ?? 1, input.contentVersion),
    lastStepIndex: input.lastStepIndex ?? existing?.lastStepIndex ?? 0,
    lastItemId: input.lastItemId !== undefined ? input.lastItemId : existing?.lastItemId,
    mastery: input.mastery ?? existing?.mastery ?? 0,
    lastStudiedAt:
      input.lastStudiedAt !== undefined ? input.lastStudiedAt : (existing?.lastStudiedAt ?? now),
    nextReviewAt:
      input.nextReviewAt !== undefined ? input.nextReviewAt : (existing?.nextReviewAt ?? null),
    updatedAt: now,
  };

  await database.lessonProgress.put(next);
  return next;
}
