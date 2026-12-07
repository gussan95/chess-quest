import React from 'react';
import type { Color, PieceType } from '@/engine/chessRules/types';
import type { PieceSetId } from '../types';
import { StauntonPieceSvg } from './StauntonPieces';

export interface PieceSetDefinition {
  id: PieceSetId;
  name: string;
  renderPiece: (props: { color: Color; type: PieceType; className?: string }) => React.ReactNode;
}

export const PIECE_SETS: Record<PieceSetId, PieceSetDefinition> = {
  'staunton-classic': {
    id: 'staunton-classic',
    name: 'スタントン・クラシック',
    renderPiece: ({ color, type, className }) => (
      <StauntonPieceSvg color={color} type={type} variant="staunton-classic" className={className} />
    ),
  },
  'staunton-modern': {
    id: 'staunton-modern',
    name: 'スタントン・モダン',
    renderPiece: ({ color, type, className }) => (
      <StauntonPieceSvg color={color} type={type} variant="staunton-modern" className={className} />
    ),
  },
};

export const ChessPiece: React.FC<{
  color: Color;
  type: PieceType;
  pieceSet?: PieceSetId;
  className?: string;
}> = ({ color, type, pieceSet = 'staunton-classic', className }) => {
  const def = PIECE_SETS[pieceSet] ?? PIECE_SETS['staunton-classic'];
  return <>{def.renderPiece({ color, type, className })}</>;
};
