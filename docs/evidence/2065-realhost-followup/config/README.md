# #2067の追加の確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は`../RESULTS.md`、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 基底：`../../2065-realhost-confirmation/config`（`extends`）。fixture CD、偽の`gh`、試行のgit、toolの水準XAを引き継ぐ。
- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：未記入（準備の段の後に書く）。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- `rule.mode`は`report`（基底のまま）：共通の仕組みは記録だけを作り、判定は[score/followup.mjs](score/followup.mjs)が行う。I1・X1は[notify/run-interactive.mjs](notify/run-interactive.mjs)が別に記録と判定をする。
- runs rootは`/var/tmp/r67f`、状態は`/private/var/tmp/asc-2067f`（台帳`ledger/ledger-2067f.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
