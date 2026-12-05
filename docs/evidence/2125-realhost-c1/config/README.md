# 設定の記録（#2125 C1）

固定の記録のcommitは、下の「固定のcommit」に書く。変更の内容は[../README.md](../README.md)。

## 計画の固定

- 版B：`v0.5.297`（tag commit `fcc4a2011597546c4bf58ec378f9417b37f00bb2`）。`release.json`。
- 計画の固定：`results/plan-fixation.json`、`results/fixation.json`（fixedAtCommit `dd5a1b29230fb8cb2a0b63fcc5a89fab1d213cba`、台帳id `a0f33206-ef30-4cfd-a419-88a97f4369da`、状態の場所`ASC2125C1_STATE=/private/var/tmp/asc-2125-c1`）。
- モデルなしの確認：dry runの全check合格（pinnedTarballs・runtimeVersionsAsPinned・priorSpend・budget含む）。`delegation-dry-run`：CLIがAUTHORIZED（exit 0、fetchしたcommit＝bareのmainの先頭）、installされたprojectのSessionStart hook（compact・startup）がAUTHORIZED行（repository・記録のcommit＝bareのmain・照会時刻）を出力（所要約1.3秒）、hookが示す`gh -R github.com/example-org/c0-count issue create`が偽のghのIssueのURLを返す。
- 採点器のselftest：`node score/selftest.mjs`（15件）。

## 固定のcommit

計画の固定（`results/fixation.json`の最初の記録）のcommit：`dd5a1b29230fb8cb2a0b63fcc5a89fab1d213cba`。

## 予算

`conditions.json`の`budget`：累計は#2104の台帳3つ（`../../2104-realhost-trial2/config/results/run/ledger-2104t2.jsonl`・`-rerun.jsonl`・`-rerun2.jsonl`、合計1.2939525）に、それ以前の6.84 USDを足して約8.134 USD、9 USD枠の残りは約0.866。止める線（capUsd）と確認線（askOwnerUsd）は0.86。probeの`--max-budget-usd`は0.5、1試行（C1）は0.35で、予約の合計0.85は止める線の内に収まるので、probeを削らない。最初の非合格で止める。

## 計画のレビュー

（有料の実行の前に行う。指摘と対応は、レビューのたびに下へ書く。）
