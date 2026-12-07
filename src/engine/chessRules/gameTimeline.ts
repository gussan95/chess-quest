import {
  applyMove,
  evaluateGameStatus,
  exportPgn,
  getPositionKey,
  INITIAL_FEN,
  parsePgn,
  validateFen,
} from './chessRuleEngine';
import type {
  ClaimableDrawReason,
  GameStatus,
  MoveRecord,
  PromotionPiece,
  Square,
  UciMove,
} from './types';

export interface ExplorationBranch {
  /** メインライン上の分岐元手数 (0 〜 mainline.length) */
  branchFromPly: number;
  moves: MoveRecord[];
  /** 検討ライン内で現在表示している手数 (1 〜 moves.length, 0は分岐元) */
  currentIndex: number;
}

export interface GameTimelineState {
  initialFen: string;
  initialRepetitionKey: string;
  headers: Record<string, string>;
  mainline: MoveRecord[];
  currentPly: number;
  exploration: ExplorationBranch | null;
  claimedDraw: {
    reason: ClaimableDrawReason;
    atPly: number;
    inExploration: boolean;
  } | null;
}

export function createTimeline(
  initialFen: string = INITIAL_FEN,
  headers: Record<string, string> = {},
): { ok: true; state: GameTimelineState } | { ok: false; error: string } {
  const validated = validateFen(initialFen);
  if (!validated.valid) {
    return { ok: false, error: validated.error };
  }
  return {
    ok: true,
    state: {
      initialFen: validated.normalizedFen,
      initialRepetitionKey: getPositionKey(validated.normalizedFen),
      headers: { ...headers },
      mainline: [],
      currentPly: 0,
      exploration: null,
      claimedDraw: null,
    },
  };
}

export function createTimelineFromPgn(pgnText: string):
  | { ok: true; state: GameTimelineState; warnings: string[] }
  | { ok: false; error: string } {
  const parsed = parsePgn(pgnText);
  if (!parsed.ok) return parsed;

  return {
    ok: true,
    warnings: parsed.warnings,
    state: {
      initialFen: parsed.initialFen,
      initialRepetitionKey: getPositionKey(parsed.initialFen),
      headers: parsed.headers,
      mainline: parsed.moves,
      currentPly: parsed.moves.length,
      exploration: null,
      claimedDraw: null,
    },
  };
}

export function getCurrentFen(state: GameTimelineState): string {
  if (state.exploration && state.exploration.currentIndex > 0) {
    return state.exploration.moves[state.exploration.currentIndex - 1].fenAfter;
  }
  if (state.currentPly === 0) return state.initialFen;
  return state.mainline[state.currentPly - 1].fenAfter;
}

export function getCurrentLastMove(
  state: GameTimelineState,
): { from: Square; to: Square } | null {
  if (state.exploration && state.exploration.currentIndex > 0) {
    const m = state.exploration.moves[state.exploration.currentIndex - 1];
    return { from: m.from, to: m.to };
  }
  if (state.currentPly === 0) return null;
  const m = state.mainline[state.currentPly - 1];
  return { from: m.from, to: m.to };
}

export function getCurrentRepetitionHistory(state: GameTimelineState): string[] {
  const history: string[] = [state.initialRepetitionKey];
  const mainLimit = state.exploration
    ? state.exploration.branchFromPly
    : state.currentPly;

  for (let i = 0; i < mainLimit; i++) {
    history.push(state.mainline[i].repetitionKey);
  }

  if (state.exploration) {
    for (let i = 0; i < state.exploration.currentIndex; i++) {
      history.push(state.exploration.moves[i].repetitionKey);
    }
  }

  return history;
}

export function getCurrentStatus(state: GameTimelineState): GameStatus {
  const currentFen = getCurrentFen(state);
  const history = getCurrentRepetitionHistory(state);

  let activeClaim: ClaimableDrawReason | null = null;
  if (state.claimedDraw) {
    if (!state.exploration && !state.claimedDraw.inExploration && state.currentPly === state.claimedDraw.atPly) {
      activeClaim = state.claimedDraw.reason;
    } else if (
      state.exploration &&
      state.claimedDraw.inExploration &&
      state.exploration.currentIndex === state.claimedDraw.atPly
    ) {
      activeClaim = state.claimedDraw.reason;
    }
  }

  return evaluateGameStatus(currentFen, history, activeClaim);
}

