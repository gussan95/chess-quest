/**
 * 全教材の実質的重複（完全一致・白黒反転・左右ミラー・手順シグネチャ・patternId クラスタ）を
 * 監査し、docs/curriculum/duplicate-audit-report.json へ出力するスクリプト。
 *
 * 使い方: node scripts/auditDuplicateQuestions.mjs
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const lessonsDir = path.join(rootDir, 'src', 'data', 'lessons');
const outPath = path.join(rootDir, 'docs', 'curriculum', 'duplicate-audit-report.json');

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

export function canonicalBoardKey(fen) {
  const board = fen.trim().split(/\s+/)[0];
  const variants = [
    board,
    flipBoard(board),
    mirrorHorizontal(board),
    flipBoard(mirrorHorizontal(board)),
  ];
  return variants.sort()[0];
}

function flipMoveUci(uci) {
  if (!uci || uci.length < 4) return uci;
  const fr = (ch) => String(9 - Number(ch));
  return `${uci[0]}${fr(uci[1])}${uci[2]}${fr(uci[3])}${uci.slice(4)}`;
}

function mirrorMoveUci(uci) {
  if (!uci || uci.length < 4) return uci;
  const files = 'abcdefgh';
  const mf = (ch) => files[7 - files.indexOf(ch)] ?? ch;
  return `${mf(uci[0])}${uci[1]}${mf(uci[2])}${uci[3]}${uci.slice(4)}`;
}

function extractMainLineMoves(q) {
  if (q.type === 'sequence') {
    const seq = [];
    let cur = q.solutionLines;
    while (cur && cur[0]) {
      seq.push(cur[0].move);
      const rep = cur[0].replies?.[0];
      if (rep) {
        seq.push(rep.move);
        cur = rep.next;
      } else {
        break;
      }
    }
    return { kind: 'seq', moves: seq };
  }
  if (q.type === 'single-move') {
    return { kind: 'sm', moves: [...q.acceptedMoves].sort() };
  }
  return { kind: q.type, moves: [] };
}

export function canonicalMoveSignature(q) {
  const { kind, moves } = extractMainLineMoves(q);
  if (moves.length === 0) return null;
  const variants = [
    moves.join('>'),
    moves.map(flipMoveUci).join('>'),
    moves.map(mirrorMoveUci).join('>'),
    moves.map((m) => mirrorMoveUci(flipMoveUci(m))).join('>'),
  ];
  return `${kind}:${variants.sort()[0]}`;
}

export function computeRequiredUserMoves(q) {
  if (typeof q.requiredCalculationMoves === 'number') return q.requiredCalculationMoves;
  if (q.type === 'sequence') {
    let maxMoves = 1;
    const walk = (nodes, depth) => {
      for (const n of nodes ?? []) {
        if (!n.replies || n.replies.length === 0) {
          maxMoves = Math.max(maxMoves, depth);
          continue;
        }
        for (const r of n.replies) {
          if (r.next && r.next.length > 0) walk(r.next, depth + 1);
          else maxMoves = Math.max(maxMoves, depth);
        }
      }
    };
    walk(q.solutionLines, 1);
    return maxMoves;
  }
  if (q.type === 'single-move' || q.type === 'predict' || q.type === 'select-square' || q.type === 'select-piece') {
    return 1;
  }
  return 0;
}

const files = readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).sort();
const allQuestions = [];

for (const f of files) {
  const lesson = JSON.parse(readFileSync(path.join(lessonsDir, f), 'utf-8'));
  for (const q of lesson.questions ?? []) {
    allQuestions.push({
      lessonId: lesson.lessonId,
      courseId: lesson.courseId ?? 'other',
      questionId: q.questionId,
      type: q.type,
      fen: q.fen,
      boardKey: canonicalBoardKey(q.fen),
      moveSig: canonicalMoveSignature(q),
      patternId: q.patternId ?? null,
      variantId: q.variantId ?? null,
      requiredCalculationMoves: computeRequiredUserMoves(q),
      tacticalMotifs: q.tacticalMotifs ?? [],
      sourceType: q.sourceMetadata?.sourceType ?? null,
    });
  }
}

const boardGroups = new Map();
const moveGroups = new Map();
const patternGroups = new Map();

for (const item of allQuestions) {
  if (!boardGroups.has(item.boardKey)) boardGroups.set(item.boardKey, []);
  boardGroups.get(item.boardKey).push(item);

  if (item.moveSig) {
    if (!moveGroups.has(item.moveSig)) moveGroups.set(item.moveSig, []);
    moveGroups.get(item.moveSig).push(item);
  }

  const pk = item.patternId ?? '(unassigned)';
  if (!patternGroups.has(pk)) patternGroups.set(pk, []);
  patternGroups.get(pk).push(item);
}

const symmetricBoardDuplicates = [];
for (const [key, items] of boardGroups) {
  if (items.length > 1) {
    symmetricBoardDuplicates.push({
      canonicalBoard: key,
      count: items.length,
      items: items.map((i) => `${i.lessonId}:${i.questionId}`),
    });
  }
}

const moveSignatureDuplicates = [];
for (const [sig, items] of moveGroups) {
  if (items.length > 1) {
    moveSignatureDuplicates.push({
      moveSignature: sig,
      count: items.length,
      items: items.map((i) => `${i.lessonId}:${i.questionId}`),
    });
  }
}

const patternSummary = [];
for (const [patternId, items] of patternGroups) {
  patternSummary.push({
    patternId,
    count: items.length,
    uniqueLessons: new Set(items.map((i) => i.lessonId)).size,
    items: items.map((i) => `${i.lessonId}:${i.questionId}`),
  });
}
patternSummary.sort((a, b) => b.count - a.count);

const byRequiredMoves = {};
for (const item of allQuestions) {
  const k = String(item.requiredCalculationMoves);
  byRequiredMoves[k] = (byRequiredMoves[k] ?? 0) + 1;
}

const assignedPatterns = new Set(
  allQuestions.map((q) => q.patternId).filter((p) => p !== null),
);

const report = {
  generatedAt: new Date().toISOString(),
  totalLessons: files.length,
  totalQuestions: allQuestions.length,
  assignedPatternCount: assignedPatterns.size,
  unassignedPatternQuestions: allQuestions.filter((q) => !q.patternId).length,
  symmetricBoardDuplicateClusterCount: symmetricBoardDuplicates.length,
  symmetricBoardDuplicateExcessCount: symmetricBoardDuplicates.reduce(
    (acc, g) => acc + (g.count - 1),
    0,
  ),
  moveSignatureDuplicateClusterCount: moveSignatureDuplicates.length,
  moveSignatureDuplicateExcessCount: moveSignatureDuplicates.reduce(
    (acc, g) => acc + (g.count - 1),
    0,
  ),
  byRequiredUserMoves: byRequiredMoves,
  symmetricBoardDuplicates,
  moveSignatureDuplicates,
  patternSummary,
};

mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');

console.log(
  `重複監査完了: レッスン=${report.totalLessons}, 全問題=${report.totalQuestions}, ` +
    `独立patternId=${report.assignedPatternCount}, 未付与=${report.unassignedPatternQuestions}, ` +
    `対称盤面重複=${report.symmetricBoardDuplicateClusterCount}クラスタ(超過${report.symmetricBoardDuplicateExcessCount}), ` +
    `手順重複=${report.moveSignatureDuplicateClusterCount}クラスタ(超過${report.moveSignatureDuplicateExcessCount})`,
);
console.log(`必要計算手数別: ${JSON.stringify(byRequiredMoves)}`);
console.log(`レポート保存先: ${outPath}`);
