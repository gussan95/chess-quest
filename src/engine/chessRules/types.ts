export type Color = 'w' | 'b';

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export type FileChar = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
export type RankChar = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
export type Square = `${FileChar}${RankChar}`;

/** UCI形式の着手表記 (例: "e2e4", "e7e8q") */
export type UciMove = string;

export interface PieceOnBoard {
  square: Square;
  type: PieceType;
  color: Color;
}

export interface LegalMove {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
  uci: UciMove;
  san: string;
  isCapture: boolean;
  isEnPassant: boolean;
  isCastle: boolean;
}

/**
 * 自動成立する終局理由（FIDEルール準拠）
 */
export type AutomaticTermination =
  | 'checkmate'
  | 'stalemate'
  | 'insufficient-material'
  | 'fivefold-repetition'
  | 'seventy-five-move-rule';

/**
 * プレイヤーが申請することで引き分けが成立する理由
 */
export type ClaimableDrawReason = 'threefold-repetition' | 'fifty-move-rule';

export type GameTermination = AutomaticTermination | 'draw-by-claim';

export interface GameStatus {
  /** 自動終局または引き分け申請成立により対局が終了しているか */
  isGameOver: boolean;
  /** 終局理由（継続中は null） */
  termination: GameTermination | null;
  /** 勝者（引き分けまたは継続中は null） */
  winner: Color | null;
  /** 現在の手番側がチェックされているか */
  inCheck: boolean;
  /** チェックされているキングのマス（チェック中でなければ null） */
  checkSquare: Square | null;
  /** 現在の局面で申請可能な引き分け */
  claimableNow: {
    threefoldRepetition: boolean;
    fiftyMoveRule: boolean;
  };
  /** 次の1手を指すことで申請可能になる引き分けと、その該当着手(UCI)一覧 */
  claimableByMove: {
    threefoldRepetitionMoves: UciMove[];
    fiftyMoveRuleMoves: UciMove[];
  };
  /** 現在の半手カウンタ (halfmove clock) */
  halfmoveClock: number;
  /** 現在の局面（同形反復キー）の出現回数 */
  repetitionCount: number;
}

export interface MoveRecord {
  ply: number;
  uci: UciMove;
  san: string;
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
  fenAfter: string;
  repetitionKey: string;
  halfmoveClock: number;
  inCheck: boolean;
  isCheckmate: boolean;
  isCapture: boolean;
  isCastle: boolean;
  isEnPassant: boolean;
}

export type PgnParseResult =
  | {
      ok: true;
      initialFen: string;
      headers: Record<string, string>;
      moves: MoveRecord[];
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
    };
