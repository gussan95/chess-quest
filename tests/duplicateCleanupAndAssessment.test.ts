import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  canonicalBoardKey,
  canonicalMoveSignature,
  isQuestionActiveForStandardLearning,
  isQuestionArchived,
  isQuestionEligibleForAssessment,
  isQuestionReviewOnly,
  nonPawnCanonicalBoardKey,
} from '@/engine/lesson/questionIdentity';
import {
  buildLessonPlaylist,
  createFreshLessonSession,
  restoreLessonSession,
  toSessionSnapshot,
} from '@/engine/lesson/lessonSession';
import {
  evaluateMasteryAssessment,
  selectAssessmentQuestions,
} from '@/engine/academy/masteryEvaluator';
import { getQuestionCatalog, loadLessonById } from '@/data/lessonRepository';
import { exportAllData, importBackupData } from '@/storage/backup/backupService';
import { createChessQuestDB } from '@/storage/database/db';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import { recordKnowledgeAttempt, getKnowledgeProgress } from '@/storage/repositories/knowledgeProgressRepository';
import { loadLessonByIdFromFs } from './helpers/loadAllLessonsNode';

describe('v0.5.1 教材重複整理・習得確認厳格化・互換性テスト', () => {
  it('完全重複・白黒反転・盤面対称変換・非ポーン構造を正確に検出する', () => {
    // 同一盤面の白黒反転
    const whiteFen = '4k2r/8/8/3N4/8/8/8/4K3 w - - 0 1';
    const blackFlippedFen = '4k3/8/8/8/3n4/8/8/4K2R b - - 0 1';
    expect(canonicalBoardKey(whiteFen)).toBe(canonicalBoardKey(blackFlippedFen));

    // 左右ミラー
    const mirroredFen = 'r2k4/8/8/4N3/8/8/8/3K4 w - - 0 1';
    expect(canonicalBoardKey(whiteFen)).toBe(canonicalBoardKey(mirroredFen));

    // ポーン配置差を吸収した非ポーン構造キー
    const pawnA = '4k2r/pp3ppp/8/3N4/8/8/PP3PPP/4K3 w - - 0 1';
    const pawnB = '4k2r/5pp1/8/3N4/8/8/5PP1/4K3 w - - 0 1';
    expect(nonPawnCanonicalBoardKey(pawnA)).toBe(nonPawnCanonicalBoardKey(pawnB));

    // 異なる戦術構造は一致しない
    const differentTactic = '4k2r/8/8/8/2B5/8/8/4K2R w - - 0 1';
    expect(canonicalBoardKey(whiteFen)).not.toBe(canonicalBoardKey(differentTactic));
    expect(nonPawnCanonicalBoardKey(whiteFen)).not.toBe(nonPawnCanonicalBoardKey(differentTactic));
  });

  it('通常学習のプレイリストから archived と review-only が除外され、同一 patternId が連続しない', () => {
    // tac-fork-basics: q-fork-basics-black-rook は review-only のため除外され 4 問になる
    const forkBasics = loadLessonByIdFromFs('tac-fork-basics');
    const forkPlaylist = buildLessonPlaylist(forkBasics);
    const forkQs = forkPlaylist.filter((p) => p.kind === 'question');
    expect(forkQs.map((q) => q.id)).not.toContain('q-fork-basics-black-rook');
    expect(forkQs).toHaveLength(4);

    // tac-fork-adv-combination: exact-duplicate 2問 (q-fac-1, q-fac-3) と review-only 1問 (q-fac-2) が除外
    const advCombo = loadLessonByIdFromFs('tac-fork-adv-combination');
    const advComboQs = buildLessonPlaylist(advCombo).filter((p) => p.kind === 'question');
    expect(advComboQs.map((q) => q.id)).not.toContain('q-fac-1-mid-white-3m');
    expect(advComboQs.map((q) => q.id)).not.toContain('q-fac-3-black-c-file');
    expect(advComboQs.map((q) => q.id)).not.toContain('q-fac-2-mid-black-3m');
    expect(advComboQs.map((q) => q.id)).toContain('q-fac-4-concept-combo');

    // 連続同一 patternId がないことを確認
    for (let i = 1; i < forkPlaylist.length; i++) {
      const prev = forkPlaylist[i - 1];
      const curr = forkPlaylist[i];
      if (prev.kind === 'question' && curr.kind === 'question' && prev.question.patternId) {
        expect(curr.question.patternId).not.toBe(prev.question.patternId);
      }
    }

    // 判定ヘルパー確認
    const archivedQ = advCombo.questions.find((q) => q.questionId === 'q-fac-1-mid-white-3m')!;
    const reviewOnlyQ = advCombo.questions.find((q) => q.questionId === 'q-fac-2-mid-black-3m')!;
    expect(isQuestionArchived(archivedQ)).toBe(true);
    expect(isQuestionActiveForStandardLearning(archivedQ)).toBe(false);
    expect(isQuestionEligibleForAssessment(archivedQ)).toBe(false);
    expect(isQuestionReviewOnly(reviewOnlyQ)).toBe(true);
    expect(isQuestionActiveForStandardLearning(reviewOnlyQ)).toBe(false);
  });

  it('オープニングのトランスポジションおよび攻撃・防御の学習目的の区別が維持される', () => {
    const pianissimo = loadLessonByIdFromFs('opn-italian-pianissimo-w');
    const ppQs = buildLessonPlaylist(pianissimo).filter((p) => p.kind === 'question');
    expect(ppQs).toHaveLength(2);
    expect(ppQs.every((p) => p.question.duplicateClassification === 'opening-exception')).toBe(true);

    const catalog = getQuestionCatalog();
    // 攻撃実行 (q-op-1-queen-qa4) と防御 (q-def-3-break-alignment) は別 purposeGroup
    const atk = catalog.find((c) => c.questionId === 'q-op-1-queen-qa4')!;
    const def = catalog.find((c) => c.questionId === 'q-def-3-break-alignment')!;
    expect(atk.boardKey).toBe(def.boardKey);
    expect(atk.purposeGroup).toBe('action');
    expect(def.duplicateClassification).toBe('distinct-purpose');

    // q-italian-sequence は q-it-prin-1 と canonical 参照・同一 knowledgeId を共有
    const intro = loadLessonByIdFromFs('opn-italian-intro');
    const introSeq = intro.questions.find((q) => q.questionId === 'q-italian-sequence')!;
    expect(introSeq.canonicalQuestionId).toBe('q-it-prin-1');
    expect(introSeq.duplicateClassification).toBe('opening-exception');
    expect(introSeq.knowledgeIds).toContain('k-opn-pos-it-3bc4');
  });

  it('高度計算力教材 24 問は全問 canonical かつ独立した patternId を持つ', () => {
    const calcIds = [
      'tac-calc-5move-sacrifice',
      'tac-calc-5move-combo',
      'tac-calc-predict-branches',
      'tac-calc-mastery-test',
    ];
    const patternIds = new Set<string>();
    let total = 0;
    for (const lid of calcIds) {
      const lesson = loadLessonByIdFromFs(lid);
      for (const q of lesson.questions) {
        total += 1;
        expect(q.duplicateClassification).toBe('canonical');
        expect(q.patternId).toBeTruthy();
        patternIds.add(q.patternId!);
      }
    }
    expect(total).toBe(24);
    expect(patternIds.size).toBe(24);
  });

  it('習得確認テスト内で同型重複が発生せず、通常教材既出・白黒反転は未見扱いされない。未見不足時は review-check になる', () => {
    const forkAdvTest = loadLessonByIdFromFs('tac-fork-adv-mastery');
    const pickFormal = selectAssessmentQuestions(forkAdvTest, new Set(), () => 0.1);
    // 同一テスト内で patternId / boardKey 重複ゼロ
    const chosenQs = pickFormal.drawnQuestionIds.map((id) =>
      forkAdvTest.questions.find((q) => q.questionId === id)!,
    );
    const seenSig = new Set<string>();
    for (const q of chosenQs) {
      const key = `${q.patternId}::${canonicalBoardKey(q.fen)}::${canonicalMoveSignature(q)}`;
      expect(seenSig.has(key)).toBe(false);
      seenSig.add(key);
    }

    // 通常教材 q-fa3m-1-pin-white を学習済みにすると、確認テスト内の白黒反転・同型問題も既出扱いされ未見不足 -> review-check
    const pickAfterLearning = selectAssessmentQuestions(
      forkAdvTest,
      new Set(['q-fa3m-1-pin-white', 'q-fard-1-white-3m', 'q-fab-4-no-fork-cap']),
      () => 0.1,
    );
    expect(pickAfterLearning.assessmentType).toBe('review-check');
    expect(pickAfterLearning.insufficientUnseen).toBe(true);
    expect(pickAfterLearning.unseenQuestionIds).not.toContain('q-fam-combo-1');
    expect(pickAfterLearning.unseenQuestionIds).not.toContain('q-fam-combo-2');

    // review-check では全問正解しても passed=false（正式認定しない）
    const session = createFreshLessonSession(forkAdvTest, Date.now(), {
      drawnQuestionIds: pickAfterLearning.drawnQuestionIds,
      unseenQuestionIds: pickAfterLearning.unseenQuestionIds,
      assessmentMode: true,
      assessmentType: 'review-check',
    });
    for (const item of session.playlist) {
      if (item.kind !== 'question') continue;
      session.itemResults[item.id] = {
        itemId: item.id,
        kind: 'question',
        completed: true,
        isCorrect: true,
        isFirstAttemptCorrect: true,
        attemptCount: 1,
        hintUsedCount: 0,
        maxHintLevelUsed: 0,
        skipped: false,
        durationMs: 1000,
      };
    }
    const evalOut = evaluateMasteryAssessment(forkAdvTest, session, {
      scopeType: 'course',
      targetId: 'course-tactics-fork-advanced',
      unseenQuestionIds: pickAfterLearning.unseenQuestionIds,
      assessmentType: 'review-check',
    });
    expect(evalOut.record.passed).toBe(false);
    expect(evalOut.record.assessmentType).toBe('review-check');
    expect(evalOut.record.criteriaVersion).toBe(2);
    expect(evalOut.record.insufficientUnseen).toBe(true);
  });

  it('途中再開していた問題が archived / review-only に整理されていても破損せず先頭有効項目へフォールバックする', () => {
    const advCombo = loadLessonByIdFromFs('tac-fork-adv-combination');
    const fresh = createFreshLessonSession(advCombo, 1000);
    const snap = toSessionSnapshot(fresh);
    // 整理で archived になった ID が保存されていたケースを再現
    snap.currentItemId = 'q-fac-1-mid-white-3m';
    snap.currentItemKind = 'question';

    const restored = restoreLessonSession(advCombo, snap, 2000);
    expect(restored.restoreStatus).toBe('fallback-start');
    expect(restored.state.playlist.length).toBeGreaterThan(0);
    expect(restored.state.playlist.map((p) => p.id)).not.toContain('q-fac-1-mid-white-3m');
  });

  it('遅延読み込み・SRS・バックアップ v4 往復（criteriaVersion / assessmentType 含む）が維持される', async () => {
    const lazyLoaded = await loadLessonById('tac-calc-5move-sacrifice');
    expect(lazyLoaded?.questions).toHaveLength(6);

    const testDb = createChessQuestDB(`cq-v051-${Date.now()}-${Math.random()}`);
    await ensureDatabaseInitialized(testDb);
    await recordKnowledgeAttempt(
      {
        knowledgeId: 'k-opn-pos-it-3bc4',
        isFirstAttemptCorrect: true,
        hintUsedCount: 0,
        now: new Date('2026-12-22T10:00:00.000Z'),
      },
      testDb,
    );
    await testDb.masteryAssessments.put({
      assessmentId: 'ma-v051-1',
      scopeType: 'course',
      targetId: 'course-tactics-fork-advanced',
      lessonId: 'tac-fork-adv-mastery',
      contentVersion: 1,
      passed: false,
      scorePercent: 100,
      firstAttemptCorrectCount: 3,
      totalQuestions: 3,
      hintUsedCount: 0,
      revealedCount: 0,
      skippedCount: 0,
      usedQuestionIds: ['q-fam-combo-1', 'q-fam-seq-1', 'q-fam-judge-1'],
      unseenQuestionIds: [],
      weakSkillTags: [],
      objectiveResults: [],
      assessmentType: 'review-check',
      criteriaVersion: 2,
      insufficientUnseen: true,
      completedAt: '2026-12-22T10:05:00.000Z',
    });

    const exported = await exportAllData(testDb);
    const db2 = createChessQuestDB(`cq-v051-imp-${Date.now()}-${Math.random()}`);
    await ensureDatabaseInitialized(db2);
    const res = await importBackupData(exported, 'replace', db2);
    expect(res.ok).toBe(true);
    const restoredAssessment = await db2.masteryAssessments.get('ma-v051-1');
    expect(restoredAssessment?.assessmentType).toBe('review-check');
    expect(restoredAssessment?.criteriaVersion).toBe(2);
    const restoredKp = await getKnowledgeProgress('k-opn-pos-it-3bc4', db2);
    expect(restoredKp?.knowledgeId).toBe('k-opn-pos-it-3bc4');

    await testDb.delete();
    await db2.delete();
  });
});
