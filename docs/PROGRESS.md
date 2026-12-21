# Chess Quest 開発進捗

## Phase 1：共通基盤（完了）
- 独自 React + SVG 共通チェス盤、チェスルールラッパー、非破壊タイムライン、IndexedDB v1、ボードラボ、基礎テスト 23 件完了。

## Phase 2：インタラクティブ学習エンジン（完了）
- `flow` 混在順、Type A〜H 全問題形式エバリュエータ、IndexedDB v2（セッション・試行履歴）、独立 SRS 初期間隔スケジューラ、サンプル教材 5 本、モバイル集中 UI・縦バランス調整完了（`v0.2.10`）。

## Phase 3：Chess Academy（Stage 3A〜3D 完了・Stage 3E ユーザー実機確認待ち）

実装日: 2026-12-19（`v0.3.0`）

### 完了項目
- [x] **Stage 3A**：全体設計・7 ジャンルカリキュラムマップ・フォーク 11 レッスン構成・追加要件反映
- [x] **Stage 3B**：アカデミー基盤
  - カリキュラム v2（`Category -> Course -> LessonEntry[]`, v1 後方互換、Phase 4 オープニング子コース・白黒サイド・合流キー予約）
  - 5 段階難易度（`Lv.1〜5`＋6 要素）・安定スキルタグマスタ (`src/data/curriculum/skillTags.json`)・4 軸検証フラグ（`ruleVerified`, `engineVerified`, `aiReviewed`, `humanReviewed`）
  - IndexedDB `version(3)` 非破壊アップグレード（`masteryAssessments` 追加、バックアップ `v3` 対応＋`v1/v2` 互換）
  - 既存 `mastered` 習得記録保護・手動スキップの `mastered` / `mastery=100` 禁止
  - 軽量メタデータ境界（`LessonMetadata` / `loadLessonById`）
  - 階層 UI（アカデミートップ `/academy` → ジャンル `/academy/category/:categoryId` → コース `/academy/course/:courseId` → レッスン・確認テスト `/academy/lesson/:lessonId`、Phase 2 モバイル集中 UI 維持）
  - 習得確認テスト制御（全履歴未見優先抽出、不足時既出補完明示、途中再開維持、ヒント/解答/やり直し/スキップ禁止、不合格時の弱点レビュー自動登録）
  - 教材制作ガイドライン・テンプレート（`docs/curriculum/`）
- [x] **Stage 3C**：フォーク習得コース正式教材 11 レッスン制作（29 ステップ・12 デモ・73 問、黒番 22 問）
  - `tac-fork-basics`（v4 昇格、既存 3 問 ID 保持）〜 `tac-fork-mastery-test`（16 問プール・5 グループ・2×8 未見セット）
  - 既存 4 教材へメタデータ追記（`tac-multi-move-combo` の非手番チェック局面修正含む）
- [x] **Stage 3D**：品質検証
  - `lessonValidator.ts` 強化（前提循環参照・スキルタグ・プール整合・非手番キングチェック検出）
  - 開発用 `stockfish` v19.0.2 WASM 検証スクリプト（`npm run verify:stockfish`）整備・全 59 着手評価問題で要確認警告 0 件
  - 全 12 テストファイル・57 テスト合格、本番ビルド成功

### 停止地点
- **Stage 3E（ユーザー実機確認）**：全教材 `humanReviewed: false`。ユーザーの承認後に Stage 3F（他ジャンル展開）へ進む。

### Stage 3E フィードバック対応（2026-12-20 / `v0.3.1`）
- [x] `q-fm-att-4`（`Rxh4` 直接獲得があるのに `Re4+` を強制していた不備）の原因を特定し、検証スクリプト・バリデータ・教材方針を全面刷新
- [x] `scripts/verifyLessonsWithStockfish.mjs` を強化（depth 12 / MultiPV=5 / `searchmoves` 個別評価 / 直接駒取りショートカット検出 / 終盤飽和・同等別解検出 / `choose-reasonable` 悪手検出 / `sequence` 相手応手・2手目以降再帰検証 / 警告時 exit 1）
- [x] `lessonValidator.ts` を強化（`DISALLOWED_EXECUTE_TACTIC_IN_PRACTICAL` / `ASSESSMENT_DUPLICATE_COURSE_FEN` / `INVALID_INVALIDATION_VERSION`）
- [x] フォーク習得コース全 11 レッスン・73 問を再監査し、不備・偏り・重複・別解漏れ・悪手混入・不合理応手のある問題を修正・差し替え・別解追加（`questionVersion: 2, invalidatedBeforeVersion: 2` 付与）
- [x] 不適切問題に起因する誤答・不合格評価を履歴削除せずに `evaluationStatus: "invalidated"` として区別し、弱点スキルタグ・復習キュー・不当な習熟度低下を非破壊救済する `reconcileInvalidatedContentHistory()` を実装
- [x] `docs/curriculum/AUTHORING_GUIDE.md` に戦術強制禁止・強化検証ルール・データ保護手順を追記
- [x] 停止地点：**Stage 3E（再実機確認待ち）**。Stage 3F および Phase 4 へは未着手。

