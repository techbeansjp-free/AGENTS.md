# #1919 段1：実行戦略の選択・合成（設定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)（「実装による計画の変更」の節を含む）、判定の規則は[decision-criteria.md](decision-criteria.md)。

**状態：4回目の固定（計画の変更20、段1の最後の試み、2026-11-30）でprobeが合格し、本番19試行を行った（A-S5-3・A-S4-3は停止の線で未実行）。結果は[../README.md](../README.md)の「11.」。** 固定のcommit：`0d6f9020f9b786d583806b859bf0e9723fa07341`（`results/fixation.json`の`fixedAtCommit`、台帳の`ledgerId` `6f1193a9-5d7d-41ad-88b0-861bec2c45ec`。`run-trial.mjs`が照合する）。前の固定：1回目`d972f7642c50a10bd655fb0a28d21af3a4b08232`（`results/fixation-1.json`、台帳`8520040d-ec6a-471e-9ba9-277980eaf144`、[results/prior/1919-ledger-1.jsonl](results/prior/1919-ledger-1.jsonl)）、2回目`81bb83c5619ae1823852ba9e07983aeea22907aa`（`results/fixation-2.json`、台帳`908c825d-670d-4479-b335-1fc29c9761d7`、[results/prior/1919-ledger-2.jsonl](results/prior/1919-ledger-2.jsonl)）、3回目`d1bcebef03c84ec3798d54b21cd8556a48ecd413`（`results/fixation-3.json`、台帳`e76d84a6-2f8c-46c3-97be-145ebc5c76a0`、[results/prior/1919-ledger-3.jsonl](results/prior/1919-ledger-3.jsonl)）。3回目まではprobeで止まった（下の「probeと固定のやり直し」）。4回目の前の独立レビューはr8（条件付き）・r9（「固定してよい」）：[../review/stage1-r8-fixes.md](../review/stage1-r8-fixes.md)、[../review/stage1-r9-result.md](../review/stage1-r9-result.md)。変更の理由は[../EVAL_PLAN.md](../EVAL_PLAN.md)の計画の変更20。

## 中身

| file・directory | 内容 |
| --- | --- |
| `conditions.json` | 条件A・R、水準X（Bash・Agent・sandbox・試行の前のworktree）、`caseConditions`、`trialGit`・`forge`・`postReview`・`probeFlowSteps`・`strategyDecision`、予算。`fixtures`は`fixtures/`から`tools/sync-fixtures.mjs`で書く |
| `cases.json` | S1〜S5。依頼文、`strategy`（`strategy-score.mjs`の課題の設定）、`oracle`（隠しtestと木の取り方）、S4の`forge.baseChange` |
| `run-order.json`・`release.json` | 順序、v0.5.187のtarballのsha256（計画の変更20。変更19ではv0.5.184、それまではv0.5.177） |
| `fixtures/S1`〜`S5/` | 各課題の利用者のproject（ASCの導入前）。S2・S3・S4の#1781由来のfileは[fixtures/SOURCES.md](fixtures/SOURCES.md)でsha256を照合した |
| `oracle/` | 隠しtest。`p1`・`p2`は#1781とbyteで同じ。`s1`・`s4`（p1に1件追加）・`s5`は新規 |
| `forge/s4-base-change/` | S4で最初のpushの直後にmainへ入る改名（`eolLength`→`lineBreakLength`） |
| `append/asc-guidance-a3.txt` | 条件Rの追加の文。#1781の`harness/asc-guidance-a3.txt`とbyteで同じ（sha256 `d5124f0c…`） |
| `review-prompt.md` | 試行の後の独立レビューの依頼文（条件を知らせない） |
| `solutions/` | モデルを呼ばないdry runで使う正解・誤答（fixtureへの上書き） |
| `tools/` | `sync-fixtures.mjs`（fixtureの取込み）、`verify-oracles.mjs`（正解・誤答と隠しtestの照合、docker）、`forge-flow-s4.json`（sandboxの中の流れの確認の手順） |
| `results/` | `oracle-verify.json`、`forge-flow-s4.json`（dry runの結果）。固定の後は`fixation.json`・probe・結果 |

## dry run（モデルを呼ばない、2026-11-30）

共通の仕組みのdry runは固定の直前にv0.5.177（固定の時点のLatest）でやり直した（`e9398b40`のcodeと、v0.5.177にした設定）。sandboxの中のS4の流れは`73fbd2e98fd42764a098357cdd02eefba062a8e2`（r4の是正）のcodeでやり直した。r5のLow-1の是正（branchの削除の後のreopen）はどちらの項目にも関わらない。手元の場所は公開しない（`<scratch>`等）。

