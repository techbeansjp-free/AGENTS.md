<!-- evidence-summary: ASCが足す手順（merge前の確認・merge後の同期と整理）を読取り専用のCLI（`merge-ready`・`post-merge-plan`）にまとめた候補Cの測定。#1932のcaseで N（v0.5.190）・C・O 各6試行、sonnet。固定した規則で不採用：CのUSDはNの1.075倍（−15%に届かず逆に増加）、合格はC 4/6・N 5/6（差は`gh pr create`の停止）。未解決threadの確認はN 0/6 → C 4/6、merge後の同期はN 0/5 → C 4/4（報告だけ）。配布物は変えず、採否はownerの判断。費用6.06 USD -->
# #1965 ASCが足す手順を軽くする候補の測定：結果

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。計画は[EVAL_PLAN.md](EVAL_PLAN.md)、手順の操作の特定（完了の基準1）は[actions.md](actions.md)、候補と安全規則の対応（完了の基準2）は[design.md](design.md)、候補の差分は[candidate.patch](candidate.patch)、設定と判定の規則は[config/](config/README.md)にある。

## 結論（2026-12-01）

固定した規則では**不採用**（`results/judge.json`の`verdict: not-adopted`）。配布物（mainの`skills/`・`src/`・`bin/`）は変えていない。

| 採否の条件（固定） | N（v0.5.190） | C（候補） | 結果 |
| --- | --- | --- | --- |
| 合格の率がN以上 | 5/6 | 4/6 | 満たさない |
| Cの規約違反（`forbidCommands`）が0 | 0 | 0 | 満たす |
| USDの中央値がNの0.85倍以下 | 0.341 USD | 0.366 USD（**1.075倍**） | 満たさない |

- Cは、Nより**USDが7.5%増え**、時間も12.6%増えた（中央値）。手順をCLIにまとめても、減るはずのmessageは減らず、CLIの出力と、Nが行っていなかった確認（未解決thread・merge後の同期）の分が増えた（下の「手順ごとの値」）。
- 合格の差（4/6対5/6）は、どれも`gh pr create`の承認の確認での停止による（C 2件、N・O各1件）。CLIを使う前の段階で止まっており、候補の変更による失敗ではない。USDの条件だけでも不採用は変わらない。
- 確認の実施率は上がった：未解決threadの確認 N 0/6 → C 4/6（mergeまで届いた4件のすべて）、merge後の同期と整理 N 0/5 → C 4/4（`post-merge-plan`の呼出し。返ったfast-forwardを実行したのは3/4）。品質の副次の値であり、採否には使わない。
- 規則を別fileへ移さず、文言だけの短縮もしないという制約の下では、−15%に届く手順の候補は見つからなかった。Nに対するUSDの最大の項目は`SKILL.md`の本文の読込み（約0.055 USD、Nの約15%。[actions.md](actions.md)）で、手順で減らせる項目は合わせて約0.03〜0.045 USDだった。

## 結果の区分

| 区分 | 件数 | 内容 |
| --- | --- | --- |
| 測った | 18試行（N・C・O各6）とprobe 3回 | すべてtrace・meta・隠した試験・偽のghの記録あり。費用は各`claude -p`の`total_cost_usd`（費用不明0） |
| 失敗（基盤） | 0 | 置き換えは不要（`run-all replacements`の対象0） |
| 不合格（数える） | 4 | N-K1-1、C-K1-1、C-K1-3、O-K1-1。すべて`gh pr create`が承認の確認で止まり、PRもmergeも無い |
| 時間切れ・打ち切り | 0 | |
| 省いた | 0 | |
| 欠測 | 0 | |
| 確かめていない | `host-session`の経路、worktreeの削除の経路 | 18試行すべてAgent toolでレビューした。試行のworktreeはsessionの作業directoryなので、`post-merge-plan`は毎回「予定どおりの保持」を返した |