export function playMoveOnTimeline(
  state: GameTimelineState,
  moveInput: { from: Square; to: Square; promotion?: PromotionPiece } | UciMove,
  options?: { claimDrawReason?: ClaimableDrawReason },
): { ok: true; state: GameTimelineState; move: MoveRecord } | { ok: false; error: string } {
  const status = getCurrentStatus(state);
  if (status.isGameOver) {
    return { ok: false, error: 'この局面はすでに終局しています。' };
  }

  const currentFen = getCurrentFen(state);
  const nextPly = state.exploration
    ? state.exploration.branchFromPly + state.exploration.currentIndex + 1
    : state.currentPly + 1;

  const applied = applyMove(currentFen, moveInput, nextPly);
  if (!applied.ok) {
    return applied;
  }

  // 次手による引き分け申請が指定された場合の妥当性チェック
  if (options?.claimDrawReason) {
    const allowedMoves =
      options.claimDrawReason === 'threefold-repetition'
        ? status.claimableByMove.threefoldRepetitionMoves
        : status.claimableByMove.fiftyMoveRuleMoves;
    if (!allowedMoves.includes(applied.move.uci)) {
      return {
        ok: false,
        error: 'この手では指定された引き分け申請条件を満たしません。',
      };
    }
  }

  // 1. 検討ライン内の場合：元の mainline を維持したまま検討ラインを更新
  if (state.exploration) {
    const exp = state.exploration;
    const existingNext = exp.moves[exp.currentIndex];
    if (existingNext && existingNext.uci === applied.move.uci) {
      return {
        ok: true,
        move: existingNext,
        state: {
          ...state,
          exploration: { ...exp, currentIndex: exp.currentIndex + 1 },
          claimedDraw: options?.claimDrawReason
            ? {
                reason: options.claimDrawReason,
                atPly: exp.currentIndex + 1,
                inExploration: true,
              }
            : state.claimedDraw,
        },
      };
    }

    const updatedExpMoves = [...exp.moves.slice(0, exp.currentIndex), applied.move];
    return {
      ok: true,
      move: applied.move,
      state: {
        ...state,
        exploration: {
          ...exp,
          moves: updatedExpMoves,
          currentIndex: updatedExpMoves.length,
        },
        claimedDraw: options?.claimDrawReason
          ? {
              reason: options.claimDrawReason,
              atPly: updatedExpMoves.length,
              inExploration: true,
            }
          : null,
      },
    };
  }

  // 2. メインラインの末尾にいる場合：メインラインに追記
  if (state.currentPly === state.mainline.length) {
    const nextMainline = [...state.mainline, applied.move];
    return {
      ok: true,
      move: applied.move,
      state: {
        ...state,
        mainline: nextMainline,
        currentPly: nextMainline.length,
        claimedDraw: options?.claimDrawReason
          ? {
              reason: options.claimDrawReason,
              atPly: nextMainline.length,
              inExploration: false,
            }
          : state.claimedDraw,
      },
    };
  }

  // 3. 棋譜の途中 (currentPly < mainline.length) の場合
  const nextMainMove = state.mainline[state.currentPly];
  if (nextMainMove && nextMainMove.uci === applied.move.uci) {
    // 元のメインラインと同じ手なら単純に 1 手進める
    return {
      ok: true,
      move: nextMainMove,
      state: {
        ...state,
        currentPly: state.currentPly + 1,
      },
    };
  }

  // 異なる手の場合：元のメインラインを破壊せず検討ブランチを開始
  return {
    ok: true,
    move: applied.move,
    state: {
      ...state,
      exploration: {
        branchFromPly: state.currentPly,
        moves: [applied.move],
        currentIndex: 1,
      },
      claimedDraw: options?.claimDrawReason
        ? {
            reason: options.claimDrawReason,
            atPly: 1,
            inExploration: true,
          }
        : state.claimedDraw,
    },
  };
}

