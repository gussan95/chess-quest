import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCheck,
  FlipVertical2,
  RotateCcw,
} from 'lucide-react';
import { ChessBoard } from '@/components/ChessBoard/ChessBoard';
import type {
  BoardArrow,
  BoardInteractionMode,
  SquareHighlight,
} from '@/components/ChessBoard/types';
import type { Lesson } from '@/data/schemas';
import {
  createTimeline,
  evaluateGameStatus,
  getCurrentFen,
  getCurrentLastMove,
  getTurnFromFen,
  playMoveOnTimeline,
} from '@/engine/chessRules';
import type { GameTimelineState } from '@/engine/chessRules/gameTimeline';
import type { Color, PromotionPiece, Square, UciMove } from '@/engine/chessRules/types';
import {
  computeLessonCompletionSummary,
  createFreshLessonSession,
  type LessonSessionState,
  moveToItemAtIndex,
  requestQuestionHint,
  restoreLessonSession,
  retryCurrentItem,
  revealQuestionSolution,
  type SessionRestoreStatus,
  skipCurrentItem,
  stepDemoTo,
  submitQuestionAnswer,
  submitStepRequiredMove,
  toSessionSnapshot,
  undoLastUserMoveInItem,
  updateDraftSelection,
} from '@/engine/lesson/lessonSession';
import { useSettings } from '@/hooks/useSettings';
import { db } from '@/storage/database/db';
import type { LessonSessionSnapshot } from '@/storage/database/types';
import { SessionPersistenceQueue } from '@/storage/repositories/lessonSessionRepository';
import { upsertLessonProgress } from '@/storage/repositories/progressRepository';
import {
  recordQuestionAttempt,
  recordQuestionHistory,
} from '@/storage/repositories/questionHistoryRepository';
import { scheduleLessonReview } from '@/storage/repositories/reviewQueueRepository';
import { playChessSound } from '@/utils/sound';
import { LessonSummary } from './LessonSummary';
import { QuestionPanel } from './QuestionPanel';
import { StepPanel } from './StepPanel';

interface LessonPlayerProps {
  lesson: Lesson;
  initialSnapshot: LessonSessionSnapshot | null;
  nextLesson: Lesson | null;
  onManualSkipLesson?: () => Promise<void>;
}

