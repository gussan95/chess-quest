import type { QuestionType } from '@/data/schemas';
import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { EvaluationStatus, QuestionAttemptRecord, QuestionHistoryRecord } from '../database/types';

export const MAX_ATTEMPTS_SAVED_PER_QUESTION_SESSION = 20;

export interface RecordQuestionAttemptInput {
  sessionId: string;
  questionId: string;
  lessonId: string | null;
  attemptIndex: number;
  submittedMoveUci?: string;
  submittedValues?: string[];
  isCorrect: boolean;
  hintLevelAtAttempt: 0 | 1 | 2 | 3;
  mistakeTags: string[];
  fenAtAttempt: string;
  attemptedAt?: string;
}

export type RecordAttemptResult =
  | { saved: true; record: QuestionAttemptRecord; deduplicated: boolean }
  | { saved: false; reason: 'limit-reached' };

/**
 * 試行単位の回答履歴を保存する。
 * - 1セッション1問題あたり 20 試行を保存上限とし、超過時は保存をスキップ（総試行回数カウント自体は呼び出し側で継続）。
 * - attemptKey により同一試行の二重保存を物理的・論理的に防止する。
 */
export async function recordQuestionAttempt(
  input: RecordQuestionAttemptInput,
  database: ChessQuestDB = defaultDb,
): Promise<RecordAttemptResult> {
  if (input.attemptIndex > MAX_ATTEMPTS_SAVED_PER_QUESTION_SESSION) {
    return { saved: false, reason: 'limit-reached' };
  }

  const attemptKey = `${input.sessionId}::${input.questionId}::${input.attemptIndex}`;
  const existing = await database.questionAttempts
    .where('attemptKey')
    .equals(attemptKey)
    .first();

  if (existing) {
    return { saved: true, record: existing, deduplicated: true };
  }

  const record: QuestionAttemptRecord = {
    attemptKey,
    sessionId: input.sessionId,
    questionId: input.questionId,
    lessonId: input.lessonId,
    attemptIndex: input.attemptIndex,
    submittedMoveUci: input.submittedMoveUci,
    submittedValues: input.submittedValues,
    isCorrect: input.isCorrect,
    hintLevelAtAttempt: input.hintLevelAtAttempt,
    mistakeTags: [...input.mistakeTags],
    fenAtAttempt: input.fenAtAttempt,
    attemptedAt: input.attemptedAt ?? new Date().toISOString(),
  };

  try {
    const id = await database.questionAttempts.add(record);
    return { saved: true, record: { ...record, id }, deduplicated: false };
  } catch {
    const raceWinner = await database.questionAttempts
      .where('attemptKey')
      .equals(attemptKey)
      .first();
    if (raceWinner) {
      return { saved: true, record: raceWinner, deduplicated: true };
    }
    throw new Error(`試行履歴の保存に失敗しました: ${attemptKey}`);
  }
}

export interface RecordQuestionHistoryInput {
  sessionId: string;
  questionId: string;
  lessonId: string | null;
  lessonContentVersion?: number;
  questionVersion?: number;
  evaluationStatus?: EvaluationStatus;
  invalidationReason?: string;
  questionType?: QuestionType;
  tags?: string[];
  skillTags?: string[];
  revealedSolution?: boolean;
  isFirstAttempt: boolean;
  attemptCount: number;
  hintUsedCount: number;
  hintLevelUsed: 0 | 1 | 2 | 3;
  isFirstAttemptCorrect: boolean;
  isCorrect: boolean;
  skipped: boolean;
  durationMs: number;
  answeredAt?: string;
}

/**
 * 問題確定単位の集計履歴を保存する（sessionId::questionId で二重登録を防止）。
 */
export async function recordQuestionHistory(
  input: RecordQuestionHistoryInput,
  database: ChessQuestDB = defaultDb,
): Promise<{ record: QuestionHistoryRecord; deduplicated: boolean }> {
  const historyKey = `${input.sessionId}::${input.questionId}`;
  const existing = await database.questionHistory
    .where('historyKey')
    .equals(historyKey)
    .first();

  if (existing) {
    return { record: existing, deduplicated: true };
  }

  const record: QuestionHistoryRecord = {
    historyKey,
    sessionId: input.sessionId,
    questionId: input.questionId,
    lessonId: input.lessonId,
    lessonContentVersion: input.lessonContentVersion,
    questionVersion: input.questionVersion,
    evaluationStatus: input.evaluationStatus ?? 'valid',
    invalidationReason: input.invalidationReason,
    questionType: input.questionType,
    tags: input.tags ? [...input.tags] : [],
    skillTags: input.skillTags ? [...input.skillTags] : [],
    revealedSolution: input.revealedSolution ?? false,
    isFirstAttempt: input.isFirstAttempt,
    attemptCount: input.attemptCount,
    hintUsedCount: input.hintUsedCount,
    hintLevelUsed: input.hintLevelUsed,
    isFirstAttemptCorrect: input.isFirstAttemptCorrect,
    isCorrect: input.isCorrect,
    skipped: input.skipped,
    durationMs: Math.max(0, input.durationMs),
    answeredAt: input.answeredAt ?? new Date().toISOString(),
  };

  const id = await database.questionHistory.add(record);
  return { record: { ...record, id }, deduplicated: false };
}

export async function listQuestionHistoryByLesson(
  lessonId: string,
  database: ChessQuestDB = defaultDb,
): Promise<QuestionHistoryRecord[]> {
  return database.questionHistory.where('lessonId').equals(lessonId).toArray();
}

export async function listQuestionAttemptsBySession(
  sessionId: string,
  database: ChessQuestDB = defaultDb,
): Promise<QuestionAttemptRecord[]> {
  return database.questionAttempts.where('sessionId').equals(sessionId).toArray();
}
