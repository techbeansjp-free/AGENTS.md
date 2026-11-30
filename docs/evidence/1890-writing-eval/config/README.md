# #1890 の設定（共通の測定の仕組み）

[../../shared-harness/](../../shared-harness/)に渡す設定のdirectory。判定の規則は[decision-criteria.md](decision-criteria.md)、計画の正本はPhase 0の[plan.md](../../1890-writing-expression/plan.md)。導入・水準W・隔離・probeの手順は、#1876の設定（[../../1876-motion-eval/config/](../../1876-motion-eval/config/)）を`extends`で継ぎ、写していない（fixtureと条件は`null`で消して置き換えた）。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | 条件K・B、7つのfolder（fixture FW1〜FW7。中身は[../cases/](../cases/)と同じ）、予算、読込みの報告の水準 |
| [cases.json](cases.json) | 依頼W1〜W7 |
| [run-order.json](run-order.json) | 実行の順序 |
| [release.json](release.json) | 条件ごとのtarballのsha256 |
| [decision-criteria.md](decision-criteria.md) | 判定の規則 |
| [layers/](layers/) | 層1のgold、層2の校正の組と対応表 |
| `results/` | 固定の記録・probeの承認と記録・公開する結果 |

## 固定

固定の記録のcommit：`8838959fb77110184b67c84b726711f87d071007`（`fixation.mjs init`、2026-11-30、台帳id `b12027a5-72b2-4903-9f29-7c79e939f571`、台帳はscratchの`r1890/run/ledger/ledger-1890.jsonl`）。計画の独立レビュー3回の是正の後。

## 実行（記録用）

```text
# dry run（モデルを呼ばない）
node docs/evidence/shared-harness/dry-run.mjs <scratch>/dry --tarball-K <candK>/package/agent-skill-chain-0.5.162.tgz --tarball-B <rel162>/agent-skill-chain-0.5.162.tgz --out <scratch>/dry.json --config docs/evidence/1890-writing-eval/config
```

## 実行した手順

```text
# 実行した手順（2026-11-30。<scratch>はr1890/run、台帳は<scratch>/ledger/ledger-1890.jsonl）
H=docs/evidence/shared-harness; EV=docs/evidence/1890-writing-eval/config
node $H/make-fixture.mjs <K|B> <FW1..FW7> <tarball> <sha256> <scratch>/fixtures/fixture-<C>-<F> <scratch>/tmp/<C>-<F> --config $EV
node $H/markers.mjs create <repo-root> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat <ownerのfile>)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs <scratch>/runs <C> probe 1 --fixture <scratch>/fixtures/fixture-<C>-FW1 --ledger <ledger> --home-marker <m> --repo-marker <m> --run --config $EV
node $H/probe-check.mjs ... ; node $H/probe-check.mjs compare ... ; node $H/probe-check.mjs publish $EV/results/probes ... ; node $H/markers.mjs remove <repo-root> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat <ownerのfile>)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned <scratch>/runs --fixtures <scratch>/fixtures --ledger <ledger> --run --config $EV
node $H/run-all.mjs replacements ...   # 0件
node $H/fixation.mjs check $EV/results/fixation.json --config $EV
node $H/collect.mjs <scratch>/runs $EV/results --ledger <ledger> --config $EV
node $H/judge.mjs $EV/results --runs-root <scratch>/runs --ledger <ledger> --out $EV/results/judge.json --config $EV
node --test docs/evidence/1890-writing-eval/layer1/calibrate.test.mjs   # 道具の表のshasum -cとともに
node $H/text-check.mjs batch --gold $EV/layers/gold.json --runs-root <scratch>/runs --runs $EV/results/runs.json --materials-root docs/evidence/1890-writing-eval/cases --out $EV/results/layer1.json
node docs/evidence/1890-writing-eval/layer1/blind-confirm.mjs make $EV/results/layer1.json <sheet.md> <key.json>   # 決定をcommitしてから back
node docs/evidence/1890-writing-eval/layer3/pair-input.mjs --runs $EV/results/runs.json --runs-root <scratch>/runs --out <input.json>
node $H/blind-pairs.mjs make --input <input.json> --seed 1890-layer3-owner --pairs <layer3-pairs.json> --key <owner-key.json>   # sha256はresults/layer3-commit.json
node docs/evidence/1890-writing-eval/layer3/owner-page.mjs <layer3-pairs.json> <owner-page.html>   # 非公開のArtifact、db rules root admin
ASC_EVAL_ALLOW_PAID=1 node $H/pair-judge.mjs run --pairs <layer3-pairs.json> --evaluator claude --model opus --token-file <ownerのfile> --cap-usd 4 --reps 2 --swap-even-reps --out <claude.jsonl> --work <empty>
ASC_EVAL_ALLOW_PAID=1 node $H/pair-judge.mjs run --pairs <layer3-pairs.json> --evaluator codex --codex-model gpt-6.2-sol --reps 2 --swap-even-reps --out <codex.jsonl> --work <empty>
cat <claude.jsonl> <codex.jsonl> > $EV/results/layer2-apply.jsonl
node docs/evidence/1890-writing-eval/decide/decide.mjs --results $EV/results --out $EV/results/decision-interim.json
# ownerの答えの後：results/owner-answers.json（保存先answers/owner）とowner-key.jsonをcommitし、decide.mjsを再実行する
```
