# #1965 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す。

**状態：固定（2026-12-01）。** 固定の後に計画・規則・設定を変えない。

- 固定のcommit：`7cae8d07fc28f49f0741df1d3db659835d477bb8`（`results/fixation.json`の`fixedAtCommit`。台帳は`/private/var/tmp/r1965/ledger/ledger-1965.jsonl`、runs rootは`/var/tmp/x1965`。どちらも公開しない）。固定の前のdry run（モデル無し）：`results/dry-run.json`（sha256 `6c1411e48339d9fd39af96c83940a6821cc29d305a1a58c5c9b8cf6a987cebda`、22項目すべて合格）と`results/dry-run.txt`（sha256 `acc3addc58e78dce2f8dda6771091c2d7bdc096db7fcef7c6f3d4ebb5793bff1`）。
- `conditions.json`は`extends`で#1932の設定（`../../1932-asc-overhead/config`）を使い、変えたfieldだけを持つ（[EVAL_PLAN.md](../EVAL_PLAN.md)の「3条件」）。`cases.json`は#1932のもの（このdirectoryに無いので土台から読む）。
- `release.json`：N（release v0.5.190）とC（候補のtarball）。`run-order.json`：N,C,O → C,O,N → O,N,C。
- `decision-criteria.md`：採否の規則（`rule.mode: "reduction"`）。
- `check-rates.mjs`：確認の実施率（報告だけ）。`fixedExtra`で固定する。
- `hidden`：#1932の隠した試験へのsymlink（写さない）。
- `results/`：固定の記録・dry run・probe・台帳・採点・判定・確認の実施率。

状態は[../README.md](../README.md)に書く。
