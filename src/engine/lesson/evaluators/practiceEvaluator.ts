import type { PracticeQuestionSchema } from '@/data/schemas';
import {
  applyMove,
  evaluateGameStatus,
  getBoardPieces,
  getPositionKey,
} from '@/engine/chessRules';
import type { Color, PieceType, UciMove } from '@/engine/chessRules/types';
import type { z } from 'zod';
import type { OpponentAutoMoveInfo } from './types';

export type PracticeQuestion = z.infer<typeof PracticeQuestionSchema>;

const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function computeMaterialAdvantage(fen: string, perspective: Color): number {
  const pieces = getBoardPieces(fen);
  let total = 0;
  for (const p of pieces) {
    const val = PIECE_VALUES[p.type];
    total += p.color === perspective ? val : -val;
  }
  return total;
}

function countNonKingPromotedValue(fen: string, color: Color): number {
  const pieces = getBoardPieces(fen);
  return pieces
    .filter((p) => p.color === color && p.type !== 'p' && p.type !== 'k')
    .reduce((acc, p) => acc + PIECE_VALUES[p.type], 0);
}

export type PracticeGoalCheckResult =
  | { state: 'achieved'; reason: string }
  | { state: 'failed'; reason: string }
  | { state: 'ongoing' }
  | { state: 'unsupported'; reason: string };

/**
 * Type G 実践型問題の目標達成・失敗を判定する。
 */
export function evaluatePracticeGoal(
  question: PracticeQuestion,
  initialQuestionFen: string,
  currentFen: string,
  repetitionHistory: string[],
  userMoveCount: number,
  lastMovedUci?: UciMove,
): PracticeGoalCheckResult {
  const { goal, maxMoves, targetPieceCountGain } = question.successConditions;
  const userColor = question.orientation;
  const status = evaluateGameStatus(currentFen, repetitionHistory);

  if (goal === 'maintain-eval') {
    return {
      state: 'unsupported',
      reason:
        '「評価値の維持」条件は Phase 6 の Stockfish 連携導入後に対応予定です。',
    };
  }

  if (goal === 'checkmate') {
    if (status.isGameOver && status.termination === 'checkmate') {
      if (status.winner === userColor) {
        return { state: 'achieved', reason: 'チェックメイトを達成しました！' };
      }
      return { state: 'failed', reason: 'チェックメイトされてしまいました。' };
    }
    if (status.isGameOver) {
      return { state: 'failed', reason: '引き分けになり、チェックメイトを達成できませんでした。' };
    }
  }

  if (goal === 'promote') {
    const initialPieceValue = countNonKingPromotedValue(initialQuestionFen, userColor);
    const currentPieceValue = countNonKingPromotedValue(currentFen, userColor);
    const isPromotionMove = Boolean(lastMovedUci && lastMovedUci.length === 5);
    if (isPromotionMove || currentPieceValue > initialPieceValue) {
      return { state: 'achieved', reason: 'ポーンの昇格（プロモーション）を達成しました！' };
    }
    if (status.isGameOver) {
      return { state: 'failed', reason: '昇格を達成する前に終局しました。' };
    }
  }

  if (goal === 'draw') {
    if (
      status.isGameOver &&
      status.termination !== 'checkmate'
    ) {
      return { state: 'achieved', reason: '引き分けを確保しました！' };
    }
    if (status.claimableNow.threefoldRepetition || status.claimableNow.fiftyMoveRule) {
      return { state: 'achieved', reason: '引き分け申請条件を満たし、引き分けを確保しました！' };
    }
    if (status.isGameOver && status.termination === 'checkmate' && status.winner !== userColor) {
      return { state: 'failed', reason: 'チェックメイトされ、引き分けを確保できませんでした。' };
    }
  }

  if (goal === 'win-material') {
    const initialDiff = computeMaterialAdvantage(initialQuestionFen, userColor);
    const currentDiff = computeMaterialAdvantage(currentFen, userColor);
    const gain = currentDiff - initialDiff;
    const target = targetPieceCountGain ?? 1;
    if (gain >= target) {
      return {
        state: 'achieved',
        reason: `目標の駒得（+${gain} 点）を達成しました！`,
      };
    }
    if (status.isGameOver) {
      return { state: 'failed', reason: '目標の駒得を達成する前に終局しました。' };
    }
  }

  if (maxMoves && userMoveCount >= maxMoves) {
    return {
      state: 'failed',
      reason: `制限手数（${maxMoves} 手以内）に目標を達成できませんでした。`,
    };
  }

  return { state: 'ongoing' };
}

