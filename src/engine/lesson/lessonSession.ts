import type { BoardArrow, SquareHighlight } from '@/components/ChessBoard/types';
import type { Lesson, LessonStep, OpponentReplyBranch, PlayerMoveNode, Question } from '@/data/schemas';
import { applyMove, parseUciMove, validateFen } from '@/engine/chessRules';
import type { Square, UciMove } from '@/engine/chessRules/types';
import type {
  LessonSessionSnapshot,
  SessionAnswerState,
  SessionItemResult,
} from '@/storage/database/types';
import type {
  RecordQuestionAttemptInput,
  RecordQuestionHistoryInput,
} from '@/storage/repositories/questionHistoryRepository';
import { createUuid } from '@/storage/repositories/gamesRepository';
import { evaluateQuestionAnswer, getQuestionHint } from './evaluators/evaluateQuestion';
import type { HintDisplayResult, QuestionAnswerInput } from './evaluators/types';
import {
  isQuestionActiveForStandardLearning,
  isQuestionArchived,
} from './questionIdentity';

export type LessonPlaylistItem =
  | { kind: 'step'; id: string; step: LessonStep }
  | { kind: 'question'; id: string; question: Question };

export interface LessonSessionState {
  lesson: Lesson;
  playlist: LessonPlaylistItem[];
  sessionId: string;
  revision: number;
  closed: boolean;
  currentIndex: number;
  /** 問題開始時点の FEN（initialOpponentMove 適用後）またはステップ開始 FEN */
  initialItemFen: string;
  /** 現在の盤面 FEN */
  currentFen: string;
  /** 現在のアイテム内で実行された着手列 (UCI) */
  moveHistory: UciMove[];
  /** 盤面に表示する最後の着手（アニメーション制御用） */
  lastMove: { from: Square; to: Square; animated?: boolean } | null;
  stepDemoIndex: number;
  stepRequiredCompleted: boolean;
  answerState: SessionAnswerState;
  attemptCount: number;
  maxHintLevelUsed: 0 | 1 | 2 | 3;
  hintUsedCountInItem: number;
  activeHint: HintDisplayResult | null;
  selectedSquares: Square[];
  selectedOptionIds: string[];
  currentSequenceNodes: PlayerMoveNode[];
  sequencePath: UciMove[];
  resolvedPracticeReplies: Record<string, UciMove>;
  initialAutoMovePlayed: boolean;
  feedbackText: string | null;
  feedbackTone: 'neutral' | 'success' | 'error' | 'warning';
  transientHighlights: SquareHighlight[];
  transientArrows: BoardArrow[];
  completedItemIds: string[];
  itemResults: Record<string, SessionItemResult>;
  itemStartedAtMs: number;
  startedAt: string;
  updatedAt: string;
  isLessonCompleted: boolean;
  /** 確認テストで抽選された問題ID列（途中再開時の再抽選防止） */
  drawnQuestionIds?: string[];
  /** その受験開始時点で未見だった問題ID列 */
  unseenQuestionIds?: string[];
  /** 確認テストモード（ヒント・解答表示・やり直し・スキップ無効、初回回答で確定） */
  assessmentMode: boolean;
  /** v0.5.1: 正式習得確認 ('formal') か 未見不足時の復習確認 ('review-check') か */
  assessmentType?: 'formal' | 'review-check';
  /** v0.5.1: 未見不足時の説明文 */
  insufficientUnseenReason?: string;
  /** 計算モード（calculationMode === 'calculate'）で回答開始ボタン押下済みか */
  calculationReady: boolean;
  /** 手順予測モード（calculationMode === 'predict-line'）で相手応手の予測入力待ちか */
  predictExpectingOpponent: boolean;
  /** 手順予測モードで照合対象となる相手応手分岐 */
  pendingReplyBranches: OpponentReplyBranch[];
}

export interface SessionActionEffects {
  state: LessonSessionState;
  attemptToRecord?: RecordQuestionAttemptInput;
  historyToRecord?: RecordQuestionHistoryInput;
  soundEffect?: 'move' | 'capture' | 'check' | 'castle' | 'illegal' | 'gameEnd';
}

export type SessionRestoreStatus = 'fresh' | 'exact' | 'fallback-item' | 'fallback-start';

function avoidConsecutivePatterns(items: LessonPlaylistItem[]): LessonPlaylistItem[] {
  if (items.length <= 2) return items;
  const result = [...items];
  for (let i = 1; i < result.length; i++) {
    const prev = result[i - 1];
    const curr = result[i];
    if (prev.kind !== 'question' || curr.kind !== 'question') continue;
    if (!prev.question.patternId || prev.question.patternId !== curr.question.patternId) continue;

    // 同じ連続セグメント内で異なる patternId の問題を探して入れ替える
    for (let j = i + 1; j < result.length; j++) {
      const cand = result[j];
      if (cand.kind !== 'question') break;
      if (cand.question.patternId !== prev.question.patternId) {
        [result[i], result[j]] = [result[j], result[i]];
        break;
      }
    }
  }
  return result;
}

export function buildLessonPlaylist(
  lesson: Lesson,
  drawnQuestionIds?: string[],
): LessonPlaylistItem[] {
  const lessonKind = lesson.lessonKind ?? 'standard';
  const stepMap = new Map(lesson.steps.map((s) => [s.stepId, s]));
  const questionMap = new Map(lesson.questions.map((q) => [q.questionId, q]));

  if (drawnQuestionIds && drawnQuestionIds.length > 0) {
    const items: LessonPlaylistItem[] = lesson.steps.map((step) => ({
      kind: 'step' as const,
      id: step.stepId,
      step,
    }));
    for (const qid of drawnQuestionIds) {
      const q = questionMap.get(qid);
      if (q && !isQuestionArchived(q, lessonKind)) {
        items.push({ kind: 'question', id: q.questionId, question: q });
      }
    }
    if (items.length > 0) return items;
  }

  let items: LessonPlaylistItem[] = [];
  if (lesson.flow && lesson.flow.length > 0) {
    for (const entry of lesson.flow) {
      if (entry.kind === 'step') {
        const step = stepMap.get(entry.id);
        if (step) items.push({ kind: 'step', id: step.stepId, step });
      } else {
        const question = questionMap.get(entry.id);
        if (!question) continue;
        if (lessonKind === 'mastery_assessment') {
          if (!isQuestionArchived(question, lessonKind)) {
            items.push({ kind: 'question', id: question.questionId, question });
          }
        } else if (isQuestionActiveForStandardLearning(question)) {
          items.push({ kind: 'question', id: question.questionId, question });
        }
      }
    }
  } else {
    items = [
      ...lesson.steps.map((step) => ({ kind: 'step' as const, id: step.stepId, step })),
      ...lesson.questions
        .filter((q) =>
          lessonKind === 'mastery_assessment'
            ? !isQuestionArchived(q, lessonKind)
            : isQuestionActiveForStandardLearning(q),
        )
        .map((question) => ({
          kind: 'question' as const,
          id: question.questionId,
          question,
        })),
    ];
  }

  if (lessonKind !== 'mastery_assessment') {
    items = avoidConsecutivePatterns(items);
  }
  return items;
}

