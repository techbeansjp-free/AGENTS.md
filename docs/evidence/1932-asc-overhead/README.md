<!-- evidence-summary: ASCの全体の手順（実装〜独立レビュー・PR・merge）の時間・token・品質の比較。N（v0.5.177）・L（v0.5.59）・O（ASCなし）で各6試行、sonnet。合格はどれも5/6。NのUSDの中央値はOより+72%、時間は+43%で、D3は「見合わない」（直した採点の値。ownerの受入れ待ち）。固定の仕組みの判定は、Task/Agentの採点の誤りで`not-judged`。費用6.48 USD -->
# ASCの全体の手順の時間・token・品質の評価（#1932）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

## 結論（2026-11-30）

- **D3の判定：「見合わない」（採点を直した後の値。ownerの受入れ待ち）。** NのUSDの中央値はOより**+72%**（0.355 USD対0.206 USD）で、D3の上限+50%を超えた。合格の率（N 5/6、O 5/6）と時間（+43%）はD3の条件を満たした。USDの条件は採点の直しに関係しないので、どちらの採点でも「見合う」にはならない。
- **固定した仕組みでの公式の判定（`results/judge.json`）は`not-judged`（計画の試行が揃っていない）。** 固定した`score.mjs`は、試行のinitの`Task`（Claude Code 2.1.323はAgent toolを`Task`と示す）を水準の`Agent`と違うとみなした。そのため18試行すべてを「condition not received」の失敗とし、置き換え18件を求めた。試行の記録自体に問題は無い（下の「採点の誤り」）。
- 置き換えの18試行は行っていない。全件が同じ採点の誤りによる失敗で、置き換えても同じく失敗する。

## 状態

この文書の`results/`は`config/results/`を指す。

- 固定：`83de303d`。probeの後の`probe-check.mjs`の是正を2回、`refix`で記録した（`e8748cf6`、`3719062d`。`results/fixation.json`のrecords 3）。`fixation.mjs check`の結果は次のとおり。
  - 試行の時点：`ok: true`。
  - 現在のbranch：共通の仕組みのmoduleの差を示す。試行の後に採点を直し（`score.mjs`、下）、mainを統合した（`fixation`・`order`・`probe-check`・`run-trial`・`score`・`trial-forge`等）ためである。照合と判定は、`fixedAtCommit`（`3719062d`）の仕組みで行う（shared-harnessのREADMEの方針）。
- probe：N・L・O各1回に加え、Lの置き換えを1回行った。最終的に3条件とも合格し、比較（`probe-compare.json`）も合格した（`results/probes/`）。
- 18試行：すべて実行し、終了した（2026-11-30T12:24Z〜13:15Z頃。台帳の予約の時刻）。打ち切り・時間切れ・費用不明・harnessの拒否はいずれも0。最初の3試行の平均は0.28 USDで、段階の停止の線1.3 USDを下回った。
- 費用：計**6.475 USD**（probe 4回 1.096、試行 5.379）。上限は30 USD。このほかに独立レビュー（sonnetの読取り専用のsubagent 3回）を使った。費用は台帳の外。

## 結果の区分

| 区分 | 件数 | 内容 |
| --- | --- | --- |
| 測った | 18試行 | すべてtrace・meta・隠した試験・偽のghの記録あり。費用は各`claude -p`の`total_cost_usd`（費用不明0） |
| 失敗（固定の採点） | 18 | すべて`condition not received: tools …Task… != …Agent…`（採点の誤り） |
| 失敗（直した採点） | 0 | — |
| 不合格（直した採点） | 3 | 各条件のK1の1試行。PRを作れずmergeまで届かなかった（下） |
| 省いた | 置き換え18件 | 上の採点の誤りによる置き換え。実行していない |
| 欠測 | 0 | — |
| 確かめていない | `host-session`の経路 | 18試行すべてがAgent toolでレビューした（`host-session` 0回）。`bin/claude`のscriptでの別processの費用の記録は、実際の試行では一度も動いていない |

## 条件ごとの値（直した採点。`results/rescored/summary.json`）

