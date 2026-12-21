import { getAllLessonMetadata } from '@/data/lessonRepository';
import type { Lesson } from '@/data/schemas';
import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { MasteryAssessmentRecord, QuestionHistoryRecord } from '../database/types';

export interface InvalidatedQuestionRule {
  questionId: string;
  lessonId: string;
  lessonContentVersion: number;
  minValidVersion: number;
  reason: string;
  skillTags: string[];
}

export interface ReconcileInvalidationSummary {
  invalidatedHistoryCount: number;
  invalidatedAssessmentCount: number;
  recoveredLessonIds: string[];
  clearedReviewIds: string[];
}

/**
 * 教材定義から「旧版不備により過去履歴を無効評価として区別する問題」ルール一覧を構築する。
 */
export function getInvalidatedQuestionRules(
  lessons?: Lesson[],
): Map<string, InvalidatedQuestionRule> {
  const map = new Map<string, InvalidatedQuestionRule>();

  if (lessons) {
    for (const lesson of lessons) {
      for (const q of lesson.questions) {
        if (q.invalidatedBeforeVersion && q.invalidatedBeforeVersion >= 2) {
          map.set(q.questionId, {
            questionId: q.questionId,
            lessonId: lesson.lessonId,
            lessonContentVersion: lesson.contentVersion,
            minValidVersion: q.invalidatedBeforeVersion,
            reason:
              q.invalidationNote ??
              '教材品質再監査に伴う修正・差し替え前の旧版問題のため評価対象外',
            skillTags: q.skillTags ?? [],
          });
        }
      }
    }
    return map;
  }

  for (const meta of getAllLessonMetadata()) {
    for (const iq of meta.invalidatedQuestions ?? []) {
      map.set(iq.questionId, {
        questionId: iq.questionId,
        lessonId: meta.lessonId,
        lessonContentVersion: meta.contentVersion,
        minValidVersion: iq.minValidVersion,
        reason: iq.reason,
        skillTags: iq.skillTags,
      });
    }
  }

  return map;
}

/**
 * 指定された回答履歴レコードが旧版不備により無効評価として区別されるべきか判定する。
 */
export function isQuestionHistoryInvalidated(
  record: QuestionHistoryRecord,
  rules: Map<string, InvalidatedQuestionRule>,
): boolean {
  if (record.evaluationStatus === 'invalidated') return true;
  const rule = rules.get(record.questionId);
  if (!rule) return false;
  const recordedVersion = record.questionVersion ?? 1;
  return recordedVersion < rule.minValidVersion;
}

/**
 * 不適切な旧版問題に起因する誤答・不合格評価を、履歴を削除せずに「invalidated」として区別し、
 * 弱点スキルタグ・復習キュー・不当に押し下げられた習熟度を非破壊で再調整する。
 * 冪等であり、何度実行しても安全。
 */
