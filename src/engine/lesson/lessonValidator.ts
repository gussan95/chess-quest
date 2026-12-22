import { Chess } from 'chess.js';
import {
  applyMove,
  getBoardPieces,
  validateFen,
} from '../chessRules';
import {
  CurriculumManifestSchema,
  LessonSchema,
  SkillTagManifestSchema,
  normalizeCurriculumManifest,
  type CurriculumManifestV2,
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
  validatedCurriculum: CurriculumManifestV2 | null;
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

function isOpponentAlreadyInCheck(fen: string): boolean {
  const parts = fen.trim().split(/\s+/);
  if (parts.length !== 6) return false;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  try {
    const flipped = new Chess(parts.join(' '));
    return flipped.inCheck();
  } catch {
    return true;
  }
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

  if (isOpponentAlreadyInCheck(startFen)) {
    issues.push({
      severity: 'error',
      code: 'OPPONENT_KING_ALREADY_IN_CHECK',
      lessonId,
      itemId: q.questionId,
      path: `questions.${q.questionId}.fen`,
      message: `非手番側のキングが既にチェック状態である不正な局面です (${startFen})。`,
    });
    return;
  }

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
      const seenMoves = new Set<string>();
      q.acceptedMoves.forEach((uci, idx) => {
        if (seenMoves.has(uci)) {
          issues.push({
            severity: 'error',
            code: 'DUPLICATE_ACCEPTED_MOVE',
            lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.acceptedMoves[${idx}]`,
            message: `acceptedMoves 内で着手 "${uci}" が重複しています。`,
          });
        }
        seenMoves.add(uci);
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
      const optionIds = new Set<string>();
      q.options.forEach((o, idx) => {
        if (optionIds.has(o.id)) {
          issues.push({
            severity: 'error',
            code: 'DUPLICATE_OPTION_ID',
            lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.options[${idx}].id`,
            message: `選択肢ID "${o.id}" が重複しています。`,
          });
        }
        optionIds.add(o.id);
      });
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

    if (isOpponentAlreadyInCheck(fenCheck.normalizedFen)) {
      issues.push({
        severity: 'error',
        code: 'OPPONENT_KING_ALREADY_IN_CHECK',
        lessonId: lesson.lessonId,
        itemId: step.stepId,
        path: `steps.${step.stepId}.fen`,
        message: `非手番側のキングが既にチェック状態である不正なステップ局面です (${fenCheck.normalizedFen})。`,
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

function detectPrerequisiteCycles(
  graph: Map<string, string[]>,
  code: string,
  labelPrefix: string,
  issues: ValidationIssue[],
): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const reported = new Set<string>();

  const dfs = (node: string, stack: string[]) => {
    if (visiting.has(node)) {
      const cycleStart = stack.indexOf(node);
      const cycle = [...stack.slice(cycleStart), node].join(' -> ');
      if (!reported.has(cycle)) {
        reported.add(cycle);
        issues.push({
          severity: 'error',
          code,
          lessonId: node,
          path: `${labelPrefix}.${node}.prerequisites`,
          message: `前提関係の循環参照を検出しました: ${cycle}`,
        });
      }
      return;
    }
    if (visited.has(node)) return;
    visiting.add(node);
    const deps = graph.get(node) ?? [];
    for (const dep of deps) {
      if (graph.has(dep)) {
        dfs(dep, [...stack, node]);
      }
    }
    visiting.delete(node);
    visited.add(node);
  };

  for (const node of graph.keys()) {
    dfs(node, []);
  }
}

/**
 * 複数教材・カリキュラムマニフェスト・スキルタグマスタ全体の重複・循環参照・整合性を検証する
 */
export function validateLessonCollection(
  rawLessons: unknown[],
  rawCurriculum?: unknown,
  rawSkillTags?: unknown,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const validatedLessons: Lesson[] = [];
  const seenLessonIds = new Set<string>();
  const seenGlobalQuestionIds = new Map<string, string>();
  const lessonById = new Map<string, Lesson>();

  let knownSkillTags: Set<string> | null = null;
  if (rawSkillTags !== undefined) {
    const tagParsed = SkillTagManifestSchema.safeParse(rawSkillTags);
    if (!tagParsed.success) {
      for (const issue of tagParsed.error.issues) {
        issues.push({
          severity: 'error',
          code: 'SKILL_TAG_SCHEMA_ERROR',
          path: `skillTags.${issue.path.join('.')}`,
          message: issue.message,
        });
      }
    } else {
      knownSkillTags = new Set(tagParsed.data.tags.map((t) => t.tagId));
    }
  }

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
    lessonById.set(lesson.lessonId, lesson);

    // スキルタグ存在チェック（レッスン本体）
    if (knownSkillTags) {
      for (const tag of lesson.skillTags ?? []) {
        if (!knownSkillTags.has(tag)) {
          issues.push({
            severity: 'error',
            code: 'UNKNOWN_SKILL_TAG',
            lessonId: lesson.lessonId,
            path: `lessons.${lesson.lessonId}.skillTags`,
            message: `未登録のスキルタグ "${tag}" が使用されています。`,
          });
        }
      }
    }

    // 学習目標ID重複 & 参照チェック
    const objectiveIdSet = new Set<string>();
    for (const obj of lesson.learningObjectives ?? []) {
      if (objectiveIdSet.has(obj.objectiveId)) {
        issues.push({
          severity: 'error',
          code: 'DUPLICATE_OBJECTIVE_ID',
          lessonId: lesson.lessonId,
          path: `lessons.${lesson.lessonId}.learningObjectives`,
          message: `objectiveId "${obj.objectiveId}" が重複しています。`,
        });
      }
      objectiveIdSet.add(obj.objectiveId);
    }

    // 確認テストプール設定検証
    if (lesson.assessmentConfig) {
      if (lesson.assessmentConfig.drawCount > lesson.questions.length) {
        issues.push({
          severity: 'error',
          code: 'ASSESSMENT_POOL_TOO_SMALL',
          lessonId: lesson.lessonId,
          path: `lessons.${lesson.lessonId}.assessmentConfig.drawCount`,
          message: `drawCount (${lesson.assessmentConfig.drawCount}) が問題数 (${lesson.questions.length}) を超えています。`,
        });
      }
      for (const group of lesson.assessmentConfig.poolGroups) {
        const count = lesson.questions.filter((q) => q.poolGroup === group.groupId).length;
        if (count < group.drawCount) {
          issues.push({
            severity: 'error',
            code: 'ASSESSMENT_GROUP_POOL_TOO_SMALL',
            lessonId: lesson.lessonId,
            path: `lessons.${lesson.lessonId}.assessmentConfig.poolGroups.${group.groupId}`,
            message: `poolGroup "${group.groupId}" の問題数 (${count}) が drawCount (${group.drawCount}) 未満です。`,
          });
        }
      }
    }

    const seenFensInLesson = new Map<string, string>();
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

      if (knownSkillTags) {
        for (const tag of q.skillTags ?? []) {
          if (!knownSkillTags.has(tag)) {
            issues.push({
              severity: 'error',
              code: 'UNKNOWN_QUESTION_SKILL_TAG',
              lessonId: lesson.lessonId,
              itemId: q.questionId,
              path: `questions.${q.questionId}.skillTags`,
              message: `未登録のスキルタグ "${tag}" が使用されています。`,
            });
          }
        }
      }

      if (objectiveIdSet.size > 0 && q.objectiveIds) {
        for (const oid of q.objectiveIds) {
          if (!objectiveIdSet.has(oid)) {
            issues.push({
              severity: 'error',
              code: 'UNKNOWN_OBJECTIVE_ID',
              lessonId: lesson.lessonId,
              itemId: q.questionId,
              path: `questions.${q.questionId}.objectiveIds`,
              message: `未定義の objectiveId "${oid}" を参照しています。`,
            });
          }
        }
      }

      // 不要な FEN 重複チェック（allowDuplicateFen が true の意図的比較問題は除外）
      if (!q.allowDuplicateFen) {
        const fenKey = q.fen.trim().split(/\s+/).slice(0, 4).join(' ');
        const prevQ = seenFensInLesson.get(fenKey);
        if (prevQ) {
          issues.push({
            severity: 'warning',
            code: 'DUPLICATE_QUESTION_FEN',
            lessonId: lesson.lessonId,
            itemId: q.questionId,
            path: `questions.${q.questionId}.fen`,
            message: `同一レッスン内で "${prevQ}" と同じ局面 (FEN) が重複しています。意図的な場合は allowDuplicateFen: true を設定してください。`,
          });
        } else {
          seenFensInLesson.set(fenKey, q.questionId);
        }
      }

      // 実戦判断・習得確認テストでの戦術強制禁止
      if (
        (lesson.lessonKind === 'mastery_assessment' ||
          q.stepPhase === 'practical' ||
          q.stepPhase === 'mastery') &&
        q.questionPurpose === 'execute-tactic'
      ) {
        issues.push({
          severity: 'error',
          code: 'DISALLOWED_EXECUTE_TACTIC_IN_PRACTICAL',
          lessonId: lesson.lessonId,
          itemId: q.questionId,
          path: `questions.${q.questionId}.questionPurpose`,
          message: `習得確認テスト・実戦判断問題 (${q.questionId}) では questionPurpose: "execute-tactic" は禁止です。find-best-move / choose-reasonable / understand-threat / judge-validity を使用してください。`,
        });
      }

      // invalidatedBeforeVersion と questionVersion の整合性チェック
      if (
        q.invalidatedBeforeVersion !== undefined &&
        (q.questionVersion ?? 1) < q.invalidatedBeforeVersion
      ) {
        issues.push({
          severity: 'error',
          code: 'INVALID_INVALIDATION_VERSION',
          lessonId: lesson.lessonId,
          itemId: q.questionId,
          path: `questions.${q.questionId}.invalidatedBeforeVersion`,
          message: `invalidatedBeforeVersion (${q.invalidatedBeforeVersion}) は questionVersion (${q.questionVersion ?? 1}) 以下である必要があります。`,
        });
      }
    }

    validatedLessons.push(lesson);
  }

  // 同一コース内における確認テストと通常レッスンの重複 FEN 禁止（未見性担保）
  const standardFensByCourse = new Map<string, Map<string, string>>();
  for (const lesson of validatedLessons) {
    if (!lesson.courseId || lesson.lessonKind === 'mastery_assessment') continue;
    const fenMap = standardFensByCourse.get(lesson.courseId) ?? new Map<string, string>();
    for (const q of lesson.questions) {
      const fenKey = q.fen.trim().split(/\s+/).slice(0, 4).join(' ');
      if (!fenMap.has(fenKey)) {
        fenMap.set(fenKey, `${lesson.lessonId}:${q.questionId}`);
      }
    }
    standardFensByCourse.set(lesson.courseId, fenMap);
  }
  for (const lesson of validatedLessons) {
    if (!lesson.courseId || lesson.lessonKind !== 'mastery_assessment') continue;
    const fenMap = standardFensByCourse.get(lesson.courseId);
    if (!fenMap) continue;
    for (const q of lesson.questions) {
      const fenKey = q.fen.trim().split(/\s+/).slice(0, 4).join(' ');
      const dupSource = fenMap.get(fenKey);
      if (dupSource) {
        issues.push({
          severity: 'error',
          code: 'ASSESSMENT_DUPLICATE_COURSE_FEN',
          lessonId: lesson.lessonId,
          itemId: q.questionId,
          path: `questions.${q.questionId}.fen`,
          message: `確認テスト問題 "${q.questionId}" の局面が通常レッスン "${dupSource}" と重複しています。完全未見の局面を使用してください。`,
        });
      }
    }
  }

  // prerequisites / relatedLessons の参照先チェック + 循環参照チェック
  const lessonPrereqGraph = new Map<string, string[]>();
  for (const lesson of validatedLessons) {
    lessonPrereqGraph.set(lesson.lessonId, lesson.prerequisites);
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
  detectPrerequisiteCycles(lessonPrereqGraph, 'PREREQUISITE_CYCLE', 'lessons', issues);

  // v0.5.1: canonicalQuestionId の参照実在チェック
  const allQuestionIds = new Set<string>();
  for (const lesson of validatedLessons) {
    for (const q of lesson.questions) allQuestionIds.add(q.questionId);
  }
  for (const lesson of validatedLessons) {
    for (const q of lesson.questions) {
      if (q.canonicalQuestionId && !allQuestionIds.has(q.canonicalQuestionId)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_CANONICAL_QUESTION_ID',
          lessonId: lesson.lessonId,
          itemId: q.questionId,
          path: `lessons.${lesson.lessonId}.questions.${q.questionId}.canonicalQuestionId`,
          message: `canonicalQuestionId "${q.canonicalQuestionId}" が全教材内に存在しません。`,
        });
      }
    }
  }

  let validatedCurriculum: CurriculumManifestV2 | null = null;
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
      validatedCurriculum = normalizeCurriculumManifest(currParsed.data);
      const coursePrereqGraph = new Map<string, string[]>();
      const seenCourseIds = new Set<string>();
      const seenCategoryIds = new Set<string>();

      for (const cat of validatedCurriculum.categories) {
        if (seenCategoryIds.has(cat.categoryId)) {
          issues.push({
            severity: 'error',
            code: 'DUPLICATE_CATEGORY_ID',
            path: `curriculum.${cat.categoryId}`,
            message: `categoryId "${cat.categoryId}" が重複しています。`,
          });
        }
        seenCategoryIds.add(cat.categoryId);

        for (const course of cat.courses) {
          if (seenCourseIds.has(course.courseId)) {
            issues.push({
              severity: 'error',
              code: 'DUPLICATE_COURSE_ID',
              path: `curriculum.${cat.categoryId}.${course.courseId}`,
              message: `courseId "${course.courseId}" が重複しています。`,
            });
          }
          seenCourseIds.add(course.courseId);
          coursePrereqGraph.set(course.courseId, course.prerequisites);

          for (const entry of course.lessons) {
            if (entry.status === 'published' && !seenLessonIds.has(entry.lessonId)) {
              issues.push({
                severity: 'error',
                code: 'UNKNOWN_CURRICULUM_LESSON_ID',
                itemId: entry.lessonId,
                path: `curriculum.${cat.categoryId}.${course.courseId}`,
                message: `カリキュラムが参照する公開 lessonId "${entry.lessonId}" が教材データに存在しません。`,
              });
            } else if (entry.status === 'published' && course.status === 'published') {
              const lesson = lessonById.get(entry.lessonId);
              if (lesson && lesson.verification && !lesson.verification.ruleVerified) {
                issues.push({
                  severity: 'warning',
                  code: 'UNVERIFIED_PUBLISHED_LESSON',
                  lessonId: lesson.lessonId,
                  path: `lessons.${lesson.lessonId}.verification.ruleVerified`,
                  message: `公開コース内の教材 "${lesson.lessonId}" が ruleVerified: false です。`,
                });
              }
            }
          }
        }
      }
      detectPrerequisiteCycles(coursePrereqGraph, 'COURSE_PREREQUISITE_CYCLE', 'courses', issues);
    }
  }

  return {
    ok: !issues.some((i) => i.severity === 'error'),
    issues,
    validatedLessons,
    validatedCurriculum,
  };
}