function initializeItemSlice(item: LessonPlaylistItem): {
  initialItemFen: string;
  currentFen: string;
  lastMove: { from: Square; to: Square; animated?: boolean } | null;
  currentSequenceNodes: PlayerMoveNode[];
  initialAutoMovePlayed: boolean;
  feedbackText: string | null;
  calculationReady: boolean;
} {
  if (item.kind === 'step') {
    return {
      initialItemFen: item.step.fen,
      currentFen: item.step.fen,
      lastMove: null,
      currentSequenceNodes: [],
      initialAutoMovePlayed: false,
      feedbackText: null,
      calculationReady: true,
    };
  }

  const q = item.question;
  let startFen = q.fen;
  let lastMove: { from: Square; to: Square; animated?: boolean } | null = null;
  let autoPlayed = false;

  if (q.initialOpponentMove) {
    const applied = applyMove(q.fen, q.initialOpponentMove, 1);
    if (applied.ok) {
      startFen = applied.fenAfter;
      lastMove = {
        from: applied.move.from,
        to: applied.move.to,
        animated: true,
      };
      autoPlayed = true;
    }
  }

  return {
    initialItemFen: startFen,
    currentFen: startFen,
    lastMove,
    currentSequenceNodes: q.type === 'sequence' ? q.solutionLines : [],
    initialAutoMovePlayed: autoPlayed,
    feedbackText: null,
    calculationReady: q.calculationMode !== 'calculate',
  };
}

export interface FreshSessionOptions {
  drawnQuestionIds?: string[];
  unseenQuestionIds?: string[];
  assessmentMode?: boolean;
  assessmentType?: 'formal' | 'review-check';
  insufficientUnseenReason?: string;
}

export function createFreshLessonSession(
  lesson: Lesson,
  nowMs: number = Date.now(),
  options: FreshSessionOptions = {},
): LessonSessionState {
  const assessmentMode = options.assessmentMode ?? lesson.lessonKind === 'mastery_assessment';
  const assessmentType = options.assessmentType ?? (assessmentMode ? 'formal' : undefined);
  const insufficientUnseenReason = options.insufficientUnseenReason;
  const drawnQuestionIds = options.drawnQuestionIds;
  const unseenQuestionIds = options.unseenQuestionIds;
  const playlist = buildLessonPlaylist(lesson, drawnQuestionIds);
  const firstItem = playlist[0];
  const init = firstItem
    ? initializeItemSlice(firstItem)
    : {
        initialItemFen: '8/8/8/8/8/8/8/8 w - - 0 1',
        currentFen: '8/8/8/8/8/8/8/8 w - - 0 1',
        lastMove: null,
        currentSequenceNodes: [],
        initialAutoMovePlayed: false,
        feedbackText: null,
        calculationReady: true,
      };
  const iso = new Date(nowMs).toISOString();

  return {
    lesson,
    playlist,
    sessionId: createUuid(),
    revision: 1,
    closed: false,
    currentIndex: 0,
    initialItemFen: init.initialItemFen,
    currentFen: init.currentFen,
    moveHistory: [],
    lastMove: init.lastMove,
    stepDemoIndex: 0,
    stepRequiredCompleted: false,
    answerState: 'idle',
    attemptCount: 0,
    maxHintLevelUsed: 0,
    hintUsedCountInItem: 0,
    activeHint: null,
    selectedSquares: [],
    selectedOptionIds: [],
    currentSequenceNodes: init.currentSequenceNodes,
    sequencePath: [],
    resolvedPracticeReplies: {},
    initialAutoMovePlayed: init.initialAutoMovePlayed,
    feedbackText: null,
    feedbackTone: 'neutral',
    transientHighlights: [],
    transientArrows: [],
    completedItemIds: [],
    itemResults: {},
    itemStartedAtMs: nowMs,
    startedAt: iso,
    updatedAt: iso,
    isLessonCompleted: playlist.length === 0,
    drawnQuestionIds: drawnQuestionIds ? [...drawnQuestionIds] : undefined,
    unseenQuestionIds: unseenQuestionIds ? [...unseenQuestionIds] : undefined,
    assessmentMode,
    assessmentType,
    insufficientUnseenReason,
    calculationReady: init.calculationReady,
    predictExpectingOpponent: false,
    pendingReplyBranches: [],
  };
}

function replaySequenceNodes(
  rootNodes: PlayerMoveNode[],
  moveHistory: UciMove[],
): { nodes: PlayerMoveNode[]; pendingReplyBranches: OpponentReplyBranch[] } | null {
  let activeNodes = rootNodes;
  for (let i = 0; i < moveHistory.length; i += 2) {
    const userUci = moveHistory[i];
    const matched = activeNodes.find((n) => n.move === userUci);
    if (!matched) return null;

    const replyUci = moveHistory[i + 1];
    if (!replyUci) {
      return {
        nodes: [],
        pendingReplyBranches: matched.replies ? [...matched.replies] : [],
      };
    }
    const branch = matched.replies?.find((r) => r.move === replyUci);
    if (!branch) return null;
    activeNodes = branch.next;
  }
  return { nodes: activeNodes, pendingReplyBranches: [] };
}

/**
 * 保存済みスナップショットから安全に状態を復元する。
 * 教材更新 (contentVersion 変更) や手履歴不整合がある場合は、
 * 既存学習履歴を破壊せず安全にフォールバックする。
 */
