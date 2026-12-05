# 設定の記録（#2089）

固定の記録のcommitは、計画の固定と`prepare`の後にここへ書く（`run-trial.mjs`が照合する）。

| file | 内容 |
| --- | --- |
| `conditions.json` | `../../2056-reach-confirmation/config`を`extends`する。A（v0.5.288）・B（v0.5.289）、fixture P、予算（4 USD）、`allowLocalBinding`、dry runの差の期待 |
| `release.json` | A・Bのtarballとsha256（SHA256SUMS・GitHubのasset digest・手元の計算が一致） |
| `cases.json` | B2、PN3、PN5、PN6の依頼 |
| `run-order.json` | 実行の順序 |
| `decision-criteria.md` | 判定の規則（手で読む） |
| `score/perf.mjs` | 機械の記録（読んだSkill、測ったか、token、時間、費用、権限）。`score/selftest.mjs`が試験 |
| `guarded-run.mjs` | #2056のguarded-runの写し。違反の検査は#2056のscorerを使い、port 3000の確認を足した |
| `dev-server-check.mjs` | 開発サーバーを試行と同じsandboxの中で起動・測定できることの、モデルなしの確認 |
| `plan-fixation.mjs` | 計画の固定（`results/plan-fixation.json`） |
| `run-paid.sh.txt` | 準備・実行・再開の手順 |
| `fixtures/P` | fixture P（遅い開発サーバー） |

## 固定のcommit

計画の固定（`results/plan-fixation.json`）のcommit：`422d59058955137a609affd8544051a8769e9489`。共通の仕組みの固定（`results/fixation.json`の`fixedAtCommit`）も同じcommit。`prepare`（0 USD）の結果：dry run全項目合格（`results/dry-run.json`）、`dev-server-check`はA・Bとも合格（`results/dev-server-check-{A,B}.json`）。
