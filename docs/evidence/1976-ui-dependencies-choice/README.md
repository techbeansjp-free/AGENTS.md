# #1976 UIの依存の判断fileの中身の改訂と評価

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1976](https://github.com/techbeansjp-free/AGENTS.md/issues/1976)。前の評価：#1888の[第1回](../1888-frontend-tool-selection/README.md)（PR #1959）・[第2回](../1888-frontend-tool-selection/round2/README.md)（PR #1974）。配布物（`skills/`）は変えていない。採否はownerが結果を見て決める。

**状態：固定の前。**

| file | 内容（Issueの完了の基準との対応） |
| --- | --- |
| [diagnosis.md](diagnosis.md) | 判断fileのどこが選択に効いていないか（基準1） |
| [candidate/](candidate/ui-dependencies.md) | 改訂版の`ui-dependencies.md`（847 → 1,741 byte）と、条件Kのtarballを作る`build.mjs`、releaseとの差（`diff-rq.txt`） |
| [EVAL_PLAN.md](EVAL_PLAN.md)・[config/](config/README.md)・[config-pilot/](config-pilot/README.md) | #1888と同じ形の評価（A対K、固定した規則）の計画と設定（基準2） |
