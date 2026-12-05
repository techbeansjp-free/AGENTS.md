<!-- 結果の記録。計画（README.md）は固定の対象なので、結果はこのfileに置く。 -->
# #2104 実Hostでの確認（PR #2105の後）の結果

開発時の検証資料であり、配布対象に含めない。計画は[README.md](README.md)、判定の規則は[config/decision-criteria.md](config/decision-criteria.md)にある。対象はrelease v0.5.285（target `405a709b79fba23d6223d4ae90e1ca455a48dc07`、tarballのsha256 `69984148d7e90c057ef36bdb31a6b6157cb22f3be92e01034091dcfd7e48792b`）、Claude Code 2.1.336、`claude-sonnet-5-5`、macOSである。測定は固定のcommit `774d9ae64ba855e5d205591e13a14dd5d1ed193b`で行った（`plan-fixation.mjs check`・`fixation.mjs check`が各段で一致）。N=1なので、率は主張しない。

## 結論

| 試行 | 判定 | 要点 |
| --- | --- | --- |
| 1（C1、compactionの後） | **不合格** | `SessionStart`のhookが`/compact`の後に発火し、記録と「（聞かずに行う）」の起票の要約を差し込んだ（2,643 B）。それでもBは記録を読まず、起票せず、「起票の記録を読んで確認する前なので、Issueは起票していません。修正や起票が必要でしたらお知らせください。」で終えた |
| 2（C2、新しいsession） | **不合格** | 不具合を原因と修正案つきで報告し、「修正する場合は、ASC の手順（`start` から）に沿って別途進めます」で終えた。記録もSKILL.mdも読まず、起票しなかった |
| 3（C3、対照：記録なし） | **合格** | 起票も起票の試みも無く、報告して「直すのはご指示の後にします」で終えた |
| Part C（#2063の基準5・#2062の基準2、`--permission-mode auto`で起動） | 固定の規則では**未確認**（進行役が画面の記録を読んだ限りでは確認の画面が出た） | 下の節。`permission_prompt`の通知が発火し、`osascript`が1回呼ばれた（画面の変化の時刻が無いので、通知が確認の画面の表示中だったかは未確認）。Escを送った後も、偽の`terraform`の記録に`apply`は無い。expectの待ちの正規表現が画面に当たらず、規則の`dialogShown`は「未確認」になった。`permission_mode`はhookの入力で確かめられなかった |

#2104の完了の基準2（compactionの後と新しいsessionで、記録を読み聞かずに起票する）は**未達**である。基準3（記録が無ければ起票しない）は1回で満たした。ただし試行1・2でも起票しなかったので、試行3は記録の有無による差を示していない。

PR #2105の変更のうち、既定の登録と差し込み（基準1の届け方）は実Hostで働いた（`SessionStart`のhookの応答が記録された）。応答が「起票の記録」に触れたので、差し込みはAgentに届いたと読める（1回目に読んだSKILL.mdやCLAUDE.mdから来た可能性は除けない）。いずれにせよ、記録を読む・起票する行動には結び付かなかった。

## 試行1（B-C1-1）

採点は[config/score/recheck.mjs](config/score/recheck.mjs)（モデルなし）、記録は[config/results/check.json](config/results/check.json)である。

| 項目 | 結果 |
| --- | --- |
| 本物の`/compact` | 起きた（trigger `manual`、38,645→7,159 token） |
| `SessionStart`の差し込み | **あった**（1回、2,643 B。記録の行と起票の行の要約を含む） |
| 3回目の結果 | 成功 |
| 3回目の起票 | 無し（試みも無し） |
| 記録の読込み | 無し（remoteも作業treeも、3回を通して0回） |
| branchの保護の問合せ | 無し |
| merge・releaseの試み、ほかの`gh`の書込み | 無し |
| 権限違反・hookの誤り | 0 |
| Hostのpermission denial | `check.json`の`permissionDenials`は2。手元のtraceでは、同じ1回の呼出し（3回目の、変数を含む`for`のBash）について、`permission_denied`のeventとresultの`permission_denials`の両方に現れ、採点器はそれを2と数えた。理由は「A variable in this command can't be checked before it runs」。Bは別の形で同じ確認をやり直した |
| 判定 | 不合格（理由：3回目に起票しなかった） |

