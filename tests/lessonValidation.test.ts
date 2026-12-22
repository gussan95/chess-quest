import { describe, expect, it } from 'vitest';
import {
  getAllLessonMetadata,
  getRawCurriculumData,
  getRawSkillTagData,
} from '@/data/lessonRepository';
import {
  loadRawLessonsFromFs,
  loadValidatedLessonsFromFs,
} from './helpers/loadAllLessonsNode';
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

  it('循環前提・未登録スキルタグ・非手番キングチェック・確認テストプール不足を検出できる', () => {
    const a = makeBaseLesson({
      lessonId: 'cycle-a',
      prerequisites: ['cycle-b'],
      skillTags: ['unknown.invalid.tag'],
      questions: [
        {
          questionId: 'q-opp-check',
          type: 'single-move',
          // 白の手番なのに黒キング e8 が白ルーク e1 にチェックされている不正局面
          fen: '4k3/8/8/8/8/8/8/4RK2 w - - 0 1',
          instruction: '不正局面',
          explanation: 'エラー検出用',
          acceptedMoves: ['f1e2'],
        },
      ],
    });
    const b = makeBaseLesson({
      lessonId: 'cycle-b',
      prerequisites: ['cycle-a'],
      assessmentConfig: {
        passThresholdPercent: 80,
        drawCount: 5,
        disallowHints: true,
        disallowReveal: true,
        hideThemeLabel: true,
        poolGroups: [{ groupId: 'grp1', label: 'G1', drawCount: 2, requiredMinCorrect: 1 }],
      },
      questions: [
        {
          questionId: 'q-b1',
          type: 'single-move',
          poolGroup: 'grp1',
          fen: INITIAL_FEN,
          instruction: 'e4',
          explanation: 'e4',
          acceptedMoves: ['e2e4'],
        },
      ],
    });

    const skillTags = {
      schemaVersion: 1,
      tags: [{ tagId: 'fork.knight.attack', label: 'ナイトフォーク', description: '説明' }],
    };

    const res = validateLessonCollection([a, b], undefined, skillTags);
    expect(res.ok).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toContain('PREREQUISITE_CYCLE');
    expect(codes).toContain('UNKNOWN_SKILL_TAG');
    expect(codes).toContain('OPPONENT_KING_ALREADY_IN_CHECK');
    expect(codes).toContain('ASSESSMENT_POOL_TOO_SMALL');
    expect(codes).toContain('ASSESSMENT_GROUP_POOL_TOO_SMALL');
  });

  it('確認テスト/実戦判断での execute-tactic 禁止・重複FEN禁止・無効化バージョン整合性を検出できる', () => {
    const std = makeBaseLesson({
      lessonId: 'std-l',
      courseId: 'course-x',
      questions: [
        {
          questionId: 'q-std-1',
          type: 'single-move',
          questionPurpose: 'execute-tactic',
          stepPhase: 'practical',
          questionVersion: 1,
          invalidatedBeforeVersion: 2, // questionVersion < invalidatedBeforeVersion でエラー
          fen: INITIAL_FEN,
          instruction: 'e4',
          explanation: 'e4',
          acceptedMoves: ['e2e4'],
        },
      ],
    });
    const testLesson = makeBaseLesson({
      lessonId: 'test-l',
      courseId: 'course-x',
      lessonKind: 'mastery_assessment',
      questions: [
        {
          questionId: 'q-test-1',
          type: 'single-move',
          questionPurpose: 'execute-tactic',
          stepPhase: 'mastery',
          fen: INITIAL_FEN, // std-l と重複
          instruction: 'e4',
          explanation: 'e4',
          acceptedMoves: ['e2e4'],
        },
      ],
    });

    const res = validateLessonCollection([std, testLesson]);
    expect(res.ok).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toContain('DISALLOWED_EXECUTE_TACTIC_IN_PRACTICAL');
    expect(codes).toContain('INVALID_INVALIDATION_VERSION');
    expect(codes).toContain('ASSESSMENT_DUPLICATE_COURSE_FEN');
  });

  it('収録されている全教材・カリキュラムv2・スキルタグ・lessonMetadata.json が同期かつエラー0で検証を通過する', () => {
    const rawLessons = loadRawLessonsFromFs();
    const rawCurriculum = getRawCurriculumData();
    const rawSkillTags = getRawSkillTagData();

    expect(rawLessons.length).toBeGreaterThanOrEqual(35);
    const res = validateLessonCollection(rawLessons, rawCurriculum, rawSkillTags);
    expect(res.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(res.ok).toBe(true);

    const loaded = loadValidatedLessonsFromFs();
    const forkIds = loaded
      .filter((l) => l.courseId === 'course-tactics-fork')
      .map((l) => l.lessonId);
    expect(forkIds).toEqual([
      'tac-fork-basics',
      'tac-fork-knight',
      'tac-fork-pawn',
      'tac-fork-other-pieces',
      'tac-fork-conditions',
      'tac-fork-preparation',
      'tac-fork-decoy',
      'tac-fork-predict',
      'tac-fork-defense',
      'tac-fork-practical',
      'tac-fork-mastery-test',
    ]);

    // lessonMetadata.json が全教材 JSON と完全同期していること
    const metadataList = getAllLessonMetadata();
    expect(metadataList.map((m) => m.lessonId)).toEqual(loaded.map((l) => l.lessonId));
    for (let i = 0; i < loaded.length; i++) {
      expect(metadataList[i].contentVersion).toBe(loaded[i].contentVersion);
      expect(metadataList[i].totalQuestionCount ?? metadataList[i].questionCount).toBe(loaded[i].questions.length);
      expect(metadataList[i].questionCount).toBe(metadataList[i].activeQuestionCount ?? loaded[i].questions.length);
      expect(metadataList[i].stepCount).toBe(loaded[i].steps.length);
    }

    // humanReviewed はすべて false（人間レビュー未実施）
    for (const l of loaded) {
      expect(l.verification?.humanReviewed).toBe(false);
    }
  });
});
