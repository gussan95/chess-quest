import type { BoardThemeId, PieceSetId } from '@/components/ChessBoard/types';
import type { QuestionType } from '@/data/schemas';
import type { Square } from '@/engine/chessRules/types';

export type AppThemeMode = 'dark' | 'light';

export type LessonStatus =
  | 'unstarted'
  | 'in_progress'
  | 'completed'
  | 'review_due'
  | 'mastered';

export type CompletionMethod = 'completed' | 'test-skip' | 'manual-skip' | null;

export interface AppMetaRecord {
  key: string;
  value: string | number;
  updatedAt: string;
}

export interface LessonProgressRecord {
  lessonId: string;
  status: LessonStatus;
  studyCount: number;
  correctCount: number;
  incorrectCount: number;
  hintUsedCount: number;
  firstAttemptAccuracy: number | null;
  completionMethod: CompletionMethod;
  /** ユーザーが最後に学習した教材コンテンツのバージョン（DBスキーマバージョンとは別管理） */
  lastContentVersion: number;
  lastStepIndex: number;
  /** ステップ/問題ID ベースの途中位置（Phase 2 追加・オプショナル後方互換） */
  lastItemId?: string;
  /** 0〜100 の習熟度 */
  mastery: number;
  lastStudiedAt: string | null;
  nextReviewAt: string | null;
  updatedAt: string;
}

export interface QuestionHistoryRecord {
  id?: number;
  /** 二重保存防止用の冪等キー (sessionId::questionId) */
  historyKey?: string;
  sessionId?: string;
  questionId: string;
  lessonId: string | null;
  questionType?: QuestionType;
  tags?: string[];
  /** 初回回答のみで正解したか */
  isFirstAttempt: boolean;
  /** 総試行回数（20試行上限を超えても正確にカウント） */
  attemptCount: number;
  /** 使用したヒント数 */
  hintUsedCount: number;
  /** 使用した最大ヒントレベル */
  hintLevelUsed: 0 | 1 | 2 | 3;
  /** 初回回答かつ正解か（複数回後の正解と明確に区別） */
  isFirstAttemptCorrect: boolean;
  /** 最終的な正誤 */
  isCorrect: boolean;
  /** スキップの有無 */
  skipped: boolean;
  durationMs: number;
  answeredAt: string;
}

export interface QuestionAttemptRecord {
  id?: number;
  /** 二重保存防止ユニークキー: `${sessionId}::${questionId}::${attemptIndex}` */
  attemptKey: string;
  sessionId: string;
  questionId: string;
  lessonId: string | null;
  attemptIndex: number;
  submittedMoveUci?: string;
  submittedValues?: string[];
  isCorrect: boolean;
  hintLevelAtAttempt: 0 | 1 | 2 | 3;
  mistakeTags: string[];
  fenAtAttempt: string;
  attemptedAt: string;
}

export type SessionAnswerState =
  | 'idle'
  | 'in_progress'
  | 'incorrect'
  | 'solved'
  | 'revealed'
  | 'skipped'
  | 'unsupported';

export interface SessionItemResult {
  itemId: string;
  kind: 'step' | 'question';
  completed: boolean;
  isCorrect: boolean | null;
  isFirstAttemptCorrect: boolean | null;
  attemptCount: number;
  hintUsedCount: number;
  maxHintLevelUsed: 0 | 1 | 2 | 3;
  skipped: boolean;
  durationMs: number;
}

export interface LessonSessionSnapshot {
  lessonId: string;
  sessionId: string;
  /** 非同期保存の順序保証・競合防止用単調増加番号 */
  revision: number;
  /** 完了・リセット済みトゥームストーン（遅延保存による復活を防止） */
  closed: boolean;
  contentVersion: number;
  currentIndex: number;
  currentItemId: string;
  currentItemKind: 'step' | 'question';
  currentFen: string;
  moveHistory: string[];
  stepDemoIndex: number;
  stepRequiredCompleted: boolean;
  answerState: SessionAnswerState;
  attemptCount: number;
  maxHintLevelUsed: 0 | 1 | 2 | 3;
  hintUsedCountInItem: number;
  selectedSquares: Square[];
  selectedOptionIds: string[];
  /** Type B の分岐確定パス (UCI列) */
  sequencePath: string[];
  /** Type B / G の確定済み応手キャッシュ（再開時の再抽選防止） */
  resolvedPracticeReplies: Record<string, string>;
  initialAutoMovePlayed: boolean;
  completedItemIds: string[];
  itemResults: Record<string, SessionItemResult>;
  startedAt: string;
  updatedAt: string;
}

export interface ReviewQueueRecord {
  reviewId: string;
  itemType: 'lesson' | 'question' | 'opening' | 'bookmark';
  targetId: string;
  intervalDays: number;
  easeFactor: number;
  repetition: number;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  updatedAt: string;
}

export type GameSource = 'local' | 'com' | 'pgn-import' | 'chesscom';

export interface GameRecord {
  gameId: string;
  source: GameSource;
  /** 外部サイト（Chess.com 等）取り込み時の重複防止用ID */
  externalGameId: string | null;
  title: string;
  pgn: string;
  initialFen: string;
  whiteName: string;
  blackName: string;
  result: string;
  playedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AnalysisRecord {
  gameId: string;
  engineName: string;
  depth: number;
  summaryJson: string;
  analyzedAt: string;
}

export interface BookmarkRecord {
  bookmarkId: string;
  fen: string;
  title: string;
  note: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface RepertoireRecord {
  entryId: string;
  color: 'w' | 'b';
  /** トランスポジションを考慮した正規化局面キー */
  positionKey: string;
  fen: string;
  recommendedMoves: string[];
  note: string;
  isFavorite: boolean;
  updatedAt: string;
}

export interface AppSettings {
  theme: AppThemeMode;
  boardTheme: BoardThemeId;
  pieceSet: PieceSetId;
  showCoordinates: boolean;
  soundEnabled: boolean;
  animationEnabled: boolean;
}

export interface SettingRecord {
  key: 'app_settings';
  value: AppSettings;
  updatedAt: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'dark',
  boardTheme: 'classic-green',
  pieceSet: 'staunton-classic',
  showCoordinates: true,
  soundEnabled: true,
  animationEnabled: true,
};
