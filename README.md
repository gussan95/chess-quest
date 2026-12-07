# Chess Quest

実際にチェスの駒を操作しながら、チェスの知識・戦術・戦略を体系的に習得する体験型チェス学習アプリ（Webアプリ / 維持費0円構成）。

## 開発進捗

- **Phase 1：共通基盤（完了）**
  - 独自 React + SVG 共通チェス盤、チェスルールエンジン、非破壊棋譜タイムライン、IndexedDB 基盤、ボードラボ検証画面
- **Phase 2：インタラクティブ学習エンジン（完了）**
  - 教材データ JSON と完全分離されたレッスン再生エンジン (`src/engine/lesson/`)
  - Type A〜H 全問題形式の統一評価・段階ヒント（Level 1〜3）・回答後解説・再挑戦・スキップ
  - 統一再帰ツリーによる複数正解手・複数正解手順・相手複数応手分岐のサポート
  - 問題途中からの完全再開 (`lessonSessions` + 直列化保存キュー + `revision`/`closed` 競合防止)
  - 問題確定集計 (`questionHistory`) と試行単位の誤答履歴 (`questionAttempts`) の分離記録
  - IndexedDB `version(2)` 非破壊マイグレーション＆Phase 1/2 バックアップ互換
  - 適応型 SRS 初期間隔スケジューラ基盤 (`src/engine/srs/`)
  - 動作確認用サンプル教材 5 本収録・教材自動検証 (`npm run validate:lessons`)

詳細は [docs/PROGRESS.md](docs/PROGRESS.md) および [docs/LIMITATIONS.md](docs/LIMITATIONS.md) を参照してください。

## 公開アプリ (PWA / GitHub Pages) & アプリ内更新

- **公開 URL**: `https://gussan95.github.io/chess-quest/`
- **PWA インストール**: Android Chrome / iOS Safari / PC Chrome・Edge から「ホーム画面に追加」または「アプリをインストール」でネイティブアプリのように利用できます。
- **GitHub でのアプリ内更新**:
  1. `main` ブランチへ変更を push すると、GitHub Actions（`.github/workflows/deploy.yml`）がテスト・ビルドを自動実行し GitHub Pages へ公開します。
  2. インストール済みアプリを起動すると `version.json` および Service Worker が更新を自動検知し、画面上部に更新バナーが表示されます（「記録・設定」画面の「アップデートを確認」ボタンから手動確認も可能）。
  3. 「今すぐ更新」を押すと IndexedDB 内の学習履歴・途中セッション・棋譜を保持したままアプリが最新版に切り替わります。

## 起動方法

```bash
npm install
npm run dev
```

ブラウザで表示されたローカル URL（例: `http://localhost:5173/`）を開きます。

## テスト・教材検証・ビルド

```bash
# 教材データの自動検証 (Schema / FEN / 合法手 / 参照整合性)
npm run validate:lessons

# 全自動テスト実行 (Vitest)
npm test

# 型チェックと本番ビルド
npm run build
```
