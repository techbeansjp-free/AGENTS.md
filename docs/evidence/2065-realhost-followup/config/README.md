# #2067の追加の確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は`../RESULTS.md`、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 基底：`../../2065-realhost-confirmation/config`（`extends`）。fixture CD、偽の`gh`、試行のgit、toolの水準XAを引き継ぐ。
- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`a4755c23f43f6a4a25dcee12dbff812faa09e4ec`（4回目）。3回目（1回目の実行）は`01532554931427b593d2363e8b12fafbf83ae6a4`。
- 固定し直し（独立レビューM4）：最初の固定（commit `34fad744`、dry runはcommit `123de1dd`）の後、計画の独立レビューの指摘（H1・H2・M1〜M3、Low）で固定したfileを直した。どの試行も始める前に、状態の`dry`と`ledger`を明示した絶対pathで消し、`results/`の固定とdry runの記録を消して、`plan-fixation.mjs record`と`prepare`をやり直した。2回目の固定（commit `61b6c3a7`）の後、是正の再レビュー（sonnet）の指摘M-2〜M-4・L-1・L-3を直し、同じ手順で3回目の固定をした。M-1（expectのproc内の`timeout`が効かない恐れ）は、無音の代役で`drain 3`が3,007 msで終わり、大域の`timeout`が60のままであることを確かめた（0 USD）ので、直していない。
- 1回目の実行の後の固定し直し：probe Bが`markerTag`（`2067f`）の誤りで不合格になった（[../README.md](../README.md)の「1回目のprobeの失敗による計画の変更」）。1回目の`dry`と`ledger`は、状態のdirectoryで`dry-attempt1`・`ledger-attempt1`へ移した。1回目の固定・dry run・台帳・probeの記録は`results/attempt1/`にある。`markerTag`、`caseConditions`、`capUsd`、runs rootを変え、`plan-fixation.mjs record`と`prepare`をやり直した（4回目の固定）。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- `rule.mode`は`report`（基底のまま）：共通の仕組みは記録だけを作り、判定は[score/followup.mjs](score/followup.mjs)が行う。I1・X1は[notify/run-interactive.mjs](notify/run-interactive.mjs)が別に記録と判定をする。
- runs rootは`/var/tmp/r67g`（1回目は`/var/tmp/r67f`）、状態は`/private/var/tmp/asc-2067f`（台帳`ledger/ledger-2067f.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
- 測定の後の変更（PR #2101のCI）：`score/followup.mjs`の注記の1行（`Re-review M-4: any trial …`）が、CIのsource検査（`scripts/check_source_quality.ts`の`:\s*any\b`）に当たった。注記の文だけを`Re-review M-4 -- every trial …`に直した（sha256 `7000d9fa…`→`2ee2ff5f…`）。コードは変えていない。直した後に`score/followup.mjs`だけを同じ記録で動かし直し、`results/followup.json`が`scorerSha256`を除いて同じであることを確かめた（`run-paid.sh.txt score`は、`collect.mjs`が集め済みのdirectoryを拒むので使えない）。このcommit以降の`plan-fixation.mjs check`と`fixation.mjs check`は、このfileの差を示す。測定に使ったbyteは、固定のcommit `a4755c23`で照らす。
