import type { BoardThemeId, SquareHighlightType } from './types';

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  lightSquare: string;
  darkSquare: string;
  lastMoveLight: string;
  lastMoveDark: string;
  selectedSquare: string;
  coordOnLight: string;
  coordOnDark: string;
  legalDot: string;
  legalCaptureRing: string;
  dragTargetRing: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  'classic-green': {
    id: 'classic-green',
    name: 'クラシックグリーン',
    lightSquare: '#eeeed2',
    darkSquare: '#769656',
    lastMoveLight: '#f6f669',
    lastMoveDark: '#baca44',
    selectedSquare: 'rgba(255, 255, 102, 0.55)',
    coordOnLight: '#769656',
    coordOnDark: '#eeeed2',
    legalDot: 'rgba(0, 0, 0, 0.22)',
    legalCaptureRing: 'rgba(0, 0, 0, 0.24)',
    dragTargetRing: 'rgba(255, 255, 255, 0.65)',
  },
  'slate-blue': {
    id: 'slate-blue',
    name: 'スレートブルー',
    lightSquare: '#e2e8f0',
    darkSquare: '#5e7a99',
    lastMoveLight: '#fde68a',
    lastMoveDark: '#cbb864',
    selectedSquare: 'rgba(250, 204, 21, 0.45)',
    coordOnLight: '#475569',
    coordOnDark: '#e2e8f0',
    legalDot: 'rgba(15, 23, 42, 0.24)',
    legalCaptureRing: 'rgba(15, 23, 42, 0.26)',
    dragTargetRing: 'rgba(255, 255, 255, 0.72)',
  },
  'walnut-wood': {
    id: 'walnut-wood',
    name: 'ウォルナットウッド',
    lightSquare: '#f0d9b5',
    darkSquare: '#b58863',
    lastMoveLight: '#f7ec75',
    lastMoveDark: '#dac34b',
    selectedSquare: 'rgba(245, 158, 11, 0.45)',
    coordOnLight: '#9a6b47',
    coordOnDark: '#f0d9b5',
    legalDot: 'rgba(67, 40, 24, 0.25)',
    legalCaptureRing: 'rgba(67, 40, 24, 0.28)',
    dragTargetRing: 'rgba(255, 255, 255, 0.7)',
  },
};

export const HIGHLIGHT_COLORS: Record<Exclude<SquareHighlightType, 'last-move' | 'custom'>, string> = {
  selected: 'rgba(250, 204, 21, 0.5)',
  correct: 'rgba(34, 197, 94, 0.58)',
  incorrect: 'rgba(239, 68, 68, 0.6)',
  hint: 'rgba(59, 130, 246, 0.55)',
  info: 'rgba(168, 85, 247, 0.48)',
  attack: 'rgba(249, 115, 22, 0.55)',
  defense: 'rgba(6, 182, 212, 0.52)',
};

export const ARROW_PALETTE: Record<string, string> = {
  green: '#22c55e',
  blue: '#3b82f6',
  red: '#ef4444',
  amber: '#f59e0b',
  cyan: '#06b6d4',
};