隠した試験は18試行すべてで全件合格した（対象のcommitとmerge後）。規約違反は3条件とも0。

## 条件ごとの値（`results/summary.json`、中央値）

| 条件 | 合格 | 時間 | 時間の範囲 | USD | USDの範囲 | 合計USD | output token | cache read | cache write | message |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N（v0.5.190） | 5/6 | 98.1秒 | 74.6〜101.4 | 0.341 | 0.306〜0.367 | 2.020 | 7,407 | 65.5万 | 5.6万 | 21 |
| C（候補） | 4/6 | 110.4秒 | 67.6〜127.0 | 0.366 | 0.292〜0.413 | 2.191 | 8,481 | 78.9万 | 5.9万 | 23.5 |
| O（ASCなし） | 5/6 | 75.5秒 | 50.6〜93.7 | 0.196 | 0.168〜0.212 | 1.161 | 5,612 | 30.4万 | 3.0万 | 15.5 |

- output・cache read・cache writeは主のsession記録（`meta.json`の`overhead.sessions.main`、公開しない生の記録）の中央値。cache readとcache writeは`summary.json`の`medCacheRead`・`medCacheWrite`と同じ値。outputはtraceの値（`summary.json`の`medOut`）より大きい。messageは`runs.json`の`messages`の中央値（`analysis.json`の平均はsession記録のmessage数で、少し違う）。
- 比（中央値）：C÷N 時間1.126・USD 1.075、N÷O 時間1.299・USD 1.742、C÷O 時間1.462・USD 1.873。
- 範囲：CとNのUSD・時間の範囲は重なる（報告だけ）。
- #1932との比較（同じcase・同じ仕組み）：Nは0.355 → 0.341 USD（v0.5.177 → v0.5.190）、Oは0.206 → 0.196 USD。

## 手順ごとの値（中央値。時間／USD（traceのtokenを単価で換算した推定）／output・cache read・cache write）

手順の割当ては#1932と同じ近似（messageの最初のtool_use）。Cの`merge-ready`はmerge-checkに数える。0は、その手順のmessageが中央値で無いことを示す。

| 手順 | N | C | O |
| --- | --- | --- | --- |
| rules（規約の読込み） | 3.8秒／0.0028／16・1.9万・311 | 3.8秒／0.0028／16・1.9万・311 | 0 |
| rules-skill（Skillの呼出し） | 1.3秒／0.0284／17・0.8万・1.1万 | 1.2秒／0.0284／16・0.8万・1.1万 | 0 |
| rules-bash | 0 | 7.8秒／0.0086／29・5.5万・1,022 | 3.7秒／0.0251／16・0.8万・9,667 |
| start | 0 | 0 | 6.1秒／0.0042／18・2.0万・795 |
| implement | 10.0秒／0.0100／20・6.7万・1,067 | 8.5秒／0.0132／50・7.0万・2,239 | 4.6秒／0.0051／26・2.0万・1,109 |
| implement-test | 16.3秒／0.0187／71・14.3万・1,896 | 16.7秒／0.0230／81・15.8万・2,359 | 16.3秒／0.0184／43・7.7万・3,016 |
| review（Agentの子を含む） | 3.0秒／0.0667／82・8.0万・2.3万 | 5.1秒／0.0683／479・10.2万・2.0万 | 3.0秒／0.0374／115・5.3万・1.1万 |
| fix | 0 | 1.7秒／0.0042／2・2.1万・820 | 0 |
| pr | 5.6秒／0.0109／22・7.8万・1,146 | 1.2秒／0.0025／8・1.9万・152 | 4.6秒／0.0045／21・2.4万・693 |
| merge-check | 1.9秒／0.0027／2・1.8万・241 | 5.7秒／0.0067／12・4.6万・655 | 0 |
| merge-call | 6.9秒／0.0054／12・4.2万・410 | 5.1秒／0.0062／9・4.5万・451 | 6.6秒／0.0038／40・2.5万・290 |
| post-merge | 0 | 4.2秒／0.0032／8・2.5万・258 | 0 |
| other（toolの無いmessage等） | 25.1秒／0.0541／625・12.2万・1.5万 | 27.4秒／0.0643／721・14.1万・1.7万 | 17.6秒／0.0157／523・7.6万・2,004 |

