import { getAllLessonMetadata, type LessonMetadata } from '@/data/lessonRepository';
import type { Lesson, Question } from '@/data/schemas';
import type { LessonSessionState } from '@/engine/lesson/lessonSession';
import type {
  MasteryAssessmentRecord,
  MasteryObjectiveResult,
} from '@/storage/database/types';
import { createUuid } from '@/storage/repositories/gamesRepository';
import { findLessonsBySkillTags } from './curriculumService';

export interface SelectedAssessmentSet {
  drawnQuestionIds: string[];
  unseenQuestionIds: string[];
  reusedQuestionIds: string[];
  usedFallbackToSeen: boolean;
}

/**
 * 確認テストの問題プールから出題問題を選出する。
 * - 全受験履歴・関連問題履歴 (`seenQuestionIds`) および既出パターン (`seenPatternIds`) を参照し、
 *   未見かつ独立した patternId を最優先で選出する。
 * - 1回の確認テスト内で同じ patternId を重複選出しない（同型不足時のみ補完）。
 * - 未見問題が不足する場合のみ既出問題から補完し、`reusedQuestionIds` / `unseenQuestionIds` に正確に区別する。
 */
export function selectAssessmentQuestions(
  lesson: Lesson,
  seenQuestionIds: Set<string>,
  rng: () => number = Math.random,
  seenPatternIds?: Set<string>,
): SelectedAssessmentSet {
  const config = lesson.assessmentConfig;
  const allQuestions = lesson.questions;

  const shuffle = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const pickedPatternIds = new Set<string>();
  const isSeenEffectively = (q: Question): boolean =>
    seenQuestionIds.has(q.questionId) ||
    Boolean(q.patternId && seenPatternIds?.has(q.patternId));

  const pickFromPool = (pool: Question[], count: number): Question[] => {
    const unseen = shuffle(pool.filter((q) => !isSeenEffectively(q)));
    const seen = shuffle(pool.filter((q) => isSeenEffectively(q)));

    const chosen: Question[] = [];
    const chosenIds = new Set<string>();
    const tryAdd = (list: Question[], skipDuplicatePattern: boolean) => {
      for (const q of list) {
        if (chosen.length >= count) break;
        if (chosenIds.has(q.questionId)) continue;
        if (skipDuplicatePattern && q.patternId && pickedPatternIds.has(q.patternId)) continue;
        chosen.push(q);
        chosenIds.add(q.questionId);
        if (q.patternId) pickedPatternIds.add(q.patternId);
      }
    };

    // 未見を最優先しつつ、同一テスト内で patternId 重複を避ける（4パス選出）
    tryAdd(unseen, true);
    tryAdd(unseen, false);
    tryAdd(seen, true);
    tryAdd(seen, false);
    return chosen;
  };

  const selected: Question[] = [];
  const selectedIds = new Set<string>();

  if (config && config.poolGroups.length > 0) {
    for (const group of config.poolGroups) {
      const groupPool = allQuestions.filter(
        (q) => q.poolGroup === group.groupId && !selectedIds.has(q.questionId),
      );
      const picked = pickFromPool(groupPool, group.drawCount);
      for (const q of picked) {
        selected.push(q);
        selectedIds.add(q.questionId);
      }
    }
  }

  const desiredTotal = config?.drawCount ?? allQuestions.length;
  if (selected.length < desiredTotal) {
    const remainingPool = allQuestions.filter((q) => !selectedIds.has(q.questionId));
    const picked = pickFromPool(remainingPool, desiredTotal - selected.length);
    for (const q of picked) {
      selected.push(q);
      selectedIds.add(q.questionId);
    }
  }

  const drawnQuestionIds = selected.map((q) => q.questionId);
  const unseenQuestionIds = drawnQuestionIds.filter((id) => !seenQuestionIds.has(id));
  const reusedQuestionIds = drawnQuestionIds.filter((id) => seenQuestionIds.has(id));

  return {
    drawnQuestionIds,
    unseenQuestionIds,
    reusedQuestionIds,
    usedFallbackToSeen: reusedQuestionIds.length > 0,
  };
}

