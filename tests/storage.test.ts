import { describe, expect, it } from 'vitest';
import { createChessQuestDB } from '@/storage/database/db';
import { ensureDatabaseInitialized } from '@/storage/migrations';
import { exportAllData, importBackupData, validateBackupPayload } from '@/storage/backup/backupService';
import { saveGame, listGames } from '@/storage/repositories/gamesRepository';
import { getLessonProgress, upsertLessonProgress } from '@/storage/repositories/progressRepository';
import { getSettings, updateSettings } from '@/storage/repositories/settingsRepository';

describe('IndexedDB 永続化・マイグレーション・バックアップ', () => {
  it('設定・棋譜の保存と別インスタンス（再起動相当）での維持ができる', async () => {
    const dbName = `cq-test-persist-${Date.now()}`;
    const db1 = createChessQuestDB(dbName);
    await ensureDatabaseInitialized(db1);

    await updateSettings({ theme: 'light', showCoordinates: false }, db1);
    await saveGame(
      {
        source: 'local',
        title: '永続化テスト対局',
        pgn: '1. e4 e5',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      },
      db1,
    );
    db1.close();

    // 再オープン（リロード相当）
    const db2 = createChessQuestDB(dbName);
    await ensureDatabaseInitialized(db2);
    const settings = await getSettings(db2);
    const games = await listGames(db2);

    expect(settings.theme).toBe('light');
    expect(settings.showCoordinates).toBe(false);
    expect(games).toHaveLength(1);
    expect(games[0].title).toBe('永続化テスト対局');
    await db2.delete();
  });

  it('externalGameId による重複棋譜保存を防止できる', async () => {
    const db = createChessQuestDB(`cq-test-dedup-${Date.now()}`);
    await ensureDatabaseInitialized(db);

    const r1 = await saveGame(
      {
        source: 'chesscom',
        externalGameId: 'chesscom-12345',
        title: 'Game 1',
        pgn: '1. d4 d5',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      },
      db,
    );
    const r2 = await saveGame(
      {
        source: 'chesscom',
        externalGameId: 'chesscom-12345',
        title: 'Game 1 Duplicate',
        pgn: '1. d4 d5',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      },
      db,
    );

    expect(r1.deduplicated).toBe(false);
    expect(r2.deduplicated).toBe(true);
    expect(await listGames(db)).toHaveLength(1);
    await db.delete();
  });

  it('教材 contentVersion が更新されても既存学習履歴・習熟度をリセットしない', async () => {
    const db = createChessQuestDB(`cq-test-progress-${Date.now()}`);
    await ensureDatabaseInitialized(db);

    await upsertLessonProgress(
      {
        lessonId: 'tac-fork-basic',
        status: 'completed',
        studyCountDelta: 1,
        correctCountDelta: 3,
        mastery: 85,
        contentVersion: 1,
      },
      db,
    );

    // 教材内容が contentVersion: 2 に更新された後に再度学習しても履歴が積算・維持される
    await upsertLessonProgress(
      {
        lessonId: 'tac-fork-basic',
        studyCountDelta: 1,
        correctCountDelta: 1,
        contentVersion: 2,
      },
      db,
    );

    const rec = await getLessonProgress('tac-fork-basic', db);
    expect(rec).toBeDefined();
    expect(rec?.studyCount).toBe(2);
    expect(rec?.correctCount).toBe(4);
    expect(rec?.mastery).toBe(85);
    expect(rec?.lastContentVersion).toBe(2);
    await db.delete();
  });

  it('バックアップのエクスポート／インポートと、不正ファイル読み込み時の既存データ保護が機能する', async () => {
    const srcDb = createChessQuestDB(`cq-test-src-${Date.now()}`);
    const dstDb = createChessQuestDB(`cq-test-dst-${Date.now()}`);
    await ensureDatabaseInitialized(srcDb);
    await ensureDatabaseInitialized(dstDb);

    await saveGame(
      {
        source: 'local',
        title: 'エクスポート元棋譜',
        pgn: '1. c4 e5',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      },
      srcDb,
    );

    const exportedJson = await exportAllData(srcDb);
    expect(validateBackupPayload(exportedJson).ok).toBe(true);

    // ターゲット DB に既存データを入れておく
    await saveGame(
      {
        source: 'local',
        title: '既存の大切な棋譜',
        pgn: '1. e4 c5',
        initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      },
      dstDb,
    );

    // 1. 不正バックアップのインポート試行 → 失敗し既存データが破壊されないこと
    const badRes = await importBackupData('{"app":"wrong-app","tables":{}}', 'replace', dstDb);
    expect(badRes.ok).toBe(false);
    const gamesAfterBad = await listGames(dstDb);
    expect(gamesAfterBad).toHaveLength(1);
    expect(gamesAfterBad[0].title).toBe('既存の大切な棋譜');

    // 2. 正常バックアップの merge インポート → 既存と新規の両方が残る
    const mergeRes = await importBackupData(exportedJson, 'merge', dstDb);
    expect(mergeRes.ok).toBe(true);
    const gamesAfterMerge = await listGames(dstDb);
    expect(gamesAfterMerge).toHaveLength(2);

    await srcDb.delete();
    await dstDb.delete();
  });
});