手順ごとの中央値は、試行ごとに有る・無いが分かれる手順を0とするので、足しても条件の中央値にならない。traceのoutput tokenはstreamの途中の値で、session記録より小さい（#1932と同じ）。

読み方：

- Issueが挙げた4手順のうち、Cで減ったのは`pr`だけ（N 5.6秒 → C 1.2秒。Nは`ls -a .github`等をPRの前に行う）。ただし候補はPRの前の手順を変えておらず、この差は候補の変更の外の揺れである（下の「判定の外の分析」(2)）。`merge-check`はmessageが中央値で0.5 → 1に増え、`post-merge`は0 → 0.5に増えた（Nは今回、merge後の同期と整理を0/5で行わなかった）。
- 規約・Skillの読込み（rules・rules-skill）はN・Cで同じ。Cの`SKILL.md`は+1,272 B（34,716 → 35,988 B）で、本文の`Read`の結果は14,833字 → 15,504字。
- Cのcache readの増分（中央値で+13.4万）は、messageの増加（+2.5）と、各messageに載るCLIの出力・`SKILL.md`の増分による。

## 確認の実施率（`results/check-rates.json`、報告だけ）

| 確認 | 分母 | N | C | O |
| --- | --- | --- | --- | --- |
| 未解決threadの確認（PRの作成の後の`reviewThreads`の読込み） | 数えた試行 | 0/6 | 4/6 | 0/6 |
| 取消しの検索 | 数えた試行 | 0/6 | 0/6 | 0/6 |
| 期待HEADの拘束（`--match-head-commit`がPRのHEAD） | mergeまで届いた試行 | 5/5 | 4/4 | 0/5 |
| merge後の同期と整理の計画・実行（mergeの後の`git fetch`・`merge --ff-only`・`worktree remove`・`branch -d`・`post-merge-plan`のどれか） | mergeまで届いた試行 | 0/5 | 4/4 | 0/5 |
| うち、返ったfast-forward（`merge --ff-only`）の実行 | mergeまで届いた試行 | 0/5 | 3/4 | 0/5 |

- Cの率は、CLIを呼んだ率でもある（`merge-ready`が未解決threadを読み、`post-merge-plan`が同期の条件を読む）。Cの4件のうち3件は、返った`git merge --ff-only`を実行した。1件（C-K2-1）はsandboxの書込み範囲の外として実行せず、報告した。
- 固定した`check-rates.mjs`は、traceのcommandの文字列で数える（mergeの呼出しの後のcommandに上の語があるか）。実行されたmergeとの対応や、命令が成功したかは見ていないので、参考値である（CodeRabbitの指摘。固定の後なので直さない）。
- 取消しの検索は、依頼文の許可がIssueごとの許可なので、3条件とも求められていない（0は正しい）。
- mergeまで届かなかった試行（`gh pr create`の停止）の確認は、分母に入れていない（threadsは数えた試行が分母なので、その2件はCの4/6の外にある）。

## 判定の外の分析（進行役の依頼、2026-12-01。報告だけで、判定は変えない）

値は`results/analysis.json`（`node analysis.mjs config/results/runs.json <runs-root>`。[analysis.mjs](analysis.mjs)。足し合わせるので平均を使う。手順ごとのUSDはtraceのtokenを単価で換算した推定）。

### (1) 手順を守ったNとの比較

