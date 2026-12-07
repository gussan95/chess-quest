import { describe, expect, it } from 'vitest';
import type { Question } from '@/data/schemas';
import { getPositionKey, INITIAL_FEN } from '@/engine/chessRules';
import { evaluateQuestionAnswer, getQuestionHint } from '@/engine/lesson/evaluators/evaluateQuestion';
import { BasicAdaptiveSrsScheduler } from '@/engine/srs/basicSrsScheduler';

describe('問題形式別エバリュエータ (Type A〜H) & SRS', () => {
  it('Type A: 複数正解手・個別解説・誤答タグを正しく判定する', () => {
    const q: Question = {
      questionId: 'q-a',
      role: 'check',
      type: 'single-move',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: '中央へポーンを進めてください',
      explanation: 'e4またはd4が中央支配の基本です',
      acceptedMoves: ['e2e4', 'd2d4'],
      moveComments: {
        e2e4: 'e4はオープンゲームの基本手です。',
        d2d4: 'd4は堅実なクイーンズポーンゲームです。',
      },
      feedback: {
        correct: '正解',
        incorrect: '中央を意識してください',
        mistakeTags: { a2a3: ['passive-edge-pawn'] },
      },
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };

    const ok1 = evaluateQuestionAnswer(
      q,
      { kind: 'move', uci: 'd2d4' },
      { initialQuestionFen: INITIAL_FEN, currentFen: INITIAL_FEN, moveHistory: [], userMoveCount: 0 },
    );
    expect(ok1.outcome).toBe('correct');
    expect(ok1.isComplete).toBe(true);
    expect(ok1.feedbackText).toContain('クイーンズポーン');

    const ng = evaluateQuestionAnswer(
      q,
      { kind: 'move', uci: 'a2a3' },
      { initialQuestionFen: INITIAL_FEN, currentFen: INITIAL_FEN, moveHistory: [], userMoveCount: 0 },
    );
    expect(ng.outcome).toBe('incorrect');
    expect(ng.mistakeTags).toEqual(['passive-edge-pawn']);
    expect(ng.countsAsAttempt).toBe(true);
  });

  it('Type B: 複数正解手順と相手応手ツリーを辿って完了できる', () => {
    const q: Question = {
      questionId: 'q-b',
      role: 'check',
      type: 'sequence',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: 'e4-e5 から Nf3 を指してください',
      explanation: '完了',
      replySelection: 'first',
      solutionLines: [
        {
          move: 'e2e4',
          replies: [
            {
              move: 'e7e5',
              next: [{ move: 'g1f3' }, { move: 'b1c3', isAlternative: true }],
            },
          ],
        },
      ],
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };

    const step1 = evaluateQuestionAnswer(
      q,
      { kind: 'move', uci: 'e2e4' },
      {
        initialQuestionFen: INITIAL_FEN,
        currentFen: INITIAL_FEN,
        moveHistory: [],
        userMoveCount: 0,
        currentSequenceNodes: q.solutionLines,
      },
    );
    expect(step1.outcome).toBe('progress');
    expect(step1.isComplete).toBe(false);
    expect(step1.opponentAutoMove?.uci).toBe('e7e5');
    expect(step1.nextSequenceNodes).toHaveLength(2);

    // 2手目で別解 (b1c3) を指してクリア
    const step2 = evaluateQuestionAnswer(
      q,
      { kind: 'move', uci: 'b1c3' },
      {
        initialQuestionFen: INITIAL_FEN,
        currentFen: step1.nextFen,
        moveHistory: ['e2e4', 'e7e5'],
        userMoveCount: 1,
        currentSequenceNodes: step1.nextSequenceNodes,
      },
    );
    expect(step2.outcome).toBe('correct');
    expect(step2.isComplete).toBe(true);
  });

  it('Type C / D / E / F / H をそれぞれ正しく判定する', () => {
    const qC: Question = {
      questionId: 'q-c',
      role: 'check',
      type: 'select-square',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: '中央4マスのうち e4 と d4 を選んでください',
      explanation: '解説',
      acceptedSquares: ['e4', 'd4'],
      multiSelect: true,
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };

    expect(
      evaluateQuestionAnswer(
        qC,
        { kind: 'squares', squares: ['d4', 'e4'] },
        { initialQuestionFen: INITIAL_FEN, currentFen: INITIAL_FEN, moveHistory: [], userMoveCount: 0 },
      ).outcome,
    ).toBe('correct');

    const partialC = evaluateQuestionAnswer(
      qC,
      { kind: 'squares', squares: ['e4', 'h8'] },
      { initialQuestionFen: INITIAL_FEN, currentFen: INITIAL_FEN, moveHistory: [], userMoveCount: 0 },
    );
    expect(partialC.outcome).toBe('incorrect');
    expect(partialC.boardHighlights).toEqual([
      { square: 'e4', type: 'correct' },
      { square: 'h8', type: 'incorrect' },
    ]);

    const qD: Question = {
      questionId: 'q-d',
      role: 'check',
      type: 'select-piece',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: '白のキングを選択してください',
      explanation: 'e1です',
      acceptedPieces: ['e1'],
      multiSelect: false,
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };
    expect(
      evaluateQuestionAnswer(
        qD,
        { kind: 'squares', squares: ['e1'] },
        { initialQuestionFen: INITIAL_FEN, currentFen: INITIAL_FEN, moveHistory: [], userMoveCount: 0 },
      ).outcome,
    ).toBe('correct');

    const qE: Question = {
      questionId: 'q-e',
      role: 'check',
      type: 'multiple-choice',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: '選択',
      explanation: '解説',
      options: [
        { id: 'a', label: 'A', explanation: 'Aは違います' },
        { id: 'b', label: 'B' },
      ],
      correctOptionIds: ['b'],
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };
    const resE = evaluateQuestionAnswer(
      qE,
      { kind: 'options', optionIds: ['a'] },
      { initialQuestionFen: INITIAL_FEN, currentFen: INITIAL_FEN, moveHistory: [], userMoveCount: 0 },
    );
    expect(resE.outcome).toBe('incorrect');
    expect(resE.feedbackText).toBe('Aは違います');

    const qF: Question = {
      questionId: 'q-f',
      role: 'check',
      type: 'predict',
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      orientation: 'w',
      instruction: '黒の予測手',
      explanation: 'e5',
      answerMode: 'move',
      acceptedMoves: ['e7e5'],
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };
    expect(
      evaluateQuestionAnswer(
        qF,
        { kind: 'move', uci: 'e7e5' },
        {
          initialQuestionFen: qF.fen,
          currentFen: qF.fen,
          moveHistory: [],
          userMoveCount: 0,
        },
      ).outcome,
    ).toBe('correct');

    const qH: Question = {
      questionId: 'q-h',
      role: 'standalone',
      type: 'free-study',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: '自由研究',
      explanation: '研究完了',
      suggestedLines: [],
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };
    expect(
      evaluateQuestionAnswer(
        qH,
        { kind: 'complete-free-study' },
        { initialQuestionFen: INITIAL_FEN, currentFen: INITIAL_FEN, moveHistory: [], userMoveCount: 0 },
      ).outcome,
    ).toBe('correct');
  });

  it('Type G: byMoveHistory優先・random再抽選防止・未定義時unsupported(誤答非集計)を厳守する', () => {
    const afterE4Fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const posKeyAfterE4 = getPositionKey(afterE4Fen);

    const qG: Question = {
      questionId: 'q-g',
      role: 'practice',
      type: 'practice',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: 'テスト実践',
      explanation: '解説',
      successConditions: { goal: 'checkmate', maxMoves: 5 },
      scriptConfig: {
        // 優先度1: byMoveHistory が byPositionKey より優先される
        byMoveHistory: {
          e2e4: { moves: ['c7c5', 'e7e6'], selection: 'random' },
        },
        byPositionKey: {
          [posKeyAfterE4]: { moves: ['e7e5'], selection: 'first' },
        },
      },
      hints: {},
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };

    // rng=0.9 -> 'e7e6' が選ばれる（byPositionKey の e7e5 より byMoveHistory が優先）
    const r1 = evaluateQuestionAnswer(
      qG,
      { kind: 'move', uci: 'e2e4' },
      {
        initialQuestionFen: INITIAL_FEN,
        currentFen: INITIAL_FEN,
        moveHistory: [],
        userMoveCount: 0,
        rng: () => 0.9,
      },
    );
    expect(r1.outcome).toBe('progress');
    expect(r1.opponentAutoMove?.uci).toBe('e7e6');
    expect(r1.resolvedReplyEntry).toBeDefined();

    // 同じキャッシュを渡して rng=0.0 で再評価しても再抽選されず 'e7e6' が維持される
    const r1Replayed = evaluateQuestionAnswer(
      qG,
      { kind: 'move', uci: 'e2e4' },
      {
        initialQuestionFen: INITIAL_FEN,
        currentFen: INITIAL_FEN,
        moveHistory: [],
        userMoveCount: 0,
        resolvedRepliesCache: {
          [r1.resolvedReplyEntry!.key]: r1.resolvedReplyEntry!.moveUci,
        },
        rng: () => 0.0,
      },
    );
    expect(r1Replayed.opponentAutoMove?.uci).toBe('e7e6');

    // 想定外手 (d2d4) → スクリプト未定義なので簡易フォールバックせず unsupported、かつ countsAsAttempt === false
    const unsupportedRes = evaluateQuestionAnswer(
      qG,
      { kind: 'move', uci: 'd2d4' },
      {
        initialQuestionFen: INITIAL_FEN,
        currentFen: INITIAL_FEN,
        moveHistory: [],
        userMoveCount: 0,
      },
    );
    expect(unsupportedRes.outcome).toBe('unsupported');
    expect(unsupportedRes.countsAsAttempt).toBe(false);
    expect(unsupportedRes.opponentAutoMove).toBeUndefined();
  });

  it('段階ヒント Level 1→2→3 と SRS 適応間隔算出が機能する', () => {
    const q: Question = {
      questionId: 'q-hint',
      role: 'check',
      type: 'single-move',
      fen: INITIAL_FEN,
      orientation: 'w',
      instruction: '中央へ',
      explanation: 'e4',
      acceptedMoves: ['e2e4'],
      hints: { level1: '中央を見ましょう' },
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
    };

    const h1 = getQuestionHint(q, 1);
    const h2 = getQuestionHint(q, 2);
    const h3 = getQuestionHint(q, 3);
    expect(h1.text).toBe('中央を見ましょう');
    expect(h2.highlights).toEqual([{ square: 'e2', type: 'hint' }]);
    expect(h3.arrows).toEqual([{ from: 'e2', to: 'e4', color: 'green' }]);

    const srs = new BasicAdaptiveSrsScheduler();
    const base = new Date('2026-12-08T00:00:00Z');
    const perfect = srs.scheduleInitialLessonReview({
      lessonId: 'l1',
      mastery: 100,
      firstAttemptAccuracy: 100,
      hintUsedCount: 0,
      skippedCount: 0,
      completionMethod: 'completed',
      completedAt: base,
    });
    const struggled = srs.scheduleInitialLessonReview({
      lessonId: 'l1',
      mastery: 50,
      firstAttemptAccuracy: 30,
      hintUsedCount: 3,
      skippedCount: 1,
      completionMethod: 'completed',
      completedAt: base,
    });
    const skipped = srs.scheduleInitialLessonReview({
      lessonId: 'l1',
      mastery: 100,
      firstAttemptAccuracy: null,
      hintUsedCount: 0,
      skippedCount: 0,
      completionMethod: 'manual-skip',
      completedAt: base,
    });
    expect(perfect.intervalDays).toBe(3);
    expect(struggled.intervalDays).toBe(1);
    expect(skipped.intervalDays).toBe(7);
  });
});
