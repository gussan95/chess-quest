import { describe, expect, it } from 'vitest';
import { getAllLessons, getRawCurriculumData, getRawLessonDataList } from '@/data/lessonRepository';
import { INITIAL_FEN } from '@/engine/chessRules';
import {
  validateLessonCollection,
  validateLessonData,
} from '@/engine/lesson/lessonValidator';

function makeBaseLesson(overrides: Record<string, unknown> = {}) {
  return {
    lessonId: 'sample-lesson',
    schemaVersion: 1,
    contentVersion: 1,
    categoryId: 'cat-test',
    chapterId: 'ch-test',
    title: 'テスト教材',
    titleEn: 'Test Lesson',
    description: '検証用テスト教材です。',
    objectives: ['テストを通過する'],
    difficulty: 'beginner',
    steps: [
      {
        stepId: 'step-1',
        title: '導入',
        body: '盤面を確認します。',
        fen: INITIAL_FEN,
        demoMoves: ['e2e4', 'e7e5'],
      },
    ],
    questions: [
      {
        questionId: 'q-1',
        type: 'single-move',
        fen: INITIAL_FEN,
        instruction: 'e4を指してください',
        explanation: '中央支配',
        acceptedMoves: ['e2e4'],
      },
    ],
    ...overrides,
  };
}

describe('教材データ自動検証器 (lessonValidator)', () => {
  it('正しい教材データをエラーなしで検証できる', () => {
    const res = validateLessonData(makeBaseLesson());
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);
  });

  it('非合法手・空マス指定(Type D)・Type B 不正ツリー・存在しない flow 参照を検出できる', () => {
    const invalid = makeBaseLesson({
      steps: [
        {
          stepId: 'step-1',
          title: '導入',
          body: '違法デモ手',
          fen: INITIAL_FEN,
          demoMoves: ['e2e5'], // 違法手
        },
      ],
      questions: [
        {
          questionId: 'q-d',
          type: 'select-piece',
          fen: INITIAL_FEN,
          instruction: '空きマス指定エラー',
          explanation: 'e4には駒がない',
          acceptedPieces: ['e4'],
        },
        {
          questionId: 'q-b',
          type: 'sequence',
          fen: INITIAL_FEN,
          instruction: '相手応手後の次手が空エラー',
          explanation: '解説',
          solutionLines: [
            {
              move: 'e2e4',
              replies: [{ move: 'e7e5', next: [] }],
            },
          ],
        },
      ],
      flow: [{ kind: 'question', id: 'non-existent-q' }],
    });

    const res = validateLessonData(invalid);
    expect(res.ok).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toContain('INVALID_DEMO_MOVE');
    expect(codes).toContain('NO_PIECE_ON_ACCEPTED_SQUARE');
    expect(codes).toContain('EMPTY_SEQUENCE_NEXT_AFTER_REPLY');
    expect(codes).toContain('UNKNOWN_FLOW_QUESTION_ID');
  });

  it('コレクション全体で lessonId 重複およびカリキュラムの未知ID参照を検出できる', () => {
    const l1 = makeBaseLesson({ lessonId: 'dup-lesson' });
    const l2 = makeBaseLesson({
      lessonId: 'dup-lesson',
      questions: [
        {
          questionId: 'q-1',
          type: 'single-move',
          fen: INITIAL_FEN,
          instruction: 'd4を指してください',
          explanation: '中央支配',
          acceptedMoves: ['d2d4'],
        },
      ],
    });
    const curriculum = {
      manifestVersion: 1,
      categories: [
        {
          categoryId: 'cat-test',
          title: 'テスト',
          description: 'テスト',
          chapters: [
            {
              chapterId: 'ch-test',
              title: '章1',
              titleEn: 'Ch1',
              description: '章1',
              lessonIds: ['dup-lesson', 'missing-lesson'],
            },
          ],
        },
      ],
    };

    const res = validateLessonCollection([l1, l2], curriculum);
    expect(res.ok).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toContain('DUPLICATE_LESSON_ID');
    expect(codes).toContain('UNKNOWN_CURRICULUM_LESSON_ID');
  });

  it('収録されているサンプル教材5本およびカリキュラムJSONがすべてエラー0で検証を通過する', () => {
    const rawLessons = getRawLessonDataList();
    const rawCurriculum = getRawCurriculumData();

    expect(rawLessons.length).toBeGreaterThanOrEqual(5);
    const res = validateLessonCollection(rawLessons, rawCurriculum);
    expect(res.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(res.ok).toBe(true);

    const loaded = getAllLessons();
    expect(loaded.map((l) => l.lessonId)).toEqual([
      'tac-fork-basics',
      'tac-pin-basics',
      'tac-multi-move-combo',
      'opn-italian-intro',
      'str-multi-solution-choices',
    ]);
  });
});
