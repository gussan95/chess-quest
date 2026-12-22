import Dexie, { type Table } from 'dexie';
import type {
  AnalysisRecord,
  AppMetaRecord,
  BookmarkRecord,
  GameRecord,
  KnowledgeProgressRecord,
  LessonProgressRecord,
  LessonSessionSnapshot,
  MasteryAssessmentRecord,
  QuestionAttemptRecord,
  QuestionHistoryRecord,
  RepertoireRecord,
  ReviewQueueRecord,
  SettingRecord,
} from './types';

export const DB_NAME = 'chess_quest_db';
export const CURRENT_DB_SCHEMA_VERSION = 4;

export class ChessQuestDB extends Dexie {
  appMeta!: Table<AppMetaRecord, string>;
  lessonProgress!: Table<LessonProgressRecord, string>;
  questionHistory!: Table<QuestionHistoryRecord, number>;
  questionAttempts!: Table<QuestionAttemptRecord, number>;
  lessonSessions!: Table<LessonSessionSnapshot, string>;
  masteryAssessments!: Table<MasteryAssessmentRecord, string>;
  knowledgeProgress!: Table<KnowledgeProgressRecord, string>;
  reviewQueue!: Table<ReviewQueueRecord, string>;
  games!: Table<GameRecord, string>;
  analyses!: Table<AnalysisRecord, string>;
  bookmarks!: Table<BookmarkRecord, string>;
  repertoire!: Table<RepertoireRecord, string>;
  settings!: Table<SettingRecord, string>;

  constructor(name: string = DB_NAME) {
    super(name);

    // Version 1 (Phase 1): 絶対に変更・削除しない
    this.version(1).stores({
      appMeta: 'key',
      lessonProgress: 'lessonId, status, nextReviewAt, updatedAt',
      questionHistory: '++id, questionId, lessonId, answeredAt',
      reviewQueue: 'reviewId, itemType, targetId, nextReviewAt',
      games: 'gameId, source, externalGameId, playedAt, updatedAt',
      analyses: 'gameId, analyzedAt',
      bookmarks: 'bookmarkId, fen, createdAt',
      repertoire: 'entryId, color, positionKey, updatedAt',
      settings: 'key',
    });

    // Version 2 (Phase 2): 進行中セッション・試行単位履歴の非破壊追加
    this.version(2)
      .stores({
        appMeta: 'key',
        lessonProgress: 'lessonId, status, nextReviewAt, updatedAt',
        questionHistory: '++id, historyKey, questionId, lessonId, sessionId, answeredAt',
        questionAttempts: '++id, &attemptKey, questionId, lessonId, sessionId, attemptedAt',
        lessonSessions: 'lessonId, updatedAt',
        reviewQueue: 'reviewId, itemType, targetId, nextReviewAt',
        games: 'gameId, source, externalGameId, playedAt, updatedAt',
        analyses: 'gameId, analyzedAt',
        bookmarks: 'bookmarkId, fen, createdAt',
        repertoire: 'entryId, color, positionKey, updatedAt',
        settings: 'key',
      })
      .upgrade(async (tx) => {
        // 既存の Phase 1 questionHistory レコードがあれば欠損フィールドを非破壊補完する
        await tx
          .table('questionHistory')
          .toCollection()
          .modify((rec: Partial<QuestionHistoryRecord>) => {
            if (rec.isFirstAttempt === undefined) {
              rec.isFirstAttempt = Boolean(rec.isCorrect);
            }
            if (rec.attemptCount === undefined) {
              rec.attemptCount = 1;
            }
            if (rec.hintUsedCount === undefined) {
              rec.hintUsedCount = (rec.hintLevelUsed ?? 0) > 0 ? 1 : 0;
            }
            if (rec.isFirstAttemptCorrect === undefined) {
              rec.isFirstAttemptCorrect = Boolean(rec.isCorrect) && (rec.hintLevelUsed ?? 0) === 0;
            }
            if (rec.skipped === undefined) {
              rec.skipped = false;
            }
          });
      });

    // Version 3 (Phase 3): 習得確認テスト履歴テーブルを非破壊追加
    this.version(3).stores({
      appMeta: 'key',
      lessonProgress: 'lessonId, status, nextReviewAt, updatedAt',
      questionHistory: '++id, historyKey, questionId, lessonId, sessionId, answeredAt',
      questionAttempts: '++id, &attemptKey, questionId, lessonId, sessionId, attemptedAt',
      lessonSessions: 'lessonId, updatedAt',
      masteryAssessments: 'assessmentId, scopeType, targetId, lessonId, passed, completedAt',
      reviewQueue: 'reviewId, itemType, targetId, nextReviewAt',
      games: 'gameId, source, externalGameId, playedAt, updatedAt',
      analyses: 'gameId, analyzedAt',
      bookmarks: 'bookmarkId, fen, createdAt',
      repertoire: 'entryId, color, positionKey, updatedAt',
      settings: 'key',
    });

    // Version 4 (Phase 4 / Stage 5準備): 知識単位の長期記憶定着テーブルを非破壊追加
    this.version(4).stores({
      appMeta: 'key',
      lessonProgress: 'lessonId, status, nextReviewAt, updatedAt',
      questionHistory: '++id, historyKey, questionId, lessonId, sessionId, answeredAt',
      questionAttempts: '++id, &attemptKey, questionId, lessonId, sessionId, attemptedAt',
      lessonSessions: 'lessonId, updatedAt',
      masteryAssessments: 'assessmentId, scopeType, targetId, lessonId, passed, completedAt',
      knowledgeProgress: 'knowledgeId, knowledgeType, learningState, nextReviewAt, updatedAt',
      reviewQueue: 'reviewId, itemType, targetId, nextReviewAt',
      games: 'gameId, source, externalGameId, playedAt, updatedAt',
      analyses: 'gameId, analyzedAt',
      bookmarks: 'bookmarkId, fen, createdAt',
      repertoire: 'entryId, color, positionKey, updatedAt',
      settings: 'key',
    });
  }
}

export function createChessQuestDB(name: string = DB_NAME): ChessQuestDB {
  return new ChessQuestDB(name);
}

export const db = createChessQuestDB(DB_NAME);
