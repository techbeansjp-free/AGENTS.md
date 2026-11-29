# モーションのreferenceの比較評価（#1876、段階1）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1876-motion-design](../1876-motion-design/README.md)）の評価計画を固定し、条件M（動きのreferenceと入口の1文を足した候補版）を作り、段階1（生成と層1）を実行するための記録。

| file | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 固定した評価計画（未決事項の扱い、条件、ケース、層、採否の規則、手順と停止） |
| [config/](config/) | 共通の測定の仕組みの設定（[decision-criteria.md](config/decision-criteria.md)が判定の規則） |
| [candidate/](candidate/) | 条件Mの差分（`motion.md`・`entry.txt`）と、候補版を作る`build.mjs` |
| [layer1/](layer1/) | 層1の道具（`observe.mjs`：containerのbrowserでの観測、`judge.mjs`：項目の判定、`run.mjs`：実行）と道具の校正（`test/`） |

## 状態

（作業中。下の節を更新する）
