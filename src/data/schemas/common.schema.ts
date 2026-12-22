import { z } from 'zod';

/** タイトルや表示順に依存しない永続安定ID */
export const StableIdSchema = z
  .string()
  .min(3)
  .max(96)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, 'IDは英小文字・数字・ハイフン・アンダースコアのみ使用できます');

export const SquareSchema = z.enum([
  'a1', 'b1', 'c1', 'd1', 'e1', 'f1', 'g1', 'h1',
  'a2', 'b2', 'c2', 'd2', 'e2', 'f2', 'g2', 'h2',
  'a3', 'b3', 'c3', 'd3', 'e3', 'f3', 'g3', 'h3',
  'a4', 'b4', 'c4', 'd4', 'e4', 'f4', 'g4', 'h4',
  'a5', 'b5', 'c5', 'd5', 'e5', 'f5', 'g5', 'h5',
  'a6', 'b6', 'c6', 'd6', 'e6', 'f6', 'g6', 'h6',
  'a7', 'b7', 'c7', 'd7', 'e7', 'f7', 'g7', 'h7',
  'a8', 'b8', 'c8', 'd8', 'e8', 'f8', 'g8', 'h8',
]);

export const ColorSchema = z.enum(['w', 'b']);

export const UciMoveSchema = z
  .string()
  .regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/, 'UCI形式の着手（例: e2e4, e7e8q）である必要があります');

export const FenStringSchema = z
  .string()
  .min(15)
  .refine((v) => v.trim().split(/\s+/).length === 6, 'FENは6フィールドで構成されている必要があります');

export const DifficultySchema = z.enum(['beginner', 'intermediate', 'advanced', 'master']);

/** ジャンルから独立して管理する5段階難易度 (1:基礎, 2:初級, 3:中級, 4:上級, 5:発展) */
export const DifficultyLevelSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

export type DifficultyLevel = z.infer<typeof DifficultyLevelSchema>;

/** 安定IDとしての戦術・スキルタグ (<domain>.<concept>.<aspect>[.<side>]) */
export const SkillTagSchema = z
  .string()
  .min(3)
  .max(96)
  .regex(
    /^[a-z0-9_]+(\.[a-z0-9_]+){1,3}$/,
    'スキルタグは <domain>.<concept>.<aspect>[.<side>] の形式で指定してください',
  );

export type SkillTag = z.infer<typeof SkillTagSchema>;

/** 検証状態を独立記録するスキーマ（未実施を true にしない） */
export const LessonVerificationSchema = z.object({
  ruleVerified: z.boolean().default(false),
  engineVerified: z.boolean().default(false),
  aiReviewed: z.boolean().default(false),
  humanReviewed: z.boolean().default(false),
  /** Phase 3R/4 拡張 5軸検証ステータス（既存データ後方互換のためオプショナル） */
  schemaValidated: z.boolean().optional(),
  sourceVerified: z.boolean().optional(),
  educationalReviewed: z.boolean().optional(),
  engineNotes: z.string().optional(),
  reviewedAt: z.string().optional(),
});

export type LessonVerification = z.infer<typeof LessonVerificationSchema>;

/** 局面・教材の出典・ライセンスメタデータ */
export const SourceMetadataSchema = z.object({
  sourceType: z.enum(['lichess-cc0', 'master-game', 'opening-theory', 'original']),
  sourceName: z.string().min(1),
  sourceUrl: z.string().optional(),
  license: z.string().optional(),
  externalId: z.string().optional(),
  attribution: z.string().optional(),
});

export type SourceMetadata = z.infer<typeof SourceMetadataSchema>;

export const BoardArrowSchema = z.object({
  from: SquareSchema,
  to: SquareSchema,
  color: z.string().optional(),
  opacity: z.number().min(0).max(1).optional(),
});

export const SquareHighlightSchema = z.object({
  square: SquareSchema,
  type: z.enum([
    'last-move',
    'selected',
    'correct',
    'incorrect',
    'hint',
    'info',
    'attack',
    'defense',
    'custom',
  ]),
  color: z.string().optional(),
});

export const HintsSchema = z.object({
  level1: z.string().min(1).optional(),
  level2: z.string().min(1).optional(),
  level3: z.string().min(1).optional(),
});
