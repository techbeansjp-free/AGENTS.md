# 設定の記録（#2089 再確認）

固定の記録のcommitは、計画の固定と`prepare`の後にここへ書く（`run-trial.mjs`が照合する）。

| file | 内容 |
| --- | --- |
| `conditions.json` | `../../2089-perf-complaint-realhost/config`を`extends`する。B（v0.5.297）だけ、起動設定の許可規則（`toolLevels.XA.sandbox.permissions`）、残りの予算（`priorSpend`、上限2.26 USD） |
| `release.json` | v0.5.297のtarballとsha256 |
| `cases.json` | B2だけ（最初の確認と同じ依頼） |
| `run-order.json` | B2を2回 |
| `denied-commands.json` | 最初の確認で拒否された19件。`dev-server-check`が再生する |
| `dev-server-check.mjs` | 試行と同じ起動の引数で、開発サーバーの起動・測定と19件の再生、`/dev`への書込みの確認（モデルなし） |
| `score/perf.mjs` | 最初の確認の写し（機械の記録） |
| `guarded-run.mjs` | 最初の確認の写し |
| `plan-fixation.mjs` | 計画の固定（`results/plan-fixation.json`） |
| `run-paid.sh.txt` | 準備・実行・再開の手順 |

判定の規則（`decision-criteria.md`）は最初の確認のものを使う（`extends`の基底）。

## 固定のcommit

共通の仕組みの固定（`results/fixation.json`の`fixedAtCommit`）：`88151be8234d88ba71f289c46f71bab6e3f8f8f4`。`prepare`（0 USD）の結果：dry run全項目合格、`dev-server-check`合格（再生13件が全部通る、`/dev`への書込みはEPERMでファイルが作られない、壁時計約258秒）。

注記：固定した`conditions.json`の`stage`の文は「`/dev/null`」と書いているが、実際の許可は`/dev`（`toolLevels.XA.sandbox.permissions`と`note`が正。`/dev/null`だけでは通らないと分かった後に直し、`stage`の文だけ直し忘れた。固定の後は書き換えない）。
