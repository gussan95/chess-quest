import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  Play,
  RotateCcw,
  SkipForward,
  Undo2,
} from 'lucide-react';
import type { Question } from '@/data/schemas';
import type { Square, UciMove } from '@/engine/chessRules/types';
import type { HintDisplayResult } from '@/engine/lesson/evaluators/types';
import type { SessionAnswerState } from '@/storage/database/types';
import { HintPanel } from './HintPanel';

interface QuestionPanelProps {
  question: Question;
  answerState: SessionAnswerState;
  attemptCount: number;
  maxHintLevelUsed: 0 | 1 | 2 | 3;
  activeHint: HintDisplayResult | null;
  selectedSquares: Square[];
  selectedOptionIds: string[];
  moveHistoryCount: number;
  feedbackText: string | null;
  feedbackTone: 'neutral' | 'success' | 'error' | 'warning';
  isLastItem: boolean;
  onSubmitSquares: () => void;
  onToggleOption: (optionId: string, multi: boolean) => void;
  onSubmitOptions: () => void;
  onPlaySuggestedLine?: (line: UciMove[]) => void;
  onCompleteFreeStudy: () => void;
  onRequestHint: () => void;
  onRevealSolution: () => void;
  onRetryQuestion: () => void;
  onUndoMove: () => void;
  onSkip: () => void;
  onNext: () => void;
}

const TYPE_LABELS: Record<Question['type'], string> = {
  'single-move': '単一着手問題 (Type A)',
  sequence: '連続着手問題 (Type B)',
  'select-square': 'マス選択問題 (Type C)',
  'select-piece': '駒選択問題 (Type D)',
  'multiple-choice': '選択式問題 (Type E)',
  predict: '予測問題 (Type F)',
  practice: '実践型問題 (Type G)',
  'free-study': '自由研究 (Type H)',
};

