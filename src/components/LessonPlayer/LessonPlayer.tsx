import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Eye,
  FlipVertical2,
  Info,
  Lightbulb,
  MoreVertical,
  Play,
  RotateCcw,
  SkipForward,
  Undo2,
  X,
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
  startCalculationAnswer,
  stepDemoTo,
  submitQuestionAnswer,
  submitStepRequiredMove,
  toSessionSnapshot,
  undoLastUserMoveInItem,
  updateDraftSelection,
} from '@/engine/lesson/lessonSession';
import {
  evaluateMasteryAssessment,
  evaluateStandardLessonCompletion,
} from '@/engine/academy/masteryEvaluator';
import { getCourseForLesson } from '@/engine/academy/curriculumService';
import { useSettings } from '@/hooks/useSettings';
import { db } from '@/storage/database/db';
import type {
  LessonSessionSnapshot,
  MasteryAssessmentRecord,
} from '@/storage/database/types';
import { recordKnowledgeAttempt } from '@/storage/repositories/knowledgeProgressRepository';
import { SessionPersistenceQueue } from '@/storage/repositories/lessonSessionRepository';
import { recordMasteryAssessment } from '@/storage/repositories/masteryAssessmentRepository';
import { upsertLessonProgress } from '@/storage/repositories/progressRepository';
import {
  recordQuestionAttempt,
  recordQuestionHistory,
} from '@/storage/repositories/questionHistoryRepository';
import {
  clearLessonReview,
  enqueueWeaknessReview,
  scheduleLessonReview,
} from '@/storage/repositories/reviewQueueRepository';
import { playChessSound } from '@/utils/sound';
import { AssessmentSummary } from './AssessmentSummary';
import { LessonSummary } from './LessonSummary';

interface LessonPlayerProps {
  lesson: Lesson;
  initialSnapshot: LessonSessionSnapshot | null;
  nextLesson: { lessonId: string; title: string } | null;
  backPath?: string;
  courseId?: string;
  assessmentDrawnQuestionIds?: string[];
  assessmentUnseenQuestionIds?: string[];
  assessmentType?: 'formal' | 'review-check';
  insufficientUnseenReason?: string;
  onRetakeAssessment?: () => void;
  onManualSkipLesson?: () => Promise<void>;
}

type OverlaySlide =
  | { kind: 'step'; step: LessonStep }
  | { kind: 'question-detail'; question: Question; isPreview: boolean };

const HINT_LEVEL_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Level 1（考え方）',
  2: 'Level 2（対象の駒・マス）',
  3: 'Level 3（正解の提示）',
};

const FEEDBACK_TONE_CLASS: Record<'neutral' | 'success' | 'error' | 'warning', string> = {
  neutral: 'border-border-subtle bg-bg-secondary text-text-secondary',
  success: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300',
  error: 'border-rose-500/40 bg-rose-500/12 text-rose-300',
  warning: 'border-amber-500/40 bg-amber-500/12 text-amber-300',
};

function countAvailableHints(q: Question): number {
  const h = q.hints ?? {};
  return [h.level1, h.level2, h.level3].filter(Boolean).length;
}

function getGoalSummaryText(q: Question): string | null {
  if (q.type === 'practice') {
    const goalLabel: Record<string, string> = {
      checkmate: 'チェックメイト',
      promote: 'プロモーション',
      draw: '引き分け',
      'win-material': '駒得',
      'maintain-eval': '有利維持',
    };
    const label = goalLabel[q.successConditions.goal] ?? q.successConditions.goal;
    return q.successConditions.maxMoves
      ? `目標: ${label}（${q.successConditions.maxMoves}手以内）`
      : `目標: ${label}`;
  }
  if (q.type === 'sequence') {
    if (q.calculationMode === 'calculate') return '計算モード';
    if (q.calculationMode === 'predict-line') return '手順予測';
    return '連続手順';
  }
  if (q.type === 'free-study') return '自由研究';
  return null;
}

