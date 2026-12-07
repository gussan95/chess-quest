import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChessBoard } from '@/components/ChessBoard/ChessBoard';
import { INITIAL_FEN } from '@/engine/chessRules';

describe('共通チェス盤コンポーネント (ChessBoard)', () => {
  it('64マスとSVG駒を描画し、Unicode駒文字を使用しない', () => {
    const { container } = render(<ChessBoard fen={INITIAL_FEN} />);
    const cells = screen.getAllByRole('gridcell');
    expect(cells).toHaveLength(64);

    // SVG駒が32個描画されていること
    const pieces = container.querySelectorAll('[data-piece]');
    expect(pieces).toHaveLength(32);
    expect(container.querySelectorAll('[data-piece] svg')).toHaveLength(32);

    // Unicode チェス文字 (U+2654〜U+265F) が一切含まれないこと
    expect(container.textContent).not.toMatch(/[\u2654-\u265F]/);
  });

  it('タップ操作で合法手表示と着手コールバックが動作する', () => {
    const onMove = vi.fn();
    render(<ChessBoard fen={INITIAL_FEN} onMove={onMove} />);

    const e2 = screen.getByTestId('square-e2');
    fireEvent.pointerDown(e2, { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerUp(e2, { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 });

    // 合法手ドット (e3, e4) が表示される
    expect(screen.getByTestId('legal-dot-e3')).toBeInTheDocument();
    expect(screen.getByTestId('legal-dot-e4')).toBeInTheDocument();

    const e4 = screen.getByTestId('square-e4');
    fireEvent.pointerDown(e4, { pointerId: 2, button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerUp(e4, { pointerId: 2, pointerType: 'mouse', clientX: 0, clientY: 0 });

    expect(onMove).toHaveBeenCalledWith({ from: 'e2', to: 'e4' });
  });

  it('allowedFromSquares が指定された場合、許可外の駒は選択できない', () => {
    render(<ChessBoard fen={INITIAL_FEN} allowedFromSquares={['d2']} />);

    // e2 をタップしても合法手が出ない
    const e2 = screen.getByTestId('square-e2');
    fireEvent.pointerDown(e2, { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerUp(e2, { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 });
    expect(screen.queryByTestId('legal-dot-e4')).not.toBeInTheDocument();

    // d2 をタップすると合法手が出る
    const d2 = screen.getByTestId('square-d2');
    fireEvent.pointerDown(d2, { pointerId: 2, button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerUp(d2, { pointerId: 2, pointerType: 'mouse', clientX: 0, clientY: 0 });
    expect(screen.getByTestId('legal-dot-d4')).toBeInTheDocument();
  });

  it('select-square / select-piece / view-only モードと矢印・ハイライトが動作する', () => {
    const onSquareSelect = vi.fn();
    const { rerender, container } = render(
      <ChessBoard
        fen={INITIAL_FEN}
        interactionMode="select-square"
        multiSelect
        selectedSquares={[]}
        arrows={[{ from: 'e2', to: 'e4', color: 'green' }]}
        highlights={[{ square: 'd4', type: 'correct' }]}
        onSquareSelect={onSquareSelect}
      />,
    );

    expect(container.querySelector('[data-highlight="correct"]')).toBeInTheDocument();
    expect(container.querySelector('svg polygon')).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByTestId('square-e4'), {
      pointerId: 1,
      button: 0,
      pointerType: 'touch',
    });
    expect(onSquareSelect).toHaveBeenCalledWith('e4', ['e4']);

    // select-piece モードでは空きマス e4 は反応せず、駒のある e2 に反応する
    const onPieceSelect = vi.fn();
    rerender(
      <ChessBoard
        fen={INITIAL_FEN}
        interactionMode="select-piece"
        selectedSquares={[]}
        onPieceSelect={onPieceSelect}
      />,
    );
    fireEvent.pointerDown(screen.getByTestId('square-e4'), {
      pointerId: 2,
      button: 0,
      pointerType: 'touch',
    });
    expect(onPieceSelect).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByTestId('square-e2'), {
      pointerId: 3,
      button: 0,
      pointerType: 'touch',
    });
    expect(onPieceSelect).toHaveBeenCalledWith('e2', ['e2']);
  });
});