### Stage 3E 選択式UI・盤面非重ね修正（2026-12-20 / `v0.3.2`）
- [x] Type E（`multiple-choice`）・Type F（`predict` choice）の選択肢パネルと回答ボタンをチェス盤オーバーレイから盤面直下（PCは右カラム）の通常フローへ移動し、高さ自動調整・縦スクロール対応
- [x] 単一選択は丸型ラジオボタン（`role="radio"`）、複数選択は角丸四角チェックボックス（`role="checkbox"`）で視覚・アクセシビリティ区別を明確化
- [x] 選択式未回答時の重複案内（`board-guidance`）を省略し、確認テスト中案内バーも1行に整理
- [x] 途中再開通知を `absolute` フローティングからヘッダー直下の通常フロー通知バーへ変更し、全問題形式（Type A〜H）で任意ポップアップ・メニュー以外の盤面重ねを 0 件に統一
- [x] 360×800 / 390×844 / 430×932 / PC 1280×800 での実ブラウザ確認（全項目で重なり面積 0・横スクロール 0・コンソールエラー 0）完了
- [x] 停止地点：**Stage 3E（再実機確認待ち）**。Stage 3F および Phase 4 へは未着手。

### Stage 3F 初回実装・厳格検証・公開（2026-12-22 / `v0.4.0`）
- [x] Stage 3E 承認（`v0.3.2`）を受け、遅延読み込み基盤＋5コース（新規20レッスン＋既存 `tac-pin-basics` 修正＝21レッスン）を実装
- [x] **教材の遅延読み込み基盤**:
  - `scripts/generateLessonMetadata.mjs` により `src/data/curriculum/lessonMetadata.json`（35レッスン・本文/FEN/解説非含有）を自動生成し、`build` スクリプトへ組み込み
  - `src/data/lessonRepository.ts` を `import.meta.glob('./lessons/*.json')`（`eager: false`）へ移行し、メモリキャッシュ・並列統合・失敗時非キャッシュ・テスト用ローダーオーバーライドを実装
  - `LessonPage.tsx` に読み込み中（`lesson-loading`）・読み込み失敗＋再試行（`lesson-load-error`）UIを追加
  - 初期 JS バンドルを `v0.3.2` の **`945.26 kB / gzip 263.91 kB`**（15レッスン）から **`831.31 kB / gzip 234.36 kB`**（35レッスン、全個別チャンク `7.48〜21.69 kB`）へ **-113.95 kB (-12.1%) / gzip -29.55 kB (-11.2%)** 削減
- [x] **新規・改修5コース（計21レッスン・101問、既存 `course-tactics-fork` 11本・73問は無変更）**:
  - `course-tactics-fork-advanced`（5レッスン・23問, Lv.4〜5, `parentCourseId: "course-tactics-fork"`, 独立習得認定）
  - `course-tactics-pin`（`tac-pin-basics` v4改修含む5レッスン・22問, Lv.1〜4）
  - `course-tactics-skewer`（4レッスン・19問, Lv.2〜4）
  - `course-tactics-discovered`（4レッスン・19問, Lv.2〜4）
  - `course-tactics-mixed`（3レッスン・18問, Lv.3〜5, 全レッスン `hideThemeLabel: true`・戦術なし判断問題含む）
- [x] **検証スクリプト強化 & Stockfish 19 検証**:
  - `scripts/verifyLessonsWithStockfish.mjs` に複数 `--prefix` / `--all`・難易度連動探索深度（`Lv.4: d=13`、`Lv.5` または 3手以上 `sequence`: `d=14`）・`branchResults` 集計・手数統計を追加
  - 全 21 レッスンを Stockfish 19 厳格検証通過（警告 0 件、`engineVerified: true`、`humanReviewed: false` 維持）
- [x] **テスト拡充 & 実ブラウザ確認**:
  - `tests/lazyLessonLoading.test.tsx` 新設、`tests/academyCurriculum.test.ts`・`tests/lessonPlayer.test.tsx`・`tests/lessonValidation.test.ts` 拡充
  - 全 14 テストファイル / 66 テスト合格、本番ビルド成功
  - PC (1280×800) / モバイル (360×800, 390×844, 430×932) 実ブラウザ確認 Pass（横スクロール 0・盤面被覆 0・コンソールエラー 0・404 チャンクエラー 0）
- [x] 停止地点：**Stage 3F 初回実装のユーザー実機確認待ち**。残り戦術コースおよび Phase 4 へは未着手。

## 今後のロードマップ
- **Stage 3F**：ピン・スキュア・防御・戦略・エンドゲーム等への教材展開
- **Phase 4**：オープニング・定跡・トラップ・分岐ツリー・レパートリー
- **Phase 5**：問題演習（Lichess問題データ分割読込）・復習 UI（SRS 深化）
- **Phase 6**：Stockfish WASM（アプリ本体搭載・Web Worker）・COM対戦・Type G 動的応手接続
- **Phase 7**：局後検討・評価値グラフ・Chess.com 公開 API 連携
- **Phase 8**：スマホUI最終最適化・PWA・オフライン対応最終化
