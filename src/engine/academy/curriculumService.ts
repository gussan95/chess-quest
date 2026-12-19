import {
  getAllLessonMetadata,
  getCurriculumManifest,
  type LessonMetadata,
} from '@/data/lessonRepository';
import type {
  CourseLessonEntry,
  CurriculumCategory,
  CurriculumCourse,
  CurriculumManifestV2,
  DifficultyLevel,
} from '@/data/schemas';
import type {
  CompletionMethod,
  LessonProgressRecord,
  LessonSessionSnapshot,
  LessonStatus,
  MasteryAssessmentRecord,
  ReviewQueueRecord,
} from '@/storage/database/types';

export const DIFFICULTY_LEVEL_LABELS: Record<DifficultyLevel, string> = {
  1: 'Lv.1 基礎',
  2: 'Lv.2 初級',
  3: 'Lv.3 中級',
  4: 'Lv.4 上級',
  5: 'Lv.5 発展',
};

export interface AcademyProgressSnapshot {
  progressMap: Map<string, LessonProgressRecord>;
  sessionMap: Map<string, LessonSessionSnapshot>;
  reviewTargetIds: Set<string>;
  assessmentsByTarget: Map<string, MasteryAssessmentRecord[]>;
}

export function buildAcademyProgressSnapshot(
  progressList: LessonProgressRecord[],
  sessions: LessonSessionSnapshot[],
  reviewItems: ReviewQueueRecord[],
  assessments: MasteryAssessmentRecord[] = [],
): AcademyProgressSnapshot {
  const assessmentsByTarget = new Map<string, MasteryAssessmentRecord[]>();
  for (const a of assessments) {
    const arr = assessmentsByTarget.get(a.targetId) ?? [];
    arr.push(a);
    assessmentsByTarget.set(a.targetId, arr);
  }
  for (const arr of assessmentsByTarget.values()) {
    arr.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  }

  return {
    progressMap: new Map(progressList.map((p) => [p.lessonId, p])),
    sessionMap: new Map(sessions.filter((s) => !s.closed).map((s) => [s.lessonId, s])),
    reviewTargetIds: new Set(
      reviewItems.filter((r) => r.itemType === 'lesson').map((r) => r.targetId),
    ),
    assessmentsByTarget,
  };
}

export interface ResolvedLessonState {
  status: LessonStatus;
  completionMethod: CompletionMethod;
  hasActiveSession: boolean;
  needsReview: boolean;
  hasContentUpdate: boolean;
  mastery: number;
  masteredAt: string | null;
}

/**
 * 5状態 (unstarted / in_progress / completed / review_due / mastered) と
 * completionMethod (completed / manual-skip / test-skip) を一貫解決する。
 */
export function resolveLessonState(
  lessonId: string,
  contentVersion: number,
  snap: AcademyProgressSnapshot,
): ResolvedLessonState {
  const progress = snap.progressMap.get(lessonId);
  const activeSession = snap.sessionMap.get(lessonId);
  const needsReview = snap.reviewTargetIds.has(lessonId);

  let status: LessonStatus = 'unstarted';
  if (activeSession && progress?.status !== 'mastered') {
    status = 'in_progress';
  } else if (needsReview) {
    status = 'review_due';
  } else if (progress?.status === 'mastered') {
    status = 'mastered';
  } else if (progress?.status === 'completed') {
    status = 'completed';
  } else if (activeSession || progress?.status === 'in_progress') {
    status = 'in_progress';
  }

  return {
    status,
    completionMethod: progress?.completionMethod ?? null,
    hasActiveSession: Boolean(activeSession),
    needsReview,
    hasContentUpdate: Boolean(progress && progress.lastContentVersion < contentVersion),
    mastery: progress?.mastery ?? 0,
    masteredAt: progress?.masteredAt ?? null,
  };
}

export interface ResolvedCourseLesson {
  entry: CourseLessonEntry;
  metadata: LessonMetadata | null;
  state: ResolvedLessonState | null;
  isAvailable: boolean;
  orderNumber: number;
}

export interface CourseProgressStats {
  publishedLessonCount: number;
  comingSoonLessonCount: number;
  completedCount: number;
  masteredCount: number;
  reviewDueCount: number;
  inProgressCount: number;
  /** 公開済みレッスンのみを分母にした受講・習得率 (0〜100) */
  completionPercent: number;
  /** 公開済みレッスンのみを分母にした習得確認率 (0〜100) */
  masteryPercent: number;
  courseMastered: boolean;
  latestAssessment: MasteryAssessmentRecord | null;
  bestAssessmentScore: number | null;
}

