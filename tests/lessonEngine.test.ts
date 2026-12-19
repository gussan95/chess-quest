import { describe, expect, it } from 'vitest';
import type { Lesson } from '@/data/schemas';
import { INITIAL_FEN } from '@/engine/chessRules';
import {
  buildLessonPlaylist,
  computeLessonCompletionSummary,
  createFreshLessonSession,
  moveToItemAtIndex,
  requestQuestionHint,
  restoreLessonSession,
  retryCurrentItem,
  skipCurrentItem,
  stepDemoTo,
  submitQuestionAnswer,
  submitStepRequiredMove,
  toSessionSnapshot,
  undoLastUserMoveInItem,
} from '@/engine/lesson/lessonSession';

function createSampleLesson(): Lesson {
  return {
    lessonId: 'engine-test-lesson',
    schemaVersion: 1,
    contentVersion: 1,
    categoryId: 'cat-test',
    chapterId: 'ch-test',
    lessonKind: 'standard',
    title: 'エンジンテスト教材',
    titleEn: 'Engine Test Lesson',
    description: '状態遷移テスト用',
    objectives: ['テスト通過'],
    difficulty: 'beginner',
    prerequisites: [],
    tags: ['tactics'],
    skillTags: [],
    steps: [
      {
        stepId: 'step-1',
        title: 'デモと誘導',
        body: 'まず1手動かしてください。',
        fen: INITIAL_FEN,
        orientation: 'w',
        arrows: [],
        highlights: [],
        demoMoves: ['e2e4', 'e7e5'],
        demoMoveComments: { '1': 'e4です', '2': 'e5です' },
        requiredMove: 'e2e4',
        autoOpponentMove: 'e7e5',
        allowFreeExplore: true,
        hints: {},
      },
    ],
    questions: [
      {
        questionId: 'q-seq',
        role: 'check',
        type: 'sequence',
        fen: INITIAL_FEN,
        orientation: 'w',
        instruction: '1. e4 e5 2. Nf3 を指してください',
        explanation: '完了',
        replySelection: 'first',
        solutionLines: [
          {
            move: 'e2e4',
            replies: [
              {
                move: 'e7e5',
                next: [{ move: 'g1f3' }],
              },
            ],
          },
        ],
        hints: { level1: '中央ポーンから' },
        arrows: [],
        highlights: [],
        explanationArrows: [],
        explanationHighlights: [],
        allowSkip: true,
        tags: ['opening'],
      },
      {
        questionId: 'q-prac',
        role: 'practice',
        type: 'practice',
        fen: INITIAL_FEN,
        orientation: 'w',
        instruction: '実践テスト',
        explanation: '解説',
        successConditions: { goal: 'checkmate', maxMoves: 5 },
        scriptConfig: {
          byMoveHistory: {
            e2e4: { moves: ['c7c5', 'e7e5'], selection: 'random' },
          },
        },
        hints: {},
        arrows: [],
        highlights: [],
        explanationArrows: [],
        explanationHighlights: [],
        allowSkip: true,
        tags: ['practice'],
      },
    ],
    flow: [
      { kind: 'step', id: 'step-1' },
      { kind: 'question', id: 'q-seq' },
      { kind: 'question', id: 'q-prac' },
    ],
    relatedLessons: [],
    sources: [],
  };
}

