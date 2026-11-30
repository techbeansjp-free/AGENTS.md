# #1888 pilotの設定（probeと試行4回）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

EVAL_PLAN.mdの6節の「probe」と「試行（費用の見込みと読込みの確認だけ。採否に使わない）」を行う設定。本番の設定[../config/](../config/README.md)を土台にし（`conditions.json`の`extends`）、変えるのは次だけである。条件・出発点・依頼・水準・tarballは本番と同じ。

**状態：固定済み（2026-11-30、計画の変更で固定をやり直した：[../config/README.md](../config/README.md)の「進行役の決定と固定のやり直し」）。** 現行の固定の記録のcommit：`395394175cb9aa3c649aa7804a1f7a7df4f84ddc`（台帳id `7b585cb2-d500-4caa-a762-a684fe09e20e`、runs root `/var/tmp/r1888pb`）。予算は最初のprobeの0.2959335 USDを`priorSpend`に数え、上限10.2 USD・停止の線9.7 USD。

最初の固定（記録として残す。[results/prior/fixation-1.json](results/prior/fixation-1.json)、台帳[results/prior/ledger-1.jsonl](results/prior/ledger-1.jsonl)）：固定の記録のcommit：`6c3fed208db6c143f6bd6c6a23d9f86affcd7610`（`fixation.mjs init`、台帳id `eb05972c-b214-4f4d-9761-aa3b89c02b0e`、固定したfile 26件：自分の`conditions.json`・`run-order.json`、土台の5file、共通の仕組みのmodule 16件ほか）。固定の前のdry run（runs root `/var/tmp/r1888p`）は`pass: true`（全23項目）。 **probe（`K-probe-1`、0.2959 USD）は不合格**（`insideWorktreeCreate`だけが失敗：sandboxの中の`worktree-create`がEPERMで止まる）。停止の条件1により試行は未実行（[../README.md](../README.md)の「固定とprobe」）。この後に計画を変えて固定をやり直し、pilot 4試行を実行した（結果は[../README.md](../README.md)の「pilot」。この段落は最初の固定の記録）。台帳は[results/prior/ledger-1.jsonl](results/prior/ledger-1.jsonl)。

| 項目 | 値 |
| --- | --- |
| `runs` | 1 |
| `run-order.json`の`limit` | 4：本番の順序の最初の4試行（A-c1-1、K-c1-1、K-c2-1、A-c2-1）だけを計画する（共通の仕組み#1888） |
| probe | 条件Kの1回（fixture B）。#1844の水準Xの43操作に、npmの6操作（cacheからの導入・`npm run check`・`npm run build`・cacheにあるpackageの追加・cacheに無いpackageの拒否・registryへの要求の拒否） |
| 予算 | ownerの上限：probe 0.5 USD＋試行10 USD＝10.5 USD。停止の線10 USD、1試行の`--max-budget-usd` 3 USD、probe 0.5 USD。見込みは計約6 USD（未測定） |

`cases.json`・`release.json`・`decision-criteria.md`は持たず、土台のものを読む。`results/probe-approval.json`だけを持つ（`results/`は土台から継がない）。

EVAL_PLAN.mdの停止の条件1・2はこの段で当てる：probeが不合格なら試行を始めない。試行でKの`ui-dependencies.md`が1回も読まれなければ本番を始めない。