export const QuestionPanel: React.FC<QuestionPanelProps> = ({
  question,
  answerState,
  attemptCount,
  maxHintLevelUsed,
  activeHint,
  selectedSquares,
  selectedOptionIds,
  moveHistoryCount,
  feedbackText,
  feedbackTone,
  isLastItem,
  onSubmitSquares,
  onToggleOption,
  onSubmitOptions,
  onPlaySuggestedLine,
  onCompleteFreeStudy,
  onRequestHint,
  onRevealSolution,
  onRetryQuestion,
  onUndoMove,
  onSkip,
  onNext,
}) => {
  const isFinished =
    answerState === 'solved' || answerState === 'revealed' || answerState === 'skipped';

  const isMultiChoice =
    (question.type === 'multiple-choice' && question.correctOptionIds.length > 1) ||
    (question.type === 'predict' &&
      question.answerMode === 'choice' &&
      (question.correctOptionIds?.length ?? 0) > 1);

  const choiceOptions =
    question.type === 'multiple-choice'
      ? question.options
      : question.type === 'predict' && question.answerMode === 'choice'
        ? (question.options ?? [])
        : [];

  return (
    <div className="flex flex-col h-full justify-between gap-2.5">
      <div className="space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-block rounded bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
              {TYPE_LABELS[question.type]}
            </span>
            {attemptCount > 0 && (
              <span className="text-[11px] text-text-muted font-mono">
                試行回数: {attemptCount}回
              </span>
            )}
          </div>

          <p className="text-xs sm:text-sm font-semibold leading-relaxed">
            {question.instruction}
          </p>

          {question.type === 'predict' && question.answerMode === 'move' && !isFinished && (
            <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300">
              盤面上で「相手の駒」を直接動かして次手を予測してください。
            </div>
          )}
        </div>

        {/* Type C / Type D: マス・駒選択の確定UI */}
        {(question.type === 'select-square' || question.type === 'select-piece') && !isFinished && (
          <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-2.5 space-y-2">
            <div className="text-xs text-text-secondary">
              選択中（{question.multiSelect ? '複数選択可' : '1つ選択'}）：
              <span className="ml-1.5 font-mono font-bold text-text-primary">
                {selectedSquares.length > 0 ? selectedSquares.join(', ') : '未選択'}
              </span>
            </div>
            <button
              type="button"
              onClick={onSubmitSquares}
              disabled={selectedSquares.length === 0}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover py-1.5 text-xs font-bold text-slate-950 disabled:opacity-40 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              回答を確定する
            </button>
          </div>
        )}

        {/* Type E / Type F (choice): 選択肢UI */}
        {choiceOptions.length > 0 && (
          <div className="space-y-1.5">
            {choiceOptions.map((opt) => {
              const isSelected = selectedOptionIds.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isFinished}
                  onClick={() => onToggleOption(opt.id, isMultiChoice)}
                  className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer disabled:cursor-default ${
                    isSelected
                      ? 'border-accent bg-accent/15 text-text-primary font-semibold'
                      : 'border-border-subtle bg-bg-primary/60 text-text-secondary hover:bg-bg-elevated'
                  }`}
                >
                  <span className="mr-2 font-mono text-[11px]">
                    {isMultiChoice ? (isSelected ? '[✓]' : '[ ]') : isSelected ? '(●)' : '( )'}
                  </span>
                  {opt.label}
                </button>
              );
            })}
            {!isFinished && (
              <button
                type="button"
                onClick={onSubmitOptions}
                disabled={selectedOptionIds.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover py-1.5 text-xs font-bold text-slate-950 disabled:opacity-40 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                この選択で回答する
              </button>
            )}
          </div>
        )}

        {/* Type G: 実践目標 & unsupported時の1手戻す */}
        {question.type === 'practice' && !isFinished && (
          <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-2.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-text-secondary">
              <span>達成目標: {question.successConditions.goal}</span>
              {question.successConditions.maxMoves && (
                <span className="font-mono">
                  手数: {Math.floor(moveHistoryCount / 2)} / {question.successConditions.maxMoves}
                </span>
              )}
            </div>
            {answerState === 'unsupported' && moveHistoryCount > 0 && (
              <button
                type="button"
                onClick={onUndoMove}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 px-2.5 py-1 text-xs font-semibold text-amber-300 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                1手戻して別の手を試す
              </button>
            )}
          </div>
        )}

        {/* Type H: 自由研究 */}
        {question.type === 'free-study' && !isFinished && (
          <div className="rounded-lg border border-border-subtle bg-bg-primary/60 p-2.5 space-y-2 text-xs">
            {question.suggestedLines.length > 0 && onPlaySuggestedLine && (
              <div className="space-y-1">
                <div className="text-text-muted font-medium">推奨検討ライン（クリックで再現）:</div>
                <div className="flex flex-wrap gap-1.5">
                  {question.suggestedLines.map((line, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onPlaySuggestedLine(line)}
                      className="inline-flex items-center gap-1 rounded bg-bg-elevated hover:bg-border-subtle px-2 py-1 font-mono text-[11px] cursor-pointer"
                    >
                      <Play className="w-3 h-3 text-accent" />
                      ライン {idx + 1}: {line.join(' ')}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={onCompleteFreeStudy}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              研究を完了して次へ
            </button>
          </div>
        )}

        {/* フィードバック・解説 */}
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

        {/* 回答後の補足解説 */}
        {isFinished && feedbackText !== question.explanation && (
          <div className="rounded-lg border border-border-subtle bg-bg-primary/40 px-3 py-2 text-xs text-text-secondary leading-relaxed">
            <span className="font-semibold text-text-primary mr-1">解説:</span>
            {question.explanation}
          </div>
        )}

        {/* 段階ヒント */}
        {!isFinished && question.type !== 'free-study' && (
          <HintPanel
            maxHintLevelUsed={maxHintLevelUsed}
            activeHint={activeHint}
            onRequestHint={onRequestHint}
          />
        )}
      </div>

      {/* 下部アクション領域 */}
      <div className="mt-auto space-y-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          {(moveHistoryCount > 0 || isFinished || answerState === 'incorrect') && (
            <button
              type="button"
              onClick={onRetryQuestion}
              className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-secondary cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              やり直す
            </button>
          )}

          {!isFinished && question.type !== 'free-study' && (
            <button
              type="button"
              onClick={onRevealSolution}
              className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-secondary cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              解答を見る
            </button>
          )}

          {!isFinished && question.allowSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-muted cursor-pointer ml-auto"
            >
              <SkipForward className="w-3.5 h-3.5" />
              スキップ
            </button>
          )}
        </div>

        {isFinished && (
          <button
            type="button"
            onClick={onNext}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover py-2 px-4 text-sm font-bold text-slate-950 cursor-pointer"
          >
            <span>{isLastItem ? 'レッスンを完了する' : '次の問題・ステップへ'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
