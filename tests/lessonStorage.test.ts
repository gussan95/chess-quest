import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { INITIAL_FEN } from '@/engine/chessRules';
import { exportAllData, importBackupData } from '@/storage/backup/backupService';
import { createChessQuestDB } from '@/storage/database/db';
import type { LessonSessionSnapshot } from '@/storage/database/types';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import {
  closeLessonSession,
  loadActiveLessonSession,
  saveLessonSession,
  SessionPersistenceQueue,
} from '@/storage/repositories/lessonSessionRepository';
import {
  listQuestionAttemptsBySession,
  listQuestionHistoryByLesson,
  MAX_ATTEMPTS_SAVED_PER_QUESTION_SESSION,
  recordQuestionAttempt,
  recordQuestionHistory,
} from '@/storage/repositories/questionHistoryRepository';
import { scheduleLessonReview, getReviewQueueItem } from '@/storage/repositories/reviewQueueRepository';
import {
  listMasteryAssessments,
  recordMasteryAssessment,
} from '@/storage/repositories/masteryAssessmentRepository';
import {
  getLessonProgress,
  markLessonManualSkip,
  upsertLessonProgress,
} from '@/storage/repositories/progressRepository';

function makeSnapshot(overrides: Partial<LessonSessionSnapshot> = {}): LessonSessionSnapshot {
  const now = '2026-12-08T00:00:00.000Z';
  return {
    lessonId: 'tac-fork-basics',
    sessionId: 'sess-1',
    revision: 1,
    closed: false,
    contentVersion: 1,
    currentIndex: 1,
    currentItemId: 'q-1',
    currentItemKind: 'question',
    currentFen: INITIAL_FEN,
    moveHistory: [],
    stepDemoIndex: 0,
    stepRequiredCompleted: false,
    answerState: 'idle',
    attemptCount: 0,
    maxHintLevelUsed: 0,
    hintUsedCountInItem: 0,
    selectedSquares: [],
    selectedOptionIds: [],
    sequencePath: [],
    resolvedPracticeReplies: {},
    initialAutoMovePlayed: false,
    completedItemIds: [],
    itemResults: {},
    startedAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Phase 2 ストレージ・DB v2 マイグレーション・競合防止・互換性', () => {
  it('DB version(1) から version(2) へ既存学習履歴・棋譜を破壊せずマイグレーションできる', async () => {
    const dbName = `cq-v1-to-v2-${Date.now()}`;

    // 1. Phase 1 (version 1) 相当の DB を作成しデータ投入
    const legacyDb = new Dexie(dbName);
    legacyDb.version(1).stores({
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
    await legacyDb.open();
    await legacyDb.table('lessonProgress').put({
      lessonId: 'legacy-lesson',
      status: 'completed',
      studyCount: 2,
      correctCount: 5,
      incorrectCount: 1,
      hintUsedCount: 0,
      firstAttemptAccuracy: 80,
      completionMethod: 'completed',
      lastContentVersion: 1,
      lastStepIndex: 3,
      mastery: 90,
      lastStudiedAt: '2026-12-01T00:00:00.000Z',
      nextReviewAt: null,
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    await legacyDb.table('questionHistory').add({
      questionId: 'legacy-q1',
      lessonId: 'legacy-lesson',
      isCorrect: true,
      hintLevelUsed: 0,
      durationMs: 1200,
      answeredAt: '2026-12-01T00:00:00.000Z',
    });
    legacyDb.close();

    // 2. Phase 2 (version 2) DB として開く
    const v2Db = createChessQuestDB(dbName);
    await ensureDatabaseInitialized(v2Db);

    const migratedProgress = await v2Db.lessonProgress.get('legacy-lesson');
    expect(migratedProgress?.mastery).toBe(90);
    expect(migratedProgress?.studyCount).toBe(2);

    const migratedHistories = await v2Db.questionHistory.toArray();
    expect(migratedHistories).toHaveLength(1);
    expect(migratedHistories[0].isFirstAttemptCorrect).toBe(true);
    expect(migratedHistories[0].attemptCount).toBe(1);
    expect(migratedHistories[0].skipped).toBe(false);

    await v2Db.delete();
  });

  it('Phase 1 (backupFormatVersion: 1) のバックアップ JSON を v2 DB へ正常インポートできる', async () => {
    const db = createChessQuestDB(`cq-backup-v1-compat-${Date.now()}`);
    await ensureDatabaseInitialized(db);

    const v1Backup = JSON.stringify({
      app: 'chess-quest',
      backupFormatVersion: 1,
      dbSchemaVersion: 1,
      exportedAt: '2026-12-01T00:00:00.000Z',
      tables: {
        lessonProgress: [
          {
            lessonId: 'p1-lesson',
            status: 'completed',
            studyCount: 1,
            correctCount: 2,
            incorrectCount: 0,
            hintUsedCount: 0,
            firstAttemptAccuracy: 100,
            completionMethod: 'completed',
            lastContentVersion: 1,
            lastStepIndex: 2,
            mastery: 100,
            lastStudiedAt: '2026-12-01T00:00:00.000Z',
            nextReviewAt: null,
            updatedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        questionHistory: [
          {
            questionId: 'p1-q1',
            lessonId: 'p1-lesson',
            isCorrect: true,
            hintLevelUsed: 0,
            durationMs: 900,
            answeredAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        reviewQueue: [],
        games: [],
        analyses: [],
        bookmarks: [],
        repertoire: [],
        settings: [],
      },
    });

    const res = await importBackupData(v1Backup, 'merge', db);
    expect(res.ok).toBe(true);
    const hist = await db.questionHistory.toArray();
    expect(hist).toHaveLength(1);
    expect(hist[0].isFirstAttemptCorrect).toBe(true);

    // v4 形式でエクスポートし直せることも確認（v1互換受理後の最新出力）
    const exportedV4 = await exportAllData(db);
    expect(JSON.parse(exportedV4).backupFormatVersion).toBe(4);
    await db.delete();
  });

  it('questionAttempts の 20試行保存上限と二重保存防止、questionHistory の総試行カウント整合性を維持する', async () => {
    const db = createChessQuestDB(`cq-attempts-limit-${Date.now()}`);
    await ensureDatabaseInitialized(db);

    for (let i = 1; i <= 23; i++) {
      const res = await recordQuestionAttempt(
        {
          sessionId: 'sess-limit',
          questionId: 'q-hard',
          lessonId: 'lesson-1',
          attemptIndex: i,
          submittedMoveUci: 'a2a3',
          isCorrect: i === 23,
          hintLevelAtAttempt: 0,
          mistakeTags: i < 23 ? ['wrong-move'] : [],
          fenAtAttempt: INITIAL_FEN,
        },
        db,
      );

      if (i <= MAX_ATTEMPTS_SAVED_PER_QUESTION_SESSION) {
        expect(res.saved).toBe(true);
      } else {
        expect(res.saved).toBe(false);
      }
    }

    // 同一試行の再送は二重保存されない（冪等）
    const dupRes = await recordQuestionAttempt(
      {
        sessionId: 'sess-limit',
        questionId: 'q-hard',
        lessonId: 'lesson-1',
        attemptIndex: 5,
        submittedMoveUci: 'a2a3',
        isCorrect: false,
        hintLevelAtAttempt: 0,
        mistakeTags: ['wrong-move'],
        fenAtAttempt: INITIAL_FEN,
      },
      db,
    );
    expect(dupRes.saved).toBe(true);
    if (dupRes.saved) expect(dupRes.deduplicated).toBe(true);

    const savedAttempts = await listQuestionAttemptsBySession('sess-limit', db);
    expect(savedAttempts).toHaveLength(20);

    // 問題確定集計は 23 回を正確に記録する
    const hist1 = await recordQuestionHistory(
      {
        sessionId: 'sess-limit',
        questionId: 'q-hard',
        lessonId: 'lesson-1',
        questionType: 'single-move',
        tags: ['tactics'],
        isFirstAttempt: false,
        attemptCount: 23,
        hintUsedCount: 0,
        hintLevelUsed: 0,
        isFirstAttemptCorrect: false,
        isCorrect: true,
        skipped: false,
        durationMs: 5000,
      },
      db,
    );
    // 二重登録防止
    const hist2 = await recordQuestionHistory(
      {
        sessionId: 'sess-limit',
        questionId: 'q-hard',
        lessonId: 'lesson-1',
        isFirstAttempt: false,
        attemptCount: 23,
        hintUsedCount: 0,
        hintLevelUsed: 0,
        isFirstAttemptCorrect: false,
        isCorrect: true,
        skipped: false,
        durationMs: 5000,
      },
      db,
    );

    expect(hist1.deduplicated).toBe(false);
    expect(hist2.deduplicated).toBe(true);
    const list = await listQuestionHistoryByLesson('lesson-1', db);
    expect(list).toHaveLength(1);
    expect(list[0].attemptCount).toBe(23);

    await db.delete();
  });

  it('非同期保存の順序競合・同一revision・完了/リセット後の遅延保存・複数タブ競合をすべて防ぐ', async () => {
    const db = createChessQuestDB(`cq-concurrency-${Date.now()}`);
    await ensureDatabaseInitialized(db);

    const s1Rev3 = makeSnapshot({ sessionId: 'tab-a', revision: 3, attemptCount: 3 });
    const s1Rev2 = makeSnapshot({ sessionId: 'tab-a', revision: 2, attemptCount: 2 });
    const s1Rev3Dup = makeSnapshot({ sessionId: 'tab-a', revision: 3, attemptCount: 99 });

    // 先に rev3 保存 → 遅れて rev2 や同一 rev3 が来ても上書きされない
    expect((await saveLessonSession(s1Rev3, db)).saved).toBe(true);
    expect((await saveLessonSession(s1Rev2, db)).saved).toBe(false);
    expect((await saveLessonSession(s1Rev3Dup, db)).saved).toBe(false);
    expect((await loadActiveLessonSession('tac-fork-basics', db))?.attemptCount).toBe(3);

    // 別タブの古いセッション (startedAt が古い) による上書きを拒否
    const olderTab = makeSnapshot({
      sessionId: 'tab-old',
      revision: 10,
      startedAt: '2026-12-07T23:00:00.000Z',
      attemptCount: 1,
    });
    expect((await saveLessonSession(olderTab, db)).saved).toBe(false);

    // キュー経由で保存＋クローズしたあと、古い遅延保存が到着しても復活しない
    const queue = new SessionPersistenceQueue(db);
    await queue.enqueueSave(makeSnapshot({ sessionId: 'tab-a', revision: 4, attemptCount: 4 }));
    await queue.closeAndCancel('tac-fork-basics', 'tab-a', s1Rev3.startedAt);
    await queue.enqueueSave(makeSnapshot({ sessionId: 'tab-a', revision: 5, attemptCount: 5 }));
    await saveLessonSession(makeSnapshot({ sessionId: 'tab-a', revision: 6, attemptCount: 6 }), db);

    expect(await loadActiveLessonSession('tac-fork-basics', db)).toBeNull();

    // 直接 closeLessonSession 後の新セッション開始は可能
    const newSession = makeSnapshot({
      sessionId: 'tab-new',
      revision: 1,
      startedAt: '2026-12-08T01:00:00.000Z',
      updatedAt: '2026-12-08T01:00:00.000Z',
    });
    expect((await saveLessonSession(newSession, db)).saved).toBe(true);
    expect((await loadActiveLessonSession('tac-fork-basics', db))?.sessionId).toBe('tab-new');

    // closeLessonSession 直接呼び出しもテスト
    await closeLessonSession('tac-fork-basics', 'tab-new', newSession.startedAt, db);
    expect(await loadActiveLessonSession('tac-fork-basics', db)).toBeNull();

    // reviewQueue 連携確認
    await scheduleLessonReview(
      {
        lessonId: 'tac-fork-basics',
        mastery: 95,
        firstAttemptAccuracy: 100,
        hintUsedCount: 0,
        skippedCount: 0,
        completionMethod: 'completed',
      },
      undefined,
      db,
    );
    const rq = await getReviewQueueItem('lesson:tac-fork-basics', db);
    expect(rq?.intervalDays).toBe(3);

    await db.delete();
  });

  it('DB version(2) から version(3) へ既存学習履歴・セッションを保持したまま非破壊アップグレードでき、バックアップ v3 往復も動作する', async () => {
    const dbName = `cq-v2-to-v3-${Date.now()}`;
    const v2Legacy = new Dexie(dbName);
    v2Legacy.version(2).stores({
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
    });
    await v2Legacy.open();
    await v2Legacy.table('lessonProgress').put({
      lessonId: 'tac-fork-basics',
      status: 'completed',
      studyCount: 1,
      correctCount: 3,
      incorrectCount: 0,
      hintUsedCount: 0,
      firstAttemptAccuracy: 100,
      completionMethod: 'completed',
      lastContentVersion: 3,
      lastStepIndex: 3,
      mastery: 95,
      lastStudiedAt: '2026-12-09T00:00:00.000Z',
      nextReviewAt: null,
      updatedAt: '2026-12-09T00:00:00.000Z',
    });
    v2Legacy.close();

    const v3Db = createChessQuestDB(dbName);
    await ensureDatabaseInitialized(v3Db);

    // 既存履歴がそのまま保持されていること
    const lp = await getLessonProgress('tac-fork-basics', v3Db);
    expect(lp?.status).toBe('completed');
    expect(lp?.lastContentVersion).toBe(3);
    expect(lp?.mastery).toBe(95);

    // 手動スキップでは mastered / mastery=100 にならないこと
    const skipped = await markLessonManualSkip('tac-pin-basics', 3, v3Db);
    expect(skipped.status).toBe('completed');
    expect(skipped.completionMethod).toBe('manual-skip');
    expect(skipped.mastery).toBeLessThan(100);

    // 既に mastered 済みのレッスンを通常再受講・手動スキップしても習得記録が消失しないこと
    const masteredAt = '2026-12-19T00:00:00.000Z';
    await upsertLessonProgress(
      {
        lessonId: 'tac-fork-knight',
        status: 'mastered',
        completionMethod: 'test-skip',
        contentVersion: 1,
        mastery: 88,
        masteredAt,
        masteredContentVersion: 1,
        achievedObjectiveIds: ['obj-1'],
      },
      v3Db,
    );
    const retaken = await upsertLessonProgress(
      {
        lessonId: 'tac-fork-knight',
        status: 'completed',
        completionMethod: 'completed',
        contentVersion: 2,
        mastery: 60,
      },
      v3Db,
    );
    expect(retaken.status).toBe('mastered');
    expect(retaken.masteredAt).toBe(masteredAt);
    expect(retaken.masteredContentVersion).toBe(1);
    expect(retaken.mastery).toBe(88);
    expect(retaken.achievedObjectiveIds).toEqual(['obj-1']);

    // masteryAssessments 保存 & backupFormatVersion: 3 往復確認
    await recordMasteryAssessment(
      {
        assessmentId: 'ma-test-1',
        scopeType: 'course',
        targetId: 'course-tactics-fork',
        lessonId: 'tac-fork-mastery-test',
        contentVersion: 1,
        passed: true,
        scorePercent: 88,
        firstAttemptCorrectCount: 7,
        totalQuestions: 8,
        hintUsedCount: 0,
        revealedCount: 0,
        skippedCount: 0,
        usedQuestionIds: ['q-1', 'q-2'],
        unseenQuestionIds: ['q-1', 'q-2'],
        weakSkillTags: [],
        objectiveResults: [],
        completedAt: '2026-12-19T12:00:00.000Z',
      },
      v3Db,
    );

    const exported = await exportAllData(v3Db);
    const parsedExport = JSON.parse(exported);
    expect(parsedExport.backupFormatVersion).toBe(4);
    expect(parsedExport.tables.masteryAssessments).toHaveLength(1);

    const restoredDb = createChessQuestDB(`cq-v3-restore-${Date.now()}-${Math.random()}`);
    await ensureDatabaseInitialized(restoredDb);
    const importRes = await importBackupData(exported, 'replace', restoredDb);
    if (!importRes.ok) {
      throw new Error(`importBackupData failed: ${importRes.error}`);
    }
    expect(importRes.ok).toBe(true);
    if (importRes.ok) {
      expect(importRes.counts.masteryAssessments).toBe(1);
    }
    expect(await listMasteryAssessments(restoredDb)).toHaveLength(1);

    await v3Db.delete();
    await restoredDb.delete();
  });
});