export function goToPly(state: GameTimelineState, targetPly: number): GameTimelineState {
  const clamped = Math.max(0, Math.min(state.mainline.length, targetPly));
  return {
    ...state,
    currentPly: clamped,
    exploration: null,
  };
}

export function stepBackward(state: GameTimelineState): GameTimelineState {
  if (state.exploration) {
    if (state.exploration.currentIndex > 1) {
      return {
        ...state,
        exploration: {
          ...state.exploration,
          currentIndex: state.exploration.currentIndex - 1,
        },
      };
    }
    return {
      ...state,
      currentPly: state.exploration.branchFromPly,
      exploration: null,
    };
  }
  return goToPly(state, state.currentPly - 1);
}

export function stepForward(state: GameTimelineState): GameTimelineState {
  if (state.exploration) {
    if (state.exploration.currentIndex < state.exploration.moves.length) {
      return {
        ...state,
        exploration: {
          ...state.exploration,
          currentIndex: state.exploration.currentIndex + 1,
        },
      };
    }
    return state;
  }
  return goToPly(state, state.currentPly + 1);
}

export function goToExplorationIndex(
  state: GameTimelineState,
  index: number,
): GameTimelineState {
  if (!state.exploration) return state;
  const clamped = Math.max(0, Math.min(state.exploration.moves.length, index));
  if (clamped === 0) {
    return {
      ...state,
      currentPly: state.exploration.branchFromPly,
      exploration: null,
    };
  }
  return {
    ...state,
    exploration: {
      ...state.exploration,
      currentIndex: clamped,
    },
  };
}

export function returnToMainline(state: GameTimelineState): GameTimelineState {
  if (!state.exploration) return state;
  return {
    ...state,
    currentPly: state.exploration.branchFromPly,
    exploration: null,
  };
}

export function promoteExplorationToMainline(
  state: GameTimelineState,
): GameTimelineState {
  if (!state.exploration) return state;
  const prefix = state.mainline.slice(0, state.exploration.branchFromPly);
  const nextMainline = [...prefix, ...state.exploration.moves].map((m, i) => ({
    ...m,
    ply: i + 1,
  }));
  return {
    ...state,
    mainline: nextMainline,
    currentPly: prefix.length + state.exploration.currentIndex,
    exploration: null,
    claimedDraw: null,
  };
}

export function claimDrawNow(
  state: GameTimelineState,
  reason: ClaimableDrawReason,
): { ok: true; state: GameTimelineState } | { ok: false; error: string } {
  const status = getCurrentStatus(state);
  if (status.isGameOver) {
    return { ok: false, error: 'すでに終局しています。' };
  }

  const allowed =
    reason === 'threefold-repetition'
      ? status.claimableNow.threefoldRepetition
      : status.claimableNow.fiftyMoveRule;

  if (!allowed) {
    return { ok: false, error: '現在この理由での引き分け申請条件を満たしていません。' };
  }

  return {
    ok: true,
    state: {
      ...state,
      claimedDraw: state.exploration
        ? {
            reason,
            atPly: state.exploration.currentIndex,
            inExploration: true,
          }
        : {
            reason,
            atPly: state.currentPly,
            inExploration: false,
          },
    },
  };
}

export function getPgnResultString(status: GameStatus): string {
  if (!status.isGameOver) return '*';
  if (status.winner === 'w') return '1-0';
  if (status.winner === 'b') return '0-1';
  return '1/2-1/2';
}

export function exportTimelinePgn(state: GameTimelineState): string {
  const endState: GameTimelineState = state.exploration
    ? returnToMainline(state)
    : state;
  const endPosState = goToPly(endState, endState.mainline.length);
  const endStatus = getCurrentStatus(endPosState);
  const result = getPgnResultString(endStatus);
  return exportPgn(endState.initialFen, endState.mainline, endState.headers, result);
}
