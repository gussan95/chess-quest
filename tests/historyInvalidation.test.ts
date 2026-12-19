import { afterEach, describe, expect, it } from 'vitest';
import type { Lesson } from '@/data/schemas';
import { createChessQuestDB, type ChessQuestDB } from '@/storage/database/db';
import { reconcileInvalidatedContentHistory } from '@/storage/repositories/historyInvalidation';
import { getPreviouslySeenQuestionIds } from '@/storage/repositories/masteryAssessmentRepository';
import { exportAllData, importBackupData } from '@/storage/backup/backupService';

const dbs: ChessQuestDB[] = [];
function makeDb(): ChessQuestDB {
  const name = `chess_quest_inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const d = createChessQuestDB(name);
  dbs.push(d);
  return d;
}

afterEach(async () => {
  for (const d of dbs.splice(0)) {
    d.close();
    await d.delete();
  }
});

const MOCK_LESSONS: Lesson[] = [
  {
    lessonId: 'tac-fork-mastery-test',
    schemaVersion: 1,
    contentVersion: 2,
    categoryId: 'cat-tactics',
    courseId: 'course-tactics-fork',
    lessonKind: 'mastery_assessment',
    title: '確認テスト',
    titleEn: 'Test',
    description: 'desc',
    objectives: ['obj'],
    difficulty: 'advanced',
    prerequisites: [],
    tags: ['fork'],
    skillTags: ['fork.rook.attack'],
    steps: [],
    questions: [
      {
        questionId: 'q-fm-att-4',
        role: 'application',
        type: 'single-move',
        questionPurpose: 'find-best-move',
        stepPhase: 'mastery',
        questionVersion: 2,
        invalidatedBeforeVersion: 2,
        invalidationNote: '旧版は Rxh4 で直接取れるのに Re4+ を強制していたため差し替え',
        skillTags: ['fork.rook.attack'],
        fen: '3r2k1/pp3ppp/8/8/K5B1/8/PP4PP/5R2 b - - 0 24',
        orientation: 'b',
        instruction: '最善手を指してください',
        explanation: '24... Rd4+',
        acceptedMoves: ['d8d4'],
        hints: {},
        arrows: [],
        highlights: [],
        explanationArrows: [],
        explanationHighlights: [],
        allowSkip: false,
        tags: ['fork'],
      },
      {
        questionId: 'q-fm-att-1',
        role: 'application',
        type: 'single-move',
        questionPurpose: 'find-best-move',
        stepPhase: 'mastery',
        questionVersion: 1,
        skillTags: ['fork.knight.attack'],
        fen: '5rk1/pp3ppp/2r5/3N4/8/8/PPP2PPP/4R1K1 w - - 0 24',
        orientation: 'w',
        instruction: '最善手を指してください',
        explanation: '24. Ne7+',
        acceptedMoves: ['d5e7'],
        hints: {},
        arrows: [],
        highlights: [],
        explanationArrows: [],
        explanationHighlights: [],
        allowSkip: false,
        tags: ['fork'],
      },
    ],
    relatedLessons: [],
    sources: [],
  },
];

describe('旧版不備問題の履歴保護・無効評価リコンサイル', () => {
  it('誤答履歴・不合格テストを保持したまま invalidated と区別し、弱点・復習キュー・既出判定から除外する', async () => {
    const db = makeDb();

    // 旧版 q-fm-att-4 の誤答履歴（questionVersion 未指定 = 1 相当）
    await db.questionHistory.add({
      historyKey: 's1::q-fm-att-4',
      sessionId: 's1',
      questionId: 'q-fm-att-4',
      lessonId: 'tac-fork-mastery-test',
      lessonContentVersion: 1,
      skillTags: ['fork.rook.attack'],
      isFirstAttempt: true,
      attemptCount: 1,
      hintUsedCount: 0,
      hintLevelUsed: 0,
      isFirstAttemptCorrect: false,
      isCorrect: false,
      skipped: false,
      durationMs: 4000,
      answeredAt: '2026-12-19T12:00:00.000Z',
    });

    // 有効な別問題 q-fm-att-1 の正解履歴
    await db.questionHistory.add({
      historyKey: 's1::q-fm-att-1',
      sessionId: 's1',
      questionId: 'q-fm-att-1',
      lessonId: 'tac-fork-mastery-test',
      lessonContentVersion: 1,
      questionVersion: 1,
      skillTags: ['fork.knight.attack'],
      isFirstAttempt: true,
      attemptCount: 1,
      hintUsedCount: 0,
      hintLevelUsed: 0,
      isFirstAttemptCorrect: true,
      isCorrect: true,
      skipped: false,
      durationMs: 3000,
      answeredAt: '2026-12-19T12:01:00.000Z',
    });

    // 不合格確認テスト（旧版 q-fm-att-4 を含む）
    await db.masteryAssessments.put({
      assessmentId: 'ma-fail-old',
      scopeType: 'course',
      targetId: 'course-tactics-fork',
      lessonId: 'tac-fork-mastery-test',
      contentVersion: 1,
      passed: false,
      scorePercent: 50,
      firstAttemptCorrectCount: 1,
      totalQuestions: 2,
      hintUsedCount: 0,
      revealedCount: 0,
      skippedCount: 0,
      usedQuestionIds: ['q-fm-att-4', 'q-fm-att-1'],
      unseenQuestionIds: ['q-fm-att-4', 'q-fm-att-1'],
      weakSkillTags: ['fork.rook.attack'],
      objectiveResults: [],
      completedAt: '2026-12-19T12:05:00.000Z',
    });

    // 合格済み確認テスト（旧版問題を含んでいても既得権として取り消さない）
    await db.masteryAssessments.put({
      assessmentId: 'ma-pass-old',
      scopeType: 'course',
      targetId: 'course-tactics-fork',
      lessonId: 'tac-fork-mastery-test',
      contentVersion: 1,
      passed: true,
      scorePercent: 100,
      firstAttemptCorrectCount: 2,
      totalQuestions: 2,
      hintUsedCount: 0,
      revealedCount: 0,
      skippedCount: 0,
      usedQuestionIds: ['q-fm-att-4', 'q-fm-att-1'],
      unseenQuestionIds: [],
      weakSkillTags: [],
      objectiveResults: [],
      completedAt: '2026-12-19T12:10:00.000Z',
    });

    // 不当に下げられた progress と reviewQueue
    await db.lessonProgress.put({
      lessonId: 'tac-fork-mastery-test',
      status: 'completed',
      studyCount: 1,
      correctCount: 1,
      incorrectCount: 1,
      hintUsedCount: 0,
      firstAttemptAccuracy: 50,
      completionMethod: 'completed',
      lastContentVersion: 1,
      lastStepIndex: 1,
      mastery: 50,
      weakSkillTags: ['fork.rook.attack'],
      lastStudiedAt: '2026-12-19T12:05:00.000Z',
      nextReviewAt: null,
      updatedAt: '2026-12-19T12:05:00.000Z',
    });

    await db.reviewQueue.put({
      reviewId: 'lesson::tac-fork-mastery-test',
      itemType: 'lesson',
      targetId: 'tac-fork-mastery-test',
      intervalDays: 1,
      easeFactor: 2.5,
      repetition: 0,
      nextReviewAt: '2026-12-20T00:00:00.000Z',
      lastReviewedAt: null,
      updatedAt: '2026-12-19T12:05:00.000Z',
    });

    const summary = await reconcileInvalidatedContentHistory(db, MOCK_LESSONS);
    expect(summary.invalidatedHistoryCount).toBe(1);
    expect(summary.invalidatedAssessmentCount).toBe(1);

    // 1. 履歴は削除されず保持されつつ invalidated になる
    const histories = await db.questionHistory.toArray();
    expect(histories).toHaveLength(2);
    const badHist = histories.find((h) => h.questionId === 'q-fm-att-4')!;
    const goodHist = histories.find((h) => h.questionId === 'q-fm-att-1')!;
    expect(badHist.evaluationStatus).toBe('invalidated');
    expect(badHist.invalidationReason).toContain('Rxh4');
    expect(goodHist.evaluationStatus).not.toBe('invalidated');

    // 2. 不合格評価は invalidated、合格済みは passed: true を維持
    const failMa = (await db.masteryAssessments.get('ma-fail-old'))!;
    const passMa = (await db.masteryAssessments.get('ma-pass-old'))!;
    expect(failMa.evaluationStatus).toBe('invalidated');
    expect(failMa.invalidatedQuestionIds).toEqual(['q-fm-att-4']);
    expect(passMa.passed).toBe(true);
    expect(passMa.evaluationStatus).not.toBe('invalidated');

    // 3. 弱点スキルタグ・復習キューが解除され、有効履歴ベースに回復
    const lp = (await db.lessonProgress.get('tac-fork-mastery-test'))!;
    expect(lp.weakSkillTags).toEqual([]);
    expect(lp.mastery).toBe(100);
    expect(lp.firstAttemptAccuracy).toBe(100);
    expect(await db.reviewQueue.count()).toBe(0);

    // 4. 差し替え後の q-fm-att-4 は既出扱いから外れ、q-fm-att-1 は既出のまま
    const seen = await getPreviouslySeenQuestionIds(
      { lessonIds: ['tac-fork-mastery-test'], targetId: 'course-tactics-fork' },
      db,
    );
    expect(seen.has('q-fm-att-4')).toBe(false);
    expect(seen.has('q-fm-att-1')).toBe(true);

    // 5. 冪等性チェック（2回目実行しても増えない・壊れない）
    const second = await reconcileInvalidatedContentHistory(db, MOCK_LESSONS);
    expect(second.invalidatedHistoryCount).toBe(0);
    expect(second.invalidatedAssessmentCount).toBe(0);

    // 6. バックアップ往復で evaluationStatus 等が保持される
    const exported = await exportAllData(db);
    const db2 = makeDb();
    const imp = await importBackupData(exported, 'replace', db2);
    expect(imp.ok).toBe(true);
    const restoredBad = (await db2.questionHistory.toArray()).find(
      (h) => h.questionId === 'q-fm-att-4',
    )!;
    expect(restoredBad.evaluationStatus).toBe('invalidated');
    const restoredFailMa = (await db2.masteryAssessments.get('ma-fail-old'))!;
    expect(restoredFailMa.evaluationStatus).toBe('invalidated');
  });
});