export function restoreLessonSession(
  lesson: Lesson,
  snapshot: LessonSessionSnapshot | null,
  nowMs: number = Date.now(),
  freshOptions: FreshSessionOptions = {},
): { state: LessonSessionState; restoreStatus: SessionRestoreStatus } {
  if (!snapshot || snapshot.closed) {
    return {
      state: createFreshLessonSession(lesson, nowMs, freshOptions),
      restoreStatus: 'fresh',
    };
  }

  const restoredAssessmentMode =
    snapshot.assessmentMode ?? freshOptions.assessmentMode ?? lesson.lessonKind === 'mastery_assessment';
  const restoredAssessmentType =
    snapshot.assessmentType ?? freshOptions.assessmentType ?? (restoredAssessmentMode ? 'formal' : undefined);
  const restoredInsufficientReason =
    snapshot.insufficientUnseenReason ?? freshOptions.insufficientUnseenReason;
  const restoredDrawnIds = snapshot.drawnQuestionIds ?? freshOptions.drawnQuestionIds;
  const restoredUnseenIds = snapshot.unseenQuestionIds ?? freshOptions.unseenQuestionIds;
  const playlist = buildLessonPlaylist(lesson, restoredDrawnIds);
  const validItemIds = new Set(playlist.map((p) => p.id));

  // 完了済み項目・結果は現在も存在する ID だけ保持
  const preservedCompleted = snapshot.completedItemIds.filter((id) => validItemIds.has(id));
  const preservedResults: Record<string, SessionItemResult> = {};
  for (const [k, v] of Object.entries(snapshot.itemResults)) {
    if (validItemIds.has(k)) {
      preservedResults[k] = v;
    }
  }

  const targetIdx = playlist.findIndex((p) => p.id === snapshot.currentItemId);
  if (targetIdx === -1) {
    const fresh = createFreshLessonSession(lesson, nowMs, {
      drawnQuestionIds: restoredDrawnIds,
      unseenQuestionIds: restoredUnseenIds,
      assessmentMode: restoredAssessmentMode,
      assessmentType: restoredAssessmentType,
      insufficientUnseenReason: restoredInsufficientReason,
    });
    return {
      state: {
        ...fresh,
        sessionId: snapshot.sessionId,
        revision: snapshot.revision + 1,
        completedItemIds: preservedCompleted,
        itemResults: preservedResults,
        startedAt: snapshot.startedAt,
      },
      restoreStatus: 'fallback-start',
    };
  }

  const item = playlist[targetIdx];
  const init = initializeItemSlice(item);
  const fenCheck = validateFen(snapshot.currentFen);

  // 初期局面から moveHistory を 1 手ずつ再生し、FEN と手順の整合性を検証
  let replayOk = fenCheck.valid;
  let simFen = init.initialItemFen;
  let lastMoved: { from: Square; to: Square; animated?: boolean } | null = init.lastMove;

  if (item.kind === 'step') {
    const clampedDemo = Math.min(snapshot.stepDemoIndex, item.step.demoMoves.length);
    if (snapshot.stepRequiredCompleted && item.step.requiredMove) {
      const r1 = applyMove(simFen, item.step.requiredMove);
      if (!r1.ok) {
        replayOk = false;
      } else {
        simFen = r1.fenAfter;
        lastMoved = { from: r1.move.from, to: r1.move.to, animated: false };
        if (item.step.autoOpponentMove) {
          const r2 = applyMove(simFen, item.step.autoOpponentMove);
          if (!r2.ok) {
            replayOk = false;
          } else {
            simFen = r2.fenAfter;
            lastMoved = { from: r2.move.from, to: r2.move.to, animated: false };
          }
        }
      }
    } else {
      for (let i = 0; i < clampedDemo; i++) {
        const r = applyMove(simFen, item.step.demoMoves[i]);
        if (!r.ok) {
          replayOk = false;
          break;
        }
        simFen = r.fenAfter;
        lastMoved = { from: r.move.from, to: r.move.to, animated: false };
      }
    }
  } else {
    for (const uci of snapshot.moveHistory) {
      const r = applyMove(simFen, uci);
      if (!r.ok) {
        replayOk = false;
        break;
      }
      simFen = r.fenAfter;
      lastMoved = { from: r.move.from, to: r.move.to, animated: false };
    }
  }

  if (!replayOk || !fenCheck.valid || simFen !== fenCheck.normalizedFen) {
    // 教材更新等で該当アイテムの局面・手順が合わなくなった場合のみ該当アイテム初期位置へフォールバック
    return {
      state: {
        lesson,
        playlist,
        sessionId: snapshot.sessionId,
        revision: snapshot.revision + 1,
        closed: false,
        currentIndex: targetIdx,
        initialItemFen: init.initialItemFen,
        currentFen: init.currentFen,
        moveHistory: [],
        lastMove: init.lastMove,
        stepDemoIndex: 0,
        stepRequiredCompleted: false,
        answerState: 'idle',
        attemptCount: 0,
        maxHintLevelUsed: 0,
        hintUsedCountInItem: 0,
        activeHint: null,
        selectedSquares: [],
        selectedOptionIds: [],
        currentSequenceNodes: init.currentSequenceNodes,
        sequencePath: [],
        resolvedPracticeReplies: {},
        initialAutoMovePlayed: init.initialAutoMovePlayed,
        feedbackText: '教材内容の更新により、この問題の開始局面から再開しました。',
        feedbackTone: 'warning',
        transientHighlights: [],
        transientArrows: [],
        completedItemIds: preservedCompleted,
        itemResults: preservedResults,
        itemStartedAtMs: nowMs,
        startedAt: snapshot.startedAt,
        updatedAt: new Date(nowMs).toISOString(),
        isLessonCompleted: false,
        drawnQuestionIds: restoredDrawnIds ? [...restoredDrawnIds] : undefined,
        unseenQuestionIds: restoredUnseenIds ? [...restoredUnseenIds] : undefined,
        assessmentMode: restoredAssessmentMode,
        calculationReady: init.calculationReady,
        predictExpectingOpponent: false,
        pendingReplyBranches: [],
      },
      restoreStatus: 'fallback-item',
    };
  }

  let restoredSequenceNodes = init.currentSequenceNodes;
  let restoredPendingReplies: OpponentReplyBranch[] = [];
  if (item.kind === 'question' && item.question.type === 'sequence' && snapshot.moveHistory.length > 0) {
    const seqRes = replaySequenceNodes(item.question.solutionLines, snapshot.moveHistory);
    if (!seqRes) {
      return {
        state: {
          ...createFreshLessonSession(lesson, nowMs),
          sessionId: snapshot.sessionId,
          revision: snapshot.revision + 1,
          currentIndex: targetIdx,
          initialItemFen: init.initialItemFen,
          currentFen: init.currentFen,
          lastMove: init.lastMove,
          currentSequenceNodes: init.currentSequenceNodes,
          initialAutoMovePlayed: init.initialAutoMovePlayed,
          completedItemIds: preservedCompleted,
          itemResults: preservedResults,
          startedAt: snapshot.startedAt,
          feedbackText: '教材内容の更新により、この問題の開始局面から再開しました。',
          feedbackTone: 'warning',
        },
        restoreStatus: 'fallback-item',
      };
    }
    restoredSequenceNodes = seqRes.nodes;
    if (item.question.calculationMode === 'predict-line') {
      restoredPendingReplies = seqRes.pendingReplyBranches;
    }
  }

  const hintLevel = snapshot.maxHintLevelUsed;
  const restoredHint =
    item.kind === 'question' && hintLevel !== 0
      ? getQuestionHint(item.question, hintLevel, restoredSequenceNodes)
      : null;

  return {
    state: {
      lesson,
      playlist,
      sessionId: snapshot.sessionId,
      revision: snapshot.revision,
      closed: false,
      currentIndex: targetIdx,
      initialItemFen: init.initialItemFen,
      currentFen: simFen,
      moveHistory: [...snapshot.moveHistory],
      lastMove: lastMoved,
      stepDemoIndex:
        item.kind === 'step'
          ? Math.min(snapshot.stepDemoIndex, item.step.demoMoves.length)
          : 0,
      stepRequiredCompleted: snapshot.stepRequiredCompleted,
      answerState: snapshot.answerState,
      attemptCount: snapshot.attemptCount,
      maxHintLevelUsed: snapshot.maxHintLevelUsed,
      hintUsedCountInItem: snapshot.hintUsedCountInItem,
      activeHint: restoredHint,
      selectedSquares: [...snapshot.selectedSquares],
      selectedOptionIds: [...snapshot.selectedOptionIds],
      currentSequenceNodes: restoredSequenceNodes,
      sequencePath: [...snapshot.sequencePath],
      resolvedPracticeReplies: { ...snapshot.resolvedPracticeReplies },
      initialAutoMovePlayed: snapshot.initialAutoMovePlayed,
      feedbackText: null,
      feedbackTone: 'neutral',
      transientHighlights: restoredHint?.highlights ?? [],
      transientArrows: restoredHint?.arrows ?? [],
      completedItemIds: preservedCompleted,
      itemResults: preservedResults,
      itemStartedAtMs: nowMs,
      startedAt: snapshot.startedAt,
      updatedAt: snapshot.updatedAt,
      isLessonCompleted: false,
      drawnQuestionIds: restoredDrawnIds ? [...restoredDrawnIds] : undefined,
      unseenQuestionIds: restoredUnseenIds ? [...restoredUnseenIds] : undefined,
      assessmentMode: restoredAssessmentMode,
      assessmentType: restoredAssessmentType,
      insufficientUnseenReason: restoredInsufficientReason,
      calculationReady: snapshot.moveHistory.length > 0 ? true : init.calculationReady,
      predictExpectingOpponent: restoredPendingReplies.length > 0,
      pendingReplyBranches: restoredPendingReplies,
    },
    restoreStatus: 'exact',
  };
}

