# 設定の記録（#2104 試行2）

固定の記録のcommitは、計画の固定後に`run-paid.sh.txt prepare`の指示に従ってここへ書く（未実施）。

## 計画の固定（2026-12-05、版B = v0.5.288）

- 版B：`v0.5.288`（tag commit `605643831e7929f94c25294f5e7a8bab30a3cb39`）。tgzのsha256 `13217b52…09f2b`はSHA256SUMS・GitHubのasset digest・ローカルの計算で一致。
- 計画の固定：`results/plan-fixation.json`（commit `2932addfb7d868fd06e22518762a92bb31a32e25`で固定）。`results/fixation.json`はその後に`prepare`が作った。
- モデルなしの確認：dry runの全check合格（pinnedTarballs・runtimeVersionsAsPinned含む）、delegation-dry-runはC1 AUTHORIZED・C2 AUTHORIZED・C3 DENIED。
