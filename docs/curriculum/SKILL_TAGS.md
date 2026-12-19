# スキルタグ命名規則

形式: `<domain>.<concept>.<aspect>[.<side>]`（英小文字・数字・アンダースコア、ドット区切り 2〜4 階層）

- 例:
  - `fork.knight.attack`
  - `fork.condition.false_positive`
  - `fork.defense.prevention`
  - `opening.italian.giuoco_piano.black`
  - `strategy.choice.multi_solution`

表示名・説明は `src/data/curriculum/skillTags.json` で一括管理し、ID はリネーム・削除せず安定識別子として運用します。
将来の棋譜分析エンジン（Phase 7 以降）が弱点タグ配列を渡した際、`findLessonsBySkillTags(tags)` から該当レッスンを推薦できます。