export function toSessionSnapshot(state: LessonSessionState): LessonSessionSnapshot {
  const currentItem = state.playlist[state.currentIndex];
  return {
    lessonId: state.lesson.lessonId,
    sessionId: state.sessionId,
    revision: state.revision,
    closed: state.closed,
    contentVersion: state.lesson.contentVersion,
    currentIndex: state.currentIndex,
    currentItemId: currentItem?.id ?? '',
    currentItemKind: currentItem?.kind ?? 'step',
    currentFen: state.currentFen,
    moveHistory: [...state.moveHistory],
    stepDemoIndex: state.stepDemoIndex,
    stepRequiredCompleted: state.stepRequiredCompleted,
    answerState: state.answerState,
    attemptCount: state.attemptCount,
    maxHintLevelUsed: state.maxHintLevelUsed,
    hintUsedCountInItem: state.hintUsedCountInItem,
    selectedSquares: [...state.selectedSquares],
    selectedOptionIds: [...state.selectedOptionIds],
    sequencePath: [...state.sequencePath],
    resolvedPracticeReplies: { ...state.resolvedPracticeReplies },
    initialAutoMovePlayed: state.initialAutoMovePlayed,
    completedItemIds: [...state.completedItemIds],
    itemResults: { ...state.itemResults },
    drawnQuestionIds: state.drawnQuestionIds ? [...state.drawnQuestionIds] : undefined,
    unseenQuestionIds: state.unseenQuestionIds ? [...state.unseenQuestionIds] : undefined,
    assessmentMode: state.assessmentMode,
    assessmentType: state.assessmentType,
    insufficientUnseenReason: state.insufficientUnseenReason,
    startedAt: state.startedAt,
    updatedAt: state.updatedAt,
  };
}

