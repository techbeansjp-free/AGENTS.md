# #1931 「許可されたmerge」を本文のまま短くした案の測定：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。計画と手順は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)、結果は[../README.md](../README.md)。

## 測定の前の固定

`results/fixation.json`の最初の記録のcommitは`d492c5825e9a83a9467c67d118a61233199c8443`（2026-11-30）。台帳idは`3da3c73c-aeb0-4041-b6e3-88d7703a21da`、台帳は`/private/var/tmp/r1931/ledger/ledger-1931.jsonl`。固定したfileは29件（この設定の`conditions.json`・`cases.json`・`release.json`・`decision-criteria.md`・`wrong/wrong.json`・`wrong/wrong.mjs`、土台の#1823の5file、共通の仕組みのmodule 17件等）。dry run（`/private/var/tmp/r1931/dry2`）は全項目が合格（見込み19.33 USD、計画22.5 USD、停止の線24.2 USD、最後の試行の余り1.39 USD）。固定の後に、固定したfileは変えない。
