import {
  computeNextKnowledgeProgress,
  type KnowledgeReviewDecision,
} from '@/engine/srs/knowledgeSrsService';
import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { KnowledgeProgressRecord, KnowledgeType } from '../database/types';

export interface RecordKnowledgeAttemptInput {
  knowledgeId: string;
  knowledgeType?: KnowledgeType;
  isFirstAttemptCorrect: boolean;
  hintUsedCount: number;
  now?: Date;
}

export function inferKnowledgeType(knowledgeId: string): KnowledgeType {
  if (knowledgeId.startsWith('k-opn-pos-')) return 'opening-position';
  if (knowledgeId.startsWith('k-opn-var-')) return 'opening-variation';
  if (knowledgeId.startsWith('k-opn-rsn-')) return 'opening-reason';
  if (knowledgeId.startsWith('k-opn-pln-')) return 'opening-plan';
  if (knowledgeId.startsWith('k-trap-set-')) return 'trap-setup';
  if (knowledgeId.startsWith('k-trap-cnd-')) return 'trap-condition';
  if (knowledgeId.startsWith('k-trap-def-')) return 'trap-defense';
  if (knowledgeId.startsWith('k-end-')) return 'endgame-principle';
  if (knowledgeId.startsWith('k-pwn-')) return 'pawn-structure';
  return 'tactic-pattern';
}

export async function recordKnowledgeAttempt(
  input: RecordKnowledgeAttemptInput,
  database: ChessQuestDB = defaultDb,
): Promise<KnowledgeReviewDecision> {
  return database.transaction('rw', database.knowledgeProgress, async () => {
    const existing = (await database.knowledgeProgress.get(input.knowledgeId)) ?? null;
    const knowledgeType =
      input.knowledgeType ?? existing?.knowledgeType ?? inferKnowledgeType(input.knowledgeId);
    const decision = computeNextKnowledgeProgress({
      knowledgeId: input.knowledgeId,
      knowledgeType,
      existing,
      isFirstAttemptCorrect: input.isFirstAttemptCorrect,
      hintUsedCount: input.hintUsedCount,
      now: input.now,
    });
    await database.knowledgeProgress.put(decision.record);
    return decision;
  });
}

export async function getKnowledgeProgress(
  knowledgeId: string,
  database: ChessQuestDB = defaultDb,
): Promise<KnowledgeProgressRecord | undefined> {
  return database.knowledgeProgress.get(knowledgeId);
}

export async function listAllKnowledgeProgress(
  database: ChessQuestDB = defaultDb,
): Promise<KnowledgeProgressRecord[]> {
  return database.knowledgeProgress.toArray();
}

export async function listDueKnowledgeProgress(
  nowIso: string = new Date().toISOString(),
  database: ChessQuestDB = defaultDb,
): Promise<KnowledgeProgressRecord[]> {
  const all = await database.knowledgeProgress.toArray();
  return all.filter((r) => r.nextReviewAt !== null && r.nextReviewAt <= nowIso);
}