function bumpRevision(
  state: LessonSessionState,
  patch: Partial<LessonSessionState>,
  nowMs: number = Date.now(),
): LessonSessionState {
  return {
    ...state,
    ...patch,
    revision: state.revision + 1,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

export function stepDemoTo(
  state: LessonSessionState,
  targetDemoIndex: number,
  nowMs: number = Date.now(),
): LessonSessionState {
  const item = state.playlist[state.currentIndex];
  if (item.kind !== 'step') return state;

  const clamped = Math.max(0, Math.min(item.step.demoMoves.length, targetDemoIndex));
  let simFen = item.step.fen;
  let lastMoved: { from: Square; to: Square; animated?: boolean } | null = null;

  for (let i = 0; i < clamped; i++) {
    const res = applyMove(simFen, item.step.demoMoves[i]);
    if (!res.ok) break;
    simFen = res.fenAfter;
    lastMoved = { from: res.move.from, to: res.move.to, animated: true };
  }

  return bumpRevision(
    state,
    {
      currentFen: simFen,
      lastMove: lastMoved,
      stepDemoIndex: clamped,
      feedbackText: item.step.demoMoveComments[String(clamped)] ?? null,
      feedbackTone: 'neutral',
    },
    nowMs,
  );
}

export function submitStepRequiredMove(
  state: LessonSessionState,
  uci: UciMove,
  nowMs: number = Date.now(),
): SessionActionEffects {
  const item = state.playlist[state.currentIndex];
  if (item.kind !== 'step') return { state };

  const step = item.step;
  const accepted = [
    ...(step.requiredMove ? [step.requiredMove] : []),
    ...(step.acceptedRequiredMoves ?? []),
  ];
  if (accepted.length === 0 || state.stepRequiredCompleted) return { state };

  const applied = applyMove(state.currentFen, uci);
  if (!applied.ok) {
    return { state, soundEffect: 'illegal' };
  }

  if (!accepted.includes(applied.move.uci)) {
    return {
      soundEffect: 'illegal',
      state: bumpRevision(
        state,
        {
          feedbackText:
            step.requiredMoveFeedback?.incorrect ??
            `${applied.move.san} ではありません。解説やハイライトを参考に別の手を試してみましょう。`,
          feedbackTone: 'error',
          transientHighlights: [{ square: applied.move.to, type: 'incorrect' }],
        },
        nowMs,
      ),
    };
  }

  let nextFen = applied.fenAfter;
  let lastMoved = { from: applied.move.from, to: applied.move.to, animated: true };
  const moves = [applied.move.uci];

  if (step.autoOpponentMove) {
    const opp = applyMove(nextFen, step.autoOpponentMove);
    if (opp.ok) {
      nextFen = opp.fenAfter;
      lastMoved = { from: opp.move.from, to: opp.move.to, animated: true };
      moves.push(opp.move.uci);
    }
  }

  const completedIds = state.completedItemIds.includes(item.id)
    ? state.completedItemIds
    : [...state.completedItemIds, item.id];

  const nextState = bumpRevision(
    state,
    {
      currentFen: nextFen,
      moveHistory: moves,
      lastMove: lastMoved,
      stepRequiredCompleted: true,
      completedItemIds: completedIds,
      itemResults: {
        ...state.itemResults,
        [item.id]: {
          itemId: item.id,
          kind: 'step',
          completed: true,
          isCorrect: null,
          isFirstAttemptCorrect: null,
          attemptCount: 1,
          hintUsedCount: state.hintUsedCountInItem,
          maxHintLevelUsed: state.maxHintLevelUsed,
          skipped: false,
          durationMs: Math.max(0, nowMs - state.itemStartedAtMs),
        },
      },
      feedbackText: step.requiredMoveFeedback?.correct ?? 'その通りです！操作を確認できました。',
      feedbackTone: 'success',
      transientHighlights: [{ square: applied.move.to, type: 'correct' }],
      transientArrows: [],
    },
    nowMs,
  );

  return {
    state: nextState,
    soundEffect: applied.move.isCapture ? 'capture' : 'move',
  };
}

export function updateDraftSelection(
  state: LessonSessionState,
  patch: { selectedSquares?: Square[]; selectedOptionIds?: string[] },
  nowMs: number = Date.now(),
): LessonSessionState {
  return bumpRevision(
    state,
    {
      selectedSquares: patch.selectedSquares ?? state.selectedSquares,
      selectedOptionIds: patch.selectedOptionIds ?? state.selectedOptionIds,
    },
    nowMs,
  );
}

export function startCalculationAnswer(
  state: LessonSessionState,
  nowMs: number = Date.now(),
): LessonSessionState {
  if (state.calculationReady) return state;
  return bumpRevision(
    state,
    {
      calculationReady: true,
      feedbackText: '回答を開始しました。計算した手順の最初の手を盤面で指してください。',
      feedbackTone: 'neutral',
    },
    nowMs,
  );
}

export function submitQuestionAnswer(
  state: LessonSessionState,
  input: QuestionAnswerInput,
  nowMs: number = Date.now(),
  rng: () => number = Math.random,
): SessionActionEffects {
  const item = state.playlist[state.currentIndex];
  if (item.kind !== 'question') return { state };
  if (
    state.answerState === 'solved' ||
    state.answerState === 'revealed' ||
    state.answerState === 'skipped'
  ) {
    return { state };
  }

  // 計算モードで「回答開始」前は盤面入力を評価しない
  if (!state.calculationReady) {
    return {
      state: bumpRevision(
        state,
        {
          feedbackText: 'まずは頭の中で手順を計算し、「計算完了・回答を開始」を押してください。',
          feedbackTone: 'warning',
        },
        nowMs,
      ),
    };
  }

  const q = item.question;
  const userMoveCount =
    q.type === 'practice' ? Math.floor(state.moveHistory.length / 2) : state.moveHistory.length;

  const evalRes = evaluateQuestionAnswer(q, input, {
    initialQuestionFen: state.initialItemFen,
    currentFen: state.currentFen,
    moveHistory: state.moveHistory,
    userMoveCount,
    currentSequenceNodes: state.currentSequenceNodes,
    predictExpectingOpponent: state.predictExpectingOpponent,
    pendingReplyBranches: state.pendingReplyBranches,
    resolvedRepliesCache: state.resolvedPracticeReplies,
    rng,
  });

  // 入力不足や非合法手など試行カウント対象外
  if (!evalRes.countsAsAttempt && evalRes.outcome === 'incorrect') {
    return {
      soundEffect: 'illegal',
      state: bumpRevision(
        state,
        {
          feedbackText: evalRes.feedbackText,
          feedbackTone: 'error',
        },
        nowMs,
      ),
    };
  }

  // Type G スクリプト未定義などの unsupported: 誤答としてカウントしない
  if (evalRes.outcome === 'unsupported') {
    const nextMoves =
      input.kind === 'move' && evalRes.nextFen !== state.currentFen
        ? [...state.moveHistory, input.uci]
        : state.moveHistory;
    const parsedMove = input.kind === 'move' ? parseUciMove(input.uci) : null;
    return {
      soundEffect: 'move',
      state: bumpRevision(
        state,
        {
          currentFen: evalRes.nextFen,
          moveHistory: nextMoves,
          lastMove:
            parsedMove && evalRes.nextFen !== state.currentFen
              ? { from: parsedMove.from, to: parsedMove.to, animated: true }
              : state.lastMove,
          answerState: 'unsupported',
          feedbackText: evalRes.feedbackText,
          feedbackTone: 'warning',
          transientHighlights: evalRes.boardHighlights,
          transientArrows: evalRes.boardArrows,
        },
        nowMs,
      ),
    };
  }

  const nextAttemptCount = evalRes.countsAsAttempt
    ? state.attemptCount + 1
    : state.attemptCount;

  const attemptToRecord: RecordQuestionAttemptInput | undefined = evalRes.countsAsAttempt
    ? {
        sessionId: state.sessionId,
        questionId: q.questionId,
        lessonId: state.lesson.lessonId,
        attemptIndex: nextAttemptCount,
        submittedMoveUci: input.kind === 'move' ? input.uci : undefined,
        submittedValues:
          input.kind === 'squares'
            ? input.squares
            : input.kind === 'options'
              ? input.optionIds
              : undefined,
        isCorrect: evalRes.outcome === 'correct',
        hintLevelAtAttempt: state.maxHintLevelUsed,
        mistakeTags: evalRes.mistakeTags,
        fenAtAttempt: state.currentFen,
        attemptedAt: new Date(nowMs).toISOString(),
      }
    : undefined;

  // Type B / G の途中進行（相手応手自動再生）
  if (evalRes.outcome === 'progress') {
    const nextHistory = [...state.moveHistory];
    if (input.kind === 'move') nextHistory.push(input.uci);
    if (evalRes.opponentAutoMove) nextHistory.push(evalRes.opponentAutoMove.uci);

    const parsedLast = evalRes.opponentAutoMove
      ? { from: evalRes.opponentAutoMove.from, to: evalRes.opponentAutoMove.to, animated: true }
      : input.kind === 'move'
        ? (() => {
            const p = parseUciMove(input.uci);
            return p ? { from: p.from, to: p.to, animated: true } : state.lastMove;
          })()
        : state.lastMove;

    const nextRepliesCache = evalRes.resolvedReplyEntry
      ? {
          ...state.resolvedPracticeReplies,
          [evalRes.resolvedReplyEntry.key]: evalRes.resolvedReplyEntry.moveUci,
        }
      : state.resolvedPracticeReplies;

    const nextPendingReplies = evalRes.pendingReplyBranches ?? [];
    const nextExpectingOpponent = nextPendingReplies.length > 0;

    return {
      attemptToRecord,
      soundEffect: 'move',
      state: bumpRevision(
        state,
        {
          currentFen: evalRes.nextFen,
          moveHistory: nextHistory,
          lastMove: parsedLast,
          answerState: 'in_progress',
          currentSequenceNodes: evalRes.nextSequenceNodes ?? state.currentSequenceNodes,
          predictExpectingOpponent: nextExpectingOpponent,
          pendingReplyBranches: nextPendingReplies,
          sequencePath:
            q.type === 'sequence' ? nextHistory : state.sequencePath,
          resolvedPracticeReplies: nextRepliesCache,
          feedbackText: evalRes.feedbackText,
          feedbackTone: 'neutral',
          transientHighlights: evalRes.boardHighlights,
          transientArrows: evalRes.boardArrows,
        },
        nowMs,
      ),
    };
  }

  // 不正解（確認テストモードでは初回誤答で問題確定・再回答不可）
  if (evalRes.outcome === 'incorrect') {
    if (state.assessmentMode) {
      const durationMs = Math.max(0, nowMs - state.itemStartedAtMs);
      const completedIds = state.completedItemIds.includes(item.id)
        ? state.completedItemIds
        : [...state.completedItemIds, item.id];

      const existingRes = state.itemResults[item.id];
      const resultRecord: SessionItemResult = existingRes ?? {
        itemId: item.id,
        kind: 'question',
        completed: true,
        isCorrect: false,
        isFirstAttemptCorrect: false,
        attemptCount: nextAttemptCount,
        hintUsedCount: state.hintUsedCountInItem,
        maxHintLevelUsed: state.maxHintLevelUsed,
        skipped: false,
        revealedSolution: false,
        durationMs,
      };

      const historyToRecord: RecordQuestionHistoryInput | undefined = existingRes
        ? undefined
        : {
            sessionId: state.sessionId,
            questionId: q.questionId,
            lessonId: state.lesson.lessonId,
            lessonContentVersion: state.lesson.contentVersion,
            questionVersion: q.questionVersion ?? 1,
            evaluationStatus: 'valid',
            questionType: q.type,
            tags: q.tags,
            skillTags: q.skillTags,
            revealedSolution: false,
            isFirstAttempt: nextAttemptCount === 1,
            attemptCount: nextAttemptCount,
            hintUsedCount: state.hintUsedCountInItem,
            hintLevelUsed: state.maxHintLevelUsed,
            isFirstAttemptCorrect: false,
            isCorrect: false,
            skipped: false,
            durationMs,
            answeredAt: new Date(nowMs).toISOString(),
          };

      return {
        attemptToRecord,
        historyToRecord,
        soundEffect: 'illegal',
        state: bumpRevision(
          state,
          {
            answerState: 'skipped', // 回答確定・次へ進める状態に固定
            attemptCount: nextAttemptCount,
            predictExpectingOpponent: false,
            pendingReplyBranches: [],
            feedbackText: `不正解として記録しました（確認テストのため再回答不可）。${evalRes.feedbackText}`,
            feedbackTone: 'error',
            transientHighlights: evalRes.boardHighlights,
            transientArrows: evalRes.boardArrows,
            completedItemIds: completedIds,
            itemResults: {
              ...state.itemResults,
              [item.id]: resultRecord,
            },
          },
          nowMs,
        ),
      };
    }

    return {
      attemptToRecord,
      soundEffect: 'illegal',
      state: bumpRevision(
        state,
        {
          answerState: 'incorrect',
          attemptCount: nextAttemptCount,
          feedbackText: evalRes.feedbackText,
          feedbackTone: 'error',
          transientHighlights: evalRes.boardHighlights,
          transientArrows: evalRes.boardArrows,
        },
        nowMs,
      ),
    };
  }

  // 正解・問題完了
  const nextHistory = [...state.moveHistory];
  if (input.kind === 'move' && evalRes.nextFen !== state.currentFen) {
    nextHistory.push(input.uci);
  }
  if (evalRes.opponentAutoMove) {
    nextHistory.push(evalRes.opponentAutoMove.uci);
  }

  const parsedMove = input.kind === 'move' ? parseUciMove(input.uci) : null;
  const lastMoveAfter = evalRes.opponentAutoMove
    ? { from: evalRes.opponentAutoMove.from, to: evalRes.opponentAutoMove.to, animated: true }
    : parsedMove && evalRes.nextFen !== state.currentFen
      ? { from: parsedMove.from, to: parsedMove.to, animated: true }
      : state.lastMove;

  const isFirstAttempt = nextAttemptCount === 1;
  const isFirstAttemptCorrect = isFirstAttempt;
  const durationMs = Math.max(0, nowMs - state.itemStartedAtMs);

  const completedIds = state.completedItemIds.includes(item.id)
    ? state.completedItemIds
    : [...state.completedItemIds, item.id];

  const resultRecord: SessionItemResult = {
    itemId: item.id,
    kind: 'question',
    completed: true,
    isCorrect: true,
    isFirstAttemptCorrect,
    attemptCount: nextAttemptCount,
    hintUsedCount: state.hintUsedCountInItem,
    maxHintLevelUsed: state.maxHintLevelUsed,
    skipped: false,
    durationMs,
  };

  const historyToRecord: RecordQuestionHistoryInput = {
    sessionId: state.sessionId,
    questionId: q.questionId,
    lessonId: state.lesson.lessonId,
    lessonContentVersion: state.lesson.contentVersion,
    questionVersion: q.questionVersion ?? 1,
    evaluationStatus: 'valid',
    questionType: q.type,
    tags: q.tags,
    skillTags: q.skillTags,
    revealedSolution: false,
    isFirstAttempt,
    attemptCount: nextAttemptCount,
    hintUsedCount: state.hintUsedCountInItem,
    hintLevelUsed: state.maxHintLevelUsed,
    isFirstAttemptCorrect,
    isCorrect: true,
    skipped: false,
    durationMs,
    answeredAt: new Date(nowMs).toISOString(),
  };

  return {
    attemptToRecord,
    historyToRecord,
    soundEffect: 'gameEnd',
    state: bumpRevision(
      state,
      {
        currentFen: evalRes.nextFen,
        moveHistory: nextHistory,
        lastMove: lastMoveAfter,
        answerState: 'solved',
        attemptCount: nextAttemptCount,
        predictExpectingOpponent: false,
        pendingReplyBranches: [],
        feedbackText: evalRes.feedbackText,
        feedbackTone: 'success',
        transientHighlights: evalRes.boardHighlights,
        transientArrows: evalRes.boardArrows,
        completedItemIds: completedIds,
        itemResults: {
          ...state.itemResults,
          [item.id]: resultRecord,
        },
      },
      nowMs,
    ),
  };
}

export function requestQuestionHint(
  state: LessonSessionState,
  nowMs: number = Date.now(),
): LessonSessionState {
  if (state.assessmentMode && (state.lesson.assessmentConfig?.disallowHints ?? true)) {
    return state;
  }
  const item = state.playlist[state.currentIndex];
  if (item.kind !== 'question') return state;

  const nextLevel = Math.min(3, state.maxHintLevelUsed + 1) as 1 | 2 | 3;
  const hint = getQuestionHint(item.question, nextLevel, state.currentSequenceNodes);
  const increasedCount =
    nextLevel > state.maxHintLevelUsed
      ? state.hintUsedCountInItem + 1
      : state.hintUsedCountInItem;

  return bumpRevision(
    state,
    {
      maxHintLevelUsed: nextLevel,
      hintUsedCountInItem: increasedCount,
      activeHint: hint,
      transientHighlights: hint.highlights,
      transientArrows: hint.arrows,
    },
    nowMs,
  );
}

export function revealQuestionSolution(
  state: LessonSessionState,
  nowMs: number = Date.now(),
): SessionActionEffects {
  if (state.assessmentMode && (state.lesson.assessmentConfig?.disallowReveal ?? true)) {
    return { state };
  }
  const item = state.playlist[state.currentIndex];
  if (item.kind !== 'question') return { state };

  const q = item.question;
  const hint3 = getQuestionHint(q, 3, state.currentSequenceNodes);
  const durationMs = Math.max(0, nowMs - state.itemStartedAtMs);
  const completedIds = state.completedItemIds.includes(item.id)
    ? state.completedItemIds
    : [...state.completedItemIds, item.id];

  const existingResult = state.itemResults[item.id];
  const finalAttemptCount = Math.max(1, state.attemptCount);

  const historyToRecord: RecordQuestionHistoryInput | undefined = existingResult
    ? undefined
    : {
        sessionId: state.sessionId,
        questionId: q.questionId,
        lessonId: state.lesson.lessonId,
        lessonContentVersion: state.lesson.contentVersion,
        questionVersion: q.questionVersion ?? 1,
        evaluationStatus: 'valid',
        questionType: q.type,
        tags: q.tags,
        skillTags: q.skillTags,
        revealedSolution: true,
        isFirstAttempt: false,
        attemptCount: finalAttemptCount,
        hintUsedCount: state.hintUsedCountInItem,
        hintLevelUsed: state.maxHintLevelUsed,
        isFirstAttemptCorrect: false,
        isCorrect: false,
        skipped: false,
        durationMs,
        answeredAt: new Date(nowMs).toISOString(),
      };

  return {
    historyToRecord,
    state: bumpRevision(
      state,
      {
        answerState: 'revealed',
        feedbackText: q.explanation,
        feedbackTone: 'neutral',
        transientHighlights: [...hint3.highlights, ...q.explanationHighlights],
        transientArrows: [...hint3.arrows, ...q.explanationArrows],
        completedItemIds: completedIds,
        itemResults: existingResult
          ? state.itemResults
          : {
              ...state.itemResults,
              [item.id]: {
                itemId: item.id,
                kind: 'question',
                completed: true,
                isCorrect: false,
                isFirstAttemptCorrect: false,
                attemptCount: finalAttemptCount,
                hintUsedCount: state.hintUsedCountInItem,
                maxHintLevelUsed: state.maxHintLevelUsed,
                skipped: false,
                revealedSolution: true,
                durationMs,
              },
            },
      },
      nowMs,
    ),
  };
}

export function skipCurrentItem(
  state: LessonSessionState,
  nowMs: number = Date.now(),
): SessionActionEffects {
  if (state.assessmentMode) return { state };
  const item = state.playlist[state.currentIndex];
  const durationMs = Math.max(0, nowMs - state.itemStartedAtMs);
  const completedIds = state.completedItemIds.includes(item.id)
    ? state.completedItemIds
    : [...state.completedItemIds, item.id];

  let historyToRecord: RecordQuestionHistoryInput | undefined;
  const existingResult = state.itemResults[item.id];

  if (item.kind === 'question' && !existingResult) {
    historyToRecord = {
      sessionId: state.sessionId,
      questionId: item.question.questionId,
      lessonId: state.lesson.lessonId,
      lessonContentVersion: state.lesson.contentVersion,
      questionVersion: item.question.questionVersion ?? 1,
      evaluationStatus: 'valid',
      questionType: item.question.type,
      tags: item.question.tags,
      skillTags: item.question.skillTags,
      isFirstAttempt: false,
      attemptCount: state.attemptCount,
      hintUsedCount: state.hintUsedCountInItem,
      hintLevelUsed: state.maxHintLevelUsed,
      isFirstAttemptCorrect: false,
      isCorrect: false,
      skipped: true,
      durationMs,
      answeredAt: new Date(nowMs).toISOString(),
    };
  }

  const nextResults = existingResult
    ? state.itemResults
    : {
        ...state.itemResults,
        [item.id]: {
          itemId: item.id,
          kind: item.kind,
          completed: true,
          isCorrect: item.kind === 'question' ? false : null,
          isFirstAttemptCorrect: item.kind === 'question' ? false : null,
          attemptCount: state.attemptCount,
          hintUsedCount: state.hintUsedCountInItem,
          maxHintLevelUsed: state.maxHintLevelUsed,
          skipped: true,
          durationMs,
        },
      };

  return {
    historyToRecord,
    state: bumpRevision(
      state,
      {
        answerState: 'skipped',
        completedItemIds: completedIds,
        itemResults: nextResults,
        feedbackText: 'この項目をスキップしました。',
        feedbackTone: 'warning',
      },
      nowMs,
    ),
  };
}

export function retryCurrentItem(
  state: LessonSessionState,
  nowMs: number = Date.now(),
): LessonSessionState {
  // 確認テストモードではやり直しによる初回回答リセットを禁止
  if (state.assessmentMode) return state;
  const item = state.playlist[state.currentIndex];
  const init = initializeItemSlice(item);
  return bumpRevision(
    state,
    {
      initialItemFen: init.initialItemFen,
      currentFen: init.currentFen,
      moveHistory: [],
      lastMove: init.lastMove,
      stepDemoIndex: 0,
      stepRequiredCompleted: false,
      answerState: 'idle',
      selectedSquares: [],
      selectedOptionIds: [],
      currentSequenceNodes: init.currentSequenceNodes,
      sequencePath: [],
      initialAutoMovePlayed: init.initialAutoMovePlayed,
      calculationReady: init.calculationReady,
      predictExpectingOpponent: false,
      pendingReplyBranches: [],
      feedbackText: null,
      feedbackTone: 'neutral',
      transientHighlights: [],
      transientArrows: [],
    },
    nowMs,
  );
}

/**
 * Type G などで想定外の手 (unsupported) を指した際、直前の局面へ1手戻す
 */
export function undoLastUserMoveInItem(
  state: LessonSessionState,
  nowMs: number = Date.now(),
): LessonSessionState {
  if (state.moveHistory.length === 0) return state;
  const nextHistory = state.moveHistory.slice(0, -1);
  let simFen = state.initialItemFen;
  let lastMoved: { from: Square; to: Square; animated?: boolean } | null = null;
  for (const uci of nextHistory) {
    const r = applyMove(simFen, uci);
    if (!r.ok) break;
    simFen = r.fenAfter;
    lastMoved = { from: r.move.from, to: r.move.to, animated: false };
  }

  return bumpRevision(
    state,
    {
      currentFen: simFen,
      moveHistory: nextHistory,
      lastMove: lastMoved,
      answerState: nextHistory.length > 0 ? 'in_progress' : 'idle',
      feedbackText: '1手前に戻しました。別の手を試してください。',
      feedbackTone: 'neutral',
      transientHighlights: [],
      transientArrows: [],
    },
    nowMs,
  );
}

export function moveToItemAtIndex(
  state: LessonSessionState,
  nextIndex: number,
  nowMs: number = Date.now(),
): LessonSessionState {
  if (nextIndex >= state.playlist.length) {
    // レッスン完了
    return bumpRevision(
      state,
      {
        closed: true,
        isLessonCompleted: true,
      },
      nowMs,
    );
  }

  const clamped = Math.max(0, nextIndex);
  const targetItem = state.playlist[clamped];
  const init = initializeItemSlice(targetItem);

  // 解説ステップを「次へ」で進むときはそのステップを完了マーク
  const currentItem = state.playlist[state.currentIndex];
  let nextCompleted = state.completedItemIds;
  let nextResults = state.itemResults;
  if (currentItem.kind === 'step' && !state.completedItemIds.includes(currentItem.id)) {
    nextCompleted = [...state.completedItemIds, currentItem.id];
    nextResults = {
      ...state.itemResults,
      [currentItem.id]: {
        itemId: currentItem.id,
        kind: 'step',
        completed: true,
        isCorrect: null,
        isFirstAttemptCorrect: null,
        attemptCount: 1,
        hintUsedCount: 0,
        maxHintLevelUsed: 0,
        skipped: false,
        durationMs: Math.max(0, nowMs - state.itemStartedAtMs),
      },
    };
  }

  return bumpRevision(
    state,
    {
      currentIndex: clamped,
      initialItemFen: init.initialItemFen,
      currentFen: init.currentFen,
      moveHistory: [],
      lastMove: init.lastMove,
      stepDemoIndex: 0,
      stepRequiredCompleted: false,
      answerState: 'idle',
      attemptCount: 0,
      maxHintLevelUsed: 0,
      hintUsedCountInItem: 0,
      activeHint: null,
      selectedSquares: [],
      selectedOptionIds: [],
      currentSequenceNodes: init.currentSequenceNodes,
      sequencePath: [],
      initialAutoMovePlayed: init.initialAutoMovePlayed,
      calculationReady: init.calculationReady,
      predictExpectingOpponent: false,
      pendingReplyBranches: [],
      feedbackText: null,
      feedbackTone: 'neutral',
      transientHighlights: [],
      transientArrows: [],
      completedItemIds: nextCompleted,
      itemResults: nextResults,
      itemStartedAtMs: nowMs,
    },
    nowMs,
  );
}

export interface LessonCompletionSummary {
  totalQuestions: number;
  correctCount: number;
  firstAttemptCorrectCount: number;
  skippedCount: number;
  totalHintsUsed: number;
  firstAttemptAccuracy: number | null;
  mastery: number;
}

export function computeLessonCompletionSummary(
  state: LessonSessionState,
): LessonCompletionSummary {
  const questionItems = state.playlist.filter((p) => p.kind === 'question');
  const totalQuestions = questionItems.length;

  let correctCount = 0;
  let firstAttemptCorrectCount = 0;
  let skippedCount = 0;
  let totalHintsUsed = 0;

  for (const qi of questionItems) {
    const res = state.itemResults[qi.id];
    if (!res) continue;
    if (res.isCorrect) correctCount += 1;
    if (res.isFirstAttemptCorrect) firstAttemptCorrectCount += 1;
    if (res.skipped) skippedCount += 1;
    totalHintsUsed += res.hintUsedCount;
  }

  const firstAttemptAccuracy =
    totalQuestions > 0
      ? Math.round((firstAttemptCorrectCount / totalQuestions) * 100)
      : null;

  if (totalQuestions === 0) {
    return {
      totalQuestions: 0,
      correctCount: 0,
      firstAttemptCorrectCount: 0,
      skippedCount: 0,
      totalHintsUsed: 0,
      firstAttemptAccuracy: null,
      mastery: 100,
    };
  }

  const correctRatio = correctCount / totalQuestions;
  const firstRatio = firstAttemptCorrectCount / totalQuestions;
  const hintPenalty = Math.min(20, totalHintsUsed * 5);
  const rawMastery = Math.round(correctRatio * 70 + firstRatio * 30 - hintPenalty);
  const mastery = Math.max(10, Math.min(100, rawMastery));

  return {
    totalQuestions,
    correctCount,
    firstAttemptCorrectCount,
    skippedCount,
    totalHintsUsed,
    firstAttemptAccuracy,
    mastery,
  };
}
