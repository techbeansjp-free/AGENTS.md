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

固定の記録のcommit：（固定の後に書く）

## 実行（記録用）

```text
# dry run（モデルを呼ばない）
node docs/evidence/shared-harness/dry-run.mjs <scratch>/dry --tarball-K <candK>/package/agent-skill-chain-0.5.162.tgz --tarball-B <rel162>/agent-skill-chain-0.5.162.tgz --out <scratch>/dry.json --config docs/evidence/1891-graphic-eval/config
```
