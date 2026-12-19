import { describe, expect, it } from 'vitest';
import { CurriculumManifestSchema, LessonSchema, QuestionSchema } from '@/data/schemas';
import { INITIAL_FEN } from '@/engine/chessRules';

describe('教材・問題データスキーマ (Zod)', () => {
  it('Type A〜H の全問題形式（Type B 統一ツリー / Type G scriptConfig 含む）を検証できる', () => {
    const questions = [
      {
        questionId: 'q-type-a',
        type: 'single-move',
        fen: INITIAL_FEN,
        instruction: '初手を指してください',
        explanation: 'e4またはd4は中央を支配します',
        acceptedMoves: ['e2e4', 'd2d4'],
        moveComments: {
          e2e4: 'キングズポーンオープニングです。',
          d2d4: 'クイーンズポーンオープニングです。',
        },
        feedback: {
          correct: '正解です。',
          incorrect: '中央を意識しましょう。',
          mistakeTags: {
            a2a3: ['passive-edge-pawn'],
          },
        },
      },
      {
        questionId: 'q-type-b',
        type: 'sequence',
        fen: INITIAL_FEN,
        instruction: '連続手順を指してください',
        explanation: '解説',
        replySelection: 'first',
        solutionLines: [
          {
            move: 'e2e4',
            comment: '中央へポーンを進めます',
            replies: [
              {
                move: 'e7e5',
                comment: '黒も同じように中央へ',
                next: [{ move: 'g1f3' }],
              },
              {
                move: 'c7c5',
                comment: 'シシリアンディフェンスへの分岐',
                next: [{ move: 'g1f3', isAlternative: false }, { move: 'b1c3', isAlternative: true }],
              },
            ],
          },
        ],
      },
      {
        questionId: 'q-type-c',
        type: 'select-square',
        fen: INITIAL_FEN,
        instruction: '中央のマスを選択してください',
        explanation: 'd4/e4/d5/e5',
        acceptedSquares: ['d4', 'e4', 'd5', 'e5'],
        multiSelect: true,
      },
      {
        questionId: 'q-type-d',
        type: 'select-piece',
        fen: INITIAL_FEN,
        instruction: 'キングを選択してください',
        explanation: 'e1のキング',
        acceptedPieces: ['e1'],
      },
      {
        questionId: 'q-type-e',
        type: 'multiple-choice',
        fen: INITIAL_FEN,
        instruction: '正しい選択肢を選んでください',
        explanation: '解説',
        options: [
          { id: 'opt1', label: '中央を支配する', explanation: '正しい原則です' },
          { id: 'opt2', label: '端のポーンだけ進める', explanation: '中央への影響力が弱いです' },
        ],
        correctOptionIds: ['opt1'],
      },
      {
        questionId: 'q-type-f',
        type: 'predict',
        fen: INITIAL_FEN,
        instruction: '相手の狙いを予測してください',
        explanation: '解説',
        answerMode: 'move',
        acceptedMoves: ['e7e5'],
      },
      {
        questionId: 'q-type-g',
        type: 'practice',
        fen: INITIAL_FEN,
        instruction: 'COMに勝利してください',
        explanation: '実践問題',
        successConditions: { goal: 'checkmate', maxMoves: 15 },
        scriptConfig: {
          byMoveHistory: {
            e2e4: { moves: ['e7e5', 'c7c5'], selection: 'random' },
          },
        },
      },
      {
        questionId: 'q-type-h',
        type: 'free-study',
        fen: INITIAL_FEN,
        instruction: '自由に局面を研究してください',
        explanation: '自由研究',
      },
    ];

    for (const q of questions) {
      const parsed = QuestionSchema.safeParse(q);
      expect(parsed.success).toBe(true);
    }
  });

  it('レッスン（flow・demoMoves含む）およびカリキュラムマニフェストを検証できる', () => {
    const lesson = {
      lessonId: 'tac-fork-basic',
      schemaVersion: 1,
      contentVersion: 1,
      categoryId: 'cat-tactics',
      chapterId: 'ch-tactics',
      title: 'フォークの基本',
      titleEn: 'Fork Basics',
      description: '1つの駒で2つ以上の駒を同時に攻撃する戦術を学びます。',
      objectives: ['ナイトフォークの形を見抜ける'],
      difficulty: 'beginner',
      steps: [
        {
          stepId: 'step-intro',
          title: 'フォークとは',
          body: '同時に2つの駒を攻撃します。',
          fen: INITIAL_FEN,
          demoMoves: ['e2e4', 'e7e5'],
          demoMoveComments: { '1': '白が中央を占めます' },
          requiredMove: 'e2e4',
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
      flow: [
        { kind: 'step', id: 'step-intro' },
        { kind: 'question', id: 'q-1' },
      ],
    };

    const manifest = {
      manifestVersion: 1,
      categories: [
        {
          categoryId: 'cat-tactics',
          title: '戦術',
          description: '基本戦術',
          chapters: [
            {
              chapterId: 'ch-tactics',
              title: 'Chapter 2：戦術・タクティクス',
              titleEn: 'Tactics',
              description: 'タクティクス入門',
              lessonIds: ['tac-fork-basic'],
            },
          ],
        },
      ],
    };

    expect(LessonSchema.safeParse(lesson).success).toBe(true);
    expect(CurriculumManifestSchema.safeParse(manifest).success).toBe(true);
  });

  it('不安定なID（大文字や記号含む）や不正FENを拒否する', () => {
    const badLesson = {
      lessonId: 'Invalid Lesson ID!',
      categoryId: 'cat-tactics',
      chapterId: 'ch-tactics',
      title: 'テスト',
      titleEn: 'Test',
      description: '概要',
      objectives: ['目標'],
      difficulty: 'beginner',
      steps: [
        {
          stepId: 'step-1',
          title: 'Step',
          body: 'Body',
          fen: 'bad-fen',
        },
      ],
    };
    expect(LessonSchema.safeParse(badLesson).success).toBe(false);
  });

  it('Phase 3 のカリキュラム v2・5段階難易度・4軸検証フラグ・スキルタグを受理し、v1 マニフェストとも後方互換を持つ', () => {
    const v2Manifest = {
      manifestVersion: 2,
      categories: [
        {
          categoryId: 'cat-tactics',
          title: '戦術',
          titleEn: 'Tactics',
          description: '戦術学習',
          courses: [
            {
              courseId: 'course-fork',
              title: 'フォーク',
              titleEn: 'Fork',
              description: 'フォーク解説',
              status: 'published',
              difficultyRange: [1, 4],
              prerequisites: [],
              skillTags: ['fork.knight.attack'],
              lessons: [
                { lessonId: 'tac-fork-basics', status: 'published', difficultyLevel: 1 },
              ],
            },
          ],
        },
      ],
    };
    expect(CurriculumManifestSchema.safeParse(v2Manifest).success).toBe(true);

    const v1Manifest = {
      manifestVersion: 1,
      categories: [
        {
          categoryId: 'cat-tactics',
          title: '戦術',
          description: '旧形式',
          chapters: [
            {
              chapterId: 'ch-1',
              title: '章1',
              titleEn: 'Ch1',
              description: '旧章',
              lessonIds: ['tac-fork-basics'],
            },
          ],
        },
      ],
    };
    expect(CurriculumManifestSchema.safeParse(v1Manifest).success).toBe(true);

    const p3Lesson = {
      lessonId: 'tac-p3-sample',
      categoryId: 'cat-tactics',
      courseId: 'course-fork',
      lessonKind: 'standard',
      title: 'テスト',
      titleEn: 'Test',
      description: '概要',
      objectives: ['目標'],
      difficulty: 'beginner',
      difficultyLevel: 2,
      skillTags: ['fork.knight.attack'],
      verification: {
        ruleVerified: true,
        engineVerified: false,
        aiReviewed: true,
        humanReviewed: false,
      },
      steps: [{ stepId: 'step-1', title: 'S', body: 'B', fen: INITIAL_FEN }],
    };
    expect(LessonSchema.safeParse(p3Lesson).success).toBe(true);
  });
});
