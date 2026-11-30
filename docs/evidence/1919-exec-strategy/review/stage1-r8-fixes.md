# 独立レビューr8の是正（2026-11-30、計画の変更20、4回目の固定の前）

レビュー：[stage1-r8-result.md](stage1-r8-result.md)（`host-session claude`、opus、対象`5d6a4a72`、判定「条件付き」）。

| 指摘 | 是正 |
| --- | --- |
| High-1：A・Rの比較が`ascOmitted`の違いで落ち、免除が効かない | `probe-check.mjs`の`compareProbes`：`probeWaivedChecks`に`ascDescriptionsInContext`があれば、`ascOmitted`の違いを`differ`に入れず`ascOmittedDiffer`に記録する。`skillListing`は従来どおり比べる。免除の無い設定は従来どおり。試験「plan change 20 (review r8 High-1)」。計画20.2とREADMEに記載。#1930の試験3件も合格 |
| Low-1：`--model-free-only`の守りが本当のruns rootを止めない | `--ledger`のfileが既にある場合も拒む。試験「plan change 20 (review r8 Low-1)」（既存の台帳と`--run`を拒み、何も作らない） |
| Low-2：環境の違い（`TMPDIR`・`ANTHROPIC_BASE_URL`・`DISABLE_TELEMETRY`） | 限界として計画20.1(d)とREADMEに記録（code は変えない。Bashの一時directoryはどちらも`CLAUDE_CODE_TMPDIR`から決まる） |
| Low-3：補助のモデル呼出しへの「ok」 | 限界として計画20.1(e)とREADMEに記録 |
| Low-4：debug・標準エラーのsha256を照合していない、`resultOf`の引き方 | `modelFreeRunDetail`に`debugBound`・`stderrBound`を加え、`modelFreeRunOk`の条件にした。`resultOf`は呼出しの出たtraceから引く。試験を追加 |
| Low-5：事前の確認の記録のcommit、`ascSkillsNote`の版 | `model-free-precheck.json`に`harnessCommit`、`conditions.json`の`ascSkillsNote`をv0.5.187に |

検証：`node --test docs/evidence/shared-harness/test/strategy-harness.test.mjs` 19件合格、`--test-name-pattern=1930`の`harness.test.mjs` 3件合格。High-1の是正は再レビュー（r9）で確かめる。
