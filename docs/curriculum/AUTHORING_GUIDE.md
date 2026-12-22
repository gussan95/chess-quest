# Chess Quest 教材制作ガイドライン

今後の全ジャンル展開（Stage 3F 以降：ピン、スキュア、オープニング、戦略、エンドゲーム等）および AI 支援制作で共通使用する品質基準です。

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

## 2. 問題の目的（`questionPurpose`）と戦術強制の禁止

| 値 | 意味 | 正誤判定・エンジン検証の考え方 |
|---|---|---|
| `execute-tactic` | 指定戦術の実行 | **基礎練習・実演限定**。戦術が成立する着手・別解を網羅し、より単純な直接駒獲得がないことを確認 |
| `reproduce-opening` | 定跡手順の再現 | 必ずしもエンジン最善手である必要はなく、学習対象の定跡手を受理 |
| `find-best-move` | 最善手探索 | エンジン評価値上位と整合させ、同等の合理的手があれば別解登録。**実戦判断・確認テストでは原則こちらを使用** |
| `choose-reasonable` | 合理的手の選択 | 複数正解手を許容し、不当な誤答判定を避ける。**悪手を混入させない** |
| `understand-threat` | 相手脅威の理解 | 危険配置や相手の次手狙いを正確に指摘させる |
| `judge-validity` | 成否・条件判断 | 偽戦術・成立条件の比較を問う（主に Type E） |

### 実戦判断・習得確認テストの絶対原則（Stage 3E 教訓）

戦術を使用すること自体を目的とした問題を、実戦判断問題（`stepPhase: "practical"`）や習得確認テスト（`lessonKind: "mastery_assessment"`）に使用してはいけません。**合理的な判断の結果として、学習対象の戦術が選択される局面**を制作してください。

以下の問題パターンは全ジャンルで禁止です。

1. **直接駒を獲得できるのに、不要な戦術を強制する**（例：ビショップを直接タダ取りできる `Rxh4` を不正解とし、`Re4+` のフォークを正解強制する）。
2. **より簡単で安全な手段があるのに、複雑な手順を要求する**。
3. **相手が不合理な応手を選択することで戦術が成立する**（`IRRATIONAL_OPPONENT_REPLY`：相手最善応手との差が 120cp を超える分岐）。
4. **学習対象の戦術を使用しないという合理的な判断を不正解とする**。
5. **問題文と正解判定の基準が一致していない**（例：「一気に優位を確定させる一手」と聞きながら特定戦術を強制する）。

- ※ただし、特定の戦術の仕組みを理解するための実演（`demoMoves`）や、戦術を明示的に指定した基礎練習（`lessonKind: "standard"` かつ `questionPurpose: "execute-tactic"`・`stepPhase: "guided"`）については、単純化した局面を使用して構いません。
- `lessonValidator.ts` は `mastery_assessment` / `stepPhase: "practical"` / `stepPhase: "mastery"` での `execute-tactic` 使用を `DISALLOWED_EXECUTE_TACTIC_IN_PRACTICAL` エラーとして自動拒否します。
- 同一コース内で確認テストと通常レッスンの FEN が重複している場合も `ASSESSMENT_DUPLICATE_COURSE_FEN` エラーとして自動拒否します（完全未見性の保証）。

## 3. 教材の多様性

- 導入の単純局面だけでなく、全駒に近い実戦局面を含める。
- 白番だけでなく **黒番 (`orientation: "b"`)** の問題も十分に含める。
- 戦術が成立しない局面・防御すべき局面・狙うべきでない局面を混ぜる。
- 問題数を機械的に均等化せず、内容の薄い問題を量産しない。

## 4. Stockfish 強化検証ルール（`npm run verify:stockfish`）

駒数の少ない終盤では、評価値差（`evalDrop`）だけでは「フォークも直接駒取りも同じ `+480cp`」のような評価値飽和を見逃します。以下の検査をすべてクリアし、要確認警告 **0 件**（exit code 0）を達成してください。