export interface ResolvedCourse {
  course: CurriculumCourse;
  category: CurriculumCategory;
  lessons: ResolvedCourseLesson[];
  stats: CourseProgressStats;
}

export interface CategoryProgressStats {
  publishedCourseCount: number;
  comingSoonCourseCount: number;
  publishedLessonCount: number;
  comingSoonLessonCount: number;
  completedCount: number;
  masteredCount: number;
  reviewDueCount: number;
  completionPercent: number;
  masteryPercent: number;
}

export interface ResolvedCategory {
  category: CurriculumCategory;
  courses: ResolvedCourse[];
  stats: CategoryProgressStats;
}

export interface AcademyOverviewStats {
  publishedLessonCount: number;
  comingSoonLessonCount: number;
  completedCount: number;
  masteredCount: number;
  reviewDueCount: number;
  inProgressCount: number;
  completionPercent: number;
  masteryPercent: number;
}

function getMetadataMap(metadataList?: LessonMetadata[]): Map<string, LessonMetadata> {
  const list = metadataList ?? getAllLessonMetadata();
  return new Map(list.map((m) => [m.lessonId, m]));
}

export function resolveCourse(
  category: CurriculumCategory,
  course: CurriculumCourse,
  snap: AcademyProgressSnapshot,
  metaMap?: Map<string, LessonMetadata>,
): ResolvedCourse {
  const map = metaMap ?? getMetadataMap();
  const resolvedLessons: ResolvedCourseLesson[] = course.lessons.map((entry, idx) => {
    const metadata = entry.status === 'published' ? (map.get(entry.lessonId) ?? null) : null;
    const isAvailable = entry.status === 'published' && metadata !== null;
    const state =
      isAvailable && metadata ? resolveLessonState(entry.lessonId, metadata.contentVersion, snap) : null;

    return {
      entry,
      metadata,
      state,
      isAvailable,
      orderNumber: idx + 1,
    };
  });

  // coming_soon レッスンは進捗率の分母に含めない
  const available = resolvedLessons.filter((l) => l.isAvailable);
  const comingSoonLessonCount = resolvedLessons.length - available.length;

  let completedCount = 0;
  let masteredCount = 0;
  let reviewDueCount = 0;
  let inProgressCount = 0;

  for (const rl of available) {
    if (!rl.state) continue;
    if (rl.state.status === 'mastered') {
      masteredCount += 1;
      completedCount += 1;
    } else if (rl.state.status === 'completed') {
      completedCount += 1;
    } else if (rl.state.status === 'review_due') {
      reviewDueCount += 1;
      completedCount += 1;
    } else if (rl.state.status === 'in_progress') {
      inProgressCount += 1;
    }
  }

  const publishedLessonCount = available.length;
  const completionPercent =
    publishedLessonCount > 0 ? Math.round((completedCount / publishedLessonCount) * 100) : 0;
  const masteryPercent =
    publishedLessonCount > 0 ? Math.round((masteredCount / publishedLessonCount) * 100) : 0;

  const courseAssessments = snap.assessmentsByTarget.get(course.courseId) ?? [];
  const validAssessments = courseAssessments.filter(
    (a) => a.evaluationStatus !== 'invalidated',
  );
  const latestAssessment = validAssessments[0] ?? courseAssessments[0] ?? null;
  const bestAssessmentScore =
    validAssessments.length > 0
      ? Math.max(...validAssessments.map((a) => a.scorePercent))
      : null;
  const courseMastered = validAssessments.some((a) => a.passed);

  return {
    course,
    category,
    lessons: resolvedLessons,
    stats: {
      publishedLessonCount,
      comingSoonLessonCount,
      completedCount,
      masteredCount,
      reviewDueCount,
      inProgressCount,
      completionPercent,
      masteryPercent,
      courseMastered,
      latestAssessment,
      bestAssessmentScore,
    },
  };
}

