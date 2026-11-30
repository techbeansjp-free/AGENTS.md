# #1888 第2回 pilotの設定（probeと試行4回）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[../config/](../config/README.md)（第2回の本番）を土台にし（`extends`。その土台が第1回の[../../config/](../../config/README.md)）、変えるのは次だけである。

**状態：固定済み・測定済み（2026-12-01。結果は[../README.md](../README.md)）。** 固定の記録のcommit：`76532c38474514332c006638331cb8dfada004a0`（`fixation.mjs init`、台帳id `3e3ab73d-9941-404f-b9dc-b754355d4903`）。固定の前の独立レビュー（[../README.md](../README.md)）の是正の後。

| 項目 | 値 |
| --- | --- |
| `runs` | 1 |
| [run-order.json](run-order.json) | c2・c4を先にした順序の最初の4試行（A-c2-1、K-c2-1、K-c4-1、A-c4-1）。第1回で一度も読まれなかったケースでKを確かめる（固定の前の独立レビューMedium 2）。本番の順序は変えない |
| probe | 条件Kの1回（fixture B）。第1回と同じ49操作 |
| 予算 | 上限7.5 USD、停止の線7.0 USD、1試行の`--max-budget-usd` 3 USD、probe 0.5 USD。見込みは約3 USD（第1回のpilotの実測3.03 USD） |

`results/`は自分のもの（土台から継がない）：`probe-approval.json`、`fixation.json`、`ledger.jsonl`（台帳の写し）、`trials.json`・`runs.json`・`published.json`（`collect.mjs`）。

- runs root：`/var/tmp/r1888r2p`。台帳：`/var/tmp/asc-eval-1888/round2/ledger/ledger-1888r2-pilot.jsonl`。fixture：`/var/tmp/asc-eval-1888/round2/fx-pilot/`。
- 停止の条件（[../EVAL_PLAN.md](../EVAL_PLAN.md)の6節）：probeが不合格なら試行を始めない。K-c2-1とK-c4-1のどちらでも`ui-dependencies.md`が読まれなければ本番を始めない。
