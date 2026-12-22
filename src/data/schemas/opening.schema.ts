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

/** オープニング局面の着手8分類 */
export const OpeningMoveClassificationSchema = z.enum([
  'mainline',
  'recommended',
  'reasonable-alternative',
  'practical',
  'inaccurate',
  'mistake',
  'trap-setup',
  'trap-blunder',
]);

export type OpeningMoveClassification = z.infer<typeof OpeningMoveClassificationSchema>;

export const OPENING_MOVE_CLASSIFICATION_LABELS: Record<OpeningMoveClassification, string> = {
  mainline: '主流定跡',
  recommended: '推奨手',
  'reasonable-alternative': '合理的代替',
  practical: '実戦的選択',
  inaccurate: '不正確',
  mistake: '明確なミス',
  'trap-setup': '罠の仕掛け',
  'trap-blunder': '罠にはまる手',
};

export const OpeningMoveSchema = z.object({
  moveId: StableIdSchema,
  uci: UciMoveSchema,
  san: z.string().min(1),
  nextPositionId: StableIdSchema,
  moveClassification: OpeningMoveClassificationSchema,
  explanation: z.string().min(1),
  strategicPurpose: z.string().min(1),
  tacticalPurpose: z.string().optional(),
  alternativeMoveIds: z.array(StableIdSchema).default([]),
  relatedTrapIds: z.array(StableIdSchema).default([]),
  knowledgeId: StableIdSchema.optional(),
  evaluationMetadata: z
    .object({
      evalCpWhite: z.number().optional(),
      depth: z.number().int().positive().optional(),
      engineName: z.string().optional(),
      notes: z.string().optional(),
    })
    .optional(),
  sourceMetadata: SourceMetadataSchema.optional(),
});

export type OpeningMove = z.infer<typeof OpeningMoveSchema>;

export const OpeningPositionSchema = z.object({
  positionId: StableIdSchema,
  fen: FenStringSchema,
  /** FIDE 準拠正規化キー（駒配置 手番 キャスリング 実効EP）。手数カウンターを除外する */
  positionKey: z.string().min(10),
  sideToMove: ColorSchema,
  moveNumber: z.number().int().min(1).optional(),
  incomingMoves: z.array(z.string()).default([]),
  candidateMoves: z.array(OpeningMoveSchema).default([]),
  strategicExplanation: z.string().min(1),
  typicalPlans: z.object({
    white: z.array(z.string()).default([]),
    black: z.array(z.string()).default([]),
  }),
  pawnStructureTags: z.array(z.string()).default([]),
  relatedTrapIds: z.array(StableIdSchema).default([]),
  knowledgeIds: z.array(StableIdSchema).default([]),
});

export type OpeningPosition = z.infer<typeof OpeningPositionSchema>;

export const OpeningVariationSchema = z.object({
  variationId: StableIdSchema,
  openingId: StableIdSchema,
  parentVariationId: StableIdSchema.nullable().default(null),
  side: z.enum(['w', 'b', 'both']),
  nameJa: z.string().min(1),
  nameEn: z.string().min(1),
  ecoCode: z.string().optional(),
  summary: z.string().min(1),
  /** ルートからこのバリエーション代表局面までのUCI列 */
  lineUci: z.array(UciMoveSchema).default([]),
  rootPositionKey: z.string().min(10),
  recommendedLines: z.array(z.array(UciMoveSchema)).default([]),
  relatedTrapIds: z.array(StableIdSchema).default([]),
  relatedLessonIds: z.array(StableIdSchema).default([]),
  difficultyLevel: DifficultyLevelSchema,
  isSideline: z.boolean().default(false),
  transposesToVariationIds: z.array(StableIdSchema).default([]),
  knowledgeIds: z.array(StableIdSchema).default([]),
});

export type OpeningVariation = z.infer<typeof OpeningVariationSchema>;

export const OpeningFamilySchema = z.object({
  openingId: StableIdSchema,
  schemaVersion: z.number().int().positive().default(1),
  contentVersion: z.number().int().positive().default(1),
  nameJa: z.string().min(1),
  nameEn: z.string().min(1),
  ecoCodes: z.array(z.string()).min(1),
  description: z.string().min(1),
  strategicThemes: z.array(z.string()).default([]),
  relatedOpeningIds: z.array(StableIdSchema).default([]),
  relatedTrapIds: z.array(StableIdSchema).default([]),
  relatedLessonIds: z.array(StableIdSchema).default([]),
  rootPositionId: StableIdSchema,
  variations: z.array(OpeningVariationSchema).min(1),
  positions: z.array(OpeningPositionSchema).min(1),
  verification: LessonVerificationSchema.optional(),
  sourceMetadata: SourceMetadataSchema.optional(),
});

export type OpeningFamily = z.infer<typeof OpeningFamilySchema>;

export const OpeningMetadataSchema = z.object({
  openingId: StableIdSchema,
  contentVersion: z.number().int().positive(),
  nameJa: z.string().min(1),
  nameEn: z.string().min(1),
  ecoCodes: z.array(z.string()),
  description: z.string().min(1),
  strategicThemes: z.array(z.string()),
  variationCount: z.number().int().min(0),
  positionCount: z.number().int().min(0),
  trapCount: z.number().int().min(0),
  relatedTrapIds: z.array(StableIdSchema),
  relatedLessonIds: z.array(StableIdSchema),
  difficultyRange: z.tuple([DifficultyLevelSchema, DifficultyLevelSchema]),
  sidesAvailable: z.array(z.enum(['w', 'b'])),
  verification: LessonVerificationSchema.optional(),
});

export type OpeningMetadata = z.infer<typeof OpeningMetadataSchema>;
