import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { GameRecord, GameSource } from '../database/types';

export interface SaveGameInput {
  gameId?: string;
  source: GameSource;
  externalGameId?: string | null;
  title: string;
  pgn: string;
  initialFen: string;
  whiteName?: string;
  blackName?: string;
  result?: string;
  playedAt?: string;
}

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveGame(
  input: SaveGameInput,
  database: ChessQuestDB = defaultDb,
): Promise<{ game: GameRecord; deduplicated: boolean }> {
  const now = new Date().toISOString();

  if (input.externalGameId) {
    const existingExternal = await database.games
      .where('externalGameId')
      .equals(input.externalGameId)
      .first();
    if (existingExternal) {
      return { game: existingExternal, deduplicated: true };
    }
  }

  const gameId = input.gameId ?? createUuid();
  const existing = await database.games.get(gameId);

  const record: GameRecord = {
    gameId,
    source: input.source,
    externalGameId: input.externalGameId ?? null,
    title: input.title.trim() || '無題の棋譜',
    pgn: input.pgn,
    initialFen: input.initialFen,
    whiteName: input.whiteName ?? 'White',
    blackName: input.blackName ?? 'Black',
    result: input.result ?? '*',
    playedAt: input.playedAt ?? existing?.playedAt ?? now,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  await database.games.put(record);
  return { game: record, deduplicated: false };
}

export async function listGames(database: ChessQuestDB = defaultDb): Promise<GameRecord[]> {
  return database.games.orderBy('playedAt').reverse().toArray();
}

export async function getGameById(
  gameId: string,
  database: ChessQuestDB = defaultDb,
): Promise<GameRecord | undefined> {
  return database.games.get(gameId);
}

export async function deleteGame(
  gameId: string,
  database: ChessQuestDB = defaultDb,
): Promise<void> {
  await database.games.delete(gameId);
}
