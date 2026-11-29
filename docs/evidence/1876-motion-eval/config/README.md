# #1876 段階1の設定（共通の測定の仕組み）

[../../shared-harness/](../../shared-harness/)に渡す設定のdirectory。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | 条件M・A、6つのproject（fixture）のfile、水準W、予算、読込みの報告の水準 |
| [cases.json](cases.json) | 依頼m01〜m06 |
| [run-order.json](run-order.json) | 実行の順序 |
| [release.json](release.json) | 条件ごとのtarballのsha256 |
| [decision-criteria.md](decision-criteria.md) | 判定の規則 |
| `results/` | 固定の記録・probeの承認と記録・公開する結果 |

## 固定

固定の記録のcommit：未記録（`fixation.mjs init`の後にここへ書く）。

## 実行（記録用）

```text
# dry run（モデルを呼ばない）
node docs/evidence/shared-harness/dry-run.mjs <scratch>/dry --tarball-M <candM>/package/agent-skill-chain-0.5.143.tgz --tarball-A <rel143>/agent-skill-chain-0.5.143.tgz --out <scratch>/dry.json --config docs/evidence/1876-motion-eval/config
```
