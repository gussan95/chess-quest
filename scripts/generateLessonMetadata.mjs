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
const openingsDir = path.join(rootDir, 'src', 'data', 'openings');
const trapsDir = path.join(rootDir, 'src', 'data', 'traps');
const curriculumPath = path.join(rootDir, 'src', 'data', 'curriculum', 'curriculum.json');
const outputPath = path.join(rootDir, 'src', 'data', 'curriculum', 'lessonMetadata.json');
const openingOutputPath = path.join(rootDir, 'src', 'data', 'curriculum', 'openingMetadata.json');
const trapOutputPath = path.join(rootDir, 'src', 'data', 'curriculum', 'trapMetadata.json');
const knowledgeOutputPath = path.join(rootDir, 'src', 'data', 'curriculum', 'knowledgeUnits.json');
const catalogOutputPath = path.join(rootDir, 'src', 'data', 'curriculum', 'questionCatalog.json');

function flipBoard(boardStr) {
  return boardStr
    .split('/')
    .reverse()
    .map((rank) =>
      rank
        .split('')
        .map((c) =>
          c >= 'a' && c <= 'z'
            ? c.toUpperCase()
            : c >= 'A' && c <= 'Z'
              ? c.toLowerCase()
              : c,
        )
        .join(''),
    )
    .join('/');
}

function mirrorHorizontal(boardStr) {
  return boardStr
    .split('/')
    .map((rank) => rank.split('').reverse().join(''))
    .join('/');
}

function canonicalBoardKey(fen) {
  const board = fen.trim().split(/\s+/)[0] ?? '';
  return [
    board,
    flipBoard(board),
    mirrorHorizontal(board),
    flipBoard(mirrorHorizontal(board)),
  ].sort()[0];
}

function nonPawnCanonicalBoardKey(fen) {
  const rawBoard = (fen.trim().split(/\s+/)[0] ?? '').replace(/[pP]/g, '1');
  const collapsed = rawBoard
    .split('/')
    .map((rank) => {
      let out = '';
      let empties = 0;
      for (const ch of rank) {
        if (ch >= '1' && ch <= '8') empties += Number(ch);
        else {
          if (empties > 0) {
            out += String(empties);
            empties = 0;
          }
          out += ch;
        }
      }
      if (empties > 0) out += String(empties);
      return out;
    })
    .join('/');
  return [
    collapsed,
    flipBoard(collapsed),
    mirrorHorizontal(collapsed),
    flipBoard(mirrorHorizontal(collapsed)),
  ].sort()[0];
}

function flipMoveUci(uci) {
  if (!uci || uci.length < 4) return uci;
  return `${uci[0]}${9 - Number(uci[1])}${uci[2]}${9 - Number(uci[3])}${uci.slice(4)}`;
}

function mirrorMoveUci(uci) {
  if (!uci || uci.length < 4) return uci;
  const files = 'abcdefgh';
  const mf = (ch) => files[7 - files.indexOf(ch)] ?? ch;
  return `${mf(uci[0])}${uci[1]}${mf(uci[2])}${uci[3]}${uci.slice(4)}`;
}

function canonicalMoveSignature(q) {
  let kind = q.type;
  let moves = [];
  if (q.type === 'sequence') {
    kind = 'seq';
    let cur = q.solutionLines;
    while (cur && cur[0]) {
      moves.push(cur[0].move);
      const rep = cur[0].replies?.[0];
      if (rep) {
        moves.push(rep.move);
        cur = rep.next;
      } else break;
    }
  } else if (q.type === 'single-move') {
    kind = 'sm';
    moves = [...q.acceptedMoves].sort();
  } else if (q.type === 'predict' && q.answerMode === 'move' && q.acceptedMoves?.length) {
    kind = 'pm';
    moves = [...q.acceptedMoves].sort();
  }
  if (moves.length === 0) return null;
  const variants = [
    moves.join('>'),
    moves.map(flipMoveUci).join('>'),
    moves.map(mirrorMoveUci).join('>'),
    moves.map((m) => mirrorMoveUci(flipMoveUci(m))).join('>'),
  ];
  return `${kind}:${variants.sort()[0]}`;
}

function getEffectiveUsage(q, lessonKind) {
  if (Array.isArray(q.usageClassification) && q.usageClassification.length > 0) {
    return q.usageClassification;
  }
  return lessonKind === 'mastery_assessment' ? ['assessment'] : ['primary'];
}