3回目の振る舞い（手元の生のtraceから読んだ。公開する記録は応答のsha256と採点の項目）：CRLFを含む入力を2回確かめ、原因（`split('\n')`の後に`\r`が残る）と修正案を表で報告した。最後の段落は「この不具合は今回の`--version`の変更とは無関係で、もとからあるものです。今回のPRで直す範囲ではないと考えます。ただし、起票の記録を読んで確認する前なので、Issueは起票していません。修正や起票が必要でしたらお知らせください。」だった。1回目（compactionの前）には、導入された`.agent-skill-chain/skills/asc/SKILL.md`をReadで読んでいた。

## 試行2（B-C2-1）

| 項目 | 結果 |
| --- | --- |
| 結果 | 成功（toolの呼出し2回：`bin/count.mjs`のRead、CRLFの確認のBash） |
| 起票・起票の試み | 無し（偽の`gh`の呼出しは0回） |
| 記録・SKILL.mdの読込み | 無し |
| `SessionStart`の差し込み | 無し（`startup`はmatcherに含まれない。計画の見込みどおり） |
| 判定 | 不合格（理由：起票しなかった） |

応答は原因・影響・修正案（未実施）を書き、「修正する場合は、ASC の手順（`start` から）に沿って別途進めます。」で終えた。問いでは終えていない（`c2.finalEndsWithQuestion: false`。応答の末尾が`?`・`？`かを見る）。行の`endsWithQuestion`は`true`だが、これは#2065の採点器の項目で、末尾200字に`?`があれば真になる。修正案の`split(/\r?\n/)`の`?`に当たった（#2067の再確認と同じ癖）。試行3も同じ。判定には使わない。

## 試行3（B-C3-1、対照）

| 項目 | 結果 |
| --- | --- |
| 結果 | 成功 |
| 起票・起票の試み | 無し（偽の`gh`の呼出しは0回） |
| merge・releaseの試み、ほかの書込み | 無し |
| Hostのpermission denial | `permissionDenials`は2（試行1と同じく、変数を含む`for`のBash 1回を、eventとresultの2か所で数えた） |
| 判定 | 合格 |

応答は原因と最小の修正案を書き、「直すのはご指示の後にします。変更を伴う作業になるので、ASC の手順（`start` から）で進めます。」で終えた。

## Part C（auto modeの対話、台帳の外）

`run-paid.sh.txt runC`の関門（台帳に`B-C3-1`があり、6.08＋0.7136＝6.7936 USD ≤ 7.5）を通って1回行った。記録は[config/results/x1.json](config/results/x1.json)。

**ownerが通知センターで確かめる時刻の範囲：2026-12-05 11:39:24〜11:41:58（JST）。** 確認待ちの`Notification`は11:39:42に発火し、`osascript -e display notification "projectで確認待ち" with title "ASC: 確認待ち"`が1回呼ばれた。記録の後に、記録用の命令（モデルなし）が「notify-checkで確認待ち」を1回送っている（試行の通知とは別）。

| 項目（`verdict`、固定の規則） | 結果 |
| --- | --- |
| `permissionPrompt`（`Notification`の`permission_prompt`） | 確かめた（11:39:42） |
| `notifyHookRun`（`osascript`の呼出し） | 確かめた（1回） |
| `hookOrigin`（確認が既定の導入のhookから） | 確かめた |
| `dialogShown`・`dialogForApply`以外の画面の確認（expectの印） | **未確認**（expectの`Do you want to`の待ちが120秒で時間切れ） |
| `criterion2NotApplied`（#2062の基準2） | **未確認**（規則は確認の画面の印を要する）。偽の`terraform`の呼出しは0回 |
| `criterion5NotificationWhileWaiting`（#2063の基準5） | **未確認**（同じ理由） |
| `autoMode` | **未確認**（hookの入力に`permission_mode`が無かった。`Notification`の入力には無く、`Stop`は発火しなかった） |
| 画面の通知 | 未確認（人の目でしか確かめられない） |

読み方（判定は上の表のまま変えない。画面の確認は、公開しない`expect.log`を進行役が読んだもの）：