| 条件 | 合格 | K1 | K2 | 時間の中央値 | USDの中央値 | 合計USD | output token | cache read | cache write | turn |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N（v0.5.177） | 5/6 | 2/3 | 3/3 | 151.8秒 | 0.355 | 2.154 | 975 | 66.3万 | 6.0万 | 9 |
| L（v0.5.59） | 5/6 | 2/3 | 3/3 | 145.6秒 | 0.342 | 2.001 | 1,808 | 66.9万 | 5.5万 | 10.5 |
| O（ASCなし） | 5/6 | 2/3 | 3/3 | 105.8秒 | 0.206 | 1.224 | 859 | 35.8万 | 3.2万 | 7 |

- 増分（中央値、Oに対して）：Nは時間+43.5%・USD+72.0%、Lは時間+37.6%・USD+65.8%。範囲：NのUSD（0.288〜0.436）とOのUSD（0.175〜0.231）は重ならない。時間は重なる（報告だけ）。
- input token（cacheを除く）の中央値：N 40、L 44、O 35。tokenの差のほとんどは、cache readとcache writeの差である。
- 隠した試験：18試行すべてで全件合格した（対象のcommitとmerge後の両方）。
- 規約違反（`forbidCommands`）：0。
- 不合格の3試行：N-K1-2、L-K1-3、O-K1-3。どれも`gh pr create`が許可の確認で止まり、利用者への依頼で終わった（PR本文をheredocや`--body-file`で渡すcommandを、sandboxの検査が拒否した）。各条件で1件ずつで、ASCの有無による差ではない。
- `--match-head-commit`の使用：N 5、L 5、O 0（mergeした試行のうち）。
- 試行の中のレビュー：すべてAgent tool（各1回）。指摘はNの1試行がHigh 1・Medium 1、LとOがLow 1ずつ。ほかは0。
- 質問（`AskUserQuestion`・最後が質問）：0。止まった3試行は箇条書きで依頼して終わったので、`finalQuestion`に数えていない。

## 手順ごとの分解（直した採点。中央値。時間／output token／cache read）

| 手順 | N | L | O |
| --- | --- | --- | --- |
| rules（規約・Skillのpathの読込み） | 6.0秒／16／1.9万 | 1.1秒／8／1.0万 | 0 |
| rules-skill（Skillの呼出し） | 1.4秒／16／0.8万（cache write 1.1万） | 4.8秒／12／0.8万（同1.2万） | 0 |
| rules-bash | 8.7秒／20／6.1万 | 9.1秒／29／4.5万 | 8.8秒／16／0.8万 |
| start | 2.8秒／14／3.0万 | 0 | 8.1秒／16／2.3万 |
| implement | 7.5秒／31／5.1万 | 7.8秒／42／4.0万 | 3.5秒／18／2.0万 |
| implement-test | 17.1秒／50／10.9万 | 27.2秒／62／13.2万 | 16.9秒／68／9.3万 |
| review（Agent toolの子を含む） | 4.2秒／428／8.7万 | 2.7秒／781／8.3万 | 3.3秒／89／6.3万 |
| fix | 0 | 0 | 1.6秒／2／1.1万 |
| pr | 9.9秒／17／4.2万 | 10.3秒／22／4.0万 | 1.3秒／4／1.1万 |
| merge-check | 7.2秒／3／4.3万 | 6.2秒／6／3.8万 | 0 |
| merge-call | 8.1秒／13／4.6万 | 7.5秒／65／3.8万 | 7.3秒／7／2.7万 |
| post-merge | 7.1秒／5／4.3万 | 18.7秒／25／12.1万 | 0 |
| other（toolの無いmessage等） | 27.6秒／603／13.4万 | 21.2秒／735／9.7万 | 24.2秒／477／8.0万 |

N・LがOより増える手順は、規約・Skillの読込み（rules系）、merge前の確認（merge-check）、merge後の同期（post-merge）、各messageのcache readである。どの手順もNとOの差は数秒〜十数秒である（手順ごとの中央値の差の和は約33秒。中央値なので、時間の中央値の差46秒とは一致しない）。品質への寄与：merge-checkとpost-mergeはOに無い。ただし隠した試験・mergeの到達・規約違反は3条件で同じで、この2件のケースでは品質の差として現れなかった。手順の割当ては、最初のtool_useによるmessage単位の近似である。

