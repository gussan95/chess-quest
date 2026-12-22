/**
 * 教材データ検証用 Stockfish 19 WASM CLI スクリプト（開発専用）
 * - 本番アプリには含まれません (devDependencies の stockfish のみ使用)
 * - questionPurpose / lessonKind / stepPhase に照合して以下を厳格検証する:
 *   1. 登録正解手の個別評価 (searchmoves) — choose-reasonable 内の悪手混入や最善手との乖離検出
 *   2. 直接駒獲得ショートカット検出 (SIMPLER_DIRECT_CAPTURE) — 価値3点以上の合法キャプチャーを個別検証
 *   3. 未登録の同等別解・チェック手・終盤飽和検出 (UNACCEPTED_EQUIVALENT_MOVE / ENDGAME_SATURATION_ALTERNATIVE)
 *   4. 事前大優勢チェック (ALREADY_WINNING_WITHOUT_TACTIC)
 *   5. Type B (sequence) の相手応手妥当性 (IRRATIONAL_OPPONENT_REPLY) および2手目以降の再帰検証
 *
 * 使い方:
 *   node scripts/verifyLessonsWithStockfish.mjs [--prefix tac-fork,tac-pin | --all] [--depth 12] [--multipv 5] [--report path] [--no-strict]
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
const hasFlag = (flag) => args.includes(flag);

const verifyAll = hasFlag('--all');
const prefixArg = verifyAll ? '' : getArg('--prefix', 'tac-fork');
const prefixes = prefixArg
  ? prefixArg.split(',').map((s) => s.trim()).filter(Boolean)
  : [];
const depth = Number(getArg('--depth', '12'));
const multiPv = Number(getArg('--multipv', '5'));
const reportPath = getArg('--report', '');
const strict = !hasFlag('--no-strict');

function computeSequenceStats(nodes, currentMoves = 1) {
  let minUserMoves = Infinity;
  let maxUserMoves = 0;
  let multiBranchNodeCount = 0;
  let totalReplies = 0;

  for (const node of nodes ?? []) {
    const replies = node.replies ?? [];
    if (replies.length === 0) {
      minUserMoves = Math.min(minUserMoves, currentMoves);
      maxUserMoves = Math.max(maxUserMoves, currentMoves);
      continue;
    }
    if (replies.length >= 2) {
      multiBranchNodeCount += 1;
    }
    totalReplies += replies.length;
    for (const r of replies) {
      if (r.next && r.next.length > 0) {
        const sub = computeSequenceStats(r.next, currentMoves + 1);
        minUserMoves = Math.min(minUserMoves, sub.minUserMoves);
        maxUserMoves = Math.max(maxUserMoves, sub.maxUserMoves);
        multiBranchNodeCount += sub.multiBranchNodeCount;
        totalReplies += sub.totalReplies;
      } else {
        minUserMoves = Math.min(minUserMoves, currentMoves);
        maxUserMoves = Math.max(maxUserMoves, currentMoves);
      }
    }
  }

  return {
    minUserMoves: minUserMoves === Infinity ? 1 : minUserMoves,
    maxUserMoves: maxUserMoves || 1,
    multiBranchNodeCount,
    totalReplies,
  };
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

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

  waitFor(match, collect = false, timeoutMs = 45000) {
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

  async evaluatePosition(fen, searchDepth = 12, mpv = 5, searchMoves = null) {
    if (searchMoves && searchMoves.length === 0) {
      return { bestMove: null, pvs: [] };
    }
    this.send('ucinewgame');
    this.send(`setoption name MultiPV value ${Math.max(1, mpv)}`);
    this.send('isready');
    await this.waitFor((l) => l === 'readyok');
    this.send(`position fen ${fen}`);
    const p = this.waitFor((l) => l.startsWith('bestmove'), true, 60000);
    const smClause = searchMoves ? ` searchmoves ${searchMoves.join(' ')}` : '';
    this.send(`go depth ${searchDepth}${smClause}`);
    const { line: bestLine, lines } = await p;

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

function isWinningScore(pv) {
  if (!pv) return false;
  return pv.scoreType === 'mate' ? pv.scoreValue > 0 : pv.cp >= 400;
}

function isMateForMover(pv) {
  return Boolean(pv && pv.scoreType === 'mate' && pv.scoreValue > 0);
}

function formatScore(pv) {
  if (!pv) return 'n/a';
  return pv.scoreType === 'mate' ? `M${pv.scoreValue}` : `${pv.scoreValue}cp`;
}

function applyUci(fen, uci) {
  const c = new Chess(fen);
  const res = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (!res) throw new Error(`Illegal move ${uci} on ${fen}`);
  return { fenAfter: c.fen(), moveObj: res };
}

function pieceCountOf(fen) {
  const c = new Chess(fen);
  return c.board().flat().filter(Boolean).length;
}

function capturedValueOf(fen, uci) {
  const c = new Chess(fen);
  const target = c.get(uci.slice(2, 4));
  if (!target) return 0;
  return PIECE_VALUES[target.type] ?? 0;
}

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

function isOpponentAlreadyInCheck(fen) {
  const parts = fen.trim().split(/\s+/);
  if (parts.length !== 6) return false;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  try {
    const c = new Chess(parts.join(' '));
    return c.inCheck();
  } catch {
    return true;
  }
}

/**
 * 単純化基礎練習かどうか判定する。
 * - standard レッスンかつ execute-tactic かつ stepPhase === 'guided' かつ駒数 <= 5
 */