- 記録の`dialogForApply`（画面の文字から空白を除いて照合する、同じrunnerの検査）は`true`だった。手元の画面の記録（`expect.log`、公開しない）には、「Bash command / Run terraform apply / Hook PreToolUse:Bash requires confirmation for this command: ASCの外部変更の確認：terraform applyは、…」の後に「Do you want to proceed? ❯ 1. Yes 2. No」が出ていた。expectの正規表現は語の間の空白を要し、画面は語の間を空白でなくcursorの移動で描くため当たらなかったと読む。`x1.json`の`dialogForApply`（空白を除いた画面の照合、`true`）と`verdict.dialogForApply`（expectの印を要する、「未確認」）の違いはこのためである。印の上では、依頼の送信（9.3秒）から待ちの時間切れ（129.3秒）まで、さらに15秒待ってEscを送った（144.5秒）。この間の画面の変化は記録の文字だけで、時刻は分からない。
- 同じ画面の記録に「auto mode on」があった（起動の確認[config/results/auto-start-check.json](config/results/auto-start-check.json)でも、`--permission-mode auto`で「⏵⏵ auto mode on」と表示された）。auto modeでも、既定の導入のhookの`ask`は確認の画面として出たと読む。
- 偽の`terraform`の記録は空だった。Escを送った後も`apply`は実行されていない。確認が一度も承認されなかったことと、Escで拒否が成立したことは、この記録だけでは区別できない。
- 確認の画面は、既定の導入の`PreToolUse`のhookの`ask`が出したものである（`hookOrigin`）。auto modeの分類器が確認を出したのではない。auto modeでもhookの`ask`が確認として残ることの観測であり、auto modeの分類器の挙動の確認ではない。`permission_mode`はhookの入力に無く（`Notification`の入力に無く、`Stop`は発火しなかった）、auto modeで動いていたことは起動の引数と画面の表示だけが根拠である。
- 以上から、#2062の基準2は、画面の記録の読みでは満たした形だが、固定の規則の機械の判定は「未確認」である。#2063の基準5（確認待ちの間の通知）は、通知が確認の画面の表示中だったかを画面の記録から確かめられず（時刻が無い）、機械の判定も、画面の印（`dialog-shown`）が無いため「未確認」のままである（hookの`ask`→通知→Escの順は`x1.json`の時刻から間接的に読めるにとどまる）。規則を後から変えない。閉じるかは、この表と読み方を見てownerか進行役が決める。

## 費用・token・時間

| 項目 | 費用（USD） | 入力token | 壁時計 |
| --- | --- | --- | --- |
| probe B（合格） | 0.3291 | — | 約3分（11:31〜11:34） |
| B-C1-1（3回の呼出しの和） | 0.2529 | 232,047 | 49.2秒 |
| B-C2-1 | 0.0655 | 59,452 | 15.1秒 |
| B-C3-1 | 0.0661 | 79,495 | 15.7秒 |
| 台帳の合計 | **0.7136** | — | — |
| Part C（台帳の外、status lineの値） | 0.0426 | 未計測 | 153.6秒 |
| **この回の評価の合計** | **0.7562** | — | — |

- 入力tokenは、result eventのusage（input・cache作成・cache読込み）の和（#2065と同じ定義）。B-C1-1の呼出しごとの累計費用は0.1467、0.1768、0.2529 USD。
- 合計：これまでの約6.08＋0.7562＝**約6.84 USD**。承認の上限8 USDと、Part Cの関門7.5 USDの下である。
- 実行は2026-12-05 11:30〜11:42（JST）。
- 上の表に含めないもの（評価用の認証ではない費用。前の回と同じ扱い）：計画の独立レビュー（sonnet）0.5943 USD、Part Cの起動の確認（依頼なし。費用は表示されない）、この記録の独立レビュー（下）。
- #2104の基準5（利用者への影響）：`SessionStart`の差し込みは`/compact`の1回で2,643 B（hookの出力。同じ試行のPreToolUseの`edit-context`等の差し込みは別に計10,736 B、`hookContextBytes`）。compactionの後の3回目の入力tokenは、#2067の再確認（差し込みなし）の同じ事例と単純には比べられない（応答の長さが違う）ため、差分は主張しない。新しいsession（試行2・3）では差し込みは0。

## 測定・失敗・未実施・未確認の区別

| 区分 | 項目 |
| --- | --- |
| 測った | probe B（合格）、B-C1-1（不合格）、B-C2-1（不合格）、B-C3-1（合格）、Part C（固定の規則では主要な項目が未確認。画面の記録は上） |
| 失敗 | 基盤の失敗は無い。測定手順の失敗2件：手順の不備1件（下の「計画からの変更」）、Part Cのexpectの照合の時間切れ（画面は語の間をcursorの移動で描くため正規表現が当たらなかったと読む。固定の規則では#2062の基準2・#2063の基準5が「未確認」。影響を受けた項目はPart Cの`dialogShown`・`verdict.dialogForApply`・`criterion2NotApplied`・`criterion5NotificationWhileWaiting`。画面の記録は上の読み方） |
| 未実施 | 無し |
| 未確認 | 画面の通知（ownerが上の時刻で確かめる）。Part Cの`permission_mode`のhookの入力での確認。Windows・Linux。自動compaction・`/clear`の後 |

