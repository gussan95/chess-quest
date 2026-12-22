import type { BoardArrow, SquareHighlight } from '@/components/ChessBoard/types';
import type { OpponentReplyBranch, PlayerMoveNode } from '@/data/schemas';
import type { Square, UciMove } from '@/engine/chessRules/types';

export type QuestionAnswerInput =
  | { kind: 'move'; uci: UciMove }
  | { kind: 'squares'; squares: Square[] }
  | { kind: 'options'; optionIds: string[] }
  | { kind: 'complete-free-study' };

export type EvaluationOutcome = 'correct' | 'progress' | 'incorrect' | 'unsupported';

export interface OpponentAutoMoveInfo {
  uci: UciMove;
  from: Square;
  to: Square;
  san: string;
  comment?: string;
  arrows?: BoardArrow[];
  highlights?: SquareHighlight[];
}

export interface QuestionEvaluationContext {
  /** 問題開始時点の FEN（initialOpponentMove 適用後） */
  initialQuestionFen: string;
  /** 現在の盤面 FEN */
  currentFen: string;
  /** 問題開始局面からの全着手履歴（ユーザー手 + 相手応手） */
  moveHistory: UciMove[];
  /** これまでのユーザー側の手数 */
  userMoveCount: number;
  /** Type B で現在アクティブな候補ノード配列 */
  currentSequenceNodes?: PlayerMoveNode[];
  /** predict-line モードで相手応手の予測入力を待っているか */
  predictExpectingOpponent?: boolean;
  /** predict-line モードで照合対象となる相手応手分岐候補 */
  pendingReplyBranches?: OpponentReplyBranch[];
  /** Type B / G で既に確定・キャッシュ済みの相手応手（再開時の再抽選防止） */
  resolvedRepliesCache?: Record<string, UciMove>;
  /** テスト容易性のための乱数生成器（デフォルト Math.random） */
  rng?: () => number;
}

export interface QuestionEvaluationResult {
  outcome: EvaluationOutcome;
  isComplete: boolean;
  nextFen: string;
  /** 相手が自動応手を指す場合の情報（Type B / Type G） */
  opponentAutoMove?: OpponentAutoMoveInfo;
  feedbackText: string;
  mistakeTags: string[];
  boardHighlights: SquareHighlight[];
  boardArrows: BoardArrow[];
  /** 誤答・正答試行としてカウントするか（Type G unsupported 時は必ず false） */
  countsAsAttempt: boolean;
  /** Type B 進行後の次候補ノード群 */
  nextSequenceNodes?: PlayerMoveNode[];
  /** predict-line モードでユーザーに予測入力を求める相手応手候補 */
  pendingReplyBranches?: OpponentReplyBranch[];
  /** 確定した応手のキャッシュ追記用エントリ（再開時の再抽選防止） */
  resolvedReplyEntry?: { key: string; moveUci: UciMove };
}

export interface HintDisplayResult {
  level: 1 | 2 | 3;
  text: string;
  highlights: SquareHighlight[];
  arrows: BoardArrow[];
}