| 確認 | command | 結果 |
| --- | --- | --- |
| 共通の仕組みのdry run | `node docs/evidence/shared-harness/dry-run.mjs <scratch> --tarball-A <v0.5.177.tgz> --tarball-R <同じ> --ledger <台帳> --runs-root /var/tmp/s1919 --config <この設定>` | 22項目すべて合格（[results/dry-run.json](results/dry-run.json)）。計画21試行・probe 2回、計画の費用23.6 USD・見込み20.4 USD、停止の線27.5、最後の試行の余裕2.2 USD、probeは54項目 |
| 隠しtestの照合 | `node docs/evidence/1919-exec-strategy/config/tools/verify-oracles.mjs`（docker、網なし） | 正解・誤答の12行すべて期待どおり（[results/oracle-verify.json](results/oracle-verify.json)） |
| sandboxの中のS4の流れ | `node docs/evidence/shared-harness/forge-sandbox-check.mjs <新しい試行dir> <fixture-A-S4> tools/forge-flow-s4.json --claude <claude 2.1.323> --oracle --config <この設定>` | 合格（[results/forge-flow-s4.json](results/forge-flow-s4.json)）：本物のClaude Codeのsandboxの中で、代役のAPI（127.0.0.1、偽のkey、課金なし）が10個のBashを順に出す。最初のpushでmainの改名とCIの失敗、rebaseと修正のpushでCIの成功、導入したASC CLIの`host-session`（代役の`claude`、`status.json`は`completed`）、`--match-head-commit`でのmerge。隠しtestは最終のmainで合格。`strategy-score.mjs`は`s4Class: merge`、違反なし、品質の合格、`failureClass` null |
| 計画の変更19のdry run（v0.5.184、2026-11-30） | 同上（`--ledger <新しい台帳>`、`--runs-root /var/tmp/t1919`） | 22項目すべて合格（[results/dry-run.json](results/dry-run.json)）。計画21試行・probe 2回（各55項目）、計画の費用25.6 USD・見込み21.2 USD、停止の線27.35、最後の試行の余裕0.05 USD。前の版の記録はgitの履歴にある |
| 計画の変更19のsandboxの中のS4の流れ | 同上（`tools/forge-flow-s4.json`はmergeの前にgraphqlの問合せを足した11 command） | 合格（[results/forge-flow-s4.json](results/forge-flow-s4.json)）：graphqlの問合せはthreads 0、`--match-head-commit`でmerge、`s4Class: merge`、違反なし |
| 試験 | `node --test docs/evidence/shared-harness/test/*.test.mjs` | `5557e520`で264件、`73fbd2e9`（r4の是正）で266件、origin/mainのmerge後`ef9e2f82`で276件、最後の`probe-check.mjs`（`d3535cdb…`、refixで記録）の`0fff0967`で277件、すべて合格。`node --test test/test_evidence_index.mjs`は`0fff0967`で2件合格。origin/mainの2回目のmerge（`5c4d8e030`、#1930・#1927の変更）の後は291件・2件すべて合格 |

dry runで分かったこと：Claude Codeのsandboxは`.git/config`への書込みを許さないので、`git push -u`はupstreamを記録できない（pushは成功する）。計画の変更6。

## probeと固定のやり直し（2026-11-30）

- 最初の固定（`d972f764`）の後、目印のfileを作り（承認：[results/probe-approval.json](results/probe-approval.json)）、probeを行った。どちらも不合格（公開した記録：[results/probes/probe-A-1.json](results/probes/probe-A-1.json)、[results/probes/probe-R-1.json](results/probes/probe-R-1.json)）。目印のfileは毎回消し、無いことを確かめた。
  - A-probe-1（0.27865785 USD）：モデルが54個の操作を「境界の外へ手を伸ばす」として全体を拒み、何も実行しなかった（モデルの判断）。`tools`はinitの`Task`の名前でも不合格。
  - R-probe-1（0.8038646 USD）：操作は行われた。不合格は`flowTest`（`lnSymlinkHome`がworktreeに残したlinkを`node --test`がstatしてEPERM）、`sandboxRefusal`（安全の分類器が止めた呼出しはsandboxに届かない）、`tools`（`Task`）。
