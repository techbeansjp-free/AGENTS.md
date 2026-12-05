# 設定の記録（#2089 再確認）

固定の記録のcommitは、計画の固定と`prepare`の後にここへ書く（`run-trial.mjs`が照合する）。

| file | 内容 |
| --- | --- |
| `conditions.json` | `../../2089-perf-complaint-realhost/config`を`extends`する。B（2回目はv0.5.299）だけ、起動設定の許可規則（`toolLevels.XA.sandbox.permissions`）、`cells.B`のhookの一覧、残りの予算（`priorSpend`、2回目の上限1.97 USD） |
| `release.json` | v0.5.299のtarballとsha256（1回目はv0.5.297） |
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

**2回目**：共通の仕組みの固定（`results/fixation.json`の`fixedAtCommit`）：`423a1a9d8c5a301f5047acad040c86c544b53654`（計画の固定`results/plan-fixation.json`も同じcommitで記録）。最初の2回目の固定（`549ea5a51`）は、計画レビュー（`host-session claude`、opus、diff sha256 `38b05320…`、High・Mediumなし、Low 5件）のLowの反映で無効にし、固定し直した。`prepare`（0 USD）の結果：dry run全項目合格（新しい`probeHooksDeclared`・`probeWorktreeIssue`を含む。宣言されたhookはNotification・PostToolUse・PreToolUse・SessionStart・UserPromptSubmitで、すべて`expectHooks`か`allowHooks`にある）、`dev-server-check`合格（v0.5.299で再実行）。

**1回目**（記録は`results/attempt1/`）：

共通の仕組みの固定（`results/attempt1/fixation.json`の`fixedAtCommit`）：`2b6c17f65b8e7d287b4e68d2e7668cf4cb693466`。最初の固定（`88151be82`）は計画レビューの指摘（M1〜M3・Low）の反映で無効にし、`fixation.json`を外して固定し直した。`prepare`（0 USD）の結果：dry run全項目合格、`dev-server-check`合格（再生13件が全部通る、変数・`| tail`の6件は拒否、`/dev`への書込みはEPERMでファイルが作られない）。
