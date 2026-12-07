import {
  applyMove,
  getBoardPieces,
  validateFen,
} from '../chessRules';
import {
  CurriculumManifestSchema,
  LessonSchema,
  type CurriculumManifest,
  type Lesson,
  type PlayerMoveNode,
  type Question,
} from '../../data/schemas';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  lessonId?: string;
  itemId?: string;
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
  validatedLessons: Lesson[];
  validatedCurriculum: CurriculumManifest | null;
}

function validateSequenceTree(
  nodes: PlayerMoveNode[],
  currentFen: string,
  lessonId: string,
  questionId: string,
  pathPrefix: string,
  issues: ValidationIssue[],
): void {
  nodes.forEach((node, idx) => {
    const nodePath = `${pathPrefix}[${idx}]`;
    const playerMoveRes = applyMove(currentFen, node.move);
    if (!playerMoveRes.ok) {
      issues.push({
        severity: 'error',
        code: 'INVALID_SEQUENCE_PLAYER_MOVE',
        lessonId,
        itemId: questionId,
        path: `${nodePath}.move`,
        message: `Type B プレイヤー着手 "${node.move}" が局面 (${currentFen}) で非合法手です: ${playerMoveRes.error}`,
      });
      return;
    }

    if (!node.replies || node.replies.length === 0) {
      return;
    }

    node.replies.forEach((reply, rIdx) => {
      const replyPath = `${nodePath}.replies[${rIdx}]`;
      const replyRes = applyMove(playerMoveRes.fenAfter, reply.move);
      if (!replyRes.ok) {
        issues.push({
          severity: 'error',
          code: 'INVALID_SEQUENCE_OPPONENT_REPLY',
          lessonId,
          itemId: questionId,
          path: `${replyPath}.move`,
          message: `Type B 相手応手 "${reply.move}" が局面 (${playerMoveRes.fenAfter}) で非合法手です: ${replyRes.error}`,
        });
        return;
      }

      if (reply.next.length === 0) {
        issues.push({
          severity: 'error',
          code: 'EMPTY_SEQUENCE_NEXT_AFTER_REPLY',
          lessonId,
          itemId: questionId,
          path: `${replyPath}.next`,
          message: `Type B 相手応手 "${reply.move}" の後に続くプレイヤー正解手 (next) が空です。`,
        });
        return;
      }

      validateSequenceTree(
        reply.next,
        replyRes.fenAfter,
        lessonId,
        questionId,
        `${replyPath}.next`,
        issues,
      );
    });
  });
}

