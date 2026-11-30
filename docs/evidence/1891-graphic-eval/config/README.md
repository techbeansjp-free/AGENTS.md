# #1891の設定（共通の測定の仕組み）

[../../shared-harness/](../../shared-harness/)に渡す設定のdirectory。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | 条件K・B、4つのproject（fixture G1〜G4）のfile、水準W、予算、読込みの報告の水準 |
| [cases.json](cases.json) | 依頼g1〜g4、報告の目印（意図・技法） |
| [run-order.json](run-order.json) | 実行の順序 |
| [release.json](release.json) | 条件ごとのtarballのsha256 |
| [decision-criteria.md](decision-criteria.md) | 判定の規則 |
| [layers/](layers/) | 層1の仕様（`layer1.json`）、層2・層3の#1835の道具の設定（`eval-cal.json`・`eval.json`）、評価者とownerに見せる依頼文（`briefs/`） |
| `results/` | 固定の記録・probeの承認と記録・公開する結果 |

## 固定

固定の記録のcommit：`25b0c4abb99d4b5ab368268433dd43647fb5fdbc`（`fixation.mjs init`、2026-11-29（UTC）、台帳id `06585e6b-e4f8-4fbe-8e6a-db8aab5eb98d`。設定の5file・`layers/`の7file（`fixedExtra`）・共通の仕組みのmodule 16件。層1の道具は`decision-criteria.md`の`layer1-fixed`の表）

## 実行（記録用）

`<scratch>`は作業者のscratch。生の記録・tarball・台帳・画像はそこに置き、commitしない。認証はowner承認のtoken fileのpathから環境変数で渡すだけで、中身を表示しない。

```text
H=docs/evidence/shared-harness; EV=docs/evidence/1891-graphic-eval/config; T=docs/evidence/1891-graphic-eval/tools
X=docs/evidence/1835-design-eval-layers/harness; L=$EV/layers
FX=<scratch>/run/fixtures; RUNS=<scratch>/run/runs; LEDGER=<scratch>/run/ledger/ledger-1891.jsonl
# dry run（モデルを呼ばない）
node $H/dry-run.mjs <scratch>/dry --tarball-K <candK>/package/agent-skill-chain-0.5.162.tgz --tarball-B <rel162>/agent-skill-chain-0.5.162.tgz --out <scratch>/dry.json --config $EV
# fixture（条件K・B × G1〜G4）
node $H/make-fixture.mjs <C> <F> <tgz> <sha256> $FX/fixture-<C>-<F> <scratch>/run/tmp/<C>-<F> --config $EV
# 固定
node $H/fixation.mjs init $EV/results/fixation.json --ledger $LEDGER --config $EV
# probe（K・B各1回、fixture G1）。目印fileは確認の後に消す
node $H/markers.mjs create <repo-root> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat <ownerのtoken file>)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs $RUNS K probe 1 --fixture $FX/fixture-K-G1 --ledger $LEDGER --home-marker <home marker> --repo-marker <repo marker> --run --config $EV
node $H/probe-check.mjs $RUNS/K-probe-1 K <home marker> <repo marker> <repo-root> --config $EV > <scratch>/run/probe-K.json
（Bも同じ）
node $H/probe-check.mjs compare <scratch>/run/probe-K.json <scratch>/run/probe-B.json --out $RUNS/probe-compare.json --config $EV
node $H/probe-check.mjs publish $EV/results/probes <scratch>/run/probe-*.json $RUNS/probe-compare.json --home-marker <home marker> --repo-marker <repo marker> --repo-root <repo-root> --runs-root $RUNS --config $EV
node $H/markers.mjs remove <repo-root> --config $EV
# 生成（計画の24試行、その後に必須の置き換え）
CLAUDE_CODE_OAUTH_TOKEN="$(cat <ownerのtoken file>)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned $RUNS --fixtures $FX --ledger $LEDGER --run --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat <ownerのtoken file>)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs replacements $RUNS --fixtures $FX --ledger $LEDGER --run --config $EV
# 収集・判定・層1
node $H/fixation.mjs check $EV/results/fixation.json --config $EV
node $H/collect.mjs $RUNS $EV/results --ledger $LEDGER --config $EV
node $H/judge.mjs $EV/results --runs-root $RUNS --ledger $LEDGER --out $EV/results/judge.json --config $EV
node $T/eval.mjs layer1 --runs-root $RUNS --runs-json $EV/results/runs.json --out <scratch>/run/l1
# 見本のsheet・劣化版の層1、層3のページ（対応表のsha256をcommitしてからownerに渡す）
node $T/eval.mjs screens --runs-root $RUNS --layer1 <scratch>/run/l1 --out <scratch>/run/r
node $X/owner-page.mjs --config $L/eval.json --render-root <scratch>/run/r --out <scratch>/run/owner --seed 18910003 [--allow-missing]
node $T/owner-artifact.mjs <scratch>/run/owner/owner-page.html <scratch>/run/art
# 層2（Codexだけ）
node $X/make-packets.mjs --config $L/eval-cal.json --render-root <scratch>/run/r --out <scratch>/run/cal --seed 18910001 --allow-missing
node $X/make-packets.mjs --config $L/eval.json --render-root <scratch>/run/r --out <scratch>/run/alarm --seed 18910002 [--allow-missing]
ASC1835_ALLOW_PAID=1 node $X/run-eval.mjs run --config $L/eval-cal.json --packets <scratch>/run/cal/packets --runs <scratch>/run/calruns --evaluator codex --methods P --retries 1 --lock <scratch>/run/owner
ASC1835_ALLOW_PAID=1 node $X/run-eval.mjs run --config $L/eval.json --packets <scratch>/run/alarm/packets --runs <scratch>/run/alarmruns --evaluator codex --methods P --retries 1 --lock <scratch>/run/owner
node $T/eval.mjs cal --cal-key <scratch>/run/cal/key/key.json --cal-runs <scratch>/run/calruns --variant-layer1 <scratch>/run/r/variant-layer1.json --alarm-key <scratch>/run/alarm/key/key.json --alarm-runs <scratch>/run/alarmruns --out $EV/results/layer2.json
# 規則（ownerの答えの後）
node $T/eval.mjs verdict --layer1 $EV/results/layer1.json --runs-json $EV/results/runs.json --judge $EV/results/judge.json [--owner $EV/results/owner-answers.json --owner-key <scratch>/run/owner/owner-key.json] --cal $EV/results/layer2.json --out $EV/results/verdict.json
```
