import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLessonCollection } from '../src/engine/lesson/lessonValidator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const lessonsDir = path.join(rootDir, 'src', 'data', 'lessons');
const curriculumPath = path.join(rootDir, 'src', 'data', 'curriculum', 'curriculum.json');
const skillTagsPath = path.join(rootDir, 'src', 'data', 'curriculum', 'skillTags.json');

const rawLessons: unknown[] = [];
if (existsSync(lessonsDir)) {
  const files = readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    const fullPath = path.join(lessonsDir, file);
    rawLessons.push(JSON.parse(readFileSync(fullPath, 'utf-8')));
  }
}

const rawCurriculum = existsSync(curriculumPath)
  ? JSON.parse(readFileSync(curriculumPath, 'utf-8'))
  : undefined;

const rawSkillTags = existsSync(skillTagsPath)
  ? JSON.parse(readFileSync(skillTagsPath, 'utf-8'))
  : undefined;

const result = validateLessonCollection(rawLessons, rawCurriculum, rawSkillTags);

console.log(`検証対象レッスン数: ${rawLessons.length}`);
const ruleCount = result.validatedLessons.filter((l) => l.verification?.ruleVerified).length;
const engineCount = result.validatedLessons.filter((l) => l.verification?.engineVerified).length;
const aiCount = result.validatedLessons.filter((l) => l.verification?.aiReviewed).length;
const humanCount = result.validatedLessons.filter((l) => l.verification?.humanReviewed).length;
console.log(
  `検証フラグ集計: rule=${ruleCount}/${result.validatedLessons.length}, engine=${engineCount}/${result.validatedLessons.length}, ai=${aiCount}/${result.validatedLessons.length}, human=${humanCount}/${result.validatedLessons.length}`,
);

if (result.issues.length > 0) {
  for (const issue of result.issues) {
    const prefix = issue.severity === 'error' ? '[ERROR]' : '[WARN]';
    console.error(`${prefix} (${issue.code}) ${issue.path}: ${issue.message}`);
  }
}

if (!result.ok) {
  process.exit(1);
}

console.log('すべての教材データ検証に成功しました (エラー 0 件)。');
