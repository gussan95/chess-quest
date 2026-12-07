import { z } from 'zod';
import { StableIdSchema } from './common.schema';

export const CurriculumChapterSchema = z.object({
  chapterId: StableIdSchema,
  title: z.string().min(1),
  titleEn: z.string().min(1),
  description: z.string().min(1),
  /** 表示順のみを管理し、レッスン本体の lessonId や履歴とは切り離す */
  lessonIds: z.array(StableIdSchema),
});

export const CurriculumCategorySchema = z.object({
  categoryId: StableIdSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  chapters: z.array(CurriculumChapterSchema),
});

export const CurriculumManifestSchema = z.object({
  manifestVersion: z.number().int().positive(),
  categories: z.array(CurriculumCategorySchema),
});

export type CurriculumChapter = z.infer<typeof CurriculumChapterSchema>;
export type CurriculumCategory = z.infer<typeof CurriculumCategorySchema>;
export type CurriculumManifest = z.infer<typeof CurriculumManifestSchema>;
