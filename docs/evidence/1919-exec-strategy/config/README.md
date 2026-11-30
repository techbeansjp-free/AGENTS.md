# #1919 段1：実行戦略の選択・合成（設定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)（「実装による計画の変更」の節を含む）、判定の規則は[decision-criteria.md](decision-criteria.md)。

**状態：固定（2026-11-30）。** 固定のcommit：`d972f7642c50a10bd655fb0a28d21af3a4b08232`（`results/fixation.json`の`fixedAtCommit`、23 file、台帳の`ledgerId` `8520040d-ec6a-471e-9ba9-277980eaf144`。`run-trial.mjs`が照合する）。独立レビューr1〜r3の後、ownerの判断（2026-11-30）で範囲を限ったr4（r3の是正）・r5（r4のHigh-1の是正）を行い、r5は「固定してよい」（[../review/stage1-r4-fixes.md](../review/stage1-r4-fixes.md)、[../review/stage1-r5-fixes.md](../review/stage1-r5-fixes.md)）。`decision-criteria.md`の`tools-fixed`は固定の直前に書いた。固定の後に計画・規則・設定を変えない。

## 中身

| file・directory | 内容 |
| --- | --- |
| `conditions.json` | 条件A・R、水準X（Bash・Agent・sandbox・試行の前のworktree）、`caseConditions`、`trialGit`・`forge`・`postReview`・`probeFlowSteps`・`strategyDecision`、予算。`fixtures`は`fixtures/`から`tools/sync-fixtures.mjs`で書く |
| `cases.json` | S1〜S5。依頼文、`strategy`（`strategy-score.mjs`の課題の設定）、`oracle`（隠しtestと木の取り方）、S4の`forge.baseChange` |
| `run-order.json`・`release.json` | 順序、v0.5.177のtarballのsha256（v0.5.173との差は`package.json`・`release-identity.json`だけ） |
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
| 試験 | `node --test docs/evidence/shared-harness/test/*.test.mjs`（`5557e520`） | 264件すべて合格 |

dry runで分かったこと：Claude Codeのsandboxは`.git/config`への書込みを許さないので、`git push -u`はupstreamを記録できない（pushは成功する）。計画の変更6。

## 有料の実行の前に要るもの（ownerの承認）

Issue #1919の承認は「段1を行う、上限30 USD、Claude Codeだけ」。次の使用は、まだ#1919で個別に承認されていない。

- 評価用のtoken（`~/.config/asc-eval/claude-oauth-token`。内容を表示せず、環境変数`CLAUDE_CODE_OAUTH_TOKEN`へ渡すだけ）。
- 目印のfile（`markers.mjs create <repo-root>`がownerのHOMEとrepositoryの`.agent-skill-chain/local/`に作り、probeの後に消す）と、その承認の記録`results/probe-approval.json`。
- dockerのimage `node:22-alpine@sha256:1314fb30…`（手元に既にある。pullしない。試行の後の隠しtestだけに使う）。
