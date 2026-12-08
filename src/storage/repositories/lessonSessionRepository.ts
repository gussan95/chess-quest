import { type ChessQuestDB, db as defaultDb } from '../database/db';
import type { LessonSessionSnapshot } from '../database/types';

export interface SaveSessionResult {
  saved: boolean;
  reason?: 'already-closed' | 'stale-or-equal-revision' | 'older-session';
}

/**
 * 進行中レッスンスナップショットを競合防止付きで保存する。
 * - 同一 sessionId で closed 済み、または revision <= 既存 の場合は保存を破棄。
 * - 別 sessionId（別タブ／リセット後新セッション）の場合は startedAt/updatedAt が古い方を破棄。
 */
export async function saveLessonSession(
  snapshot: LessonSessionSnapshot,
  database: ChessQuestDB = defaultDb,
): Promise<SaveSessionResult> {
  return database.transaction('rw', database.lessonSessions, async () => {
    const existing = await database.lessonSessions.get(snapshot.lessonId);
    if (existing) {
      if (existing.sessionId === snapshot.sessionId) {
        if (existing.closed) {
          return { saved: false, reason: 'already-closed' };
        }
        if (snapshot.revision <= existing.revision) {
          return { saved: false, reason: 'stale-or-equal-revision' };
        }
      } else {
        if (snapshot.startedAt < existing.startedAt) {
          return { saved: false, reason: 'older-session' };
        }
        if (
          snapshot.startedAt === existing.startedAt &&
          snapshot.updatedAt <= existing.updatedAt
        ) {
          return { saved: false, reason: 'older-session' };
        }
      }
    }

    await database.lessonSessions.put(snapshot);
    return { saved: true };
  });
}

/**
 * セッションを完了・リセット済みとして終了マーク（トゥームストーン）を付ける。
 * 古い非同期保存が後から到着しても復活できなくする。
 */
export async function closeLessonSession(
  lessonId: string,
  sessionId: string,
  startedAt: string,
  database: ChessQuestDB = defaultDb,
): Promise<void> {
  const now = new Date().toISOString();
  await database.transaction('rw', database.lessonSessions, async () => {
    const existing = await database.lessonSessions.get(lessonId);
    if (existing && existing.sessionId !== sessionId && existing.startedAt > startedAt) {
      // 既に新しいセッションが別タブ等で開始されていれば上書きしない
      return;
    }

    const baseRevision =
      existing && existing.sessionId === sessionId ? existing.revision : 0;

    const tombstone: LessonSessionSnapshot = existing
      ? {
          ...existing,
          sessionId,
          revision: baseRevision + 1,
          closed: true,
          updatedAt: now,
        }
      : {
          lessonId,
          sessionId,
          revision: 1,
          closed: true,
          contentVersion: 1,
          currentIndex: 0,
          currentItemId: '',
          currentItemKind: 'step',
          currentFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
          moveHistory: [],
          stepDemoIndex: 0,
          stepRequiredCompleted: false,
          answerState: 'idle',
          attemptCount: 0,
          maxHintLevelUsed: 0,
          hintUsedCountInItem: 0,
          selectedSquares: [],
          selectedOptionIds: [],
          sequencePath: [],
          resolvedPracticeReplies: {},
          initialAutoMovePlayed: false,
          completedItemIds: [],
          itemResults: {},
          startedAt,
          updatedAt: now,
        };

    await database.lessonSessions.put(tombstone);
  });
}

export async function loadActiveLessonSession(
  lessonId: string,
  database: ChessQuestDB = defaultDb,
): Promise<LessonSessionSnapshot | null> {
  const rec = await database.lessonSessions.get(lessonId);
  if (!rec || rec.closed) return null;
  return rec;
}

export async function listActiveLessonSessions(
  database: ChessQuestDB = defaultDb,
): Promise<LessonSessionSnapshot[]> {
  const all = await database.lessonSessions.orderBy('updatedAt').reverse().toArray();
  return all.filter((s) => !s.closed);
}

/**
 * 指定レッスンの進行中セッションが存在すれば、即座に closed 済みへ閉じる。
 */
export async function forceCloseActiveLessonSession(
  lessonId: string,
  database: ChessQuestDB = defaultDb,
): Promise<void> {
  const active = await loadActiveLessonSession(lessonId, database);
  if (!active) return;
  await closeLessonSession(lessonId, active.sessionId, active.startedAt, database);
}

/**
 * 同一レッスンへの非同期保存を直列化し、古い保存による上書きや
 * 完了・リセット後の遅延保存によるセッション復活を防止するキュー。
 */
export class SessionPersistenceQueue {
  private readonly database: ChessQuestDB;
  private readonly pendingByLesson = new Map<string, LessonSessionSnapshot>();
  private readonly runningChainByLesson = new Map<string, Promise<void>>();
  private readonly closedSessions = new Set<string>();

  constructor(database: ChessQuestDB = defaultDb) {
    this.database = database;
  }

  private sessionKey(lessonId: string, sessionId: string): string {
    return `${lessonId}::${sessionId}`;
  }

  enqueueSave(snapshot: LessonSessionSnapshot): Promise<void> {
    if (this.closedSessions.has(this.sessionKey(snapshot.lessonId, snapshot.sessionId))) {
      return Promise.resolve();
    }

    const existingPending = this.pendingByLesson.get(snapshot.lessonId);
    if (
      !existingPending ||
      existingPending.sessionId !== snapshot.sessionId ||
      snapshot.revision > existingPending.revision
    ) {
      this.pendingByLesson.set(snapshot.lessonId, snapshot);
    }

    return this.scheduleFlush(snapshot.lessonId);
  }

  private scheduleFlush(lessonId: string): Promise<void> {
    const currentChain = this.runningChainByLesson.get(lessonId) ?? Promise.resolve();
    const nextChain = currentChain
      .catch(() => undefined)
      .then(async () => {
        const nextSnap = this.pendingByLesson.get(lessonId);
        if (!nextSnap) return;
        this.pendingByLesson.delete(lessonId);

        if (this.closedSessions.has(this.sessionKey(nextSnap.lessonId, nextSnap.sessionId))) {
          return;
        }
        await saveLessonSession(nextSnap, this.database);
      });

    this.runningChainByLesson.set(lessonId, nextChain);
    return nextChain;
  }

  async closeAndCancel(lessonId: string, sessionId: string, startedAt: string): Promise<void> {
    this.closedSessions.add(this.sessionKey(lessonId, sessionId));

    const pending = this.pendingByLesson.get(lessonId);
    if (pending && pending.sessionId === sessionId) {
      this.pendingByLesson.delete(lessonId);
    }

    const prevChain = this.runningChainByLesson.get(lessonId) ?? Promise.resolve();
    const closePromise = prevChain
      .catch(() => undefined)
      .then(() => closeLessonSession(lessonId, sessionId, startedAt, this.database));

    this.runningChainByLesson.set(lessonId, closePromise);
    await closePromise;
  }
}
