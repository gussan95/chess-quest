import React, { useEffect } from 'react';
import type { Color, PromotionPiece, Square } from '@/engine/chessRules/types';
import type { PieceSetId } from './types';
import { ChessPiece } from './pieces';
import { squareToGridCoords } from './boardCoords';

interface PromotionDialogProps {
  color: Color;
  targetSquare: Square;
  orientation: Color;
  pieceSet: PieceSetId;
  onSelect: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

const PROMOTION_OPTIONS: { piece: PromotionPiece; label: string }[] = [
  { piece: 'q', label: 'クイーン' },
  { piece: 'r', label: 'ルーク' },
  { piece: 'b', label: 'ビショップ' },
  { piece: 'n', label: 'ナイト' },
];

export const PromotionDialog: React.FC<PromotionDialogProps> = ({
  color,
  targetSquare,
  orientation,
  pieceSet,
  onSelect,
  onCancel,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const { col, row } = squareToGridCoords(targetSquare, orientation);
  const openDownward = row <= 3;

  return (
    <div
      className="absolute inset-0 z-40 bg-black/45"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label="プロモーション先の駒を選択"
    >
      <div
        className="absolute w-[12.5%] flex flex-col rounded-md overflow-hidden shadow-2xl border border-slate-500/70 bg-slate-100 dark:bg-slate-800"
        style={{
          left: `${col * 12.5}%`,
          top: openDownward ? `${row * 12.5}%` : undefined,
          bottom: openDownward ? undefined : `${(7 - row) * 12.5}%`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {(openDownward ? PROMOTION_OPTIONS : [...PROMOTION_OPTIONS].reverse()).map(({ piece, label }) => (
          <button
            key={piece}
            type="button"
            onClick={() => onSelect(piece)}
            title={label}
            aria-label={label}
            className="aspect-square w-full p-1 hover:bg-emerald-500/30 active:bg-emerald-500/50 transition-colors cursor-pointer flex items-center justify-center"
          >
            <ChessPiece color={color} type={piece} pieceSet={pieceSet} />
          </button>
        ))}
      </div>
    </div>
  );
};
