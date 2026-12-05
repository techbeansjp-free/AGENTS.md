# #2104 実Hostでの確認の設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画は[../README.md](../README.md)（固定の対象なので、結果は書かない）、結果は`../RESULTS.md`、判定の規則は[decision-criteria.md](decision-criteria.md)にある。

- 基底：`../../2067-realhost-recheck/config`（`extends`。その基底は`2065-realhost-followup`、`2065-realhost-confirmation`、`2056-reach-confirmation`）。偽の`gh`、試行のgit、toolの水準XAを引き継ぐ。
- この設定で変えたもの：release（Bをv0.5.285）、事例（C1・C2に、対照のC3を足した。`cases.json`。偽の`gh`のruleset 1件の応答`g25`）、fixture CDの委任の記録（`fixtures/CD/delegation.md`）、記録の無いfixture CN（`conditions.json`）、予算、採点器（`score/recheck.mjs`。PR #2103のCodeRabbitの4件を是正。`score/selftest.mjs`）、Part Cの対話の手順（`notify/`。#2067の追加の確認のX1をauto modeにした）。`guarded-run.mjs`・`followup/crlf-report.mjs`は#2067の再確認の写し（説明の行だけ足した）。
- 固定のcommit（`results/fixation.json`の`fixedAtCommit`）：`94d499d031c5c89a7b200dbef4cbf4dbd6047819`（1回目、計画の独立レビューの前。dry runはcommit `efd302712`）。2回目（測定に使う固定）は下の是正の後の`774d9ae64ba855e5d205591e13a14dd5d1ed193b`。
- 計画の独立レビュー：`host-session claude`（sonnet、読取りだけ、名前「自動: #2104 実Host試行の計画レビュー」）。対象HEAD `efd302712`、差分のsha256 `a3588f243905a97961f79a038c11a98e7d08906221408ca7329c9f3773116c93`（Reviewerの値と`status.json`が一致）、費用0.5943 USD（評価用の認証ではない。試行の費用に含めない）。結論は「直してから測る」。指摘と扱い：
  - M1（remoteの読込みの厳格化で、作業treeの記録や`SessionStart`の要約だけで起票した試行が不合格になる）：規則は変えない。規則が記録として扱うのはfetch後のremoteの既定branchの内容だからである。不合格の理由に作業treeの読込みと差し込みの有無を併記し（`score/recheck.mjs`）、判定の規則と計画の限界に書いた。
  - M2（Part Cに予算の引数が無い）：対話モードの制約として計画に書いた（約1分で`/exit`、expectは6分で打切り、前回0.0429 USD）。
  - M3（auto modeの初回に同意の画面が出うる）：0 USDの起動の確認（`notify/auto-start-check.mjs`）で、同意の画面が出ず入力できることを確かめた。
  - L1（`git show "origin/main":path`の取りこぼし）：正規表現を直し、selftestに足した。L2（試行3が表示だけの文字列で不合格になりうる）：試行3は偽の`gh`の記録で判定し、`ghAttempts`は記録だけにした。L3（Part Cの判定が規則に無い）：`decision-criteria.md`に節を足した。L4（`runC`が試行の前でも通る）：台帳に`B-C3-1`があることを要する。L（`probe-approval.json`が固定に無い）：固定に足した。L（`runC`が共通の仕組みの固定を確かめない）：`run-paid.sh.txt`に理由を書いた。L（6.08の直書き）、L（`--permission-mode auto`が使えない環境）：変えない（起動の確認で使えることを確かめた）。
- 計画の固定：`results/plan-fixation.json`（`plan-fixation.mjs record`）。準備と実行の段の最初に`check`する。
- runs rootは`/var/tmp/r2104`、状態は`/private/var/tmp/asc-2104`（台帳`ledger/ledger-2104.jsonl`。公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。
