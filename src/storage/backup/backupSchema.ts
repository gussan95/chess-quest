import { z } from 'zod';

const IsoDateTimeSchema = z.string().min(10);

export const LessonProgressBackupSchema = z.object({
  lessonId: z.string().min(1),
  status: z.enum(['unstarted', 'in_progress', 'completed', 'review_due', 'mastered']),
  studyCount: z.number().int().min(0),
  correctCount: z.number().int().min(0),
  incorrectCount: z.number().int().min(0),
  hintUsedCount: z.number().int().min(0),
  firstAttemptAccuracy: z.number().min(0).max(100).nullable(),
  completionMethod: z.enum(['completed', 'test-skip', 'manual-skip']).nullable(),
  lastContentVersion: z.number().int().min(1),
  lastStepIndex: z.number().int().min(0),
  lastItemId: z.string().optional(),
  mastery: z.number().min(0).max(100),
  masteredAt: IsoDateTimeSchema.nullable().optional(),
  masteredContentVersion: z.number().int().min(1).nullable().optional(),
  achievedObjectiveIds: z.array(z.string()).optional(),
  weakSkillTags: z.array(z.string()).optional(),
  lastStudiedAt: IsoDateTimeSchema.nullable(),
  nextReviewAt: IsoDateTimeSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});

export const QuestionHistoryBackupSchema = z.object({
  id: z.number().int().optional(),
  historyKey: z.string().optional(),
  sessionId: z.string().optional(),
  questionId: z.string().min(1),
  lessonId: z.string().nullable(),
  lessonContentVersion: z.number().int().min(1).optional(),
  questionVersion: z.number().int().min(1).optional(),
  evaluationStatus: z.enum(['valid', 'invalidated']).optional(),
  invalidationReason: z.string().optional(),
  questionType: z
    .enum([
      'single-move',
      'sequence',
      'select-square',
      'select-piece',
      'multiple-choice',
      'predict',
      'practice',
      'free-study',
    ])
    .optional(),
  tags: z.array(z.string()).optional(),
  skillTags: z.array(z.string()).optional(),
  revealedSolution: z.boolean().optional(),
  isFirstAttempt: z.boolean().optional(),
  attemptCount: z.number().int().min(0).optional(),
  hintUsedCount: z.number().int().min(0).optional(),
  hintLevelUsed: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  isFirstAttemptCorrect: z.boolean().optional(),
  isCorrect: z.boolean(),
  skipped: z.boolean().optional(),
  durationMs: z.number().min(0),
  answeredAt: IsoDateTimeSchema,
});

export const QuestionAttemptBackupSchema = z.object({
  id: z.number().int().optional(),
  attemptKey: z.string().min(1),
  sessionId: z.string().min(1),
  questionId: z.string().min(1),
  lessonId: z.string().nullable(),
  attemptIndex: z.number().int().min(1),
  submittedMoveUci: z.string().optional(),
  submittedValues: z.array(z.string()).optional(),
  isCorrect: z.boolean(),
  hintLevelAtAttempt: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  mistakeTags: z.array(z.string()),
  fenAtAttempt: z.string().min(10),
  attemptedAt: IsoDateTimeSchema,
});

const SessionItemResultBackupSchema = z.object({
  itemId: z.string().min(1),
  kind: z.enum(['step', 'question']),
  completed: z.boolean(),
  isCorrect: z.boolean().nullable(),
  isFirstAttemptCorrect: z.boolean().nullable(),
  attemptCount: z.number().int().min(0),
  hintUsedCount: z.number().int().min(0),
  maxHintLevelUsed: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  skipped: z.boolean(),
  revealedSolution: z.boolean().optional(),
  durationMs: z.number().min(0),
});

