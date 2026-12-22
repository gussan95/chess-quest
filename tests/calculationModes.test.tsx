import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LessonPlayer } from '@/components/LessonPlayer/LessonPlayer';
import { SettingsProvider } from '@/hooks/useSettings';
import type { Lesson } from '@/data/schemas';
import {
  createFreshLessonSession,
  startCalculationAnswer,
  submitQuestionAnswer,
} from '@/engine/lesson/lessonSession';

const SAMPLE_CALC_LESSON: Lesson = {
  lessonId: 'test-calc-lesson',
  schemaVersion: 1,
  contentVersion: 1,
  categoryId: 'cat-tactics',
  lessonKind: 'standard',
  title: '計算・手順予測テスト',
  titleEn: 'Calc Mode Test',
  description: 'calculate と predict-line の単体テスト用教材',
  objectives: ['テスト目標'],
  difficulty: 'advanced',
  difficultyLevel: 5,
  prerequisites: [],
  relatedLessons: [],
  sources: [],
  tags: ['test'],
  skillTags: [],
  steps: [],
  questions: [
    {
      questionId: 'q-test-calc',
      role: 'application',
      type: 'sequence',
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      orientation: 'w',
      instruction: '頭の中で計算してから回答を開始してください。',
      explanation: '解説テキスト',
      hints: { level1: 'ヒント1' },
      feedback: {
        correct: '正解です',
        incorrect: '通常の誤答文',
      },
      solutionLines: [
        {
          move: 'g1f3',
          comment: '1手目',
          replies: [
            {
              move: 'b8c6',
              comment: '相手応手',
              next: [{ move: 'f1c4', comment: '完了' }],
            },
          ],
        },
      ],
      replySelection: 'first',
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
      calculationMode: 'calculate',
    },
    {
      questionId: 'q-test-predict',
      role: 'practice',
      type: 'sequence',
      fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      orientation: 'w',
      instruction: '自分と相手の両方の最善手を交互に入力してください。',
      explanation: '解説テキスト',
      hints: { level1: 'ヒント1' },
      solutionLines: [
        {
          move: 'g1f3',
          comment: '1手目',
          replies: [
            {
              move: 'b8c6',
              comment: '相手応手予測OK',
              next: [{ move: 'f1c4', comment: '予測完了' }],
            },
          ],
        },
      ],
      replySelection: 'first',
      arrows: [],
      highlights: [],
      explanationArrows: [],
      explanationHighlights: [],
      allowSkip: true,
      tags: [],
      calculationMode: 'predict-line',
    },
  ],
  flow: [
    { kind: 'question', id: 'q-test-calc' },
    { kind: 'question', id: 'q-test-predict' },
  ],
};

describe('計算モード & 手順予測モード', () => {
  it('calculate モードでは回答開始前に入力を評価せず、開始後の誤答は中立フィードバックを返す', () => {
    const s0 = createFreshLessonSession(SAMPLE_CALC_LESSON);
    expect(s0.calculationReady).toBe(false);

    // 開始前の入力は警告だけで試行カウントしない
    const beforeStart = submitQuestionAnswer(s0, { kind: 'move', uci: 'd2d4' });
    expect(beforeStart.state.attemptCount).toBe(0);
    expect(beforeStart.state.feedbackTone).toBe('warning');

    // 回答開始後は誤答を評価し、ヒントを漏らさない中立メッセージにする
    const started = startCalculationAnswer(s0);
    expect(started.calculationReady).toBe(true);
    const wrong = submitQuestionAnswer(started, { kind: 'move', uci: 'd2d4' });
    expect(wrong.state.attemptCount).toBe(1);
    expect(wrong.state.feedbackText).toContain('不正解です');
    expect(wrong.state.feedbackText).not.toContain('ヒント');
    expect(wrong.state.transientHighlights).toEqual([]);
  });

  it('predict-line モードでは自分手の後に相手応手を自動再生せず、ユーザーに予測入力を求める', () => {
    const s0 = createFreshLessonSession(SAMPLE_CALC_LESSON);
    const sPredict = {
      ...s0,
      currentIndex: 1,
      calculationReady: true,
      currentSequenceNodes: SAMPLE_CALC_LESSON.questions[1].type === 'sequence'
        ? SAMPLE_CALC_LESSON.questions[1].solutionLines
        : [],
    };

    const afterMyMove = submitQuestionAnswer(sPredict, { kind: 'move', uci: 'g1f3' });
    expect(afterMyMove.state.answerState).toBe('in_progress');
    expect(afterMyMove.state.predictExpectingOpponent).toBe(true);
    expect(afterMyMove.state.pendingReplyBranches).toHaveLength(1);
    expect(afterMyMove.state.moveHistory).toEqual(['g1f3']);

    // 誤った相手応手予測
    const wrongOpp = submitQuestionAnswer(afterMyMove.state, { kind: 'move', uci: 'a7a6' });
    expect(wrongOpp.state.answerState).toBe('incorrect');
    expect(wrongOpp.state.predictExpectingOpponent).toBe(true);

    // 正しい相手応手予測
    const rightOpp = submitQuestionAnswer(afterMyMove.state, { kind: 'move', uci: 'b8c6' });
    expect(rightOpp.state.answerState).toBe('in_progress');
    expect(rightOpp.state.predictExpectingOpponent).toBe(false);
    expect(rightOpp.state.moveHistory).toEqual(['g1f3', 'b8c6']);

    // 最終の自分手でクリア
    const finish = submitQuestionAnswer(rightOpp.state, { kind: 'move', uci: 'f1c4' });
    expect(finish.state.answerState).toBe('solved');
    expect(finish.state.predictExpectingOpponent).toBe(false);
  });

  it('LessonPlayer UI で calculate モードの回答開始ボタンを表示・解除できる', () => {
    render(
      <SettingsProvider>
        <MemoryRouter>
          <LessonPlayer
            lesson={SAMPLE_CALC_LESSON}
            initialSnapshot={null}
            nextLesson={null}
          />
        </MemoryRouter>
      </SettingsProvider>,
    );

    const startBtn = screen.getByTestId('start-calculation-btn');
    expect(startBtn).toBeInTheDocument();
    fireEvent.click(startBtn);
    expect(screen.queryByTestId('start-calculation-btn')).not.toBeInTheDocument();
    expect(screen.getByText(/回答を開始しました/)).toBeInTheDocument();
  });
});
