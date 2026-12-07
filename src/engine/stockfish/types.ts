import type { Color, UciMove } from '../chessRules/types';

/**
 * 将来（Phase 6〜7）の Stockfish WASM 連携を見据えたエンジンインターフェース定義。
 * Phase 1 では型契約のみを定義し、実装・ワーカーは生成しない。
 */
export type EngineScore =
  | { type: 'cp'; value: number }
  | { type: 'mate'; value: number };

export interface EngineLine {
  multipv: number;
  depth: number;
  score: EngineScore;
  /** 手番側視点（または白視点へ正規化済み）の評価値 */
  perspective: Color;
  pv: UciMove[];
}

export interface EngineEvaluateOptions {
  fen: string;
  depth?: number;
  movetimeMs?: number;
  multipv?: number;
  skillLevel?: number;
  signal?: AbortSignal;
}

export interface IChessEngine {
  init(): Promise<void>;
  evaluate(options: EngineEvaluateOptions): Promise<EngineLine[]>;
  stop(): void;
  dispose(): void;
}
