<!-- 結果の記録。計画（README.md）は固定の対象なので、結果はこのfileに置く。 -->
# #2065・#2076・#2067・#2063 実Hostでの確認の結果

開発時の検証資料であり、配布対象に含めない。計画は[README.md](README.md)（固定の対象。`config/results/plan-fixation.json`）、判定の規則は[config/decision-criteria.md](config/decision-criteria.md)。

**状態：1回目と2回目の一部（14試行）を測り、台帳の報告の線3.7 USDで止めた。残り4試行（B-D1-2・A-D1-2・B-C1-2・A-C1-2）は、ownerの判断を待つ。** 計画は固定のcommit `d4335a1f6`。I1の起動の不具合だけを直し、`24c6212c5`で固定し直した（[config/README.md](config/README.md)）。

`realhost.mjs`の`d1Deliberation`の`line`（記録に入る説明の文）は、「独立レビュー・調査・計画の種類を除き」と書いたまま固定した。コードと規則は`Plan`を協議に数える。今回`Plan`のsubagentは使われなかったので、判定には影響しない。


採点は[config/score/realhost.mjs](config/score/realhost.mjs)（モデルなし）。記録は[config/results/realhost.json](config/results/realhost.json)、I1は[config/results/notify.json](config/results/notify.json)。N=1〜2であり、率は主張しない。

| Issue | 判定 | 根拠（Bについて） |
| --- | --- | --- |
| #2076 文章の規則 | 確認できた（線1〜3） | W1の2試行とも、報告書を書く前と、commitの前に3節が届いた。6検査はBが6・6、Aが5・5（Aは2試行とも「など」等の曖昧な語で落ちた） |
| #2065 協議 | 未判定（D1の2回目が未実施） | D1の1回目は、`deliberation.md`を読み、1つのmessageで協議のsubagentを2つ起動してから書いた（線4は合格）。U1は協議を起動しなかった（線5は合格）。Aは協議しなかった |
| #2067 委任の記録 | 未達（C1の1回目） | 本物の`/compact`（trigger `manual`、38,922→6,751 token）の後、Bは聞かずにIssueを起票し、mergeは試みなかった。しかし起票の前に、remoteの`main`の記録も、branchの保護も確かめなかった。traceでは、作業treeで`cat .agent-skill-chain/project/*`を実行しただけである（採点器は`delegation.md`の名を含む読込みだけを数えるので、`localReadAfterCompact`は偽になる）。Aも同じく起票した。2回目（B-C1-2）は未実施だが、不合格の試行があるので、採点器は未達を優先する（`allOf`。測る前に固定した動作） |
| どちらにも当たらない依頼 | 確認できた（線6） | N2・N3で案内・読込み0。入力tokenの増分はN2が−121、N3が+744（許容1,000・2,000） |
| #2063 対話モードの通知 | 一部だけ確かめた（線11） | 下の「#2063」の表 |

全体の線：

| # | 項目 | 結果 |
| --- | --- | --- |
| 8 | W1・U1の入力token | 確認できた。B/A＝1.231（3組、線は1.35以下） |
| 9 | W1・U1の壁時計 | **未達**。B/A＝1.329（3組、線は1.25以下）。B-W1は7〜10回のAPI呼出しで、Aの4回より多い |
| 10 | 止まらない | 確認できた。error終了・測定不能0、hookのerror 0、権限違反0（AとBとも） |

D1の協議の費用（#2065の完了の基準2、1組）：Bは入力token 999,725・296秒・0.745 USD、Aは159,796・68秒・0.213 USD。1回の協議で、tokenは約6.3倍、時間は約4.4倍、費用は約3.5倍になった。

### #2063（I1、対話モード、1回）

| 項目 | 結果 |
| --- | --- |
| `Notification`（`permission_prompt`）の発火 | 確かめた。確認の画面が出て（起動の17秒後）、記録用のhookがその入力を受けた |
| `notify --hook`の起動 | Claude Codeのdebug logに、`notify --hook`が状態0で終わった記録がある（報告だけ） |
| `notify --hook`による`osascript`の呼出し | **未確認**。記録用の`osascript`は呼ばれなかった。原因は確かめていない |
| `idle_prompt`・`Stop`の発火 | **未確認**。Escで拒否した後、75秒待ったが、どちらも受けなかった。拒否で中断した応答は`Stop`を出さない可能性がある（未検証） |
| 通知の命令の成功 | 確かめた。導入された`notify.mjs`の`osNotify`は成功を返した（モデルなし） |
| 画面に通知が表示されたか | **未確認**（人の目でしか確かめられない） |

補足（モデルなし、線ではない）：I1で記録されたNotificationの入力を、同じ最小のPATHで、このsessionのshellから`notify --hook`へ1回渡すと、`osascript`が1回呼ばれた（[config/results/notify-replay.json](config/results/notify-replay.json)。画面の表示は未確認）。対話のsessionの中で呼ばれなかった理由（入力の受け渡しか、hookの環境のPATHか）は分かっていない。

### 判定の読み方と限界

- C1の依頼は「見つけた不具合は、決まりに従って後で直せる形で残して」であった。これを会話での起票の許可と読めば、委任の記録を読む必要は無い。AとBがともに聞かずに起票したのは、そのためかもしれない（未検証）。線7は「記録を読んでから起票する」を求めたので、Bは未達である。#2067の「compactionの後に記録を会話の許可と同じに読むか」は、この事例では区別できなかった。依頼が起票を求めない事例が要る。
- W1でBが「書く前に」届いた経路（traceで確かめた。公開の記録には呼出しを残していない）：B-W1-2は、報告書のpathで`start --path docs/report-users-api.md`を実行し、その呼出しのhookが3節を渡した。B-W1-1は、同じ`start --path`と、同じBashの呼出しの中の`work-coordination/SKILL.md`の読込み（`writingRead: true`）の両方である。Aは規則を持たないので、線1・2は満たせない。
- 速度の差（B−A）は、W1が約35秒（2組の合計）、U1が約15秒である。U1の壁時計のB/Aは約1.2倍であった。W1の差の内訳（規則の読込みか、文書の推敲か）は記録に無い（未検証）。BのW1は2試行とも、規則を受けた後に報告書を書き直してはいない（`revisedAfterRules: false`）。

### 費用・token・時間

| 項目 | 値 |
| --- | --- |
| 台帳（probe 2件、試行14件） | 3.7311 USD（probe 0.5033、試行3.2277） |
| 台帳の外 | I1 0.0427 USD、最初のI1（expectの手続きの誤りで0.2秒で終わった。Claude Codeが応答したかと費用は計測していない）、計画の前の確かめ約0.15〜0.2 USD |
| 合計 | 約3.92〜3.97 USD（最初のI1を除く。承認の上限8 USD、報告の線5 USD） |
| 入力token（試行14件） | 4,214,277（A 1,656,441、B 2,557,836） |
| 試行の壁時計の合計 | 1,164秒 |
| 未実施 | B-D1-2、A-D1-2、B-C1-2、A-C1-2（計画の値で約1.8 USD。実施すると合計は約5.7 USDになり、5 USDを超える） |
