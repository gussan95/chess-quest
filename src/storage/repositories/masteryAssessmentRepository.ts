import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { MasteryAssessmentRecord } from '../database/types';

export async function recordMasteryAssessment(
  record: MasteryAssessmentRecord,
  database: ChessQuestDB = defaultDb,
): Promise<MasteryAssessmentRecord> {
  await database.masteryAssessments.put(record);
  return record;
}

export async function listMasteryAssessments(
  database: ChessQuestDB = defaultDb,
): Promise<MasteryAssessmentRecord[]> {
  return database.masteryAssessments.orderBy('completedAt').reverse().toArray();
}

export async function listMasteryAssessmentsByTarget(
  scopeType: 'course' | 'lesson',
  targetId: string,
  database: ChessQuestDB = defaultDb,
): Promise<MasteryAssessmentRecord[]> {
  const all = await database.masteryAssessments
    .where('targetId')
    .equals(targetId)
    .toArray();
  return all
    .filter((rec) => rec.scopeType === scopeType)
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
}

/**
 * 直近1回だけでなく、全受験履歴 (masteryAssessments) および全回答履歴 (questionHistory) を参照して
 * 既出問題IDの集合を返す。
 */
export async function getPreviouslySeenQuestionIds(
  options: { lessonIds?: string[]; targetId?: string },
  database: ChessQuestDB = defaultDb,
): Promise<Set<string>> {
  const seen = new Set<string>();
  const lessonFilter = options.lessonIds ? new Set(options.lessonIds) : null;

  const [assessments, histories] = await Promise.all([
    database.masteryAssessments.toArray(),
    database.questionHistory.toArray(),
  ]);

  for (const rec of assessments) {
    const matchTarget = options.targetId ? rec.targetId === options.targetId : false;
    const matchLesson = lessonFilter ? lessonFilter.has(rec.lessonId) : false;
    const invalidatedSet = new Set(rec.invalidatedQuestionIds ?? []);
    if (!options.targetId && !lessonFilter) {
      rec.usedQuestionIds.forEach((qid) => {
        if (!invalidatedSet.has(qid)) seen.add(qid);
      });
    } else if (matchTarget || matchLesson) {
      rec.usedQuestionIds.forEach((qid) => {
        if (!invalidatedSet.has(qid)) seen.add(qid);
      });
    }
  }

  for (const h of histories) {
    if (h.evaluationStatus === 'invalidated') continue;
    if (!lessonFilter || (h.lessonId !== null && lessonFilter.has(h.lessonId))) {
      seen.add(h.questionId);
    }
  }

  return seen;
}
