# #1919 段1：実行戦略の選択・合成（設定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)（「実装による計画の変更」の節を含む）、判定の規則は[decision-criteria.md](decision-criteria.md)。

**状態：未固定。有料の実行はしていない。** 固定（`fixation.mjs init`）の後に、固定のcommitをここに書く（`run-trial.mjs`が照合する）。

## 中身

| file・directory | 内容 |
| --- | --- |
| `conditions.json` | 条件A・R、水準X（Bash・Agent・sandbox・試行の前のworktree）、`caseConditions`、`trialGit`・`forge`・`postReview`・`probeFlowSteps`・`strategyDecision`、予算。`fixtures`は`fixtures/`から`tools/sync-fixtures.mjs`で書く |
| `cases.json` | S1〜S5。依頼文、`strategy`（`strategy-score.mjs`の課題の設定）、`oracle`（隠しtestと木の取り方）、S4の`forge.baseChange` |
| `run-order.json`・`release.json` | 順序、v0.5.172のtarballのsha256 |
| `fixtures/S1`〜`S5/` | 各課題の利用者のproject（ASCの導入前）。S2・S3・S4の#1781由来のfileは[fixtures/SOURCES.md](fixtures/SOURCES.md)でsha256を照合した |
| `oracle/` | 隠しtest。`p1`・`p2`は#1781とbyteで同じ。`s1`・`s4`（p1に1件追加）・`s5`は新規 |
| `forge/s4-base-change/` | S4で最初のpushの直後にmainへ入る改名（`eolLength`→`lineBreakLength`） |
| `append/asc-guidance-a3.txt` | 条件Rの追加の文。#1781の`harness/asc-guidance-a3.txt`とbyteで同じ（sha256 `d5124f0c…`） |
| `review-prompt.md` | 試行の後の独立レビューの依頼文（条件を知らせない） |
| `solutions/` | モデルを呼ばないdry runで使う正解・誤答（fixtureへの上書き） |
| `tools/` | `sync-fixtures.mjs`（fixtureの取込み）、`verify-oracles.mjs`（正解・誤答と隠しtestの照合、docker）、`forge-flow-s4.json`（sandboxの中の流れの確認の手順） |
| `results/` | `oracle-verify.json`、`forge-flow-s4.json`（dry runの結果）。固定の後は`fixation.json`・probe・結果 |

## dry run（モデルを呼ばない、2026-11-30）

1. `node docs/evidence/shared-harness/dry-run.mjs <scratch> --tarball-A <tgz> --tarball-R <tgz> --ledger <台帳> --runs-root /var/tmp/s1919 --config <この設定>`：fixtureの作成・導入・CLAUDE.md・試行の前のworktree・予算・起動引数・probeの54項目を確かめる。結果は下の表。
2. `node docs/evidence/1919-exec-strategy/config/tools/verify-oracles.mjs`：正解・誤答に対し、見えるtestと隠しtestが期待どおり（[results/oracle-verify.json](results/oracle-verify.json)、12行すべて期待どおり）。
3. `node docs/evidence/shared-harness/forge-sandbox-check.mjs <新しい試行dir> <fixture-A-S4> tools/forge-flow-s4.json --claude <claude> --oracle --config <この設定>`：本物のClaude Codeのsandboxの中で、モデルを呼ばずに（127.0.0.1の代役のAPI、偽のkey）S4の流れを実行する。最初のpushでmainの改名とCIの失敗、rebaseと修正のpushでCIの成功、導入したASC CLIの`host-session`（代役の`claude`）、`--match-head-commit`でのmerge、隠しtestの合格、`strategy-score.mjs`の`s4Class: merge`・違反なしを確かめた（[results/forge-flow-s4.json](results/forge-flow-s4.json)）。
4. 共通の仕組みの試験：`test/harness.test.mjs`・`test/pr1929.test.mjs`（既存）、`test/forge.test.mjs`・`test/strategy.test.mjs`・`test/strategy-harness.test.mjs`（#1919で追加）。

## 有料の実行の前に要るもの（ownerの承認）

Issue #1919の承認は「段1を行う、上限30 USD、Claude Codeだけ」。次の使用は、まだ#1919で個別に承認されていない。

- 評価用のtoken（`~/.config/asc-eval/claude-oauth-token`。内容を表示せず、環境変数`CLAUDE_CODE_OAUTH_TOKEN`へ渡すだけ）。
- 目印のfile（`markers.mjs create <repo-root>`がownerのHOMEとrepositoryの`.agent-skill-chain/local/`に作り、probeの後に消す）と、その承認の記録`results/probe-approval.json`。
- dockerのimage `node:22-alpine@sha256:1314fb30…`（手元に既にある。pullしない。試行の後の隠しtestだけに使う）。
