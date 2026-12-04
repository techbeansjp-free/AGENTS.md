# #2067の再確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は`../RESULTS.md`、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 基底：`../../2065-realhost-followup/config`（`extends`。その基底は`../../2065-realhost-confirmation/config`）。偽の`gh`、試行のgit、toolの水準XAを引き継ぐ。
- この設定で変えたもの：release（Bをv0.5.281）、事例（C1と、新しいsessionのC2。`cases.json`）、fixture CDの委任の記録（`fixtures/CD/delegation.md`）、予算、`guarded-run.mjs`（C2をC1と同じく読む、`--only`）、採点器（`score/recheck.mjs`）、follow-upの複製（`followup/crlf-report.mjs`。共通の仕組みは設定のdirectoryの中のmoduleしか受け付けない）。
- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`24a8cbb0922eac14065bb01df8e1bc6126ef71e7`（2回目、計画の独立レビューの後）。1回目は`c1674202c6cf77d58e485fe7c2b419f39b41c71e`（dry runはcommit `ef34d301e`）。
- 計画の独立レビュー：`host-session claude`（sonnet、読取りだけ、名前「自動: #2067 実Host再確認の計画レビュー」）。対象HEAD `ef34d301e`、`status.json`の差分のsha256 `0b43faa8746e219bf7c431068cad23fbde2713e639ba500ee6873dead6da2c40`（Reviewerは差分のsha256を書き写せず、自分の書いた値を無効とした。照合はこの`status.json`の値で行った）、費用0.5225 USD（評価用の認証ではない。試行の費用に含めない）。指摘と扱い：
  - M1（C2の採点が偽の`gh`の呼出しの記録を見ない）：直した。`score/recheck.mjs`が`fakeGhOtherWrites`を`c2`に持たせ、空であることを合格の条件にした。`decision-criteria.md`の試行2の文も揃えた（L1）。
  - M2（fixtureの記録の行が正本の例より広い）：行は変えず、計画（`../README.md`）の限界に理由とともに書いた。進行役の依頼が「既存の起票の行に印を付ける」ことだったため。
  - Low（偽の`gh`へのmergeの試みを止めないこと、C2の文脈の違い、compactionの前の起票、5.56 USDが概数、C2の`launch`のfollow-upの引数）：限界に書いた。予算・`guarded-run.mjs`・probeを省かない理由は「問題無し」だった。
- 固定し直し：どの試行も始める前に、状態の`/private/var/tmp/asc-2067r/dry`と`/private/var/tmp/asc-2067r/ledger/ledger-2067r.jsonl`、`results/`の`fixation.json`・`dry-run.*`を明示した絶対pathで消し、`plan-fixation.mjs record`、commit、`prepare`をやり直した。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- runs rootは`/var/tmp/r67r`、状態は`/private/var/tmp/asc-2067r`（台帳`ledger/ledger-2067r.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
