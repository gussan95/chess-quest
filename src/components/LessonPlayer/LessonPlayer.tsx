import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  FlipVertical2,
  Lightbulb,
  Play,
  RotateCcw,
  SkipForward,
  Undo2,
} from 'lucide-react';
import { ChessBoard } from '@/components/ChessBoard/ChessBoard';
import type {
  BoardArrow,
  BoardInteractionMode,
  SquareHighlight,
} from '@/components/ChessBoard/types';
import type { Lesson, LessonStep, Question } from '@/data/schemas';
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
import { useFitSquareSize } from '@/hooks/useFitSquareSize';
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

interface LessonPlayerProps {
  lesson: Lesson;
  initialSnapshot: LessonSessionSnapshot | null;
  nextLesson: Lesson | null;
  onManualSkipLesson?: () => Promise<void>;
}

const HINT_LEVEL_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Level 1（考え方）',
  2: 'Level 2（対象の駒・マス）',
  3: 'Level 3（正解の提示）',
};

const FEEDBACK_TONE_CLASS: Record<'neutral' | 'success' | 'error' | 'warning', string> = {
  neutral: 'border-border-subtle bg-bg-primary/60 text-text-secondary',
  success: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300',
  error: 'border-rose-500/40 bg-rose-500/12 text-rose-300',
  warning: 'border-amber-500/40 bg-amber-500/12 text-amber-300',
};

function countAvailableHints(q: Question): number {
  const h = q.hints ?? {};
  return [h.level1, h.level2, h.level3].filter(Boolean).length;
}

