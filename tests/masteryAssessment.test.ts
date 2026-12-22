import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadLessonByIdFromFs } from './helpers/loadAllLessonsNode';
import {
  evaluateMasteryAssessment,
  selectAssessmentQuestions,
} from '@/engine/academy/masteryEvaluator';
import {
  createFreshLessonSession,
  moveToItemAtIndex,
  requestQuestionHint,
  restoreLessonSession,
  retryCurrentItem,
  revealQuestionSolution,
  skipCurrentItem,
  submitQuestionAnswer,
  toSessionSnapshot,
} from '@/engine/lesson/lessonSession';
import { createChessQuestDB, type ChessQuestDB } from '@/storage/database/db';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import {
  getPreviouslySeenQuestionIds,
  recordMasteryAssessment,
} from '@/storage/repositories/masteryAssessmentRepository';
import { recordQuestionHistory } from '@/storage/repositories/questionHistoryRepository';

describe('習得確認テストエンジン (masteryEvaluator + assessmentMode)', () => {
  let testDb: ChessQuestDB;

  beforeEach(async () => {
    testDb = createChessQuestDB(`cq-mastery-test-${Date.now()}-${Math.random()}`);
    await ensureDatabaseInitialized(testDb);
  });

  afterEach(async () => {
    await testDb.delete();
  });

  it('全履歴（全受験履歴＋questionHistory）を参照して未見問題を優先抽出し、不足時は既出補完を明示識別する', async () => {
    const lesson = loadLessonByIdFromFs('tac-fork-mastery-test');

    // 1回目: 未見16問から8問抽出
    const pick1 = selectAssessmentQuestions(lesson, new Set(), () => 0.1);
    expect(pick1.drawnQuestionIds).toHaveLength(8);
    expect(pick1.unseenQuestionIds).toHaveLength(8);
    expect(pick1.reusedQuestionIds).toHaveLength(0);
    expect(pick1.usedFallbackToSeen).toBe(false);

    // 1回目の履歴を DB 保存
    await recordMasteryAssessment(
      {
        assessmentId: 'attempt-1',
        scopeType: 'course',
        targetId: 'course-tactics-fork',
        lessonId: lesson.lessonId,
        contentVersion: lesson.contentVersion,
        passed: false,
        scorePercent: 50,
        firstAttemptCorrectCount: 4,
        totalQuestions: 8,
        hintUsedCount: 0,
        revealedCount: 0,
        skippedCount: 0,
        usedQuestionIds: pick1.drawnQuestionIds,
        unseenQuestionIds: pick1.unseenQuestionIds,
        weakSkillTags: ['fork.knight.attack'],
        objectiveResults: [],
        completedAt: '2026-12-19T10:00:00.000Z',
      },
      testDb,
    );

    const seenAfter1 = await getPreviouslySeenQuestionIds(
      { lessonIds: [lesson.lessonId], targetId: 'course-tactics-fork' },
      testDb,
    );
    expect(seenAfter1.size).toBe(8);

    // 2回目 (v0.5.1): 同一テスト内の同型除外＋既出問題の白黒反転・同型も未見扱いしないため、
    // q-fm-seq-2/3/4 の同型が残る場合は未見数が 8 未満となり review-check（復習確認）へ切り替わる
    const pick2 = selectAssessmentQuestions(lesson, seenAfter1, () => 0.1);
    expect(pick2.drawnQuestionIds).toHaveLength(8);
    expect(pick2.unseenQuestionIds.length).toBeLessThanOrEqual(8);
    expect(pick2.unseenQuestionIds.every((id) => !pick1.drawnQuestionIds.includes(id))).toBe(true);
    if (pick2.unseenQuestionIds.length < 8) {
      expect(pick2.assessmentType).toBe('review-check');
      expect(pick2.insufficientUnseen).toBe(true);
    }

    // さらに2回目履歴保存後（計16問すべて既出）→ 3回目は既出補完として isUnseen=false 扱い
    await recordMasteryAssessment(
      {
        assessmentId: 'attempt-2',
        scopeType: 'course',
        targetId: 'course-tactics-fork',
        lessonId: lesson.lessonId,
        contentVersion: lesson.contentVersion,
        passed: false,
        scorePercent: 63,
        firstAttemptCorrectCount: 5,
        totalQuestions: 8,
        hintUsedCount: 0,
        revealedCount: 0,
        skippedCount: 0,
        usedQuestionIds: pick2.drawnQuestionIds,
        unseenQuestionIds: pick2.unseenQuestionIds,
        weakSkillTags: ['fork.defense.prevention'],
        objectiveResults: [],
        completedAt: '2026-12-19T11:00:00.000Z',
      },
      testDb,
    );

    // 関連問題の通常回答履歴も含めて既出集合に入ることを確認
    await recordQuestionHistory(
      {
        sessionId: 'hist-sess-1',
        questionId: 'q-extra-seen',
        lessonId: lesson.lessonId,
        isFirstAttempt: true,
        attemptCount: 1,
        hintUsedCount: 0,
        hintLevelUsed: 0,
        isFirstAttemptCorrect: true,
        isCorrect: true,
        skipped: false,
        durationMs: 1000,
      },
      testDb,
    );

    const seenAfter2 = await getPreviouslySeenQuestionIds(
      { lessonIds: [lesson.lessonId], targetId: 'course-tactics-fork' },
      testDb,
    );
    expect(seenAfter2.has('q-extra-seen')).toBe(true);

    const pick3 = selectAssessmentQuestions(lesson, seenAfter2, () => 0.1);
    expect(pick3.unseenQuestionIds).toHaveLength(0);
    expect(pick3.reusedQuestionIds).toHaveLength(8);
    expect(pick3.usedFallbackToSeen).toBe(true);
  });

  it('確認テスト中はヒント・解答表示・やり直し・スキップが無効で、初回誤答後は確定し途中再開でも問題セットを維持する', () => {
    const lesson = loadLessonByIdFromFs('tac-fork-mastery-test');
    const picked = selectAssessmentQuestions(lesson, new Set(), () => 0);

    let state = createFreshLessonSession(lesson, 1000, {
      drawnQuestionIds: picked.drawnQuestionIds,
      unseenQuestionIds: picked.unseenQuestionIds,
      assessmentMode: true,
    });
    expect(state.assessmentMode).toBe(true);
    expect(state.playlist).toHaveLength(9); // 注意事項1 + 抽選8問

    // 問題1へ進む
    state = moveToItemAtIndex(state, 1, 2000);
    const qItem = state.playlist[1];
    expect(qItem.kind).toBe('question');

    // ヒント・解答表示・やり直し・スキップがすべて no-op で拒否されること
    const revBefore = state.revision;
    expect(requestQuestionHint(state).revision).toBe(revBefore);
    expect(revealQuestionSolution(state).state.revision).toBe(revBefore);
    expect(retryCurrentItem(state).revision).toBe(revBefore);
    expect(skipCurrentItem(state).state.revision).toBe(revBefore);

    // 誤答を1回送信すると初回回答として即確定（再回答不可）
    if (qItem.kind === 'question' && qItem.question.type === 'single-move') {
      const wrongRes = submitQuestionAnswer(state, { kind: 'move', uci: 'a2a3' }, 3000);
      state = wrongRes.state;
      expect(state.answerState).toBe('skipped');
      expect(state.itemResults[qItem.id]?.isFirstAttemptCorrect).toBe(false);
    }

    // 途中スナップショット復元時に drawnQuestionIds・assessmentMode・itemResults が完全維持されること
    const snap = toSessionSnapshot(state);
    const restored = restoreLessonSession(lesson, snap, 4000);
    expect(restored.restoreStatus).toBe('exact');
    expect(restored.state.assessmentMode).toBe(true);
    expect(restored.state.drawnQuestionIds).toEqual(picked.drawnQuestionIds);
    expect(restored.state.itemResults[qItem.id]?.isFirstAttemptCorrect).toBe(false);
  });

  it('全問正解なら合格 (passed: true)、1問誤答以下・基準未達なら不合格で弱点レッスンを返す', () => {
    const lesson = loadLessonByIdFromFs('tac-fork-mastery-test');
    const picked = selectAssessmentQuestions(lesson, new Set(), () => 0);

    // 合格シミュレーション（全8問初回正解）
    const passState = createFreshLessonSession(lesson, 1000, {
      drawnQuestionIds: picked.drawnQuestionIds,
      unseenQuestionIds: picked.unseenQuestionIds,
      assessmentMode: true,
    });
    for (const item of passState.playlist) {
      if (item.kind !== 'question') continue;
      passState.itemResults[item.id] = {
        itemId: item.id,
        kind: 'question',
        completed: true,
        isCorrect: true,
        isFirstAttemptCorrect: true,
        attemptCount: 1,
        hintUsedCount: 0,
        maxHintLevelUsed: 0,
        skipped: false,
        revealedSolution: false,
        durationMs: 1000,
      };
    }

    const passEval = evaluateMasteryAssessment(lesson, passState, {
      scopeType: 'course',
      targetId: 'course-tactics-fork',
      unseenQuestionIds: picked.unseenQuestionIds,
    });
    expect(passEval.record.passed).toBe(true);
    expect(passEval.record.scorePercent).toBe(100);
    expect(passEval.achievedObjectiveIds.length).toBeGreaterThanOrEqual(4);

    // 不合格シミュレーション（6問のみ正解 = 75% < 80%）
    const failState = createFreshLessonSession(lesson, 1000, {
      drawnQuestionIds: picked.drawnQuestionIds,
      unseenQuestionIds: picked.unseenQuestionIds,
      assessmentMode: true,
    });
    let qCount = 0;
    for (const item of failState.playlist) {
      if (item.kind !== 'question') continue;
      qCount += 1;
      const ok = qCount <= 6;
      failState.itemResults[item.id] = {
        itemId: item.id,
        kind: 'question',
        completed: true,
        isCorrect: ok,
        isFirstAttemptCorrect: ok,
        attemptCount: 1,
        hintUsedCount: 0,
        maxHintLevelUsed: 0,
        skipped: false,
        revealedSolution: false,
        durationMs: 1000,
      };
    }

    const failEval = evaluateMasteryAssessment(lesson, failState, {
      scopeType: 'course',
      targetId: 'course-tactics-fork',
      unseenQuestionIds: picked.unseenQuestionIds,
    });
    expect(failEval.record.passed).toBe(false);
    expect(failEval.record.scorePercent).toBe(75);
    expect(failEval.recommendedReviewLessonIds.length).toBeGreaterThan(0);
  });
});
