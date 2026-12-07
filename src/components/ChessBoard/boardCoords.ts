import type { Color, FileChar, RankChar, Square } from '@/engine/chessRules/types';

export const FILES: readonly FileChar[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
export const RANKS_DESC: readonly RankChar[] = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

export function getDisplayGridSquares(orientation: Color): Square[] {
  const ranks = orientation === 'w' ? RANKS_DESC : [...RANKS_DESC].reverse();
  const files = orientation === 'w' ? FILES : [...FILES].reverse();
  const result: Square[] = [];
  for (const r of ranks) {
    for (const f of files) {
      result.push(`${f}${r}` as Square);
    }
  }
  return result;
}

export function isLightSquare(square: Square): boolean {
  const fileIndex = FILES.indexOf(square[0] as FileChar);
  const rankIndex = Number(square[1]) - 1;
  return (fileIndex + rankIndex) % 2 === 1;
}

export function squareToGridCoords(square: Square, orientation: Color): { col: number; row: number } {
  const fileIndex = FILES.indexOf(square[0] as FileChar);
  const rankIndex = Number(square[1]) - 1; // 0 (rank 1) .. 7 (rank 8)
  if (orientation === 'w') {
    return { col: fileIndex, row: 7 - rankIndex };
  }
  return { col: 7 - fileIndex, row: rankIndex };
}

export function squareToCenterPercent(square: Square, orientation: Color): { x: number; y: number } {
  const { col, row } = squareToGridCoords(square, orientation);
  return {
    x: col * 100 + 50,
    y: row * 100 + 50,
  };
}
