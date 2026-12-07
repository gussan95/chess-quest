import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBoardPieces, getLegalMovesBySquare, getTurnFromFen } from '@/engine/chessRules';
import type { Color, LegalMove, PieceOnBoard, PromotionPiece, Square } from '@/engine/chessRules/types';
import { ArrowOverlay } from './ArrowOverlay';
import { FILES, getDisplayGridSquares, isLightSquare, RANKS_DESC, squareToGridCoords } from './boardCoords';
import { ChessPiece } from './pieces';
import { PromotionDialog } from './PromotionDialog';
import { BOARD_THEMES, HIGHLIGHT_COLORS } from './themes';
import type { ChessBoardProps, SquareHighlight } from './types';

interface DragState {
  from: Square;
  piece: PieceOnBoard;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  hasMoved: boolean;
  hoveredSquare: Square | null;
}

interface PendingPromotion {
  from: Square;
  to: Square;
  color: Color;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation = 'w',
  interactionMode = 'move',
  disabled = false,
  allowedFromSquares,
  playableColor = 'both',
  legalMovesBySquare: externalLegalMoves,
  lastMove = null,
  checkSquare = null,
  arrows = [],
  highlights = [],
  selectedSquares = [],
  multiSelect = false,
  boardTheme = 'classic-green',
  pieceSet = 'staunton-classic',
  showCoordinates = true,
  animationDurationMs = 150,
  onMove,
  onSquareSelect,
  onPieceSelect,
  className = '',
}) => {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedFrom, setSelectedFrom] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const skipNextAnimationRef = useRef(false);

  const theme = BOARD_THEMES[boardTheme] ?? BOARD_THEMES['classic-green'];
  const turn = useMemo(() => getTurnFromFen(fen), [fen]);

  const pieces = useMemo(() => {
    try {
      return getBoardPieces(fen);
    } catch {
      return [];
    }
  }, [fen]);

  const pieceMap = useMemo(() => {
    const map = new Map<Square, PieceOnBoard>();
    for (const p of pieces) {
      map.set(p.square, p);
    }
    return map;
  }, [pieces]);

  const legalMovesMap = useMemo(() => {
    if (externalLegalMoves) return externalLegalMoves;
    try {
      return getLegalMovesBySquare(fen);
    } catch {
      return {};
    }
  }, [fen, externalLegalMoves]);

  // 局面が変わったら選択・ドラッグ・保留中プロモーションをリセット
  useEffect(() => {
    setSelectedFrom(null);
    setDragState(null);
    setPendingPromotion(null);
  }, [fen]);

  const gridSquares = useMemo(() => getDisplayGridSquares(orientation), [orientation]);

  const canOperateSquarePiece = useCallback(
    (piece: PieceOnBoard | undefined): boolean => {
      if (!piece || disabled || interactionMode !== 'move') return false;
      if (playableColor === 'none') return false;
      if (playableColor !== 'both' && piece.color !== playableColor) return false;
      if (piece.color !== turn) return false;
      if (allowedFromSquares && !allowedFromSquares.includes(piece.square)) return false;
      return true;
    },
    [disabled, interactionMode, playableColor, turn, allowedFromSquares],
  );

  const activeLegalTargets = useMemo(() => {
    const activeFrom = dragState?.hasMoved ? dragState.from : selectedFrom;
    if (!activeFrom) return new Map<Square, LegalMove[]>();
    const moves = legalMovesMap[activeFrom] ?? [];
    const map = new Map<Square, LegalMove[]>();
    for (const m of moves) {
      const list = map.get(m.to) ?? [];
      list.push(m);
      map.set(m.to, list);
    }
    return map;
  }, [dragState, selectedFrom, legalMovesMap]);

  const highlightMap = useMemo(() => {
    const map = new Map<Square, SquareHighlight[]>();
    for (const h of highlights) {
      const list = map.get(h.square) ?? [];
      list.push(h);
      map.set(h.square, list);
    }
    return map;
  }, [highlights]);

  const clientPointToSquare = useCallback(
    (clientX: number, clientY: number): Square | null => {
      const el = boardRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }
      const col = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
      const row = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));
      const file = orientation === 'w' ? FILES[col] : FILES[7 - col];
      const rank = orientation === 'w' ? RANKS_DESC[row] : RANKS_DESC[7 - row];
      return `${file}${rank}` as Square;
    },
    [orientation],
  );

  const attemptMove = useCallback(
    (from: Square, to: Square, viaDrag: boolean) => {
      const candidates = (legalMovesMap[from] ?? []).filter((m) => m.to === to);
      if (candidates.length === 0) return false;

      if (viaDrag) {
        skipNextAnimationRef.current = true;
      }

      const needsPromotion = candidates.some((m) => m.promotion !== undefined);
      if (needsPromotion) {
        const piece = pieceMap.get(from);
        setPendingPromotion({
          from,
          to,
          color: piece?.color ?? turn,
        });
        setSelectedFrom(null);
        return true;
      }

      setSelectedFrom(null);
      onMove?.({ from, to });
      return true;
    },
    [legalMovesMap, pieceMap, turn, onMove],
  );

  const handleTapOnSquare = useCallback(
    (square: Square) => {
      if (disabled || interactionMode === 'view-only') return;

      if (interactionMode === 'select-square') {
        const exists = selectedSquares.includes(square);
        const next = multiSelect
          ? exists
            ? selectedSquares.filter((s) => s !== square)
            : [...selectedSquares, square]
          : exists
            ? []
            : [square];
        onSquareSelect?.(square, next);
        return;
      }

      if (interactionMode === 'select-piece') {
        if (!pieceMap.has(square)) return;
        const exists = selectedSquares.includes(square);
        const next = multiSelect
          ? exists
            ? selectedSquares.filter((s) => s !== square)
            : [...selectedSquares, square]
          : exists
            ? []
            : [square];
        onPieceSelect?.(square, next);
        return;
      }

      // interactionMode === 'move'
      if (selectedFrom) {
        if (selectedFrom === square) {
          setSelectedFrom(null);
          return;
        }
        if (attemptMove(selectedFrom, square, false)) {
          return;
        }
      }

      const clickedPiece = pieceMap.get(square);
      if (canOperateSquarePiece(clickedPiece)) {
        setSelectedFrom(square);
      } else {
        setSelectedFrom(null);
      }
    },
    [
      disabled,
      interactionMode,
      selectedSquares,
      multiSelect,
      onSquareSelect,
      onPieceSelect,
      pieceMap,
      selectedFrom,
      attemptMove,
      canOperateSquarePiece,
    ],
  );

  const resolveSquareFromEvent = useCallback(
    (e: React.PointerEvent<HTMLDivElement>): Square | null => {
      const byCoords = clientPointToSquare(e.clientX, e.clientY);
      if (byCoords) return byCoords;
      const target = e.target as Element | null;
      const sq = target?.closest?.('[data-square]')?.getAttribute('data-square');
      return (sq as Square) ?? null;
    },
    [clientPointToSquare],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (disabled || interactionMode === 'view-only') return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (pendingPromotion) return;

      const square = resolveSquareFromEvent(e);
      if (!square) return;

      if (interactionMode === 'select-square' || interactionMode === 'select-piece') {
        handleTapOnSquare(square);
        return;
      }

      const piece = pieceMap.get(square);
      // 既に選択中の駒の合法先をタップしようとしている場合はタップ移動優先
      if (selectedFrom && activeLegalTargets.has(square)) {
        handleTapOnSquare(square);
        return;
      }

      if (!canOperateSquarePiece(piece) || !piece) {
        handleTapOnSquare(square);
        return;
      }

      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragState({
        from: square,
        piece,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        currentX: e.clientX,
        currentY: e.clientY,
        hasMoved: false,
        hoveredSquare: square,
      });
    },
    [
      disabled,
      interactionMode,
      pendingPromotion,
      resolveSquareFromEvent,
      handleTapOnSquare,
      pieceMap,
      selectedFrom,
      activeLegalTargets,
      canOperateSquarePiece,
    ],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      const hasMoved = dragState.hasMoved || dist > 5;
      const hoveredSquare = clientPointToSquare(e.clientX, e.clientY);

      setDragState((prev) =>
        prev
          ? {
              ...prev,
              currentX: e.clientX,
              currentY: e.clientY,
              hasMoved,
              hoveredSquare,
            }
          : null,
      );
    },
    [dragState, clientPointToSquare],
  );

  const handlePointerUpOrCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;

      const dropSquare = clientPointToSquare(e.clientX, e.clientY);
      const currentDrag = dragState;
      setDragState(null);

      if (e.type === 'pointercancel') {
        return;
      }

      if (!currentDrag.hasMoved) {
        // タップとして処理
        handleTapOnSquare(currentDrag.from);
        return;
      }

      if (dropSquare && dropSquare !== currentDrag.from) {
        attemptMove(currentDrag.from, dropSquare, true);
      }
    },
    [dragState, clientPointToSquare, handleTapOnSquare, attemptMove],
  );

  // 着手アニメーション用オフセット算出
  const animationMeta = useMemo(() => {
    const shouldSkip = skipNextAnimationRef.current;
    skipNextAnimationRef.current = false;

    if (
      shouldSkip ||
      !lastMove ||
      lastMove.animated === false ||
      animationDurationMs <= 0
    ) {
      return null;
    }

    const fromCoords = squareToGridCoords(lastMove.from, orientation);
    const toCoords = squareToGridCoords(lastMove.to, orientation);
    const dx = (fromCoords.col - toCoords.col) * 100;
    const dy = (fromCoords.row - toCoords.row) * 100;

    return {
      targetSquare: lastMove.to,
      style: {
        '--cq-from-x': `${dx}%`,
        '--cq-from-y': `${dy}%`,
        '--cq-anim-duration': `${animationDurationMs}ms`,
      } as React.CSSProperties,
    };
  }, [lastMove, orientation, animationDurationMs]);

  // ドラッグ中のフローティング駒位置（盤面要素相対 px）
  const floatingDragPos = useMemo(() => {
    if (!dragState?.hasMoved || !boardRef.current) return null;
    const rect = boardRef.current.getBoundingClientRect();
    const squareSize = rect.width / 8;
    const touchOffsetY = dragState.pointerType === 'touch' ? -squareSize * 0.35 : 0;
    return {
      x: dragState.currentX - rect.left - squareSize / 2,
      y: dragState.currentY - rect.top - squareSize / 2 + touchOffsetY,
      size: squareSize,
    };
  }, [dragState]);

  const activeBoardSelected = dragState?.hasMoved ? dragState.from : selectedFrom;

  return (
    <div
      ref={boardRef}
      role="grid"
      aria-label="チェス盤"
      data-testid="chess-board"
      style={{ touchAction: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative aspect-square w-full select-none overflow-hidden rounded-lg shadow-xl border border-border-subtle ${className}`}
    >
      <div className="grid h-full w-full grid-cols-8 grid-rows-8">
        {gridSquares.map((square, index) => {
          const light = isLightSquare(square);
          const isLastMoveSquare =
            lastMove && (lastMove.from === square || lastMove.to === square);
          const isSelectedMoveOrigin = activeBoardSelected === square;
          const isModeSelected = selectedSquares.includes(square);
          const piece = pieceMap.get(square);
          const isLegalTarget = activeLegalTargets.has(square);
          const isDragHoveredTarget =
            dragState?.hasMoved && dragState.hoveredSquare === square && isLegalTarget;
          const isCheck = checkSquare === square;
          const squareHighlights = highlightMap.get(square) ?? [];

          let baseBg = light ? theme.lightSquare : theme.darkSquare;
          if (isLastMoveSquare) {
            baseBg = light ? theme.lastMoveLight : theme.lastMoveDark;
          }

          const row = Math.floor(index / 8);
          const col = index % 8;
          const coordColor = light ? theme.coordOnLight : theme.coordOnDark;
          const isBeingDraggedOrigin = dragState?.hasMoved && dragState.from === square;

          const animProps =
            animationMeta && animationMeta.targetSquare === square
              ? { style: animationMeta.style, className: 'cq-piece-animate' }
              : null;

          return (
            <div
              key={square}
              role="gridcell"
              data-square={square}
              data-testid={`square-${square}`}
              style={{ backgroundColor: baseBg }}
              className="relative flex items-center justify-center"
            >
              {/* 選択中ハイライト */}
              {(isSelectedMoveOrigin || isModeSelected) && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{ backgroundColor: theme.selectedSquare }}
                />
              )}

              {/* 教材・解析用カスタムハイライト */}
              {squareHighlights.map((h, i) => {
                const bg =
                  h.type === 'custom'
                    ? (h.color ?? 'rgba(59, 130, 246, 0.5)')
                    : h.type === 'last-move'
                      ? (light ? theme.lastMoveLight : theme.lastMoveDark)
                      : HIGHLIGHT_COLORS[h.type];
                return (
                  <div
                    key={`${h.type}-${i}`}
                    data-highlight={h.type}
                    className="pointer-events-none absolute inset-0"
                    style={{ backgroundColor: bg }}
                  />
                );
              })}

              {/* チェック時のキング赤放射 */}
              {isCheck && (
                <div
                  data-testid="check-indicator"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(239,68,68,0.92) 0%, rgba(220,38,38,0.65) 55%, rgba(185,28,28,0) 80%)',
                  }}
                />
              )}

              {/* ドラッグ中のドロップ先強調リング */}
              {isDragHoveredTarget && (
                <div
                  className="pointer-events-none absolute inset-0 z-10"
                  style={{ boxShadow: `inset 0 0 0 3px ${theme.dragTargetRing}` }}
                />
              )}

              {/* 座標表示 */}
              {showCoordinates && col === 0 && (
                <span
                  className="pointer-events-none absolute left-0.5 top-0.5 text-[10px] sm:text-xs font-bold leading-none"
                  style={{ color: coordColor }}
                >
                  {square[1]}
                </span>
              )}
              {showCoordinates && row === 7 && (
                <span
                  className="pointer-events-none absolute right-0.5 bottom-0.5 text-[10px] sm:text-xs font-bold leading-none"
                  style={{ color: coordColor }}
                >
                  {square[0]}
                </span>
              )}

              {/* 駒 SVG */}
              {piece && (
                <div
                  key={`${square}-${piece.color}${piece.type}-${lastMove?.from ?? ''}-${lastMove?.to ?? ''}`}
                  data-piece={`${piece.color}${piece.type}`}
                  style={animProps?.style}
                  className={`relative z-10 h-[86%] w-[86%] ${animProps?.className ?? ''} ${
                    isBeingDraggedOrigin ? 'opacity-25' : 'opacity-100'
                  } ${canOperateSquarePiece(piece) ? 'cursor-grab active:cursor-grabbing' : ''}`}
                >
                  <ChessPiece color={piece.color} type={piece.type} pieceSet={pieceSet} />
                </div>
              )}

              {/* 合法手インジケータ */}
              {isLegalTarget && !piece && (
                <div
                  data-testid={`legal-dot-${square}`}
                  className="pointer-events-none relative z-10 h-[30%] w-[30%] rounded-full"
                  style={{ backgroundColor: theme.legalDot }}
                />
              )}
              {isLegalTarget && piece && (
                <div
                  data-testid={`legal-capture-${square}`}
                  className="pointer-events-none absolute inset-[6%] z-10 rounded-full border-[5px]"
                  style={{ borderColor: theme.legalCaptureRing }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* 矢印オーバーレイ */}
      <ArrowOverlay arrows={arrows} orientation={orientation} />

      {/* ドラッグ追従フローティング駒 */}
      {dragState?.hasMoved && floatingDragPos && (
        <div
          className="pointer-events-none absolute left-0 top-0 z-30"
          style={{
            width: `${floatingDragPos.size}px`,
            height: `${floatingDragPos.size}px`,
            transform: `translate3d(${floatingDragPos.x}px, ${floatingDragPos.y}px, 0) scale(1.12)`,
          }}
        >
          <ChessPiece
            color={dragState.piece.color}
            type={dragState.piece.type}
            pieceSet={pieceSet}
          />
        </div>
      )}

      {/* プロモーション選択ダイアログ */}
      {pendingPromotion && (
        <PromotionDialog
          color={pendingPromotion.color}
          targetSquare={pendingPromotion.to}
          orientation={orientation}
          pieceSet={pieceSet}
          onSelect={(promotion: PromotionPiece) => {
            const { from, to } = pendingPromotion;
            setPendingPromotion(null);
            onMove?.({ from, to, promotion });
          }}
          onCancel={() => setPendingPromotion(null)}
        />
      )}
    </div>
  );
};
