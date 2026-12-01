# #1976 本番の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[../../shared-harness/](../../shared-harness/)に渡す設定のdirectory。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。#1888第2回の本番の設定[../../1888-frontend-tool-selection/round2/config/](../../1888-frontend-tool-selection/round2/config/README.md)を土台にし（`conditions.json`の`extends`。その土台が第1回）、写さない。pilotは[../config-pilot/](../config-pilot/README.md)で、この設定を土台にする。

**状態：固定済み・測定済み（2026-12-01。結果は[../README.md](../README.md)）。** 固定の記録のcommit：`d580017ba98aa84ed5617bde7a8a6eaa0a532b67`（`fixation.mjs init`、台帳id `1d870209-c037-4e19-8581-696ba1e3aeaf`）。固定の前の独立レビュー・再レビュー2回（[../README.md](../README.md)）の是正と、origin/main（#1997）のmergeの後。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | 第2回から変えるもの：`issue`・`markerTag`（1976）・`stage`・`note`、条件Kの`label`、`budget`の注と見込み（新しい台帳、上限22 USD・停止の線21・伺う線18は第2回のまま） |
| [release.json](release.json) | Aは#1888と同じ（v0.5.159）。Kは#1976のcandidate（[../candidate/build.mjs](../candidate/build.mjs)）のsha256 |
| [decision-criteria.md](decision-criteria.md) | #1888の規則と数え方をそのまま使うことと、測れない試行の扱い（ownerの決定）。冒頭の「固定の前（案）」は固定の時点の文のまま（固定したfileなので直さない） |
| `results/` | `probe-approval.json`（ownerの承認、Issue #1976のcomment 7304111629）、`fixation.json`、`ledger.jsonl`（台帳の写し）、`collect.mjs`・`judge.mjs`の結果、層1の集計 |

`cases.json`・`run-order.json`は持たず、土台（#1888第1回）のものを読む。`toolLevels.X.sandbox.startWorktree`（issue 1888：試行のworktreeは`<時刻>-1888-trial`、branch `test/1888-trial`）、`rule.name`の「#1888」、`budget.perTrialNote`等は、第2回と同じ起動の形にするため意図して継ぐ（固定の前の独立レビューLow 3）。dry runの`dryRun`（導入先の差）も第2回のものを継ぐ（Kと導入先で違うfileは第2回と同じ7件）。

- runs root：`/var/tmp/r1976`。台帳：`/var/tmp/asc-eval-1976/ledger/ledger-1976.jsonl`（固定の後に`results/ledger.jsonl`へ写す）。fixture：`/var/tmp/asc-eval-1976/fx-main/`。
- 伺う線（18 USD）でownerに伺った場合は、答えを[../README.md](../README.md)に記録する。
