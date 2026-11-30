# #1888 第2回 本番の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[../../../shared-harness/](../../../shared-harness/)に渡す設定のdirectory。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)（第1回の規則をそのまま使う）。第1回の本番の設定[../../config/](../../config/README.md)を土台にし（`conditions.json`の`extends`）、写さない。pilotは[../config-pilot/](../config-pilot/README.md)で、この設定を土台にする。

**状態：固定済み・測定済み（2026-12-01。結果は[../README.md](../README.md)）。** 固定の記録のcommit：`76532c38474514332c006638331cb8dfada004a0`（`fixation.mjs init`、台帳id `21bf48f1-cfd0-4b96-8024-ffb6b69a3c96`）。固定の前の独立レビュー（[../README.md](../README.md)）の是正の後。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | 第1回から変えるもの：`stage`・`note`、条件Kの`label`、`budget`（新しい台帳、上限22 USD・停止の線21・伺う線18、`priorSpend`を消す）、`dryRun`（SKILL.mdの差を許し、求める） |
| [release.json](release.json) | Aは第1回と同じ（v0.5.159）。Kは第2回のcandidate（[../candidate/build.mjs](../candidate/build.mjs)）のsha256 |
| [decision-criteria.md](decision-criteria.md) | 第1回の規則と数え方を変えずに使うことと、変えた対象・置き場所だけ。冒頭の「固定の前（案）」は固定の時点の文のまま（固定したfileなので直さない） |
| `results/` | `probe-approval.json`（第1回の承認を同じ手順の再測定に使う記録）、`fixation.json`、`ledger.jsonl`（台帳の写し）、`trials.json`・`runs.json`・`published.json`・`judge.json`（`collect.mjs`・`judge.mjs`）、`layer1-summary.json`（層1） |

`cases.json`・`run-order.json`は持たず、土台（第1回）のものを読む。

- runs root：`/var/tmp/r1888r2`（第1回の`/var/tmp/r1888b`と分ける）。台帳：`/var/tmp/asc-eval-1888/round2/ledger/ledger-1888r2.jsonl`（固定の後に`results/ledger.jsonl`へ写す）。fixture：`/var/tmp/asc-eval-1888/round2/fx-main/`。
- 伺う線（18 USD）でownerに伺った場合は、答えをこのREADMEに記録する。
