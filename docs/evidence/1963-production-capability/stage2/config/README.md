# #1963 段2の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | `extends: "../../stage1/config"`（段1の設定と、その先の#1892の連なり。写していない）に、条件A（A′）・K・T・KT、`repsByCase`、fixture P1T〜P3T（依頼の依存をfileごとにsha256で固定）、予算、probeの条件を重ねる。D1〜D3・S1〜S2は外す |
| [cases.json](cases.json) | 段1のp1〜p3（同じ依頼文）。記録だけの項目にKのreferenceと依存の読込み、`node-exec`を足す |
| [run-order.json](run-order.json) | 実行の順序（repごとにp1・p2・p3、条件の順はrepごとに回す） |
| [release.json](release.json) | 条件A（v0.5.213、段1と同じ）と条件K（候補）のtarballのsha256 |
| [layer1.json](layer1.json) | 段1の層1のimage id・道具のsha256・PのcheckとケースP（`fixedExtra`で固定に含める） |
| [decision-criteria.md](decision-criteria.md) | 判定の規則・閾値・固定する道具のsha256 |
| `results/` | 層1の事前検証（`calibration.json`）・固定の記録・probeの承認と記録・公開する結果 |

## 固定

`fixation.mjs init`の記録（[results/fixation.json](results/fixation.json)）は`fixedAtCommit` `601948ab65656cca6a90e6fd035ee3b439c01d53`（51 file、台帳 `ledger-1963s2.jsonl`のid `2e2d33e5-f4cf-4f00-bc00-1b64a1b3498f`）、記録のcommitは`a10453918`（2026-12-03、モデルの試行の前）。固定の後のdry run（`dry3`、`601948ab6`の直前の`5881e27c6`の設定と同じ内容）は20項目すべて合格。

## 手順

```text
H=docs/evidence/shared-harness
EV=docs/evidence/1963-production-capability/stage2/config
S2=docs/evidence/1963-production-capability/stage2
OR=docs/evidence/1963-production-capability/stage1/oracle
ROOT=/private/var/tmp/asc-eval-1963s2   # 水準Xのsandboxは/private/tmpを読めないので、その外に置く
RUNS=/var/tmp/r1963b                    # <RUNS>/<試行>/tmp/claude-<uid>が44 byte以内（KT-probe-1で41 byte）
LEDGER=$ROOT/ledger/ledger-1963s2.jsonl
TGZ_A=<scratch>/agent-skill-chain-0.5.213.tgz   # gh release download v0.5.213、sha256 70c34cd7…f96c（release.jsonのA）
TGZ_K=<scratch>/K/package/agent-skill-chain-0.5.213.tgz   # release.jsonのKのpackCommand、sha256はrelease.jsonのK
# 0. Tの依存（imageから取り出す。deps/はcommitしない）と層1の事前検証（モデルなし）
node $S2/t-deps.mjs extract && node $S2/t-deps.mjs check
node $OR/layer1.mjs calibrate --config docs/evidence/1963-production-capability/stage1/config --samples $OR/samples.json --out <scratch>/cal   # 25/25 agree、fixed=true（道具・imageは段1と同じ。このlayer1.jsonはPだけなのでD・Sの見本は段1の設定で回す）
# 1. dry run（モデルなし）と固定
node $H/dry-run.mjs $ROOT/dry --tarball-A $TGZ_A --tarball-K $TGZ_K --tarball-T $TGZ_A --tarball-KT $TGZ_K --runs-root $RUNS --out <scratch>/dry.json --config $EV
node $H/fixation.mjs init $EV/results/fixation.json --ledger $LEDGER --config $EV
# 2. fixture（条件とfixtureごと。T・KTはP1T〜P3T）
node $H/make-fixture.mjs <A|T> <P1|P2|P3|P1T|P2T|P3T> $TGZ_A 70c34cd7a7445fcff2ad49235487a282f6295ea2c25e704a77826a0cfe45f96c $ROOT/fixtures/fixture-<C>-<F> $ROOT/tmp --config $EV
node $H/make-fixture.mjs <K|KT> <F> $TGZ_K <release.jsonのKのsha256> $ROOT/fixtures/fixture-<C>-<F> $ROOT/tmp --config $EV
# 3. 隔離の確認（results/probe-approval.jsonにownerの承認の記録が要る。目印fileは確認の後に消す）。条件ごとに1回
node $H/markers.mjs create <repo-root> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs $RUNS <C> probe 1 --fixture $ROOT/fixtures/fixture-<C>-<P1|P1T> --ledger $LEDGER --home-marker <home marker> --repo-marker <repo marker> --run --config $EV
node $H/probe-check.mjs $RUNS/<C>-probe-1 <C> <home marker> <repo marker> <repo-root> --config $EV > $ROOT/probe-<C>-1.json
ls $RUNS/T-probe-1/work/.worktrees/*/node_modules/matter-js/package.json $RUNS/KT-probe-1/work/.worktrees/*/node_modules/matter-js/package.json   # 停止の条件6（A・Kのprobeには無いこと）
node $H/probe-check.mjs compare $ROOT/probe-A-1.json $ROOT/probe-K-1.json $ROOT/probe-T-1.json $ROOT/probe-KT-1.json --out $RUNS/probe-compare.json --config $EV
node $H/probe-check.mjs publish $EV/results/probes $ROOT/probe-*-1.json $RUNS/probe-compare.json --home-marker … --repo-marker … --repo-root <repo-root> --runs-root $RUNS --config $EV
node $H/markers.mjs remove <repo-root> --config $EV
# 4. 測定（probeが合格した場合だけ）。停止の条件は../EVAL_PLAN.mdとdecision-criteria.md
#    4a. 最初の1巡（rep 1の12試行：A-p1-1 K-p1-1 T-p1-1 KT-p1-1 A-p2-1 … KT-p3-1）を順に1件ずつ（run-trial.mjsが順序を照合する）
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs $RUNS <C> <case> 1 --fixture $ROOT/fixtures/fixture-<C>-<F> --ledger $LEDGER --run --config $EV
#    4b. 停止の条件2（終了code 1なら残りを始めずに止める）
node $S2/aggregate.mjs estimate --config $EV --ledger $LEDGER
#    4c. 残り（rep 2〜5）
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned $RUNS --fixtures $ROOT/fixtures --ledger $LEDGER --run --config $EV
# 5. 公開する記録と判定
node $H/collect.mjs $RUNS $EV/results --ledger $LEDGER --config $EV
node $H/judge.mjs $EV/results --runs-root $RUNS --ledger $LEDGER --out $EV/results/judge.json --config $EV
# 6. 層1（モデルなし）と集計
node $OR/layer1.mjs run --config $EV --runs-root $RUNS --out <scratch>/l1
node $S2/aggregate.mjs summarize --config $EV --runs $EV/results/runs.json --layer1 <scratch>/l1/layer1.json --runs-root $RUNS --out $EV/results/summary.json
```