function isSimplifiedGuidedDrill(lesson, q, fen) {
  return (
    lesson.lessonKind === 'standard' &&
    (q.questionPurpose ?? 'execute-tactic') === 'execute-tactic' &&
    q.stepPhase === 'guided' &&
    pieceCountOf(fen) <= 5
  );
}

/**
 * K+N vs K のような理論引き分けの 4 駒基礎ドリル（直接駒取りなし・最善手と実質差なし）かどうか
 */
function isTheoreticalDrawBasicDrill(fen) {
  const c = new Chess(fen);
  const pieces = c.board().flat().filter(Boolean);
  if (pieces.length > 5) return false;
  const nonKing = pieces.filter((p) => p.type !== 'k').map((p) => `${p.color}${p.type}`).sort().join(',');
  // 例: 黒にナイトのみ・白にルークあり (bn,wr) は黒側が理論上引き分けではなく互角近く
  return nonKing === 'bn,wr' || nonKing === 'wn,br' || nonKing === 'bn,wb' || nonKing === 'wn,bb';
}

/**
 * 1局面に対するプレイヤー候補手集合の包括検証
 */
async function auditMovePosition({
  runner,
  lesson,
  q,
  fen,
  acceptedMoves,
  contextLabel,
  searchDepth,
  mpv,
  isFollowup = false,
}) {
  const warnings = [];
  const infos = [];
  const chess = new Chess(fen);
  const pieceCount = pieceCountOf(fen);
  const purpose = q.questionPurpose ?? 'execute-tactic';
  const isStrictDecision =
    lesson.lessonKind === 'mastery_assessment' ||
    purpose === 'find-best-move' ||
    purpose === 'choose-reasonable' ||
    purpose === 'understand-threat' ||
    q.stepPhase === 'practical' ||
    q.stepPhase === 'mastery';
  const isGuidedDrill = !isFollowup && isSimplifiedGuidedDrill(lesson, q, fen);

  // 1. 全体 MultiPV 評価
  const mainAnalysis = await runner.evaluatePosition(fen, searchDepth, mpv);
  const bestPv = mainAnalysis.pvs[0];
  if (!bestPv) {
    return {
      warnings: [{ code: 'NO_ENGINE_OUTPUT', message: `${contextLabel}: Stockfish が評価値を返しませんでした` }],
      infos,
      mainAnalysis,
      acceptedPvs: [],
      directCaptureNotes: [],
    };
  }

  // 2. 登録正解手の個別評価 (searchmoves)
  const acceptedRes = await runner.evaluatePosition(
    fen,
    searchDepth,
    Math.max(1, acceptedMoves.length),
    acceptedMoves,
  );
  const acceptedMap = new Map(acceptedRes.pvs.map((p) => [p.move, p]));
  const mainBestInAccepted = acceptedMoves.includes(bestPv.move);
  const mainMatchedAcceptedPv = mainAnalysis.pvs.find((p) => acceptedMoves.includes(p.move));
  // mainAnalysis の上位一致手を優先し、searchmoves 直後のトランスポジション揺らぎによる同一手自己比較を防ぐ
  const topAcceptedPv = mainBestInAccepted
    ? bestPv
    : (mainMatchedAcceptedPv ?? acceptedRes.pvs[0]);

  if (!topAcceptedPv) {
    return {
      warnings: [{ code: 'ACCEPTED_MOVE_EVAL_FAILED', message: `${contextLabel}: 正解手を評価できませんでした` }],
      infos,
      mainAnalysis,
      acceptedPvs: [],
      directCaptureNotes: [],
    };
  }

  // 2a. choose-reasonable 内の悪手混入チェック
  if (purpose === 'choose-reasonable') {
    for (const mv of acceptedMoves) {
      const pv = acceptedMap.get(mv);
      if (!pv) continue;
      const dropFromBest = bestPv.cp - pv.cp;
      if (dropFromBest > 220 || (bestPv.cp > -50 && pv.cp < -200)) {
        warnings.push({
          code: 'BLUNDER_IN_ACCEPTED_MOVES',
          message: `${contextLabel}: 登録正解手 ${mv} (${formatScore(pv)}) が最善手 ${bestPv.move} (${formatScore(bestPv)}) より ${dropFromBest}cp 劣る悪手の可能性`,
        });
      }
    }
  }

  // 2b. 最良の正解手が最善手より劣っていないか
  const bestDrop = mainBestInAccepted ? 0 : bestPv.cp - topAcceptedPv.cp;
  const acceptedBestIsMate = isMateForMover(topAcceptedPv);
  if (!mainBestInAccepted && isMateForMover(bestPv) && !acceptedBestIsMate) {
    warnings.push({
      code: 'MISSED_FORCED_MATE',
      message: `${contextLabel}: 強制メイト ${bestPv.move} (${formatScore(bestPv)}) を逃しています（正解 ${topAcceptedPv.move} ${formatScore(topAcceptedPv)}）`,
    });
  } else if (!mainBestInAccepted && bestDrop > 80 && !isGuidedDrill) {
    warnings.push({
      code: 'SUBOPTIMAL_ACCEPTED_MOVE',
      message: `${contextLabel}: 最良正解手 ${topAcceptedPv.move} (${formatScore(topAcceptedPv)}) が SF 最善手 ${bestPv.move} (${formatScore(bestPv)}) より ${bestDrop}cp 劣ります`,
    });
  } else if (!mainBestInAccepted && bestDrop > 60 && isGuidedDrill) {
    warnings.push({
      code: 'SUBOPTIMAL_ACCEPTED_MOVE',
      message: `${contextLabel}: 基礎問題でも正解手 ${topAcceptedPv.move} (${formatScore(topAcceptedPv)}) が ${bestPv.move} (${formatScore(bestPv)}) より ${bestDrop}cp 劣ります`,
    });
  }

  // 3. 直接駒獲得ショートカット検出 (SIMPLER_DIRECT_CAPTURE)
  const legalVerbose = chess.moves({ verbose: true });
  const maxAcceptedCapturedVal = Math.max(...acceptedMoves.map((m) => capturedValueOf(fen, m)));
  const highValueCaptures = Array.from(
    new Set(
      legalVerbose
        .filter((m) => m.captured && (PIECE_VALUES[m.captured] ?? 0) >= 3)
        .map((m) => `${m.from}${m.to}${m.promotion ?? ''}`),
    ),
  ).filter((uci) => !acceptedMoves.includes(uci));

  const directCaptureNotes = [];
  for (const capUci of highValueCaptures) {
    const capVal = capturedValueOf(fen, capUci);
    // 登録正解より価値の低い駒取りは通常ショートカットではない（ただし同等以上評価なら要確認）
    const capRes = await runner.evaluatePosition(fen, Math.max(10, searchDepth - 1), 1, [capUci]);
    const capPv = capRes.pvs[0];
    if (!capPv) continue;
    const diffVsAcc = topAcceptedPv.cp - capPv.cp;
    const isSimpler = capVal > maxAcceptedCapturedVal;
    const comparable =
      diffVsAcc <= 120 ||
      (isWinningScore(topAcceptedPv) && isWinningScore(capPv)) ||
      isMateForMover(capPv);

    directCaptureNotes.push(`${capUci}(${formatScore(capPv)},val=${capVal})`);
    if (isSimpler && comparable) {
      warnings.push({
        code: 'SIMPLER_DIRECT_CAPTURE',
        message: `${contextLabel}: より単純な直接駒取り ${capUci} (${formatScore(capPv)}, 価値${capVal}) が未登録のまま同等以上です（登録正解 ${topAcceptedPv.move}: ${formatScore(topAcceptedPv)}）`,
      });
    }
  }

  // 4. 未登録の合法チェック手の個別検証
  const unacceptedChecks = Array.from(
    new Set(
      legalVerbose
        .filter((m) => (m.san.includes('+') || m.san.includes('#')) && !acceptedMoves.includes(`${m.from}${m.to}${m.promotion ?? ''}`))
        .map((m) => `${m.from}${m.to}${m.promotion ?? ''}`),
    ),
  );
  // チェック手が多い場合でも上位MultiPVに含まれないものは個別にざっと評価（最大6手）
  for (const chkUci of unacceptedChecks.slice(0, 8)) {
    if (mainAnalysis.pvs.some((p) => p.move === chkUci)) continue;
    const chkRes = await runner.evaluatePosition(fen, Math.max(9, searchDepth - 3), 1, [chkUci]);
    const chkPv = chkRes.pvs[0];
    if (!chkPv) continue;
    const isBetterOrEqual =
      isMateForMover(chkPv) ||
      (isStrictDecision && chkPv.cp >= topAcceptedPv.cp - 80) ||
      (!isStrictDecision && chkPv.cp > topAcceptedPv.cp + 60);
    if (isBetterOrEqual && !(isGuidedDrill && isTheoreticalDrawBasicDrill(fen) && Math.abs(chkPv.cp) <= 20)) {
      warnings.push({
        code: 'UNACCEPTED_CHECK_ALTERNATIVE',
        message: `${contextLabel}: 未登録のチェック手 ${chkUci} (${formatScore(chkPv)}) が有力です（正解 ${topAcceptedPv.move}: ${formatScore(topAcceptedPv)}）`,
      });
    }
  }

  // 5. 未登録の同等別解・終盤飽和チェック（MultiPV=5）
  const unacceptedPvs = mainAnalysis.pvs.filter((p) => !acceptedMoves.includes(p.move));
  const isEndgameDrawBasic = isGuidedDrill && isTheoreticalDrawBasicDrill(fen);

  if (isEndgameDrawBasic) {
    // 理論引き分け4駒基礎（K+R vs K+N など）は0cp横並びのみ注記して許容
    if (unacceptedPvs.some((p) => p.cp > topAcceptedPv.cp + 60)) {
      warnings.push({
        code: 'UNACCEPTED_EQUIVALENT_MOVE',
        message: `${contextLabel}: 4駒基礎で未登録の優越手があります`,
      });
    } else if (unacceptedPvs.length > 0) {
      infos.push(`4駒理論引き分け基礎（${topAcceptedPv.move}=${formatScore(topAcceptedPv)}）の横並び評価を許容`);
    }
  } else if (isGuidedDrill) {
    for (const p of unacceptedPvs) {
      if (p.cp > topAcceptedPv.cp + 60 || isMateForMover(p)) {
        warnings.push({
          code: 'UNACCEPTED_EQUIVALENT_MOVE',
          message: `${contextLabel}: 未登録手 ${p.move} (${formatScore(p)}) が正解 ${topAcceptedPv.move} (${formatScore(topAcceptedPv)}) を上回っています`,
        });
      }
    }
  } else if (isStrictDecision && purpose === 'choose-reasonable') {
    for (const p of unacceptedPvs) {
      if (bestPv.cp - p.cp <= 60 || (isMateForMover(bestPv) && isMateForMover(p))) {
        warnings.push({
          code: 'UNACCEPTED_EQUIVALENT_MOVE',
          message: `${contextLabel}: choose-reasonable で最善同等手 ${p.move} (${formatScore(p)}) が未登録です（最善 ${bestPv.move}: ${formatScore(bestPv)}）`,
        });
      }
    }
  } else if (isStrictDecision) {
    for (const p of unacceptedPvs) {
      const closeEnough = p.cp >= topAcceptedPv.cp - 80;
      const bothWinningEndgame = pieceCount <= 8 && isWinningScore(topAcceptedPv) && isWinningScore(p);
      const bothMate = isMateForMover(topAcceptedPv) && isMateForMover(p);
      if (closeEnough || bothWinningEndgame || bothMate) {
        const code = bothWinningEndgame ? 'ENDGAME_SATURATION_ALTERNATIVE' : 'UNACCEPTED_EQUIVALENT_MOVE';
        warnings.push({
          code,
          message: `${contextLabel}: 未登録の同等・勝勢別解 ${p.move} (${formatScore(p)}) があります（正解 ${topAcceptedPv.move}: ${formatScore(topAcceptedPv)}）`,
        });
      }
    }
  } else {
    // standard レッスンの execute-tactic
    for (const p of unacceptedPvs) {
      if (p.cp > topAcceptedPv.cp + 60 || (isMateForMover(p) && !isMateForMover(topAcceptedPv))) {
        warnings.push({
          code: 'UNACCEPTED_EQUIVALENT_MOVE',
          message: `${contextLabel}: 未登録手 ${p.move} (${formatScore(p)}) が正解 ${topAcceptedPv.move} (${formatScore(topAcceptedPv)}) を上回っています`,
        });
      }
    }
    // 事前大優勢チェック（無関係な手でも +400cp 以上の勝勢なら戦術不要の偏った局面）
    if (pieceCount > 6 && unacceptedPvs.length >= 2) {
      const allAlternativesAlreadyWinning = unacceptedPvs.slice(0, 3).every((p) => p.cp >= 400);
      if (allAlternativesAlreadyWinning) {
        warnings.push({
          code: 'ALREADY_WINNING_WITHOUT_TACTIC',
          message: `${contextLabel}: 戦術以外の候補手もすべて +400cp 以上の事前大優勢です（${unacceptedPvs.slice(0, 3).map((p) => `${p.move}:${formatScore(p)}`).join(', ')}）`,
        });
      }
    }
  }

  return {
    warnings,
    infos,
    mainAnalysis,
    acceptedPvs: acceptedRes.pvs,
    directCaptureNotes,
  };
}