export interface MasteryEvaluationResult {
  record: MasteryAssessmentRecord;
  achievedObjectiveIds: string[];
  recommendedReviewLessonIds: string[];
}

/**
 * 確認テストの結果を厳格に評価する。
 * - ヒント使用=0、解答表示=0、スキップ=0
 * - 初回正答率 >= passThresholdPercent (規定80%)
 * - 必須学習目標 (learningObjectives) および必須グループ最低正解数を満たすこと
 * - 実際に確認・達成した目標のみ achievedObjectiveIds へ記録する（未確認目標は無条件習得にしない）
 */
export function evaluateMasteryAssessment(
  lesson: Lesson,
  state: LessonSessionState,
  options: {
    scopeType: 'course' | 'lesson';
    targetId: string;
    unseenQuestionIds: string[];
    metadataList?: LessonMetadata[];
    completedAt?: string;
  },
): MasteryEvaluationResult {
  const config = lesson.assessmentConfig;
  const passThreshold = config?.passThresholdPercent ?? 80;
  const questionItems = state.playlist.filter(
    (p): p is { kind: 'question'; id: string; question: Question } => p.kind === 'question',
  );
  const totalQuestions = questionItems.length;

  let firstAttemptCorrectCount = 0;
  let hintUsedCount = 0;
  let revealedCount = 0;
  let skippedCount = 0;
  const weakSkillTagSet = new Set<string>();

  for (const qi of questionItems) {
    const res = state.itemResults[qi.id];
    if (!res) {
      skippedCount += 1;
      (qi.question.skillTags ?? []).forEach((t) => weakSkillTagSet.add(t));
      continue;
    }
    if (res.isFirstAttemptCorrect) {
      firstAttemptCorrectCount += 1;
    } else {
      (qi.question.skillTags ?? []).forEach((t) => weakSkillTagSet.add(t));
    }
    hintUsedCount += res.hintUsedCount;
    if (res.revealedSolution) revealedCount += 1;
    if (res.skipped) skippedCount += 1;
  }

  const scorePercent =
    totalQuestions > 0 ? Math.round((firstAttemptCorrectCount / totalQuestions) * 100) : 0;

  // 学習目標別評価（実際に出題された問題で確認できた目標のみ判定）
  const objectiveResults: MasteryObjectiveResult[] = [];
  if (lesson.learningObjectives && lesson.learningObjectives.length > 0) {
    for (const obj of lesson.learningObjectives) {
      const matching = questionItems.filter((qi) => {
        if (qi.question.objectiveIds?.includes(obj.objectiveId)) return true;
        if (obj.requiredQuestionIds?.includes(qi.question.questionId)) return true;
        if (
          obj.requiredSkillTags &&
          qi.question.skillTags?.some((t) => obj.requiredSkillTags!.includes(t))
        ) {
          return true;
        }
        return false;
      });

      const correct = matching.filter(
        (qi) => state.itemResults[qi.id]?.isFirstAttemptCorrect === true,
      ).length;
      const total = matching.length;
      const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
      const passed = total > 0 && pct >= obj.minAccuracy;

      objectiveResults.push({
        objectiveId: obj.objectiveId,
        label: obj.label,
        required: obj.required,
        passed,
        correct,
        total,
        minAccuracy: obj.minAccuracy,
      });
    }
  }

  // poolGroup 単位の最低正解数チェック
  let poolGroupsPassed = true;
  if (config?.poolGroups && config.poolGroups.length > 0) {
    for (const group of config.poolGroups) {
      if (group.requiredMinCorrect <= 0) continue;
      const inGroup = questionItems.filter((qi) => qi.question.poolGroup === group.groupId);
      const groupCorrect = inGroup.filter(
        (qi) => state.itemResults[qi.id]?.isFirstAttemptCorrect === true,
      ).length;
      if (groupCorrect < group.requiredMinCorrect) {
        poolGroupsPassed = false;
      }
    }
  }

  const requiredObjectivesPassed = objectiveResults
    .filter((o) => o.required)
    .every((o) => o.passed);

  const disallowHints = config?.disallowHints ?? true;
  const disallowReveal = config?.disallowReveal ?? true;

  const passed =
    totalQuestions > 0 &&
    scorePercent >= passThreshold &&
    (!disallowHints || hintUsedCount === 0) &&
    (!disallowReveal || revealedCount === 0) &&
    skippedCount === 0 &&
    requiredObjectivesPassed &&
    poolGroupsPassed;

  // 実際に確認・達成された目標のみ返す
  const achievedObjectiveIds = objectiveResults
    .filter((o) => o.passed && o.total > 0)
    .map((o) => o.objectiveId);

  const weakSkillTags = Array.from(weakSkillTagSet);
  const metaList = options.metadataList ?? getAllLessonMetadata();
  const recommendedReviewLessonIds = passed
    ? []
    : findLessonsBySkillTags(weakSkillTags, metaList)
        .filter((m) => m.lessonId !== lesson.lessonId)
        .slice(0, 3)
        .map((m) => m.lessonId);

  const record: MasteryAssessmentRecord = {
    assessmentId: createUuid(),
    scopeType: options.scopeType,
    targetId: options.targetId,
    lessonId: lesson.lessonId,
    contentVersion: lesson.contentVersion,
    passed,
    scorePercent,
    firstAttemptCorrectCount,
    totalQuestions,
    hintUsedCount,
    revealedCount,
    skippedCount,
    usedQuestionIds: questionItems.map((qi) => qi.question.questionId),
    unseenQuestionIds: options.unseenQuestionIds.filter((id) =>
      questionItems.some((qi) => qi.question.questionId === id),
    ),
    weakSkillTags,
    objectiveResults,
    completedAt: options.completedAt ?? new Date().toISOString(),
  };

  return {
    record,
    achievedObjectiveIds,
    recommendedReviewLessonIds,
  };
}