export const LessonPlayer: React.FC<LessonPlayerProps> = ({
  lesson,
  initialSnapshot,
  nextLesson,
  backPath = '/academy',
  courseId,
  assessmentDrawnQuestionIds,
  assessmentUnseenQuestionIds,
  assessmentType,
  insufficientUnseenReason,
  onRetakeAssessment,
  onManualSkipLesson,
}) => {
  const { settings } = useSettings();
  const persistenceQueueRef = useRef<SessionPersistenceQueue>(new SessionPersistenceQueue(db));
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const isAssessmentMode = lesson.lessonKind === 'mastery_assessment';
  const isThemeHidden = Boolean(lesson.hideThemeLabel || lesson.assessmentConfig?.hideThemeLabel);

  const initialRestored = useMemo(
    () =>
      restoreLessonSession(lesson, initialSnapshot, Date.now(), {
        drawnQuestionIds: assessmentDrawnQuestionIds,
        unseenQuestionIds: assessmentUnseenQuestionIds,
        assessmentMode: isAssessmentMode,
        assessmentType,
        insufficientUnseenReason,
      }),
    [
      lesson,
      initialSnapshot,
      assessmentDrawnQuestionIds,
      assessmentUnseenQuestionIds,
      isAssessmentMode,
      assessmentType,
      insufficientUnseenReason,
    ],
  );

  const [session, setSession] = useState<LessonSessionState>(initialRestored.state);
  const [restoreNotice, setRestoreNotice] = useState<SessionRestoreStatus>(
    initialRestored.restoreStatus,
  );
  const [showRestoreToast, setShowRestoreToast] = useState(
    initialRestored.restoreStatus !== 'fresh',
  );
  const [orientationOverride, setOrientationOverride] = useState<Color | null>(null);
  const [freeTimeline, setFreeTimeline] = useState<GameTimelineState | null>(null);
  const [nextReviewAt, setNextReviewAt] = useState<string | null>(null);
  const [assessmentResult, setAssessmentResult] = useState<{
    record: MasteryAssessmentRecord;
    recommendedReviewLessonIds: string[];
  } | null>(null);

  // ポップアップ解説・デモ鑑賞・展開状態・メニュー開閉
  const [stepOverlayDismissed, setStepOverlayDismissed] = useState(false);
  const [isInspectingDemo, setIsInspectingDemo] = useState(
    initialRestored.state.stepDemoIndex > 0,
  );
  const [manualOverlayOpen, setManualOverlayOpen] = useState(false);
  const [overlaySlideIndex, setOverlaySlideIndex] = useState(0);
  const [explanationExpanded, setExplanationExpanded] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const lastInitPropsRef = useRef({ lesson, initialSnapshot });

  // lesson / initialSnapshot prop 変更時にセッション再初期化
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
    setShowRestoreToast(res.restoreStatus !== 'fresh');
    setOrientationOverride(null);
    setFreeTimeline(null);
    setNextReviewAt(null);
    setStepOverlayDismissed(false);
    setIsInspectingDemo(res.state.stepDemoIndex > 0);
    setManualOverlayOpen(false);
    setOverlaySlideIndex(0);
    setExplanationExpanded(false);
    setMoreMenuOpen(false);
  }, [lesson, initialSnapshot]);

  // 途中再開トーストを一定時間後に自動非表示
  useEffect(() => {
    if (!showRestoreToast) return;
    const timer = window.setTimeout(() => {
      setShowRestoreToast(false);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [showRestoreToast]);

  // その他メニューの外側クリックで閉じる
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [moreMenuOpen]);

  const currentItem = session.playlist[session.currentIndex];
  const isLastItem = session.currentIndex >= session.playlist.length - 1;
  const prevItemIdRef = useRef(currentItem?.id);

  // 表示アイテム切替時にローカル UI 状態を再初期化（初回マウント時はスキップ）
  useEffect(() => {
    if (prevItemIdRef.current === currentItem?.id) {
      return;
    }
    prevItemIdRef.current = currentItem?.id;
    setStepOverlayDismissed(false);
    setManualOverlayOpen(false);
    setOverlaySlideIndex(0);
    setExplanationExpanded(false);
    setMoreMenuOpen(false);
    setIsInspectingDemo(session.stepDemoIndex > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.id]);

  // 対象となる解説ステップ（現在が step なら自身、question なら直前の step または先頭 step）
  const referenceStep: LessonStep | null = useMemo(() => {
    if (currentItem?.kind === 'step') return currentItem.step;
    for (let i = session.currentIndex - 1; i >= 0; i--) {
      const item = session.playlist[i];
      if (item?.kind === 'step') return item.step;
    }
    return lesson.steps[0] ?? null;
  }, [currentItem, session.currentIndex, session.playlist, lesson.steps]);

  const question = currentItem.kind === 'question' ? currentItem.question : null;
  const detailQuestion = question ?? lesson.questions[0] ?? null;

  // ポップアップ内で切り替えられるスライド（スライド0: 解説、最終スライド: 例題の詳細・条件）
  const overlaySlides: OverlaySlide[] = useMemo(() => {
    const slides: OverlaySlide[] = [];
    if (referenceStep) {
      slides.push({ kind: 'step', step: referenceStep });
    }
    if (detailQuestion) {
      slides.push({
        kind: 'question-detail',
        question: detailQuestion,
        isPreview: !question,
      });
    }
    return slides;
  }, [referenceStep, detailQuestion, question]);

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

    // 確認テストモード: 厳格な習得判定・全履歴連携・弱点レビュー自動登録
    if (finalState.assessmentMode) {
      const targetCourseId =
        finalState.lesson.assessmentConfig?.targetCourseId ?? courseId;
      const effectiveAssessmentType = finalState.assessmentType ?? 'formal';
      const evalOut = evaluateMasteryAssessment(finalState.lesson, finalState, {
        scopeType: targetCourseId ? 'course' : 'lesson',
        targetId: targetCourseId ?? finalState.lesson.lessonId,
        unseenQuestionIds: finalState.unseenQuestionIds ?? [],
        assessmentType: effectiveAssessmentType,
        insufficientUnseen: effectiveAssessmentType === 'review-check',
      });

      await recordMasteryAssessment(evalOut.record, db);

      if (effectiveAssessmentType === 'review-check') {
        // 復習確認（未見不足）は正式な習得認定・飛び級を付与せず、既存認定を保護する
        await upsertLessonProgress(
          {
            lessonId: finalState.lesson.lessonId,
            status: 'completed',
            studyCountDelta: 1,
            correctCountDelta: summary.correctCount,
            incorrectCountDelta: totalIncorrectAttempts,
            hintUsedCountDelta: summary.totalHintsUsed,
            firstAttemptAccuracy: evalOut.record.scorePercent,
            completionMethod: 'completed',
            contentVersion: finalState.lesson.contentVersion,
            lastStepIndex: finalState.playlist.length - 1,
            lastItemId: finalState.playlist[finalState.playlist.length - 1]?.id,
            mastery: evalOut.record.scorePercent,
            lastStudiedAt: evalOut.record.completedAt,
            preserveMastery: true,
          },
          db,
        );
      } else if (evalOut.record.passed) {
        await clearLessonReview(finalState.lesson.lessonId, db);
        await upsertLessonProgress(
          {
            lessonId: finalState.lesson.lessonId,
            status: 'mastered',
            studyCountDelta: 1,
            correctCountDelta: summary.correctCount,
            incorrectCountDelta: totalIncorrectAttempts,
            hintUsedCountDelta: summary.totalHintsUsed,
            firstAttemptAccuracy: evalOut.record.scorePercent,
            completionMethod: 'completed',
            contentVersion: finalState.lesson.contentVersion,
            lastStepIndex: finalState.playlist.length - 1,
            lastItemId: finalState.playlist[finalState.playlist.length - 1]?.id,
            mastery: evalOut.record.scorePercent,
            masteredAt: evalOut.record.completedAt,
            masteredContentVersion: finalState.lesson.contentVersion,
            achievedObjectiveIds: evalOut.achievedObjectiveIds,
            weakSkillTags: [],
            lastStudiedAt: evalOut.record.completedAt,
            nextReviewAt: null,
          },
          db,
        );

        // 飛び級合格: 対象コース内の未受講レッスンには「確認テストによる飛び級 (test-skip)」を記録
        // ※実際には確認していない個別学習目標は無条件達成にしない
        if (targetCourseId) {
          const courseCtx = getCourseForLesson(finalState.lesson.lessonId);
          if (courseCtx) {
            for (const entry of courseCtx.course.lessons) {
              if (entry.status !== 'published' || entry.lessonId === finalState.lesson.lessonId) {
                continue;
              }
              const existing = await db.lessonProgress.get(entry.lessonId);
              if (!existing || existing.status === 'unstarted' || existing.completionMethod === 'manual-skip') {
                await upsertLessonProgress(
                  {
                    lessonId: entry.lessonId,
                    status: 'mastered',
                    completionMethod: 'test-skip',
                    contentVersion: finalState.lesson.contentVersion,
                    masteredAt: evalOut.record.completedAt,
                    lastStudiedAt: evalOut.record.completedAt,
                    nextReviewAt: null,
                  },
                  db,
                );
              }
            }
          }
        }
      } else {
        // 不合格: 弱点スキルタグに対応するレッスンを復習キューへ登録
        for (const revLessonId of evalOut.recommendedReviewLessonIds) {
          await enqueueWeaknessReview(revLessonId, db);
        }
        await upsertLessonProgress(
          {
            lessonId: finalState.lesson.lessonId,
            status: 'completed',
            studyCountDelta: 1,
            correctCountDelta: summary.correctCount,
            incorrectCountDelta: totalIncorrectAttempts,
            hintUsedCountDelta: summary.totalHintsUsed,
            firstAttemptAccuracy: evalOut.record.scorePercent,
            completionMethod: 'completed',
            contentVersion: finalState.lesson.contentVersion,
            lastStepIndex: finalState.playlist.length - 1,
            lastItemId: finalState.playlist[finalState.playlist.length - 1]?.id,
            mastery: evalOut.record.scorePercent,
            achievedObjectiveIds: evalOut.achievedObjectiveIds,
            weakSkillTags: evalOut.record.weakSkillTags,
            lastStudiedAt: evalOut.record.completedAt,
            preserveMastery: true,
          },
          db,
        );
      }

      setAssessmentResult({
        record: evalOut.record,
        recommendedReviewLessonIds: evalOut.recommendedReviewLessonIds,
      });
      return;
    }

    // 通常レッスン完了: 原則 completed（受講完了）。既に mastered なら preserveMastery で保持。
    const stdEval = evaluateStandardLessonCompletion(finalState.lesson, finalState);
    let scheduledNextReviewAt: string | null = null;
    if (stdEval.hasWeakness) {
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
      scheduledNextReviewAt = reviewRecord.nextReviewAt;
    } else {
      await clearLessonReview(finalState.lesson.lessonId, db);
    }

    await upsertLessonProgress(
      {
        lessonId: finalState.lesson.lessonId,
        status: stdEval.status,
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
        achievedObjectiveIds: stdEval.achievedObjectiveIds,
        weakSkillTags: stdEval.weakSkillTags,
        lastStudiedAt: new Date().toISOString(),
        nextReviewAt: scheduledNextReviewAt,
        preserveMastery: true,
      },
      db,
    );

    setNextReviewAt(scheduledNextReviewAt);
  }, [courseId]);

  const handleRestartFromScratch = async () => {
    setMoreMenuOpen(false);
    await persistenceQueueRef.current.closeAndCancel(
      session.lesson.lessonId,
      session.sessionId,
      session.startedAt,
    );
    const fresh = createFreshLessonSession(lesson);
    setSession(fresh);
    setRestoreNotice('fresh');
    setShowRestoreToast(false);
    setFreeTimeline(null);
    setNextReviewAt(null);
    setStepOverlayDismissed(false);
    setIsInspectingDemo(false);
    setManualOverlayOpen(false);
    setOverlaySlideIndex(0);
    setExplanationExpanded(false);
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

  const recordHistoryAndKnowledge = useCallback(
    (
      historyInput: Parameters<typeof recordQuestionHistory>[0],
      q: Question | null,
    ) => {
      void recordQuestionHistory(historyInput, db);
      if (q?.knowledgeIds && q.knowledgeIds.length > 0 && !historyInput.skipped) {
        for (const knowledgeId of q.knowledgeIds) {
          void recordKnowledgeAttempt(
            {
              knowledgeId,
              isFirstAttemptCorrect: historyInput.isFirstAttemptCorrect,
              hintUsedCount: historyInput.hintUsedCount,
            },
            db,
          );
        }
      }
    },
    [],
  );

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
        recordHistoryAndKnowledge(effects.historyToRecord, currentItem.question);
      }
    },
    [
      freeTimeline,
      currentItem,
      session,
      settings.soundEnabled,
      persistSessionUpdate,
      recordHistoryAndKnowledge,
    ],
  );

  const handleNextItem = () => {
    setFreeTimeline(null);
    setStepOverlayDismissed(false);
    setIsInspectingDemo(false);
    setManualOverlayOpen(false);
    setOverlaySlideIndex(0);
    setExplanationExpanded(false);
    setMoreMenuOpen(false);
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
    if (isAssessmentMode) {
      if (!assessmentResult) {
        return (
          <div className="py-12 text-center text-sm text-text-muted">
            習得確認テストを集計しています...
          </div>
        );
      }
      return (
        <AssessmentSummary
          lesson={lesson}
          record={assessmentResult.record}
          recommendedReviewLessonIds={assessmentResult.recommendedReviewLessonIds}
          courseId={courseId}
          onRetakeAssessment={() => {
            if (onRetakeAssessment) {
              onRetakeAssessment();
            } else {
              void handleRestartFromScratch();
            }
          }}
        />
      );
    }

    const summary = computeLessonCompletionSummary(session);
    const courseCtx = getCourseForLesson(lesson.lessonId);
    return (
      <LessonSummary
        lesson={lesson}
        summary={summary}
        nextReviewAt={nextReviewAt}
        nextLesson={nextLesson}
        courseId={courseId}
        assessmentLessonId={courseCtx?.course.masteryAssessmentLessonId}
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

  // ポップアップ表示判定（確認テスト・テーマ非露出問題の問題中はテーマ・解説漏れ防止のため未回答時は非表示）
  const isCurrentQuestionResolved =
    session.answerState === 'solved' ||
    session.answerState === 'revealed' ||
    session.answerState === 'skipped';
  const hideUnresolvedDetails =
    (isAssessmentMode || isThemeHidden) &&
    currentItem.kind === 'question' &&
    !isCurrentQuestionResolved;

  const showStepOverlay =
    overlaySlides.length > 0 &&
    !(isAssessmentMode && currentItem.kind === 'question') &&
    !hideUnresolvedDetails &&
    (manualOverlayOpen ||
      (currentItem.kind === 'step' && !stepOverlayDismissed && !isInspectingDemo && !freeTimeline));

  const safeSlideIndex = Math.min(overlaySlideIndex, Math.max(0, overlaySlides.length - 1));
  const activeSlide = overlaySlides[safeSlideIndex] ?? null;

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
      if (q.calculationMode === 'calculate' && !session.calculationReady) {
        interactionMode = 'view-only';
      } else {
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
  }

  // 選択肢UI（Type E / Type F choice 互換用）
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

  const openOverlayAtSlide = (idx: number) => {
    setOverlaySlideIndex(Math.max(0, Math.min(idx, overlaySlides.length - 1)));
    setManualOverlayOpen(true);
  };

  const closeOverlayOnly = () => {
    if (manualOverlayOpen) {
      setManualOverlayOpen(false);
    } else if (currentItem.kind === 'step') {
      setStepOverlayDismissed(true);
    }
  };

  // ポップアップ「理解した」押下時の挙動
  const handleAcknowledgeOverlay = () => {
    if (manualOverlayOpen) {
      setManualOverlayOpen(false);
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

  const hasLongExplanation =
    Boolean(isQuestionFinished && question?.explanation && question.explanation !== session.feedbackText);

  const toggleOrientation = () =>
    setOrientationOverride((o) => ((o ?? baseOrientation) === 'w' ? 'b' : 'w'));

  const goalSummary = question ? getGoalSummaryText(question) : null;

  const boardGuidanceText = (() => {
    if (currentItem.kind === 'step') {
      return stepRequiresMove
        ? '指示に合わせて盤面の駒を動かしてください。'
        : '盤面を確認したら「次へ進む」で例題に進めます。';
    }
    const q = currentItem.question;
    if (q.calculationMode === 'calculate' && !session.calculationReady) {
      return 'まずは盤面を動かさずに頭の中で手順全体を計算してください。準備ができたら下のボタンで回答を開始します。';
    }
    if (q.calculationMode === 'predict-line') {
      return session.predictExpectingOpponent
        ? '相手の最善応手を予測して盤面上で指してください。'
        : 'あなたの最善手を予測して盤面上で指してください。';
    }
    switch (q.type) {
      case 'select-square':
        return '該当するマスをタップして選択してください。';
      case 'select-piece':
        return '該当する駒をタップして選択してください。';
      case 'multiple-choice':
        return '当てはまる選択肢を選んで回答してください。';
      case 'predict':
        return q.answerMode === 'choice'
          ? '当てはまる選択肢を選んで回答してください。'
          : turnInDisplay === 'w'
            ? '白の駒を動かして次の手を予測してください。'
            : '黒の駒を動かして次の手を予測してください。';
      case 'free-study':
        return '盤面の駒を自由に動かして変化を試してみましょう。';
      default:
        return turnInDisplay === 'w'
          ? '白の駒を動かして回答してください。'
          : '黒の駒を動かして回答してください。';
    }
  })();

  return (
    <div className="relative flex-1 flex flex-col gap-2 lg:h-full">
      {/* 1. 最上段・集中ヘッダー（フラット1行＋細い進捗バー＋その他メニュー） */}
      <header className="shrink-0 border-b border-border-subtle/70 pb-1.5 space-y-1">
        <div className="flex items-center justify-between gap-1.5">
          <Link
            to={backPath}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-bg-elevated text-text-secondary shrink-0"
            title="一覧へ戻る"
            aria-label="一覧へ戻る"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>

          <div className="flex items-baseline gap-2 min-w-0 flex-1">
            {isAssessmentMode && (
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                  session.assessmentType === 'review-check'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {session.assessmentType === 'review-check' ? '復習確認' : '確認テスト'}
              </span>
            )}
            <h1 className="text-xs sm:text-sm font-bold truncate">{lesson.title}</h1>
            <span className="text-[11px] font-mono text-text-muted shrink-0">
              {session.currentIndex + 1}/{session.playlist.length}
            </span>
          </div>

          <div ref={moreMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              aria-label="その他メニュー"
              aria-expanded={moreMenuOpen}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-bg-elevated text-text-secondary cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {moreMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1 z-30 w-44 rounded-xl border border-border-subtle bg-bg-secondary shadow-xl p-1 space-y-0.5"
              >
                {!isAssessmentMode && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleRestartFromScratch()}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-text-primary hover:bg-bg-elevated cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-text-muted" />
                    最初から
                  </button>
                )}

                {onManualSkipLesson && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void (async () => {
                        await persistenceQueueRef.current.closeAndCancel(
                          session.lesson.lessonId,
                          session.sessionId,
                          session.startedAt,
                        );
                        await onManualSkipLesson();
                      })();
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-text-primary hover:bg-bg-elevated cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-text-muted" />
                    学習済みにする
                  </button>
                )}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    toggleOrientation();
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-text-primary hover:bg-bg-elevated cursor-pointer"
                >
                  <FlipVertical2 className="w-3.5 h-3.5 text-text-muted" />
                  盤面を反転
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 細いセグメント進捗バー */}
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
                className={`h-0.5 rounded-full transition-colors ${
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
      </header>

      {/* 途中再開通知バー（通常フロー配置で盤面・問題カードに絶対に重ねない） */}
      {showRestoreToast && restoreNotice !== 'fresh' && (
        <div
          data-testid="restore-toast"
          role="status"
          className="shrink-0 flex items-center justify-between gap-2 rounded-lg border border-sky-500/40 bg-sky-500/12 px-3 py-1.5 text-[11px] text-sky-300"
        >
          <span className="min-w-0 leading-snug">
            {restoreNotice === 'exact'
              ? '前回の途中状態（盤面・試行・ヒント）から再開しました'
              : '教材の更新に伴い、安全な位置から再開しました'}
          </span>
          <button
            type="button"
            onClick={() => setShowRestoreToast(false)}
            aria-label="通知を閉じる"
            className="shrink-0 rounded-full p-0.5 hover:bg-sky-500/20 text-sky-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2. メインエリア（モバイル: 縦バランス最適化 / PC: 左右2カラム） */}
      <div className="flex-1 flex flex-col lg:block lg:min-h-0">
        {/* モバイル縦長画面向けの柔軟な上側余白（小型端末では自動縮小） */}
        <div className="lg:hidden flex-[1] max-h-7 shrink-0" aria-hidden="true" />

        <div className="w-full grid grid-cols-1 lg:grid-cols-[auto_minmax(320px,1fr)] lg:grid-rows-[auto_1fr] gap-2.5 sm:gap-3 lg:gap-x-5 lg:gap-y-3 items-start">
          {/* ブロック 1: コンパクトな問題文カード（DOM重複なし） */}
          <div className="lg:col-start-2 lg:row-start-1 w-full rounded-xl border border-border-subtle/80 bg-bg-secondary px-3 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="inline-block rounded bg-accent/15 px-1.5 py-0.5 font-semibold text-accent shrink-0">
                  {questionOrderLabel}
                </span>
                <span className="inline-flex items-center gap-1 font-medium text-text-secondary shrink-0">
                  <span
                    className={`inline-block h-2.5 w-2.5 rounded-full border border-slate-400 ${
                      turnInDisplay === 'w' ? 'bg-white' : 'bg-slate-900'
                    }`}
                  />
                  <span>{turnInDisplay === 'w' ? '白の手番' : '黒の手番'}</span>
                </span>
                {question && (
                  <span className="text-text-muted shrink-0">試行 {session.attemptCount}</span>
                )}
                {isAssessmentMode &&
                  question &&
                  session.unseenQuestionIds &&
                  !session.unseenQuestionIds.includes(question.questionId) && (
                    <span className="rounded bg-slate-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-text-secondary shrink-0">
                      既出（復習出題）
                    </span>
                  )}
                {goalSummary && (
                  <span className="rounded bg-bg-elevated px-1.5 py-0.5 text-[10px] text-text-secondary shrink-0">
                    {goalSummary}
                  </span>
                )}
                {isFreeExploreActive && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300 font-semibold shrink-0">
                    自由探索
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {question && detailQuestion && !isAssessmentMode && !hideUnresolvedDetails && (
                  <button
                    type="button"
                    onClick={() => openOverlayAtSlide(overlaySlides.length - 1)}
                    aria-label="問題の詳細を表示"
                    className="min-h-[30px] inline-flex items-center gap-1 rounded-md hover:bg-bg-elevated px-2 text-[11px] text-sky-300 cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5" />
                    <span>詳細</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleOrientation}
                  aria-label="盤面を反転"
                  className="min-h-[30px] inline-flex items-center gap-1 rounded-md hover:bg-bg-elevated px-2 text-[11px] text-text-secondary cursor-pointer"
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                  <span>反転</span>
                </button>
              </div>
            </div>

            {currentItem.kind === 'step' ? (
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-bold text-text-primary leading-snug">
                  {currentItem.step.title}
                </p>
                <p className="hidden lg:block text-xs text-text-secondary leading-relaxed">
                  {currentItem.step.body}
                </p>
              </div>
            ) : (
              <p className="text-xs sm:text-sm font-medium text-text-primary leading-relaxed">
                {currentItem.question.instruction}
              </p>
            )}
          </div>

          {/* ブロック 2: 正方形チェス盤本体（現行サイズ維持・オーバーレイ重ねなし） */}
          <div
            data-testid="lesson-board-container"
            className="lg:col-start-1 lg:row-start-1 lg:row-span-2 w-full lg:w-[min(540px,calc(100dvh-135px))]"
          >
          <div className="w-full aspect-square">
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

        {/* ブロック 3: 選択肢（Type E/F）＋ フィードバック領域 ＋ 操作ボタン群（モバイル: 盤面直下 / PC: 右カラム下段） */}
        <section className="lg:col-start-2 lg:row-start-2 w-full flex flex-col gap-2.5 lg:rounded-xl lg:border lg:border-border-subtle lg:bg-bg-secondary lg:p-4 lg:max-h-[calc(100dvh-210px)] lg:overflow-y-auto">
          {/* Type E / Type F (choice) 選択肢パネル（通常フロー配置・盤面に重ねない・高さ自動調整） */}
          {isChoiceQuestion && !showStepOverlay && (
            <div data-testid="choice-panel" className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-text-muted">
                <span>
                  {isMultiChoice
                    ? '複数選択可（当てはまるものをすべて選択）'
                    : '1つ選択してください'}
                </span>
              </div>

              <div
                role={isMultiChoice ? 'group' : 'radiogroup'}
                aria-label="回答の選択肢"
                className="space-y-1.5"
              >
                {choiceOptions.map((opt) => {
                  const checked = session.selectedOptionIds.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role={isMultiChoice ? 'checkbox' : 'radio'}
                      aria-checked={checked}
                      data-choice-kind={isMultiChoice ? 'checkbox' : 'radio'}
                      disabled={isQuestionFinished}
                      onClick={() => {
                        const exists = session.selectedOptionIds.includes(opt.id);
                        const next = isMultiChoice
                          ? exists
                            ? session.selectedOptionIds.filter((id) => id !== opt.id)
                            : [...session.selectedOptionIds, opt.id]
                          : [opt.id];
                        const nextState = updateDraftSelection(session, {
                          selectedOptionIds: next,
                        });
                        setSession(nextState);
                        persistSessionUpdate(nextState);
                      }}
                      className={`w-full min-h-[42px] text-left rounded-xl border px-3 py-2 text-xs transition-colors cursor-pointer disabled:cursor-default ${
                        checked
                          ? 'border-accent bg-accent/15 text-text-primary font-medium'
                          : 'border-border-subtle bg-bg-secondary lg:bg-bg-primary/70 text-text-secondary hover:bg-bg-elevated'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {isMultiChoice ? (
                          <span
                            aria-hidden="true"
                            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 text-[10px] font-bold ${
                              checked
                                ? 'border-accent bg-accent text-slate-950'
                                : 'border-slate-500 text-transparent'
                            }`}
                          >
                            ✓
                          </span>
                        ) : (
                          <span
                            aria-hidden="true"
                            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                              checked ? 'border-accent' : 'border-slate-500'
                            }`}
                          >
                            {checked && (
                              <span className="h-2 w-2 rounded-full bg-accent" />
                            )}
                          </span>
                        )}
                        <span className="leading-snug break-words">{opt.label}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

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
                    if (effects.attemptToRecord) {
                      void recordQuestionAttempt(effects.attemptToRecord, db);
                    }
                    if (effects.historyToRecord) {
                      recordHistoryAndKnowledge(effects.historyToRecord, question);
                    }
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-40 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  この選択で回答する
                </button>
              )}
            </div>
          )}

          {/* 計算モード：回答開始ボタン（盤面ロック解除トリガー・通常フロー配置） */}
          {question &&
            !isQuestionFinished &&
            question.calculationMode === 'calculate' &&
            !session.calculationReady && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  data-testid="start-calculation-btn"
                  onClick={() => {
                    const nextState = startCalculationAnswer(session);
                    setSession(nextState);
                    persistSessionUpdate(nextState);
                  }}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  計算完了・回答を開始
                </button>
              </div>
            )}

          {/* フィードバック / 操作案内 / ヒント領域（選択式未回答時は重複案内を省略） */}
          {(session.feedbackText ||
            (isQuestionFinished && question?.explanation) ||
            (currentItem.kind === 'step' && isInspectingDemo) ||
            !isChoiceQuestion ||
            session.activeHint) && (
          <div className="space-y-1.5">
            {session.feedbackText ? (
              <div
                role="status"
                className={`min-h-[48px] rounded-xl border px-3 py-2 flex flex-col justify-center gap-1 text-xs leading-snug ${
                  FEEDBACK_TONE_CLASS[session.feedbackTone]
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium flex-1">{session.feedbackText}</p>
                  {hasLongExplanation && (
                    <button
                      type="button"
                      onClick={() => setExplanationExpanded((v) => !v)}
                      className="inline-flex items-center gap-0.5 text-[11px] font-semibold underline underline-offset-2 shrink-0 cursor-pointer"
                    >
                      {explanationExpanded ? (
                        <>
                          <span>閉じる</span>
                          <ChevronUp className="w-3 h-3" />
                        </>
                      ) : (
                        <>
                          <span>詳しく</span>
                          <ChevronDown className="w-3 h-3" />
                        </>
                      )}
                    </button>
                  )}
                </div>
                {hasLongExplanation && explanationExpanded && (
                  <p className="mt-1 pt-1.5 border-t border-current/20 text-[11px] opacity-95 leading-relaxed">
                    {question?.explanation}
                  </p>
                )}
              </div>
            ) : isQuestionFinished && question?.explanation ? (
              <div
                role="status"
                className="min-h-[48px] rounded-xl border border-border-subtle bg-bg-secondary px-3 py-2 flex items-center text-xs text-text-secondary leading-snug"
              >
                {question.explanation}
              </div>
            ) : currentItem.kind === 'step' && isInspectingDemo ? (
              <div className="min-h-[48px] rounded-xl border border-border-subtle bg-bg-secondary px-3 py-2 flex items-center text-xs text-text-secondary leading-snug">
                {demoComment ??
                  (session.stepDemoIndex === 0
                    ? '初期局面です。「次の手」で動きを確認できます。'
                    : `デモ ${session.stepDemoIndex} / ${demoTotal} 手目`)}
              </div>
            ) : !isChoiceQuestion ? (
              <div
                data-testid="board-guidance"
                className="min-h-[48px] rounded-xl border border-border-subtle/80 bg-bg-secondary/80 px-3 py-2 flex items-center text-xs text-text-secondary leading-snug"
              >
                {boardGuidanceText}
              </div>
            ) : null}

            {session.activeHint && (
              <div className="rounded-xl bg-amber-500/12 border border-amber-500/30 px-3 py-2 text-xs text-text-primary leading-snug">
                <span className="font-bold text-amber-300 mr-1.5">
                  {HINT_LEVEL_LABELS[session.activeHint.level]}:
                </span>
                <span>{session.activeHint.text}</span>
              </div>
            )}
          </div>
          )}

          {/* 操作ボタン群（タップ領域 min-h-[38px]・横スクロールなし） */}
          {currentItem.kind === 'step' ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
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
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated disabled:opacity-40 px-2.5 text-xs cursor-pointer"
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
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated disabled:opacity-40 px-2.5 text-xs cursor-pointer"
                      >
                        次の手
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[11px] text-text-muted px-1">
                        {session.stepDemoIndex}/{demoTotal}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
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
                      className={`min-h-[38px] inline-flex items-center gap-1 rounded-lg border px-2.5 text-xs cursor-pointer ${
                        isFreeExploreActive
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                          : 'border-border-subtle bg-bg-secondary hover:bg-bg-elevated text-text-secondary'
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
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-2.5 text-xs text-text-secondary cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      やり直す
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                {isInspectingDemo || stepOverlayDismissed ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsInspectingDemo(false);
                      setStepOverlayDismissed(false);
                      setOverlaySlideIndex(0);
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 hover:bg-sky-500/20 px-3 text-xs text-sky-300 cursor-pointer"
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
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  {isLastItem ? 'レッスンを完了する' : '次へ進む'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            question && (
              <div className="space-y-1.5">
                {/* 特殊問題タイプ用の補助アクション */}
                {((question.type === 'select-square' || question.type === 'select-piece') &&
                  !isQuestionFinished) ||
                (question.type === 'practice' &&
                  session.moveHistory.length > 0 &&
                  !isQuestionFinished) ||
                question.type === 'free-study' ? (
                  <div className="flex flex-wrap items-center gap-1.5">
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
                              recordHistoryAndKnowledge(effects.historyToRecord, question);
                            }
                          }}
                          className="min-h-[38px] flex-1 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 px-3 text-xs font-semibold text-white cursor-pointer"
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
                          className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-3 text-xs text-text-secondary cursor-pointer"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          1手戻す
                        </button>
                      )}

                    {question.type === 'free-study' && (
                      <>
                        {question.suggestedLines.map((line, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handlePlaySuggestedLine(line)}
                            className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-2.5 text-xs text-text-primary cursor-pointer"
                          >
                            <Play className="w-3 h-3 text-accent" />
                            参考手順 {idx + 1}
                          </button>
                        ))}
                        {!isQuestionFinished && (
                          <button
                            type="button"
                            onClick={() => {
                              const effects = submitQuestionAnswer(session, {
                                kind: 'complete-free-study',
                              });
                              setSession(effects.state);
                              persistSessionUpdate(effects.state);
                              if (effects.attemptToRecord) {
                                void recordQuestionAttempt(effects.attemptToRecord, db);
                              }
                              if (effects.historyToRecord) {
                                recordHistoryAndKnowledge(effects.historyToRecord, question);
                              }
                            }}
                            className="min-h-[38px] ml-auto rounded-lg bg-accent hover:bg-accent-hover px-3.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            研究を完了
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ) : null}

                {/* メインアクション列 */}
                {isQuestionFinished ? (
                  <div className="flex items-center gap-1.5">
                    {!isAssessmentMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setExplanationExpanded(false);
                          const nextState = retryCurrentItem(session);
                          setSession(nextState);
                          persistSessionUpdate(nextState);
                          if (question.type === 'free-study') {
                            const tl = createTimeline(nextState.initialItemFen);
                            if (tl.ok) setFreeTimeline(tl.state);
                          }
                        }}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-3 text-xs text-text-secondary cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        やり直す
                      </button>
                    )}

                    {!isAssessmentMode && overlaySlides.length > 0 && (
                      <button
                        type="button"
                        onClick={() => openOverlayAtSlide(0)}
                        aria-label="解説を表示"
                        className="min-h-[40px] inline-flex items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/20 px-3 text-xs font-medium text-sky-300 cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        解説
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleNextItem}
                      className="min-h-[40px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      {isLastItem
                        ? isAssessmentMode
                          ? '結果を見る'
                          : 'レッスンを完了する'
                        : '次の問題へ進む'}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : isAssessmentMode ? (
                  <div className="min-h-[36px] flex items-center justify-center rounded-lg border border-border-subtle/70 bg-bg-secondary/60 px-3 text-[11px] text-text-muted text-center">
                    {session.assessmentType === 'review-check'
                      ? '復習確認モード（未見問題不足のため正式な習得認定は行いません）'
                      : '確認テスト中：ヒント・解答・やり直し不可／初回回答で確定'}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {availableHintCount > 0 && (
                      <button
                        type="button"
                        aria-label={`ヒントを見る (${session.maxHintLevelUsed}/3)`}
                        disabled={session.maxHintLevelUsed >= 3}
                        onClick={() => {
                          const nextState = requestQuestionHint(session);
                          setSession(nextState);
                          persistSessionUpdate(nextState);
                        }}
                        className="min-h-[38px] flex-1 min-w-[78px] inline-flex items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 px-2 text-[11px] sm:text-xs font-medium text-amber-300 whitespace-nowrap cursor-pointer"
                      >
                        <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                        <span>ヒント {session.maxHintLevelUsed}/3</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setExplanationExpanded(false);
                        const nextState = retryCurrentItem(session);
                        setSession(nextState);
                        persistSessionUpdate(nextState);
                        if (question.type === 'free-study') {
                          const tl = createTimeline(nextState.initialItemFen);
                          if (tl.ok) setFreeTimeline(tl.state);
                        }
                      }}
                      className="min-h-[38px] flex-1 min-w-[72px] inline-flex items-center justify-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-2 text-[11px] sm:text-xs text-text-secondary whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>やり直す</span>
                    </button>

                    {question.type !== 'free-study' && (
                      <button
                        type="button"
                        aria-label="解答を見る"
                        onClick={() => {
                          const effects = revealQuestionSolution(session);
                          setSession(effects.state);
                          persistSessionUpdate(effects.state);
                          if (effects.historyToRecord) {
                            void recordQuestionHistory(effects.historyToRecord, db);
                          }
                        }}
                        className="min-h-[38px] flex-1 min-w-[72px] inline-flex items-center justify-center gap-1 rounded-lg border border-border-subtle bg-bg-secondary hover:bg-bg-elevated px-2 text-[11px] sm:text-xs text-text-secondary whitespace-nowrap cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>解答を見る</span>
                      </button>
                    )}

                    {overlaySlides.length > 0 && !hideUnresolvedDetails && (
                      <button
                        type="button"
                        aria-label="解説を表示"
                        onClick={() => openOverlayAtSlide(0)}
                        className="min-h-[38px] flex-1 min-w-[66px] inline-flex items-center justify-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/20 px-2 text-[11px] sm:text-xs font-medium text-sky-300 whitespace-nowrap cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>解説</span>
                      </button>
                    )}
                  </div>
                )}

                {!isAssessmentMode && !isQuestionFinished && question.allowSkip && (
                  <div className="flex justify-center pt-0.5">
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
                      className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs text-text-muted hover:text-text-secondary cursor-pointer"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      スキップ
                    </button>
                  </div>
                )}
              </div>
            )
          )}
        </section>
        </div>

        {/* モバイル縦長画面向けの柔軟な下側余白（小型端末では自動縮小） */}
        <div className="lg:hidden flex-[2] max-h-12 shrink-0" aria-hidden="true" />
      </div>

      {/* 3. スライド式ポップアップ（解説 ＋ 例題の詳細・条件） */}
      {showStepOverlay && activeSlide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            activeSlide.kind === 'step'
              ? activeSlide.step.title
              : activeSlide.isPreview
                ? '次の例題について'
                : '例題の詳細・条件'
          }
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-3"
        >
          <div className="w-full max-w-md max-h-[86dvh] overflow-y-auto rounded-2xl border border-border-subtle bg-bg-secondary p-4 sm:p-5 shadow-2xl space-y-3">
            {/* スライド切替タブ（複数スライド時） */}
            <div className="flex items-center justify-between gap-2">
              {overlaySlides.length > 1 ? (
                <div className="flex items-center gap-1 rounded-lg bg-bg-primary p-0.5 border border-border-subtle">
                  {overlaySlides.map((s, idx) => (
                    <button
                      key={s.kind}
                      type="button"
                      onClick={() => setOverlaySlideIndex(idx)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        safeSlideIndex === idx
                          ? 'bg-accent text-white'
                          : 'text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {s.kind === 'step' ? '解説' : '例題の詳細'}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-[11px] font-semibold text-accent">
                  {activeSlide.kind === 'step' ? '解説' : '例題の詳細'}
                </span>
              )}

              <div className="flex items-center gap-2">
                {overlaySlides.length > 1 && (
                  <span className="text-[11px] font-mono text-text-muted">
                    {safeSlideIndex + 1}/{overlaySlides.length}
                  </span>
                )}
                <button
                  type="button"
                  onClick={closeOverlayOnly}
                  aria-label="ポップアップを閉じる"
                  className="rounded-lg p-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {activeSlide.kind === 'step' ? (
              <>
                <div className="flex items-center gap-2 text-accent">
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <h2 className="text-sm sm:text-base font-bold text-text-primary">
                    {activeSlide.step.title}
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-text-secondary leading-relaxed whitespace-pre-line">
                  {activeSlide.step.body}
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-sky-400">
                  <Info className="w-4 h-4 shrink-0" />
                  <h2 className="text-sm sm:text-base font-bold text-text-primary">
                    {activeSlide.isPreview ? '次の例題について' : '例題の詳細・条件'}
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-text-secondary leading-relaxed whitespace-pre-line">
                  {activeSlide.question.detailInstruction ?? activeSlide.question.instruction}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1 text-[11px]">
                  <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-secondary">
                    {activeSlide.question.orientation === 'w' ? '白番視点' : '黒番視点'}
                  </span>
                  {getGoalSummaryText(activeSlide.question) && (
                    <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-secondary">
                      {getGoalSummaryText(activeSlide.question)}
                    </span>
                  )}
                  {!activeSlide.isPreview && (
                    <span className="rounded bg-bg-elevated px-2 py-0.5 text-text-muted">
                      試行回数: {session.attemptCount}回
                    </span>
                  )}
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border-subtle/70">
              <div className="flex items-center gap-1.5">
                {overlaySlides.length > 1 && safeSlideIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => setOverlaySlideIndex((i) => Math.max(0, i - 1))}
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 text-xs text-text-secondary cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    解説へ
                  </button>
                )}
                {overlaySlides.length > 1 && safeSlideIndex < overlaySlides.length - 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setOverlaySlideIndex((i) => Math.min(overlaySlides.length - 1, i + 1))
                    }
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-2.5 text-xs text-text-secondary cursor-pointer"
                  >
                    例題の詳細へ
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {activeSlide.kind === 'step' &&
                  currentItem.kind === 'step' &&
                  !manualOverlayOpen &&
                  activeSlide.step.demoMoves.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStepOverlayDismissed(true);
                        setIsInspectingDemo(true);
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-elevated hover:bg-border-subtle px-3 text-xs font-medium text-text-primary cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      盤面で動きを見る
                    </button>
                  )}

                <button
                  type="button"
                  onClick={handleAcknowledgeOverlay}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-4 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  理解した
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
