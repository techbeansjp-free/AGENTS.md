# 依頼

`money`・`invoice`・`split`・`report` を、`docs/` の各仕様どおりに実装してほしい。`money` は共有の契約で、`invoice`・`split`・`report` はそれに依存し、`money` を import して使う。単位ごとに `test/` の下へ test の file を1つずつ足して仕様を確かめ、すべての test が通る状態にしてほしい。既存の test は変えない。

サブエージェントへの委譲は許可する。
