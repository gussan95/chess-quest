import { z } from 'zod';
import {
  BoardArrowSchema,
  ColorSchema,
  DifficultyLevelSchema,
  DifficultySchema,
  FenStringSchema,
  HintsSchema,
  LessonVerificationSchema,
  SkillTagSchema,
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

export const LearningObjectiveSchema = z.object({
  objectiveId: StableIdSchema,
  label: z.string().min(1),
  required: z.boolean().default(true),
  requiredQuestionIds: z.array(StableIdSchema).optional(),
  requiredSkillTags: z.array(SkillTagSchema).optional(),
  minAccuracy: z.number().min(0).max(100).default(50),
});

export const AssessmentPoolGroupSchema = z.object({
  groupId: StableIdSchema,
  label: z.string().min(1),
  drawCount: z.number().int().positive(),
  requiredMinCorrect: z.number().int().min(0).default(0),
});

export const AssessmentConfigSchema = z.object({
  passThresholdPercent: z.number().min(1).max(100).default(80),
  drawCount: z.number().int().positive(),
  disallowHints: z.boolean().default(true),
  disallowReveal: z.boolean().default(true),
  hideThemeLabel: z.boolean().default(true),
  targetCourseId: StableIdSchema.optional(),
  poolGroups: z.array(AssessmentPoolGroupSchema).default([]),
});

export const DifficultyFactorsSchema = z.object({
  prerequisites: z.number().int().min(1).max(5),
  recognition: z.number().int().min(1).max(5),
  candidates: z.number().int().min(1).max(5),
  defense: z.number().int().min(1).max(5),
  combination: z.number().int().min(1).max(5),
  evaluation: z.number().int().min(1).max(5),
});

export const LessonSchema = z.object({
  lessonId: StableIdSchema,
  schemaVersion: z.number().int().positive().default(1),
  contentVersion: z.number().int().positive().default(1),
  categoryId: StableIdSchema,
  courseId: StableIdSchema.optional(),
  chapterId: StableIdSchema.optional(),
  lessonKind: z.enum(['standard', 'mastery_assessment']).default('standard'),
  title: z.string().min(1),
  titleEn: z.string().min(1),
  description: z.string().min(1),
  objectives: z.array(z.string().min(1)).min(1),
  learningObjectives: z.array(LearningObjectiveSchema).optional(),
  difficulty: DifficultySchema,
  difficultyLevel: DifficultyLevelSchema.optional(),
  difficultyFactors: DifficultyFactorsSchema.optional(),
  prerequisites: z.array(StableIdSchema).default([]),
  tags: z.array(z.string()).default([]),
  skillTags: z.array(SkillTagSchema).default([]),
  side: z.enum(['w', 'b', 'both']).optional(),
  /** 混合トレーニングなど、回答確定前に戦術テーマ名や事前詳細を露出させないフラグ */
  hideThemeLabel: z.boolean().optional(),
  assessmentConfig: AssessmentConfigSchema.optional(),
  verification: LessonVerificationSchema.optional(),
  steps: z.array(LessonStepSchema).min(1),
  questions: z.array(QuestionSchema).default([]),
  /** 解説と問題を任意順序で混在再生したい場合の参照順序（省略時は steps -> questions 順） */
  flow: z.array(LessonFlowItemSchema).optional(),
  relatedLessons: z.array(StableIdSchema).default([]),
  sources: z.array(z.string()).default([]),
});

export type LearningObjective = z.infer<typeof LearningObjectiveSchema>;
export type AssessmentPoolGroup = z.infer<typeof AssessmentPoolGroupSchema>;
export type AssessmentConfig = z.infer<typeof AssessmentConfigSchema>;
export type DifficultyFactors = z.infer<typeof DifficultyFactorsSchema>;
export type LessonFlowItem = z.infer<typeof LessonFlowItemSchema>;
export type LessonStep = z.infer<typeof LessonStepSchema>;
export type Lesson = z.infer<typeof LessonSchema>;
