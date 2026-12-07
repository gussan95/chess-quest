import React from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  RotateCcw,
} from 'lucide-react';
import type { LessonStep } from '@/data/schemas';

interface StepPanelProps {
  step: LessonStep;
  stepDemoIndex: number;
  stepRequiredCompleted: boolean;
  isFreeExploring: boolean;
  feedbackText: string | null;
  feedbackTone: 'neutral' | 'success' | 'error' | 'warning';
  isLastItem: boolean;
  onDemoStepTo: (index: number) => void;
  onToggleFreeExplore: () => void;
  onRetryStep: () => void;
  onNext: () => void;
}

export const StepPanel: React.FC<StepPanelProps> = ({
  step,
  stepDemoIndex,
  stepRequiredCompleted,
  isFreeExploring,
  feedbackText,
  feedbackTone,
  isLastItem,
  onDemoStepTo,
  onToggleFreeExplore,
  onRetryStep,
  onNext,
}) => {
  const hasDemo = step.demoMoves.length > 0;
  const requiresMove = Boolean(
    step.requiredMove || (step.acceptedRequiredMoves && step.acceptedRequiredMoves.length > 0),
  );
  const canProceed = !requiresMove || stepRequiredCompleted;

  return (
    <div className="flex flex-col h-full justify-between gap-3">
      <div className="space-y-2.5">
        <div className="space-y-1">
          <span className="inline-block rounded bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-300">
            解説ステップ
          </span>
          <h2 className="text-base sm:text-lg font-bold">{step.title}</h2>
          <p className="text-xs sm:text-sm text-text-secondary leading-relaxed whitespace-pre-line">
            {step.body}
          </p>
        </div>

        {/* デモ手順コントロール */}
        {hasDemo && !isFreeExploring && (
          <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-text-muted">
              <span>盤面デモ再生</span>
              <span className="font-mono">
                {stepDemoIndex} / {step.demoMoves.length} 手
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => onDemoStepTo(0)}
                disabled={stepDemoIndex === 0}
                aria-label="デモ開始局面へ"
                className="flex items-center justify-center rounded-md border border-border-subtle bg-bg-elevated py-1 disabled:opacity-35 cursor-pointer"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onDemoStepTo(stepDemoIndex - 1)}
                disabled={stepDemoIndex === 0}
                aria-label="デモを1手戻す"
                className="flex items-center justify-center rounded-md border border-border-subtle bg-bg-elevated py-1 disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onDemoStepTo(stepDemoIndex + 1)}
                disabled={stepDemoIndex >= step.demoMoves.length}
                aria-label="デモを1手進める"
                className="flex items-center justify-center rounded-md border border-border-subtle bg-bg-elevated py-1 disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onDemoStepTo(step.demoMoves.length)}
                disabled={stepDemoIndex >= step.demoMoves.length}
                aria-label="デモ最終手へ"
                className="flex items-center justify-center rounded-md border border-border-subtle bg-bg-elevated py-1 disabled:opacity-35 cursor-pointer"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* 誘導着手のプロンプト */}
        {requiresMove && !stepRequiredCompleted && !isFreeExploring && (
          <div className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-accent font-medium">
            盤面上の指定された駒を動かして、次のステップへ進みましょう。
          </div>
        )}

        {feedbackText && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
              feedbackTone === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : feedbackTone === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : feedbackTone === 'warning'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-border-subtle bg-bg-primary/60 text-text-primary'
            }`}
          >
            {feedbackText}
          </div>
        )}

        {/* 自由探索トグル（解説中に自分で動かして元に戻せる） */}
        {step.allowFreeExplore && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleFreeExplore}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                isFreeExploring
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-border-subtle bg-bg-elevated hover:bg-border-subtle text-text-secondary'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              {isFreeExploring ? '元の解説局面に戻る' : '盤面を自由に動かしてみる'}
            </button>

            {requiresMove && stepRequiredCompleted && !isFreeExploring && (
              <button
                type="button"
                onClick={onRetryStep}
                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-secondary cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                操作をやり直す
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mt-auto pt-1">
        <button
          type="button"
          onClick={onNext}
          disabled={!canProceed || isFreeExploring}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover py-2 px-4 text-sm font-bold text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <span>{isLastItem ? 'レッスンを完了する' : '次へ進む'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