export const LessonPlayer: React.FC<LessonPlayerProps> = ({
  lesson,
  initialSnapshot,
  nextLesson,
  onManualSkipLesson,
}) => {
  const { settings } = useSettings();
  const persistenceQueueRef = useRef<SessionPersistenceQueue>(new SessionPersistenceQueue(db));

  const initialRestored = useMemo(
    () => restoreLessonSession(lesson, initialSnapshot),
    [lesson, initialSnapshot],
  );

  const [session, setSession] = useState<LessonSessionState>(initialRestored.state);
  const [restoreNotice, setRestoreNotice] = useState<SessionRestoreStatus>(
    initialRestored.restoreStatus,
  );
  const [orientationOverride, setOrientationOverride] = useState<Color | null>(null);
  const [freeTimeline, setFreeTimeline] = useState<GameTimelineState | null>(null);
  const [nextReviewAt, setNextReviewAt] = useState<string | null>(null);

  // lesson prop 変更時（次レッスンへ遷移時）にセッション再初期化
  useEffect(() => {
    const res = restoreLessonSession(lesson, initialSnapshot);
    setSession(res.state);
    setRestoreNotice(res.restoreStatus);
    setOrientationOverride(null);
    setFreeTimeline(null);
    setNextReviewAt(null);
  }, [lesson, initialSnapshot]);

  const currentItem = session.playlist[session.currentIndex];
  const isLastItem = session.currentIndex >= session.playlist.length - 1;

  const persistSessionUpdate = useCallback(
    (nextState: LessonSessionState) => {
      const item = nextState.playlist[nextState.currentIndex];
      void persistenceQueueRef.current.enqueueSave(toSessionSnapshot(nextState));
      void upsertLessonProgress(
        {
          lessonId: nextState.lesson.lessonId,
          status: 'in_progress',
          contentVersion: nextState.lesson.contentVersion,
          lastStepIndex: nextState.currentIndex,
          lastItemId: item.id,
          lastStudiedAt: nextState.updatedAt,
        },
        db,
      );
    },
    [],
  );

  const finalizeLessonCompletion = useCallback(async (finalState: LessonSessionState) => {
    await persistenceQueueRef.current.closeAndCancel(
      finalState.lesson.lessonId,
      finalState.sessionId,
      finalState.startedAt,
    );

    const summary = computeLessonCompletionSummary(finalState);
    const totalIncorrectAttempts = Object.values(finalState.itemResults).reduce((acc, r) => {
      if (r.kind !== 'question') return acc;
      const wrong = r.isCorrect ? Math.max(0, r.attemptCount - 1) : r.attemptCount;
      return acc + wrong;
    }, 0);

    const reviewRecord = await scheduleLessonReview(
      {
        lessonId: finalState.lesson.lessonId,
        mastery: summary.mastery,
        firstAttemptAccuracy: summary.firstAttemptAccuracy,
        hintUsedCount: summary.totalHintsUsed,
        skippedCount: summary.skippedCount,
        completionMethod: 'completed',
      },
      undefined,
      db,
    );

    await upsertLessonProgress(
      {
        lessonId: finalState.lesson.lessonId,
        status: 'completed',
        studyCountDelta: 1,
        correctCountDelta: summary.correctCount,
        incorrectCountDelta: totalIncorrectAttempts,
        hintUsedCountDelta: summary.totalHintsUsed,
        firstAttemptAccuracy: summary.firstAttemptAccuracy,
        completionMethod: 'completed',
        contentVersion: finalState.lesson.contentVersion,
        lastStepIndex: finalState.playlist.length - 1,
        lastItemId: finalState.playlist[finalState.playlist.length - 1]?.id,
        mastery: summary.mastery,
        lastStudiedAt: new Date().toISOString(),
        nextReviewAt: reviewRecord.nextReviewAt,
      },
      db,
    );

    setNextReviewAt(reviewRecord.nextReviewAt);
  }, []);

  const handleRestartFromScratch = async () => {
    await persistenceQueueRef.current.closeAndCancel(
      session.lesson.lessonId,
      session.sessionId,
      session.startedAt,
    );
    const fresh = createFreshLessonSession(lesson);
    setSession(fresh);
    setRestoreNotice('fresh');
    setFreeTimeline(null);
    setNextReviewAt(null);
    persistSessionUpdate(fresh);
  };

  // Type H (自由研究) 入室時は非破壊の freeTimeline を用意
  useEffect(() => {
    if (currentItem?.kind === 'question' && currentItem.question.type === 'free-study') {
      const tl = createTimeline(session.initialItemFen);
      if (tl.ok) setFreeTimeline(tl.state);
    } else {
      setFreeTimeline(null);
    }
  }, [currentItem, session.initialItemFen]);

  const handleBoardMove = useCallback(
    (move: { from: Square; to: Square; promotion?: PromotionPiece }) => {
      const uci = `${move.from}${move.to}${move.promotion ?? ''}`;

      // ステップの自由探索 or Type H の自由研究
      if (freeTimeline) {
        const res = playMoveOnTimeline(freeTimeline, uci);
        if (res.ok) {
          setFreeTimeline(res.state);
          playChessSound(res.move.isCapture ? 'capture' : 'move', settings.soundEnabled);
        } else {
          playChessSound('illegal', settings.soundEnabled);
        }
        return;
      }

      if (currentItem.kind === 'step') {
        const effects = submitStepRequiredMove(session, uci);
        setSession(effects.state);
        if (effects.soundEffect) playChessSound(effects.soundEffect, settings.soundEnabled);
        persistSessionUpdate(effects.state);
        return;
      }

      const effects = submitQuestionAnswer(session, { kind: 'move', uci });
      setSession(effects.state);
      if (effects.soundEffect) playChessSound(effects.soundEffect, settings.soundEnabled);
      persistSessionUpdate(effects.state);

      if (effects.attemptToRecord) {
        void recordQuestionAttempt(effects.attemptToRecord, db);
      }
      if (effects.historyToRecord) {
        void recordQuestionHistory(effects.historyToRecord, db);
      }
    },
    [freeTimeline, currentItem, session, settings.soundEnabled, persistSessionUpdate],
  );

  const handleNextItem = () => {
    setFreeTimeline(null);
    const nextState = moveToItemAtIndex(session, session.currentIndex + 1);
    setSession(nextState);
    if (nextState.isLessonCompleted) {
      void finalizeLessonCompletion(nextState);
    } else {
      persistSessionUpdate(nextState);
    }
  };

  const handlePlaySuggestedLine = (line: UciMove[]) => {
    const startTl = createTimeline(session.initialItemFen);
    if (!startTl.ok) return;
    let tl = startTl.state;
    for (const uci of line) {
      const res = playMoveOnTimeline(tl, uci);
      if (!res.ok) break;
      tl = res.state;
    }
    setFreeTimeline(tl);
  };

  if (session.isLessonCompleted) {
    const summary = computeLessonCompletionSummary(session);
    return (
      <LessonSummary
        lesson={lesson}
        summary={summary}
        nextReviewAt={nextReviewAt}
        nextLesson={nextLesson}
        onRestartLesson={() => void handleRestartFromScratch()}
      />
    );
  }

  // 盤面表示用の値解決
  const isFreeExploreActive = Boolean(freeTimeline);
  const displayFen = freeTimeline ? getCurrentFen(freeTimeline) : session.currentFen;
  const displayLastMove = freeTimeline ? getCurrentLastMove(freeTimeline) : session.lastMove;
  const turnInDisplay = getTurnFromFen(displayFen);

  let checkSquare: Square | null = null;
  try {
    checkSquare = evaluateGameStatus(displayFen, []).checkSquare;
  } catch {
    checkSquare = null;
  }

  const baseOrientation =
    currentItem.kind === 'step' ? currentItem.step.orientation : currentItem.question.orientation;
  const boardOrientation = orientationOverride ?? baseOrientation;

  let interactionMode: BoardInteractionMode = 'view-only';
  let allowedFromSquares: Square[] | undefined;
  let multiSelect = false;
  let boardArrows: BoardArrow[] = [];
  let boardHighlights: SquareHighlight[] = [];

  if (freeTimeline) {
    interactionMode = 'move';
    if (currentItem.kind === 'question' && currentItem.question.type === 'free-study') {
      boardArrows = currentItem.question.arrows;
      boardHighlights = currentItem.question.highlights;
    }
  } else if (currentItem.kind === 'step') {
    const step = currentItem.step;
    const requiresMove = Boolean(
      step.requiredMove || (step.acceptedRequiredMoves && step.acceptedRequiredMoves.length > 0),
    );
    interactionMode = requiresMove && !session.stepRequiredCompleted ? 'move' : 'view-only';
    allowedFromSquares = step.allowedFromSquares;
    boardArrows = [...step.arrows, ...session.transientArrows];
    boardHighlights = [...step.highlights, ...session.transientHighlights];
  } else {
    const q = currentItem.question;
    const isFinished =
      session.answerState === 'solved' ||
      session.answerState === 'revealed' ||
      session.answerState === 'skipped';

    boardArrows = [...q.arrows, ...session.transientArrows];
    boardHighlights = [...q.highlights, ...session.transientHighlights];

    if (!isFinished) {
      switch (q.type) {
        case 'single-move':
          interactionMode = 'move';
          allowedFromSquares = q.allowedFromSquares;
          break;
        case 'sequence':
        case 'practice':
          interactionMode = 'move';
          break;
        case 'select-square':
          interactionMode = 'select-square';
          multiSelect = q.multiSelect;
          break;
        case 'select-piece':
          interactionMode = 'select-piece';
          multiSelect = q.multiSelect;
          break;
        case 'predict':
          interactionMode = q.answerMode === 'move' ? 'move' : 'view-only';
          break;
        default:
          interactionMode = 'view-only';
      }
    }
  }

  return (
    <div className="h-full flex flex-col gap-2">
      {/* レッスンヘッダー & 進捗バー（コンパクト1行） */}
      <div className="shrink-0 rounded-xl border border-border-subtle bg-bg-secondary px-3 py-2 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to="/academy"
              className="rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle p-1 text-text-secondary shrink-0"
              title="一覧へ戻る"
              aria-label="一覧へ戻る"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex items-baseline gap-2 min-w-0">
              <h1 className="text-xs sm:text-sm font-bold truncate">{lesson.title}</h1>
              <span className="text-[11px] text-text-muted shrink-0">
                進捗: {session.currentIndex + 1} / {session.playlist.length}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleRestartFromScratch()}
              className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2 py-1 text-[11px] text-text-secondary cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              最初から
            </button>
            {onManualSkipLesson && (
              <button
                type="button"
                onClick={() => void onManualSkipLesson()}
                className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2 py-1 text-[11px] text-text-secondary cursor-pointer"
              >
                <CheckCheck className="w-3 h-3" />
                学習済みにする
              </button>
            )}
          </div>
        </div>

        {/* セグメント進捗バー */}
        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: `repeat(${session.playlist.length}, minmax(0, 1fr))` }}
        >
          {session.playlist.map((item, idx) => {
            const isCurrent = idx === session.currentIndex;
            const isDone = session.completedItemIds.includes(item.id);
            return (
              <div
                key={item.id}
                className={`h-1 rounded-full transition-colors ${
                  isCurrent
                    ? 'bg-accent'
                    : isDone
                      ? 'bg-emerald-500/70'
                      : 'bg-border-subtle'
                }`}
              />
            );
          })}
        </div>

        {restoreNotice !== 'fresh' && (
          <div className="rounded border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-300">
            {restoreNotice === 'exact'
              ? '前回の途中状態（盤面・試行回数・ヒント状態）から再開しました。'
              : '教材の更新に伴い、安全な開始位置へ調整して再開しました。'}
          </div>
        )}
      </div>

      {/* メイン2カラム（1画面フィット） */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-3 items-stretch">
        <div className="flex flex-col items-center lg:items-start justify-start min-h-0 gap-1.5 shrink-0">
          <div className="w-[min(100%,calc(100dvh-310px))] min-w-[230px] max-w-[420px] lg:w-[min(560px,calc(100dvh-135px))] lg:max-w-none space-y-1.5">
            <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-secondary px-2.5 py-1 text-xs">
              <div className="flex items-center gap-1.5 font-medium">
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full border border-slate-400 ${
                    turnInDisplay === 'w' ? 'bg-white' : 'bg-slate-900'
                  }`}
                />
                <span>{turnInDisplay === 'w' ? '白の手番' : '黒の手番'}</span>
                {isFreeExploreActive && currentItem.kind === 'step' && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300 font-semibold">
                    自由探索中
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  setOrientationOverride((o) => ((o ?? baseOrientation) === 'w' ? 'b' : 'w'))
                }
                className="inline-flex items-center gap-1 rounded bg-bg-elevated hover:bg-border-subtle px-2 py-0.5 text-[11px] text-text-secondary cursor-pointer"
              >
                <FlipVertical2 className="w-3 h-3" />
                反転
              </button>
            </div>

            <ChessBoard
              fen={displayFen}
              orientation={boardOrientation}
              interactionMode={interactionMode}
              allowedFromSquares={allowedFromSquares}
              lastMove={displayLastMove}
              checkSquare={checkSquare}
              arrows={boardArrows}
              highlights={boardHighlights}
              selectedSquares={session.selectedSquares}
              multiSelect={multiSelect}
              boardTheme={settings.boardTheme}
              pieceSet={settings.pieceSet}
              showCoordinates={settings.showCoordinates}
              animationDurationMs={settings.animationEnabled ? 150 : 0}
              onMove={handleBoardMove}
              onSquareSelect={(_sq, next) => {
                const nextState = updateDraftSelection(session, { selectedSquares: next });
                setSession(nextState);
                persistSessionUpdate(nextState);
              }}
              onPieceSelect={(_sq, next) => {
                const nextState = updateDraftSelection(session, { selectedSquares: next });
                setSession(nextState);
                persistSessionUpdate(nextState);
              }}
            />
          </div>
        </div>

        {/* 右 / 下パネル（内部スクロール可能・下部ボタン固定しやすい） */}
        <div className="rounded-xl border border-border-subtle bg-bg-secondary p-3 sm:p-4 min-h-0 overflow-y-auto flex flex-col">
          {currentItem.kind === 'step' ? (
            <StepPanel
              step={currentItem.step}
              stepDemoIndex={session.stepDemoIndex}
              stepRequiredCompleted={session.stepRequiredCompleted}
              isFreeExploring={Boolean(freeTimeline)}
              feedbackText={session.feedbackText}
              feedbackTone={session.feedbackTone}
              isLastItem={isLastItem}
              onDemoStepTo={(idx) => {
                const nextState = stepDemoTo(session, idx);
                setSession(nextState);
                persistSessionUpdate(nextState);
              }}
              onToggleFreeExplore={() => {
                if (freeTimeline) {
                  setFreeTimeline(null);
                } else {
                  const tl = createTimeline(session.currentFen);
                  if (tl.ok) setFreeTimeline(tl.state);
                }
              }}
              onRetryStep={() => {
                const nextState = retryCurrentItem(session);
                setSession(nextState);
                persistSessionUpdate(nextState);
              }}
              onNext={handleNextItem}
            />
          ) : (
            <QuestionPanel
              question={currentItem.question}
              answerState={session.answerState}
              attemptCount={session.attemptCount}
              maxHintLevelUsed={session.maxHintLevelUsed}
              activeHint={session.activeHint}
              selectedSquares={session.selectedSquares}
              selectedOptionIds={session.selectedOptionIds}
              moveHistoryCount={session.moveHistory.length}
              feedbackText={session.feedbackText}
              feedbackTone={session.feedbackTone}
              isLastItem={isLastItem}
              onSubmitSquares={() => {
                const effects = submitQuestionAnswer(session, {
                  kind: 'squares',
                  squares: session.selectedSquares,
                });
                setSession(effects.state);
                if (effects.soundEffect) playChessSound(effects.soundEffect, settings.soundEnabled);
                persistSessionUpdate(effects.state);
                if (effects.attemptToRecord) void recordQuestionAttempt(effects.attemptToRecord, db);
                if (effects.historyToRecord) void recordQuestionHistory(effects.historyToRecord, db);
              }}
              onToggleOption={(optId, multi) => {
                const exists = session.selectedOptionIds.includes(optId);
                const next = multi
                  ? exists
                    ? session.selectedOptionIds.filter((id) => id !== optId)
                    : [...session.selectedOptionIds, optId]
                  : [optId];
                const nextState = updateDraftSelection(session, { selectedOptionIds: next });
                setSession(nextState);
                persistSessionUpdate(nextState);
              }}
              onSubmitOptions={() => {
                const effects = submitQuestionAnswer(session, {
                  kind: 'options',
                  optionIds: session.selectedOptionIds,
                });
                setSession(effects.state);
                if (effects.soundEffect) playChessSound(effects.soundEffect, settings.soundEnabled);
                persistSessionUpdate(effects.state);
                if (effects.attemptToRecord) void recordQuestionAttempt(effects.attemptToRecord, db);
                if (effects.historyToRecord) void recordQuestionHistory(effects.historyToRecord, db);
              }}
              onPlaySuggestedLine={handlePlaySuggestedLine}
              onCompleteFreeStudy={() => {
                const effects = submitQuestionAnswer(session, { kind: 'complete-free-study' });
                setSession(effects.state);
                persistSessionUpdate(effects.state);
                if (effects.attemptToRecord) void recordQuestionAttempt(effects.attemptToRecord, db);
                if (effects.historyToRecord) void recordQuestionHistory(effects.historyToRecord, db);
              }}
              onRequestHint={() => {
                const nextState = requestQuestionHint(session);
                setSession(nextState);
                persistSessionUpdate(nextState);
              }}
              onRevealSolution={() => {
                const effects = revealQuestionSolution(session);
                setSession(effects.state);
                persistSessionUpdate(effects.state);
                if (effects.historyToRecord) void recordQuestionHistory(effects.historyToRecord, db);
              }}
              onRetryQuestion={() => {
                const nextState = retryCurrentItem(session);
                setSession(nextState);
                persistSessionUpdate(nextState);
                if (currentItem.question.type === 'free-study') {
                  const tl = createTimeline(nextState.initialItemFen);
                  if (tl.ok) setFreeTimeline(tl.state);
                }
              }}
              onUndoMove={() => {
                const nextState = undoLastUserMoveInItem(session);
                setSession(nextState);
                persistSessionUpdate(nextState);
              }}
              onSkip={() => {
                const effects = skipCurrentItem(session);
                setSession(effects.state);
                persistSessionUpdate(effects.state);
                if (effects.historyToRecord) void recordQuestionHistory(effects.historyToRecord, db);
              }}
              onNext={handleNextItem}
            />
          )}
        </div>
      </div>
    </div>
  );
};