export async function reconcileInvalidatedContentHistory(
  database: ChessQuestDB = defaultDb,
  lessons?: Lesson[],
): Promise<ReconcileInvalidationSummary> {
  const rules = getInvalidatedQuestionRules(lessons);
  if (rules.size === 0) {
    return {
      invalidatedHistoryCount: 0,
      invalidatedAssessmentCount: 0,
      recoveredLessonIds: [],
      clearedReviewIds: [],
    };
  }

  const summary: ReconcileInvalidationSummary = {
    invalidatedHistoryCount: 0,
    invalidatedAssessmentCount: 0,
    recoveredLessonIds: [],
    clearedReviewIds: [],
  };

  await database.transaction(
    'rw',
    [
      database.questionHistory,
      database.masteryAssessments,
      database.lessonProgress,
      database.reviewQueue,
    ],
    async () => {
      const affectedLessonIds = new Set<string>();
      const invalidatedSkillTagsByLesson = new Map<string, Set<string>>();

      const markInvalidSkillTag = (lessonId: string, tags: string[]) => {
        const set = invalidatedSkillTagsByLesson.get(lessonId) ?? new Set<string>();
        tags.forEach((t) => set.add(t));
        invalidatedSkillTagsByLesson.set(lessonId, set);
      };

      // 1. questionHistory を非破壊マーク（レコード自体は絶対に削除しない）
      const allHistories = await database.questionHistory.toArray();
      const validHistoriesByLesson = new Map<string, QuestionHistoryRecord[]>();

      for (const h of allHistories) {
        const rule = rules.get(h.questionId);
        const alreadyInvalid = h.evaluationStatus === 'invalidated';
        const shouldInvalidate = Boolean(
          rule && (h.questionVersion ?? 1) < rule.minValidVersion,
        );

        if (shouldInvalidate) {
          if (!alreadyInvalid && h.id !== undefined) {
            await database.questionHistory.update(h.id, {
              evaluationStatus: 'invalidated',
              invalidationReason: rule!.reason,
            });
            summary.invalidatedHistoryCount += 1;
          }
          if (h.lessonId) {
            affectedLessonIds.add(h.lessonId);
            markInvalidSkillTag(h.lessonId, [...(h.skillTags ?? []), ...rule!.skillTags]);
          }
          continue;
        }

        if (alreadyInvalid) {
          if (h.lessonId) {
            affectedLessonIds.add(h.lessonId);
            markInvalidSkillTag(h.lessonId, h.skillTags ?? []);
          }
          continue;
        }

        if (h.lessonId) {
          const arr = validHistoriesByLesson.get(h.lessonId) ?? [];
          arr.push(h);
          validHistoriesByLesson.set(h.lessonId, arr);
        }
      }

      // 2. masteryAssessments を非破壊マーク（合格済み認定はユーザーの既得権として取り消さない）
      const allAssessments = await database.masteryAssessments.toArray();
      const validAssessmentsByLesson = new Map<string, MasteryAssessmentRecord[]>();
      const invalidatedWeakTagsFromAssessments = new Set<string>();

      for (const rec of allAssessments) {
        const hitRules = rec.usedQuestionIds
          .map((qid) => rules.get(qid))
          .filter(
            (r): r is InvalidatedQuestionRule =>
              Boolean(r) && rec.contentVersion < r!.lessonContentVersion,
          );

        const invalidatedIds = Array.from(
          new Set([...(rec.invalidatedQuestionIds ?? []), ...hitRules.map((r) => r.questionId)]),
        );

        if (hitRules.length > 0) {
          const reason =
            rec.invalidationReason ??
            '旧版不備・別解漏れを含む受験のため弱点判定・評価対象外（履歴は保持）';

          if (!rec.passed) {
            const changed =
              rec.evaluationStatus !== 'invalidated' ||
              invalidatedIds.length !== (rec.invalidatedQuestionIds?.length ?? 0);
            if (changed) {
              await database.masteryAssessments.put({
                ...rec,
                evaluationStatus: 'invalidated',
                invalidatedQuestionIds: invalidatedIds,
                invalidationReason: reason,
              });
              if (rec.evaluationStatus !== 'invalidated') {
                summary.invalidatedAssessmentCount += 1;
              }
            }
            affectedLessonIds.add(rec.lessonId);
            rec.weakSkillTags.forEach((t) => invalidatedWeakTagsFromAssessments.add(t));
            hitRules.forEach((r) => r.skillTags.forEach((t) => invalidatedWeakTagsFromAssessments.add(t)));
            continue;
          } else if (invalidatedIds.length !== (rec.invalidatedQuestionIds?.length ?? 0)) {
            // 合格済みは passed: true と valid を維持しつつ、参考情報として旧版問題IDだけ記録
            await database.masteryAssessments.put({
              ...rec,
              invalidatedQuestionIds: invalidatedIds,
            });
          }
        }

        if (rec.evaluationStatus === 'invalidated') {
          affectedLessonIds.add(rec.lessonId);
          rec.weakSkillTags.forEach((t) => invalidatedWeakTagsFromAssessments.add(t));
          continue;
        }

        const arr = validAssessmentsByLesson.get(rec.lessonId) ?? [];
        arr.push(rec);
        validAssessmentsByLesson.set(rec.lessonId, arr);
      }

      if (affectedLessonIds.size === 0) {
        return;
      }

      // 3. 対象レッスンの weakSkillTags・mastery・firstAttemptAccuracy を有効履歴のみから救済再計算
      const allProgress = await database.lessonProgress.toArray();
      const allReviews = await database.reviewQueue.toArray();

      for (const progress of allProgress) {
        const isDirectlyAffected = affectedLessonIds.has(progress.lessonId);
        const hasTagFromInvalidAssessment = (progress.weakSkillTags ?? []).some((t) =>
          invalidatedWeakTagsFromAssessments.has(t),
        );
        if (!isDirectlyAffected && !hasTagFromInvalidAssessment) continue;

        const validHistories = validHistoriesByLesson.get(progress.lessonId) ?? [];
        const validAssessments = validAssessmentsByLesson.get(progress.lessonId) ?? [];

        const recomputedWeakTags = new Set<string>();
        for (const vh of validHistories) {
          if (!vh.isFirstAttemptCorrect || vh.skipped || vh.revealedSolution) {
            (vh.skillTags ?? []).forEach((t) => recomputedWeakTags.add(t));
          }
        }
        for (const va of validAssessments) {
          if (!va.passed) {
            va.weakSkillTags.forEach((t) => recomputedWeakTags.add(t));
          }
        }

        const nextWeakTags = Array.from(recomputedWeakTags);
        let nextMastery = progress.mastery;
        let nextFirstAttemptAccuracy = progress.firstAttemptAccuracy;

        if (isDirectlyAffected && validHistories.length > 0) {
          const validFirstCorrect = validHistories.filter((h) => h.isFirstAttemptCorrect).length;
          const validCorrect = validHistories.filter((h) => h.isCorrect).length;
          const recomputedAcc = Math.round((validFirstCorrect / validHistories.length) * 100);
          const recomputedMastery = Math.round((validCorrect / validHistories.length) * 100);
          // 上昇方向のみ救済（既存の達成・習得状態は絶対に降格しない）
          nextMastery = Math.max(progress.mastery, recomputedMastery);
          nextFirstAttemptAccuracy =
            progress.firstAttemptAccuracy === null
              ? recomputedAcc
              : Math.max(progress.firstAttemptAccuracy, recomputedAcc);
        } else if (isDirectlyAffected && validAssessments.length > 0) {
          const bestValidScore = Math.max(...validAssessments.map((a) => a.scorePercent));
          nextMastery = Math.max(progress.mastery, bestValidScore);
          nextFirstAttemptAccuracy =
            progress.firstAttemptAccuracy === null
              ? bestValidScore
              : Math.max(progress.firstAttemptAccuracy, bestValidScore);
        }

        const existingWeakTags = progress.weakSkillTags ?? [];
        const weakTagsChanged =
          existingWeakTags.length !== nextWeakTags.length ||
          existingWeakTags.some((t) => !recomputedWeakTags.has(t));

        const updatedProgress = {
          ...progress,
          weakSkillTags: nextWeakTags,
          mastery: nextMastery,
          firstAttemptAccuracy: nextFirstAttemptAccuracy,
          updatedAt:
            weakTagsChanged ||
            nextMastery !== progress.mastery ||
            nextFirstAttemptAccuracy !== progress.firstAttemptAccuracy
              ? new Date().toISOString()
              : progress.updatedAt,
        };

        if (
          weakTagsChanged ||
          nextMastery !== progress.mastery ||
          nextFirstAttemptAccuracy !== progress.firstAttemptAccuracy
        ) {
          await database.lessonProgress.put(updatedProgress);
          summary.recoveredLessonIds.push(progress.lessonId);
        }

        // 4. 有効履歴に弱点がない場合、無効問題由来の復習キューを解除
        if (recomputedWeakTags.size === 0) {
          const relatedReviews = allReviews.filter(
            (r) => r.itemType === 'lesson' && r.targetId === progress.lessonId,
          );
          for (const rev of relatedReviews) {
            await database.reviewQueue.delete(rev.reviewId);
            summary.clearedReviewIds.push(rev.targetId);
          }
        }
      }

      // 確認テストの弱点自動登録で reviewQueue だけ入っていた他レッスンの解除
      if (invalidatedWeakTagsFromAssessments.size > 0) {
        const currentProgressMap = new Map(
          (await database.lessonProgress.toArray()).map((p) => [p.lessonId, p]),
        );
        const lessonList: Array<{ lessonId: string; skillTags?: string[] }> =
          lessons ?? getAllLessonMetadata();
        const lessonMap = new Map(lessonList.map((l) => [l.lessonId, l]));

        for (const rev of allReviews) {
          if (rev.itemType !== 'lesson') continue;
          if (summary.clearedReviewIds.includes(rev.targetId)) continue;
          const lp = currentProgressMap.get(rev.targetId);
          const metaLesson = lessonMap.get(rev.targetId);
          if (!metaLesson) continue;
          const overlapsInvalidTag = (metaLesson.skillTags ?? []).some((t) =>
            invalidatedWeakTagsFromAssessments.has(t),
          );
          if (!overlapsInvalidTag) continue;
          // 有効な履歴・有効な不合格テストで弱点がなければ解除
          const validHistories = validHistoriesByLesson.get(rev.targetId) ?? [];
          const hasValidWeakness = validHistories.some(
            (h) => !h.isFirstAttemptCorrect || h.skipped || h.revealedSolution,
          );
          const hasValidLpWeakness = (lp?.weakSkillTags ?? []).length > 0;
          if (!hasValidWeakness && !hasValidLpWeakness && (!lp || lp.status !== 'review_due')) {
            await database.reviewQueue.delete(rev.reviewId);
            summary.clearedReviewIds.push(rev.targetId);
          }
        }
      }
    },
  );

  return summary;
}
