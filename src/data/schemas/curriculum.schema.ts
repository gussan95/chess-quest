import { z } from 'zod';
import {
  ColorSchema,
  DifficultyLevelSchema,
  SkillTagSchema,
  StableIdSchema,
} from './common.schema';

/** v1 後方互換スキーマ */
export const CurriculumChapterSchema = z.object({
  chapterId: StableIdSchema,
  title: z.string().min(1),
  titleEn: z.string().min(1),
  description: z.string().min(1),
  lessonIds: z.array(StableIdSchema),
});

export const CurriculumCategoryV1Schema = z.object({
  categoryId: StableIdSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  chapters: z.array(CurriculumChapterSchema),
});

export const CurriculumManifestV1Schema = z.object({
  manifestVersion: z.literal(1),
  categories: z.array(CurriculumCategoryV1Schema),
});

/** v2 (Phase 3): ジャンル -> コース -> レッスン階層スキーマ */
export const CourseLessonEntrySchema = z.object({
  lessonId: StableIdSchema,
  status: z.enum(['published', 'coming_soon']).default('published'),
  placeholderTitle: z.string().min(1).optional(),
  placeholderDescription: z.string().min(1).optional(),
  difficultyLevel: DifficultyLevelSchema.optional(),
  isMasteryTest: z.boolean().default(false),
});

export const CurriculumCourseSchema = z.object({
  courseId: StableIdSchema,
  title: z.string().min(1),
  titleEn: z.string().min(1),
  description: z.string().min(1),
  status: z.enum(['published', 'beta', 'coming_soon']),
  difficultyRange: z.tuple([DifficultyLevelSchema, DifficultyLevelSchema]),
  prerequisites: z.array(StableIdSchema).default([]),
  skillTags: z.array(SkillTagSchema).default([]),
  masteryAssessmentLessonId: StableIdSchema.optional(),
  lessons: z.array(CourseLessonEntrySchema).default([]),
  // Phase 4 オープニング拡張用予約フィールド
  parentCourseId: StableIdSchema.optional(),
  side: z.enum(['w', 'b', 'both']).optional(),
  openingEco: z.string().optional(),
  transpositionPositionKeys: z.array(z.string()).default([]),
});

export const CurriculumCategoryV2Schema = z.object({
  categoryId: StableIdSchema,
  title: z.string().min(1),
  titleEn: z.string().min(1),
  description: z.string().min(1),
  icon: z.string().optional(),
  courses: z.array(CurriculumCourseSchema),
});

export const CurriculumManifestV2Schema = z.object({
  manifestVersion: z.literal(2),
  categories: z.array(CurriculumCategoryV2Schema),
});

export const CurriculumManifestSchema = z.union([
  CurriculumManifestV2Schema,
  CurriculumManifestV1Schema,
]);

export type CurriculumChapter = z.infer<typeof CurriculumChapterSchema>;
export type CurriculumCategoryV1 = z.infer<typeof CurriculumCategoryV1Schema>;
export type CurriculumManifestV1 = z.infer<typeof CurriculumManifestV1Schema>;
export type CourseLessonEntry = z.infer<typeof CourseLessonEntrySchema>;
export type CurriculumCourse = z.infer<typeof CurriculumCourseSchema>;
export type CurriculumCategory = z.infer<typeof CurriculumCategoryV2Schema>;
export type CurriculumManifestV2 = z.infer<typeof CurriculumManifestV2Schema>;
export type CurriculumManifest = CurriculumManifestV2;

/**
 * v1 (chapters) / v2 (courses) マニフェストを内部統一形式 (v2) に正規化する。
 */
export function normalizeCurriculumManifest(
  raw: CurriculumManifestV1 | CurriculumManifestV2,
): CurriculumManifestV2 {
  if (raw.manifestVersion === 2) {
    return raw;
  }

  return {
    manifestVersion: 2,
    categories: raw.categories.map((cat) => ({
      categoryId: cat.categoryId,
      title: cat.title,
      titleEn: cat.categoryId.replace(/^cat-/, ''),
      description: cat.description,
      courses: cat.chapters.map((ch) => ({
        courseId: ch.chapterId,
        title: ch.title,
        titleEn: ch.titleEn,
        description: ch.description,
        status: 'beta' as const,
        difficultyRange: [1, 3] as [1, 3],
        prerequisites: [],
        skillTags: [],
        lessons: ch.lessonIds.map((lid) => ({
          lessonId: lid,
          status: 'published' as const,
          isMasteryTest: false,
        })),
        transpositionPositionKeys: [],
      })),
    })),
  };
}

export const SkillTagDefinitionSchema = z.object({
  tagId: SkillTagSchema,
  label: z.string().min(1),
  description: z.string().min(1),
  categoryId: StableIdSchema.optional(),
});

export const SkillTagManifestSchema = z.object({
  schemaVersion: z.number().int().positive(),
  tags: z.array(SkillTagDefinitionSchema),
});

export type SkillTagDefinition = z.infer<typeof SkillTagDefinitionSchema>;
export type SkillTagManifest = z.infer<typeof SkillTagManifestSchema>;

/** 予約: オープニングの白黒サイド指定型再エクスポート */
export const CourseSideSchema = z.union([ColorSchema, z.literal('both')]);
