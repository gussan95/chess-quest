import { z } from 'zod';
import {
  ColorSchema,
  DifficultyLevelSchema,
  FenStringSchema,
  LessonVerificationSchema,
  SourceMetadataSchema,
  StableIdSchema,
  UciMoveSchema,
} from './common.schema';

/** トラップの健全性・リスク4分類 */
export const TrapRiskClassificationSchema = z.enum([
  'sound',
  'practical-risk',
  'mistake-dependent',
  'refutable',
]);

export type TrapRiskClassification = z.infer<typeof TrapRiskClassificationSchema>;

export const TRAP_RISK_LABELS: Record<TrapRiskClassification, string> = {
  sound: '健全（定跡内）',
  'practical-risk': '実戦リスク型',
  'mistake-dependent': '相手ミス依存型',
  refutable: '反撃可能（要注意）',
};

export const TrapLineSchema = z.object({
  lineId: StableIdSchema,
  label: z.string().min(1),
  description: z.string().min(1),
  startFen: FenStringSchema,
  movesUci: z.array(UciMoveSchema).min(1),
  moveComments: z.record(z.string(), z.string()).default({}),
  evalCpWhite: z.number().optional(),
  evalNote: z.string().optional(),
});

export type TrapLine = z.infer<typeof TrapLineSchema>;

export const TrapDefinitionSchema = z.object({
  trapId: StableIdSchema,
  schemaVersion: z.number().int().positive().default(1),
  contentVersion: z.number().int().positive().default(1),
  nameJa: z.string().min(1),
  nameEn: z.string().min(1),
  aliases: z.array(z.string()).default([]),
  summary: z.string().min(1),
  relatedOpeningIds: z.array(StableIdSchema).min(1),
  relatedVariationIds: z.array(StableIdSchema).default([]),
  relatedLessonIds: z.array(StableIdSchema).default([]),
  side: ColorSchema,
  startingPositionId: StableIdSchema.optional(),
  startingFen: FenStringSchema,
  /** Step A: 仕組みの理解 */
  mechanismExplanation: z.string().min(1),
  /** Step B: 仕掛け手順 */
  setupLines: z.array(TrapLineSchema).min(1),
  /** Step D: 成立条件 */
  triggerConditions: z.array(z.string().min(1)).min(1),
  baitMoves: z.array(UciMoveSchema).default([]),
  opponentMistakes: z.array(
    z.object({
      uci: UciMoveSchema,
      san: z.string().min(1),
      reason: z.string().min(1),
    }),
  ),
  /** Step C: 罠にかかった場合の咎め手順 */
  punishmentLines: z.array(TrapLineSchema).min(1),
  /** Step E: 正しい防御・回避手順 */
  correctDefenses: z.array(TrapLineSchema).min(1),
  /** Step F: 回避された後の継続プラン */
  fallbackPlans: z.array(z.string().min(1)).min(1),
  tacticalMotifs: z.array(z.string().min(1)).min(1),
  riskClassification: TrapRiskClassificationSchema,
  riskExplanation: z.string().min(1),
  difficultyLevel: DifficultyLevelSchema,
  knowledgeIds: z.array(StableIdSchema).default([]),
  sourceMetadata: SourceMetadataSchema.optional(),
  verificationMetadata: LessonVerificationSchema.optional(),
});

export type TrapDefinition = z.infer<typeof TrapDefinitionSchema>;

export const TrapMetadataSchema = z.object({
  trapId: StableIdSchema,
  contentVersion: z.number().int().positive(),
  nameJa: z.string().min(1),
  nameEn: z.string().min(1),
  summary: z.string().min(1),
  relatedOpeningIds: z.array(StableIdSchema),
  relatedVariationIds: z.array(StableIdSchema),
  relatedLessonIds: z.array(StableIdSchema),
  side: ColorSchema,
  tacticalMotifs: z.array(z.string()),
  riskClassification: TrapRiskClassificationSchema,
  difficultyLevel: DifficultyLevelSchema,
  knowledgeIds: z.array(StableIdSchema),
  verificationMetadata: LessonVerificationSchema.optional(),
});

export type TrapMetadata = z.infer<typeof TrapMetadataSchema>;