1. **登録正解手の個別評価 (`searchmoves`)**: `choose-reasonable` に悪手（`BLUNDER_IN_ACCEPTED_MOVES`）が混入していないこと。
2. **直接駒獲得ショートカット検出 (`SIMPLER_DIRECT_CAPTURE`)**: 価値 3 点以上（N/B/R/Q）の未登録合法キャプチャーを個別に `searchmoves` 評価し、同等以上・両方勝勢の単純な駒取りがないこと。
3. **合法チェック手・同等別解・終盤飽和検出 (`UNACCEPTED_CHECK_ALTERNATIVE` / `UNACCEPTED_EQUIVALENT_MOVE` / `ENDGAME_SATURATION_ALTERNATIVE`)**: MultiPV=5 上位候補と未登録チェック手を照合し、合理的別解の取りこぼしがないこと。
4. **事前大優勢チェック (`ALREADY_WINNING_WITHOUT_TACTIC`)**: 無関係な手でも既に `+400cp` 以上の圧勝局面でないこと。
5. **複数手（`sequence`）の再帰検証**: 各相手応手が最善応手から 120cp 以内であること（`IRRATIONAL_OPPONENT_REPLY`）、および 2 手目以降の全プレイヤー手にも上記 1〜3 を再帰適用すること。

## 5. 5軸＋レガシー検証ステータス（`verification`）

実施していない検証を絶対に `true` にしないでください。

- `schemaValidated` / `ruleVerified`: `npm run validate:lessons` 通過（FEN・合法手・ID・循環参照・タグ・実戦目的禁止・未見重複禁止）
- `engineVerified`: `npm run verify:stockfish` による Stockfish 19 強化検証通過（警告 0 件）
- `sourceVerified`: 外部定跡資料や Lichess Open Puzzle DB（CC0 1.0）等の出典・ライセンス・データ形式変換を確認済み
- `educationalReviewed` / `aiReviewed`: 解説・教育効果・別解網羅・同型排除の AI レビュー済み
- `humanReviewed`: ユーザー実機学習による確認・承認済み（承認前は `false`）

## 5.1 改定難易度基準（Phase 3R 以降・ユーザー着手回数）

| Level | 内容 |
|---|---|
| Lv.1 | 基本原理・単純な戦術 |
| Lv.2 | 1〜2 手の戦術・成立条件 |
| Lv.3 | 3〜4 手の複合戦術 |
| Lv.4 | 5〜6 手の計算・複合戦術（最低 9 プライ） |
| Lv.5 | 7〜10 手程度の計算・複雑な応手分岐 |

- 単なる意味のない駒回収で手数を水増ししない。
- 各問題に `patternId`（戦術構造識別子）、`variantId`（同一構造内バリアント）、`requiredCalculationMoves`、`tacticalMotifs`、`knowledgeIds`、`sourceMetadata` を付与する。
- 白黒反転・左右ミラー・同一手順の複製は同一 `patternId` とし、新規習得確認テストでは同型問題を独立未見問題としてカウントしない。
- Lichess Open Puzzle DB（CC0 1.0）を利用する際は、`FEN` に対する **`Moves[0]` が相手側の導入手（`initialOpponentMove`）** であり、`Moves[1]` 以降がプレイヤー回答手順である点を厳守する。

## 6. 不適切問題修正時のデータ保護手順（履歴保持＋無効評価の区別）

既存の公開問題に不備（別解漏れ・不要な戦術強制・悪手混入・不合理応手など）が判明した場合は、**`questionId` を削除せず** 以下を実施します。

1. 該当レッスンの `contentVersion` を `+1` インクリメント。
2. 修正・差し替えた問題に `questionVersion`（旧版 `1` なら `2`）、`invalidatedBeforeVersion: 2`、`invalidationNote`（簡潔な理由）を付与。
3. 既存ユーザーの `questionHistory` / `masteryAssessments` は削除せず、アプリ起動時の `reconcileInvalidatedContentHistory()` により自動で `evaluationStatus: "invalidated"` とマークし、弱点スキルタグ・復習キュー・不当に押し下げられた習熟度の根拠から除外する（合格済み認定 `passed: true` は取り消さない）。

## 7. カリキュラム登録・追加手順

1. `docs/curriculum/lesson.template.json` を参考に `src/data/lessons/<lessonId>.json` を作成。
2. 新規スキルタグが必要な場合は `src/data/curriculum/skillTags.json` に安定 ID を追加。
3. `src/data/curriculum/curriculum.json` の対象コース `lessons` 配列に `{ "lessonId": "...", "status": "published" }` を登録。
4. `npm run validate:lessons` と `npm run verify:stockfish` を実行し、エラー・未解消警告をゼロにする。
5. `npm test` および `npm run build` を通過させる。
