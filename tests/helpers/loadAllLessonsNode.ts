import { getCurriculumManifest } from '@/data/lessonRepository';
import { LessonSchema, type Lesson } from '@/data/schemas';

const testLessonModules = import.meta.glob('../../src/data/lessons/*.json', { eager: true });

function unwrapJsonModule(mod: unknown): unknown {
  if (mod && typeof mod === 'object' && 'default' in mod) {
    return (mod as { default: unknown }).default;
  }
  return mod;
}

export function loadRawLessonsFromFs(): unknown[] {
  return Object.entries(testLessonModules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, mod]) => unwrapJsonModule(mod));
}

export function loadValidatedLessonsFromFs(): Lesson[] {
  const list: Lesson[] = [];
  for (const raw of loadRawLessonsFromFs()) {
    const parsed = LessonSchema.safeParse(raw);
    if (parsed.success) list.push(parsed.data);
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
  return list;
}

export function loadLessonByIdFromFs(lessonId: string): Lesson {
  const found = loadValidatedLessonsFromFs().find((l) => l.lessonId === lessonId);
  if (!found) {
    throw new Error(`Lesson not found in test modules: ${lessonId}`);
  }
  return found;
}
