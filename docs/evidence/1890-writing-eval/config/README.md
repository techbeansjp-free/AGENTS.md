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
