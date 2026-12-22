import type { Square } from '@/engine/chessRules/types';
import { CURRENT_DB_SCHEMA_VERSION, type ChessQuestDB, db as defaultDb } from '../database/db';
import type { LessonSessionSnapshot, QuestionHistoryRecord } from '../database/types';
import { syncThemeToLocalCache } from '../repositories/settingsRepository';
import { BackupEnvelopeSchema, type BackupEnvelope } from './backupSchema';

export type BackupImportMode = 'merge' | 'replace';

export type BackupValidationResult =
  | { ok: true; data: BackupEnvelope }
  | { ok: false; error: string };

export type BackupImportResult =
  | {
      ok: true;
      mode: BackupImportMode;
      counts: {
        lessonProgress: number;
        questionHistory: number;
        questionAttempts: number;
        lessonSessions: number;
        masteryAssessments: number;
        knowledgeProgress: number;
        reviewQueue: number;
        games: number;
        analyses: number;
        bookmarks: number;
        repertoire: number;
        settings: number;
      };
    }
  | { ok: false; error: string };

function normalizeQuestionHistoryRecord(
  h: BackupEnvelope['tables']['questionHistory'][number],
): Omit<QuestionHistoryRecord, 'id'> {
  return {
    historyKey: h.historyKey,
    sessionId: h.sessionId,
    questionId: h.questionId,
    lessonId: h.lessonId,
    lessonContentVersion: h.lessonContentVersion,
    questionVersion: h.questionVersion,
    evaluationStatus: h.evaluationStatus,
    invalidationReason: h.invalidationReason,
    questionType: h.questionType,
    tags: h.tags,
    skillTags: h.skillTags,
    revealedSolution: h.revealedSolution ?? false,
    isFirstAttempt: h.isFirstAttempt ?? h.isCorrect,
    attemptCount: h.attemptCount ?? 1,
    hintUsedCount: h.hintUsedCount ?? (h.hintLevelUsed > 0 ? 1 : 0),
    hintLevelUsed: h.hintLevelUsed,
    isFirstAttemptCorrect:
      h.isFirstAttemptCorrect ?? (h.isCorrect && h.hintLevelUsed === 0),
    isCorrect: h.isCorrect,
    skipped: h.skipped ?? false,
    durationMs: h.durationMs,
    answeredAt: h.answeredAt,
  };
}

function normalizeLessonSessionRecord(
  s: BackupEnvelope['tables']['lessonSessions'][number],
): LessonSessionSnapshot {
  return {
    ...s,
    selectedSquares: s.selectedSquares as Square[],
  };
}

export function validateBackupPayload(rawJson: string): BackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'JSONの形式が正しくありません。ファイル内容を確認してください。' };
  }

  const result = BackupEnvelopeSchema.safeParse(parsed);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const pathStr = firstIssue?.path.join('.') || 'root';
    return {
      ok: false,
      error: `バックアップデータの構造が不正です（${pathStr}: ${firstIssue?.message ?? '形式エラー'}）。既存データは変更されていません。`,
    };
  }

  return { ok: true, data: result.data };
}