describe('レッスン再生エンジン (lessonSession)', () => {
  it('flow に沿ってプレイリストを構築し、デモ送り・誘導着手を処理できる', () => {
    const lesson = createSampleLesson();
    const playlist = buildLessonPlaylist(lesson);
    expect(playlist.map((p) => p.id)).toEqual(['step-1', 'q-seq', 'q-prac']);

    let state = createFreshLessonSession(lesson);
    state = stepDemoTo(state, 1);
    expect(state.stepDemoIndex).toBe(1);
    expect(state.feedbackText).toBe('e4です');

    // リセットして誘導着手
    state = retryCurrentItem(state);
    const reqRes = submitStepRequiredMove(state, 'e2e4');
    state = reqRes.state;
    expect(state.stepRequiredCompleted).toBe(true);
    expect(state.moveHistory).toEqual(['e2e4', 'e7e5']);
  });

  it('問題途中の状態（Type B 分岐途中・試行回数・ヒントレベル）をスナップショットから完全復元できる', () => {
    const lesson = createSampleLesson();
    let state = createFreshLessonSession(lesson);
    state = moveToItemAtIndex(state, 1); // q-seq

    // 1回間違える
    const wrong1 = submitQuestionAnswer(state, { kind: 'move', uci: 'a2a3' });
    state = wrong1.state;
    expect(state.attemptCount).toBe(1);

    // ヒントレベル1を取得
    state = requestQuestionHint(state);
    expect(state.maxHintLevelUsed).toBe(1);

    // Type B の1手目 (e2e4 -> 自動応手 e7e5) まで進めたところで途中離脱を想定
    const step1 = submitQuestionAnswer(state, { kind: 'move', uci: 'e2e4' });
    state = step1.state;
    expect(state.moveHistory).toEqual(['e2e4', 'e7e5']);
    expect(state.answerState).toBe('in_progress');

    const snapshot = toSessionSnapshot(state);

    // アプリ再起動後に復元
    const restored = restoreLessonSession(lesson, snapshot);
    expect(restored.restoreStatus).toBe('exact');
    expect(restored.state.currentIndex).toBe(1);
    expect(restored.state.currentFen).toBe(state.currentFen);
    expect(restored.state.moveHistory).toEqual(['e2e4', 'e7e5']);
    expect(restored.state.attemptCount).toBe(1);
    expect(restored.state.maxHintLevelUsed).toBe(1);
    expect(restored.state.activeHint?.level).toBe(1);
    expect(restored.state.currentSequenceNodes.map((n) => n.move)).toEqual(['g1f3']);

    // 復元状態から 2 手目 (g1f3) を指して正解完了できる
    const step2 = submitQuestionAnswer(restored.state, { kind: 'move', uci: 'g1f3' });
    expect(step2.state.answerState).toBe('solved');
    expect(step2.historyToRecord?.attemptCount).toBe(2);
    expect(step2.historyToRecord?.isFirstAttemptCorrect).toBe(false); // 途中誤答ありなので初回正解ではない
  });

  it('Type G の random 応手は途中再開時に再抽選されず、unsupported は誤答に計上されない', () => {
    const lesson = createSampleLesson();
    let state = createFreshLessonSession(lesson);
    state = moveToItemAtIndex(state, 2); // q-prac

    // rng=0.9 -> 2番目の候補 e7e5 が確定
    const p1 = submitQuestionAnswer(state, { kind: 'move', uci: 'e2e4' }, Date.now(), () => 0.9);
    state = p1.state;
    expect(state.moveHistory).toEqual(['e2e4', 'e7e5']);

    // 次に想定外の手 (a2a3) を指す → unsupported になるが attemptCount は 0 のまま！
    const unsup = submitQuestionAnswer(state, { kind: 'move', uci: 'a2a3' });
    expect(unsup.attemptToRecord).toBeUndefined();
    expect(unsup.state.answerState).toBe('unsupported');
    expect(unsup.state.attemptCount).toBe(0);

    // 1手戻す
    state = undoLastUserMoveInItem(unsup.state);
    expect(state.moveHistory).toEqual(['e2e4', 'e7e5']);

    // スキップで確定し、サマリーで初回正解率やスキップ数を確認
    const skipped = skipCurrentItem(state);
    expect(skipped.historyToRecord?.skipped).toBe(true);
    expect(skipped.historyToRecord?.attemptCount).toBe(0);

    const summary = computeLessonCompletionSummary(skipped.state);
    expect(summary.totalQuestions).toBe(2);
    expect(summary.skippedCount).toBe(1);
  });

  it('教材更新で手順が不整合になったスナップショットは安全にフォールバックし、closed済みは新規開始になる', () => {
    const lesson = createSampleLesson();
    let state = createFreshLessonSession(lesson);
    state = moveToItemAtIndex(state, 1);
    state = submitQuestionAnswer(state, { kind: 'move', uci: 'e2e4' }).state;
    const snap = toSessionSnapshot(state);

    // 教材側の q-seq の開始 FEN を別局面に変更（contentVersion: 2）
    const updatedLesson: Lesson = {
      ...lesson,
      contentVersion: 2,
      questions: lesson.questions.map((q) =>
        q.questionId === 'q-seq'
          ? {
              ...q,
              fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1',
            }
          : q,
      ),
    };

    const restored = restoreLessonSession(updatedLesson, snap);
    expect(restored.restoreStatus).toBe('fallback-item');
    expect(restored.state.currentFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    expect(restored.state.moveHistory).toEqual([]);

    // closed: true のスナップショットからは途中状態が復活しない
    const closedSnap = { ...snap, closed: true };
    const afterClose = restoreLessonSession(lesson, closedSnap);
    expect(afterClose.restoreStatus).toBe('fresh');
    expect(afterClose.state.currentIndex).toBe(0);
  });
});
