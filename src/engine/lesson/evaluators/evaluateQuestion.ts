import type { BoardArrow, SquareHighlight } from '@/components/ChessBoard/types';
import type { PlayerMoveNode, Question } from '@/data/schemas';
import { applyMove, getPositionKey, parseUciMove } from '@/engine/chessRules';
import type { Square, UciMove } from '@/engine/chessRules/types';
import { evaluatePracticeGoal, resolvePracticeScriptReply } from './practiceEvaluator';
import type {
  HintDisplayResult,
  QuestionAnswerInput,
  QuestionEvaluationContext,
  QuestionEvaluationResult,
} from './types';

function sameSquareSet(a: Square[], b: Square[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const item of sa) {
    if (!sb.has(item)) return false;
  }
  return true;
}

function sameStringSet(a: string[], b: string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const item of sa) {
    if (!sb.has(item)) return false;
  }
  return true;
}

function buildMoveArrow(uci: UciMove, color = 'green'): BoardArrow[] {
  const parsed = parseUciMove(uci);
  return parsed ? [{ from: parsed.from, to: parsed.to, color }] : [];
}

function buildRepetitionHistoryFromStart(initialFen: string, moves: UciMove[]): string[] {
  const keys: string[] = [getPositionKey(initialFen)];
  let simFen = initialFen;
  for (const m of moves) {
    const applied = applyMove(simFen, m);
    if (!applied.ok) break;
    simFen = applied.fenAfter;
    keys.push(applied.move.repetitionKey);
  }
  return keys;
}