export const LessonPlayer: React.FC<LessonPlayerProps> = ({
  lesson,
  initialSnapshot,
  nextLesson,
  onManualSkipLesson,
}) => {
  const { settings } = useSettings();
  const persistenceQueueRef = useRef<SessionPersistenceQueue>(new SessionPersistenceQueue(db));
  const boardAreaRef = useRef<HTMLDivElement>(null);
  const boardSize = useFitSquareSize(boardAreaRef, {
    minSize: 220,
    maxSize: 580,
    padding: 4,
  });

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

  // 解説ポップアップ & デモ鑑賞状態の管理
  const [stepOverlayDismissed, setStepOverlayDismissed] = useState(false);
  const [isInspectingDemo, setIsInspectingDemo] = useState(
    initialRestored.state.stepDemoIndex > 0,
  );
  const [manualStepOverlayOpen, setManualStepOverlayOpen] = useState(false);

  const lastInitPropsRef = useRef({ lesson, initialSnapshot });

  // lesson prop 変更時にセッション再初期化
  useEffect(() => {
    if (
      lastInitPropsRef.current.lesson === lesson &&
      lastInitPropsRef.current.initialSnapshot === initialSnapshot
    ) {
      return;
    }
    lastInitPropsRef.current = { lesson, initialSnapshot };
    const res = restoreLessonSession(lesson, initialSnapshot);
    setSession(res.state);
    setRestoreNotice(res.restoreStatus);
    setOrientationOverride(null);
    setFreeTimeline(null);
    setNextReviewAt(null);
    setStepOverlayDismissed(false);
    setIsInspectingDemo(res.state.stepDemoIndex > 0);
    setManualStepOverlayOpen(false);
  }, [lesson, initialSnapshot]);

  const currentItem = session.playlist[session.currentIndex];
  const isLastItem = session.currentIndex >= session.playlist.length - 1;

  // 表示アイテム切替時にポップアップ表示状態を再初期化
  useEffect(() => {
    setStepOverlayDismissed(false);
    setManualStepOverlayOpen(false);
    setIsInspectingDemo(session.stepDemoIndex > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.id]);

  // 解説ボタン押下時に表示する対象ステップ（現在が step なら自身、question なら直前の step または先頭 step）
  const referenceStep: LessonStep | null = useMemo(() => {
    if (currentItem?.kind === 'step') return currentItem.step;
    for (let i = session.currentIndex - 1; i >= 0; i--) {
      const item = session.playlist[i];
      if (item?.kind === 'step') return item.step;
    }
    return lesson.steps[0] ?? null;
  }, [currentItem, session.currentIndex, session.playlist, lesson.steps]);

  const persistSessionUpdate = useCallback((nextState: LessonSessionState) => {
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
  }, []);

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
    setStepOverlayDismissed(false);
    setIsInspectingDemo(false);
    setManualStepOverlayOpen(false);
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
    setStepOverlayDismissed(false);
    setIsInspectingDemo(false);
    setManualStepOverlayOpen(false);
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

  const stepRequiresMove =
    currentItem.kind === 'step' &&
    Boolean(
      currentItem.step.requiredMove ||
        (currentItem.step.acceptedRequiredMoves &&
          currentItem.step.acceptedRequiredMoves.length > 0),
    );

  // ポップアップ表示中かどうか
  const showStepOverlay =
    manualStepOverlayOpen ||
    (currentItem.kind === 'step' && !stepOverlayDismissed && !isInspectingDemo && !freeTimeline);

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
    interactionMode =
      stepRequiresMove && !session.stepRequiredCompleted && !showStepOverlay ? 'move' : 'view-only';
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

    if (!isFinished && !showStepOverlay) {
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

  // 選択肢UI（Type E / Type F choice 互換用）
  const question = currentItem.kind === 'question' ? currentItem.question : null;
  const isQuestionFinished =
    question !== null &&
    (session.answerState === 'solved' ||
      session.answerState === 'revealed' ||
      session.answerState === 'skipped');

  const isChoiceQuestion =
    question !== null &&
    (question.type === 'multiple-choice' ||
      (question.type === 'predict' && question.answerMode === 'choice'));

  const isMultiChoice =
    question !== null &&
    ((question.type === 'multiple-choice' && question.correctOptionIds.length > 1) ||
      (question.type === 'predict' &&
        question.answerMode === 'choice' &&
        (question.correctOptionIds?.length ?? 0) > 1));

  const choiceOptions =
    question?.type === 'multiple-choice'
      ? question.options
      : question?.type === 'predict' && question.answerMode === 'choice'
        ? (question.options ?? [])
        : [];

  // 解説ポップアップボタン「理解した」押下時の挙動
  const handleAcknowledgeOverlay = () => {
    if (manualStepOverlayOpen) {
      setManualStepOverlayOpen(false);
      return;
    }
    if (currentItem.kind === 'step') {
      if (stepRequiresMove && !session.stepRequiredCompleted) {
        setStepOverlayDismissed(true);
      } else {
        handleNextItem();
      }
    }
  };

  // 表示用のステップ番号ラベル
  const questionOrderLabel = (() => {
    if (currentItem.kind === 'step') return '解説';
    const qIdx = session.playlist
      .slice(0, session.currentIndex + 1)
      .filter((it) => it.kind === 'question').length;
    return currentItem.question.type === 'free-study' ? `例題 ${qIdx}（研究）` : `例題 ${qIdx}`;
  })();

  const availableHintCount = question ? countAvailableHints(question) : 0;
  const demoTotal = currentItem.kind === 'step' ? currentItem.step.demoMoves.length : 0;
  const demoComment =
    currentItem.kind === 'step' && session.stepDemoIndex > 0
      ? currentItem.step.demoMoveComments[String(session.stepDemoIndex)]
      : null;

  return (
    <div className="h-full flex flex-col gap-2 overflow-hidden">
      {/* 1. 最上段ヘッダー & セグメント進捗バー */}
      <div className="shrink-0 rounded-xl border border-border-subtle bg-bg-secondary px-3 py-1.5 space-y-1">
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
            {referenceStep && (
              <button
                type="button"
                onClick={() => setManualStepOverlayOpen(true)}
                aria-label="解説を表示"
                className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/20 px-2 py-1 text-[11px] font-medium text-sky-300 cursor-pointer"
              >
                <BookOpen className="w-3 h-3" />
                解説
              </button>
            )}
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
          <div className="rounded border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-300">
            {restoreNotice === 'exact'
              ? '前回の途中状態（盤面・試行回数・ヒント状態）から再開しました。'
              : '教材の更新に伴い、安全な開始位置へ調整して再開しました。'}
          </div>
        )}
      </div>

      {/* 2. 上部指示バー（盤面と物理的に分離・常に視認可能） */}
      <div className="shrink-0 rounded-xl border border-border-subtle bg-bg-secondary px-3 py-2 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="inline-block rounded bg-accent/15 px-2 py-0.5 font-semibold text-accent">
              {questionOrderLabel}
            </span>
            <div className="flex items-center gap-1.5 font-medium text-text-secondary">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full border border-slate-400 ${
                  turnInDisplay === 'w' ? 'bg-white' : 'bg-slate-900'
                }`}
              />
              <span>{turnInDisplay === 'w' ? '白の手番' : '黒の手番'}</span>
            </div>
            {isFreeExploreActive && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300 font-semibold">
                自由探索中
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {question && (
              <span className="text-text-muted">試行回数: {session.attemptCount}回</span>
            )}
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
        </div>

        <div className="h-[2.6rem] overflow-y-auto">
          {currentItem.kind === 'step' ? (
            <p className="text-xs sm:text-sm font-semibold text-text-primary leading-snug">
              {currentItem.step.title}
            </p>
          ) : (
            <p className="text-xs sm:text-sm font-semibold text-text-primary leading-snug">
              {currentItem.question.instruction}
            </p>
          )}
        </div>
      </div>

      {/* 3. 中央・正方形チェス盤エリア（自動リサイズ＋解説ポップアップ重ね表示） */}
      <div
        ref={boardAreaRef}
        className="flex-1 min-h-0 relative flex items-center justify-center overflow-hidden"
      >
        <div
          style={boardSize ? { width: `${boardSize}px`, height: `${boardSize}px` } : undefined}
          className={boardSize ? 'shrink-0' : 'w-[min(100%,380px)] aspect-square shrink-0'}
        >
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

        {/* Type E / Type F (choice) 用フローティング選択カード */}
        {isChoiceQuestion && !showStepOverlay && (
          <div className="absolute inset-x-2 bottom-2 z-10 max-h-[68%] overflow-y-auto rounded-xl border border-border-subtle bg-bg-secondary/95 backdrop-blur-sm p-3 shadow-xl space-y-2 max-w-md mx-auto">
            {choiceOptions.map((opt) => {
              const checked = session.selectedOptionIds.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isQuestionFinished}
                  onClick={() => {
                    const exists = session.selectedOptionIds.includes(opt.id);
                    const next = isMultiChoice
                      ? exists
                        ? session.selectedOptionIds.filter((id) => id !== opt.id)
                        : [...session.selectedOptionIds, opt.id]
                      : [opt.id];
                    const nextState = updateDraftSelection(session, { selectedOptionIds: next });
                    setSession(nextState);
                    persistSessionUpdate(nextState);
                  }}
                  className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition-colors cursor-pointer disabled:cursor-default ${
                    checked
                      ? 'border-accent bg-accent/15 text-text-primary font-medium'
                      : 'border-border-subtle bg-bg-primary/70 text-text-secondary hover:bg-bg-elevated'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span
                      className={`mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[9px] ${
                        checked
                          ? 'border-accent bg-accent text-white'
                          : 'border-slate-500 text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                    <span className="leading-snug">{opt.label}</span>
                  </div>
                </button>
              );
            })}
            {!isQuestionFinished && (
              <button
                type="button"
                disabled={session.selectedOptionIds.length === 0}
                onClick={() => {
                  const effects = submitQuestionAnswer(session, {
                    kind: 'options',
                    optionIds: session.selectedOptionIds,
                  });
                  setSession(effects.state);
                  if (effects.soundEffect) {
                    playChessSound(effects.soundEffect, settings.soundEnabled);
                  }
                  persistSessionUpdate(effects.state);
                  if (effects.attemptToRecord) void recordQuestionAttempt(effects.attemptToRecord, db);
                  if (effects.historyToRecord) void recordQuestionHistory(effects.historyToRecord, db);
                }}
                className="w-full rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                この選択で回答する
              </button>
            )}
          </div>
        )}

        {/* 解説ポップアップオーバーレイ */}
        {showStepOverlay && referenceStep && (
          <div
            role="dialog"
            aria-label={referenceStep.title}
            className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-3"
          >
            <div className="w-full max-w-md max-h-full overflow-y-auto rounded-2xl border border-border-subtle bg-bg-secondary p-4 sm:p-5 shadow-2xl space-y-3">
              <div className="flex items-center gap-2 text-accent">
                <BookOpen className="w-4 h-4 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-text-primary">
                  {referenceStep.title}
                </h2>
              </div>

              <p className="text-xs sm:text-sm text-text-secondary leading-relaxed whitespace-pre-line">
                {referenceStep.body}
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {currentItem.kind === 'step' &&
                  !manualStepOverlayOpen &&
                  referenceStep.demoMoves.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStepOverlayDismissed(true);
                        setIsInspectingDemo(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-3 py-2 text-xs font-medium text-text-primary cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      盤面で動きを見る
                    </button>
                  )}

                <button
                  type="button"
                  onClick={handleAcknowledgeOverlay}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  理解した
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. 下部アクション & フィードバックバー（高さ固定で盤面サイズを維持） */}
      <div className="shrink-0 rounded-xl border border-border-subtle bg-bg-secondary px-3 py-2 space-y-1.5">
        {/* フィードバック / デモ解説 / ヒント表示領域（常時固定高さ） */}
        <div className="h-[4.25rem] overflow-y-auto space-y-1 pr-0.5">
          {session.activeHint && (
            <div className="rounded-md bg-amber-500/12 border border-amber-500/30 px-2.5 py-1.5 text-xs text-text-primary leading-relaxed">
              <span className="font-bold text-amber-300 mr-1.5">
                {HINT_LEVEL_LABELS[session.activeHint.level]}:
              </span>
              <span>{session.activeHint.text}</span>
            </div>
          )}

          {session.feedbackText && (
            <div
              role="status"
              className={`rounded-md border px-2.5 py-1.5 text-xs leading-relaxed ${
                FEEDBACK_TONE_CLASS[session.feedbackTone]
              }`}
            >
              <p className="font-medium">{session.feedbackText}</p>
              {isQuestionFinished &&
                question?.explanation &&
                question.explanation !== session.feedbackText && (
                  <p className="mt-1 text-[11px] opacity-90">{question.explanation}</p>
                )}
            </div>
          )}

          {!session.feedbackText && isQuestionFinished && question?.explanation && (
            <div
              role="status"
              className="rounded-md border border-border-subtle bg-bg-primary/60 px-2.5 py-1.5 text-xs text-text-secondary"
            >
              {question.explanation}
            </div>
          )}

          {currentItem.kind === 'step' && isInspectingDemo && !session.feedbackText && (
            <div className="rounded-md border border-border-subtle bg-bg-primary/60 px-2.5 py-1.5 text-xs text-text-secondary">
              {demoComment ??
                (session.stepDemoIndex === 0
                  ? '初期局面です。「次の手」で動きを確認できます。'
                  : `デモ ${session.stepDemoIndex} / ${demoTotal} 手目`)}
            </div>
          )}

          {!session.activeHint &&
            !session.feedbackText &&
            !(isQuestionFinished && question?.explanation) &&
            !(currentItem.kind === 'step' && isInspectingDemo) && (
              <div className="rounded-md border border-border-subtle/50 bg-bg-primary/40 px-2.5 py-1.5 text-xs text-text-muted">
                {currentItem.kind === 'step'
                  ? '盤面を確認したら「次へ進む」で問題へ進めます。'
                  : '盤面の駒を動かして回答してください。'}
              </div>
            )}
        </div>

        {/* 操作ボタン列（2行固定高さ） */}
        {currentItem.kind === 'step' ? (
          <div className="space-y-1.5">
            <div className="h-8 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {isInspectingDemo && demoTotal > 0 && (
                  <>
                    <button
                      type="button"
                      aria-label="デモを1手戻す"
                      disabled={session.stepDemoIndex <= 0}
                      onClick={() => {
                        const nextState = stepDemoTo(session, session.stepDemoIndex - 1);
                        setSession(nextState);
                        persistSessionUpdate(nextState);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle disabled:opacity-40 px-2.5 py-1 text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      前の手
                    </button>
                    <button
                      type="button"
                      aria-label="デモを1手進める"
                      disabled={session.stepDemoIndex >= demoTotal}
                      onClick={() => {
                        const nextState = stepDemoTo(session, session.stepDemoIndex + 1);
                        setSession(nextState);
                        persistSessionUpdate(nextState);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle disabled:opacity-40 px-2.5 py-1 text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      次の手
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[11px] text-text-muted px-1 whitespace-nowrap shrink-0">
                      {session.stepDemoIndex}/{demoTotal}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {currentItem.step.allowFreeExplore && !showStepOverlay && (
                  <button
                    type="button"
                    onClick={() => {
                      if (freeTimeline) {
                        setFreeTimeline(null);
                      } else {
                        const tl = createTimeline(session.currentFen);
                        if (tl.ok) setFreeTimeline(tl.state);
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs whitespace-nowrap cursor-pointer ${
                      isFreeExploreActive
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-border-subtle bg-bg-elevated hover:bg-border-subtle text-text-secondary'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {isFreeExploreActive ? '探索を終了' : '自由探索'}
                  </button>
                )}

                {stepRequiresMove && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextState = retryCurrentItem(session);
                      setSession(nextState);
                      persistSessionUpdate(nextState);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-secondary whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    やり直す
                  </button>
                )}
              </div>
            </div>

            <div className="h-8 flex items-center justify-between gap-2">
              {isInspectingDemo || stepOverlayDismissed ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsInspectingDemo(false);
                    setStepOverlayDismissed(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-2.5 py-1 text-xs text-sky-300 whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  解説に戻る
                </button>
              ) : (
                <div />
              )}

              <button
                type="button"
                disabled={stepRequiresMove && !session.stepRequiredCompleted}
                onClick={handleNextItem}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                {isLastItem ? 'レッスンを完了する' : '次へ進む'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          question && (
            <div className="space-y-1.5">
              <div className="h-8 flex items-center gap-1.5 overflow-x-auto">
                {availableHintCount > 0 && !isQuestionFinished && (
                  <button
                    type="button"
                    disabled={session.maxHintLevelUsed >= 3}
                    onClick={() => {
                      const nextState = requestQuestionHint(session);
                      setSession(nextState);
                      persistSessionUpdate(nextState);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 px-2.5 py-1 text-xs font-medium text-amber-300 shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    {session.maxHintLevelUsed >= 3
                      ? `ヒント (${session.maxHintLevelUsed}/3)`
                      : `ヒントを見る (${session.maxHintLevelUsed}/3)`}
                  </button>
                )}

                {(question.type === 'select-square' || question.type === 'select-piece') &&
                  !isQuestionFinished && (
                    <button
                      type="button"
                      disabled={session.selectedSquares.length === 0}
                      onClick={() => {
                        const effects = submitQuestionAnswer(session, {
                          kind: 'squares',
                          squares: session.selectedSquares,
                        });
                        setSession(effects.state);
                        if (effects.soundEffect) {
                          playChessSound(effects.soundEffect, settings.soundEnabled);
                        }
                        persistSessionUpdate(effects.state);
                        if (effects.attemptToRecord) {
                          void recordQuestionAttempt(effects.attemptToRecord, db);
                        }
                        if (effects.historyToRecord) {
                          void recordQuestionHistory(effects.historyToRecord, db);
                        }
                      }}
                      className="rounded-md bg-accent hover:bg-accent-hover disabled:opacity-40 px-2.5 py-1 text-xs font-semibold text-white shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      回答を確定する ({session.selectedSquares.length})
                    </button>
                  )}

                {question.type === 'practice' &&
                  session.moveHistory.length > 0 &&
                  !isQuestionFinished && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextState = undoLastUserMoveInItem(session);
                        setSession(nextState);
                        persistSessionUpdate(nextState);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-secondary shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      1手戻す
                    </button>
                  )}

                {question.type === 'free-study' &&
                  question.suggestedLines.map((line, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handlePlaySuggestedLine(line)}
                      className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2 py-1 text-xs text-text-primary shrink-0 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-3 h-3 text-accent" />
                      参考手順 {idx + 1}
                    </button>
                  ))}

                <button
                  type="button"
                  onClick={() => {
                    const nextState = retryCurrentItem(session);
                    setSession(nextState);
                    persistSessionUpdate(nextState);
                    if (question.type === 'free-study') {
                      const tl = createTimeline(nextState.initialItemFen);
                      if (tl.ok) setFreeTimeline(tl.state);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-secondary shrink-0 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  やり直す
                </button>

                {!isQuestionFinished && question.type !== 'free-study' && (
                  <button
                    type="button"
                    onClick={() => {
                      const effects = revealQuestionSolution(session);
                      setSession(effects.state);
                      persistSessionUpdate(effects.state);
                      if (effects.historyToRecord) {
                        void recordQuestionHistory(effects.historyToRecord, db);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-secondary shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    <Eye className="w-3 h-3" />
                    解答を見る
                  </button>
                )}

                {!isQuestionFinished && question.allowSkip && (
                  <button
                    type="button"
                    onClick={() => {
                      const effects = skipCurrentItem(session);
                      setSession(effects.state);
                      persistSessionUpdate(effects.state);
                      if (effects.historyToRecord) {
                        void recordQuestionHistory(effects.historyToRecord, db);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 py-1 text-xs text-text-muted shrink-0 whitespace-nowrap cursor-pointer"
                  >
                    <SkipForward className="w-3 h-3" />
                    スキップ
                  </button>
                )}
              </div>

              <div className="h-8 flex items-center justify-between gap-2">
                <div />
                <div className="flex items-center gap-1.5">
                  {question.type === 'free-study' && !isQuestionFinished && (
                    <button
                      type="button"
                      onClick={() => {
                        const effects = submitQuestionAnswer(session, { kind: 'complete-free-study' });
                        setSession(effects.state);
                        persistSessionUpdate(effects.state);
                        if (effects.attemptToRecord) {
                          void recordQuestionAttempt(effects.attemptToRecord, db);
                        }
                        if (effects.historyToRecord) {
                          void recordQuestionHistory(effects.historyToRecord, db);
                        }
                      }}
                      className="rounded-lg bg-accent hover:bg-accent-hover px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                    >
                      研究を完了
                    </button>
                  )}

                  {isQuestionFinished && (
                    <button
                      type="button"
                      onClick={handleNextItem}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                    >
                      {isLastItem ? 'レッスンを完了する' : '次の問題へ進む'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};
