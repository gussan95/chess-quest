import type { KnowledgeProgressRecord, KnowledgeType } from '@/storage/database/types';

export const KNOWLEDGE_SRS_SCHEDULER_VERSION = 'knowledge-basic-v1';

/** 同一知識への連続正解による過剰昇格を防ぐ最小間隔（6時間） */
export const KNOWLEDGE_REVIEW_DEBOUNCE_MS = 6 * 60 * 60 * 1000;

export interface KnowledgeReviewInput {
  knowledgeId: string;
  knowledgeType: KnowledgeType;
  existing: KnowledgeProgressRecord | null;
  isFirstAttemptCorrect: boolean;
  hintUsedCount: number;
  now?: Date;
}

export interface KnowledgeReviewDecision {
  record: KnowledgeProgressRecord;
  /** デバウンス期間内の連続正解で長期間隔の昇格を抑止したか */
  debounced: boolean;
}

function addDaysIso(base: Date, days: number): string {
  const d = new Date(base.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

/**
 * 将来の FSRS 移行を見据えた知識単位 SRS 更新ロジック（v1）。
 * - 同一知識IDに対する 6時間以内の連続正解では stability / reviewCount / nextReviewAt を過剰に伸ばさない。
 * - 初回誤答（またはヒント使用）は lapse または学習中へ戻す。
 */
export function computeNextKnowledgeProgress(
  input: KnowledgeReviewInput,
): KnowledgeReviewDecision {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const prev = input.existing;
  const cleanPass = input.isFirstAttemptCorrect && input.hintUsedCount === 0;

  if (!prev) {
    const initialStability = cleanPass ? 2 : 0.5;
    const initialDays = cleanPass ? 2 : 1;
    return {
      debounced: false,
      record: {
        knowledgeId: input.knowledgeId,
        knowledgeType: input.knowledgeType,
        learningState: cleanPass ? 'review' : 'learning',
        firstLearnedAt: nowIso,
        lastReviewedAt: nowIso,
        nextReviewAt: addDaysIso(now, initialDays),
        reviewCount: 1,
        lapseCount: cleanPass ? 0 : 1,
        stability: initialStability,
        difficulty: cleanPass ? 4.5 : 6.0,
        schedulerVersion: KNOWLEDGE_SRS_SCHEDULER_VERSION,
        updatedAt: nowIso,
      },
    };
  }

  // 誤答はデバウンスせず即座に定着リセット方向へ記録
  if (!cleanPass) {
    const nextStability = Math.max(0.5, Number((prev.stability * 0.5).toFixed(2)));
    const nextDifficulty = Math.min(10, Number((prev.difficulty + 0.6).toFixed(2)));
    return {
      debounced: false,
      record: {
        ...prev,
        knowledgeType: input.knowledgeType,
        learningState: 'learning',
        firstLearnedAt: prev.firstLearnedAt ?? nowIso,
        lastReviewedAt: nowIso,
        nextReviewAt: addDaysIso(now, 1),
        reviewCount: prev.reviewCount + 1,
        lapseCount: prev.lapseCount + 1,
        stability: nextStability,
        difficulty: nextDifficulty,
        schedulerVersion: KNOWLEDGE_SRS_SCHEDULER_VERSION,
        updatedAt: nowIso,
      },
    };
  }

  // 6時間以内の連続正解では長期復習間隔・reviewCount を過剰昇格させない
  const lastMs = prev.lastReviewedAt ? Date.parse(prev.lastReviewedAt) : 0;
  if (lastMs > 0 && now.getTime() - lastMs < KNOWLEDGE_REVIEW_DEBOUNCE_MS) {
    return {
      debounced: true,
      record: {
        ...prev,
        knowledgeType: input.knowledgeType,
        firstLearnedAt: prev.firstLearnedAt ?? nowIso,
        updatedAt: nowIso,
      },
    };
  }

  const nextStability = Math.min(180, Number(Math.max(1, prev.stability * 2.1).toFixed(2)));
  const intervalDays = Math.max(1, Math.min(90, Math.round(nextStability)));
  const nextDifficulty = Math.max(1, Number((prev.difficulty - 0.2).toFixed(2)));
  const nextState = nextStability >= 14 ? 'mastered' : 'review';

  return {
    debounced: false,
    record: {
      ...prev,
      knowledgeType: input.knowledgeType,
      learningState: nextState,
      firstLearnedAt: prev.firstLearnedAt ?? nowIso,
      lastReviewedAt: nowIso,
      nextReviewAt: addDaysIso(now, intervalDays),
      reviewCount: prev.reviewCount + 1,
      stability: nextStability,
      difficulty: nextDifficulty,
      schedulerVersion: KNOWLEDGE_SRS_SCHEDULER_VERSION,
      updatedAt: nowIso,
    },
  };
}
