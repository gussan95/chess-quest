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
