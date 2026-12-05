# #2104 実Hostでの確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は`../RESULTS.md`、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 基底：`../../2067-realhost-recheck/config`（`extends`。その基底は`2065-realhost-followup`、`2065-realhost-confirmation`、`2056-reach-confirmation`）。偽の`gh`、試行のgit、toolの水準XAを引き継ぐ。
- この設定で変えたもの：release（Bをv0.5.285）、事例（C1・C2に、対照のC3を足した。`cases.json`。偽の`gh`のruleset 1件の応答`g25`）、fixture CDの委任の記録（`fixtures/CD/delegation.md`）、記録の無いfixture CN（`conditions.json`）、予算、採点器（`score/recheck.mjs`。PR #2103のCodeRabbitの4件を是正。`score/selftest.mjs`）、Part Cの対話の手順（`notify/`。#2067の追加の確認のX1をauto modeにした）。`guarded-run.mjs`・`followup/crlf-report.mjs`は#2067の再確認の写し（説明の行だけ足した）。
- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`94d499d031c5c89a7b200dbef4cbf4dbd6047819`（1回目、計画の独立レビューの前）。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- runs rootは`/var/tmp/r2104`、状態は`/private/var/tmp/asc-2104`（台帳`ledger/ledger-2104.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
