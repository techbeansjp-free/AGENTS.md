# 技法の選択のreferenceの比較評価（#1891）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1891-graphic-expression](../1891-graphic-expression/README.md)）の評価計画を固定し、条件K（技法の選択のreferenceと入口の1文を足した候補版）と条件B（現行のリリース版v0.5.162）を比べる記録。

| file | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 固定した計画（下書きから変えた点、層、手順、費用） |
| [config/](config/) | 共通の測定の仕組みの設定（[decision-criteria.md](config/decision-criteria.md)が判定の規則）、層1〜3の設定（`layers/`） |
| [candidate/](candidate/) | 条件Kの差分（`graphic.md`・`entry.txt`）と、候補版を作る`build.mjs` |
| [tools/](tools/) | Issueの小さな接続（`eval.mjs`：層1・見本のsheet・層2の表・採否の規則）と試験・層1の道具の校正（`test/`） |

SVGの検査そのものは共通の仕組みに足した（[shared-harness/README.md](../shared-harness/README.md)の「#1891で加えたもの」）。

## 状態

固定した（`25b0c4ab`、計画の独立レビュー3回の後）。測定中。