export function resolveAcademyCategories(
  snap: AcademyProgressSnapshot,
  manifestOverride?: CurriculumManifestV2 | null,
  metadataOverride?: LessonMetadata[],
): { categories: ResolvedCategory[]; overview: AcademyOverviewStats } {
  const manifest = manifestOverride !== undefined ? manifestOverride : getCurriculumManifest();
  const metaMap = getMetadataMap(metadataOverride);

  if (!manifest) {
    return {
      categories: [],
      overview: {
        publishedLessonCount: 0,
        comingSoonLessonCount: 0,
        completedCount: 0,
        masteredCount: 0,
        reviewDueCount: 0,
        inProgressCount: 0,
        completionPercent: 0,
        masteryPercent: 0,
      },
    };
  }

  let totalPublished = 0;
  let totalComingSoon = 0;
  let totalCompleted = 0;
  let totalMastered = 0;
  let totalReviewDue = 0;
  let totalInProgress = 0;

  const categories: ResolvedCategory[] = manifest.categories.map((category) => {
    const courses = category.courses.map((course) =>
      resolveCourse(category, course, snap, metaMap),
    );

    const publishedCourses = courses.filter((c) => c.course.status !== 'coming_soon');
    const comingSoonCourseCount = courses.length - publishedCourses.length;

    const publishedLessonCount = courses.reduce((s, c) => s + c.stats.publishedLessonCount, 0);
    const comingSoonLessonCount = courses.reduce((s, c) => s + c.stats.comingSoonLessonCount, 0);
    const completedCount = courses.reduce((s, c) => s + c.stats.completedCount, 0);
    const masteredCount = courses.reduce((s, c) => s + c.stats.masteredCount, 0);
    const reviewDueCount = courses.reduce((s, c) => s + c.stats.reviewDueCount, 0);
    const inProgressCount = courses.reduce((s, c) => s + c.stats.inProgressCount, 0);

    totalPublished += publishedLessonCount;
    totalComingSoon += comingSoonLessonCount;
    totalCompleted += completedCount;
    totalMastered += masteredCount;
    totalReviewDue += reviewDueCount;
    totalInProgress += inProgressCount;

    return {
      category,
      courses,
      stats: {
        publishedCourseCount: publishedCourses.length,
        comingSoonCourseCount,
        publishedLessonCount,
        comingSoonLessonCount,
        completedCount,
        masteredCount,
        reviewDueCount,
        completionPercent:
          publishedLessonCount > 0 ? Math.round((completedCount / publishedLessonCount) * 100) : 0,
        masteryPercent:
          publishedLessonCount > 0 ? Math.round((masteredCount / publishedLessonCount) * 100) : 0,
      },
    };
  });

  return {
    categories,
    overview: {
      publishedLessonCount: totalPublished,
      comingSoonLessonCount: totalComingSoon,
      completedCount: totalCompleted,
      masteredCount: totalMastered,
      reviewDueCount: totalReviewDue,
      inProgressCount: totalInProgress,
      completionPercent:
        totalPublished > 0 ? Math.round((totalCompleted / totalPublished) * 100) : 0,
      masteryPercent: totalPublished > 0 ? Math.round((totalMastered / totalPublished) * 100) : 0,
    },
  };
}

export function findCategoryById(
  categoryId: string,
  snap: AcademyProgressSnapshot,
): ResolvedCategory | undefined {
  return resolveAcademyCategories(snap).categories.find((c) => c.category.categoryId === categoryId);
}

export function findCourseById(
  courseId: string,
  snap: AcademyProgressSnapshot,
): ResolvedCourse | undefined {
  for (const cat of resolveAcademyCategories(snap).categories) {
    const found = cat.courses.find((c) => c.course.courseId === courseId);
    if (found) return found;
  }
  return undefined;
}

export function getCourseForLesson(
  lessonId: string,
  manifestOverride?: CurriculumManifestV2 | null,
): { category: CurriculumCategory; course: CurriculumCourse; entry: CourseLessonEntry } | null {
  const manifest = manifestOverride !== undefined ? manifestOverride : getCurriculumManifest();
  if (!manifest) return null;

  for (const category of manifest.categories) {
    for (const course of category.courses) {
      const entry = course.lessons.find((l) => l.lessonId === lessonId);
      if (entry) return { category, course, entry };
    }
  }
  return null;
}

export function getNextLessonMetadataInCourse(
  lessonId: string,
  manifestOverride?: CurriculumManifestV2 | null,
  metadataOverride?: LessonMetadata[],
): LessonMetadata | null {
  const ctx = getCourseForLesson(lessonId, manifestOverride);
  const metaMap = getMetadataMap(metadataOverride);
  if (!ctx) return null;

  const idx = ctx.course.lessons.findIndex((l) => l.lessonId === lessonId);
  for (let i = idx + 1; i < ctx.course.lessons.length; i++) {
    const nextEntry = ctx.course.lessons[i];
    if (nextEntry.status === 'published') {
      const meta = metaMap.get(nextEntry.lessonId);
      if (meta) return meta;
    }
  }
  return null;
}

export interface RecommendedActions {
  resumeSession: {
    session: LessonSessionSnapshot;
    metadata: LessonMetadata;
    courseTitle?: string;
  } | null;
  recommendedLesson: {
    metadata: LessonMetadata;
    courseTitle?: string;
    reason: string;
  } | null;
  reviewLessons: Array<{
    metadata: LessonMetadata;
    courseTitle?: string;
  }>;
}

/**
 * 途中再開・推奨次レッスン・要復習対象を一貫選出する。
 */
