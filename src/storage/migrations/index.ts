import { CURRENT_DB_SCHEMA_VERSION, type ChessQuestDB } from '../database/db';

/**
 * データベースの初回メタ情報を非破壊で記録する。
 * 既存の学習履歴・設定・棋譜を一切削除・リセットしない。
 */
export async function ensureDatabaseInitialized(database: ChessQuestDB): Promise<void> {
  await database.open();

  const now = new Date().toISOString();
  await database.transaction('rw', database.appMeta, async () => {
    const existingSchemaMeta = await database.appMeta.get('dbSchemaVersion');
    if (!existingSchemaMeta) {
      await database.appMeta.put({
        key: 'dbSchemaVersion',
        value: CURRENT_DB_SCHEMA_VERSION,
        updatedAt: now,
      });
    } else if (existingSchemaMeta.value !== CURRENT_DB_SCHEMA_VERSION) {
      await database.appMeta.put({
        key: 'dbSchemaVersion',
        value: CURRENT_DB_SCHEMA_VERSION,
        updatedAt: now,
      });
    }

    const existingCreated = await database.appMeta.get('createdAt');
    if (!existingCreated) {
      await database.appMeta.put({
        key: 'createdAt',
        value: now,
        updatedAt: now,
      });
    }

    await database.appMeta.put({
      key: 'lastOpenedAt',
      value: now,
      updatedAt: now,
    });
  });
}
