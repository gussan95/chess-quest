import type {
  DuplicateClassification,
  Question,
  QuestionUsageClassification,
} from '@/data/schemas';

export type QuestionPurposeGroup = 'action' | 'concept' | 'predict' | 'study';

export interface QuestionStructuralSignature {
  questionId: string;
  patternId: string | null;
  canonicalQuestionId: string;
  boardKey: string;
  nonPawnBoardKey: string;
  moveSig: string | null;
  purposeGroup: QuestionPurposeGroup;
  duplicateClassification: DuplicateClassification | null;
}

function flipBoard(boardStr: string): string {
  return boardStr
    .split('/')
    .reverse()
    .map((rank) =>
      rank
        .split('')
        .map((c) =>
          c >= 'a' && c <= 'z'
            ? c.toUpperCase()
            : c >= 'A' && c <= 'Z'
              ? c.toLowerCase()
              : c,
        )
        .join(''),
    )
    .join('/');
}

function mirrorHorizontal(boardStr: string): string {
  return boardStr
    .split('/')
    .map((rank) => rank.split('').reverse().join(''))
    .join('/');
}

/**
 * 盤面配置を通常・白黒反転・左右ミラー・反転ミラーの最小文字列表現へ正規化する。
 */
export function canonicalBoardKey(fen: string): string {
  const board = fen.trim().split(/\s+/)[0] ?? '';
  const variants = [
    board,
    flipBoard(board),
    mirrorHorizontal(board),
    flipBoard(mirrorHorizontal(board)),
  ];
  return variants.sort()[0];
}

/**
 * 無関係なポーン差分を吸収するため、ポーンを除いた駒配置の対称正規化キーを生成する。
 */
export function nonPawnCanonicalBoardKey(fen: string): string {
  const rawBoard = (fen.trim().split(/\s+/)[0] ?? '').replace(/[pP]/g, '1');
  const collapsed = rawBoard
    .split('/')
    .map((rank) => {
      let out = '';
      let empties = 0;
      for (const ch of rank) {
        if (ch >= '1' && ch <= '8') {
          empties += Number(ch);
        } else {
          if (empties > 0) {
            out += String(empties);
            empties = 0;
          }
          out += ch;
        }
      }
      if (empties > 0) out += String(empties);
      return out;
    })
    .join('/');
  const variants = [
    collapsed,
    flipBoard(collapsed),
    mirrorHorizontal(collapsed),
    flipBoard(mirrorHorizontal(collapsed)),
  ];
  return variants.sort()[0];
}

function flipMoveUci(uci: string): string {
  if (!uci || uci.length < 4) return uci;
  const flipRank = (ch: string) => String(9 - Number(ch));
  return `${uci[0]}${flipRank(uci[1])}${uci[2]}${flipRank(uci[3])}${uci.slice(4)}`;
}

function mirrorMoveUci(uci: string): string {
  if (!uci || uci.length < 4) return uci;
  const files = 'abcdefgh';
  const mirrorFile = (ch: string) => {
    const idx = files.indexOf(ch);
    return idx >= 0 ? files[7 - idx] : ch;
  };
  return `${mirrorFile(uci[0])}${uci[1]}${mirrorFile(uci[2])}${uci[3]}${uci.slice(4)}`;
}

function extractMainLineMoves(q: Question): { kind: string; moves: string[] } {
  if (q.type === 'sequence') {
    const seq: string[] = [];
    let cur = q.solutionLines;
    while (cur && cur[0]) {
      seq.push(cur[0].move);
      const rep = cur[0].replies?.[0];
      if (rep) {
        seq.push(rep.move);
        cur = rep.next;
      } else {
        break;
      }
    }
    return { kind: 'seq', moves: seq };
  }
  if (q.type === 'single-move') {
    return { kind: 'sm', moves: [...q.acceptedMoves].sort() };
  }
  if (q.type === 'predict' && q.answerMode === 'move' && q.acceptedMoves?.length) {
    return { kind: 'pm', moves: [...q.acceptedMoves].sort() };
  }
  return { kind: q.type, moves: [] };
}

/**
 * 正解手順を対称変換（白黒反転・左右ミラー・反転ミラー）で正規化したシグネチャ。
 */
export function canonicalMoveSignature(q: Question): string | null {
  const { kind, moves } = extractMainLineMoves(q);
  if (moves.length === 0) return null;
  const variants = [
    moves.join('>'),
    moves.map(flipMoveUci).join('>'),
    moves.map(mirrorMoveUci).join('>'),
    moves.map((m) => mirrorMoveUci(flipMoveUci(m))).join('>'),
  ];
  return `${kind}:${variants.sort()[0]}`;
}

export function getQuestionPurposeGroup(
  q: Pick<Question, 'type' | 'questionPurpose'>,
): QuestionPurposeGroup {
  if (q.type === 'free-study') return 'study';
  if (q.type === 'multiple-choice' || q.type === 'select-square' || q.type === 'select-piece') {
    return 'concept';
  }
  if (q.type === 'predict') return 'predict';
  return 'action';
}

export function getEffectiveUsageClassifications(
  q: Pick<Question, 'usageClassification'>,
  lessonKind: 'standard' | 'mastery_assessment' = 'standard',
): QuestionUsageClassification[] {
  if (q.usageClassification && q.usageClassification.length > 0) {
    return q.usageClassification;
  }
  return lessonKind === 'mastery_assessment' ? ['assessment'] : ['primary'];
}

export function isQuestionArchived(
  q: Pick<Question, 'usageClassification'>,
  lessonKind: 'standard' | 'mastery_assessment' = 'standard',
): boolean {
  return getEffectiveUsageClassifications(q, lessonKind).includes('archived');
}

export function isQuestionReviewOnly(
  q: Pick<Question, 'usageClassification'>,
  lessonKind: 'standard' | 'mastery_assessment' = 'standard',
): boolean {
  const usage = getEffectiveUsageClassifications(q, lessonKind);
  return usage.includes('review-only') && !usage.includes('primary') && !usage.includes('archived');
}

export function isQuestionActiveForStandardLearning(
  q: Pick<Question, 'usageClassification'>,
): boolean {
  const usage = getEffectiveUsageClassifications(q, 'standard');
  return usage.includes('primary') && !usage.includes('archived');
}

export function isQuestionEligibleForAssessment(
  q: Pick<Question, 'usageClassification'>,
): boolean {
  const usage = getEffectiveUsageClassifications(q, 'mastery_assessment');
  return usage.includes('assessment') && !usage.includes('archived');
}

export function getQuestionStructuralSignature(q: Question): QuestionStructuralSignature {
  return {
    questionId: q.questionId,
    patternId: q.patternId ?? null,
    canonicalQuestionId: q.canonicalQuestionId ?? q.questionId,
    boardKey: canonicalBoardKey(q.fen),
    nonPawnBoardKey: nonPawnCanonicalBoardKey(q.fen),
    moveSig: canonicalMoveSignature(q),
    purposeGroup: getQuestionPurposeGroup(q),
    duplicateClassification: q.duplicateClassification ?? null,
  };
}