export function resolveRecommendedActions(
  snap: AcademyProgressSnapshot,
  manifestOverride?: CurriculumManifestV2 | null,
  metadataOverride?: LessonMetadata[],
): RecommendedActions {
  const allMeta = metadataOverride ?? getAllLessonMetadata();
  const metaMap = getMetadataMap(allMeta);
  const manifest = manifestOverride !== undefined ? manifestOverride : getCurriculumManifest();

  const courseTitleByLesson = new Map<string, string>();
  const orderedPublishedIds: string[] = [];
  if (manifest) {
    for (const cat of manifest.categories) {
      for (const course of cat.courses) {
        for (const entry of course.lessons) {
          if (entry.status === 'published' && metaMap.has(entry.lessonId)) {
            orderedPublishedIds.push(entry.lessonId);
            courseTitleByLesson.set(entry.lessonId, course.title);
          }
        }
      }
    }
  } else {
    for (const m of allMeta) orderedPublishedIds.push(m.lessonId);
  }

  // 1. 進行中セッション（受講完了・習得済みでないものを最優先）
  const activeSessions = Array.from(snap.sessionMap.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  let resumeSession: RecommendedActions['resumeSession'] = null;
  for (const sess of activeSessions) {
    const meta = metaMap.get(sess.lessonId);
    if (!meta) continue;
    const progress = snap.progressMap.get(sess.lessonId);
    if (progress?.status === 'completed' || progress?.status === 'mastered') continue;
    resumeSession = {
      session: sess,
      metadata: meta,
      courseTitle: courseTitleByLesson.get(meta.lessonId),
    };
    break;
  }

  // 2. 要復習レッスン（reviewQueue に明示登録されているもののみ）
  const reviewLessons: RecommendedActions['reviewLessons'] = [];
  for (const id of orderedPublishedIds) {
    if (!snap.reviewTargetIds.has(id)) continue;
    const meta = metaMap.get(id);
    if (meta) {
      reviewLessons.push({
        metadata: meta,
        courseTitle: courseTitleByLesson.get(meta.lessonId),
      });
    }
  }

  // 3. おすすめの次のレッスン（未完了・未習得の公開レッスンを順序優先で選出）
  let recommendedLesson: RecommendedActions['recommendedLesson'] = null;
  for (const id of orderedPublishedIds) {
    const meta = metaMap.get(id);
    if (!meta) continue;
    const state = resolveLessonState(id, meta.contentVersion, snap);
    if (state.status === 'unstarted' || state.status === 'in_progress') {
      const prereqsMet = meta.prerequisites.every((pid) => {
        const p = snap.progressMap.get(pid);
        return p?.status === 'completed' || p?.status === 'mastered';
      });
      if (prereqsMet) {
        recommendedLesson = {
          metadata: meta,
          courseTitle: courseTitleByLesson.get(meta.lessonId),
          reason:
            meta.lessonKind === 'mastery_assessment'
              ? 'コースの習得確認テストに挑戦しましょう'
              : state.status === 'in_progress'
                ? '途中から再開できます'
                : '推奨順の次の未学習レッスンです',
        };
        break;
      }
    }
  }

  // 前提充足候補が無かった場合のフォールバック（最初の未学習レッスン）
  if (!recommendedLesson) {
    for (const id of orderedPublishedIds) {
      const meta = metaMap.get(id);
      if (!meta) continue;
      const state = resolveLessonState(id, meta.contentVersion, snap);
      if (state.status === 'unstarted' || state.status === 'in_progress') {
        recommendedLesson = {
          metadata: meta,
          courseTitle: courseTitleByLesson.get(meta.lessonId),
          reason: '未学習の公開レッスンです',
        };
        break;
      }
    }
  }

  return { resumeSession, recommendedLesson, reviewLessons };
}

/**
 * 将来（Phase 7 棋譜分析等）で弱点スキルタグから関連教材を推薦するための検索関数。
 */
export function findLessonsBySkillTags(
  targetTags: string[],
  metadataOverride?: LessonMetadata[],
): LessonMetadata[] {
  if (targetTags.length === 0) return [];
  const tagSet = new Set(targetTags);
  const allMeta = metadataOverride ?? getAllLessonMetadata();

  return allMeta
    .map((meta) => {
      const overlap = meta.skillTags.filter((t) => tagSet.has(t)).length;
      return { meta, overlap };
    })
    .filter((item) => item.overlap > 0 && item.meta.lessonKind !== 'mastery_assessment')
    .sort((a, b) => b.overlap - a.overlap || a.meta.difficultyLevel - b.meta.difficultyLevel)
    .map((item) => item.meta);
}