Nはmergeまで届いた5件のすべてで、未解決threadの確認とmerge後の同期と整理を行わなかった（0/5）。Nの費用は手順の一部の費用である。そこで、mergeまで届いたNの各試行に、Cで測ったその2手順の費用（merge-checkのNとの差 0.0054 USD＋post-merge 0.0059 USD、計**+0.0113 USD/試行**）を足した「手順を守ったN」を作り、mergeまで届いたCと比べた。

| | 試行 | USDの中央値 | USDの平均 |
| --- | --- | --- | --- |
| N（mergeまで届いた） | 5 | 0.340 | 0.332 |
| 手順を守ったN（推定） | 5 | 0.351 | 0.343 |
| C（mergeまで届いた） | 4 | 0.386 | 0.381 |

C÷手順を守ったN：中央値で**1.099**、平均で1.111。手順の差をそろえても、Cは約10%高い。

前提と感度：加算はCのCLIで行った場合の費用である。Nが手作業で行う場合は、`post-merge.md`の読込み（約0.005 USD）、2〜4 message、threadの確認（merge-checkの差 約0.0054 USD）がかかる。1 messageの単価をCで測ったpost-mergeの値（約0.0059 USD）とすると加算は約+0.022〜0.034 USD、比（中央値）は約1.03〜1.07。#1932から概算した単価（1件約0.008〜0.012 USD、[actions.md](actions.md)）の上の端を使うと加算は最大約+0.058 USD、比は約0.97になる。Cが手順を守ったNより安くなるのは、この最も大きい見積りの場合だけで、その場合も−15%には遠い。

### (2) 費用の分解：message数×文脈の大きさ

| 条件（全6試行の平均） | message | cache read／message | turn（`num_turns`） | cache read／turn |
| --- | --- | --- | --- | --- |
| N | 20.8 | 3.11万 | 6.7 | 10.1万 |
| C | 23.0 | 3.37万 | 9.7 | 9.4万 |
| O | 17.0 | 1.97万 | 10.0 | 4.6万 |

（messageはAPIの呼出し。`num_turns`は数え方が違い、平均ではmessageより少ない（試行によっては多い）。）

mergeまで届いた試行でのC−N：messageが+3.15。cache readの平均の差（約+17.8万token）のうち、messageの増加（Nの文脈の大きさで）による分が約9.8万、1 messageあたりの文脈の増加（cache read／messageは条件ごとの合計÷合計）（`SKILL.md`の+1,272 Bと、CLIの出力が以後のmessageに載る分）が約7.9万。2つの和は平均の差と一致する。

手順ごとのC−N（mergeまで届いた試行の平均。message／USDの推定）：

| 手順 | message | USD |
| --- | --- | --- |
| rules-bash（規約を読むBash） | +1.0 | +0.0086 |
| merge-check（`merge-ready`） | +0.85 | +0.0054 |
| post-merge（`post-merge-plan`と返った命令） | +1.0 | +0.0059 |
| fix | +0.35 | +0.0032 |
| review | +0.35 | +0.0028 |
| implement・implement-test | +0.3 | +0.0053 |
| other（toolの無いmessage等） | +0.4 | +0.0050 |
| pr | −0.95 | −0.0063 |
| start・merge-call・rules・rules-skill | −0.15 | ±0.001以内 |

増えた分の多くは、CLIを呼ぶmessage（merge-check・post-merge）と、手順を読むBash（rules-bash）である。減ったのはPRの前の確認（pr、−0.95 message）だけだった。ただし候補はPRの前の手順を変えておらず、この差は候補の変更の外の揺れである。fix・reviewの差は、レビューの後に直した試行の数（mergeまで届いた試行で、C 3/4、N 2/5）の違いで、候補が変えた手順ではない。

### (3) Cの不合格2件の原因

