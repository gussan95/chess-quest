import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeNextKnowledgeProgress } from '@/engine/srs/knowledgeSrsService';
import { ChessQuestDB } from '@/storage/database/db';
import { exportAllData, importBackupData } from '@/storage/backup/backupService';
import {
  getKnowledgeProgress,
  recordKnowledgeAttempt,
} from '@/storage/repositories/knowledgeProgressRepository';

describe('KnowledgeProgress SRS・デバウンス・IDB v4 / バックアップ互換', () => {
  let testDb: ChessQuestDB;

  beforeEach(async () => {
    testDb = new ChessQuestDB(`chess-quest-ktest-${Math.random().toString(36).slice(2)}`);
    await testDb.open();
  });

  it('初回正解から 6 時間以内の連続正解は間隔を水増しせずデバウンス保護する', () => {
    const t0 = new Date('2026-12-22T10:00:00.000Z');
    const first = computeNextKnowledgeProgress({
      knowledgeId: 'k-opn-pos-it-3bc4',
      knowledgeType: 'opening-position',
      existing: null,
      isFirstAttemptCorrect: true,
      hintUsedCount: 0,
      now: t0,
    });
    expect(first.debounced).toBe(false);
    expect(first.record.reviewCount).toBe(1);
    const stabilityAfterFirst = first.record.stability;

    // 2時間後の連続正解 -> デバウンス保護
    const t2h = new Date('2026-12-22T12:00:00.000Z');
    const second = computeNextKnowledgeProgress({
      knowledgeId: 'k-opn-pos-it-3bc4',
      knowledgeType: 'opening-position',
      existing: first.record,
      isFirstAttemptCorrect: true,
      hintUsedCount: 0,
      now: t2h,
    });
    expect(second.debounced).toBe(true);
    expect(second.record.reviewCount).toBe(1);
    expect(second.record.stability).toBe(stabilityAfterFirst);

    // 24時間後の正解 -> 間隔・安定性が増加
    const t24h = new Date('2026-12-23T10:00:00.000Z');
    const third = computeNextKnowledgeProgress({
      knowledgeId: 'k-opn-pos-it-3bc4',
      knowledgeType: 'opening-position',
      existing: second.record,
      isFirstAttemptCorrect: true,
      hintUsedCount: 0,
      now: t24h,
    });
    expect(third.debounced).toBe(false);
    expect(third.record.reviewCount).toBe(2);
    expect(third.record.stability).toBeGreaterThan(stabilityAfterFirst);
  });

  it('誤答時は 6 時間以内でもデバウンスせず即座に復習状態へリセットする', () => {
    const t0 = new Date('2026-12-22T10:00:00.000Z');
    const first = computeNextKnowledgeProgress({
      knowledgeId: 'k-tac-calc-demo',
      knowledgeType: 'tactic-pattern',
      existing: null,
      isFirstAttemptCorrect: true,
      hintUsedCount: 0,
      now: t0,
    });

    const t1h = new Date('2026-12-22T11:00:00.000Z');
    const miss = computeNextKnowledgeProgress({
      knowledgeId: 'k-tac-calc-demo',
      knowledgeType: 'tactic-pattern',
      existing: first.record,
      isFirstAttemptCorrect: false,
      hintUsedCount: 0,
      now: t1h,
    });
    expect(miss.debounced).toBe(false);
    expect(miss.record.learningState).toBe('learning');
    expect(miss.record.lapseCount).toBe(1);
    expect(miss.record.stability).toBeLessThan(first.record.stability);
  });

  it('recordKnowledgeAttempt と バックアップ v3→v4 / v4 往復互換が機能する', async () => {
    await recordKnowledgeAttempt(
      {
        knowledgeId: 'k-trap-def-fl',
        isFirstAttemptCorrect: true,
        hintUsedCount: 0,
        now: new Date('2026-12-22T10:00:00.000Z'),
      },
      testDb,
    );

    const saved = await getKnowledgeProgress('k-trap-def-fl', testDb);
    expect(saved?.knowledgeType).toBe('trap-defense');
    expect(saved?.reviewCount).toBe(1);

    const exportedJson = await exportAllData(testDb);
    const exported = JSON.parse(exportedJson);
    expect(exported.backupFormatVersion).toBe(4);
    expect(exported.tables.knowledgeProgress).toHaveLength(1);

    // v3 形式（knowledgeProgress フィールド無し）でもエラーなくインポートできる
    const v3Json = JSON.stringify({
      ...exported,
      backupFormatVersion: 3,
      tables: {
        ...exported.tables,
        knowledgeProgress: undefined,
      },
    });
    const db2 = new ChessQuestDB(`chess-quest-ktest-imp-${Math.random().toString(36).slice(2)}`);
    await db2.open();
    const resV3 = await importBackupData(v3Json, 'replace', db2);
    expect(resV3.ok).toBe(true);

    // v4 形式のインポートで knowledgeProgress が復元される
    const resV4 = await importBackupData(exportedJson, 'replace', db2);
    expect(resV4.ok).toBe(true);
    const restored = await getKnowledgeProgress('k-trap-def-fl', db2);
    expect(restored?.knowledgeId).toBe('k-trap-def-fl');
    await db2.close();
  });
});
