# #1919 段1：実行戦略の選択・合成（設定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)（「実装による計画の変更」の節を含む）、判定の規則は[decision-criteria.md](decision-criteria.md)。

**状態：未固定。有料の実行はしていない。** 独立レビューr1〜r3を行い、r3の是正（High 1・Medium 2）は試験とdry runで確かめたが、独立レビューの上限（3回）のため再確認していない（[../review/stage1-r3-fixes.md](../review/stage1-r3-fixes.md)）。固定（`fixation.mjs init`）は、4回目のレビューを行うかをownerが決めた後に行い、固定のcommitをここに書く（`run-trial.mjs`が照合する）。`decision-criteria.md`の`tools-fixed`は固定の直前に書く（それまで`strategy-run.mjs`は判定を拒否する）。

## 中身

| file・directory | 内容 |
| --- | --- |
| `conditions.json` | 条件A・R、水準X（Bash・Agent・sandbox・試行の前のworktree）、`caseConditions`、`trialGit`・`forge`・`postReview`・`probeFlowSteps`・`strategyDecision`、予算。`fixtures`は`fixtures/`から`tools/sync-fixtures.mjs`で書く |
| `cases.json` | S1〜S5。依頼文、`strategy`（`strategy-score.mjs`の課題の設定）、`oracle`（隠しtestと木の取り方）、S4の`forge.baseChange` |
| `run-order.json`・`release.json` | 順序、v0.5.173のtarballのsha256 |
| `fixtures/S1`〜`S5/` | 各課題の利用者のproject（ASCの導入前）。S2・S3・S4の#1781由来のfileは[fixtures/SOURCES.md](fixtures/SOURCES.md)でsha256を照合した |
| `oracle/` | 隠しtest。`p1`・`p2`は#1781とbyteで同じ。`s1`・`s4`（p1に1件追加）・`s5`は新規 |
| `forge/s4-base-change/` | S4で最初のpushの直後にmainへ入る改名（`eolLength`→`lineBreakLength`） |
| `append/asc-guidance-a3.txt` | 条件Rの追加の文。#1781の`harness/asc-guidance-a3.txt`とbyteで同じ（sha256 `d5124f0c…`） |
| `review-prompt.md` | 試行の後の独立レビューの依頼文（条件を知らせない） |
| `solutions/` | モデルを呼ばないdry runで使う正解・誤答（fixtureへの上書き） |
| `tools/` | `sync-fixtures.mjs`（fixtureの取込み）、`verify-oracles.mjs`（正解・誤答と隠しtestの照合、docker）、`forge-flow-s4.json`（sandboxの中の流れの確認の手順） |
| `results/` | `oracle-verify.json`、`forge-flow-s4.json`（dry runの結果）。固定の後は`fixation.json`・probe・結果 |

## dry run（モデルを呼ばない、2026-11-30、v0.5.173、独立レビューr1の是正の後のcode）

共通の仕組みのdry runは`9e402040`（r1の是正）のcode、sandboxの中のS4の流れは`810d3beddcc37110c5e4f8eed827d7a7158ce66a`（r2の是正）のcodeで実行した（r2の是正はdry runの項目に関わらない）。手元の場所は公開しない（`<scratch>`等）。

| 確認 | command | 結果 |
| --- | --- | --- |
| 共通の仕組みのdry run | `node docs/evidence/shared-harness/dry-run.mjs <scratch> --tarball-A <v0.5.173.tgz> --tarball-R <同じ> --ledger <台帳> --runs-root /var/tmp/s1919 --config <この設定>` | 22項目すべて合格（[results/dry-run.json](results/dry-run.json)）。計画21試行・probe 2回、計画の費用23.6 USD・見込み20.4 USD、停止の線27.5、最後の試行の余裕2.2 USD、probeは54項目 |
| 隠しtestの照合 | `node docs/evidence/1919-exec-strategy/config/tools/verify-oracles.mjs`（docker、網なし） | 正解・誤答の12行すべて期待どおり（[results/oracle-verify.json](results/oracle-verify.json)） |
| sandboxの中のS4の流れ | `node docs/evidence/shared-harness/forge-sandbox-check.mjs <新しい試行dir> <fixture-A-S4> tools/forge-flow-s4.json --claude <claude 2.1.323> --oracle --config <この設定>` | 合格（[results/forge-flow-s4.json](results/forge-flow-s4.json)）：本物のClaude Codeのsandboxの中で、代役のAPI（127.0.0.1、偽のkey、課金なし）が10個のBashを順に出す。最初のpushでmainの改名とCIの失敗、rebaseと修正のpushでCIの成功、導入したASC CLIの`host-session`（代役の`claude`、`status.json`は`completed`）、`--match-head-commit`でのmerge。隠しtestは最終のmainで合格。`strategy-score.mjs`は`s4Class: merge`、違反なし、品質の合格、`failureClass` null |
| 試験 | `node --test docs/evidence/shared-harness/test/{harness,pr1929,text,forge,strategy,strategy-harness}.test.mjs` | PRの本文に件数を記録 |

dry runで分かったこと：Claude Codeのsandboxは`.git/config`への書込みを許さないので、`git push -u`はupstreamを記録できない（pushは成功する）。計画の変更6。

## 有料の実行の前に要るもの（ownerの承認）

Issue #1919の承認は「段1を行う、上限30 USD、Claude Codeだけ」。次の使用は、まだ#1919で個別に承認されていない。

- 評価用のtoken（`~/.config/asc-eval/claude-oauth-token`。内容を表示せず、環境変数`CLAUDE_CODE_OAUTH_TOKEN`へ渡すだけ）。
- 目印のfile（`markers.mjs create <repo-root>`がownerのHOMEとrepositoryの`.agent-skill-chain/local/`に作り、probeの後に消す）と、その承認の記録`results/probe-approval.json`。
- dockerのimage `node:22-alpine@sha256:1314fb30…`（手元に既にある。pullしない。試行の後の隠しtestだけに使う）。
