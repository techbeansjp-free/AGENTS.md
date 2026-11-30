# #1965 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す。

- `conditions.json`は`extends`で#1932の設定（`../../1932-asc-overhead/config`）を使い、変えたfieldだけを持つ（[EVAL_PLAN.md](../EVAL_PLAN.md)の「3条件」）。`cases.json`は#1932のもの（このdirectoryに無いので土台から読む）。
- `release.json`：N（release v0.5.190）とC（候補のtarball）。`run-order.json`：N,C,O → C,O,N → O,N,C。
- `decision-criteria.md`：採否の規則（`rule.mode: "reduction"`）。
- `check-rates.mjs`：確認の実施率（報告だけ）。`fixedExtra`で固定する。
- `hidden`：#1932の隠した試験へのsymlink（写さない）。
- `results/`：固定の記録・dry run・probe・台帳・採点・判定・確認の実施率。

状態は[../README.md](../README.md)に書く。
