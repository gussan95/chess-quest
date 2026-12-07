import type { EngineLine, EngineScore, IChessEngine } from '@/engine/stockfish/types';
import type { QuestionType } from '@/data/schemas';
import type { UciMove } from '@/engine/chessRules/types';

/**
 * 将来（Phase 6〜7）の Stockfish 連携に向けたアダプタ契約。
 * 未指定（null/undefined）時は完全にローカルルール・スクリプト応手で動作する。
 */
export interface ILessonEngineAdapter {
  readonly engine?: IChessEngine;
  evaluatePosition?(fen: string, depth?: number): Promise<{
    score: EngineScore;
    bestMove?: UciMove;
    lines: EngineLine[];
  } | null>;
  getOpponentMove?(fen: string, skillLevel?: number): Promise<UciMove | null>;
  evaluateRefutation?(fen: string, userMoveUci: UciMove): Promise<{
    replyUci: UciMove;
    explanation?: string;
  } | null>;
}

/**
 * 将来（Phase 9）の AI 個別指導向けアダプタ契約。
 * 維持費0円方針に基づき、未設定時は教材 JSON 内の解説テキストのみで完結する。
 */
export interface CoachFeedbackContext {
  lessonId: string;
  questionId: string;
  questionType: QuestionType;
  fen: string;
  userMoveUci?: UciMove;
  attemptCount: number;
  maxHintLevelUsed: 0 | 1 | 2 | 3;
  mistakeTags: string[];
}

export interface ILessonCoachAdapter {
  getPersonalizedFeedback?(context: CoachFeedbackContext): Promise<string | null>;
}
