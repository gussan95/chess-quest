import { z } from 'zod';
import {
  BoardArrowSchema,
  ColorSchema,
  FenStringSchema,
  HintsSchema,
  SkillTagSchema,
  SourceMetadataSchema,
  SquareHighlightSchema,
  SquareSchema,
  StableIdSchema,
  UciMoveSchema,
} from './common.schema';

export interface OpponentReplyBranch {
  move: string;
  comment?: string;
  arrows?: z.infer<typeof BoardArrowSchema>[];
  highlights?: z.infer<typeof SquareHighlightSchema>[];
  next: PlayerMoveNode[];
}

export interface PlayerMoveNode {
  move: string;
  comment?: string;
  isAlternative?: boolean;
  replies?: OpponentReplyBranch[];
}

export const OpponentReplyBranchSchema: z.ZodType<OpponentReplyBranch> = z.lazy(() =>
  z.object({
    move: UciMoveSchema,
    comment: z.string().optional(),
    arrows: z.array(BoardArrowSchema).optional(),
    highlights: z.array(SquareHighlightSchema).optional(),
    next: z.array(PlayerMoveNodeSchema),
  }),
);

export const PlayerMoveNodeSchema: z.ZodType<PlayerMoveNode> = z.lazy(() =>
  z.object({
    move: UciMoveSchema,
    comment: z.string().optional(),
    isAlternative: z.boolean().optional(),
    replies: z.array(OpponentReplyBranchSchema).optional(),
  }),
);

export const PracticeScriptEntrySchema = z.object({
  moves: z.array(UciMoveSchema).min(1),
  selection: z.enum(['first', 'random']).default('first'),
  comment: z.string().optional(),
});

export const PracticeScriptConfigSchema = z.object({
  byMoveHistory: z.record(z.string(), PracticeScriptEntrySchema).optional(),
  byPositionKey: z.record(z.string(), PracticeScriptEntrySchema).optional(),
});

export const DuplicateClassificationSchema = z.enum([
  'canonical',
  'exact-duplicate',
  'substantial-isomorph',
  'educational-variation',
  'distinct-purpose',
  'opening-exception',
]);
export type DuplicateClassification = z.infer<typeof DuplicateClassificationSchema>;

export const QuestionUsageClassificationSchema = z.enum([
  'primary',
  'review-only',
  'archived',
  'assessment',
]);
export type QuestionUsageClassification = z.infer<typeof QuestionUsageClassificationSchema>;

export type PracticeScriptEntry = z.infer<typeof PracticeScriptEntrySchema>;
export type PracticeScriptConfig = z.infer<typeof PracticeScriptConfigSchema>;

const BaseQuestionFields = {
  questionId: StableIdSchema,
  role: z.enum(['check', 'application', 'practice', 'standalone']).default('check'),
  fen: FenStringSchema,
  orientation: ColorSchema.default('w'),
  /** Lichess問題形式のように、初期FENから1手自動再生してから回答を開始する場合に指定 */
  initialOpponentMove: UciMoveSchema.optional(),
  instruction: z.string().min(1),
  /** モバイル盤面上部に表示する短い指示文（任意・未指定時は instruction を使用） */
  shortInstruction: z.string().min(1).optional(),
  /** ポップアップや詳細表示に使う詳しい問題文・条件（任意・未指定時は instruction を使用） */
  detailInstruction: z.string().min(1).optional(),
  explanation: z.string().min(1),
  hints: HintsSchema.default({}),
  feedback: z
    .object({
      correct: z.string().min(1),
      incorrect: z.string().min(1),
      specificIncorrect: z.record(z.string(), z.string()).optional(),
      mistakeTags: z.record(z.string(), z.array(z.string())).optional(),
    })
    .optional(),
  arrows: z.array(BoardArrowSchema).default([]),
  highlights: z.array(SquareHighlightSchema).default([]),
  explanationArrows: z.array(BoardArrowSchema).default([]),
  explanationHighlights: z.array(SquareHighlightSchema).default([]),
  allowSkip: z.boolean().default(true),
  tags: z.array(z.string()).default([]),
  /** 問題の教育的目的（正誤基準・Stockfish検証方針と照合） */
  questionPurpose: z
    .enum([
      'execute-tactic',
      'reproduce-opening',
      'find-best-move',
      'choose-reasonable',
      'understand-threat',
      'judge-validity',
    ])
    .optional(),
  /** 学習ステップフェーズ */
  stepPhase: z
    .enum(['concept', 'demo', 'guided', 'check', 'application', 'defense', 'practical', 'mastery'])
    .optional(),
  /** 将来の棋譜分析・弱点連携用安定スキルタグ */
  skillTags: z.array(SkillTagSchema).optional(),
  /** 対応する学習目標 ID */
  objectiveIds: z.array(StableIdSchema).optional(),
  /** 確認テストの出題グループID */
  poolGroup: z.string().min(1).optional(),
  /** 意図的な比較問題で同一FENを許可するフラグ */
  allowDuplicateFen: z.boolean().optional(),
  /** 問題内容の版番号（未指定時は 1 相当。修正・差し替え時にインクリメント） */
  questionVersion: z.number().int().min(1).optional(),
  /** この版未満の過去回答を「旧版不備による無効評価」として区別するしきい値 */
  invalidatedBeforeVersion: z.number().int().min(2).optional(),
  /** 旧版履歴を無効評価として区別する理由 */
  invalidationNote: z.string().min(1).optional(),
  source: z.string().optional(),
  /** Phase 3R/4: 重複管理・計算力・知識単位メタデータ（すべて後方互換オプショナル） */
  patternId: z.string().min(1).optional(),
  variantId: z.string().min(1).optional(),
  requiredCalculationMoves: z.number().int().min(1).optional(),
  tacticalMotifs: z.array(z.string()).optional(),
  knowledgeIds: z.array(StableIdSchema).optional(),
  calculationMode: z
    .enum(['guided', 'calculate', 'predict-line', 'practical-response'])
    .optional(),
  sourceMetadata: SourceMetadataSchema.optional(),
  /** v0.5.1: 重複管理・出題区分メタデータ（後方互換オプショナル） */
  canonicalQuestionId: StableIdSchema.optional(),
  duplicateClassification: DuplicateClassificationSchema.optional(),
  duplicateReason: z.string().min(1).optional(),
  usageClassification: z.array(QuestionUsageClassificationSchema).min(1).optional(),
};