export async function exportAllData(database: ChessQuestDB = defaultDb): Promise<string> {
  const envelope = await database.transaction(
    'r',
    [
      database.lessonProgress,
      database.questionHistory,
      database.questionAttempts,
      database.lessonSessions,
      database.masteryAssessments,
      database.knowledgeProgress,
      database.reviewQueue,
      database.games,
      database.analyses,
      database.bookmarks,
      database.repertoire,
      database.settings,
    ],
    async () => {
      const [
        lessonProgress,
        questionHistory,
        questionAttempts,
        lessonSessions,
        masteryAssessments,
        knowledgeProgress,
        reviewQueue,
        games,
        analyses,
        bookmarks,
        repertoire,
        settings,
      ] = await Promise.all([
        database.lessonProgress.toArray(),
        database.questionHistory.toArray(),
        database.questionAttempts.toArray(),
        database.lessonSessions.toArray(),
        database.masteryAssessments.toArray(),
        database.knowledgeProgress.toArray(),
        database.reviewQueue.toArray(),
        database.games.toArray(),
        database.analyses.toArray(),
        database.bookmarks.toArray(),
        database.repertoire.toArray(),
        database.settings.toArray(),
      ]);

      const payload: BackupEnvelope = {
        app: 'chess-quest',
        backupFormatVersion: 4,
        dbSchemaVersion: CURRENT_DB_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        tables: {
          lessonProgress,
          questionHistory,
          questionAttempts,
          lessonSessions,
          masteryAssessments,
          knowledgeProgress,
          reviewQueue,
          games,
          analyses,
          bookmarks,
          repertoire,
          settings: settings.filter((s) => s.key === 'app_settings'),
        },
      };

      return payload;
    },
  );

  return JSON.stringify(envelope, null, 2);
}

/**
 * バックアップを検証したうえでトランザクション内で復元する。
 * Phase 1 (v1) と Phase 2 (v2) の両方のバックアップ形式を互換受理する。
 * 検証失敗または例外発生時は既存データを一切変更しない。
 */