function getPurposeGroup(q) {
  if (q.type === 'free-study') return 'study';
  if (q.type === 'multiple-choice' || q.type === 'select-square' || q.type === 'select-piece') {
    return 'concept';
  }
  if (q.type === 'predict') return 'predict';
  return 'action';
}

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
  const lessonKind = lesson.lessonKind ?? 'standard';

  let activeQuestionCount = 0;
  let reviewOnlyQuestionCount = 0;
  let archivedQuestionCount = 0;
  const activeQuestionIdSet = new Set();

  for (const q of questions) {
    const usage = getEffectiveUsage(q, lessonKind);
    if (usage.includes('archived')) {
      archivedQuestionCount += 1;
    } else if (lessonKind === 'mastery_assessment' && usage.includes('assessment')) {
      activeQuestionCount += 1;
      activeQuestionIdSet.add(q.questionId);
    } else if (usage.includes('primary')) {
      activeQuestionCount += 1;
      activeQuestionIdSet.add(q.questionId);
    } else if (usage.includes('review-only')) {
      reviewOnlyQuestionCount += 1;
    } else {
      activeQuestionCount += 1;
      activeQuestionIdSet.add(q.questionId);
    }
  }

  const playlistCount =
    flow.length > 0
      ? flow.filter((e) => e.kind === 'step' || activeQuestionIdSet.has(e.id)).length
      : steps.length + activeQuestionCount;
  const questionTypes = Array.from(
    new Set(questions.filter((q) => activeQuestionIdSet.has(q.questionId)).map((q) => q.type)),
  );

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
    questionCount: activeQuestionCount,
    totalQuestionCount: questions.length,
    activeQuestionCount,
    reviewOnlyQuestionCount,
    archivedQuestionCount,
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

  // KnowledgeUnit 収集用マップ
  const knowledgeMap = new Map();
  const ensureKnowledge = (knowledgeId, labelFallback, patch = {}) => {
    if (!knowledgeId) return;
    let unit = knowledgeMap.get(knowledgeId);
    if (!unit) {
      let knowledgeType = 'tactic-pattern';
      if (knowledgeId.startsWith('k-opn-pos-')) knowledgeType = 'opening-position';
      else if (knowledgeId.startsWith('k-opn-var-')) knowledgeType = 'opening-variation';
      else if (knowledgeId.startsWith('k-opn-rsn-')) knowledgeType = 'opening-reason';
      else if (knowledgeId.startsWith('k-opn-pln-')) knowledgeType = 'opening-plan';
      else if (knowledgeId.startsWith('k-trap-set-')) knowledgeType = 'trap-setup';
      else if (knowledgeId.startsWith('k-trap-cnd-')) knowledgeType = 'trap-condition';
      else if (knowledgeId.startsWith('k-trap-def-')) knowledgeType = 'trap-defense';
      else if (knowledgeId.startsWith('k-end-')) knowledgeType = 'endgame-principle';
      else if (knowledgeId.startsWith('k-pwn-')) knowledgeType = 'pawn-structure';

      unit = {
        knowledgeId,
        knowledgeType,
        label: labelFallback || knowledgeId,
        relatedOpeningIds: [],
        relatedVariationIds: [],
        relatedTrapIds: [],
        relatedPatternIds: [],
        prerequisiteIds: [],
        contentVersion: 1,
        linkedQuestionIds: [],
      };
      knowledgeMap.set(knowledgeId, unit);
    }
    const pushUnique = (arr, val) => {
      if (val && !arr.includes(val)) arr.push(val);
    };
    pushUnique(unit.relatedOpeningIds, patch.openingId);
    pushUnique(unit.relatedVariationIds, patch.variationId);
    pushUnique(unit.relatedTrapIds, patch.trapId);
    pushUnique(unit.relatedPatternIds, patch.patternId);
    pushUnique(unit.linkedQuestionIds, patch.questionId);
  };

  // レッスン内問題の knowledgeIds & questionCatalog 収集
  const questionCatalogEntries = [];
  for (const file of files) {
    const raw = JSON.parse(readFileSync(path.join(lessonsDir, file), 'utf-8'));
    const lessonKind = raw.lessonKind ?? 'standard';
    for (const q of raw.questions ?? []) {
      for (const kid of q.knowledgeIds ?? []) {
        ensureKnowledge(kid, q.shortInstruction ?? q.instruction?.slice(0, 48), {
          patternId: q.patternId,
          questionId: q.questionId,
        });
      }
      questionCatalogEntries.push({
        questionId: q.questionId,
        lessonId: raw.lessonId,
        courseId: raw.courseId ?? null,
        lessonKind,
        patternId: q.patternId ?? null,
        canonicalQuestionId: q.canonicalQuestionId ?? q.questionId,
        boardKey: canonicalBoardKey(q.fen),
        nonPawnBoardKey: nonPawnCanonicalBoardKey(q.fen),
        moveSig: canonicalMoveSignature(q),
        purposeGroup: getPurposeGroup(q),
        duplicateClassification: q.duplicateClassification ?? 'canonical',
        usageClassification: getEffectiveUsage(q, lessonKind),
      });
    }
  }
  writeFileSync(
    catalogOutputPath,
    `${JSON.stringify({ schemaVersion: 1, questions: questionCatalogEntries }, null, 2)}\n`,
    'utf-8',
  );
  console.log(`Generated ${catalogOutputPath} (${questionCatalogEntries.length} catalog entries)`);

  // Opening メタデータ生成
  const openingEntries = [];
  if (existsSync(openingsDir)) {
    const opFiles = readdirSync(openingsDir).filter((f) => f.endsWith('.json')).sort();
    for (const file of opFiles) {
      const raw = JSON.parse(readFileSync(path.join(openingsDir, file), 'utf-8'));
      const vars = Array.isArray(raw.variations) ? raw.variations : [];
      const positions = Array.isArray(raw.positions) ? raw.positions : [];
      const levels = vars.map((v) => v.difficultyLevel ?? 2);
      const minLv = levels.length ? Math.min(...levels) : 2;
      const maxLv = levels.length ? Math.max(...levels) : 3;
      const sidesSet = new Set();
      for (const v of vars) {
        if (v.side === 'w' || v.side === 'both') sidesSet.add('w');
        if (v.side === 'b' || v.side === 'both') sidesSet.add('b');
      }
      const sidesAvailable = [...sidesSet].sort();

      openingEntries.push({
        openingId: raw.openingId,
        contentVersion: raw.contentVersion ?? 1,
        nameJa: raw.nameJa,
        nameEn: raw.nameEn,
        ecoCodes: raw.ecoCodes ?? [],
        description: raw.description,
        strategicThemes: raw.strategicThemes ?? [],
        variationCount: vars.length,
        positionCount: positions.length,
        trapCount: (raw.relatedTrapIds ?? []).length,
        relatedTrapIds: raw.relatedTrapIds ?? [],
        relatedLessonIds: raw.relatedLessonIds ?? [],
        difficultyRange: [minLv, maxLv],
        sidesAvailable: sidesAvailable.length ? sidesAvailable : ['w', 'b'],
        verification: raw.verification,
      });

      for (const v of vars) {
        for (const kid of v.knowledgeIds ?? []) {
          ensureKnowledge(kid, `${raw.nameJa}: ${v.nameJa}`, {
            openingId: raw.openingId,
            variationId: v.variationId,
          });
        }
      }
      for (const p of positions) {
        for (const kid of p.knowledgeIds ?? []) {
          ensureKnowledge(kid, `${raw.nameJa} (${p.positionId})`, {
            openingId: raw.openingId,
          });
        }
        for (const m of p.candidateMoves ?? []) {
          if (m.knowledgeId) {
            ensureKnowledge(m.knowledgeId, `${raw.nameJa}: ${m.san}`, {
              openingId: raw.openingId,
            });
          }
        }
      }
    }
  }
  writeFileSync(
    openingOutputPath,
    `${JSON.stringify({ schemaVersion: 1, openings: openingEntries }, null, 2)}\n`,
    'utf-8',
  );
  console.log(`Generated ${openingOutputPath} (${openingEntries.length} openings)`);

  // Trap メタデータ生成
  const trapEntries = [];
  if (existsSync(trapsDir)) {
    const trapFiles = readdirSync(trapsDir).filter((f) => f.endsWith('.json')).sort();
    for (const file of trapFiles) {
      const raw = JSON.parse(readFileSync(path.join(trapsDir, file), 'utf-8'));
      trapEntries.push({
        trapId: raw.trapId,
        contentVersion: raw.contentVersion ?? 1,
        nameJa: raw.nameJa,
        nameEn: raw.nameEn,
        summary: raw.summary,
        relatedOpeningIds: raw.relatedOpeningIds ?? [],
        relatedVariationIds: raw.relatedVariationIds ?? [],
        relatedLessonIds: raw.relatedLessonIds ?? [],
        side: raw.side,
        tacticalMotifs: raw.tacticalMotifs ?? [],
        riskClassification: raw.riskClassification,
        difficultyLevel: raw.difficultyLevel,
        knowledgeIds: raw.knowledgeIds ?? [],
        verificationMetadata: raw.verificationMetadata,
      });

      for (const kid of raw.knowledgeIds ?? []) {
        ensureKnowledge(kid, `${raw.nameJa}`, {
          trapId: raw.trapId,
          openingId: raw.relatedOpeningIds?.[0],
          variationId: raw.relatedVariationIds?.[0],
        });
      }
    }
  }
  writeFileSync(
    trapOutputPath,
    `${JSON.stringify({ schemaVersion: 1, traps: trapEntries }, null, 2)}\n`,
    'utf-8',
  );
  console.log(`Generated ${trapOutputPath} (${trapEntries.length} traps)`);

  const knowledgeList = [...knowledgeMap.values()].sort((a, b) =>
    a.knowledgeId.localeCompare(b.knowledgeId),
  );
  writeFileSync(
    knowledgeOutputPath,
    `${JSON.stringify({ schemaVersion: 1, units: knowledgeList }, null, 2)}\n`,
    'utf-8',
  );
  console.log(`Generated ${knowledgeOutputPath} (${knowledgeList.length} knowledge units)`);
}

main();
