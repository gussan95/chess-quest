/**
 * 軽量レッスンメタデータ (src/data/curriculum/lessonMetadata.json) 生成スクリプト
 * - steps / questions の本文・FEN・ヒント・解説を含めず、一覧・進捗・無効評価判定に必要な最小情報だけを出力する
 * - これにより本番バンドルの初期 JS から全教材 JSON を分離（動的 import() 遅延読み込み）する
 *
 * 使い方:
 *   node scripts/generateLessonMetadata.mjs
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const lessonsDir = path.join(rootDir, 'src', 'data', 'lessons');
const curriculumPath = path.join(rootDir, 'src', 'data', 'curriculum', 'curriculum.json');
const outputPath = path.join(rootDir, 'src', 'data', 'curriculum', 'lessonMetadata.json');

function deriveDifficultyLevel(lesson) {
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
    default:
      return 1;
  }
}

function buildOrderMap() {
  const order = new Map();
  if (!existsSync(curriculumPath)) return order;
  const raw = JSON.parse(readFileSync(curriculumPath, 'utf-8'));
  let idx = 0;
  for (const cat of raw.categories ?? []) {
    for (const course of cat.courses ?? []) {
      for (const entry of course.lessons ?? []) {
        if (!order.has(entry.lessonId)) {
          order.set(entry.lessonId, idx++);
        }
      }
    }
    for (const ch of cat.chapters ?? []) {
      for (const lid of ch.lessonIds ?? []) {
        if (!order.has(lid)) {
          order.set(lid, idx++);
        }
      }
    }
  }
  return order;
}

function toMetadataEntry(lesson, fileName) {
  const steps = Array.isArray(lesson.steps) ? lesson.steps : [];
  const questions = Array.isArray(lesson.questions) ? lesson.questions : [];
  const flow = Array.isArray(lesson.flow) ? lesson.flow : [];
  const playlistCount = flow.length > 0 ? flow.length : steps.length + questions.length;
  const questionTypes = Array.from(new Set(questions.map((q) => q.type)));

  const invalidatedQuestions = [];
  for (const q of questions) {
    if (q.invalidatedBeforeVersion && q.invalidatedBeforeVersion >= 2) {
      invalidatedQuestions.push({
        questionId: q.questionId,
        minValidVersion: q.invalidatedBeforeVersion,
        reason:
          q.invalidationNote ??
          '教材品質再監査に伴う修正・差し替え前の旧版問題のため評価対象外',
        skillTags: Array.isArray(q.skillTags) ? q.skillTags : [],
      });
    }
  }

  const entry = {
    lessonId: lesson.lessonId,
    fileName,
    contentVersion: lesson.contentVersion ?? 1,
    categoryId: lesson.categoryId,
    lessonKind: lesson.lessonKind ?? 'standard',
    title: lesson.title,
    titleEn: lesson.titleEn,
    description: lesson.description,
    objectives: lesson.objectives ?? [],
    difficulty: lesson.difficulty,
    difficultyLevel: deriveDifficultyLevel(lesson),
    prerequisites: lesson.prerequisites ?? [],
    tags: lesson.tags ?? [],
    skillTags: lesson.skillTags ?? [],
    stepCount: steps.length,
    questionCount: questions.length,
    playlistCount,
    questionTypes,
  };

  if (lesson.courseId !== undefined) entry.courseId = lesson.courseId;
  if (lesson.chapterId !== undefined) entry.chapterId = lesson.chapterId;
  if (lesson.side !== undefined) entry.side = lesson.side;
  if (lesson.hideThemeLabel !== undefined) entry.hideThemeLabel = lesson.hideThemeLabel;
  if (lesson.assessmentConfig?.drawCount !== undefined) {
    entry.assessmentDrawCount = lesson.assessmentConfig.drawCount;
  }
  if (lesson.assessmentConfig?.passThresholdPercent !== undefined) {
    entry.assessmentPassThresholdPercent = lesson.assessmentConfig.passThresholdPercent;
  }
  if (lesson.assessmentConfig?.targetCourseId !== undefined) {
    entry.targetCourseId = lesson.assessmentConfig.targetCourseId;
  }
  if (lesson.verification !== undefined) entry.verification = lesson.verification;
  if (invalidatedQuestions.length > 0) entry.invalidatedQuestions = invalidatedQuestions;

  return entry;
}

function main() {
  if (!existsSync(lessonsDir)) {
    throw new Error(`Lessons directory not found: ${lessonsDir}`);
  }

  const files = readdirSync(lessonsDir)
    .filter((f) => f.endsWith('.json'))
    .sort();

  const entries = [];
  for (const file of files) {
    const raw = JSON.parse(readFileSync(path.join(lessonsDir, file), 'utf-8'));
    if (!raw || typeof raw !== 'object' || typeof raw.lessonId !== 'string') {
      throw new Error(`Invalid lesson file (missing lessonId): ${file}`);
    }
    entries.push(toMetadataEntry(raw, file));
  }

  const order = buildOrderMap();
  entries.sort((a, b) => {
    const oa = order.get(a.lessonId) ?? Number.MAX_SAFE_INTEGER;
    const ob = order.get(b.lessonId) ?? Number.MAX_SAFE_INTEGER;
    return oa !== ob ? oa - ob : a.lessonId.localeCompare(b.lessonId);
  });

  const payload = {
    schemaVersion: 1,
    lessons: entries,
  };

  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
  console.log(`Generated ${outputPath} (${entries.length} lessons)`);
}

main();
