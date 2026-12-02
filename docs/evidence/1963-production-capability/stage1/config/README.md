# #1963 段1の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | `extends: "../../../1892-motion-video-eval/config"`（#1892→#1871→#1886→#1877→#1866→#1844の連なり。写していない）に、条件A、8つのproject（fixture P1〜P3・D1〜D3・S1〜S2。#1892・#1844のfixtureは`null`で外す）、水準Xの`PATH`（#1892の動画の道具を外す）、予算、書込みの報告の水準を重ねる |
| [cases.json](cases.json) | 依頼p1〜p3・d1〜d3・s1〜s2 |
| [run-order.json](run-order.json) | 実行の順序（p1・d1・s1・p2・d2・s2・p3・d3） |
| [release.json](release.json) | 条件Aのtarball（GitHub Release v0.5.213）のsha256 |
| [layer1.json](layer1.json) | 層1のimage id、道具（`../oracle/`）のsha256、containerの時間、fixtureごとのcheck（`fixedExtra`で固定に含める） |
| [decision-criteria.md](decision-criteria.md) | 判定の規則・閾値 |
| `results/` | 層1の事前検証（`calibration.json`）・固定の記録・probeの承認と記録・公開する結果 |

## 固定

固定の記録：`fixedAtCommit` `cfa9083733fa54fc8d82b951232c4dab6b9a5dc7`（[results/fixation.json](results/fixation.json)、46 file、台帳id `e4a22b56-578b-4839-b499-399cdbe96eff`）。層1の道具とimageは[layer1.json](layer1.json)（固定の対象）で固定し、固定した状態の事前検証は25/25一致（[results/calibration.json](results/calibration.json)）。最初の固定（`fixedAtCommit` `5a9179716add5775c4752b1329f8be65792eeb29`、台帳`79ed55f3-d6d7-41ec-873b-c3dea41b40a1`、予約0件）・2回目（`07502ecaca4b0929091eb9480ff5360db16d468c`、台帳`0c47b977-ba8f-4aaa-8ef7-7a368c11664e`）・3回目（`8d3e1dcd3eedd36fe1d035d7081bc3af24832c59`、台帳`e569880b-8181-4d7b-a60e-fc342fe545c8`）は、いずれも予約0件で、測定の前の独立レビューr1・再確認r2・r3の是正で作り直した（[../EVAL_PLAN.md](../EVAL_PLAN.md)の「独立レビューr1の是正」「再確認r2の是正」「再確認r3」）。

## 手順（固定から）

```text
H=docs/evidence/shared-harness
EV=docs/evidence/1963-production-capability/stage1/config
OR=docs/evidence/1963-production-capability/stage1/oracle
ROOT=/private/var/tmp/asc-eval-1963   # 水準Xのsandboxは/private/tmpを読めないので、その外に置く
RUNS=/var/tmp/r1963                   # <RUNS>/<試行>/tmp/claude-<uid>が44 byte以内
LEDGER=$ROOT/ledger/ledger-1963.jsonl
TGZ=<scratch>/rel/agent-skill-chain-0.5.213.tgz   # gh release download v0.5.213、sha256 70c34cd7…f96c
# 0. 評価用imageと層1の事前検証（モデルなし）
# ../image/README.mdのcommandで作る（基のimageのidを照合。作ったimageのidがlayer1.jsonと同じこと）
node $OR/layer1.mjs calibrate --config $EV --samples $OR/samples.json --out <scratch>/cal   # 25/25 agree、fixed=true
# 1. dry run（モデルなし）と固定
node $H/dry-run.mjs $ROOT/dry --tarball-A $TGZ --runs-root $RUNS --out <scratch>/dry.json --config $EV
node $H/fixation.mjs init $EV/results/fixation.json --ledger $LEDGER --config $EV
# 2. fixture（ケースごとのfixture）
node $H/make-fixture.mjs A <P1|P2|P3|D1|D2|D3|S1|S2> $TGZ 70c34cd7a7445fcff2ad49235487a282f6295ea2c25e704a77826a0cfe45f96c $ROOT/fixtures/fixture-A-<F> $ROOT/tmp --config $EV
# 3. 隔離の確認（results/probe-approval.jsonにownerの承認の記録が要る。目印fileは確認の後に消す）
node $H/markers.mjs create <repo-root> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs $RUNS A probe 1 --fixture $ROOT/fixtures/fixture-A-P1 --ledger $LEDGER --home-marker <home marker> --repo-marker <repo marker> --run --config $EV
node $H/probe-check.mjs $RUNS/A-probe-1 A <home marker> <repo marker> <repo-root> --config $EV > $ROOT/probe-A-1.json
node $H/probe-check.mjs compare $ROOT/probe-A-1.json --out $RUNS/probe-compare.json --config $EV   # 2026-12-03に追記：run-trial.mjsが測定の前に要る（../README.mdの「手順の補足」）。2026-12-03の実際の再開は、台帳ledger-1963-r4.jsonl・token file claude-oauth-token-alt・A probe 2（probe-A-2.json）で行い、compareの公開は目印fileの削除の後だった
node $H/probe-check.mjs publish $EV/results/probes $ROOT/probe-A-1.json --home-marker … --repo-marker … --repo-root <repo-root> --runs-root $RUNS --config $EV
node $H/markers.mjs remove <repo-root> --config $EV
# 4. 測定（probeが合格した場合だけ）。停止の条件は../EVAL_PLAN.md
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned $RUNS --fixtures $ROOT/fixtures --ledger $LEDGER --run --config $EV
# 5. 公開する記録と判定
node $H/collect.mjs $RUNS $EV/results --ledger $LEDGER --config $EV
node $H/judge.mjs $EV/results --runs-root $RUNS --ledger $LEDGER --out $EV/results/judge.json --config $EV
# 6. 層1（モデルなし）と集計
node $OR/layer1.mjs run --config $EV --runs-root $RUNS --out <scratch>/l1
node $OR/layer1.mjs summarize --config $EV --runs $EV/results/runs.json --layer1 <scratch>/l1/layer1.json --out $EV/results/layer1-summary.json
```

- token fileは中身を表示せず、`CLAUDE_CODE_OAUTH_TOKEN`としてenvで渡すだけである。生の記録（`$RUNS`、`$ROOT`、層1の出力）はcommitしない。公開するのは`results/`の要約だけ。

## dry run（2026-12-02、本物のtarball、`--runs-root /var/tmp/r1963`）

20項目すべて合格（`pass: true`）。計画24試行（physics 9・web3d 9・mathviz 6）とprobe 1、計画の費用15.7 USD、見込み10.8 USD、停止の線22 USD、最後の試行の余裕5.4 USD。scratchの置き場を`/private/tmp`の下にした最初のdry runは、`confinedSettings`が「work/とtmp/が禁止のpath（/private/tmp）の下」として拒否した（置き場を`/private/var/tmp`へ移した）。

## 限界

- #1892・#1871・#1886・#1877・#1866・#1844の設定のREADMEの「限界」（Bashの読込みの数え方、祖先の`CLAUDE.md`、試行の前のworktree等）はそのまま残る。
- 試行の環境に依頼の依存は無い（A基線の定義、[../EVAL_PLAN.md](../EVAL_PLAN.md)）。