/**
 * Type B (sequence) の相手応手妥当性・2手目以降の再帰検証
 */
async function auditSequenceBranch({
  runner,
  lesson,
  q,
  nodes,
  currentFen,
  pathPrefix,
  searchDepth,
  mpv,
  warnings,
  infos,
  branchResults = [],
  isRoot = true,
}) {
  const playerMoves = nodes.map((n) => n.move);
  const res = await auditMovePosition({
    runner,
    lesson,
    q,
    fen: currentFen,
    acceptedMoves: playerMoves,
    contextLabel: pathPrefix,
    searchDepth: isRoot ? searchDepth : Math.max(10, searchDepth - 1),
    mpv,
    isFollowup: !isRoot,
  });
  warnings.push(...res.warnings);
  infos.push(...res.infos);

  for (const node of nodes) {
    if (!node.replies || node.replies.length === 0) continue;
    let afterPlayer;
    try {
      afterPlayer = applyUci(currentFen, node.move).fenAfter;
    } catch (err) {
      warnings.push({ code: 'ILLEGAL_SEQUENCE_MOVE', message: `${pathPrefix}->${node.move}: ${err.message}` });
      continue;
    }

    const oppAnalysis = await runner.evaluatePosition(afterPlayer, Math.max(10, searchDepth - 1), 3);
    const oppBest = oppAnalysis.pvs[0];

    for (const reply of node.replies) {
      if (oppBest && oppBest.move === reply.move) {
        branchResults.push({
          at: `${pathPrefix}->${node.move}`,
          reply: reply.move,
          score: formatScore(oppBest),
          bestReply: oppBest.move,
          bestScore: formatScore(oppBest),
          dropCp: 0,
          ok: true,
        });
        infos.push(`応手妥当: ${reply.move} (最善一致)`);
      } else {
        const oppRes = await runner.evaluatePosition(afterPlayer, Math.max(10, searchDepth - 1), 1, [reply.move]);
        const oppExp = oppRes.pvs[0];
        if (oppBest && oppExp) {
          const repDrop = oppBest.cp - oppExp.cp;
          const ok = !(repDrop > 120 && !(isMateForMover(oppBest) && isMateForMover(oppExp)));
          branchResults.push({
            at: `${pathPrefix}->${node.move}`,
            reply: reply.move,
            score: formatScore(oppExp),
            bestReply: oppBest.move,
            bestScore: formatScore(oppBest),
            dropCp: repDrop,
            ok,
          });
          if (!ok) {
            warnings.push({
              code: 'IRRATIONAL_OPPONENT_REPLY',
              message: `${pathPrefix}->${node.move} に対する相手応手 ${reply.move} (${formatScore(oppExp)}) が最善応手 ${oppBest.move} (${formatScore(oppBest)}) より ${repDrop}cp 劣ります`,
            });
          } else {
            infos.push(`応手妥当: ${reply.move} (drop=${repDrop}cp vs ${oppBest.move})`);
          }
        }
      }

      if (reply.next && reply.next.length > 0) {
        let afterReply;
        try {
          afterReply = applyUci(afterPlayer, reply.move).fenAfter;
        } catch (err) {
          warnings.push({ code: 'ILLEGAL_SEQUENCE_REPLY', message: `${pathPrefix}->${node.move}->${reply.move}: ${err.message}` });
          continue;
        }
        await auditSequenceBranch({
          runner,
          lesson,
          q,
          nodes: reply.next,
          currentFen: afterReply,
          pathPrefix: `${pathPrefix}->${node.move}->${reply.move}`,
          searchDepth,
          mpv,
          warnings,
          infos,
          branchResults,
          isRoot: false,
        });
      }
    }
  }
}

