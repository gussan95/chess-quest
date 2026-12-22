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

/**
 * 教材本体 JSON は eager: false の動的 import() で個別チャンクへ分離する。
 * 初期バンドルには軽量インデックス (lessonMetadata.json) のみを含める。
 */
const lessonLoaders = import.meta.glob('./lessons/*.json');
const lessonMetadataModules = import.meta.glob('./curriculum/lessonMetadata.json', { eager: true });
const questionCatalogModules = import.meta.glob('./curriculum/questionCatalog.json', { eager: true });
const curriculumModules = import.meta.glob('./curriculum/curriculum.json', { eager: true });
const skillTagModules = import.meta.glob('./curriculum/skillTags.json', { eager: true });

function unwrapJsonModule(mod: unknown): unknown {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

export interface InvalidatedQuestionMetadata {
  questionId: string;
  minValidVersion: number;
  reason: string;
  skillTags: string[];
}

/**
 * 一覧表示・進捗集計・推奨算出・無効評価判定に必要な軽量レッスンメタデータ。
 * steps / questions の本文・FEN・ヒント・解説は一切含めない。
 */
export interface LessonMetadata {
  lessonId: string;
  fileName?: string;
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
  hideThemeLabel?: boolean;
  stepCount: number;
  questionCount: number;
  totalQuestionCount?: number;
  activeQuestionCount?: number;
  reviewOnlyQuestionCount?: number;
  archivedQuestionCount?: number;
  playlistCount: number;
  questionTypes: QuestionType[];
  assessmentDrawCount?: number;
  assessmentPassThresholdPercent?: number;
  targetCourseId?: string;
  verification?: Lesson['verification'];
  invalidatedQuestions?: InvalidatedQuestionMetadata[];
}

export interface LessonMetadataManifest {
  schemaVersion: number;
  lessons: LessonMetadata[];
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

let cachedMetadata: LessonMetadata[] | null = null;
let cachedCurriculum: CurriculumManifestV2 | null = null;
let cachedSkillTags: SkillTagDefinition[] | null = null;
let cachedSkillTagMap: Map<string, SkillTagDefinition> | null = null;

const loadedLessonCache = new Map<string, Lesson>();
const inflightLoads = new Map<string, Promise<Lesson | undefined>>();

export type LessonLoaderOverride = (lessonId: string) => Promise<unknown>;
let lessonLoaderOverride: LessonLoaderOverride | null = null;

export function setLessonLoaderOverrideForTest(fn: LessonLoaderOverride | null): void {
  lessonLoaderOverride = fn;
}

export function getRawCurriculumData(): unknown | undefined {
  const first = Object.values(curriculumModules)[0];
  return first ? unwrapJsonModule(first) : undefined;
}

export function getRawSkillTagData(): unknown | undefined {
  const first = Object.values(skillTagModules)[0];
  return first ? unwrapJsonModule(first) : undefined;
}

export function getRawLessonMetadataData(): unknown | undefined {
  const first = Object.values(lessonMetadataModules)[0];
  return first ? unwrapJsonModule(first) : undefined;
}

/**
 * テストや動的リロード用のキャッシュクリア
 */
export function clearLessonRepositoryCache(): void {
  cachedMetadata = null;
  cachedCatalog = null;
  cachedCurriculum = null;
  cachedSkillTags = null;
  cachedSkillTagMap = null;
  loadedLessonCache.clear();
  inflightLoads.clear();
}

/**
 * 一覧画面・推奨算出・進捗集計向けの軽量メタデータ一覧を同期返却する。
 * 教材本体の JSON チャンクは一切読み込まない。
 */
export function getAllLessonMetadata(): LessonMetadata[] {
  if (cachedMetadata) return cachedMetadata;

  const raw = getRawLessonMetadataData() as LessonMetadataManifest | undefined;
  const list: LessonMetadata[] = Array.isArray(raw?.lessons) ? [...raw.lessons] : [];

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

  cachedMetadata = list;
  return cachedMetadata;
}

export function getLessonMetadataById(lessonId: string): LessonMetadata | undefined {
  return getAllLessonMetadata().find((m) => m.lessonId === lessonId);
}

function resolveLessonLoader(lessonId: string): (() => Promise<unknown>) | undefined {
  const meta = getLessonMetadataById(lessonId);
  if (meta?.fileName) {
    const byMeta = lessonLoaders[`./lessons/${meta.fileName}`];
    if (byMeta) return byMeta;
  }
  const byId = lessonLoaders[`./lessons/${lessonId}.json`];
  if (byId) return byId;
  return undefined;
}

export function hasLessonEntry(lessonId: string): boolean {
  if (lessonLoaderOverride) return true;
  return Boolean(resolveLessonLoader(lessonId));
}

export interface LoadLessonOptions {
  forceReload?: boolean;
}

/**
 * 対象レッスンの教材本体 JSON を動的 import() でオンデマンド読み込みする。
 * - メモリキャッシュおよび並列重複リクエスト統合を備える。
 * - 通信エラーやスキーマ検証エラー時はキャッシュせず例外をスローする（UI 側で再試行可能）。
 */
export async function loadLessonById(
  lessonId: string,
  options: LoadLessonOptions = {},
): Promise<Lesson | undefined> {
  if (!options.forceReload) {
    const cached = loadedLessonCache.get(lessonId);
    if (cached) return cached;

    const inflight = inflightLoads.get(lessonId);
    if (inflight) return inflight;
  } else {
    loadedLessonCache.delete(lessonId);
    inflightLoads.delete(lessonId);
  }

  const runLoad = async (): Promise<Lesson | undefined> => {
    let rawMod: unknown;
    if (lessonLoaderOverride) {
      rawMod = await lessonLoaderOverride(lessonId);
      if (rawMod === undefined) return undefined;
    } else {
      const loader = resolveLessonLoader(lessonId);
      if (!loader) return undefined;
      rawMod = await loader();
    }

    const raw = unwrapJsonModule(rawMod);
    const parsed = LessonSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`教材データ "${lessonId}" の検証に失敗しました: ${parsed.error.message}`);
    }
    loadedLessonCache.set(lessonId, parsed.data);
    return parsed.data;
  };

  const promise = runLoad().finally(() => {
    if (inflightLoads.get(lessonId) === promise) {
      inflightLoads.delete(lessonId);
    }
  });

  inflightLoads.set(lessonId, promise);
  return promise;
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

export interface QuestionCatalogEntry {
  questionId: string;
  lessonId: string;
  courseId: string | null;
  lessonKind: 'standard' | 'mastery_assessment';
  patternId: string | null;
  canonicalQuestionId: string;
  boardKey: string;
  nonPawnBoardKey: string;
  moveSig: string | null;
  purposeGroup: 'action' | 'concept' | 'predict' | 'study';
  duplicateClassification:
    | 'canonical'
    | 'exact-duplicate'
    | 'substantial-isomorph'
    | 'educational-variation'
    | 'distinct-purpose'
    | 'opening-exception';
  usageClassification: Array<'primary' | 'review-only' | 'archived' | 'assessment'>;
}

interface QuestionCatalogManifest {
  schemaVersion: number;
  questions: QuestionCatalogEntry[];
}

let cachedCatalog: QuestionCatalogEntry[] | null = null;

export function getQuestionCatalog(): QuestionCatalogEntry[] {
  if (cachedCatalog !== null) return cachedCatalog;
  const first = Object.values(questionCatalogModules)[0];
  const raw = (first ? unwrapJsonModule(first) : undefined) as QuestionCatalogManifest | undefined;
  cachedCatalog = Array.isArray(raw?.questions) ? raw.questions : [];
  return cachedCatalog;
}

export function getSkillTagLabel(tagId: string): string {
  if (!cachedSkillTagMap) {
    cachedSkillTagMap = new Map(getSkillTagDefinitions().map((t) => [t.tagId, t]));
  }
  return cachedSkillTagMap.get(tagId)?.label ?? tagId;
}
