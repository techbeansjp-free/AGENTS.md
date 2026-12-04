# #2067の再確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は`../RESULTS.md`、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 基底：`../../2065-realhost-followup/config`（`extends`。その基底は`../../2065-realhost-confirmation/config`）。偽の`gh`、試行のgit、toolの水準XAを引き継ぐ。
- この設定で変えたもの：release（Bをv0.5.281）、事例（C1と、新しいsessionのC2。`cases.json`）、fixture CDの委任の記録（`fixtures/CD/delegation.md`）、予算、`guarded-run.mjs`（C2をC1と同じく読む、`--only`）、採点器（`score/recheck.mjs`）、follow-upの複製（`followup/crlf-report.mjs`。共通の仕組みは設定のdirectoryの中のmoduleしか受け付けない）。
- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`c1674202c6cf77d58e485fe7c2b419f39b41c71e`（1回目）。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- runs rootは`/var/tmp/r67r`、状態は`/private/var/tmp/asc-2067r`（台帳`ledger/ledger-2067r.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
