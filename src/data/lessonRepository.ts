import { CurriculumManifestSchema, LessonSchema, type CurriculumManifest, type Lesson } from './schemas';

const lessonModules = import.meta.glob('./lessons/*.json', { eager: true });
const curriculumModules = import.meta.glob('./curriculum/curriculum.json', { eager: true });

function unwrapJsonModule(mod: unknown): unknown {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

let cachedLessons: Lesson[] | null = null;
let cachedCurriculum: CurriculumManifest | null = null;

export function getRawLessonDataList(): unknown[] {
  return Object.entries(lessonModules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, mod]) => unwrapJsonModule(mod));
}

export function getRawCurriculumData(): unknown | undefined {
  const first = Object.values(curriculumModules)[0];
  return first ? unwrapJsonModule(first) : undefined;
}

/**
 * src/data/lessons/*.json からすべての有効な教材を自動読み込みする。
 * Phase 3 以降で JSON を追加してもコード変更不要。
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
      for (const ch of cat.chapters) {
        for (const lid of ch.lessonIds) {
          if (!order.has(lid)) order.set(lid, idx++);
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

export function getLessonById(lessonId: string): Lesson | undefined {
  return getAllLessons().find((l) => l.lessonId === lessonId);
}

export function getCurriculumManifest(): CurriculumManifest | null {
  if (cachedCurriculum !== null) return cachedCurriculum;
  const raw = getRawCurriculumData();
  if (!raw) return null;
  const parsed = CurriculumManifestSchema.safeParse(raw);
  cachedCurriculum = parsed.success ? parsed.data : null;
  return cachedCurriculum;
}
