import { z } from 'zod';
import {
  BoardArrowSchema,
  ColorSchema,
  DifficultySchema,
  FenStringSchema,
  HintsSchema,
  SquareHighlightSchema,
  SquareSchema,
  StableIdSchema,
  UciMoveSchema,
} from './common.schema';
import { QuestionSchema } from './question.schema';

export const LessonFlowItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('step'), id: StableIdSchema }),
  z.object({ kind: z.literal('question'), id: StableIdSchema }),
]);

export const LessonStepSchema = z.object({
  stepId: StableIdSchema,
  title: z.string().min(1),
  body: z.string().min(1),
  fen: FenStringSchema,
  orientation: ColorSchema.default('w'),
  arrows: z.array(BoardArrowSchema).default([]),
  highlights: z.array(SquareHighlightSchema).default([]),
  /** 解説ステップ内で前後再生できるデモ手順 (UCI) */
  demoMoves: z.array(UciMoveSchema).default([]),
  /** デモ手順の各半手インデックス (1始まり文字列キーまたは数値キー) に対する補足コメント */
  demoMoveComments: z.record(z.string(), z.string()).default({}),
  /** 指定された手をユーザーが指すことで次に進むステップ */
  requiredMove: UciMoveSchema.optional(),
  /** 誘導着手で複数手を許容する場合の配列 */
  acceptedRequiredMoves: z.array(UciMoveSchema).optional(),
  requiredMoveFeedback: z
    .object({
      correct: z.string().optional(),
      incorrect: z.string().optional(),
    })
    .optional(),
  hints: HintsSchema.default({}),
  /** requiredMove の駒選択制限 */
  allowedFromSquares: z.array(SquareSchema).optional(),
  /** ユーザー着手後に自動再生する相手の応手 */
  autoOpponentMove: UciMoveSchema.optional(),
  /** この局面から自由研究モードで動かせるか */
  allowFreeExplore: z.boolean().default(true),
});

export const LessonSchema = z.object({
  lessonId: StableIdSchema,
  schemaVersion: z.number().int().positive().default(1),
  contentVersion: z.number().int().positive().default(1),
  categoryId: StableIdSchema,
  chapterId: StableIdSchema,
  title: z.string().min(1),
  titleEn: z.string().min(1),
  description: z.string().min(1),
  objectives: z.array(z.string().min(1)).min(1),
  difficulty: DifficultySchema,
  prerequisites: z.array(StableIdSchema).default([]),
  tags: z.array(z.string()).default([]),
  steps: z.array(LessonStepSchema).min(1),
  questions: z.array(QuestionSchema).default([]),
  /** 解説と問題を任意順序で混在再生したい場合の参照順序（省略時は steps -> questions 順） */
  flow: z.array(LessonFlowItemSchema).optional(),
  relatedLessons: z.array(StableIdSchema).default([]),
  sources: z.array(z.string()).default([]),
});

export type LessonFlowItem = z.infer<typeof LessonFlowItemSchema>;
export type LessonStep = z.infer<typeof LessonStepSchema>;
export type Lesson = z.infer<typeof LessonSchema>;
