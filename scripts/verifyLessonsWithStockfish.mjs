/**
 * 教材データ検証用 Stockfish 19 WASM CLI スクリプト（開発専用）
 * - 本番アプリには含まれません (devDependencies の stockfish のみ使用)
 * - questionPurpose に照合して、正解手の妥当性・別解・反証・相手最善応手・成立後評価を報告する
 *
 * 使い方:
 *   node scripts/verifyLessonsWithStockfish.mjs [--prefix tac-fork] [--depth 12] [--report docs/curriculum/stockfish-report.json]
 */
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const lessonsDir = path.join(rootDir, 'src', 'data', 'lessons');
const enginePath = path.join(rootDir, 'node_modules', 'stockfish', 'bin', 'stockfish-19-lite-single.js');

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
};
const prefixFilter = getArg('--prefix', 'tac-fork');
const depth = Number(getArg('--depth', '11'));
const reportPath = getArg('--report', '');

class StockfishRunner {
  constructor(binPath) {
    this.proc = spawn(process.execPath, [binPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.buffer = '';
    this.waiters = [];
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString();
      const lines = this.buffer.split(/\r?\n/);
      this.buffer = lines.pop() ?? '';
      for (const line of lines) {
        this.onLine(line);
      }
    });
    this.proc.stderr.on('data', (chunk) => {
      console.error('[Stockfish stderr]', chunk.toString());
    });
  }

