import { z } from 'zod';
import { StableIdSchema } from './common.schema';

export const KnowledgeTypeSchema = z.enum([
  'opening-position',
  'opening-variation',
  'opening-reason',
  'opening-plan',
  'trap-setup',
  'trap-condition',
  'trap-defense',
  'tactic-pattern',
  'pawn-structure',
  'endgame-principle',
]);

export type KnowledgeType = z.infer<typeof KnowledgeTypeSchema>;

export const KnowledgeUnitSchema = z.object({
  knowledgeId: StableIdSchema,
  knowledgeType: KnowledgeTypeSchema,
  label: z.string().min(1),
  relatedOpeningIds: z.array(StableIdSchema).default([]),
  relatedVariationIds: z.array(StableIdSchema).default([]),
  relatedTrapIds: z.array(StableIdSchema).default([]),
  relatedPatternIds: z.array(z.string()).default([]),
  prerequisiteIds: z.array(StableIdSchema).default([]),
  contentVersion: z.number().int().positive().default(1),
  linkedQuestionIds: z.array(StableIdSchema).default([]),
});

export type KnowledgeUnit = z.infer<typeof KnowledgeUnitSchema>;

export const KnowledgeLearningStateSchema = z.enum([
  'unstarted',
  'learning',
  'review',
  'mastered',
]);

export type KnowledgeLearningState = z.infer<typeof KnowledgeLearningStateSchema>;

export const KnowledgeProgressSchema = z.object({
  knowledgeId: StableIdSchema,
  knowledgeType: KnowledgeTypeSchema,
  learningState: KnowledgeLearningStateSchema,
  firstLearnedAt: z.string().nullable(),
  lastReviewedAt: z.string().nullable(),
  nextReviewAt: z.string().nullable(),
  reviewCount: z.number().int().min(0),
  lapseCount: z.number().int().min(0),
  /** FSRS 互換パラメータ（初期は簡易安定性・難易度として保存） */
  stability: z.number().min(0),
  difficulty: z.number().min(1).max(10),
  schedulerVersion: z.string().min(1),
  updatedAt: z.string().min(10),
});

export type KnowledgeProgress = z.infer<typeof KnowledgeProgressSchema>;
