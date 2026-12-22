import {
  getAllLessonMetadata,
  getQuestionCatalog,
  type LessonMetadata,
  type QuestionCatalogEntry,
} from '@/data/lessonRepository';
import type { Lesson, Question } from '@/data/schemas';
import type { LessonSessionState } from '@/engine/lesson/lessonSession';
import {
  getQuestionStructuralSignature,
  isQuestionEligibleForAssessment,
  type QuestionPurposeGroup,
} from '@/engine/lesson/questionIdentity';
import type {
  MasteryAssessmentRecord,
  MasteryObjectiveResult,
} from '@/storage/database/types';
import { createUuid } from '@/storage/repositories/gamesRepository';
import { findLessonsBySkillTags } from './curriculumService';

export const ASSESSMENT_CRITERIA_VERSION = 2;

export interface SelectedAssessmentSet {
  drawnQuestionIds: string[];
  unseenQuestionIds: string[];
  reusedQuestionIds: string[];
  usedFallbackToSeen: boolean;
  assessmentType: 'formal' | 'review-check';
  insufficientUnseen: boolean;
  insufficientReason?: string;
}

export interface SeenSignatureContext {
  questionIds: Set<string>;
  patternByGroup: Map<QuestionPurposeGroup, Set<string>>;
  canonicalByGroup: Map<QuestionPurposeGroup, Set<string>>;
  boardByGroup: Map<QuestionPurposeGroup, Set<string>>;
  nonPawnMoveByGroup: Map<QuestionPurposeGroup, Set<string>>;
}

function addToGroupSet(
  map: Map<QuestionPurposeGroup, Set<string>>,
  group: QuestionPurposeGroup,
  value: string | null | undefined,
): void {
  if (!value) return;
  let set = map.get(group);
  if (!set) {
    set = new Set<string>();
    map.set(group, set);
  }
  set.add(value);
}

/**
 * 既出 questionId 群から、学習目的グループ別の構造重複判定コンテキストを構築する。
 * - 同じ目的グループ内でのみ同型・反転・対称・手順一致を既出と判定する。
 * - 異なる目的（例: 実行問題 vs 概念選択・防御予測・オープニング例外）は誤って既出扱いしない。
 */
export function buildSeenSignatureContext(
  seenQuestionIds: Set<string>,
  catalog: QuestionCatalogEntry[] = getQuestionCatalog(),
): SeenSignatureContext {
  const ctx: SeenSignatureContext = {
    questionIds: new Set(seenQuestionIds),
    patternByGroup: new Map(),
    canonicalByGroup: new Map(),
    boardByGroup: new Map(),
    nonPawnMoveByGroup: new Map(),
  };

  for (const entry of catalog) {
    if (!seenQuestionIds.has(entry.questionId)) continue;
    const g = entry.purposeGroup;
    addToGroupSet(ctx.patternByGroup, g, entry.patternId);
    addToGroupSet(ctx.canonicalByGroup, g, entry.canonicalQuestionId);
    addToGroupSet(ctx.boardByGroup, g, entry.boardKey);
    if (entry.moveSig) {
      addToGroupSet(ctx.nonPawnMoveByGroup, g, `${entry.nonPawnBoardKey}::${entry.moveSig}`);
    }
  }
  return ctx;
}

export interface SelectAssessmentOptions {
  catalog?: QuestionCatalogEntry[];
  /** コース横断の通常教材との構造重複も既出とみなすか（デフォルト true） */
  strictCrossCourse?: boolean;
}

/**
 * 確認テストの問題プールから厳格基準（v0.5.1 / criteriaVersion: 2）で出題問題を選出する。
 * - archived 問題を除外し、assessment 対象問題のみを使用する。
 * - 同一テスト内で同型（patternId / canonicalQuestionId / boardKey / nonPawnBoardKey+moveSig）を絶対に重複選出しない。
 * - 学習済み問題（白黒反転・対称変換・通常教材と実質同型を含む）を未見問題として扱わない。
 * - 十分な未見問題が存在しない場合は、既出問題で水増しせず `assessmentType: 'review-check'`（復習確認）へ切り替える。
 */