function validateQuestion(
  q: Question,
  lessonId: string,
  issues: ValidationIssue[],
): void {
  const fenCheck = validateFen(q.fen);
  if (!fenCheck.valid) {
    issues.push({
      severity: 'error',
      code: 'INVALID_QUESTION_FEN',
      lessonId,
      itemId: q.questionId,
      path: `questions.${q.questionId}.fen`,
      message: `問題のFENが不正です: ${fenCheck.error}`,
    });
    return;
  }

  let startFen = fenCheck.normalizedFen;

  if (q.initialOpponentMove) {
    const initMove = applyMove(startFen, q.initialOpponentMove);
    if (!initMove.ok) {
      issues.push({
        severity: 'error',
        code: 'INVALID_INITIAL_OPPONENT_MOVE',
        lessonId,
        itemId: q.questionId,
        path: `questions.${q.questionId}.initialOpponentMove`,
        message: `initialOpponentMove "${q.initialOpponentMove}" が非合法手です: ${initMove.error}`,
      });
      return;
    }
    startFen = initMove.fenAfter;
  }

  switch (q.type) {
    case 'single-move': {
      q.acceptedMoves.forEach((uci, idx) => {
        const res = applyMove(startFen, uci);
        if (!res.ok) {
          issues.push({
            severity: 'error',
            code: 'INVALID_ACCEPTED_MOVE',
            lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.acceptedMoves[${idx}]`,
            message: `正解手 "${uci}" が非合法手です: ${res.error}`,
          });
        }
      });
      break;
    }

    case 'sequence': {
      validateSequenceTree(
        q.solutionLines,
        startFen,
        lessonId,
        q.questionId,
        `questions.${q.questionId}.solutionLines`,
        issues,
      );
      break;
    }

    case 'select-square': {
      // SquareSchema により a1-h8 は保証済み
      break;
    }

    case 'select-piece': {
      const pieces = getBoardPieces(startFen);
      const occupiedSquares = new Set(pieces.map((p) => p.square));
      q.acceptedPieces.forEach((sq, idx) => {
        if (!occupiedSquares.has(sq)) {
          issues.push({
            severity: 'error',
            code: 'NO_PIECE_ON_ACCEPTED_SQUARE',
            lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.acceptedPieces[${idx}]`,
            message: `Type D 正解駒マス "${sq}" に駒が存在しません。`,
          });
        }
      });
      break;
    }

    case 'multiple-choice': {
      const optionIds = new Set(q.options.map((o) => o.id));
      q.correctOptionIds.forEach((cid, idx) => {
        if (!optionIds.has(cid)) {
          issues.push({
            severity: 'error',
            code: 'UNKNOWN_CORRECT_OPTION_ID',
            lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.correctOptionIds[${idx}]`,
            message: `correctOptionIds "${cid}" が options に存在しません。`,
          });
        }
      });
      break;
    }

    case 'predict': {
      if (q.answerMode === 'move') {
        if (!q.acceptedMoves || q.acceptedMoves.length === 0) {
          issues.push({
            severity: 'error',
            code: 'MISSING_PREDICT_ACCEPTED_MOVES',
            lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.acceptedMoves`,
            message: 'answerMode="move" の予測問題には acceptedMoves が必須です。',
          });
        } else {
          q.acceptedMoves.forEach((uci, idx) => {
            const res = applyMove(startFen, uci);
            if (!res.ok) {
              issues.push({
                severity: 'error',
                code: 'INVALID_PREDICT_MOVE',
                lessonId,
                itemId: q.questionId,
                path: `questions.${q.questionId}.acceptedMoves[${idx}]`,
                message: `予測正解手 "${uci}" が非合法手です: ${res.error}`,
              });
            }
          });
        }
      } else {
        if (!q.options || q.options.length < 2 || !q.correctOptionIds || q.correctOptionIds.length === 0) {
          issues.push({
            severity: 'error',
            code: 'MISSING_PREDICT_OPTIONS',
            lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.options`,
            message: 'answerMode="choice" の予測問題には 2 件以上の options と correctOptionIds が必須です。',
          });
        } else {
          const optionIds = new Set(q.options.map((o) => o.id));
          q.correctOptionIds.forEach((cid, idx) => {
            if (!optionIds.has(cid)) {
              issues.push({
                severity: 'error',
                code: 'UNKNOWN_PREDICT_OPTION_ID',
                lessonId,
                itemId: q.questionId,
                path: `questions.${q.questionId}.correctOptionIds[${idx}]`,
                message: `correctOptionIds "${cid}" が options に存在しません。`,
              });
            }
          });
        }
      }
      break;
    }

    case 'practice': {
      if (q.scriptConfig?.byMoveHistory) {
        for (const [histKey, entry] of Object.entries(q.scriptConfig.byMoveHistory)) {
          const histMoves = histKey.trim() ? histKey.trim().split(/\s+/) : [];
          let simFen = startFen;
          let validHistory = true;
          for (const hm of histMoves) {
            const stepRes = applyMove(simFen, hm);
            if (!stepRes.ok) {
              issues.push({
                severity: 'error',
                code: 'INVALID_PRACTICE_HISTORY_KEY',
                lessonId,
                itemId: q.questionId,
                path: `questions.${q.questionId}.scriptConfig.byMoveHistory["${histKey}"]`,
                message: `scriptConfig.byMoveHistory キー内の手 "${hm}" が非合法手です: ${stepRes.error}`,
              });
              validHistory = false;
              break;
            }
            simFen = stepRes.fenAfter;
          }
          if (validHistory) {
            entry.moves.forEach((replyUci, rIdx) => {
              const replyRes = applyMove(simFen, replyUci);
              if (!replyRes.ok) {
                issues.push({
                  severity: 'error',
                  code: 'INVALID_PRACTICE_SCRIPT_MOVE',
                  lessonId,
                  itemId: q.questionId,
                  path: `questions.${q.questionId}.scriptConfig.byMoveHistory["${histKey}"].moves[${rIdx}]`,
                  message: `scriptConfig の応手 "${replyUci}" が到達局面で非合法手です: ${replyRes.error}`,
                });
              }
            });
          }
        }
      }
      if (q.scriptConfig?.byPositionKey) {
        for (const [posKey] of Object.entries(q.scriptConfig.byPositionKey)) {
          if (posKey.trim().split(/\s+/).length !== 4) {
            issues.push({
              severity: 'error',
              code: 'INVALID_PRACTICE_POSITION_KEY',
              lessonId,
              itemId: q.questionId,
              path: `questions.${q.questionId}.scriptConfig.byPositionKey["${posKey}"]`,
              message: `positionKey "${posKey}" は4フィールド形式である必要があります。`,
            });
          }
        }
      }
      break;
    }

    case 'free-study': {
      q.suggestedLines.forEach((line, lIdx) => {
        let simFen = startFen;
        line.forEach((uci, mIdx) => {
          const res = applyMove(simFen, uci);
          if (!res.ok) {
            issues.push({
              severity: 'error',
              code: 'INVALID_FREE_STUDY_LINE',
              lessonId,
              itemId: q.questionId,
              path: `questions.${q.questionId}.suggestedLines[${lIdx}][${mIdx}]`,
              message: `推奨手順内の着手 "${uci}" が非合法手です: ${res.error}`,
            });
            return;
          }
          simFen = res.fenAfter;
        });
      });
      break;
    }
  }
}

/**
 * 単一レッスン JSON の構造・ルール・参照整合性を検証する
 */
export function validateLessonData(rawLesson: unknown): {
  ok: boolean;
  lesson: Lesson | null;
  issues: ValidationIssue[];
} {
  const issues: ValidationIssue[] = [];
  const parsed = LessonSchema.safeParse(rawLesson);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        severity: 'error',
        code: 'SCHEMA_VALIDATION_ERROR',
        path: issue.path.join('.') || 'root',
        message: issue.message,
      });
    }
    return { ok: false, lesson: null, issues };
  }

  const lesson = parsed.data;
  const stepIds = new Set<string>();
  const questionIds = new Set<string>();

  for (const step of lesson.steps) {
    if (stepIds.has(step.stepId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_STEP_ID',
        lessonId: lesson.lessonId,
        itemId: step.stepId,
        path: `steps.${step.stepId}`,
        message: `stepId "${step.stepId}" がレッスン内で重複しています。`,
      });
    }
    stepIds.add(step.stepId);

    const fenCheck = validateFen(step.fen);
    if (!fenCheck.valid) {
      issues.push({
        severity: 'error',
        code: 'INVALID_STEP_FEN',
        lessonId: lesson.lessonId,
        itemId: step.stepId,
        path: `steps.${step.stepId}.fen`,
        message: `ステップのFENが不正です: ${fenCheck.error}`,
      });
      continue;
    }

    let simFen = fenCheck.normalizedFen;
    step.demoMoves.forEach((uci, idx) => {
      const res = applyMove(simFen, uci);
      if (!res.ok) {
        issues.push({
          severity: 'error',
          code: 'INVALID_DEMO_MOVE',
          lessonId: lesson.lessonId,
          itemId: step.stepId,
          path: `steps.${step.stepId}.demoMoves[${idx}]`,
          message: `demoMoves の着手 "${uci}" が非合法手です: ${res.error}`,
        });
        return;
      }
      simFen = res.fenAfter;
    });

    const requiredCandidates = [
      ...(step.requiredMove ? [step.requiredMove] : []),
      ...(step.acceptedRequiredMoves ?? []),
    ];
    let afterRequiredFen: string | null = null;
    requiredCandidates.forEach((uci) => {
      const res = applyMove(fenCheck.normalizedFen, uci);
      if (!res.ok) {
        issues.push({
          severity: 'error',
          code: 'INVALID_STEP_REQUIRED_MOVE',
          lessonId: lesson.lessonId,
          itemId: step.stepId,
          path: `steps.${step.stepId}.requiredMove`,
          message: `ステップの誘導着手 "${uci}" が非合法手です: ${res.error}`,
        });
      } else if (!afterRequiredFen) {
        afterRequiredFen = res.fenAfter;
      }
    });

    if (step.autoOpponentMove) {
      if (!afterRequiredFen) {
        issues.push({
          severity: 'error',
          code: 'AUTO_OPPONENT_WITHOUT_REQUIRED_MOVE',
          lessonId: lesson.lessonId,
          itemId: step.stepId,
          path: `steps.${step.stepId}.autoOpponentMove`,
          message: 'autoOpponentMove を使う場合は有効な requiredMove が必要です。',
        });
      } else {
        const oppRes = applyMove(afterRequiredFen, step.autoOpponentMove);
        if (!oppRes.ok) {
          issues.push({
            severity: 'error',
            code: 'INVALID_STEP_AUTO_OPPONENT_MOVE',
            lessonId: lesson.lessonId,
            itemId: step.stepId,
            path: `steps.${step.stepId}.autoOpponentMove`,
            message: `autoOpponentMove "${step.autoOpponentMove}" が非合法手です: ${oppRes.error}`,
          });
        }
      }
    }
  }

  for (const q of lesson.questions) {
    if (questionIds.has(q.questionId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_QUESTION_ID',
        lessonId: lesson.lessonId,
        itemId: q.questionId,
        path: `questions.${q.questionId}`,
        message: `questionId "${q.questionId}" がレッスン内で重複しています。`,
      });
    }
    questionIds.add(q.questionId);
    validateQuestion(q, lesson.lessonId, issues);
  }

  if (lesson.flow) {
    const seenFlow = new Set<string>();
    lesson.flow.forEach((entry, idx) => {
      const key = `${entry.kind}:${entry.id}`;
      if (seenFlow.has(key)) {
        issues.push({
          severity: 'error',
          code: 'DUPLICATE_FLOW_REFERENCE',
          lessonId: lesson.lessonId,
          itemId: entry.id,
          path: `flow[${idx}]`,
          message: `flow 内で "${key}" が重複参照されています。`,
        });
      }
      seenFlow.add(key);

      if (entry.kind === 'step' && !stepIds.has(entry.id)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_FLOW_STEP_ID',
          lessonId: lesson.lessonId,
          itemId: entry.id,
          path: `flow[${idx}]`,
          message: `flow が参照する stepId "${entry.id}" が存在しません。`,
        });
      }
      if (entry.kind === 'question' && !questionIds.has(entry.id)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_FLOW_QUESTION_ID',
          lessonId: lesson.lessonId,
          itemId: entry.id,
          path: `flow[${idx}]`,
          message: `flow が参照する questionId "${entry.id}" が存在しません。`,
        });
      }
    });
  }

  return {
    ok: !issues.some((i) => i.severity === 'error'),
    lesson,
    issues,
  };
}

/**
 * 複数教材とカリキュラムマニフェスト全体の重複・参照整合性を検証する
 */
export function validateLessonCollection(
  rawLessons: unknown[],
  rawCurriculum?: unknown,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const validatedLessons: Lesson[] = [];
  const seenLessonIds = new Set<string>();
  const seenGlobalQuestionIds = new Map<string, string>();

  for (const raw of rawLessons) {
    const res = validateLessonData(raw);
    issues.push(...res.issues);
    if (!res.lesson) continue;

    const lesson = res.lesson;
    if (seenLessonIds.has(lesson.lessonId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_LESSON_ID',
        lessonId: lesson.lessonId,
        path: `lessons.${lesson.lessonId}`,
        message: `lessonId "${lesson.lessonId}" が教材間で重複しています。`,
      });
    }
    seenLessonIds.add(lesson.lessonId);

    for (const q of lesson.questions) {
      const prevOwner = seenGlobalQuestionIds.get(q.questionId);
      if (prevOwner && prevOwner !== lesson.lessonId) {
        issues.push({
          severity: 'error',
          code: 'DUPLICATE_GLOBAL_QUESTION_ID',
          lessonId: lesson.lessonId,
          itemId: q.questionId,
          path: `questions.${q.questionId}`,
          message: `questionId "${q.questionId}" が "${prevOwner}" と重複しています。`,
        });
      }
      seenGlobalQuestionIds.set(q.questionId, lesson.lessonId);
    }

    validatedLessons.push(lesson);
  }

  // prerequisites / relatedLessons の参照先チェック
  for (const lesson of validatedLessons) {
    for (const prereq of lesson.prerequisites) {
      if (!seenLessonIds.has(prereq)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_PREREQUISITE_LESSON',
          lessonId: lesson.lessonId,
          path: `lessons.${lesson.lessonId}.prerequisites`,
          message: `前提教材 "${prereq}" が存在しません。`,
        });
      }
    }
    for (const rel of lesson.relatedLessons) {
      if (!seenLessonIds.has(rel)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_RELATED_LESSON',
          lessonId: lesson.lessonId,
          path: `lessons.${lesson.lessonId}.relatedLessons`,
          message: `関連教材 "${rel}" が存在しません。`,
        });
      }
    }
  }

  let validatedCurriculum: CurriculumManifest | null = null;
  if (rawCurriculum !== undefined) {
    const currParsed = CurriculumManifestSchema.safeParse(rawCurriculum);
    if (!currParsed.success) {
      for (const issue of currParsed.error.issues) {
        issues.push({
          severity: 'error',
          code: 'CURRICULUM_SCHEMA_ERROR',
          path: `curriculum.${issue.path.join('.')}`,
          message: issue.message,
        });
      }
    } else {
      validatedCurriculum = currParsed.data;
      for (const cat of validatedCurriculum.categories) {
        for (const ch of cat.chapters) {
          for (const lid of ch.lessonIds) {
            if (!seenLessonIds.has(lid)) {
              issues.push({
                severity: 'error',
                code: 'UNKNOWN_CURRICULUM_LESSON_ID',
                itemId: lid,
                path: `curriculum.${cat.categoryId}.${ch.chapterId}`,
                message: `カリキュラムが参照する lessonId "${lid}" が教材データに存在しません。`,
              });
            }
          }
        }
      }
    }
  }

  return {
    ok: !issues.some((i) => i.severity === 'error'),
    issues,
    validatedLessons,
    validatedCurriculum,
  };
}
