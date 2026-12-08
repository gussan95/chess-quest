import { useEffect, useState, type RefObject } from 'react';

export interface FitSquareOptions {
  minSize?: number;
  maxSize?: number;
  /** 周囲のパディングや枠線分を差し引く余白(px) */
  padding?: number;
}

/**
 * コンテナ要素の縦横サイズを ResizeObserver で計測し、
 * はみ出さずに収まる正方形の一辺サイズ(px)を返す。
 * jsdom などサイズ0環境では null を返し、CSS フォールバックに委ねる。
 */
export function useFitSquareSize(
  containerRef: RefObject<HTMLElement | null>,
  options: FitSquareOptions = {},
): number | null {
  const { minSize = 220, maxSize = 640, padding = 0 } = options;
  const [size, setSize] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = (width: number, height: number) => {
      if (width <= 0 || height <= 0) {
        setSize(null);
        return;
      }
      const raw = Math.floor(Math.min(width, height) - padding);
      if (raw <= 0) {
        setSize(null);
        return;
      }
      const clamped = Math.max(minSize, Math.min(maxSize, raw));
      setSize((prev) => (prev === clamped ? prev : clamped));
    };

    const rect = el.getBoundingClientRect();
    update(rect.width, rect.height);

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      update(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, [containerRef, minSize, maxSize, padding]);

  return size;
}
