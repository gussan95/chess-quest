import { Chess, validateFen as chessValidateFen } from 'chess.js';
import type {
  ClaimableDrawReason,
  Color,
  FileChar,
  GameStatus,
  LegalMove,
  MoveRecord,
  PgnParseResult,
  PieceOnBoard,
  PieceType,
  PromotionPiece,
  RankChar,
  Square,
  UciMove,
} from './types';

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FILES: FileChar[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS_FROM_8: RankChar[] = ['8', '7', '6', '5', '4', '3', '2', '1'];

/**
 * FEN の妥当性を検証し、正規化済み FEN を返す。
 */
export function validateFen(
  fen: string,
): { valid: true; normalizedFen: string } | { valid: false; error: string } {
  const trimmed = fen.trim();
  if (!trimmed) {
    return { valid: false, error: 'FEN文字列が空です。' };
  }

  const basicCheck = chessValidateFen(trimmed);
  if (!basicCheck.ok) {
    return {
      valid: false,
      error: `FEN形式が不正です: ${basicCheck.error ?? '文法エラー'}`,
    };
  }

  try {
    const chess = new Chess(trimmed);
    return { valid: true, normalizedFen: chess.fen() };
  } catch (err) {
    return {
      valid: false,
      error: `局面を読み込めません: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function createChessOrThrow(fen: string): Chess {
  return new Chess(fen);
}

/**
 * FIDE 準拠の同形反復キー（およびトランスポジション判定用キー）を生成する。
 *
 * 1. 駒の配置 (FEN フィールド1)
 * 2. 手番 (FEN フィールド2)
 * 3. キャスリング権 (FEN フィールド3)
 * 4. 実際に合法なアンパッサンの可能性:
 *    FEN フィールド4 にアンパッサン対象マスがあっても、
 *    ピン等により実際にアンパッサン手が合法でない場合は '-' として扱う。
 */
export function computeRepetitionKeyFromChess(chess: Chess): string {
  const parts = chess.fen().split(' ');
  const placement = parts[0];
  const turn = parts[1];
  const castling = parts[2];
  const rawEp = parts[3];

  let effectiveEp = '-';
  if (rawEp !== '-') {
    const verboseMoves = chess.moves({ verbose: true });
    const hasLegalEnPassant = verboseMoves.some((m) => m.flags.includes('e'));
    if (hasLegalEnPassant) {
      effectiveEp = rawEp;
    }
  }

  return `${placement} ${turn} ${castling} ${effectiveEp}`;
}

export function getPositionKey(fen: string): string {
  const chess = createChessOrThrow(fen);
  return computeRepetitionKeyFromChess(chess);
}

export function getTurnFromFen(fen: string): Color {
  const parts = fen.trim().split(/\s+/);
  return parts[1] === 'b' ? 'b' : 'w';
}

export function getHalfmoveClockFromFen(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const parsed = Number.parseInt(parts[4] ?? '0', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function getFullmoveNumberFromFen(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const parsed = Number.parseInt(parts[5] ?? '1', 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export function getBoardPieces(fen: string): PieceOnBoard[] {
  const chess = createChessOrThrow(fen);
  const grid = chess.board();
  const pieces: PieceOnBoard[] = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const cell = grid[row]?.[col];
      if (!cell) continue;
      const square = `${FILES[col]}${RANKS_FROM_8[row]}` as Square;
      pieces.push({
        square,
        type: cell.type as PieceType,
        color: cell.color as Color,
      });
    }
  }

  return pieces;
}

export function findKingSquare(fen: string, color: Color): Square | null {
  const pieces = getBoardPieces(fen);
  const king = pieces.find((p) => p.color === color && p.type === 'k');
  return king ? king.square : null;
}

function toLegalMove(m: {
  from: string;
  to: string;
  promotion?: string;
  san: string;
  flags: string;
}): LegalMove {
  const promotion = m.promotion as PromotionPiece | undefined;
  return {
    from: m.from as Square,
    to: m.to as Square,
    promotion,
    uci: `${m.from}${m.to}${promotion ?? ''}`,
    san: m.san,
    isCapture: m.flags.includes('c') || m.flags.includes('e'),
    isEnPassant: m.flags.includes('e'),
    isCastle: m.flags.includes('k') || m.flags.includes('q'),
  };
}

export function getLegalMoves(fen: string): LegalMove[] {
  const chess = createChessOrThrow(fen);
  return chess.moves({ verbose: true }).map(toLegalMove);
}

export function getLegalMovesBySquare(fen: string): Record<string, LegalMove[]> {
  const moves = getLegalMoves(fen);
  const map: Record<string, LegalMove[]> = {};
  for (const m of moves) {
    if (!map[m.from]) map[m.from] = [];
    map[m.from].push(m);
  }
  return map;
}

export function parseUciMove(uci: UciMove): {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
} | null {
  const trimmed = uci.trim();
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(trimmed)) return null;
  return {
    from: trimmed.slice(0, 2) as Square,
    to: trimmed.slice(2, 4) as Square,
    promotion: trimmed.length === 5 ? (trimmed[4] as PromotionPiece) : undefined,
  };
}

export function applyMove(
  fen: string,
  moveInput: { from: Square; to: Square; promotion?: PromotionPiece } | UciMove,
  ply = 1,
): { ok: true; move: MoveRecord; fenAfter: string } | { ok: false; error: string } {
  const parsed =
    typeof moveInput === 'string' ? parseUciMove(moveInput) : moveInput;
  if (!parsed) {
    return { ok: false, error: '着手表記が不正です。' };
  }

  try {
    const chess = createChessOrThrow(fen);
    const result = chess.move({
      from: parsed.from,
      to: parsed.to,
      promotion: parsed.promotion,
    });

    const fenAfter = chess.fen();
    const repetitionKey = computeRepetitionKeyFromChess(chess);
    const promotion = result.promotion as PromotionPiece | undefined;

    return {
      ok: true,
      fenAfter,
      move: {
        ply,
        uci: `${result.from}${result.to}${promotion ?? ''}`,
        san: result.san,
        from: result.from as Square,
        to: result.to as Square,
        promotion,
        fenAfter,
        repetitionKey,
        halfmoveClock: getHalfmoveClockFromFen(fenAfter),
        inCheck: chess.isCheck(),
        isCheckmate: chess.isCheckmate(),
        isCapture: result.flags.includes('c') || result.flags.includes('e'),
        isCastle: result.flags.includes('k') || result.flags.includes('q'),
        isEnPassant: result.flags.includes('e'),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `非合法手です: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * 自動終局と申請可能な引き分けを厳密に分離して評価する。
 *
 * 優先順位（FIDE 競技規則準拠）:
 * 1. 成立済みの引き分け申請
 * 2. チェックメイト（75手ルール・5回反復より常に優先）
 * 3. ステイルメイト
 * 4. 駒不足による自動引き分け（※一部FIDEデッドポジションとの差異あり、LIMITATIONS.md 参照）
 * 5. 5回同形反復（自動引き分け）
 * 6. 75手ルール（halfmoveClock >= 150、自動引き分け）
 */
export function evaluateGameStatus(
  currentFen: string,
  repetitionHistory: string[],
  claimedDrawReason: ClaimableDrawReason | null = null,
): GameStatus {
  const chess = createChessOrThrow(currentFen);
  const turn = chess.turn() as Color;
  const inCheck = chess.isCheck();
  const checkSquare = inCheck ? findKingSquare(currentFen, turn) : null;
  const halfmoveClock = getHalfmoveClockFromFen(currentFen);
  const currentKey = computeRepetitionKeyFromChess(chess);

  const historyToCount =
    repetitionHistory.length > 0 ? repetitionHistory : [currentKey];
  const counts = new Map<string, number>();
  for (const key of historyToCount) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const repetitionCount = counts.get(currentKey) ?? 1;

  if (claimedDrawReason) {
    return {
      isGameOver: true,
      termination: 'draw-by-claim',
      winner: null,
      inCheck,
      checkSquare,
      claimableNow: { threefoldRepetition: false, fiftyMoveRule: false },
      claimableByMove: { threefoldRepetitionMoves: [], fiftyMoveRuleMoves: [] },
      halfmoveClock,
      repetitionCount,
    };
  }

  // 1. チェックメイトを 75手ルール・5回反復より常に優先
  if (chess.isCheckmate()) {
    return {
      isGameOver: true,
      termination: 'checkmate',
      winner: turn === 'w' ? 'b' : 'w',
      inCheck: true,
      checkSquare,
      claimableNow: { threefoldRepetition: false, fiftyMoveRule: false },
      claimableByMove: { threefoldRepetitionMoves: [], fiftyMoveRuleMoves: [] },
      halfmoveClock,
      repetitionCount,
    };
  }

  // 2. ステイルメイト
  if (chess.isStalemate()) {
    return {
      isGameOver: true,
      termination: 'stalemate',
      winner: null,
      inCheck: false,
      checkSquare: null,
      claimableNow: { threefoldRepetition: false, fiftyMoveRule: false },
      claimableByMove: { threefoldRepetitionMoves: [], fiftyMoveRuleMoves: [] },
      halfmoveClock,
      repetitionCount,
    };
  }

  // 3. 駒不足による自動引き分け
  // NOTE: chess.js の isInsufficientMaterial() は K vs K, K+B vs K, K+N vs K,
  // K+B vs K+B(同色) を判定するが、全ポーンがロックされたデッドポジション等は検出しない。
  if (chess.isInsufficientMaterial()) {
    return {
      isGameOver: true,
      termination: 'insufficient-material',
      winner: null,
      inCheck,
      checkSquare,
      claimableNow: { threefoldRepetition: false, fiftyMoveRule: false },
      claimableByMove: { threefoldRepetitionMoves: [], fiftyMoveRuleMoves: [] },
      halfmoveClock,
      repetitionCount,
    };
  }

  // 4. 5回同形反復（自動終局）
  if (repetitionCount >= 5) {
    return {
      isGameOver: true,
      termination: 'fivefold-repetition',
      winner: null,
      inCheck,
      checkSquare,
      claimableNow: { threefoldRepetition: false, fiftyMoveRule: false },
      claimableByMove: { threefoldRepetitionMoves: [], fiftyMoveRuleMoves: [] },
      halfmoveClock,
      repetitionCount,
    };
  }

  // 5. 75手ルール（自動終局）
  if (halfmoveClock >= 150) {
    return {
      isGameOver: true,
      termination: 'seventy-five-move-rule',
      winner: null,
      inCheck,
      checkSquare,
      claimableNow: { threefoldRepetition: false, fiftyMoveRule: false },
      claimableByMove: { threefoldRepetitionMoves: [], fiftyMoveRuleMoves: [] },
      halfmoveClock,
      repetitionCount,
    };
  }

  // 6. 未終局：現在局面での引き分け申請可否
  const threefoldNow = repetitionCount >= 3;
  const fiftyNow = halfmoveClock >= 100;

  // 7. 未終局：次の1手を指すことで申請可能になる引き分けを調査
  const threefoldRepetitionMoves: UciMove[] = [];
  const fiftyMoveRuleMoves: UciMove[] = [];

  const legalMoves = chess.moves({ verbose: true });
  for (const m of legalMoves) {
    const probe = new Chess(currentFen);
    probe.move({ from: m.from, to: m.to, promotion: m.promotion });
    if (probe.isCheckmate()) {
      // チェックメイトが成立する手は引き分けではなく勝ち
      continue;
    }
    const nextFen = probe.fen();
    const nextKey = computeRepetitionKeyFromChess(probe);
    const nextClock = getHalfmoveClockFromFen(nextFen);
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;

    if ((counts.get(nextKey) ?? 0) >= 2) {
      threefoldRepetitionMoves.push(uci);
    }
    if (nextClock >= 100) {
      fiftyMoveRuleMoves.push(uci);
    }
  }

  return {
    isGameOver: false,
    termination: null,
    winner: null,
    inCheck,
    checkSquare,
    claimableNow: {
      threefoldRepetition: threefoldNow,
      fiftyMoveRule: fiftyNow,
    },
    claimableByMove: {
      threefoldRepetitionMoves,
      fiftyMoveRuleMoves,
    },
    halfmoveClock,
    repetitionCount,
  };
}

/**
 * PGN のヘッダを取り除いた本文から、未対応要素（分岐括弧・コメント・NAG）を簡易検出する
 */
function detectUnsupportedPgnFeatures(pgnText: string): string[] {
  const warnings: string[] = [];
  const moveSection = pgnText
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('['))
    .join(' ');

  if (/\([^)]*\)/.test(moveSection)) {
    warnings.push('PGN内の分岐表現（(...)）は現在メインラインのみ読み込まれます。');
  }
  if (/\{[^}]*\}/.test(moveSection) || /;/.test(moveSection)) {
    warnings.push('PGN内のコメント（{...} / ;）は現在保持されません。');
  }
  if (/\$\d+/.test(moveSection)) {
    warnings.push('PGN内の注釈記号（NAG $n）は現在無視されます。');
  }
  return warnings;
}

function extractFenHeader(pgnText: string): string | null {
  const match = pgnText.match(/\[FEN\s+"([^"]+)"\]/i);
  return match ? match[1].trim() : null;
}

/**
 * PGN テキストをパースし、初期 FEN・ヘッダ・各手の完全スナップショット列を生成する。
 */
export function parsePgn(pgnText: string): PgnParseResult {
  const trimmed = pgnText.trim();
  if (!trimmed) {
    return { ok: false, error: 'PGNテキストが空です。' };
  }

  const warnings = detectUnsupportedPgnFeatures(trimmed);
  const customFen = extractFenHeader(trimmed);
  let initialFen = INITIAL_FEN;

  if (customFen) {
    const validated = validateFen(customFen);
    if (!validated.valid) {
      return { ok: false, error: `PGN内のFENヘッダが不正です: ${validated.error}` };
    }
    initialFen = validated.normalizedFen;
  }

  try {
    const chess = new Chess();
    chess.loadPgn(trimmed, { strict: false });

    const headers = chess.getHeaders();
    const verboseHistory = chess.history({ verbose: true });

    // 初期局面から1手ずつ再生して完全な MoveRecord（FEN / repetitionKey / halfmoveClock）を構築
    const replay = new Chess(initialFen);
    const moves: MoveRecord[] = [];

    for (let i = 0; i < verboseHistory.length; i++) {
      const h = verboseHistory[i];
      const applied = replay.move({
        from: h.from,
        to: h.to,
        promotion: h.promotion,
      });
      const fenAfter = replay.fen();
      const promotion = applied.promotion as PromotionPiece | undefined;
      moves.push({
        ply: i + 1,
        uci: `${applied.from}${applied.to}${promotion ?? ''}`,
        san: applied.san,
        from: applied.from as Square,
        to: applied.to as Square,
        promotion,
        fenAfter,
        repetitionKey: computeRepetitionKeyFromChess(replay),
        halfmoveClock: getHalfmoveClockFromFen(fenAfter),
        inCheck: replay.isCheck(),
        isCheckmate: replay.isCheckmate(),
        isCapture: applied.flags.includes('c') || applied.flags.includes('e'),
        isCastle: applied.flags.includes('k') || applied.flags.includes('q'),
        isEnPassant: applied.flags.includes('e'),
      });
    }

    return {
      ok: true,
      initialFen,
      headers,
      moves,
      warnings,
    };
  } catch (err) {
    return {
      ok: false,
      error: `PGNの読み込みに失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function exportPgn(
  initialFen: string,
  moves: MoveRecord[],
  headers: Record<string, string> = {},
  result = '*',
): string {
  const chess = new Chess(initialFen);

  const mergedHeaders: Record<string, string> = {
    Event: headers.Event ?? 'Chess Quest Local Game',
    Site: headers.Site ?? 'Chess Quest',
    Date: headers.Date ?? new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
    Round: headers.Round ?? '-',
    White: headers.White ?? 'White',
    Black: headers.Black ?? 'Black',
    Result: result,
    ...headers,
  };
  mergedHeaders.Result = result;

  if (initialFen !== INITIAL_FEN) {
    mergedHeaders.SetUp = '1';
    mergedHeaders.FEN = initialFen;
  }

  for (const [k, v] of Object.entries(mergedHeaders)) {
    chess.setHeader(k, v);
  }

  for (const m of moves) {
    chess.move({
      from: m.from,
      to: m.to,
      promotion: m.promotion,
    });
  }

  return chess.pgn();
}
