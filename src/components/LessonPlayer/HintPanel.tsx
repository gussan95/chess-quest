import React from 'react';
import { Lightbulb } from 'lucide-react';
import type { HintDisplayResult } from '@/engine/lesson/evaluators/types';

interface HintPanelProps {
  maxHintLevelUsed: 0 | 1 | 2 | 3;
  activeHint: HintDisplayResult | null;
  disabled?: boolean;
  onRequestHint: () => void;
}

const LEVEL_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Level 1（考え方）',
  2: 'Level 2（対象の駒・マス）',
  3: 'Level 3（正解の提示）',
};

export const HintPanel: React.FC<HintPanelProps> = ({
  maxHintLevelUsed,
  activeHint,
  disabled = false,
  onRequestHint,
}) => {
  const nextLevel = Math.min(3, maxHintLevelUsed + 1) as 1 | 2 | 3;

  return (
    <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-2.5 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
          <Lightbulb className="w-3.5 h-3.5" />
          <span>段階的ヒント ({maxHintLevelUsed}/3)</span>
        </div>
        <button
          type="button"
          onClick={onRequestHint}
          disabled={disabled || maxHintLevelUsed >= 3}
          className="rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[11px] font-medium text-amber-300 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          {maxHintLevelUsed >= 3
            ? '最大ヒント表示済み'
            : maxHintLevelUsed === 0
              ? 'ヒントを見る (Level 1)'
              : `次のヒント (${LEVEL_LABELS[nextLevel]})`}
        </button>
      </div>

      {activeHint && (
        <div className="rounded-md bg-amber-500/10 border border-amber-500/25 px-2.5 py-1.5 text-xs text-text-primary leading-relaxed">
          <span className="font-bold text-amber-300 mr-1.5">
            {LEVEL_LABELS[activeHint.level]}:
          </span>
          <span>{activeHint.text}</span>
        </div>
      )}
    </div>
  );
};
