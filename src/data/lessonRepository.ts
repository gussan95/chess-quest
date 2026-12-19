import {
  CurriculumManifestSchema,
  LessonSchema,
  SkillTagManifestSchema,
  normalizeCurriculumManifest,
  type CurriculumManifestV2,
  type DifficultyLevel,
  type Lesson,
  type QuestionType,
  type SkillTagDefinition,
} from './schemas';

const lessonModules = import.meta.glob('./lessons/*.json', { eager: true });
const curriculumModules = import.meta.glob('./curriculum/curriculum.json', { eager: true });
const skillTagModules = import.meta.glob('./curriculum/skillTags.json', { eager: true });

function unwrapJsonModule(mod: unknown): unknown {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

/**
 * 一覧表示・進捗集計・推奨算出に必要な軽量レッスンメタデータ。
 * steps / questions 本文を含まず、将来的な動的 import() 分割へのリポジトリ境界を提供する。
 */
export interface LessonMetadata {
  lessonId: string;
  contentVersion: number;
  categoryId: string;
  courseId?: string;
  chapterId?: string;
  lessonKind: 'standard' | 'mastery_assessment';
  title: string;
  titleEn: string;
  description: string;
  objectives: string[];
  difficulty: Lesson['difficulty'];
  difficultyLevel: DifficultyLevel;
  prerequisites: string[];
  tags: string[];
  skillTags: string[];
  side?: 'w' | 'b' | 'both';
  stepCount: number;
  questionCount: number;
  playlistCount: number;
  questionTypes: QuestionType[];
  assessmentDrawCount?: number;
  assessmentPassThresholdPercent?: number;
  targetCourseId?: string;
  verification?: Lesson['verification'];
}

export function deriveDifficultyLevel(lesson: Lesson): DifficultyLevel {
  if (lesson.difficultyLevel) return lesson.difficultyLevel;
  switch (lesson.difficulty) {
    case 'beginner':
      return 1;
    case 'intermediate':
      return 3;
    case 'advanced':
      return 4;
    case 'master':
      return 5;
  }
}

function toLessonMetadata(lesson: Lesson): LessonMetadata {
  const playlistCount =
    lesson.flow && lesson.flow.length > 0
      ? lesson.flow.length
      : lesson.steps.length + lesson.questions.length;
  return {
    lessonId: lesson.lessonId,
    contentVersion: lesson.contentVersion,
    categoryId: lesson.categoryId,
    courseId: lesson.courseId,
    chapterId: lesson.chapterId,
    lessonKind: lesson.lessonKind ?? 'standard',
    title: lesson.title,
    titleEn: lesson.titleEn,
    description: lesson.description,
    objectives: lesson.objectives,
    difficulty: lesson.difficulty,
    difficultyLevel: deriveDifficultyLevel(lesson),
    prerequisites: lesson.prerequisites,
    tags: lesson.tags,
    skillTags: lesson.skillTags ?? [],
    side: lesson.side,
    stepCount: lesson.steps.length,
    questionCount: lesson.questions.length,
    playlistCount,
    questionTypes: Array.from(new Set(lesson.questions.map((q) => q.type))),
    assessmentDrawCount: lesson.assessmentConfig?.drawCount,
    assessmentPassThresholdPercent: lesson.assessmentConfig?.passThresholdPercent,
    targetCourseId: lesson.assessmentConfig?.targetCourseId,
    verification: lesson.verification,
  };
}

let cachedLessons: Lesson[] | null = null;
let cachedMetadata: LessonMetadata[] | null = null;
let cachedCurriculum: CurriculumManifestV2 | null = null;
let cachedSkillTags: SkillTagDefinition[] | null = null;
let cachedSkillTagMap: Map<string, SkillTagDefinition> | null = null;

export function getRawLessonDataList(): unknown[] {
  return Object.entries(lessonModules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, mod]) => unwrapJsonModule(mod));
}

