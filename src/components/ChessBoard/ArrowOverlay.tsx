import React from 'react';
import type { Color } from '@/engine/chessRules/types';
import type { BoardArrow } from './types';
import { squareToCenterPercent } from './boardCoords';
import { ARROW_PALETTE } from './themes';

interface ArrowOverlayProps {
  arrows: BoardArrow[];
  orientation: Color;
}

export const ArrowOverlay: React.FC<ArrowOverlayProps> = ({ arrows, orientation }) => {
  if (arrows.length === 0) return null;

  return (
    <svg
      viewBox="0 0 800 800"
      className="pointer-events-none absolute inset-0 h-full w-full z-20"
      aria-hidden="true"
    >
      {arrows.map((arrow, idx) => {
        if (arrow.from === arrow.to) return null;
        const start = squareToCenterPercent(arrow.from, orientation);
        const end = squareToCenterPercent(arrow.to, orientation);
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const length = Math.hypot(dx, dy);
        if (length === 0) return null;

        const ux = dx / length;
        const uy = dy / length;

        const strokeColor = ARROW_PALETTE[arrow.color ?? 'green'] ?? arrow.color ?? '#22c55e';
        const opacity = arrow.opacity ?? 0.82;

        // 開始点はマス中央からわずかに進め、先端は矢頭分の余白を確保
        const startOffset = 14;
        const headLength = 26;
        const headWidth = 22;
        const shaftWidth = 11;

        const sx = start.x + ux * startOffset;
        const sy = start.y + uy * startOffset;
        const tipX = end.x - ux * 6;
        const tipY = end.y - uy * 6;
        const lineEndX = tipX - ux * (headLength - 4);
        const lineEndY = tipY - uy * (headLength - 4);

        const perpX = -uy;
        const perpY = ux;
        const baseX = tipX - ux * headLength;
        const baseY = tipY - uy * headLength;

        const p1x = baseX + perpX * (headWidth / 2);
        const p1y = baseY + perpY * (headWidth / 2);
        const p2x = baseX - perpX * (headWidth / 2);
        const p2y = baseY - perpY * (headWidth / 2);

        return (
          <g key={`${arrow.from}-${arrow.to}-${idx}`} opacity={opacity}>
            <line
              x1={sx}
              y1={sy}
              x2={lineEndX}
              y2={lineEndY}
              stroke={strokeColor}
              strokeWidth={shaftWidth}
              strokeLinecap="round"
            />
            <polygon points={`${tipX},${tipY} ${p1x},${p1y} ${p2x},${p2y}`} fill={strokeColor} />
          </g>
        );
      })}
    </svg>
  );
};