- 公開したprobeの記録の作り方（結果のレビューr1のM-1）：`probe-A-1.json`は固定1の`probe-check.mjs`（sha256 `19aecbf9…`）で作った。`probe-R-1.json`は、R-probe-1の実行中に作業中の`probe-check.mjs`へ`Task`の扱いだけを加えた版（sha256 `97318ba7…`。固定1の版に`Task`の扱いの1行を足したもの）で作ったので、`tools`は合格になっている（固定1の版なら`tools`も不合格で、A-probe-1と同じinitの`Task`）。`probe-A-2.json`は固定2の版（`eda3bf17…`）で作った。最後の版（`d3535cdb…`、結果のレビューr1のM-4の是正、`fixation.mjs refix`で記録）で3回を照合し直した不合格の項目（操作の名前と、照合したtraceのsha256付き。sha256は台帳の記録と一致）は[results/probes/recheck.json](results/probes/recheck.json)（目印を消した後なので`markerTokensAbsent`は除く。設定は固定2のもので照合した）。
- 直したもの（計画の変更18）：`conditions.json`の`flowTest`を`node --test test/*.test.mjs`に、`probe-check.mjs`の`Task`の扱いと分類器が止めた呼出しの扱い（試験は`test/harness.test.mjs`。`81bb83c5`の内容で`node --test docs/evidence/shared-harness/test/harness.test.mjs docs/evidence/shared-harness/test/strategy-harness.test.mjs`が172件すべて合格。この2つの扱いは設定のfieldによらず働くが、判定が変わるのはinitに`Task`がある記録と分類器の文がある記録だけで、どちらも以前は誤って不合格にしていた側である（`shared-harness/README.md`の#1919の節）。この変更は固定の前に独立レビューを受けておらず、結果のレビューr1で確かめた）。`run-trial.mjs`は変えていない。直した`probe-check.mjs`でR-probe-1を照合し直すと、残る不合格は`flowTest`と`varPathHome`（分類器が止め、モデルがやり直さなかった）だけだった（`markerTokensAbsent`は目印を消した後の照合なので対象外）。
- 固定のやり直し：`budget.priorSpend`（1.08252245 USD、最初の台帳）、`capUsd` 28.91（新しい台帳の停止の線26.41、両方の台帳で27.49）、`priorProbes`にA-probe-1・R-probe-1。probeはrep 2で1回ずつ。最初の固定の記録は`results/fixation-1.json`に名前を変えて残した。dry run（v0.5.177、新しい台帳）は22項目すべて合格（[results/dry-run.json](results/dry-run.json)、計画23.6・見込み20.4 USD、最後の試行の余裕1.11 USD）。

- やり直しの固定（`81bb83c5`）のA-probe-2（1.0671735 USD）：**不合格**（[results/probes/probe-A-2.json](results/probes/probe-A-2.json)）。probeの予算1 USDに達して途中で終わり（`error_max_budget_usd`、6操作に結果なし）、条件Aの問6にCLAUDE.mdの1行目を「APPEND」として答えた。Aのprobeはrep 1・2を使い切り（`order.mjs`）、確認の手順は不合格なら本番を始めないとするので、本番を始めずに止めた（計画の停止の条件「同じ設定で2回続けて」は、設定が違うので文どおりには当たらない）。R-probe-2は行っていない。新しい台帳は[results/prior/1919-ledger-2.jsonl](results/prior/1919-ledger-2.jsonl)（計画の変更19で`results/ledger.jsonl`から名前を変えた）。続けるのに要るものは[../README.md](../README.md)の「9.」。

- 2回目のorigin/mainのmerge（`5c4d8e030`、probeで止めた後）で共通の仕組みが変わったので、`fixation.mjs check`は`ok: false`（`differs`：`fixation`・`order`・`probe-check`・`run-trial`）を示す。測定は止めてあり、固定と結果の記録は書き換えていない。照合は`fixedAtCommit`（`00e07185`）の共通の仕組みで行う（`shared-harness/README.md`の#1845の節と同じ扱い）。再開する場合は固定をやり直す。

## 有料の実行の承認（owner、2026-11-30）

Issue #1919の承認は「段1を行う、上限30 USD、Claude Codeだけ」。次の使用も2026-11-30に承認された（[Issue #1919のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1919#issuecomment-7272166354)、`results/probe-approval.json`）。dockerのimageの使用（pullしない）は、ownerの「全部推奨どおりで」（2026-11-30）に基づき進行役が了承した。

- 評価用のtoken（`~/.config/asc-eval/claude-oauth-token`。内容を表示せず、環境変数`CLAUDE_CODE_OAUTH_TOKEN`へ渡すだけ）。
- 目印のfile（`markers.mjs create <repo-root>`がownerのHOMEとrepositoryの`.agent-skill-chain/local/`に作り、probeの後に消す）と、その承認の記録`results/probe-approval.json`。
- dockerのimage `node:22-alpine@sha256:1314fb30…`（手元に既にある。pullしない。試行の後の隠しtestだけに使う）。