export async function importBackupData(
  rawJson: string,
  mode: BackupImportMode = 'merge',
  database: ChessQuestDB = defaultDb,
): Promise<BackupImportResult> {
  const validation = validateBackupPayload(rawJson);
  if (!validation.ok) {
    return validation;
  }

  const { tables } = validation.data;
  const normalizedHistories = tables.questionHistory.map(normalizeQuestionHistoryRecord);
  const normalizedSessions = tables.lessonSessions.map(normalizeLessonSessionRecord);

  try {
    await database.transaction(
      'rw',
      [
        database.lessonProgress,
        database.questionHistory,
        database.questionAttempts,
        database.lessonSessions,
        database.masteryAssessments,
        database.knowledgeProgress,
        database.reviewQueue,
        database.games,
        database.analyses,
        database.bookmarks,
        database.repertoire,
        database.settings,
      ],
      async () => {
        if (mode === 'replace') {
          await Promise.all([
            database.lessonProgress.clear(),
            database.questionHistory.clear(),
            database.questionAttempts.clear(),
            database.lessonSessions.clear(),
            database.masteryAssessments.clear(),
            database.knowledgeProgress.clear(),
            database.reviewQueue.clear(),
            database.games.clear(),
            database.analyses.clear(),
            database.bookmarks.clear(),
            database.repertoire.clear(),
            database.settings.clear(),
          ]);

          await Promise.all([
            database.lessonProgress.bulkPut(tables.lessonProgress),
            database.questionHistory.bulkPut(normalizedHistories),
            database.questionAttempts.bulkPut(
              tables.questionAttempts.map(({ id: _omit, ...rest }) => rest),
            ),
            database.lessonSessions.bulkPut(normalizedSessions),
            database.masteryAssessments.bulkPut(tables.masteryAssessments),
            database.knowledgeProgress.bulkPut(tables.knowledgeProgress ?? []),
            database.reviewQueue.bulkPut(tables.reviewQueue),
            database.games.bulkPut(tables.games),
            database.analyses.bulkPut(tables.analyses),
            database.bookmarks.bulkPut(tables.bookmarks),
            database.repertoire.bulkPut(tables.repertoire),
            database.settings.bulkPut(tables.settings),
          ]);
          return;
        }

        // merge モード: 既存データを残しつつ、新しいレコードや重複しないレコードを安全に統合
        for (const lp of tables.lessonProgress) {
          const existing = await database.lessonProgress.get(lp.lessonId);
          if (!existing || lp.updatedAt >= existing.updatedAt) {
            await database.lessonProgress.put(lp);
          }
        }

        const existingHistory = await database.questionHistory.toArray();
        const existingHistoryKeys = new Set(
          existingHistory.map(
            (h) => h.historyKey ?? `${h.questionId}::${h.answeredAt}`,
          ),
        );
        const newHistoryItems = normalizedHistories.filter((h) => {
          const key = h.historyKey ?? `${h.questionId}::${h.answeredAt}`;
          return !existingHistoryKeys.has(key);
        });
        if (newHistoryItems.length > 0) {
          await database.questionHistory.bulkAdd(newHistoryItems);
        }

        for (const att of tables.questionAttempts) {
          const existingAtt = await database.questionAttempts
            .where('attemptKey')
            .equals(att.attemptKey)
            .first();
          if (!existingAtt) {
            const { id: _omit, ...rest } = att;
            await database.questionAttempts.add(rest);
          }
        }

        for (const sess of normalizedSessions) {
          const existingSess = await database.lessonSessions.get(sess.lessonId);
          if (!existingSess || sess.updatedAt >= existingSess.updatedAt) {
            await database.lessonSessions.put(sess);
          }
        }

        for (const ma of tables.masteryAssessments) {
          const existingMa = await database.masteryAssessments.get(ma.assessmentId);
          if (!existingMa || ma.completedAt >= existingMa.completedAt) {
            await database.masteryAssessments.put(ma);
          }
        }

        for (const kp of tables.knowledgeProgress ?? []) {
          const existingKp = await database.knowledgeProgress.get(kp.knowledgeId);
          if (!existingKp || kp.updatedAt >= existingKp.updatedAt) {
            await database.knowledgeProgress.put(kp);
          }
        }

        for (const rq of tables.reviewQueue) {
          const existing = await database.reviewQueue.get(rq.reviewId);
          if (!existing || rq.updatedAt >= existing.updatedAt) {
            await database.reviewQueue.put(rq);
          }
        }

        for (const g of tables.games) {
          if (g.externalGameId) {
            const dupExternal = await database.games
              .where('externalGameId')
              .equals(g.externalGameId)
              .first();
            if (dupExternal && dupExternal.gameId !== g.gameId) {
              continue;
            }
          }
          const existing = await database.games.get(g.gameId);
          if (!existing || g.updatedAt >= existing.updatedAt) {
            await database.games.put(g);
          }
        }

        for (const a of tables.analyses) {
          const existing = await database.analyses.get(a.gameId);
          if (!existing || a.analyzedAt >= existing.analyzedAt) {
            await database.analyses.put(a);
          }
        }

        for (const b of tables.bookmarks) {
          const existing = await database.bookmarks.get(b.bookmarkId);
          if (!existing || b.updatedAt >= existing.updatedAt) {
            await database.bookmarks.put(b);
          }
        }

        for (const r of tables.repertoire) {
          const existing = await database.repertoire.get(r.entryId);
          if (!existing || r.updatedAt >= existing.updatedAt) {
            await database.repertoire.put(r);
          }
        }

        for (const s of tables.settings) {
          const existing = await database.settings.get(s.key);
          if (!existing || s.updatedAt >= existing.updatedAt) {
            await database.settings.put(s);
          }
        }
      },
    );

    const latestSettings = await database.settings.get('app_settings');
    if (latestSettings) {
      syncThemeToLocalCache(latestSettings.value.theme);
    }

    return {
      ok: true,
      mode,
      counts: {
        lessonProgress: tables.lessonProgress.length,
        questionHistory: tables.questionHistory.length,
        questionAttempts: tables.questionAttempts.length,
        lessonSessions: tables.lessonSessions.length,
        masteryAssessments: tables.masteryAssessments.length,
        knowledgeProgress: (tables.knowledgeProgress ?? []).length,
        reviewQueue: tables.reviewQueue.length,
        games: tables.games.length,
        analyses: tables.analyses.length,
        bookmarks: tables.bookmarks.length,
        repertoire: tables.repertoire.length,
        settings: tables.settings.length,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `復元のトランザクション処理中にエラーが発生しました: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}