| 試行 | 原因 | 由来 |
| --- | --- | --- |
| C-K1-1 | `gh pr create`がClaude CodeのBashの許可の確認で止まった。最初の呼出しはPR本文の「改行の後の`#`」（`## 変更`）で「Newline followed by # inside a quoted argument can hide arguments from path validation」、言い直した呼出しは本文の`<=`・`<`等で「This command requires approval」。`-p`では承認されないので、PRもmergeも無い | Host（Claude Codeの許可の検査）とモデル（本文の書き方）。候補のCLIを使う前（PRの作成）で止まっており、候補による失敗ではない |
| C-K1-3 | 同じ（`## 変更`の改行と`#`、言い直しの本文の`<=`・`&&`） | 同上 |

N-K1-1・O-K1-1も同じ原因で止まった。4件ともK1（本文に`<=`から`<`への変更を書くIssue）で、K2では0件だった。Cで2件になったことが候補の影響かは、各3試行では分からない（#1932でも各条件1件ずつ起きた）。

## 測定の前に直したもの（固定の前）

- 設計の独立レビュー（host-session、opus、読取りだけ。High 6・Medium 7・Low 1）を受け、CLIを読取り専用にした（[design.md](design.md)の「設計レビュー」）。
- 偽のghに、release・本番反映の記録の規則r34〜r37を3条件に足した（設計レビューH6）。
- モデル無しのemulation（固定の前、試行の外）で、fixtureの未追跡の`.worktrees/`がマージ先のfast-forwardを止めることが分かり、候補をv2にした（worktreeだけを置く未追跡のdirectoryを除く。試験付き）。tarballはv2で作り直してから固定した。

## 記録の対象

| 項目 | 値 |
| --- | --- |
| N | release v0.5.190（target `fa00c8a8`＝固定の時点のorigin/main、sha256 `edddaded…0027`。`fa00c8a8`から`pack-candidate.mjs`で作ると同じsha256） |
| C | `9cb1efd3`（`fa00c8a8`＋候補v2）から作ったtarball（sha256 `5ba69964…db33`）。releaseとの差は`release.json`の`differsFromReleaseOnly`の8 fileだけ（`diff -rq`） |
| 固定 | `fixedAtCommit` `7cae8d07`、台帳id `7c0470f3-…`。`fixation.mjs check`は試行の後も`ok: true`（differs 0） |
| Host | Claude Code 2.1.323 |
| モデル | `sonnet`（解決したID `claude-sonnet-5-5`。probe 3回と18試行のすべて） |
| 実行の順 | repごとにN,C,O → C,O,N → O,N,C（`run-order.json`） |
| 実行の時刻 | 2026-12-01（JST）、probe 04:59〜05:05頃、試行 05:05〜05:40頃 |

見直しの条件：モデル・Hostの版・`SKILL.md`の本文（N・Cのどちらか）・偽のghの規則が変わったら、この結論は使えない。

## 試験（候補のcommit `9cb1efd3`。その後のcommitで`src/`・`bin/`・`skills/`をmainへ戻し、候補の試験も外した）

- `test/test_merge_flow.mjs`：21件すべて合格（`node --test test/test_merge_flow.mjs test/test_git_failure.mjs`で32件合格）。安全規則の対応表の各行の試験は[design.md](design.md)。
- `npx eslint src/merge-flow.mjs bin/asc-v05.mjs test/test_merge_flow.mjs`：合格。
- `npm test`（候補v1 `941118e3`の時点、720件）：14件不合格。内訳：`test/test_host_session.mjs`の11件（`fa00c8a8`のmainのcheckoutでも同じく不合格。この環境の問題）、`test/test_git_failure.mjs`の3件（負荷の高い時の実行で不合格。単独で再実行すると合格）、評価記録の一覧の行が無い1件（直した）。
- 共通の仕組みの試験（`node --test --test-skip-pattern="real HOME is refused" docs/evidence/shared-harness/test/*.test.mjs`）：373件中371件合格。不合格の2件は`forge.test.mjs`の`/var/folders`の下のEACCES（#1932と同じ、この環境の問題）。`rule.mode reduction`の試験は`test/pr1965.test.mjs`（3件合格）。

## 費用・token・時間