export function getRawCurriculumData(): unknown | undefined {
  const first = Object.values(curriculumModules)[0];
  return first ? unwrapJsonModule(first) : undefined;
}

export function getRawSkillTagData(): unknown | undefined {
  const first = Object.values(skillTagModules)[0];
  return first ? unwrapJsonModule(first) : undefined;
}

/**
 * テストや動的リロード用のキャッシュクリア
 */
export function clearLessonRepositoryCache(): void {
  cachedLessons = null;
  cachedMetadata = null;
  cachedCurriculum = null;
  cachedSkillTags = null;
  cachedSkillTagMap = null;
}

/**
 * src/data/lessons/*.json からすべての有効な教材を自動読み込みする。
 * カリキュラム v2 (courses) / v1 (chapters) どちらでも表示順を尊重する。
 */
export function getAllLessons(): Lesson[] {
  if (cachedLessons) return cachedLessons;

  const list: Lesson[] = [];
  for (const raw of getRawLessonDataList()) {
    const parsed = LessonSchema.safeParse(raw);
    if (parsed.success) {
      list.push(parsed.data);
    }
  }

  const curriculum = getCurriculumManifest();
  if (curriculum) {
    const order = new Map<string, number>();
    let idx = 0;
    for (const cat of curriculum.categories) {
      for (const course of cat.courses) {
        for (const entry of course.lessons) {
          if (!order.has(entry.lessonId)) order.set(entry.lessonId, idx++);
        }
      }
    }
    list.sort((a, b) => {
      const oa = order.get(a.lessonId) ?? Number.MAX_SAFE_INTEGER;
      const ob = order.get(b.lessonId) ?? Number.MAX_SAFE_INTEGER;
      return oa !== ob ? oa - ob : a.lessonId.localeCompare(b.lessonId);
    });
  }

  cachedLessons = list;
  return list;
}

/**
 * 一覧画面向けの軽量メタデータ一覧を返す。
 * 将来数百レッスンへ拡張する際、ここを軽量インデックスJSON読込へ差し替えられる。
 */
export function getAllLessonMetadata(): LessonMetadata[] {
  if (cachedMetadata) return cachedMetadata;
  cachedMetadata = getAllLessons().map(toLessonMetadata);
  return cachedMetadata;
}

export function getLessonMetadataById(lessonId: string): LessonMetadata | undefined {
  return getAllLessonMetadata().find((m) => m.lessonId === lessonId);
}

export function getLessonById(lessonId: string): Lesson | undefined {
  return getAllLessons().find((l) => l.lessonId === lessonId);
}

/**
 * 将来の遅延読み込み（動的 import）移行を見据えた非同期レッスンローダー境界。
 */
export async function loadLessonById(lessonId: string): Promise<Lesson | undefined> {
  return getLessonById(lessonId);
}

export function getCurriculumManifest(): CurriculumManifestV2 | null {
  if (cachedCurriculum !== null) return cachedCurriculum;
  const raw = getRawCurriculumData();
  if (!raw) return null;
  const parsed = CurriculumManifestSchema.safeParse(raw);
  cachedCurriculum = parsed.success ? normalizeCurriculumManifest(parsed.data) : null;
  return cachedCurriculum;
}

export function getSkillTagDefinitions(): SkillTagDefinition[] {
  if (cachedSkillTags !== null) return cachedSkillTags;
  const raw = getRawSkillTagData();
  if (!raw) {
    cachedSkillTags = [];
    return cachedSkillTags;
  }
  const parsed = SkillTagManifestSchema.safeParse(raw);
  cachedSkillTags = parsed.success ? parsed.data.tags : [];
  return cachedSkillTags;
}

export function getSkillTagLabel(tagId: string): string {
  if (!cachedSkillTagMap) {
    cachedSkillTagMap = new Map(getSkillTagDefinitions().map((t) => [t.tagId, t]));
  }
  return cachedSkillTagMap.get(tagId)?.label ?? tagId;
}