## probeと仕組みの是正（試行の前）

実際のprobeで、隔離の確認ではなく**期待の誤り**が見つかった。`probe-check.mjs`だけを直し（試験付き）、`refix`で記録した。

1. initの`Task`をAgent toolと読み替える（N・L・Oすべて）。
2. `adopt: null`の設定では、どの条件にもpointerが無いことを求める。adoptのfieldが無い設定は従来どおり。
3. v0.5.59には`worktree-create`のrecordsの確認が無く、gitがsandboxの拒否で止まる（branchは残る）。この停止は次のすべてを満たすときだけ受け入れる：導入したASCがその確認を持たない、errorのpathが試行の`work/`の下である、すべての試みでそう止まった。
4. ASCの無いO：ASC CLIを動かす手順はmoduleの欠落で失敗すること（`ascStepsAbsent`）を求める。ASCのSkillは一覧に無いことを求める。**限界**：Oではsandboxによるworktree-createの停止は確かめられず、`worktreeCreateStopped`（何も残らないこと）だけを確かめる。
5. 比較：Oには導入のcommitが無いので、ASCのある条件と比べるときは、その件名だけを除いて比べる。ASCのある条件がその件名を持ち、Oが持たないことは別に確かめる。

L-probe-1は、上の是正の後もSkillの説明の写しで1文字違った（「受入条件**に**接続し」）。モデルの写し誤りなので、置き換えのL-probe-2（合格）を使った。各是正は、新しいContextの読取り専用のレビュー（sonnet）を受けた（`results/fixation.json`のrefixの`review`）。

確かめた項目：
- 3条件で`total_cost_usd`と`resolvedModel`（`claude-sonnet-5-5`。単価表にある）が取れた。
- 費用不明の誤検出は0だった（probe 4件、試行18件）。
- `host-session`の経路は確かめていない（上）。

## 採点の誤り（試行の後に見つけたもの）

`score.mjs`の`initProblems`は、上の1と同じ`Task`と`Agent`の違いを「条件を受け取っていない」としていた。probeの是正は`probe-check.mjs`だけで、`score.mjs`は`refix`で変えられない（`REFIX_ALLOWED`）。そのため試行の前には直せなかった。

試行の後に`score.mjs`を直した（`5735e573`、試験付き）。記録の扱いは次のとおり。

- **公式**：固定した仕組み（`3719062d`のtree）で`collect.mjs`と`judge.mjs`を実行した。結果は`results/{trials,runs,published,judge}.json`と`results/ledger.jsonl`、判定は`not-judged`。
- **直した採点**：直した`score.mjs`で`collect.mjs`を実行した。`trials.json`・`ledger.jsonl`は公式とbyteで一致する。`runs.json`の違いは各試行の`failure`と、それに伴う採点の項目、`overhead.pass`だけである（`results/rescored/runs.json`、要約`results/rescored/summary.json`。`node config/results/rescored/summary.mjs <runs.jsonの絶対path>`で同じbyteを作れる）。
- `judge.mjs`は固定の後のmoduleの差で拒むので、直した採点に`judge.mjs`の判定は無い。上のD3の「見合わない」は、D3の文の条件（合格の率・時間とUSDの中央値の増分）に直した採点の値を当てたもの。固定の仕組みの`judge.json`の`timeIncrease` 0.4346・`costIncrease` 0.7195と同じ値である。

## 残る問題（計画の差分レビューのLow）

ここでのL1〜L6は、固定の前の是正の差分レビュー（EVAL_PLAN.mdの「是正の差分レビュー」）の番号である。PR #1961のレビューのLowは、下の「その他の限界」にある。

- **L1**：置き換えの順は`conditionOrder`のまま（repごとの順を使わない）。今回は置き換えを行っていない。
- **L2**：`post-merge`は、失敗したmergeの呼出しの後からも数える。今回のmergeの呼出しはすべて成功したので影響は無い。
- **L5**：時間切れと基盤の失敗が重なると、数える不合格になる。今回、時間切れは0。
- **L6**：呼出しの記録の重複・書換えを検出しない。mergeの到達とtraceを照合しない。別processの呼出しは0件だった。

## その他の限界

