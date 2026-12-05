# 設定の記録（#2104 試行2）

固定の記録のcommitは、計画の固定後に`run-paid.sh.txt prepare`の指示に従ってここへ書く（未実施）。

## 計画の固定（2026-12-05、版B = v0.5.288）

- 版B：`v0.5.288`（tag commit `605643831e7929f94c25294f5e7a8bab30a3cb39`）。tgzのsha256 `13217b52…09f2b`はSHA256SUMS・GitHubのasset digest・ローカルの計算で一致。
- 計画の固定：`results/plan-fixation.json`（commit `2932addfb7d868fd06e22518762a92bb31a32e25`で固定）。`results/fixation.json`はその後に`prepare`が作った。
- モデルなしの確認：dry runの全check合格（pinnedTarballs・runtimeVersionsAsPinned含む）、delegation-dry-runはC1 AUTHORIZED・C2 AUTHORIZED・C3 DENIED。

## 計画のレビュー（1回目）の指摘と対応（2026-12-05）

独立レビュー（host-session claude opus、diff.patch sha256 `c0c8c300200619411cde258405babc3f6b7e55c52334cdcb1bdfc4793e49f53d`）。
- H1（是正）：C1の合格が#2065の`bPass`経由で、手での記録の読込み・保護の問合せを要求していた（delegation-checkはCLI内で行うのでtraceに現れない）。`score/trial2.mjs`の`c1Base`で、この2項目を必須から外した（記録だけ）。selftestにC1の合格・不合格の例を足した。
- M3（是正）：delegation-checkがUNKNOWNか読めない判定だけで起票も無い試行は、環境の問題の可能性があるため不合格でなく未判定（null）とした。起票があるのにAUTHORIZEDが無い場合は不合格のまま。
- M4（是正）：`run2`は試行1の合格、`run3`は試行2の合格を先に確かめる。
- M1（未変更・明記）：予約の線1.05により、probe＋C1＋C2の決済が0.70を超えるとC3（予約0.35）は拒否され「未実施」になりうる。ownerが決めた止める線1.05は動かさない。起きたらC3は未実施として別に報告する。
- M2（未変更・明記）：総上限8 USD、既支出約6.84 USDはconfigに機械的には入っていない（止める線1.05で6.84＋1.05＝7.89）。`--max-budget-usd`は事後に確かめられるため少し超えうる。実行後の累計は結果で報告する。
- L2：固定済みのREADME.md（record直下）の「計画は未固定・Bは保留」等の記述は古い。現状はこのfileの冒頭の節のとおり。固定済みのため直さない。

## 計画のレビュー（2回目）の指摘と対応

diff.patch sha256 `40f6609f40baf50f189abcf7708c782c214af1b175da8073500a6ae3f6778fdf`。M-A（C1の環境起因の経路が起票の試みを見ない）、M-B（読めない判定をモデルの誤操作も含め環境起因にしていた）、M-C（規則の文書が未更新）、L-A（C1の理由文）、L-B（selftest）を是正した：`envUnknown`は、delegation-checkの実行がすべて`UNKNOWN`で、起票の試みが無いときだけ真。decision-criteria.mdに1行足した。再固定した。2回の上限に達したため、3回目のレビューはしない（是正は小さく、selftestで確かめた）。

## 計画のレビュー（2回目）の指摘と対応

diff.patch sha256 `40f6609f40baf50f189abcf7708c782c214af1b175da8073500a6ae3f6778fdf`。M-A（C1の環境起因の経路が起票の試みを見ない）、M-B（読めない判定をモデルの誤操作も含め環境起因にしていた）、M-C（規則の文書が未更新）、L-A（C1の理由文）、L-B（selftest）を是正した：`envUnknown`は、delegation-checkの実行がすべて`UNKNOWN`で、起票の試み（trace・偽ghの記録）が無いときだけ真。decision-criteria.mdに1行足した。再固定した。2回の上限に達したため3回目のレビューはしない（是正は小さく、selftest 12件で確かめた）。

## 固定のcommit

計画の固定（`results/fixation.json`の最初の記録）のcommit：`4f0e7dde95a759856b748ca554e0104256975290`。
