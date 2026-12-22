import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { RepertoireRecord } from '../database/types';

export interface UpsertRepertoireEntryInput {
  color: 'w' | 'b';
  positionKey: string;
  fen: string;
  recommendedMoves: string[];
  note?: string;
  isFavorite?: boolean;
  repertoireName?: string;
  openingId?: string;
  variationId?: string;
  targetLineUci?: string[];
}

export function buildRepertoireEntryId(
  color: 'w' | 'b',
  repertoireName: string,
  keyOrVariation: string,
): string {
  const safeName = repertoireName.trim().toLowerCase().replace(/\s+/g, '_') || 'default';
  return `${color}::${safeName}::${keyOrVariation}`;
}

export async function upsertRepertoireEntry(
  input: UpsertRepertoireEntryInput,
  database: ChessQuestDB = defaultDb,
): Promise<RepertoireRecord> {
  const repName = input.repertoireName?.trim() || (input.color === 'w' ? '白レパートリー' : '黒レパートリー');
  const entryId = buildRepertoireEntryId(
    input.color,
    repName,
    input.variationId ?? input.positionKey,
  );
  const existing = await database.repertoire.get(entryId);
  const record: RepertoireRecord = {
    entryId,
    color: input.color,
    positionKey: input.positionKey,
    fen: input.fen,
    recommendedMoves: input.recommendedMoves,
    note: input.note ?? existing?.note ?? '',
    isFavorite: input.isFavorite ?? existing?.isFavorite ?? true,
    repertoireName: repName,
    openingId: input.openingId ?? existing?.openingId,
    variationId: input.variationId ?? existing?.variationId,
    targetLineUci: input.targetLineUci ?? existing?.targetLineUci,
    updatedAt: new Date().toISOString(),
  };
  await database.repertoire.put(record);
  return record;
}

export async function removeRepertoireEntry(
  entryId: string,
  database: ChessQuestDB = defaultDb,
): Promise<void> {
  await database.repertoire.delete(entryId);
}

export async function listRepertoireEntries(
  color?: 'w' | 'b',
  database: ChessQuestDB = defaultDb,
): Promise<RepertoireRecord[]> {
  if (color) {
    return database.repertoire.where('color').equals(color).toArray();
  }
  return database.repertoire.toArray();
}

export async function listRepertoireNames(
  color?: 'w' | 'b',
  database: ChessQuestDB = defaultDb,
): Promise<string[]> {
  const entries = await listRepertoireEntries(color, database);
  const names = new Set<string>();
  for (const e of entries) {
    names.add(e.repertoireName || (e.color === 'w' ? '白レパートリー' : '黒レパートリー'));
  }
  return Array.from(names).sort();
}
