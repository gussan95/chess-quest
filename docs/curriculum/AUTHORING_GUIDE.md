# Chess Quest 教材制作ガイドライン

今後の全ジャンル展開（Stage 3F 以降）および AI 支援制作で共通使用する品質基準です。

## 1. 基本の学習サイクル（交互配置原則）

長い解説をまとめて表示してから問題を連続出題する構成を避け、知識を細かく分解し `flow` で交互に配置します。

```
新しい知識の解説 (step)
→ 盤面による実演 (demoMoves)
→ ユーザー自身による実践 (question)
→ 正解・不正解の理由 (feedback + explanation)
→ 次の知識の解説 (step)
→ 実践・応用問題 (question)
```

各問題の `explanation` には必要に応じて以下を記載します。

- なぜその手が有効なのか
- 相手はどのように対応できるのか
- なぜ別の候補手では成立しないのか
- どのような局面で同じ考え方を応用できるのか

## 2. 問題の目的（`questionPurpose`）

| 値 | 意味 | 正誤判定・エンジン検証の考え方 |
|---|---|---|
| `execute-tactic` | 指定戦術の実行 | 戦術が成立する着手・別解を網羅。明確な反証手がないことを確認 |
| `reproduce-opening` | 定跡手順の再現 | 必ずしもエンジン最善手である必要はなく、学習対象の定跡手を受理 |
| `find-best-move` | 最善手探索 | エンジン評価値上位と整合させ、同等の合理的手があれば別解登録 |
| `choose-reasonable` | 合理的手の選択 | 複数正解手を許容し、不当な誤答判定を避ける |
| `understand-threat` | 相手脅威の理解 | 危険配置や相手の次手狙いを正確に指摘させる |
| `judge-validity` | 成否・条件判断 | 偽戦術・成立条件の比較を問う（主に Type E） |

## 3. 教材の多様性

- 導入の単純局面だけでなく、全駒に近い実戦局面を含める。
- 白番だけでなく **黒番 (`orientation: "b"`)** の問題も十分に含める。
- 戦術が成立しない局面・防御すべき局面・狙うべきでない局面を混ぜる。
- 問題数を機械的に均等化せず、内容の薄い問題を量産しない。

## 4. 4軸検証ステータス（`verification`）

実施していない検証を絶対に `true` にしないでください。

- `ruleVerified`: `npm run validate:lessons` 通過（FEN・合法手・ID・循環参照・タグ）
- `engineVerified`: `npm run verify:stockfish` による Stockfish 19 検証通過（または警告解消済み）
- `aiReviewed`: 解説・教育効果・別解網羅の AI レビュー済み
- `humanReviewed`: ユーザー実機学習による確認・承認済み（承認前は `false`）

## 5. カリキュラム登録・追加手順

1. `docs/curriculum/lesson.template.json` を参考に `src/data/lessons/<lessonId>.json` を作成。
2. 新規スキルタグが必要な場合は `src/data/curriculum/skillTags.json` に安定 ID を追加。
3. `src/data/curriculum/curriculum.json` の対象コース `lessons` 配列に `{ "lessonId": "...", "status": "published" }` を登録。
4. `npm run validate:lessons` と `npm run verify:stockfish` を実行し、エラー・未解消警告をゼロにする。
5. `npm test` および `npm run build` を通過させる。