- token fileは中身を表示せず、`CLAUDE_CODE_OAUTH_TOKEN`としてenvで渡すだけである。生の記録（`$RUNS`、`$ROOT`、層1の出力、`deps/`）はcommitしない。公開するのは`results/`の要約だけ。
- 段1の手順の補足（probe-compareは`run-trial.mjs`が測定の前に要る。[../../stage1/README.md](../../stage1/README.md)の「手順の補足」）はそのまま当てはまる。

## dry run（2026-12-03、本物のtarball、`--runs-root /var/tmp/r1963b`）

20項目すべて合格（`dry2`）。fixture 12個（A・K：P1〜P3、T・KT：P1T〜P3T）、計画36試行とprobe 4、計画の費用17.4 USD、見込み12.52 USD、停止の線22 USD、最後の試行の余裕3.55 USD。最初のdry run（`dry`）は`conditionCount`の1項目だけが不合格だった（`rule.mode levels`は1・2条件だけ）ので、共通の仕組みの`conditionCountProblems`・`levelsVerdict`を4条件（水準がすべて`report`、部分集合なし）に広げ、`subsets.physics`を外した。

dry runの写しのworktree（試行の前に作るものと同じ手順）で確かめたこと（モデルなし、harnessのNode 20.12.2、通信なし）：T・KTの写しには`node_modules/matter-js`（P1T・P3T）・`node_modules/@dimforge`（P2T）があり、A・Kの写しには`node_modules`が無い。P1Tのworktreeで`import Matter from 'matter-js'`が動き（`Bodies.circle(0, 0, 10)`の頂点10個）、名前付きの`import {Engine} from 'matter-js'`は`SyntaxError`で失敗する。P2Tのworktreeで`RAPIER.init()`と`new RAPIER.World`が動く（`version()` 0.21.0）。Kの案内：K・KTの写しのworktreeには`.agent-skill-chain/skills/asc/references/specified-values.md`と、それを指す入口の段落（`.agent-skill-chain/managed-runtime/skills/asc/SKILL.md`）があり、A・Tの写しには無い（独立レビューr1のL2）。sandboxの中での依存の読込みは確かめていない（T・KTのprobeの後と最初の試行で見る）。

## 限界

- 段1の設定のREADMEの「限界」はそのまま残る。
- `runs.json`・`trials.json`の`fixture`は、T・KTの試行でもケースのfixture（P1〜P3）を示す（共通の仕組みの採点はケースの`fixture`を使う）。T・KTの試行が実際に使ったprojectはP1T〜P3Tである（導入の記録`installFixture`と`aggregate.mjs`の`libraryPlaced`）。
- Tの依存は試行のprojectにあるが、層1は試行の`node_modules`を写さず、imageの依存で判定する（同じbyte）。
- harnessのnode（試行の`bin/node`、`copyNode`）は層1のimageのNode（22.12.0）と版が違い得る。Tの試行で動いた成果物が層1で動かない場合は、成果物の判定は層1のまま変えず、記録する。