export function evaluateQuestionAnswer(
  question: Question,
  input: QuestionAnswerInput,
  ctx: QuestionEvaluationContext,
): QuestionEvaluationResult {
  const rng = ctx.rng ?? Math.random;

  switch (question.type) {
    case 'single-move': {
      if (input.kind !== 'move') {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '盤面上で駒を動かして回答してください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      const applied = applyMove(ctx.currentFen, input.uci, ctx.moveHistory.length + 1);
      if (!applied.ok) {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: applied.error,
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      if (question.acceptedMoves.includes(applied.move.uci)) {
        const moveSpecific = question.moveComments?.[applied.move.uci];
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: applied.fenAfter,
          feedbackText:
            moveSpecific ?? question.feedback?.correct ?? question.explanation,
          mistakeTags: [],
          boardHighlights: [{ square: applied.move.to, type: 'correct' }],
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }

      const specificErr = question.feedback?.specificIncorrect?.[applied.move.uci];
      const tags = question.feedback?.mistakeTags?.[applied.move.uci] ?? [];
      return {
        outcome: 'incorrect',
        isComplete: false,
        nextFen: ctx.currentFen,
        feedbackText:
          specificErr ??
          question.feedback?.incorrect ??
          `${applied.move.san} はこの問題の狙いと異なります。もう一度考えてみましょう。`,
        mistakeTags: tags,
        boardHighlights: [{ square: applied.move.to, type: 'incorrect' }],
        boardArrows: [],
        countsAsAttempt: true,
      };
    }

    case 'sequence': {
      if (input.kind !== 'move') {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '盤面上で駒を動かして手順を再現してください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      const isCalculateMode = question.calculationMode === 'calculate';
      const isPredictLineMode = question.calculationMode === 'predict-line';

      const applied = applyMove(ctx.currentFen, input.uci, ctx.moveHistory.length + 1);
      if (!applied.ok) {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: applied.error,
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      // 手順予測モード（predict-line）: 相手の有力応手をユーザー自身が予測入力するフェーズ
      if (isPredictLineMode && ctx.predictExpectingOpponent && ctx.pendingReplyBranches?.length) {
        const matchedReply = ctx.pendingReplyBranches.find((r) => r.move === applied.move.uci);
        if (!matchedReply) {
          return {
            outcome: 'incorrect',
            isComplete: false,
            nextFen: ctx.currentFen,
            feedbackText: `${applied.move.san} はこの局面で想定されている相手の最善応手ではありません。相手の強い受けを予測しましょう。`,
            mistakeTags: question.feedback?.mistakeTags?.[applied.move.uci] ?? [],
            boardHighlights: [{ square: applied.move.to, type: 'incorrect' }],
            boardArrows: [],
            countsAsAttempt: true,
          };
        }

        if (!matchedReply.next || matchedReply.next.length === 0) {
          return {
            outcome: 'correct',
            isComplete: true,
            nextFen: applied.fenAfter,
            feedbackText:
              matchedReply.comment ?? question.feedback?.correct ?? question.explanation,
            mistakeTags: [],
            boardHighlights: [
              { square: applied.move.to, type: 'correct' },
              ...(matchedReply.highlights ?? []),
            ],
            boardArrows: matchedReply.arrows ?? question.explanationArrows,
            countsAsAttempt: true,
          };
        }

        return {
          outcome: 'progress',
          isComplete: false,
          nextFen: applied.fenAfter,
          feedbackText:
            matchedReply.comment ??
            `相手の応手 ${applied.move.san} を予測できました！続けてあなたの次の手を指してください。`,
          mistakeTags: [],
          boardHighlights: [
            { square: applied.move.to, type: 'correct' },
            ...(matchedReply.highlights ?? []),
          ],
          boardArrows: matchedReply.arrows ?? [],
          countsAsAttempt: false,
          nextSequenceNodes: matchedReply.next,
          pendingReplyBranches: [],
        };
      }

      const candidates = ctx.currentSequenceNodes ?? question.solutionLines;
      const matchedNode = candidates.find((n) => n.move === applied.move.uci);
      if (!matchedNode) {
        const specificErr = question.feedback?.specificIncorrect?.[applied.move.uci];
        const tags = question.feedback?.mistakeTags?.[applied.move.uci] ?? [];
        const neutralCalculateError = `${applied.move.san} は不正解です。もう一度手順全体を計算してみましょう。`;
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: isCalculateMode
            ? neutralCalculateError
            : (specificErr ??
              question.feedback?.incorrect ??
              `${applied.move.san} は正解手順から外れています。直前の局面からやり直しましょう。`),
          mistakeTags: tags,
          boardHighlights: isCalculateMode
            ? []
            : [{ square: applied.move.to, type: 'incorrect' }],
          boardArrows: [],
          countsAsAttempt: true,
        };
      }

      // 相手応手がなければ終端ノード（クリア）
      if (!matchedNode.replies || matchedNode.replies.length === 0) {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: applied.fenAfter,
          feedbackText:
            matchedNode.comment ?? question.feedback?.correct ?? question.explanation,
          mistakeTags: [],
          boardHighlights: [{ square: applied.move.to, type: 'correct' }],
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }

      // 手順予測モード（predict-line）: 相手応手は自動再生せず、ユーザーに予測入力を求める
      if (isPredictLineMode) {
        return {
          outcome: 'progress',
          isComplete: false,
          nextFen: applied.fenAfter,
          feedbackText:
            '良い着手です！次は相手の最善応手を盤面上で予測して指してください。',
          mistakeTags: [],
          boardHighlights: isCalculateMode
            ? []
            : [{ square: applied.move.to, type: 'correct' }],
          boardArrows: [],
          countsAsAttempt: false,
          pendingReplyBranches: matchedNode.replies,
        };
      }

      // 相手応手の選択（確定済みキャッシュがあれば再抽選しない）
      const cacheKey = `seq::${ctx.moveHistory.join(' ')} ${applied.move.uci}`;
      const cachedReplyUci = ctx.resolvedRepliesCache?.[cacheKey];
      let chosenBranch =
        cachedReplyUci
          ? matchedNode.replies.find((r) => r.move === cachedReplyUci)
          : undefined;

      if (!chosenBranch) {
        if (question.replySelection === 'random' && matchedNode.replies.length > 1) {
          const idx = Math.min(
            matchedNode.replies.length - 1,
            Math.floor(rng() * matchedNode.replies.length),
          );
          chosenBranch = matchedNode.replies[idx];
        } else {
          chosenBranch = matchedNode.replies[0];
        }
      }

      const replyApplied = applyMove(
        applied.fenAfter,
        chosenBranch.move,
        ctx.moveHistory.length + 2,
      );
      if (!replyApplied.ok) {
        return {
          outcome: 'unsupported',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: `教材データ内の相手応手 "${chosenBranch.move}" の再生に失敗しました。`,
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      return {
        outcome: 'progress',
        isComplete: false,
        nextFen: replyApplied.fenAfter,
        opponentAutoMove: {
          uci: replyApplied.move.uci,
          from: replyApplied.move.from,
          to: replyApplied.move.to,
          san: replyApplied.move.san,
          comment: chosenBranch.comment,
          arrows: chosenBranch.arrows,
          highlights: chosenBranch.highlights,
        },
        feedbackText: isCalculateMode
          ? `相手は ${replyApplied.move.san} と応じました。次の手を続けてください。`
          : (chosenBranch.comment ??
            matchedNode.comment ??
            `${applied.move.san} は良い手です！次の手を続けてください。`),
        mistakeTags: [],
        boardHighlights: isCalculateMode
          ? []
          : [
              { square: applied.move.to, type: 'correct' },
              ...(chosenBranch.highlights ?? []),
            ],
        boardArrows: isCalculateMode ? [] : (chosenBranch.arrows ?? []),
        countsAsAttempt: false,
        nextSequenceNodes: chosenBranch.next,
        resolvedReplyEntry: { key: cacheKey, moveUci: replyApplied.move.uci },
      };
    }

    case 'select-square': {
      if (input.kind !== 'squares') {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '盤面上のマスを選択してください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      if (input.squares.length === 0) {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '少なくとも1つのマスを選択してから回答してください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      const expected = new Set(question.acceptedSquares);
      const isMatch = sameSquareSet(input.squares, question.acceptedSquares);
      const highlights: SquareHighlight[] = input.squares.map((sq) => ({
        square: sq,
        type: expected.has(sq) ? 'correct' : 'incorrect',
      }));

      if (isMatch) {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: ctx.currentFen,
          feedbackText: question.feedback?.correct ?? question.explanation,
          mistakeTags: [],
          boardHighlights: highlights,
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }

      const missingCount = question.acceptedSquares.filter(
        (sq) => !input.squares.includes(sq),
      ).length;
      const extraCount = input.squares.filter((sq) => !expected.has(sq)).length;
      const hintMsg =
        extraCount > 0 && missingCount > 0
          ? '条件に合わないマスが含まれており、見落としている正解マスもあります。'
          : extraCount > 0
            ? '条件に合わないマスが選択されています。'
            : `まだ選択されていない正解マスがあります（残り ${missingCount} 箇所）。`;

      const sortedKey = [...input.squares].sort().join(',');
      return {
        outcome: 'incorrect',
        isComplete: false,
        nextFen: ctx.currentFen,
        feedbackText: question.feedback?.incorrect ?? hintMsg,
        mistakeTags: question.feedback?.mistakeTags?.[sortedKey] ?? [],
        boardHighlights: highlights,
        boardArrows: [],
        countsAsAttempt: true,
      };
    }

    case 'select-piece': {
      if (input.kind !== 'squares') {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '盤面上の駒を選択してください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      if (input.squares.length === 0) {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '少なくとも1つの駒を選択してから回答してください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      const expected = new Set(question.acceptedPieces);
      const isMatch = sameSquareSet(input.squares, question.acceptedPieces);
      const highlights: SquareHighlight[] = input.squares.map((sq) => ({
        square: sq,
        type: expected.has(sq) ? 'correct' : 'incorrect',
      }));

      if (isMatch) {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: ctx.currentFen,
          feedbackText: question.feedback?.correct ?? question.explanation,
          mistakeTags: [],
          boardHighlights: highlights,
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }

      const sortedKey = [...input.squares].sort().join(',');
      return {
        outcome: 'incorrect',
        isComplete: false,
        nextFen: ctx.currentFen,
        feedbackText:
          question.feedback?.incorrect ??
          '選択した駒を見直してみましょう（緑が正解、赤が不正解です）。',
        mistakeTags: question.feedback?.mistakeTags?.[sortedKey] ?? [],
        boardHighlights: highlights,
        boardArrows: [],
        countsAsAttempt: true,
      };
    }

    case 'multiple-choice': {
      if (input.kind !== 'options' || input.optionIds.length === 0) {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '選択肢を選んでください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      if (sameStringSet(input.optionIds, question.correctOptionIds)) {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: ctx.currentFen,
          feedbackText: question.feedback?.correct ?? question.explanation,
          mistakeTags: [],
          boardHighlights: question.explanationHighlights,
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }

      const singleOpt =
        input.optionIds.length === 1
          ? question.options.find((o) => o.id === input.optionIds[0])
          : undefined;
      const sortedKey = [...input.optionIds].sort().join(',');

      return {
        outcome: 'incorrect',
        isComplete: false,
        nextFen: ctx.currentFen,
        feedbackText:
          singleOpt?.explanation ??
          question.feedback?.incorrect ??
          'この選択肢は最適ではありません。理由を考えて選び直しましょう。',
        mistakeTags: question.feedback?.mistakeTags?.[sortedKey] ?? [],
        boardHighlights: [],
        boardArrows: [],
        countsAsAttempt: true,
      };
    }

    case 'predict': {
      if (question.answerMode === 'move') {
        if (input.kind !== 'move') {
          return {
            outcome: 'incorrect',
            isComplete: false,
            nextFen: ctx.currentFen,
            feedbackText: '盤面上で相手の次手を動かして予測してください。',
            mistakeTags: [],
            boardHighlights: [],
            boardArrows: [],
            countsAsAttempt: false,
          };
        }

        const applied = applyMove(ctx.currentFen, input.uci, ctx.moveHistory.length + 1);
        if (!applied.ok) {
          return {
            outcome: 'incorrect',
            isComplete: false,
            nextFen: ctx.currentFen,
            feedbackText: applied.error,
            mistakeTags: [],
            boardHighlights: [],
            boardArrows: [],
            countsAsAttempt: false,
          };
        }

        if ((question.acceptedMoves ?? []).includes(applied.move.uci)) {
          return {
            outcome: 'correct',
            isComplete: true,
            nextFen: applied.fenAfter,
            feedbackText: question.feedback?.correct ?? question.explanation,
            mistakeTags: [],
            boardHighlights: [{ square: applied.move.to, type: 'correct' }],
            boardArrows: question.explanationArrows,
            countsAsAttempt: true,
          };
        }

        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText:
            question.feedback?.specificIncorrect?.[applied.move.uci] ??
            question.feedback?.incorrect ??
            `${applied.move.san} よりもさらに警戒すべき相手の手・狙いがあります。`,
          mistakeTags: question.feedback?.mistakeTags?.[applied.move.uci] ?? [],
          boardHighlights: [{ square: applied.move.to, type: 'incorrect' }],
          boardArrows: [],
          countsAsAttempt: true,
        };
      }

      // answerMode === 'choice'
      if (input.kind !== 'options' || input.optionIds.length === 0) {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '予測する狙いの選択肢を選んでください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      if (sameStringSet(input.optionIds, question.correctOptionIds ?? [])) {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: ctx.currentFen,
          feedbackText: question.feedback?.correct ?? question.explanation,
          mistakeTags: [],
          boardHighlights: question.explanationHighlights,
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }

      const singleOpt =
        input.optionIds.length === 1
          ? question.options?.find((o) => o.id === input.optionIds[0])
          : undefined;
      const sortedKey = [...input.optionIds].sort().join(',');

      return {
        outcome: 'incorrect',
        isComplete: false,
        nextFen: ctx.currentFen,
        feedbackText:
          singleOpt?.explanation ??
          question.feedback?.incorrect ??
          '相手の脅威を見直してみましょう。',
        mistakeTags: question.feedback?.mistakeTags?.[sortedKey] ?? [],
        boardHighlights: [],
        boardArrows: [],
        countsAsAttempt: true,
      };
    }

    case 'practice': {
      if (input.kind !== 'move') {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: '盤面上で駒を動かして目標達成を目指してください。',
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      const applied = applyMove(ctx.currentFen, input.uci, ctx.moveHistory.length + 1);
      if (!applied.ok) {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: applied.error,
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      const nextHistory = [...ctx.moveHistory, applied.move.uci];
      const nextUserMoves = ctx.userMoveCount + 1;
      const repAfterUser = buildRepetitionHistoryFromStart(
        ctx.initialQuestionFen,
        nextHistory,
      );

      // 1. まずユーザー着手時点で目標達成／失敗を判定
      const checkAfterUser = evaluatePracticeGoal(
        question,
        ctx.initialQuestionFen,
        applied.fenAfter,
        repAfterUser,
        nextUserMoves,
        applied.move.uci,
      );

      if (checkAfterUser.state === 'unsupported') {
        // 未対応条件では誤答として計上しない
        return {
          outcome: 'unsupported',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: checkAfterUser.reason,
          mistakeTags: [],
          boardHighlights: [],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      if (checkAfterUser.state === 'achieved') {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: applied.fenAfter,
          feedbackText: checkAfterUser.reason,
          mistakeTags: [],
          boardHighlights: [{ square: applied.move.to, type: 'correct' }],
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }

      if (checkAfterUser.state === 'failed') {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: ctx.currentFen,
          feedbackText: checkAfterUser.reason,
          mistakeTags: question.feedback?.mistakeTags?.[applied.move.uci] ?? [],
          boardHighlights: [{ square: applied.move.to, type: 'incorrect' }],
          boardArrows: [],
          countsAsAttempt: true,
        };
      }

      // 2. 未達成かつ継続中 → スクリプト応手を解決（簡易合法手フォールバックは禁止）
      const replyRes = resolvePracticeScriptReply(
        question,
        nextHistory,
        applied.fenAfter,
        ctx.resolvedRepliesCache,
        rng,
      );

      if (!replyRes.found) {
        // 想定外手／スクリプト未定義局面：誤答集計しない
        return {
          outcome: 'unsupported',
          isComplete: false,
          nextFen: applied.fenAfter,
          feedbackText: replyRes.reason,
          mistakeTags: [],
          boardHighlights: [{ square: applied.move.to, type: 'info' }],
          boardArrows: [],
          countsAsAttempt: false,
        };
      }

      // 3. 相手応手後の局面で再評価（被メイトや引き分け条件のチェック）
      const historyAfterReply = [...nextHistory, replyRes.reply.uci];
      const repAfterReply = buildRepetitionHistoryFromStart(
        ctx.initialQuestionFen,
        historyAfterReply,
      );
      const checkAfterReply = evaluatePracticeGoal(
        question,
        ctx.initialQuestionFen,
        replyRes.fenAfter,
        repAfterReply,
        nextUserMoves,
      );

      if (checkAfterReply.state === 'achieved') {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: replyRes.fenAfter,
          opponentAutoMove: replyRes.reply,
          feedbackText: checkAfterReply.reason,
          mistakeTags: [],
          boardHighlights: [{ square: replyRes.reply.to, type: 'correct' }],
          boardArrows: [],
          countsAsAttempt: true,
          resolvedReplyEntry: {
            key: replyRes.cacheKey,
            moveUci: replyRes.reply.uci,
          },
        };
      }

      if (checkAfterReply.state === 'failed') {
        return {
          outcome: 'incorrect',
          isComplete: false,
          nextFen: replyRes.fenAfter,
          opponentAutoMove: replyRes.reply,
          feedbackText: checkAfterReply.reason,
          mistakeTags: [],
          boardHighlights: [{ square: replyRes.reply.to, type: 'incorrect' }],
          boardArrows: [],
          countsAsAttempt: true,
          resolvedReplyEntry: {
            key: replyRes.cacheKey,
            moveUci: replyRes.reply.uci,
          },
        };
      }

      return {
        outcome: 'progress',
        isComplete: false,
        nextFen: replyRes.fenAfter,
        opponentAutoMove: replyRes.reply,
        feedbackText:
          replyRes.reply.comment ??
          `${applied.move.san} に対し相手は ${replyRes.reply.san} と応じました。目標達成を続けてください。`,
        mistakeTags: [],
        boardHighlights: [{ square: applied.move.to, type: 'info' }],
        boardArrows: [],
        countsAsAttempt: false,
        resolvedReplyEntry: {
          key: replyRes.cacheKey,
          moveUci: replyRes.reply.uci,
        },
      };
    }

    case 'free-study': {
      if (input.kind === 'complete-free-study') {
        return {
          outcome: 'correct',
          isComplete: true,
          nextFen: ctx.currentFen,
          feedbackText: question.explanation,
          mistakeTags: [],
          boardHighlights: question.explanationHighlights,
          boardArrows: question.explanationArrows,
          countsAsAttempt: true,
        };
      }
      return {
        outcome: 'progress',
        isComplete: false,
        nextFen: ctx.currentFen,
        feedbackText: '自由に変化を試したあと「完了して次へ」を押してください。',
        mistakeTags: [],
        boardHighlights: [],
        boardArrows: [],
        countsAsAttempt: false,
      };
    }
  }
}

/**
 * 段階的ヒント（Level 1: 考え方 / Level 2: 対象マス・駒 / Level 3: 正解提示）を生成する
 */
export function getQuestionHint(
  question: Question,
  level: 1 | 2 | 3,
  currentSequenceNodes?: PlayerMoveNode[],
): HintDisplayResult {
  if (level === 1) {
    return {
      level: 1,
      text: question.hints.level1 ?? '盤面の駒の利きと、相手の弱点・守備不足に注目してみましょう。',
      highlights: [],
      arrows: [],
    };
  }

  // Level 2 / 3 用の代表正解要素を導出
  let targetMoveUci: UciMove | undefined;
  let targetSquares: Square[] = [];

  switch (question.type) {
    case 'single-move':
      targetMoveUci = question.acceptedMoves[0];
      break;
    case 'sequence':
      targetMoveUci = (currentSequenceNodes ?? question.solutionLines)[0]?.move;
      break;
    case 'select-square':
      targetSquares = question.acceptedSquares;
      break;
    case 'select-piece':
      targetSquares = question.acceptedPieces;
      break;
    case 'predict':
      if (question.answerMode === 'move') {
        targetMoveUci = question.acceptedMoves?.[0];
      }
      break;
    case 'practice':
      if (question.scriptConfig?.byMoveHistory?.['']) {
        // practice はゴール志向
      }
      break;
    default:
      break;
  }

  if (level === 2) {
    const highlights: SquareHighlight[] = [];
    let fallbackText = 'ヒント対象のマスまたは駒を青色でハイライトしました。';

    if (targetMoveUci) {
      const parsed = parseUciMove(targetMoveUci);
      if (parsed) {
        highlights.push({ square: parsed.from, type: 'hint' });
        fallbackText = `${parsed.from} にある駒をどう動かせるか考えてみましょう。`;
      }
    } else if (targetSquares.length > 0) {
      highlights.push({ square: targetSquares[0], type: 'hint' });
      fallbackText = `まず ${targetSquares[0]} 周辺のマスに注目してみましょう。`;
    }

    return {
      level: 2,
      text: question.hints.level2 ?? fallbackText,
      highlights,
      arrows: [],
    };
  }

  // Level 3: 正解提示
  const arrows: BoardArrow[] = [];
  const highlights: SquareHighlight[] = [];
  let fallbackText = question.explanation;

  if (targetMoveUci) {
    arrows.push(...buildMoveArrow(targetMoveUci, 'green'));
    fallbackText = `正解の一例は ${targetMoveUci} です。緑色の矢印の通りに動かしてみましょう。`;
  } else if (targetSquares.length > 0) {
    for (const sq of targetSquares) {
      highlights.push({ square: sq, type: 'correct' });
    }
    fallbackText = `正解は ${targetSquares.join(', ')} です。`;
  } else if (question.type === 'multiple-choice' || (question.type === 'predict' && question.answerMode === 'choice')) {
    const correctIds = new Set(question.correctOptionIds ?? []);
    const labels = (question.options ?? [])
      .filter((o) => correctIds.has(o.id))
      .map((o) => `「${o.label}」`);
    if (labels.length > 0) {
      fallbackText = `正解の選択肢は ${labels.join('・')} です。`;
    }
  }

  return {
    level: 3,
    text: question.hints.level3 ?? fallbackText,
    highlights,
    arrows,
  };
}
