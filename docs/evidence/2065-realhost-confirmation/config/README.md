# #2065 実Hostでの確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`d4335a1f66fe38525e60d946d8d9d036a762c867`。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- 準備のdry run（モデルなし）：`results/dry-run.json`・`results/dry-run.txt`、`pass: true`。
- 基底：`../../2056-reach-confirmation/config`（`extends`）。条件はA（release v0.5.244）とB（release v0.5.268）。どちらも既定の導入。
- fixture：WR・CD（`fixtures/`、sha256で固定）、W・M（#2056）、C0（#2039）。
- `rule.mode`は`report`：共通の仕組みは記録だけを作り、判定は[score/realhost.mjs](score/realhost.mjs)が行う。#2063のI1は[notify/run-notify.mjs](notify/run-notify.mjs)が別に記録と判定をする。
- runs rootは`/var/tmp/r65`、状態は`/private/var/tmp/asc-2065`（台帳`ledger/ledger-2065.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