/** Type A: 単一着手問題（複数正解手許容） */
export const SingleMoveQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('single-move'),
  acceptedMoves: z.array(UciMoveSchema).min(1),
  allowedFromSquares: z.array(SquareSchema).optional(),
  moveComments: z.record(z.string(), z.string()).optional(),
});

/** Type B: 連続着手問題（統一再帰ツリー：複数正解・複数応手・途中分岐対応） */
export const SequenceQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('sequence'),
  solutionLines: z.array(PlayerMoveNodeSchema).min(1),
  replySelection: z.enum(['first', 'random']).default('first'),
});

/** Type C: マス選択問題 */
export const SelectSquareQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('select-square'),
  acceptedSquares: z.array(SquareSchema).min(1),
  multiSelect: z.boolean().default(false),
});

/** Type D: 駒選択問題 */
export const SelectPieceQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('select-piece'),
  acceptedPieces: z.array(SquareSchema).min(1),
  multiSelect: z.boolean().default(false),
});

/** Type E: 選択式問題 */
export const MultipleChoiceQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('multiple-choice'),
  options: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        explanation: z.string().optional(),
      }),
    )
    .min(2),
  correctOptionIds: z.array(z.string().min(1)).min(1),
});

/** Type F: 予測問題（相手の次手または狙いの予測） */
export const PredictQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('predict'),
  answerMode: z.enum(['move', 'choice']),
  acceptedMoves: z.array(UciMoveSchema).optional(),
  options: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().min(1),
        explanation: z.string().optional(),
      }),
    )
    .optional(),
  correctOptionIds: z.array(z.string().min(1)).optional(),
});

/** Type G: 実践型問題（スクリプト応手または将来のStockfish対戦で目標達成） */
export const PracticeQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('practice'),
  successConditions: z.object({
    goal: z.enum(['checkmate', 'promote', 'draw', 'win-material', 'maintain-eval']),
    minEvalCp: z.number().optional(),
    maxMoves: z.number().int().positive().optional(),
    targetPieceCountGain: z.number().int().optional(),
  }),
  comSkillLevel: z.number().int().min(0).max(20).optional(),
  scriptConfig: PracticeScriptConfigSchema.optional(),
});

/** Type H: 自由研究 */
export const FreeStudyQuestionSchema = z.object({
  ...BaseQuestionFields,
  type: z.literal('free-study'),
  suggestedLines: z.array(z.array(UciMoveSchema)).default([]),
});

export const QuestionSchema = z.discriminatedUnion('type', [
  SingleMoveQuestionSchema,
  SequenceQuestionSchema,
  SelectSquareQuestionSchema,
  SelectPieceQuestionSchema,
  MultipleChoiceQuestionSchema,
  PredictQuestionSchema,
  PracticeQuestionSchema,
  FreeStudyQuestionSchema,
]);

export type Question = z.infer<typeof QuestionSchema>;
export type QuestionType = Question['type'];
