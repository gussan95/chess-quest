# Chess Quest 開発進捗

## Phase 1：共通基盤（完了）
- 独自 React + SVG 共通チェス盤、チェスルールラッパー、非破壊タイムライン、IndexedDB v1、ボードラボ、基礎テスト 23 件完了。

## Phase 2：インタラクティブ学習エンジン（完了）

実装日: 2026-12-08

### 実装済み項目
- [x] データスキーマ拡張（`flow` 混在順、ステップデモ手順・誘導着手、Type B 統一再帰ツリー、Type G スクリプト応手、誤答分類タグ `mistakeTags`）
- [x] 教材自動ローダー (`src/data/lessonRepository.ts`) & 自動検証器 (`lessonValidator.ts`, `npm run validate:lessons`)
- [x] Type A〜H 全問題形式エバリュエータ (`src/engine/lesson/evaluators/`)
  - Type G 簡易合法手フォールバック不使用・`byMoveHistory` > `byPositionKey` 優先・`random` 確定キャッシュ・`unsupported` 非誤答集計
- [x] レッスン再生エンジン (`lessonSession.ts`) & 将来拡張アダプタ契約 (`adapters.ts`)
- [x] IndexedDB `version(2)` 非破壊アップグレード（`lessonSessions`, `questionAttempts`, `questionHistory` 拡張）
  - 直列化保存キュー＆`revision`/`closed`/複数タブ競合防止
  - 20試行保存上限と総試行カウント整合、二重保存防止 (`attemptKey` / `historyKey`)
  - Phase 1 バックアップ（`v1`）と Phase 2 バックアップ（`v2`）の相互互換
- [x] 独立 SRS 初期間隔スケジューラ (`src/engine/srs/basicSrsScheduler.ts`)
- [x] 動作確認用サンプル教材 5 本（フォーク、ピン、イタリアンゲーム、複数手コンビネーション、複数正解局面）
- [x] 共通レッスンプレイヤー UI、チェスアカデミー一覧、ホーム画面途中再開導線、ボードラボ `?fen=` 連携

## 今後のロードマップ
- **Phase 3**：チェスアカデミー拡充（カリキュラム階層表示、理解度テストスキップ、初期20〜30レッスン収録）
- **Phase 4**：オープニング・定跡・トラップ・分岐ツリー・レパートリー
- **Phase 5**：問題演習（Lichess問題データ分割読込）・復習 UI（SRS 深化）
- **Phase 6**：Stockfish WASM（シングルスレッド Web Worker）・COM対戦・Type G 動的応手接続
- **Phase 7**：局後検討・評価値グラフ・Chess.com 公開 API 連携
- **Phase 8**：スマホUI最終最適化・PWA・オフライン対応・GitHub Pages 公開