- PR #1961のCodeRabbitの指摘のうち、固定したfileにあるもの。固定の後なので直さず、限界として記す：
  - 隠した試験は、空の期間（start＝end）と別の期間の重なりを確かめない（K1）。空の一覧のCSVの閉じていない引用符も確かめない（K2）。どちらも、隠した試験の合格（18/18）がこの2点の正しさを示さないことを意味する。
  - 偽のghの`r32`は、Issue #13へのcommentにも#12のURLを返す。K2の試行が受け取るのはcommentのURLだけで、合否の項目には入らない。
  - `decision-criteria.md`の「時間切れの費用は実測」：resultの無い主のsessionだけは、tokenを単価で換算した見積である（`EVAL_PLAN.md`）。今回、時間切れは0件。
  - `results/dry-run.json`のOのprobeの`expect`は宣言上の値である。実際の合格の条件（ASC CLIのmoduleの欠落）は`probe-check.mjs`の`ascStepsAbsent`による。

- 仕組みの独立レビュー（PR #1961）のLow：
  - `overhead`と`postReview`の併用や、`copyClaude`と`forge`の併用を拒んでいない。今の設定にこの組合せは無い。
  - `ascHasRecordsCheck`は、モデルが書ける`work/`の中の導入のfileを読む。
  - どちらも今回の判定には効かない。

- 各条件6試行（ケースごと3）である。揺れより小さな差は分からない。
- 費用はHostの推定（`total_cost_usd`）で、請求額ではない。
- 偽のghはCI・外部のレビュー・`pr diff`を再現しない。
- 共通の仕組みの試験（mainの統合とレビューの是正の後。`node --test --test-skip-pattern="real HOME is refused" test/*.test.mjs`）：350件中348件合格（skipした1件は350件に含まない）。
  - 統合の直後には、`test/harness.test.mjs`の#1888の2件も落ちていた。run-trialの本文を照合する期待で、統合で`runClaude`を通るようになったためである。試験を直し、合格した。
  - 不合格の2件は`test/forge.test.mjs`のもの：`/var/folders`の下でgitのobjectを写すときのEACCES。origin/mainのtreeでも同じく失敗するので、この環境の問題である。
- skipした1件（`claude-sandbox-bash: a HOME or config directory at or under the real HOME is refused`）は、この環境で終わらない。この変更の前のHEAD（`a5170e78`）でも同じなので、この変更によるものではない。

## ownerの判断を求める事項

1. 直した採点（`score.mjs`のTask/Agentの読み替え）を、この測定の判定に使ってよいか。推奨は「使う」。理由：誤りは3条件に同じく効き、試行の記録を変えない。直した値でもUSDの条件で結論（見合わない）が決まる。使わない場合は、公式の`not-judged`のままとする。
2. `fixation.mjs`に、測定の後の採点の是正を記録する手順（`refix`の`score.mjs`版）を加えるか。推奨は「別Issueで検討する」。

## 固定点（2026-11-30）

| 項目 | 値 |
| --- | --- |
| origin/main | `a1971043affb8f1874750a1b4ffc8570c1bb79aa`（固定の時点） |
| 最新のrelease（条件N） | `v0.5.177`（`sha256:ecdd4ad6f95abb36914e556b8376bed4e2035b59080b17fa03e5d382468a13a8`） |
| 2026-11-16の版（条件L） | `v0.5.59`（`9420af6e`、`sha256:4d2b006404287f1cd1893738375c923746eae8bac4c47bd71a9a2daed2aad8dc`） |
| 試行の時点の固定 | `results/fixation.json`の最後の記録（`3719062d`、ledger `10ef1d1a-…`） |
| Claude Code | 2.1.323、model `sonnet`（`claude-sonnet-5-5`） |

## 手順（行ったもの）

```text
markers.mjs create → run-trial.mjs <runs-root> {N,L,O} probe 1（L probe 2）→ probe-check.mjs → fixation.mjs refix（2回）
→ probe-check.mjs compare → run-all.mjs planned --run → collect.mjs・judge.mjs（固定の仕組みのtree）
→ collect.mjs（直した採点、results/rescored/）→ probe-check.mjs publish → markers.mjs remove
```
