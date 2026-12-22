# 既知の制限事項・仕様上の注意点 (Phase 3 Stage 3D 時点)

## 1. Phase 1〜2 からの継続事項
- **PGN 読み込みの未対応形式**：分岐括弧 `(...)`、コメント `{...}` / `;`、注釈記号 `$n` には未対応（検出時は警告を表示してメインラインを読み込みます）。
- **FIDE デッドポジション判定**：`chess.js` の `isInsufficientMaterial()` に準拠しており、完全閉塞ポーン局面等の特殊デッドポジションは自動引き分けになりません。
- **Type G（実践型問題）の相手応手・評価条件**：Phase 6 のアプリ本体 Stockfish WASM 導入前は、教材内の `scriptConfig`（`byMoveHistory` / `byPositionKey`）で定義された応手のみを再生し、未定義展開は `unsupported`（誤答非集計）となります。
- **試行履歴 (`questionAttempts`) の保存上限**：1 セッション 1 問題あたり最大 20 試行まで詳細試行レコードを保存します（総試行回数は `questionHistory.attemptCount` に正確に計上）。

## 2. Phase 3 Stage 3F 初回実装時点（`v0.4.0`）の制限事項
- **人間レビュー (`humanReviewed`)**：Stage 3F のユーザー実機確認前のため、全 35 教材で `humanReviewed: false` としています。
- **開発用 Stockfish 検証の適用範囲**：強化版 `scripts/verifyLessonsWithStockfish.mjs`（`devDependencies` の Stockfish 19 lite-single WASM、難易度連動 `d=12〜14` / MultiPV=5＋直接駒取り・終盤飽和・相手応手・複数応手分岐・2手目以降再帰検証）は、フォーク基礎 11 本（既存無変更）および Stage 3F 新規・改修 21 本（計 32 本）の着手評価問題で検証しています。選択式問題（Type E）・予測選択（Type F choice）・既存サンプル 3 本（`opn-italian-intro`, `str-multi-solution-choices`, `tac-multi-move-combo`）は引き続き `engineVerified: false` としています。
- **旧版問題の無効評価区分**：`tac-pin-basics` の `q-pin-ex3-bishop` は `contentVersion: 4`, `questionVersion: 2`, `invalidatedBeforeVersion: 2` へ更新済みです。旧版の誤答・不合格確認テストは、アプリ起動時の `reconcileInvalidatedContentHistory()` で履歴を保持したまま `evaluationStatus: "invalidated"` として区別し、弱点・復習キュー・既出判定から除外します（合格済み認定 `passed: true` は維持）。
- **教材読み込み方式**：`src/data/lessonRepository.ts` は `import.meta.glob('./lessons/*.json')`（`eager: false`）による動的チャンク遅延読み込みへ移行済みです（全 35 レッスン個別チャンク化、`lessonMetadata.json` のみ同期読み込み）。オフライン初回アクセス時は Service Worker キャッシュ前の未取得レッスンチャンクで通信が必要になります。
- **他ジャンル・残り戦術コース教材**：守備駒除去・ディフレクション・誘導・オーバーロード・インターフェアランス・中間手・犠牲・トラッピング・メイトパターン・基礎知識・防御・エンドゲーム・実戦思考・オープニング体系・戦略の各未制作コースは `coming_soon`（準備中）として表示し、進捗率の分母には含めていません（今回の Stage 3F 初回確認後に展開判断）。
- **初期バンドル警告**：Vite ビルド時のチャンクサイズ警告（`index-*.js` が `831.31 kB`）は、主に React / Dexie / lucide-react / 共通学習エンジン由来であり、全教材 JSON は完全に個別チャンクへ分離済みです。今後の最適化候補としてベンダーチャンク分割（`manualChunks`）が残っています。

## 3. Phase 3R / Phase 4A〜4C / Stage 5 準備時点（`v0.5.0`）の制限事項
- **人間レビュー (`humanReviewed`)**：全 45 レッスン・1 オープニング・5 トラップにおいて `humanReviewed: false` としています（AI 生成解説・検証済みデータのため、実機確認・教育的レビュー待ち）。
- **オープニング収録範囲**：今回はイタリアン・ゲーム体系（ECO C50–C57、6 レッスン・6 バリエーション・5 トラップ）のみ収録しています。エヴァンズ・ギャンビット詳細教材および他オープニング（シシリアン・ロペス等）は未実装です。
- **トラップ・オープニングのエンジン検証範囲**：`opn-italian.json` および `src/data/traps/*.json` の 5 本は `chess.js` による全手順合法性・`positionKey` 整合検証済みですが、個別のエンジン評価値（`evalCpWhite`）は未計測のため `engineValidated: false` を維持しています。イタリアンゲーム 6 レッスンの着手問題・`tac-calc-*` 4 レッスン・`tac-fork-mastery-test` は Stockfish 19 CLI スクリプトで検証済み（`docs/curriculum/phase4-stockfish-report.json`）。
- **Lichess 問題データの出典表記**：`course-tactics-calculation` の 24 問は Lichess Open Puzzle Database（ライセンス: **CC0 1.0 Universal**）から抽出しています。法的帰属義務はありませんが、透明性のため各問に `PuzzleId` / `GameUrl` を記録しています。
- **Stage 5 SRS 準備の範囲**：`knowledgeProgress` テーブル（IDB v4）、バックアップ v4（v1/v2/v3 互換）、6 時間以内連続正解デバウンス保護のみ実装済みです。FSRS アルゴリズム本体の導入・全ジャンル横断の共通復習 UI・復習期限ダッシュボードは Phase 5 本格実装の対象です。
- **モバイル下部ナビゲーション**：既存テスト互換維持のため下部ナビは 4 項目（ホーム / 学習 / ボードラボ / 設定・記録）のままです。`/openings` と `/traps` へはモバイルのハンバーガーメニューまたはホーム／PC サイドバーから遷移できます。
- **初期バンドルサイズ**：`v0.5.0` の初期 JS は `904.67 kB / gzip 250.84 kB`（`v0.4.0`: `831.31 kB / gzip 234.36 kB`、差分 `+73.36 kB / gzip +16.48 kB`）。全 45 レッスン・`opn-italian.json`（36.01 kB）・トラップ 5 本（各 4.06〜4.36 kB）は個別動的チャンクに分離済みです。

## 4. 教材重複整理・習得確認改善時点（`v0.5.1`）の制限事項
- **確認テストの未見問題不足**: 既存の確認テスト 7 本のうち、`tac-fork-adv-mastery` など複数テストには通常教材と同型・同一骨格の問題が含まれています。v0.5.1 の厳格基準（同一テスト内同型重複禁止・コース横断既出判定）では、それらを水増し認定せず **`review-check`（復習確認・正式習得認定対象外）** として出題します。正式な応用認定用の独立新規問題プール拡充は今後の課題です。
- **有効問題 0 問になった通常レッスン**: `tac-mixed-intermediate` は全 6 問が既存コースとの重複（`archived: 1`, `review-only: 5`）であったため、現在は解説ステップのみで完走する状態です（新規問題の追加は v0.5.1 スコープ外のため実施せず）。
- **`review-only` 問題の反復 UI**: 20 問の `review-only` 問題はデータを保持し、Phase 5 の SRS 反復学習で利用できる状態です（専用反復画面は今回未実装）。
- **人間レビュー (`humanReviewed`)**: 引き続き全教材 `humanReviewed: false` です。