export const LessonSessionBackupSchema = z.object({
  lessonId: z.string().min(1),
  sessionId: z.string().min(1),
  revision: z.number().int().min(1),
  closed: z.boolean(),
  contentVersion: z.number().int().min(1),
  currentIndex: z.number().int().min(0),
  currentItemId: z.string(),
  currentItemKind: z.enum(['step', 'question']),
  currentFen: z.string().min(10),
  moveHistory: z.array(z.string()),
  stepDemoIndex: z.number().int().min(0),
  stepRequiredCompleted: z.boolean(),
  answerState: z.enum([
    'idle',
    'in_progress',
    'incorrect',
    'solved',
    'revealed',
    'skipped',
    'unsupported',
  ]),
  attemptCount: z.number().int().min(0),
  maxHintLevelUsed: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  hintUsedCountInItem: z.number().int().min(0),
  selectedSquares: z.array(z.string()),
  selectedOptionIds: z.array(z.string()),
  sequencePath: z.array(z.string()),
  resolvedPracticeReplies: z.record(z.string(), z.string()),
  initialAutoMovePlayed: z.boolean(),
  completedItemIds: z.array(z.string()),
  itemResults: z.record(z.string(), SessionItemResultBackupSchema),
  drawnQuestionIds: z.array(z.string()).optional(),
  unseenQuestionIds: z.array(z.string()).optional(),
  assessmentMode: z.boolean().optional(),
  startedAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export const MasteryObjectiveResultBackupSchema = z.object({
  objectiveId: z.string().min(1),
  label: z.string().min(1),
  required: z.boolean(),
  passed: z.boolean(),
  correct: z.number().int().min(0),
  total: z.number().int().min(0),
  minAccuracy: z.number().min(0).max(100),
});

export const MasteryAssessmentBackupSchema = z.object({
  assessmentId: z.string().min(1),
  scopeType: z.enum(['course', 'lesson']),
  targetId: z.string().min(1),
  lessonId: z.string().min(1),
  contentVersion: z.number().int().min(1),
  passed: z.boolean(),
  scorePercent: z.number().min(0).max(100),
  firstAttemptCorrectCount: z.number().int().min(0),
  totalQuestions: z.number().int().min(0),
  hintUsedCount: z.number().int().min(0),
  revealedCount: z.number().int().min(0),
  skippedCount: z.number().int().min(0),
  usedQuestionIds: z.array(z.string()),
  unseenQuestionIds: z.array(z.string()),
  weakSkillTags: z.array(z.string()),
  objectiveResults: z.array(MasteryObjectiveResultBackupSchema),
  evaluationStatus: z.enum(['valid', 'invalidated']).optional(),
  invalidatedQuestionIds: z.array(z.string()).optional(),
  invalidationReason: z.string().optional(),
  completedAt: IsoDateTimeSchema,
});

export const ReviewQueueBackupSchema = z.object({
  reviewId: z.string().min(1),
  itemType: z.enum(['lesson', 'question', 'opening', 'bookmark']),
  targetId: z.string().min(1),
  intervalDays: z.number().min(0),
  easeFactor: z.number().min(1),
  repetition: z.number().int().min(0),
  nextReviewAt: IsoDateTimeSchema,
  lastReviewedAt: IsoDateTimeSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});

export const GameBackupSchema = z.object({
  gameId: z.string().min(1),
  source: z.enum(['local', 'com', 'pgn-import', 'chesscom']),
  externalGameId: z.string().nullable(),
  title: z.string(),
  pgn: z.string(),
  initialFen: z.string().min(10),
  whiteName: z.string(),
  blackName: z.string(),
  result: z.string(),
  playedAt: IsoDateTimeSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export const AnalysisBackupSchema = z.object({
  gameId: z.string().min(1),
  engineName: z.string().min(1),
  depth: z.number().int().min(0),
  summaryJson: z.string(),
  analyzedAt: IsoDateTimeSchema,
});

export const BookmarkBackupSchema = z.object({
  bookmarkId: z.string().min(1),
  fen: z.string().min(10),
  title: z.string(),
  note: z.string(),
  tags: z.array(z.string()),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});

export const RepertoireBackupSchema = z.object({
  entryId: z.string().min(1),
  color: z.enum(['w', 'b']),
  positionKey: z.string().min(1),
  fen: z.string().min(10),
  recommendedMoves: z.array(z.string()),
  note: z.string(),
  isFavorite: z.boolean(),
  repertoireName: z.string().optional(),
  openingId: z.string().optional(),
  variationId: z.string().optional(),
  targetLineUci: z.array(z.string()).optional(),
  updatedAt: IsoDateTimeSchema,
});

export const KnowledgeProgressBackupSchema = z.object({
  knowledgeId: z.string().min(1),
  knowledgeType: z.enum([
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
  ]),
  learningState: z.enum(['unstarted', 'learning', 'review', 'mastered']),
  firstLearnedAt: IsoDateTimeSchema.nullable(),
  lastReviewedAt: IsoDateTimeSchema.nullable(),
  nextReviewAt: IsoDateTimeSchema.nullable(),
  reviewCount: z.number().int().min(0),
  lapseCount: z.number().int().min(0),
  stability: z.number().min(0),
  difficulty: z.number().min(1).max(10),
  schedulerVersion: z.string().min(1),
  updatedAt: IsoDateTimeSchema,
});

export const AppSettingsBackupSchema = z.object({
  key: z.literal('app_settings'),
  value: z.object({
    theme: z.enum(['dark', 'light']),
    boardTheme: z.enum(['classic-green', 'slate-blue', 'walnut-wood']),
    pieceSet: z.enum(['staunton-classic', 'staunton-modern']),
    showCoordinates: z.boolean(),
    soundEnabled: z.boolean(),
    animationEnabled: z.boolean(),
  }),
  updatedAt: IsoDateTimeSchema,
});

export const BackupEnvelopeSchema = z.object({
  app: z.literal('chess-quest'),
  backupFormatVersion: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  dbSchemaVersion: z.number().int().min(1),
  exportedAt: IsoDateTimeSchema,
  tables: z.object({
    lessonProgress: z.array(LessonProgressBackupSchema),
    questionHistory: z.array(QuestionHistoryBackupSchema),
    questionAttempts: z.array(QuestionAttemptBackupSchema).optional().default([]),
    lessonSessions: z.array(LessonSessionBackupSchema).optional().default([]),
    masteryAssessments: z.array(MasteryAssessmentBackupSchema).optional().default([]),
    knowledgeProgress: z.array(KnowledgeProgressBackupSchema).optional().default([]),
    reviewQueue: z.array(ReviewQueueBackupSchema),
    games: z.array(GameBackupSchema),
    analyses: z.array(AnalysisBackupSchema),
    bookmarks: z.array(BookmarkBackupSchema),
    repertoire: z.array(RepertoireBackupSchema),
    settings: z.array(AppSettingsBackupSchema),
  }),
});

export type BackupEnvelope = z.infer<typeof BackupEnvelopeSchema>;