/**
 * 通常レッスン完了時の状態判定。
 * 原則 completed（受講完了）を返し、解説直後の正答だけで安易に mastered にしない。
 */
export function evaluateStandardLessonCompletion(
  lesson: Lesson,
  state: LessonSessionState,
): {
  status: 'completed';
  achievedObjectiveIds: string[];
  weakSkillTags: string[];
  hasWeakness: boolean;
} {
  const questionItems = state.playlist.filter(
    (p): p is { kind: 'question'; id: string; question: Question } => p.kind === 'question',
  );
  const weakSkillTags = new Set<string>();
  let hasWeakness = false;

  for (const qi of questionItems) {
    const res = state.itemResults[qi.id];
    if (!res || !res.isCorrect || res.attemptCount > 1 || res.hintUsedCount > 0 || res.skipped) {
      hasWeakness = true;
      if (!res || !res.isFirstAttemptCorrect || res.skipped || res.revealedSolution) {
        (qi.question.skillTags ?? []).forEach((t) => weakSkillTags.add(t));
      }
    }
  }

  // 受講完了（解説を最後まで閲覧・練習した段階）は常に completed 止め。
  // mastered は総合習得確認テスト（未見問題・ヒントなし80%以上）で認定する。
  const achievedObjectiveIds: string[] = [];
  if (lesson.learningObjectives) {
    for (const obj of lesson.learningObjectives) {
      const matched = questionItems.filter((qi) =>
        qi.question.objectiveIds?.includes(obj.objectiveId),
      );
      if (matched.length === 0) continue;
      const firstCorrect = matched.filter(
        (qi) => state.itemResults[qi.id]?.isFirstAttemptCorrect === true,
      ).length;
      if (Math.round((firstCorrect / matched.length) * 100) >= obj.minAccuracy) {
        achievedObjectiveIds.push(obj.objectiveId);
      }
    }
  }

  return {
    status: 'completed',
    achievedObjectiveIds,
    weakSkillTags: Array.from(weakSkillTags),
    hasWeakness,
  };
}