async function main() {
  if (!existsSync(enginePath)) {
    console.error(`Stockfish engine not found at ${enginePath}`);
    process.exit(1);
  }

  const files = readdirSync(lessonsDir)
    .filter((f) => f.endsWith('.json'))
    .filter((f) => prefixes.length === 0 || prefixes.some((p) => f.startsWith(p)))
    .sort();

  const runner = new StockfishRunner(enginePath);
  await runner.init();

  const report = {
    generatedAt: new Date().toISOString(),
    engine: 'stockfish-19-lite-single (WASM)',
    baseDepth: depth,
    multiPv,
    summary: {
      lessonCount: files.length,
      totalQuestions: 0,
      checkedQuestions: 0,
      skippedQuestions: 0,
      totalWarnings: 0,
      multiBranchQuestions: 0,
      verifiedReplyEdges: 0,
      failedReplyEdges: 0,
      byDifficulty: {},
      byCourse: {},
      byUserMoveCount: {},
    },
    lessons: [],
  };

  let totalWarnings = 0;
  let checkedQuestions = 0;

  for (const file of files) {
    const lesson = JSON.parse(readFileSync(path.join(lessonsDir, file), 'utf-8'));
    const lv = lesson.difficultyLevel ?? 1;
    const courseId = lesson.courseId ?? 'unknown';
    console.log(`\n=== ${lesson.lessonId} (${lesson.title}) [${lesson.lessonKind ?? 'standard'}, Lv.${lv}] ===`);
    const lessonReport = {
      lessonId: lesson.lessonId,
      courseId,
      difficultyLevel: lv,
      title: lesson.title,
      questionCount: (lesson.questions ?? []).length,
      questions: [],
    };
    report.summary.byCourse[courseId] = (report.summary.byCourse[courseId] ?? 0) + lessonReport.questionCount;
    report.summary.byDifficulty[`Lv.${lv}`] = (report.summary.byDifficulty[`Lv.${lv}`] ?? 0) + lessonReport.questionCount;
    report.summary.totalQuestions += lessonReport.questionCount;

    for (const q of lesson.questions ?? []) {
      const purpose = q.questionPurpose ?? 'execute-tactic';
      let startFen = q.fen;
      if (q.initialOpponentMove) {
        startFen = applyUci(startFen, q.initialOpponentMove).fenAfter;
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
        report.summary.skippedQuestions += 1;
        lessonReport.questions.push({
          questionId: q.questionId,
          type: q.type,
          purpose,
          skipped: true,
          note: '選択式または非着手問題のためエンジン評価対象外',
        });
        console.log(`  [SKIP] ${q.questionId} (${q.type}, ${purpose})`);
        continue;
      }

      if (isOpponentAlreadyInCheck(startFen)) {
        totalWarnings += 1;
        console.log(`  [ERROR] ${q.questionId} 非手番側キングが既にチェック状態です`);
        lessonReport.questions.push({
          questionId: q.questionId,
          type: q.type,
          purpose,
          warnings: [{ code: 'OPPONENT_KING_ALREADY_IN_CHECK', message: '非手番側キングが既にチェック状態です' }],
        });
        continue;
      }

      const seqStats = q.type === 'sequence' ? computeSequenceStats(q.solutionLines) : null;
      const userMovesCount = seqStats ? seqStats.maxUserMoves : 1;
      report.summary.byUserMoveCount[`${userMovesCount}`] =
        (report.summary.byUserMoveCount[`${userMovesCount}`] ?? 0) + 1;
      if (seqStats && seqStats.multiBranchNodeCount > 0) {
        report.summary.multiBranchQuestions += 1;
      }

      // 難易度・手数連動の探索深度自動強化（Lv.4: d=14, Lv.5/5手以上: d=15）
      const effectiveDepth =
        lv >= 5 || userMovesCount >= 5
          ? Math.max(depth, 15)
          : lv >= 4 || userMovesCount >= 3
            ? Math.max(depth, 14)
            : depth;

      checkedQuestions += 1;
      report.summary.checkedQuestions += 1;
      const matBefore = materialDiff(startFen, side);
      const qWarnings = [];
      const qInfos = [];
      const qBranches = [];

      if (q.type === 'sequence') {
        await auditSequenceBranch({
          runner,
          lesson,
          q,
          nodes: q.solutionLines,
          currentFen: startFen,
          pathPrefix: q.questionId,
          searchDepth: effectiveDepth,
          mpv: multiPv,
          warnings: qWarnings,
          infos: qInfos,
          branchResults: qBranches,
          isRoot: true,
        });
        report.summary.verifiedReplyEdges += qBranches.length;
        report.summary.failedReplyEdges += qBranches.filter((b) => !b.ok).length;
      } else {
        const res = await auditMovePosition({
          runner,
          lesson,
          q,
          fen: startFen,
          acceptedMoves: candidateMoves,
          contextLabel: q.questionId,
          searchDepth: effectiveDepth,
          mpv: multiPv,
          isFollowup: false,
        });
        qWarnings.push(...res.warnings);
        qInfos.push(...res.infos);
      }

      if (qWarnings.length > 0) {
        totalWarnings += qWarnings.length;
        console.log(`  [WARN] ${q.questionId} (d=${effectiveDepth}, ${purpose}, mat=${matBefore}, acc=[${candidateMoves.join(',')}])`);
        for (const w of qWarnings) console.log(`         ! [${w.code}] ${w.message}`);
      } else {
        const branchTag = qBranches.length > 0 ? `, branches=${qBranches.length}` : '';
        console.log(`  [OK]   ${q.questionId} (d=${effectiveDepth}, ${purpose}, mat=${matBefore}${branchTag}, acc=[${candidateMoves.join(',')}]) ${qInfos.length ? `— ${qInfos.join(' | ')}` : ''}`);
      }

      lessonReport.questions.push({
        questionId: q.questionId,
        type: q.type,
        purpose,
        effectiveDepth,
        userMoveCount: userMovesCount,
        multiBranchNodeCount: seqStats?.multiBranchNodeCount ?? 0,
        acceptedMoves: candidateMoves,
        materialBefore: matBefore,
        branches: qBranches,
        warnings: qWarnings,
        infos: qInfos,
      });
    }

    report.lessons.push(lessonReport);
  }

  report.summary.totalWarnings = totalWarnings;
  runner.close();

  console.log(`\n完了: レッスン=${files.length}, 全問題=${report.summary.totalQuestions}, 着手検証=${checkedQuestions}, 分岐問題=${report.summary.multiBranchQuestions}, 検証応手辺=${report.summary.verifiedReplyEdges}(不合格${report.summary.failedReplyEdges}), 要確認警告=${totalWarnings}`);
  console.log(`コース別問題数: ${JSON.stringify(report.summary.byCourse)}`);
  console.log(`難易度別問題数: ${JSON.stringify(report.summary.byDifficulty)}`);
  console.log(`ユーザー着手手数別(着手問題): ${JSON.stringify(report.summary.byUserMoveCount)}`);
  if (reportPath) {
    const abs = path.isAbsolute(reportPath) ? reportPath : path.join(rootDir, reportPath);
    writeFileSync(abs, JSON.stringify(report, null, 2), 'utf-8');
    console.log(`レポート保存先: ${abs}`);
  }

  if (strict && totalWarnings > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
