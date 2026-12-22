import { describe, expect, it } from 'vitest';
import { getAllLessonMetadata, loadLessonById } from '@/data/lessonRepository';
import {
  buildAcademyProgressSnapshot,
  findLessonsBySkillTags,
  resolveAcademyCategories,
  resolveRecommendedActions,
} from '@/engine/academy/curriculumService';
import type { LessonProgressRecord } from '@/storage/database/types';

function makeProgress(
  lessonId: string,
  status: LessonProgressRecord['status'],
  completionMethod: LessonProgressRecord['completionMethod'] = 'completed',
): LessonProgressRecord {
  return {
    lessonId,
    status,
    studyCount: 1,
    correctCount: 5,
    incorrectCount: 0,
    hintUsedCount: 0,
    firstAttemptAccuracy: 100,
    completionMethod,
    lastContentVersion: 1,
    lastStepIndex: 0,
    mastery: status === 'mastered' ? 90 : 80,
    masteredAt: status === 'mastered' ? '2026-12-19T00:00:00.000Z' : null,
    lastStudiedAt: '2026-12-19T00:00:00.000Z',
    nextReviewAt: null,
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
}

describe('アカデミー階層カリキュラム・進捗集計 (curriculumService)', () => {
  it('7ジャンル・準備中教材の進捗分母除外・5状態集計が正確に動作する', () => {
    const snap = buildAcademyProgressSnapshot(
      [
        makeProgress('tac-fork-basics', 'mastered', 'test-skip'),
        makeProgress('tac-fork-knight', 'completed', 'manual-skip'),
      ],
      [],
      [
        {
          reviewId: 'lesson:tac-fork-pawn',
          itemType: 'lesson',
          targetId: 'tac-fork-pawn',
          intervalDays: 1,
          easeFactor: 2.3,
          repetition: 0,
          nextReviewAt: '2026-12-20T00:00:00.000Z',
          lastReviewedAt: '2026-12-19T00:00:00.000Z',
          updatedAt: '2026-12-19T00:00:00.000Z',
        },
      ],
      [],
    );

    const { categories, overview } = resolveAcademyCategories(snap);
    expect(categories).toHaveLength(7);

    // 公開45本（フォーク11 + 発展5 + ピン5 + スキュア4 + ディスカバード4 + 混合3 + 計算力4 + イタリアン6 + サンプル3）。準備中コースは分母に含めない
    expect(overview.publishedLessonCount).toBe(45);
    expect(categories.reduce((acc, c) => acc + c.stats.comingSoonCourseCount, 0)).toBeGreaterThanOrEqual(1);
    expect(overview.masteredCount).toBe(1);
    expect(overview.reviewDueCount).toBe(1);
    // completedCount は mastered(1) + completed(1) + review_due(1) = 3
    expect(overview.completedCount).toBe(3);

    const actions = resolveRecommendedActions(snap);
    expect(actions.reviewLessons.map((r) => r.metadata.lessonId)).toContain('tac-fork-pawn');
    expect(actions.recommendedLesson?.metadata.lessonId).toBe('tac-fork-other-pieces');
  });

  it('新規5コースが公開され、フォーク基礎と発展の習得認定が独立管理される', () => {
    const snap = buildAcademyProgressSnapshot(
      [makeProgress('tac-fork-mastery-test', 'mastered', 'completed')],
      [],
      [],
      [],
    );
    const { categories } = resolveAcademyCategories(snap);
    const tactics = categories.find((c) => c.category.categoryId === 'cat-tactics')!;
    const byId = new Map(tactics.courses.map((c) => [c.course.courseId, c]));

    for (const id of [
      'course-tactics-fork',
      'course-tactics-fork-advanced',
      'course-tactics-pin',
      'course-tactics-skewer',
      'course-tactics-discovered',
      'course-tactics-mixed',
    ]) {
      expect(byId.get(id)?.course.status).toBe('published');
    }

    const basic = byId.get('course-tactics-fork')!;
    const adv = byId.get('course-tactics-fork-advanced')!;
    expect(adv.course.parentCourseId).toBe('course-tactics-fork');
    expect(basic.stats.masteredCount).toBe(1);
    // 基礎の習得認定によって発展コースが勝手に習得済みにならないこと
    expect(adv.stats.masteredCount).toBe(0);
    expect(adv.stats.completedCount).toBe(0);
  });

  it('スキルタグによる関連教材逆引き検索と軽量メタデータ境界が機能する', async () => {
    const allMeta = getAllLessonMetadata();
    expect(allMeta.length).toBe(45);
    expect('questions' in (allMeta[0] as unknown as Record<string, unknown>)).toBe(false);

    const loaded = await loadLessonById('tac-fork-basics');
    expect(loaded?.lessonId).toBe('tac-fork-basics');
    expect(loaded?.questions.length).toBe(5);

    const matched = findLessonsBySkillTags(['fork.defense.prevention']);
    expect(matched.map((m) => m.lessonId)).toContain('tac-fork-defense');
  });
});