export function selectAssessmentQuestions(
  lesson: Lesson,
  seenQuestionIds: Set<string>,
  rng: () => number = Math.random,
  seenPatternIds?: Set<string>,
  options: SelectAssessmentOptions = {},
): SelectedAssessmentSet {
  const config = lesson.assessmentConfig;
  const catalog = options.catalog ?? getQuestionCatalog();
  const strictCrossCourse = options.strictCrossCourse ?? true;
  const eligibleQuestions = lesson.questions.filter((q) => isQuestionEligibleForAssessment(q));

  const shuffle = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const seenCtx = strictCrossCourse
    ? buildSeenSignatureContext(seenQuestionIds, catalog)
    : {
        questionIds: new Set(seenQuestionIds),
        patternByGroup: new Map(),
        canonicalByGroup: new Map(),
        boardByGroup: new Map(),
        nonPawnMoveByGroup: new Map(),
      };

  const isSubstantiallySeen = (q: Question): boolean => {
    if (seenCtx.questionIds.has(q.questionId)) return true;
    const sig = getQuestionStructuralSignature(q);
    if (sig.patternId && seenPatternIds?.has(sig.patternId)) return true;
    if (!strictCrossCourse) return false;
    if (sig.duplicateClassification === 'opening-exception') return false;

    const g = sig.purposeGroup;
    if (sig.patternId && seenCtx.patternByGroup.get(g)?.has(sig.patternId)) return true;
    if (seenCtx.canonicalByGroup.get(g)?.has(sig.canonicalQuestionId)) return true;
    if (seenCtx.boardByGroup.get(g)?.has(sig.boardKey)) return true;
    if (sig.moveSig && seenCtx.nonPawnMoveByGroup.get(g)?.has(`${sig.nonPawnBoardKey}::${sig.moveSig}`)) {
      return true;
    }
    return false;
  };

  // 同一テスト内の同型衝突チェック（目的グループ横断で厳格に回避）
  const usedInTest = {
    patternIds: new Set<string>(),
    canonicalIds: new Set<string>(),
    boardKeys: new Set<string>(),
    nonPawnMoveKeys: new Set<string>(),
  };

  const conflictsWithPicked = (q: Question): boolean => {
    const sig = getQuestionStructuralSignature(q);
    if (sig.patternId && usedInTest.patternIds.has(sig.patternId)) return true;
    if (usedInTest.canonicalIds.has(`${sig.purposeGroup}::${sig.canonicalQuestionId}`)) return true;
    if (usedInTest.boardKeys.has(sig.boardKey)) return true;
    if (sig.moveSig && usedInTest.nonPawnMoveKeys.has(`${sig.nonPawnBoardKey}::${sig.moveSig}`)) {
      return true;
    }
    return false;
  };

  const markPicked = (q: Question): void => {
    const sig = getQuestionStructuralSignature(q);
    if (sig.patternId) usedInTest.patternIds.add(sig.patternId);
    usedInTest.canonicalIds.add(`${sig.purposeGroup}::${sig.canonicalQuestionId}`);
    usedInTest.boardKeys.add(sig.boardKey);
    if (sig.moveSig) usedInTest.nonPawnMoveKeys.add(`${sig.nonPawnBoardKey}::${sig.moveSig}`);
  };

  const pickDistinctFromList = (list: Question[], count: number, selectedIds: Set<string>): Question[] => {
    const chosen: Question[] = [];
    for (const q of shuffle(list)) {
      if (chosen.length >= count) break;
      if (selectedIds.has(q.questionId)) continue;
      if (conflictsWithPicked(q)) continue;
      chosen.push(q);
      selectedIds.add(q.questionId);
      markPicked(q);
    }
    return chosen;
  };

  const desiredTotal = config?.drawCount ?? eligibleQuestions.length;

  // まず厳密な未見問題のみで必要数を満たせるか試行（同一テスト内同型重複なし）
  const runSelection = (allowSeenFallback: boolean): Question[] => {
    usedInTest.patternIds.clear();
    usedInTest.canonicalIds.clear();
    usedInTest.boardKeys.clear();
    usedInTest.nonPawnMoveKeys.clear();

    const selected: Question[] = [];
    const selectedIds = new Set<string>();

    const pickForPool = (pool: Question[], count: number) => {
      const unseen = pool.filter((q) => !isSubstantiallySeen(q));
      const pickedUnseen = pickDistinctFromList(unseen, count, selectedIds);
      selected.push(...pickedUnseen);

      if (allowSeenFallback && pickedUnseen.length < count) {
        const seen = pool.filter((q) => isSubstantiallySeen(q));
        const pickedSeen = pickDistinctFromList(seen, count - pickedUnseen.length, selectedIds);
        selected.push(...pickedSeen);
      }
    };

    if (config && config.poolGroups.length > 0) {
      for (const group of config.poolGroups) {
        const groupPool = eligibleQuestions.filter(
          (q) => q.poolGroup === group.groupId && !selectedIds.has(q.questionId),
        );
        pickForPool(groupPool, group.drawCount);
      }
    }

    if (selected.length < desiredTotal) {
      const remainingPool = eligibleQuestions.filter((q) => !selectedIds.has(q.questionId));
      pickForPool(remainingPool, desiredTotal - selected.length);
    }

    return selected;
  };

  const formalSelected = runSelection(false);
  const hasEnoughUnseen = formalSelected.length >= desiredTotal && desiredTotal > 0;

  if (hasEnoughUnseen) {
    const drawnQuestionIds = formalSelected.map((q) => q.questionId);
    return {
      drawnQuestionIds,
      unseenQuestionIds: [...drawnQuestionIds],
      reusedQuestionIds: [],
      usedFallbackToSeen: false,
      assessmentType: 'formal',
      insufficientUnseen: false,
    };
  }

  // 未見問題が不足する場合は「復習確認 (review-check)」として未見優先＋同型重複なしで返す
  const reviewSelected = runSelection(true);
  const drawnQuestionIds = reviewSelected.map((q) => q.questionId);
  const unseenQuestionIds = reviewSelected
    .filter((q) => !isSubstantiallySeen(q))
    .map((q) => q.questionId);
  const reusedQuestionIds = reviewSelected
    .filter((q) => isSubstantiallySeen(q))
    .map((q) => q.questionId);

  return {
    drawnQuestionIds,
    unseenQuestionIds,
    reusedQuestionIds,
    usedFallbackToSeen: reusedQuestionIds.length > 0,
    assessmentType: 'review-check',
    insufficientUnseen: true,
    insufficientReason: `独立した未見問題が不足しているため（未見 ${unseenQuestionIds.length} 問 / 規定 ${desiredTotal} 問）、正式な習得認定を行わない「復習確認」として出題します。`,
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
    assessmentType?: 'formal' | 'review-check';
    insufficientUnseen?: boolean;
  },
): MasteryEvaluationResult {
  const assessmentType = options.assessmentType ?? state.assessmentType ?? 'formal';
  const insufficientUnseen = options.insufficientUnseen ?? assessmentType === 'review-check';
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
    assessmentType === 'formal' &&
    !insufficientUnseen &&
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
    assessmentType,
    criteriaVersion: ASSESSMENT_CRITERIA_VERSION,
    insufficientUnseen,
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
