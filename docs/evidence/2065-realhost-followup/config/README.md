# #2067の追加の確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は`../RESULTS.md`、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 基底：`../../2065-realhost-confirmation/config`（`extends`）。fixture CD、偽の`gh`、試行のgit、toolの水準XAを引き継ぐ。
- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`61b6c3a778a5d1da6b9029f3fe7d38a8390fff18`。
- 固定し直し（独立レビューM4）：最初の固定（commit `34fad744`、dry runはcommit `123de1dd`）の後、計画の独立レビューの指摘（H1・H2・M1〜M3、Low）で固定したfileを直した。どの試行も始める前に、状態の`dry`と`ledger`を明示した絶対pathで消し、`results/`の固定とdry runの記録を消して、`plan-fixation.mjs record`と`prepare`をやり直した。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- `rule.mode`は`report`（基底のまま）：共通の仕組みは記録だけを作り、判定は[score/followup.mjs](score/followup.mjs)が行う。I1・X1は[notify/run-interactive.mjs](notify/run-interactive.mjs)が別に記録と判定をする。
- runs rootは`/var/tmp/r67f`、状態は`/private/var/tmp/asc-2067f`（台帳`ledger/ledger-2067f.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