  onLine(line) {
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i];
      if (w.match(line)) {
        this.waiters.splice(i, 1);
        w.resolve(line);
      } else if (w.collect) {
        w.lines.push(line);
      }
    }
  }

  send(cmd) {
    this.proc.stdin.write(`${cmd}\n`);
  }

  waitFor(match, collect = false, timeoutMs = 30000) {
    const lines = [];
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Stockfish timeout waiting for response`)), timeoutMs);
      this.waiters.push({
        match,
        collect,
        lines,
        resolve: (line) => {
          clearTimeout(timer);
          resolve({ line, lines });
        },
      });
    });
  }

  async init() {
    this.send('uci');
    await this.waitFor((l) => l === 'uciok');
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 32');
    this.send('isready');
    await this.waitFor((l) => l === 'readyok');
  }

  async analyze(fen, searchDepth = 11, multiPv = 3) {
    this.send('ucinewgame');
    this.send(`setoption name MultiPV value ${multiPv}`);
    this.send('isready');
    await this.waitFor((l) => l === 'readyok');
    this.send(`position fen ${fen}`);
    const p = this.waitFor((l) => l.startsWith('bestmove'), true, 45000);
    this.send(`go depth ${searchDepth}`);
    const { line: bestLine, lines } = await p;

    // 各 MultiPV の最新 depth 情報を抽出
    const byPv = new Map();
    for (const l of lines) {
      if (!l.startsWith('info ') || !l.includes(' pv ')) continue;
      const pvIdxMatch = l.match(/multipv (\d+)/);
      const pvIdx = pvIdxMatch ? Number(pvIdxMatch[1]) : 1;
      const depthMatch = l.match(/\bdepth (\d+)/);
      const scoreMatch = l.match(/score (cp|mate) (-?\d+)/);
      const pvMatch = l.match(/ pv (.+)$/);
      if (!scoreMatch || !pvMatch) continue;
      const d = depthMatch ? Number(depthMatch[1]) : 0;
      const kind = scoreMatch[1];
      const val = Number(scoreMatch[2]);
      const cpEquiv = kind === 'mate' ? (val > 0 ? 10000 - val * 10 : -10000 - val * 10) : val;
      const moves = pvMatch[1].trim().split(/\s+/);
      const prev = byPv.get(pvIdx);
      if (!prev || d >= prev.depth) {
        byPv.set(pvIdx, {
          rank: pvIdx,
          depth: d,
          scoreType: kind,
          scoreValue: val,
          cp: cpEquiv,
          move: moves[0],
          pv: moves,
        });
      }
    }

    const pvs = Array.from(byPv.values()).sort((a, b) => a.rank - b.rank);
    const bestMove = bestLine.split(/\s+/)[1] ?? null;
    return { bestMove, pvs };
  }

  close() {
    try {
      this.send('quit');
      this.proc.kill();
    } catch {
      // ignore
    }
  }
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function materialDiff(fen, side) {
  const c = new Chess(fen);
  let white = 0;
  let black = 0;
  for (const row of c.board()) {
    for (const sq of row) {
      if (!sq) continue;
      const v = PIECE_VALUES[sq.type] ?? 0;
      if (sq.color === 'w') white += v;
      else black += v;
    }
  }
  return side === 'w' ? white - black : black - white;
}

function applyUci(fen, uci) {
  const c = new Chess(fen);
  const res = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (!res) throw new Error(`Illegal move ${uci} on ${fen}`);
  return c.fen();
}

function formatScore(pv) {
  if (!pv) return 'n/a';
  return pv.scoreType === 'mate' ? `M${pv.scoreValue}` : `${pv.scoreValue}cp`;
}

async function main() {
  if (!existsSync(enginePath)) {
    console.error(`Stockfish engine not found at ${enginePath}`);
    process.exit(1);
  }

  const files = readdirSync(lessonsDir)
    .filter((f) => f.endsWith('.json'))
    .filter((f) => !prefixFilter || f.startsWith(prefixFilter))
    .sort();

  const runner = new StockfishRunner(enginePath);
  await runner.init();

  const report = {
    generatedAt: new Date().toISOString(),
    engine: 'stockfish-19-lite-single (WASM)',
    depth,
    lessons: [],
  };

  let warningCount = 0;
  let checkedQuestions = 0;

  for (const file of files) {
    const lesson = JSON.parse(readFileSync(path.join(lessonsDir, file), 'utf-8'));
    console.log(`\n=== ${lesson.lessonId} (${lesson.title}) ===`);
    const lessonReport = { lessonId: lesson.lessonId, title: lesson.title, questions: [] };

    for (const q of lesson.questions ?? []) {
      const purpose = q.questionPurpose ?? 'execute-tactic';
      let startFen = q.fen;
      if (q.initialOpponentMove) {
        startFen = applyUci(startFen, q.initialOpponentMove);
      }
      const side = startFen.split(/\s+/)[1];

      const candidateMoves =
        q.type === 'single-move'
          ? q.acceptedMoves
          : q.type === 'sequence'
            ? q.solutionLines.map((n) => n.move)
            : q.type === 'predict' && q.answerMode === 'move'
              ? q.acceptedMoves ?? []
              : [];

      if (candidateMoves.length === 0) {
        lessonReport.questions.push({
          questionId: q.questionId,
          type: q.type,
          purpose,
          skipped: true,
          note: '選択式または非着手問題のためエンジン評価対象外（ルール検証・AI/人間レビュー対象）',
        });
        console.log(`  [SKIP] ${q.questionId} (${q.type}, ${purpose})`);
        continue;
      }

      // 非手番側のキングが既にチェックされている不正局面を事前検出（Stockfishクラッシュ防止）
      const startParts = startFen.split(/\s+/);
      const flippedParts = [...startParts];
      flippedParts[1] = startParts[1] === 'w' ? 'b' : 'w';
      let oppInCheckAlready = false;
      try {
        const oppCheckChess = new Chess(flippedParts.join(' '));
        oppInCheckAlready = oppCheckChess.inCheck();
      } catch {
        // chess.jsが例外を投げた場合は既にチェック状態の不正局面
        oppInCheckAlready = true;
      }
      if (oppInCheckAlready) {
        warningCount += 1;
        console.log(`  [ERROR] ${q.questionId} 不正局面: 非手番側のキングが既にチェック状態です (${startFen})`);
        lessonReport.questions.push({
          questionId: q.questionId,
          type: q.type,
          purpose,
          error: '非手番側のキングが既にチェック状態です',
        });
        continue;
      }

      checkedQuestions += 1;
      const analysis = await runner.analyze(startFen, depth, 3);
      const bestPv = analysis.pvs[0];
      const topMoveInAccepted = candidateMoves.includes(analysis.bestMove);

      // 正解手を指した後の評価と相手最善応手
      const primaryMove = candidateMoves[0];
      let afterFen;
      try {
        afterFen = applyUci(startFen, primaryMove);
      } catch (err) {
        warningCount += 1;
        console.log(`  [ERROR] ${q.questionId} 非合法正解手: ${err.message}`);
        lessonReport.questions.push({
          questionId: q.questionId,
          type: q.type,
          purpose,
          error: err.message,
        });
        continue;
      }
      const chessAfter = new Chess(afterFen);
      let afterEval = null;
      let acceptedCpFromMover = bestPv?.cp ?? 0;

      if (chessAfter.isCheckmate()) {
        acceptedCpFromMover = 9999;
      } else {
        const afterRes = await runner.analyze(afterFen, Math.max(8, depth - 2), 2);
        afterEval = afterRes;
        // 相手番のスコアを反転して着手側視点に
        if (afterRes.pvs[0]) {
          acceptedCpFromMover = -afterRes.pvs[0].cp;
        }
      }

      const bestCp = bestPv?.cp ?? 0;
      const evalDrop = bestCp - acceptedCpFromMover;
      const matBefore = materialDiff(startFen, side);
      const pvEndFen = afterEval?.pvs[0]?.pv?.length
        ? (() => {
            let f = afterFen;
            try {
              for (const mv of afterEval.pvs[0].pv.slice(0, 4)) {
                f = applyUci(f, mv);
              }
            } catch {
              // ignore
            }
            return f;
          })()
        : afterFen;
      const matAfterPv = materialDiff(pvEndFen, side);

      const altWarnings = [];
      const evalWarnings = [];

      // 目的別チェック
      const matchPv = analysis.pvs.find((p) => candidateMoves.includes(p.move));
      if (!topMoveInAccepted && bestPv) {
        if (purpose === 'find-best-move' || purpose === 'execute-tactic') {
          if (evalDrop > 120) {
            evalWarnings.push(
              `正解手 ${primaryMove} (${acceptedCpFromMover}cp) が最善手 ${analysis.bestMove} (${formatScore(bestPv)}) より ${evalDrop}cp 劣る可能性`,
            );
          } else if (bestPv.cp >= acceptedCpFromMover - 30 && analysis.bestMove !== primaryMove) {
            altWarnings.push(
              `同等の別解候補: ${analysis.bestMove} (${formatScore(bestPv)}) — 正解手 ${primaryMove} (${acceptedCpFromMover}cp)`,
            );
          }
        }
      }

      // 明確な不利チェック（防御・被害最小化以外）
      if (
        (purpose === 'execute-tactic' || purpose === 'find-best-move') &&
        acceptedCpFromMover < -180 &&
        matAfterPv < matBefore
      ) {
        evalWarnings.push(
          `着手後評価が不利 (${acceptedCpFromMover}cp) かつ駒損 (${matBefore} -> ${matAfterPv}) の可能性`,
        );
      }

      // Type B 相手応手の整合確認
      let sequenceReplyNote = '';
      if (q.type === 'sequence' && q.solutionLines[0]?.replies?.length) {
        const expectedReply = q.solutionLines[0].replies[0].move;
        const sfReply = afterEval?.bestMove;
        sequenceReplyNote =
          sfReply && sfReply !== expectedReply
            ? `相手応手参考: script=${expectedReply}, SF=${sfReply}`
            : `相手応手一致: ${expectedReply}`;
      }

      const hasWarn = evalWarnings.length > 0;
      if (hasWarn) warningCount += 1;

      const statusIcon = hasWarn ? '[WARN]' : altWarnings.length > 0 ? '[INFO]' : '[OK]';
      console.log(
        `  ${statusIcon} ${q.questionId} (${purpose}) accepted=[${candidateMoves.join(',')}] sfBest=${analysis.bestMove}(${formatScore(bestPv)}) accEval=${acceptedCpFromMover}cp drop=${evalDrop}cp mat=${matBefore}->${matAfterPv} ${matchPv ? `pvRank=${matchPv.rank}` : 'pvRank>3'} ${sequenceReplyNote}`,
      );
      for (const w of evalWarnings) console.log(`         ! ${w}`);
      for (const a of altWarnings) console.log(`         * ${a}`);

      lessonReport.questions.push({
        questionId: q.questionId,
        type: q.type,
        purpose,
        acceptedMoves: candidateMoves,
        sfBestMove: analysis.bestMove,
        sfBestScore: formatScore(bestPv),
        acceptedEvalCp: acceptedCpFromMover,
        evalDropCp: evalDrop,
        materialBefore: matBefore,
        materialAfterPv: matAfterPv,
        topMoveInAccepted,
        pvs: analysis.pvs.map((p) => ({ rank: p.rank, move: p.move, score: formatScore(p), pv: p.pv.slice(0, 6) })),
        warnings: evalWarnings,
        altNotes: altWarnings,
        sequenceReplyNote,
      });
    }

    report.lessons.push(lessonReport);
  }

  runner.close();

  console.log(`\n完了: 検証問題数=${checkedQuestions}, 要確認警告=${warningCount}`);
  if (reportPath) {
    const abs = path.isAbsolute(reportPath) ? reportPath : path.join(rootDir, reportPath);
    writeFileSync(abs, JSON.stringify(report, null, 2), 'utf-8');
    console.log(`レポート保存先: ${abs}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
