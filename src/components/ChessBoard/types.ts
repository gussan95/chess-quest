import type { Color, LegalMove, PromotionPiece, Square } from '@/engine/chessRules/types';

export type BoardInteractionMode = 'move' | 'select-square' | 'select-piece' | 'view-only';

export type BoardThemeId = 'classic-green' | 'slate-blue' | 'walnut-wood';

export type PieceSetId = 'staunton-classic' | 'staunton-modern';

export type SquareHighlightType =
  | 'last-move'
  | 'selected'
  | 'correct'
  | 'incorrect'
  | 'hint'
  | 'info'
  | 'attack'
  | 'defense'
  | 'custom';

export interface SquareHighlight {
  square: Square;
  type: SquareHighlightType;
  /** type === 'custom' 時に利用する CSS カラー */
  color?: string;
}

export type ArrowColor = 'green' | 'blue' | 'red' | 'amber' | 'cyan' | string;

export interface BoardArrow {
  from: Square;
  to: Square;
  color?: ArrowColor;
  opacity?: number;
}

export interface LastMoveDisplay {
  from: Square;
  to: Square;
  animated?: boolean;
}

export interface ChessBoardProps {
  /** 表示する局面の FEN */
  fen: string;
  /** 盤面の向き（'w' = 白が手前、'b' = 黒が手前） */
  orientation?: Color;
  /** 盤面インタラクションモード */
  interactionMode?: BoardInteractionMode;
  /** 操作を完全に無効化する（自動再生中など） */
  disabled?: boolean;
  /** 特定のマスの駒のみ操作を許可する（未指定時は制限なし） */
  allowedFromSquares?: Square[];
  /** 操作可能な手番色（'both' は両方可、'none' は操作不可） */
  playableColor?: Color | 'both' | 'none';
  /** 外部から渡す合法手マップ（未指定時は内部で fen から自動計算） */
  legalMovesBySquare?: Record<string, LegalMove[]>;
  /** 最後の着手（ハイライト・スライドアニメーションに使用） */
  lastMove?: LastMoveDisplay | null;
  /** チェックされているキングのマス */
  checkSquare?: Square | null;
  /** 盤面上に表示する矢印一覧 */
  arrows?: BoardArrow[];
  /** マスのハイライト一覧（正解・不正解・ヒント・攻撃/守備など） */
  highlights?: SquareHighlight[];
  /** select-square / select-piece モードで現在選択されているマス一覧 */
  selectedSquares?: Square[];
  /** 複数選択を許可するか（select-square / select-piece 用） */
  multiSelect?: boolean;
  /** 盤面カラーテーマ */
  boardTheme?: BoardThemeId;
  /** 駒デザインセット */
  pieceSet?: PieceSetId;
  /** 座標表示の有無 */
  showCoordinates?: boolean;
  /** 着手スライドアニメーションの長さ (ms)。0 で無効化 */
  animationDurationMs?: number;
  /** 着手実行時コールバック */
  onMove?: (move: { from: Square; to: Square; promotion?: PromotionPiece }) => void;
  /** マス選択時コールバック (select-square 用) */
  onSquareSelect?: (square: Square, nextSelected: Square[]) => void;
  /** 駒選択時コールバック (select-piece 用) */
  onPieceSelect?: (square: Square, nextSelected: Square[]) => void;
  /** 盤面の追加クラス */
  className?: string;
}
