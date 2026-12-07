import React, { useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FlipVertical2,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import type { GameTimelineState } from '@/engine/chessRules/gameTimeline';
import type { MoveRecord } from '@/engine/chessRules/types';

interface MoveListProps {
  timeline: GameTimelineState;
  onGoToPly: (ply: number) => void;
  onStepBackward: () => void;
  onStepForward: () => void;
  onFlipBoard: () => void;
  onReset: () => void;
  onGoToExplorationIndex?: (index: number) => void;
  onReturnToMainline?: () => void;
  onPromoteExploration?: () => void;
}

interface MovePair {
  moveNumber: number;
  white?: MoveRecord;
  black?: MoveRecord;
}

function buildMovePairs(moves: MoveRecord[], startFullmove = 1, startsWithBlack = false): MovePair[] {
  const pairs: MovePair[] = [];
  let idx = 0;
  let moveNum = startFullmove;

  if (startsWithBlack && moves.length > 0) {
    pairs.push({ moveNumber: moveNum, black: moves[0] });
    idx = 1;
    moveNum += 1;
  }

  while (idx < moves.length) {
    pairs.push({
      moveNumber: moveNum,
      white: moves[idx],
      black: moves[idx + 1],
    });
    idx += 2;
    moveNum += 1;
  }

  return pairs;
}

export const MoveList: React.FC<MoveListProps> = ({
  timeline,
  onGoToPly,
  onStepBackward,
  onStepForward,
  onFlipBoard,
  onReset,
  onGoToExplorationIndex,
  onReturnToMainline,
  onPromoteExploration,
}) => {
  const activeMoveRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeMoveRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [timeline.currentPly, timeline.exploration?.currentIndex]);

  const initialParts = timeline.initialFen.split(' ');
  const startsWithBlack = initialParts[1] === 'b';
  const startFullmove = Number.parseInt(initialParts[5] ?? '1', 10) || 1;
  const pairs = buildMovePairs(timeline.mainline, startFullmove, startsWithBlack);

  const canStepBackward = timeline.exploration
    ? timeline.exploration.currentIndex > 0 || timeline.exploration.branchFromPly > 0
    : timeline.currentPly > 0;

  const canStepForward = timeline.exploration
    ? timeline.exploration.currentIndex < timeline.exploration.moves.length
    : timeline.currentPly < timeline.mainline.length;

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-2.5">
      {/* 検討ブランチ中の通知バナー（元の棋譜は保持されていることを明示） */}
      {timeline.exploration && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-300">
              検討ライン（{timeline.exploration.branchFromPly}手目から分岐・元の棋譜は保持中）
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {timeline.exploration.moves.map((m, idx) => {
              const isActive = timeline.exploration?.currentIndex === idx + 1;
              return (
                <button
                  key={`${m.ply}-${m.uci}-${idx}`}
                  type="button"
                  onClick={() => onGoToExplorationIndex?.(idx + 1)}
                  className={`px-2 py-0.5 rounded font-mono transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'bg-bg-elevated text-text-secondary hover:bg-amber-500/20'
                  }`}
                >
                  {m.san}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={onReturnToMainline}
              className="inline-flex items-center gap-1 rounded bg-amber-500/20 hover:bg-amber-500/30 px-2.5 py-1 text-amber-200 font-medium cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              元の棋譜に戻る
            </button>
            {onPromoteExploration && (
              <button
                type="button"
                onClick={onPromoteExploration}
                className="inline-flex items-center gap-1 rounded bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-text-secondary cursor-pointer"
              >
                この変化をメインラインに採用
              </button>
            )}
          </div>
        </div>
      )}

      {/* 棋譜リスト本体 */}
      <div className="flex-1 min-h-[110px] max-h-[210px] lg:max-h-none overflow-y-auto rounded-lg border border-border-subtle bg-bg-primary/60 p-2">
        {pairs.length === 0 ? (
          <p className="py-6 text-center text-xs text-text-muted">
            まだ着手がありません。盤上の駒を動かしてください。
          </p>
        ) : (
          <div className="space-y-0.5 font-mono text-sm">
            {pairs.map((pair) => (
              <div
                key={pair.moveNumber}
                className="grid grid-cols-[2.5rem_1fr_1fr] items-center gap-1"
              >
                <span className="text-right pr-2 text-xs text-text-muted select-none">
                  {pair.moveNumber}.
                </span>
                {pair.white ? (
                  <button
                    ref={
                      !timeline.exploration && timeline.currentPly === pair.white.ply
                        ? activeMoveRef
                        : undefined
                    }
                    type="button"
                    onClick={() => onGoToPly(pair.white!.ply)}
                    className={`rounded px-2 py-1 text-left transition-colors cursor-pointer ${
                      !timeline.exploration && timeline.currentPly === pair.white.ply
                        ? 'bg-accent text-slate-950 font-bold'
                        : 'text-text-primary hover:bg-bg-elevated'
                    }`}
                  >
                    {pair.white.san}
                  </button>
                ) : (
                  <span className="px-2 py-1 text-text-muted">...</span>
                )}

                {pair.black ? (
                  <button
                    ref={
                      !timeline.exploration && timeline.currentPly === pair.black.ply
                        ? activeMoveRef
                        : undefined
                    }
                    type="button"
                    onClick={() => onGoToPly(pair.black!.ply)}
                    className={`rounded px-2 py-1 text-left transition-colors cursor-pointer ${
                      !timeline.exploration && timeline.currentPly === pair.black.ply
                        ? 'bg-accent text-slate-950 font-bold'
                        : 'text-text-primary hover:bg-bg-elevated'
                    }`}
                  >
                    {pair.black.san}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 操作コントロールバー */}
      <div className="grid grid-cols-6 gap-1.5">
        <button
          type="button"
          onClick={() => onGoToPly(0)}
          disabled={timeline.currentPly === 0 && !timeline.exploration}
          title="初手へ戻る"
          aria-label="初手へ戻る"
          className="flex items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated py-2 text-text-primary hover:bg-border-subtle disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronsLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onStepBackward}
          disabled={!canStepBackward}
          title="1手戻る"
          aria-label="1手戻る"
          className="flex items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated py-2 text-text-primary hover:bg-border-subtle disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onStepForward}
          disabled={!canStepForward}
          title="1手進む"
          aria-label="1手進む"
          className="flex items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated py-2 text-text-primary hover:bg-border-subtle disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onGoToPly(timeline.mainline.length)}
          disabled={timeline.currentPly === timeline.mainline.length && !timeline.exploration}
          title="最新手へ進む"
          aria-label="最新手へ進む"
          className="flex items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated py-2 text-text-primary hover:bg-border-subtle disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronsRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onFlipBoard}
          title="盤面を反転"
          aria-label="盤面を反転"
          className="flex items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated py-2 text-text-primary hover:bg-border-subtle cursor-pointer"
        >
          <FlipVertical2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onReset}
          title="初期局面へリセット"
          aria-label="初期局面へリセット"
          className="flex items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated py-2 text-rose-400 hover:bg-rose-500/15 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