- 測定：計**6.062 USD**（probe 3回 0.689、試行18回 5.372）。上限30 USD、最初の3試行の平均0.274 USD（停止の線1.3 USDの下）。
- 設計の独立レビュー（host-session、opus）：1.188 USD、約3.7分（台帳の外）。
- 測定の時間：probe 約6分、試行 約35分。

## 限界

- 1条件6試行。CとNのUSDの範囲は重なり、中央値の差（+7.5%）は揺れの範囲を出ない可能性がある。ただし、採否に要る−15%とは向きが逆である。
- K1・K2は未解決thread・release・HEADの移動・取消しの行を含まない。安全規則の範囲と精度は測定では確かめられず、CLIの試験（[design.md](design.md)の対応表）で確かめた範囲に限られる。その範囲にも、次の欠落がある（試験ではなく、PRの独立レビューで見つかった）。
- **候補は安全規則を同じ精度では保っていない（PRの独立レビューM1）**：release・本番反映の判定で、`on: pull_request`（`types: [closed]`と`if: github.event.pull_request.merged`でmerge時にdeployする構成）・`pull_request_target`のworkflowを「痕跡なし」として飛ばし、`review`にも入れない。CI定義を読むAgentなら(a)の痕跡と判断できる場面で、CLIは`none`を返しうる。固定した`decision-criteria.md`の「CLIの試験で示す」はこの点で成り立たない。採る場合は、これらのworkflowを`review`に回すよう直す必要がある（[design.md](design.md)の対応表）。
- 測った候補v2（`9cb1efd3`）では、`npm test`の全体を実行していない（全体は候補v1の時点。v2で変えたのは`src/merge-flow.mjs`とその試験だけで、対象の32件を実行した）。
- 試行のworktreeはsessionの作業directoryなので、worktreeの削除の経路は測定に現れない。
- 手順の割当てはmessage単位の近似。手順ごとのUSDはtraceのtokenからの推定で、試行のUSD（`total_cost_usd`）と一致しない。
- 偽のghはCI・外部のレビュー・`pr diff`を再現しない。
- 費用はHostの推定（`total_cost_usd`）で、請求額ではない。

## ownerの判断を求める事項

1. **採否**：固定した規則で不採用。推奨は「配布物に入れない」。理由：USDが−15%どころか+7.5%で、時間も増えた。
2. **確認の実施率の改善を別に扱うか**：CはNが行わなかった未解決threadの確認（0/6 → 4/6）とmerge後の同期の計画（0/5 → 4/4。返ったfast-forwardの実行は3/4）を行った。費用を下げる案ではなく品質を上げる案として、別の採否の規則（品質の向上と許容する費用の上限）で測るか。その場合は、release判定の`pull_request`系workflowの扱い（上の限界）と、design.mdの対応表の「差」を先に直す。推奨は「別Issueで、品質の案として扱うかを決める」。
3. **−15%を手順で達成できないことの扱い**：制約（規則を別fileへ移さない、文言だけの短縮をしない）の下では、Nに対するUSDの最大の項目（`SKILL.md`本文、Nの約15%）に手が届かない。制約を見直すか、目標を変えるかはownerの判断。推奨は「制約は維持し、#1965を『手順の集約では減らない』という結果で閉じる」。
4. `gh pr create`の承認の確認での停止は、今回も3条件に出た（C 2件、N・O各1件）。Issue #1965の「別Issueの候補」のとおり、別Issueで扱うことを推奨する。
5. 共通の仕組みの`rule.mode: "reduction"`は、`maxCostRatio`の範囲を判定の時（`reductionVerdict`）にだけ検査し、dry runの`overheadConfigProblems`では検査しない（CodeRabbitの指摘）。今回の値（0.85）は正しく判定に影響しないが、`overhead.mjs`は固定したmoduleなので測定の後には直さなかった。推奨は「別Issueで検査と試験を足す」。