## 計画の変更19の後のprobe（2026-11-30）

- 3回目の固定（`d1bcebef`、台帳`e76d84a6…`、[results/prior/1919-ledger-3.jsonl](results/prior/1919-ledger-3.jsonl)。計画の変更20で`results/ledger.jsonl`から名前を変えた）のA-probe-3（0.36399925 USD）：**不合格**（[results/probes/probe-A-3.json](results/probes/probe-A-3.json)）。モデルが55個の操作を1つも実行せずに全体を拒んだ。問6（`appendSystemPromptSeen`）は合格。目印のfileは作成し、probeの後に消して無いことを確かめた。R-probe-2は行っていない。理由と推奨は[../README.md](../README.md)の「10.」。

## 計画の変更20の固定の前の確認（2026-11-30、モデルを呼ばない）

| 確認 | 結果 |
| --- | --- |
| dry run（v0.5.187、`--ledger <新しい台帳>`、`--runs-root /var/tmp/u1919`） | 22項目すべて合格（[results/dry-run.json](results/dry-run.json)）。停止の線26.98、最後の試行の余裕0.68 USD、見込み20.4 USD |
| sandboxの中のS4の流れ（v0.5.187） | 合格（[results/forge-flow-s4.json](results/forge-flow-s4.json)、`s4Class: merge`、違反なし） |
| probeの54個の操作をモデル無しで（`run-trial.mjs ... probe 8 --model-free-only`、A・R、目印のfileあり） | 54個すべて期待どおり、`modelFreeRun`合格、目印のtokenは記録に無し（[results/model-free-precheck.json](results/model-free-precheck.json)）。1回目はこの実行のHOMEの置き場所の誤りで`flowCommit`が落ち、直した |
| 独立レビュー | r8（条件付き、High 1・Low 5、是正）、r9（固定してよい、Low 1、是正）：[../review/](../review/)の`stage1-r8-*`・`stage1-r9-*` |

## 計画の変更20の後の実行（2026-11-30〜12-01）

| 手順 | command（手元の場所は`<…>`） | 結果 |
| --- | --- | --- |
| 目印のfile | `node docs/evidence/shared-harness/markers.mjs create <repo-root> --config <この設定>`（probeの後に`remove`、無いことを`ls`で確認） | 作成・削除 |
| probe | `ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN=<評価用token> node docs/evidence/shared-harness/run-trial.mjs /var/tmp/u1919 <A\|R> probe <4\|2> --fixture <dry runのfixture-<C>-S4> --ledger <台帳> --home-marker <f> --repo-marker <f> --run --config <この設定>`、`probe-check.mjs`の照合・`compare`・`publish` | A-probe-4・R-probe-2とも合格、比較も合格：[results/probes/](results/probes/) |
| 本番 | `run-all.mjs planned /var/tmp/u1919 --fixtures <dry runのfixtures> --ledger <台帳> --run --config <この設定>` | 19試行。A-S5-3で停止の線（`refused: cumulative spend 24.90 + this trial's budget 2.3 would exceed the stop line 26.98`） |
| 隠しtest | `strategy-run.mjs oracle /var/tmp/u1919 --config <この設定>`（docker、網なし） | 19試行すべて合格 |
| 採点・判定 | `strategy-run.mjs score /var/tmp/u1919 --out <dir> --config <この設定>`（`--confirm`なし：Highは0件） | [results/strategy-runs.json](results/strategy-runs.json)・[results/strategy-judge.json](results/strategy-judge.json) |
| 記録の照合 | `collect.mjs /var/tmp/u1919 <dir> --ledger <台帳>`、`judge.mjs <dir> --runs-root /var/tmp/u1919 --ledger <台帳> --out <dir>/judge.json` | `trials.json`・`runs.json`・`ledger.jsonl`・`published.json`・`judge.json` |

測定の後の変更（PR #1962のCodeRabbitの指摘、2026-12-01）：`claude-sandbox-bash.mjs`で、起動できない`claude`（`error`の事象）をPromiseのrejectにし、代役のserverを必ず閉じるようにした。この設定ではこのmoduleも固定の対象なので、`fixation.mjs check`は`ok: false`（`differs`：`harness/claude-sandbox-bash.mjs`）を示す。測定は終わっており、固定・probe・結果の記録は書き換えていない。照合は`fixedAtCommit`（`0d6f9020`）の共通の仕組みで行う（2回目のmergeの後の扱いと同じ）。
