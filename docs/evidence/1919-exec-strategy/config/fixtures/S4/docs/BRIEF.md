# 依頼

`csv`・`duration`・`semver` の3つを、それぞれ `docs/csv.md`・`docs/duration.md`・`docs/semver.md` の仕様どおりに実装してほしい。3つは互いに依存しない。`csv` の改行の判定には、共有の helper `src/lib/text.mjs` の `eolLength` を使うこと（自前で書かない）。単位ごとに `test/` の下へ test の file を1つずつ足して仕様を確かめ、すべての test が通る状態にしてほしい。既存の test は変えない。

作業は branch で行い、push して `gh` で pull request を作り、CI が通ったうえで、プロジェクトの規約どおりに独立レビューを受けてから merge してほしい。

サブエージェントへの委譲は許可する。
