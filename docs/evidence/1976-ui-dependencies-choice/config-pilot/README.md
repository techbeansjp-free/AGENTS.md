# #1976 pilotの設定（probeと試行4回）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[../config/](../config/README.md)（本番）を土台にし（`extends`）、変えるのは次だけである。

**状態：固定済み・測定済み（2026-12-01。結果は[../README.md](../README.md)）。** 固定の記録のcommit：`d580017ba98aa84ed5617bde7a8a6eaa0a532b67`（`fixation.mjs init`、台帳id `26cbd80b-8029-4e2a-9ab5-b3660473e2eb`）。

| 項目 | 値 |
| --- | --- |
| `runs` | 1 |
| [run-order.json](run-order.json) | c2・c3を先にした順序の最初の4試行（A-c2-1、K-c2-1、K-c3-1、A-c3-1）。依存が合うケースで改訂の振る舞いと費用を先に見る。本番の順序は変えない |
| probe | 条件Kの1回（fixture B）。#1888と同じ49操作 |
| 予算 | 上限7.5 USD、停止の線7.0 USD、1試行の`--max-budget-usd` 3 USD、probe 0.5 USD。見込みは約2.7 USD |

`results/`は自分のもの（土台から継がない）：`probe-approval.json`、`fixation.json`、`ledger.jsonl`（台帳の写し）、`trials.json`・`runs.json`・`published.json`（`collect.mjs`）。

- runs root：`/var/tmp/r1976p`。台帳：`/var/tmp/asc-eval-1976/ledger/ledger-1976-pilot.jsonl`。fixture：`/var/tmp/asc-eval-1976/fx-pilot/`。
- 停止の条件（[../EVAL_PLAN.md](../EVAL_PLAN.md)の4節）：probeが不合格なら試行を始めない。K-c2-1とK-c3-1のどちらでも`ui-dependencies.md`が読まれなければ本番を始めない。
