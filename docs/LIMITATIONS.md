# 既知の制限事項・仕様上の注意点 (Phase 3 Stage 3D 時点)

## 1. Phase 1〜2 からの継続事項
- **PGN 読み込みの未対応形式**：分岐括弧 `(...)`、コメント `{...}` / `;`、注釈記号 `$n` には未対応（検出時は警告を表示してメインラインを読み込みます）。
- **FIDE デッドポジション判定**：`chess.js` の `isInsufficientMaterial()` に準拠しており、完全閉塞ポーン局面等の特殊デッドポジションは自動引き分けになりません。
- **Type G（実践型問題）の相手応手・評価条件**：Phase 6 のアプリ本体 Stockfish WASM 導入前は、教材内の `scriptConfig`（`byMoveHistory` / `byPositionKey`）で定義された応手のみを再生し、未定義展開は `unsupported`（誤答非集計）となります。
- **試行履歴 (`questionAttempts`) の保存上限**：1 セッション 1 問題あたり最大 20 試行まで詳細試行レコードを保存します（総試行回数は `questionHistory.attemptCount` に正確に計上）。

## 2. Phase 3 Stage 3D 時点の制限事項
- **人間レビュー (`humanReviewed`)**：Stage 3E のユーザー実機確認前のため、全 15 教材で `humanReviewed: false` としています。
- **開発用 Stockfish 検証の適用範囲**：`npm run verify:stockfish`（`devDependencies` の Stockfish 19 lite-single WASM, depth 10 MultiPV=3）はフォーク正式教材 11 本の着手評価問題 59 問に対して実施済みです。選択式問題（Type E）・自由研究・既存サンプル 4 本は現時点で `engineVerified: false` としています。
- **教材読み込み方式**：一覧 UI は軽量メタデータ（`LessonMetadata`）境界を経由していますが、裏側の読み込みは現在 `import.meta.glob('./lessons/*.json', { eager: true })`（15 教材）です。数百レッスン規模へ拡大する際は `loadLessonById` を動的 `import()` へ切り替える設計です。
- **他ジャンル教材**：基礎知識・防御・エンドゲーム・実戦思考および戦術/戦略/オープニングの未制作レッスンは `coming_soon`（準備中）として表示し、進捗率の分母には含めていません（Stage 3F 以降で展開）。
- **Type B 複数手問題の相手応手分岐**：現在のフォーク教材の 2 手誘導問題では主応手 1 本をスクリプト再生しています。実戦での別応手分岐（例: キングを逃げずに別駒で受ける変化）の網羅は Stage 3E フィードバックに応じて拡充予定です。
