# 独立レビューr9の是正（2026-11-30）

レビュー：[stage1-r9-result.md](stage1-r9-result.md)（判定「固定してよい」、Low 1件）。

| 指摘 | 是正 |
| --- | --- |
| Low-1：#1930の試験の注記が古い | `test/harness.test.mjs`の注記を「免除が無ければ比較、免除があれば記録だけ（r8のHigh-1）」に直した（コメントだけ） |

あわせて、全体の試験（`node --test docs/evidence/shared-harness/test/*.test.mjs`、306件）で不合格だった3件を直した。どれも実装の文字列を照合する既存の試験で、振る舞いの不具合ではない：`fixation.mjs`が`conditions.json`の名前を直接書いていた（共通の仕組みの規則。`config.mjs`の`loadConditions(root)`に替えた）、`run-trial.mjs`の予約の行と認証の検索の行の文字列が`--model-free-only`・モデル無しの記録の追加で変わった（試験の照合の文字列を直した）。直した後、その3件と#1930の3件は合格。
