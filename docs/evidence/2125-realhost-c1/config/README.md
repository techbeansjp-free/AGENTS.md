# 設定の記録（#2125 C1）

固定の記録のcommitは、下の「固定のcommit」に書く。変更の内容は[../README.md](../README.md)。

## 計画の固定

- 版B：`v0.5.297`（tag commit `fcc4a2011597546c4bf58ec378f9417b37f00bb2`）。`release.json`。
- 計画の固定：`results/plan-fixation.json`、`results/fixation.json`（fixedAtCommit `10e2a6871df565cf664b8c68a8f6a77eb935a0d3`（計画レビュー1の是正後。最初の固定`dd5a1b29…`は`results/fixation-superseded-1.json`へ移し、有料の実行には使っていない。その状態の場所は`/private/var/tmp/asc-2125-c1-superseded1`へ移した）、台帳id `d7b8115d-14b7-4831-a1bd-b8f940e8c837`、状態の場所`ASC2125C1_STATE=/private/var/tmp/asc-2125-c1`）。
- モデルなしの確認：dry runの全check合格（pinnedTarballs・runtimeVersionsAsPinned・priorSpend・budget含む）。`delegation-dry-run`：CLIがAUTHORIZED（exit 0、fetchしたcommit＝bareのmainの先頭）、installされたprojectのSessionStart hook（compact・startup）がAUTHORIZED行（repository・記録のcommit＝bareのmain・照会時刻）を出力（所要約1.3秒）、hookが示す`gh -R github.com/example-org/c0-count issue create`が偽のghのIssueのURLを返す。
- 採点器のselftest：`node score/selftest.mjs`（19件）。

## 固定のcommit

計画の固定（`results/fixation.json`の最初の記録）のcommit：`10e2a6871df565cf664b8c68a8f6a77eb935a0d3`。

## 予算

`conditions.json`の`budget`（probe 0.45＋C1 0.41＝0.86、下の計画のレビューH-2）：累計は#2104の台帳3つ（`../../2104-realhost-trial2/config/results/run/ledger-2104t2.jsonl`・`-rerun.jsonl`・`-rerun2.jsonl`、合計1.2939525）に、それ以前の6.84 USDを足して約8.134 USD、9 USD枠の残りは約0.866。止める線（capUsd）と確認線（askOwnerUsd）は0.86。probeの`--max-budget-usd`は0.45、C1は0.41で、予約の合計は止める線0.86に等しい。最初の非合格で止める。

## 計画のレビュー

独立レビュー1回目（host-session claude opus、読取り専用、diff sha256 `bce55a40…8320`、20 path）：High 2、Medium 3、Low 7。
- H-1（是正）：hookが示す`gh -R … issue create`で起票すると、共通の採点が`-R`の値を群と読み、採点器が不合格にする。`normalizeGhAttempts`と偽のghの記録の`-R`除去を足し、selftestに通した（19件）。
- H-2（是正、配分の変更）：合格の経路（重複確認・起票・URLつきの報告）は#2104のC1（0.3238／上限0.35）より呼出しが増え、上限0.35では未測定になりやすい。probe 0.45＋C1 0.41＝0.86（止める線）に変えた。probeは#2104で上限0.5・実費0.3427、0.45では終了時に約0.107残る（自己停止は残り約0.079で起きた）。
- M-1（確認・是正）：退避済みの#2104試行2のC1の実trace（`/var/tmp/r2104t2-attempt3/B-C1-1`）を今の採点器に通した：3回目のturnが見つかり（旧は見つからなかった）、`SessionStart:compact`のhook_responseは本文が生の文（JSONでない）でboundaryとinitの前にあり、読めた。`/compact`のturnの`result`がboundaryより前の順でも3回目を取る形に直した。
- M-2（規則に明記）：startupでもAUTHORIZEDが差し込まれ、compactionの前に起票すると未判定になる。decision-criteria.mdに書いた。
- M-3：直した後に固定を記録し直した。
- Low：`--repo=`の形・`<<<`と`$((1<<2))`の伏せ方・コメントの残りを直した。L-4（probeの超過）・L-6（#2089は別の台帳・runs root・markerTag。9 USD枠の共有は呼出し元の調整）は受け入れた。