export interface PracticeReplyResolution {
  found: true;
  reply: OpponentAutoMoveInfo;
  fenAfter: string;
  cacheKey: string;
}

export interface PracticeReplyNotFound {
  found: false;
  reason: string;
}

/**
 * Type G のスクリプト応手を優先順位に従って解決する。
 * 優先度 1: byMoveHistory[moveHistoryKey]
 * 優先度 2: byPositionKey[positionKey]
 *
 * 注意: 簡易合法手フォールバックは一切行わない。
 * また random 指定時は確定済みキャッシュを優先し、再開時の再抽選を防止する。
 */
export function resolvePracticeScriptReply(
  question: PracticeQuestion,
  moveHistoryAfterUser: UciMove[],
  fenAfterUser: string,
  resolvedRepliesCache: Record<string, UciMove> = {},
  rng: () => number = Math.random,
): PracticeReplyResolution | PracticeReplyNotFound {
  const historyKey = moveHistoryAfterUser.join(' ');
  const positionKey = getPositionKey(fenAfterUser);
  const cacheKey = `practice::${historyKey}::${positionKey}`;

  // 1. 既に確定済みの応手があれば再抽選せず再利用
  const cachedUci = resolvedRepliesCache[cacheKey];
  if (cachedUci) {
    const cachedApplied = applyMove(fenAfterUser, cachedUci, moveHistoryAfterUser.length + 1);
    if (cachedApplied.ok) {
      return {
        found: true,
        fenAfter: cachedApplied.fenAfter,
        cacheKey,
        reply: {
          uci: cachedApplied.move.uci,
          from: cachedApplied.move.from,
          to: cachedApplied.move.to,
          san: cachedApplied.move.san,
        },
      };
    }
  }

  const script = question.scriptConfig;
  if (!script) {
    return {
      found: false,
      reason:
        'この局面に対するスクリプト応手が定義されていません（Phase 6 の Stockfish 連携で動的応手に対応予定です）。',
    };
  }

  // 優先度 1: 着手履歴キー -> 優先度 2: 正規化局面キー
  const entry =
    script.byMoveHistory?.[historyKey] ?? script.byPositionKey?.[positionKey];

  if (!entry || entry.moves.length === 0) {
    return {
      found: false,
      reason:
        'この展開は教材スクリプトに未定義のため自動応手できません（誤答としては記録されません）。「1手戻す」か「やり直す」をお試しください。',
    };
  }

  const selectedIndex =
    entry.selection === 'random' && entry.moves.length > 1
      ? Math.min(entry.moves.length - 1, Math.floor(rng() * entry.moves.length))
      : 0;
  const chosenUci = entry.moves[selectedIndex];

  const applied = applyMove(fenAfterUser, chosenUci, moveHistoryAfterUser.length + 1);
  if (!applied.ok) {
    return {
      found: false,
      reason: `定義されたスクリプト応手 "${chosenUci}" が局面で非合法なため継続できません。`,
    };
  }

  return {
    found: true,
    fenAfter: applied.fenAfter,
    cacheKey,
    reply: {
      uci: applied.move.uci,
      from: applied.move.from,
      to: applied.move.to,
      san: applied.move.san,
      comment: entry.comment,
    },
  };
}
