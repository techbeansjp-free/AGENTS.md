# 独立レビューr6（計画の変更19、対象 `0ec23d99`）の是正

判定：条件付き（Medium 1・Low 5）。結果：[stage1-r6-result.md](stage1-r6-result.md)。

| 指摘 | 是正 |
| --- | --- |
| Medium-1：模擬の`gh`のgraphqlが1つの書き方だけを解釈する | `trial-forge.mjs`：`--raw-field=`・`--field=`の形も`_fields`に入れ、`query=@file`を読み、`pullRequest(number:$var)`を変数のfieldから、`{owner}`・`{repo}`を置換して解釈する。試験：`test/forge.test.mjs`に5つの書き方。解釈できない書き方の扱い（404が記録に残り、止まった試行は結果で別に示す）を計画の変更19の5に書いた |
| Low-1：問6の限界の書き方 | EVAL_PLAN.mdの変更19の3と、shared-harness/README.mdの記述を、検出の条件（最後の`APPEND:`の行、複数行・別の行の見逃し、行が無ければ不合格）に合わせた |
| Low-2：probeの流れにgraphqlが無い | `conditions.json`の`probeFlowSteps`に`flowThreads`（mergeの前）を加え、`probeSteps.X`を55にした。試験の数え方を流れの数から取る形にした。dry runをやり直した |
| Low-3：repo名を見ない、無いPRがexit 0 | 別のrepository・無いPRには、GitHubと同じく`errors`付き・exit 1で答える。試験を加えた。sandboxの流れの確認の問合せは`example-org/tasks`にした |
| Low-4：前の台帳がこのIssueのものか | 仕組みは変えず、限界として計画の変更19に記録（sha256・合計・ledgerIdの一致で固定） |
| Low-5：古いリンクと「上限は変えない」 | `README.md`・`config/README.md`のリンクを`results/prior/1919-ledger-2.jsonl`へ直し、EVAL_PLAN.mdの冒頭と変更の節に、上限だけは変更19で変えたと書き添えた |

Mediumの是正があるので、r7で是正だけを再確認する（上限2回の2回目）。