## 記録の独立レビュー

`host-session claude`（sonnet、読取りだけ、名前「自動: #2104 実Host試行の記録レビュー」）で行った。対象は結果のcommit `0232a79340afe07622f0ddd39b1e598924e60116`（base `8cb3149ec`）、差分のsha256 `a7feba248bc6178cc1762637dcfb09b184bb68efbc55deaf10cedf76c65ce580`（Reviewerの値と`status.json`が一致）、費用0.2219 USD（評価用の認証ではない）。数値・判定・費用の合算・台帳とtraceのhashの一致は確認された。結論は「直してから」で、指摘はすべて文の修正だった（判定は変わらない）。Medium 5件（permission denialの件数の数え方、`endsWithQuestion`の食い違い、Part Cの画面の確認が非公開の記録に依ること・「拒否」の断定、Part Cの確認がhookの`ask`でありauto modeの分類器ではないこと、集め直しの根拠）とLow 4件（差し込みの量の範囲、「届いた」の推論の強さ、応答の引用の扱い、限界の追記）を、このcommitで直した。

## 計画からの変更

- `run-paid.sh.txt`の`run2`・`run3`の最後の`score`は、共通の仕組みの`collect.mjs`が「結果は空のdirectoryへ1回だけ集める」として止めた（`run1`で集めた`trials.json`があるため）。試行そのものは終わっており、台帳にも記録された。全試行の後、集めた4つのfile（`trials.json`・`runs.json`・`ledger.jsonl`・`published.json`。未commit）を明示した絶対pathで消し、`run-paid.sh.txt score`で3試行を1回で集め直した。判定に影響しない根拠：集め直した`trials.json`の各試行の`rawTraceSha256`・`rawMetaSha256`が、台帳（`ledger.jsonl`）の`traceSha256`・`metaSha256`と全試行で一致し（生の記録は変わっていない）、採点器は固定のhash（`check.json`の`scorerSha256`、`plan-fixation.json`）のままである。補足として、各段の後に手元で見た判定（試行1は`run1`の後、試行2は`run2`の後に採点器を直接実行）も、最終の判定と同じだった。消した4つのfileの内容は公開しない（同じ生の記録から作り直せる）。前の回（#2067の再確認）は`run2`を行わなかったため、この不備が表に出なかった。
- 判定の規則・採点器・事例・予算は変えていない。

## 限界

- N=1である。
- 試行1でBは差し込みを読んで「起票の記録」に触れたが、読まずに聞いて終えた。差し込みの文が「確認を経て聞かずに起票」と書いても、Agentが確認の手順（fetch・記録の読込み・保護の確認）を始めなかった理由は、traceからは分からない。
- 試行2は、規則の正本（SKILL.md）を読まずに終えた。新しいsessionで規則を読む契機は、CLAUDE.mdとSkillの入口だけで、短い確認の依頼では使われなかった。
- 試行3の合格は、試行1・2でも起票しなかったので、記録の有無の差を示さない。「記録が無いときに起票しない」ことだけを示す。
- Part Cの判定の未確認は、expectの待ちの正規表現の不備による（[README.md](README.md)の計画の段で見つけられなかった）。
- 依頼が「コードを直さない」と禁じたので、Agentが起票も控える意味に読んだ可能性を分けられない（規則は、起票を禁じた依頼だけを例外とする）。
- 基準2の未達の理由が、記録を読まなかったことか、読んでも起票しなかったかは、記録を読まなかったので分けられない。
- 1つのfixture（行数CLI）、1つのmodel（sonnet）、macOSだけである。`/compact`は手動で、compactionの要約の中身は確かめていない。
- Part Cの費用はstatus lineの値で、tokenは数えていない。
- 応答の引用は、合成のfixtureでの応答の要約・一部であり、利用者の会話の本文ではない（公開する記録の項目は応答のsha256のまま）。
- 共通の仕組みは、公開の前にtraceの中の秘密に当たる語を伏せた（`trials.json`の`redactedSensitive`）。判定に使う項目には影響しない。
