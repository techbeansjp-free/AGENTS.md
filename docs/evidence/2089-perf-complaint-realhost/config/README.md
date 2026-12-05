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

（古い・無効）最初の計画の固定のcommit：`422d59058955137a609affd8544051a8769e9489`。共通の仕組みの固定（`results/fixation.json`の`fixedAtCommit`）も同じcommit。`prepare`（0 USD）の結果：dry run全項目合格（`results/dry-run.json`）、`dev-server-check`はA・Bとも合格（`results/dev-server-check-{A,B}.json`）。

## 再固定の手順（計画レビューの指摘の反映後）

計画レビュー（H1・H2・M1〜M4）の反映で計画と共通の仕組みが変わったので、古い`results/fixation.json`・`dry-run.*`・`dev-server-check-*.json`を外し、新しい状態（`ASC2089_STATE=/private/var/tmp/asc-2089b`、新しいledger）で`plan-fixation.mjs record`→`run-paid.sh.txt prepare`をやり直した。前のcommitの記録は履歴に残る。`results/probe-approval.json`（owner決定の記録）は実行の前にcommitする。

再固定（第2回）後の固定（`results/fixation.json`の`fixedAtCommit`）：`73b1cd1cebb01c43d515bb0c6a56585f784a8b04`。状態：`/private/var/tmp/asc-2089c`（run-paid.sh.txtの既定）。以前の2回の固定（`422d59058`、`8bf76bc40`）は無効。`prepare`（0 USD）の結果：dry run全項目合格、`dev-server-check`はA・Bとも合格（exit 0、hooksInstalled、壁時計約110〜120秒＝背景のserverの無操作90秒の待ちを含む）。
