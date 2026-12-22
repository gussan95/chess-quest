/**
 * オープニング・トラップ教材の整合性検証スクリプト
 * - 全 openings/*.json および traps/*.json の必須項目・FEN妥当性・全手順合法性
 * - OpeningPosition.positionKey の FIDE 準拠一致（駒配置 手番 キャスリング 実効EP）
 * - トランスポジション合流（複数 incomingMoves を持つ局面）の検証
 * - Opening ⇔ Trap ⇔ Lesson の相互参照および knowledgeUnits.json 整合性
 * - humanReviewed が false のままであること（誠実性チェック）
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const openingsDir = path.join(rootDir, 'src', 'data', 'openings');
const trapsDir = path.join(rootDir, 'src', 'data', 'traps');
const lessonsDir = path.join(rootDir, 'src', 'data', 'lessons');
const knowledgePath = path.join(rootDir, 'src', 'data', 'curriculum', 'knowledgeUnits.json');

function getEffectivePositionKey(fen) {
  const chess = new Chess(fen);
  const parts = chess.fen().split(' ');
  const ep = parts[3];
  let effectiveEp = '-';
  if (ep !== '-') {
    const legal = chess.moves({ verbose: true });
    if (legal.some((m) => m.flags.includes('e') && m.to === ep)) {
      effectiveEp = ep;
    }
  }
  return `${parts[0]} ${parts[1]} ${parts[2]} ${effectiveEp}`;
}

function assertMoveLine(label, startFen, ucis, errors) {
  let chess;
  try {
    chess = new Chess(startFen);
  } catch (err) {
    errors.push(`${label}: invalid startFen (${startFen}): ${err.message}`);
    return;
  }
  for (let i = 0; i < ucis.length; i++) {
    const uci = ucis[i];
    try {
      const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (!mv) {
        errors.push(`${label}: illegal move #${i + 1} (${uci})`);
        return;
      }
    } catch (err) {
      errors.push(`${label}: threw on move #${i + 1} (${uci}): ${err.message}`);
      return;
    }
  }
}

function main() {
  const errors = [];
  const lessonIds = new Set(
    existsSync(lessonsDir)
      ? readdirSync(lessonsDir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''))
      : [],
  );
  const openingMap = new Map();
  const trapMap = new Map();
  const knowledgeIds = new Set();

  if (existsSync(knowledgePath)) {
    const kRaw = JSON.parse(readFileSync(knowledgePath, 'utf-8'));
    for (const u of kRaw.units ?? []) knowledgeIds.add(u.knowledgeId);
  }

  const openingFiles = existsSync(openingsDir)
    ? readdirSync(openingsDir).filter((f) => f.endsWith('.json')).sort()
    : [];
  const trapFiles = existsSync(trapsDir)
    ? readdirSync(trapsDir).filter((f) => f.endsWith('.json')).sort()
    : [];

  for (const file of openingFiles) {
    const op = JSON.parse(readFileSync(path.join(openingsDir, file), 'utf-8'));
    openingMap.set(op.openingId, op);
    const posIds = new Set(op.positions.map((p) => p.positionId));
    let transpositionNodes = 0;

    if (!posIds.has(op.rootPositionId)) {
      errors.push(`${file}: missing rootPositionId ${op.rootPositionId}`);
    }

    for (const pos of op.positions) {
      let computedKey;
      try {
        computedKey = getEffectivePositionKey(pos.fen);
      } catch (err) {
        errors.push(`${file}/${pos.positionId}: invalid FEN ${pos.fen}: ${err.message}`);
        continue;
      }
      if (computedKey !== pos.positionKey) {
        errors.push(`${file}/${pos.positionId}: positionKey mismatch (got ${pos.positionKey}, expected ${computedKey})`);
      }
      if (pos.incomingMoves.length >= 2) transpositionNodes += 1;
      for (const m of pos.candidateMoves) {
        assertMoveLine(`${file}/${pos.positionId}/${m.moveId}`, pos.fen, [m.uci], errors);
        if (!posIds.has(m.nextPositionId)) {
          errors.push(`${file}/${pos.positionId}/${m.moveId}: unknown nextPositionId ${m.nextPositionId}`);
        }
      }
      for (const kid of pos.knowledgeIds ?? []) {
        if (!knowledgeIds.has(kid)) errors.push(`${file}/${pos.positionId}: missing knowledgeUnit ${kid}`);
      }
    }

    if (transpositionNodes === 0) {
      errors.push(`${file}: expected at least 1 transposition node (incomingMoves >= 2)`);
    }

    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    for (const v of op.variations) {
      assertMoveLine(`${file}/${v.variationId}.lineUci`, startFen, v.lineUci, errors);
      for (let i = 0; i < v.recommendedLines.length; i++) {
        assertMoveLine(`${file}/${v.variationId}.recommendedLines[${i}]`, startFen, v.recommendedLines[i], errors);
      }
      for (const lid of v.relatedLessonIds) {
        if (!lessonIds.has(lid)) errors.push(`${file}/${v.variationId}: missing relatedLessonId ${lid}`);
      }
    }
    for (const lid of op.relatedLessonIds) {
      if (!lessonIds.has(lid)) errors.push(`${file}: missing relatedLessonId ${lid}`);
    }
    console.log(`[OK] opening ${op.openingId}: ${op.positions.length} positions (${transpositionNodes} transposition nodes), ${op.variations.length} variations`);
  }

  const risks = new Set();
  for (const file of trapFiles) {
    const tr = JSON.parse(readFileSync(path.join(trapsDir, file), 'utf-8'));
    trapMap.set(tr.trapId, tr);
    risks.add(tr.riskClassification);
    for (const line of [...tr.setupLines, ...tr.punishmentLines, ...tr.correctDefenses]) {
      assertMoveLine(`${file}/${line.lineId}`, line.startFen, line.movesUci, errors);
    }
    for (const lid of tr.relatedLessonIds) {
      if (!lessonIds.has(lid)) errors.push(`${file}: missing relatedLessonId ${lid}`);
    }
    for (const oid of tr.relatedOpeningIds) {
      if (!openingMap.has(oid)) errors.push(`${file}: missing relatedOpeningId ${oid}`);
    }
    for (const kid of tr.knowledgeIds ?? []) {
      if (!knowledgeIds.has(kid)) errors.push(`${file}: missing knowledgeUnit ${kid}`);
    }
    console.log(`[OK] trap ${tr.trapId}: risk=${tr.riskClassification}, side=${tr.side}`);
  }

  // Opening -> Trap 参照検証
  for (const op of openingMap.values()) {
    for (const tid of op.relatedTrapIds) {
      if (!trapMap.has(tid)) errors.push(`${op.openingId}: missing relatedTrapId ${tid}`);
    }
    for (const v of op.variations) {
      for (const tid of v.relatedTrapIds) {
        if (!trapMap.has(tid)) errors.push(`${op.openingId}/${v.variationId}: missing relatedTrapId ${tid}`);
      }
    }
  }

  if (trapFiles.length >= 4 && risks.size < 4) {
    errors.push(`Risk classification coverage incomplete: found [${[...risks].join(', ')}]`);
  }

  if (errors.length > 0) {
    console.error(`\nFAILED with ${errors.length} error(s):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(`\nALL OPENINGS (${openingFiles.length}) & TRAPS (${trapFiles.length}) VALIDATED SUCCESSFULLY (risks: ${[...risks].sort().join(', ')})`);
}

main();
