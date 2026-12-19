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
  masteredAt?: string | null;
  masteredContentVersion?: number | null;
  achievedObjectiveIds?: string[];
  weakSkillTags?: string[];
  lastStudiedAt?: string | null;
  nextReviewAt?: string | null;
  /** true の場合、既存の mastered 記録を通常再受講や手動スキップで降格・消失させない（デフォルト true） */
  preserveMastery?: boolean;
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
 * - 教材の contentVersion が上がっても既存の習熟度や学習回数を初期化せず引き継ぐ。
 * - 既に mastered（習得確認済み）の場合、通常再受講や手動スキップで過去の習得記録を消失させない。
 * - 手動スキップ（completionMethod === 'manual-skip'）では mastered / mastery=100 への昇格を禁止する。
 */
export async function upsertLessonProgress(
  input: UpsertLessonProgressInput,
  database: ChessQuestDB = defaultDb,
): Promise<LessonProgressRecord> {
  const now = new Date().toISOString();
  const existing = await database.lessonProgress.get(input.lessonId);
  const preserveMastery = input.preserveMastery ?? true;
  const wasMastered = existing?.status === 'mastered' || Boolean(existing?.masteredAt);
  const isManualSkip = input.completionMethod === 'manual-skip';

  let nextStatus: LessonStatus = input.status ?? existing?.status ?? 'in_progress';
  if (isManualSkip && nextStatus === 'mastered') {
    nextStatus = 'completed';
  }
  if (preserveMastery && wasMastered && (nextStatus === 'in_progress' || nextStatus === 'completed')) {
    nextStatus = 'mastered';
  }

  let nextMastery = input.mastery !== undefined ? input.mastery : (existing?.mastery ?? 0);
  if (isManualSkip && !wasMastered) {
    // 手動スキップで習熟度100%になることを禁止
    nextMastery = Math.min(existing?.mastery ?? 0, 99);
  } else if (preserveMastery && wasMastered && input.mastery !== undefined) {
    nextMastery = Math.max(existing?.mastery ?? 0, input.mastery);
  }

  let nextMasteredAt =
    input.masteredAt !== undefined ? input.masteredAt : (existing?.masteredAt ?? null);
  if (nextStatus === 'mastered' && !nextMasteredAt) {
    nextMasteredAt = now;
  }
  if (preserveMastery && existing?.masteredAt && !input.masteredAt) {
    nextMasteredAt = existing.masteredAt;
  }

  const nextMasteredVersion =
    input.masteredContentVersion !== undefined
      ? input.masteredContentVersion
      : (existing?.masteredContentVersion ?? (nextStatus === 'mastered' ? input.contentVersion : null));

  // 達成済み学習目標は原則累積マージし、再受講で失わない
  const mergedObjectives =
    input.achievedObjectiveIds !== undefined
      ? Array.from(new Set([...(existing?.achievedObjectiveIds ?? []), ...input.achievedObjectiveIds]))
      : existing?.achievedObjectiveIds;

  const nextCompletionMethod: CompletionMethod = (() => {
    if (preserveMastery && wasMastered && isManualSkip) {
      return existing?.completionMethod ?? 'completed';
    }
    return input.completionMethod !== undefined
      ? input.completionMethod
      : (existing?.completionMethod ?? null);
  })();

  const next: LessonProgressRecord = {
    lessonId: input.lessonId,
    status: nextStatus,
    studyCount: (existing?.studyCount ?? 0) + (input.studyCountDelta ?? 0),
    correctCount: (existing?.correctCount ?? 0) + (input.correctCountDelta ?? 0),
    incorrectCount: (existing?.incorrectCount ?? 0) + (input.incorrectCountDelta ?? 0),
    hintUsedCount: (existing?.hintUsedCount ?? 0) + (input.hintUsedCountDelta ?? 0),
    firstAttemptAccuracy:
      input.firstAttemptAccuracy !== undefined
        ? input.firstAttemptAccuracy
        : (existing?.firstAttemptAccuracy ?? null),
    completionMethod: nextCompletionMethod,
    lastContentVersion: Math.max(existing?.lastContentVersion ?? 1, input.contentVersion),
    lastStepIndex: input.lastStepIndex ?? existing?.lastStepIndex ?? 0,
    lastItemId: input.lastItemId !== undefined ? input.lastItemId : existing?.lastItemId,
    mastery: nextMastery,
    masteredAt: nextMasteredAt,
    masteredContentVersion:
      preserveMastery && existing?.masteredContentVersion && input.masteredContentVersion === undefined
        ? existing.masteredContentVersion
        : nextMasteredVersion,
    achievedObjectiveIds: mergedObjectives,
    weakSkillTags: input.weakSkillTags !== undefined ? input.weakSkillTags : existing?.weakSkillTags,
    lastStudiedAt:
      input.lastStudiedAt !== undefined ? input.lastStudiedAt : (existing?.lastStudiedAt ?? now),
    nextReviewAt:
      input.nextReviewAt !== undefined ? input.nextReviewAt : (existing?.nextReviewAt ?? null),
    updatedAt: now,
  };

  await database.lessonProgress.put(next);
  return next;
}

/**
 * 手動スキップとして受講完了（completed / manual-skip）を記録する共通ヘルパー。
 * 習熟度は 100% にせず、習得確認済み（mastered）にもしない。
 */
export async function markLessonManualSkip(
  lessonId: string,
  contentVersion: number,
  database: ChessQuestDB = defaultDb,
): Promise<LessonProgressRecord> {
  return upsertLessonProgress(
    {
      lessonId,
      status: 'completed',
      completionMethod: 'manual-skip',
      contentVersion,
      lastStudiedAt: new Date().toISOString(),
      nextReviewAt: null,
      preserveMastery: true,
    },
    database,
  );
}
