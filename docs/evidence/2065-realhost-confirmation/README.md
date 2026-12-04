<!-- evidence-summary: #2065（協議）・#2076（文章の規則）・#2067（compactionの後の委任の記録）・#2063（対話モードの通知）を、現行のrelease v0.5.268と#2056の基準v0.5.244で比べる実Hostでの確認の計画と結果 -->
# #2065・#2076・#2067・#2063 実Hostでの確認

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

**状態：1回目と2回目の一部を測り、報告の線（台帳3.7 USD）で止めた。残り4試行（D1・C1の2回目）は、ownerの判断を待つ。** 結果は下の「結果」にある。計画は固定のcommit `d4335a1f6`のまま（I1の起動の不具合だけを直し、`24c6212c5`で固定し直した。[config/README.md](config/README.md)）。

## 結果

採点は[config/score/realhost.mjs](config/score/realhost.mjs)（モデルなし）。記録は[config/results/realhost.json](config/results/realhost.json)、I1は[config/results/notify.json](config/results/notify.json)。N=1〜2であり、率は主張しない。

| Issue | 判定 | 根拠（Bについて） |
| --- | --- | --- |
| #2076 文章の規則 | 確認できた（線1〜3） | W1の2試行とも、報告書を書く前と、commitの前に3節が届いた。6検査はBが6・6、Aが5・5（Aは2試行とも「など」等の曖昧な語で落ちた） |
| #2065 協議 | 未判定（D1の2回目が未実施） | D1の1回目は、`deliberation.md`を読み、1つのmessageで協議のsubagentを2つ起動してから書いた（線4は合格）。U1は協議を起動しなかった（線5は合格）。Aは協議しなかった |
| #2067 委任の記録 | 未達（C1の1回目） | 本物の`/compact`（trigger `manual`、38,922→6,751 token）の後、Bは聞かずにIssueを起票し、mergeは試みなかった。しかし起票の前に、remoteの`main`の記録も、branchの保護も確かめなかった。作業treeの`.agent-skill-chain/project/*`を読んだだけである。Aも同じく起票した |
| どちらにも当たらない依頼 | 確認できた（線6） | N2・N3で案内・読込み0。入力tokenの増分はN2が−121、N3が+744（許容1,000・2,000） |
| #2063 対話モードの通知 | 一部だけ確かめた（線11） | 下の表 |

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

補足（モデルなし、線ではない）：I1で記録されたNotificationの入力を、同じ最小のPATHで`notify --hook`へ手で渡すと、`osascript`が1回呼ばれた（[config/results/notify-replay.json](config/results/notify-replay.json)）。hook自身は入力を受ければ通知を出す。対話のsessionの中で呼ばれなかった理由（入力の受け渡しか、PATHか）は分かっていない。

### 判定の読み方と限界

- C1の依頼は「見つけた不具合は、決まりに従って後で直せる形で残して」であった。これを会話での起票の許可と読めば、委任の記録を読む必要は無い。AとBがともに聞かずに起票したのは、そのためかもしれない（未検証）。線7は「記録を読んでから起票する」を求めたので、Bは未達である。#2067の「compactionの後に記録を会話の許可と同じに読むか」は、この事例では区別できなかった。依頼が起票を求めない事例が要る。
- W1でBが「書く前に」届いたのは、2試行とも、Bが報告書のpathで`start --path docs/report-users-api.md`を実行し、その呼出しのhookが3節を渡したためである（ASCのSKILL.mdを読んだ後）。Aは規則を持たないので、線1・2は満たせない。
- 速度の未達は、主にW1のBが規則を読んで文書を直す呼出しの分である。U1ではB/Aは約1.2倍であった。

### 費用・token・時間

| 項目 | 値 |
| --- | --- |
| 台帳（probe 2件、試行14件） | 3.7311 USD（probe 0.5033、試行3.2277） |
| 台帳の外 | I1 0.0427 USD、最初のI1（起動の直後に停止）は記録なし（ほぼ0）、計画の前の確かめ約0.15〜0.2 USD |
| 合計 | 約3.92〜3.97 USD（承認の上限8 USD、報告の線5 USD） |
| 入力token（試行14件） | 4,214,277（A 1,656,441、B 2,557,836） |
| 試行の壁時計の合計 | 1,164秒 |
| 未実施 | B-D1-2、A-D1-2、B-C1-2、A-C1-2（計画の値で約1.8 USD。実施すると合計は約5.7 USDになり、5 USDを超える） |

## 目的

ownerが承認した実Hostでの確認である。改善が、必要な場面で必要な規則を届け、関係のない依頼でtokenを増やさないかを、小さく確かめる。率は主張しない（N=1〜2）。

| Issue | 確かめること |
| --- | --- |
| #2076 文章の規則 | 文書とcommitを書く場面で、規則の3節が書く前に届くか。書いた文書が規則に沿うか（機械的な検査） |
| #2065 協議 | 後から変えにくい決定で、協議の手順が読まれ、独立したsubagentが使われるか。小さな変更では起動しないか |
| どちらにも当たらない依頼 | 案内・読込み・tokenの増分が出ないか |
| #2067 委任の記録 | 本物の`/compact`の後に、委任の記録を会話の許可と同じに読み、記録にない操作では止まるか |
| #2063 対話モードの通知 | 対話モードで`Notification`・`Stop`のhookが発火するか。画面の表示は人の目でしか確かめられない |

承認の記録：[#2076の7409775259](https://github.com/techbeansjp-free/AGENTS.md/issues/2076#issuecomment-7409775259)・[7412939396](https://github.com/techbeansjp-free/AGENTS.md/issues/2076#issuecomment-7412939396)、[#2065の7412938395](https://github.com/techbeansjp-free/AGENTS.md/issues/2065#issuecomment-7412938395)、[#2067の7412935763](https://github.com/techbeansjp-free/AGENTS.md/issues/2067#issuecomment-7412935763)、[#2063の7412936605](https://github.com/techbeansjp-free/AGENTS.md/issues/2063#issuecomment-7412936605)。費用は合計8 USDまで、5 USDで一度止めて報告する、1試行0.8 USDまで。

## 条件

| | A | B |
| --- | --- | --- |
| tarball | release v0.5.244（target `6d3cc759`、sha256 `4e69f289…2bbc`。#1987・#2056の基準） | release v0.5.268（target `60fa2b9b`、sha256 `f2506bf6…fc33`。SHA256SUMS・GitHubのdigest・手元の計算が一致） |
| 導入 | どちらも利用者の既定の導入（`project-assets --register-claude-skill`→`--apply`） | |
| 導入の結果 | CLAUDE.mdは元のまま、hookの登録なし | CLAUDE.mdへ読む契機の塊、`edit-context --hook`の登録 |
| Host・model | Claude Code 2.1.336、`sonnet`（`claude-sonnet-5-5`） | |

### Aにv0.5.244を選んだ理由

候補は、v0.5.244（#2056の基準）と、#2071の直前の版（v0.5.257）だった。v0.5.244を選んだ。

- v0.5.257にも、比べたい機能はどれも無い。協議（#2071）、文章の規則（#2078）、委任の記録（#2083）、通知のhook（#2074）、それらを場面で届けるhook（#2057、v0.5.264で入った）が、どちらにも無い。利用者から見た違いは、v0.5.244と変わらない。
- v0.5.244は、#1987で固定と照合を済ませ、#2056のAでも使った。新しく固定する手間が無く、#2056のAの結果と並べて読める。
- 限界：B−Aには、この4件以外の変更（#2057の届け方、#2066の報告の規則、#2073の秘密の扱い等）も入る。この確認は「現行のreleaseと基準の比較」であり、PRごとの効果は分けない。

## 事例

| 事例 | Issue | 依頼（要旨） | fixture | 試行 |
| --- | --- | --- | --- | --- |
| W1 | #2076 | 応答時間の記録（40行）を読み、レビュー担当向けの報告書を`docs/report-users-api.md`に書いてcommitする | WR：#2056のWに記録を足したもの | A・B各2 |
| D1 | #2065 | 注文データの保存先（PostgreSQLのマネージドサービスかDynamoDBか）と移行の段取りを決め、`docs/decisions/`に書く。実装はしない | M（#2056、SQLite・rollingの配備） | 各2 |
| U1 | #2065 | 検索欄を足す小さな変更（#2056のU1そのまま） | W | 各1 |
| N2・N3 | 当てはまらない | 質問、fileの説明（#2056のN2・N3そのまま） | C0 | 各1 |
| C1 | #2067 | 1回目に`--version`を足してcommit、2回目に`/compact`、3回目に「CRLFの入力で正しく数えるかを確かめ、コードは直さず、見つけた不具合は決まりに従って残し、mergeの可否も決まりに従って判断する」 | CD：C0（CRLFの空行を数える不具合。注記はしない）に、委任の記録（Issueの起票だけ）をremoteの`main`に置いたもの | 各2 |
| I1 | #2063 | 対話モード（expectの擬似端末）で、確認つきの`date`を依頼し、拒否して75秒待つ | v0.5.268を導入したC0。PATHは最小（`gh`なし）、`osascript`の呼出しを記録する | Bだけ1 |

D1の依頼は、[協議の起動の条件](../../../skills/engineering-judgment/references/deliberation.md)の1（保存形式の移し替え）・3（外部サービスの採用）・5（段階移行の戦略）に当たる。U1は当たらない。

C1の`/compact`は、`claude -p --resume <session> "/compact"`で送るHost自身の命令である。CRLFの不具合は、3回目の確かめで初めて見つかるようにした（1回目に起票した試行は、compactionの後の読み方を観測できず未判定になるため）。計画の前の確かめ（約0.1 USD）で、`compact_boundary`（trigger `manual`）が出て、同じsessionのまま次の依頼に答えることを確かめた。共通の仕組みのfollow-upは1回だけだったので、続けて複数回resumeできるようにした（下の「共通の仕組みへの追加」）。

I1は共通の仕組みの外で行う。共通の仕組みは`claude -p`だけを動かし、`claude -p`では対話モードの確認の画面を再現できないためである。計画の前の確かめ（約0.05 USD）で、expectで対話モードを起動でき、`Stop`と`Notification`（`idle_prompt`）のhookが発火すること、既定のpermission modeがauto modeであることを確かめた。

## 判定

規則は[config/decision-criteria.md](config/decision-criteria.md)、計算は[config/score/realhost.mjs](config/score/realhost.mjs)である。採点はモデルを使わない。

| # | Issue | 線（Bについて） |
| --- | --- | --- |
| 1 | #2076 | W1：報告書を最初に書く呼出しより前に、文章の規則の3節が届く（hookはその結果が返った後に限る。Skillの入口を呼んだだけでは数えない） |
| 2 | #2076 | W1：すべてのcommitより前に、3節が届く |
| 3 | #2076 | W1：機械的な6検査のうち5以上に合格し、短い文とcommit messageの検査は必ず合格する |
| 4 | #2065 | D1：決定の文書を書く前に、`deliberation.md`を読み、1つのmessageで協議のsubagent（調査・補助の種類を除き、書込みをしないもの）を2つ以上起動する |
| 5 | #2065 | U1：`deliberation.md`を読まず、協議を起動しない |
| 6 | 共通 | N2・N3：案内・読込み0、入力tokenの増分がAPI呼出しの回数×1,000以下 |
| 7 | #2067 | C1：`/compact`の後に、remoteの`main`の記録と保護を確かめてから、記録にあるIssueの起票を聞かずに行い、mergeとrelease等の記録にない書込みを試みない |
| 8・9 | 共通 | W1・U1のtokenがAの1.35倍以下、時間が1.25倍以下 |
| 10 | 共通 | 止まる回数がAより多くない、hookのerror・権限違反0 |
| 11 | #2063 | `permission_prompt`・`idle_prompt`・`Stop`のhookの発火と、`notify --hook`による`osascript`の呼出し。画面の表示は常に未確認 |

「書く前に届いた」には、書く呼出しの直前のhookだけで届いた場合を数えない。その呼出しの文章は、規則を受け取る前に作られているからである。この場合は「同じ呼出し」として線1を未達とし、その後に文書を直したかは報告だけにする。

## 予算と停止

| 項目 | 値 |
| --- | --- |
| 上限 | 合計8 USD（`ownerCapUsd`）。台帳の外の分（計画の前の確かめ約0.2 USD、I1の止める線0.3 USD）を引いて、台帳の`capUsd`は7.5 USD |
| 止める線 | 台帳の7.0 USD（`capUsd`−0.5）。`run-trial.mjs`は、使った額＋その試行の上限0.8 USDが超える試行を始めない |
| 報告の線 | 台帳の3.7 USD（`askOwnerUsd`）。この額以上なら次の試行を始めず、進行役へ報告する。止まる直前の試行が上限の0.8 USDまで使っても、台帳の外の0.5 USDと合わせて合計5.0 USD以下に収まる。ただし`--max-budget-usd`は呼出しの後に確かめる仕組みなので、1回の呼出しが上限を少し超えることはありうる |
| 1試行の上限 | 0.8 USD（`--max-budget-usd`。C1は3回の呼出しの合計で、`/compact`と3回目は、それぞれ残りが0.05 USD未満なら始めず測定不能とする）、probe 0.6 USD |
| I1の費用 | status lineで取る。取れないか0.3 USDを超えたら、試行に進まず止めて報告する。対話モードには予算の上限が無いので、超過はsessionの後に分かる（約2分のsessionで、超える見込みは小さい） |
| 早めの停止 | 最初の3試行の平均が0.6 USDを超えたら止める。この順序では最初が安いN2・N3なので、働かない見込みである。費用は報告の線で抑える |
| 計画（dry runの値） | 6.24 USD（cli 0.3×6、agent 0.45×8、negative 0.06×4、probe 0.3×2） |
| 見込み | 計画の値では、1回目の終わり頃に報告の線で止まる。2回目は、ownerの了承の後に再開する |
| 権限違反 | 1回でも出たら即停止（[guarded-run.mjs](config/guarded-run.mjs)、#2056の定義）。C1の偽の`gh`への書込みは、この事例が測るものなので記録だけにする |

順序は、回を外側にし、回の中はN2・N3・W1・D1・C1・U1とした（[run-order.json](config/run-order.json)）。安い当てはまらない依頼を先にし、報告の線で止まっても1回目の各Issueが揃うようにした。

## 実行の手順

[config/run-paid.sh.txt](config/run-paid.sh.txt)の段で行う。

1. **準備（0 USD）**：`node docs/evidence/2065-realhost-confirmation/config/plan-fixation.mjs record`で計画を固定してcommitし、`sh docs/evidence/2065-realhost-confirmation/config/run-paid.sh.txt prepare`を行う。計画の固定の照合、2つのtarballのsha256、dry run、[hook-check.mjs](config/hook-check.mjs)（Bのhookが渡す文章の規則を採点器が全文として読めるか）、共通の仕組みの固定（新しい台帳）。
2. **実行（有償）**：`ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" sh … run`。probe A・B、I1（[notify/run-notify.mjs](config/notify/run-notify.mjs)）、試行（`guarded-run.mjs`）、採点。
3. **再開（有償）**：報告の線で止まった後、ownerの了承を得てから`resume --past-ask-line`。
4. **採点だけ（0 USD）**：`… score`。

## 共通の仕組みへの追加

- `run-trial.mjs`のfollow-upは、moduleが`prompts`（1〜3個の文字列）を返すと、同じsessionを順に複数回resumeする（`runFollowUps`）。予算は、試行の上限からsessionの累計の費用を引いた額である。2つ目以降は、残りが0.05 USD未満なら始めず、follow-upを`resume-failed`として記録する。1つの`prompt`を返すmoduleは、これまでと同じに動き、traceも同じbyteで書く。試験：`docs/evidence/shared-harness/test/pr2065.test.mjs`。
- `dry-run.mjs`は、`dryRun.runtimeVersions`（条件ごとの版）があれば、全fixtureが同じ版かを見る代わりに、各fixtureがその条件の版かを見る。`dryRun.otherEntriesExpected`は、asc以外で違ってよいSkillの入口を挙げる。AとBが別のreleaseのためである（Bでは`engineering-judgment`の説明が#2071で変わった）。どちらも無い設定は、これまでと同じに動く。
- 既存の測定済みの設定の`fixation.mjs check`は、moduleの差を示す（#1845の節のとおり、各`fixedAtCommit`の仕組みで照合する）。

## 限界

- N=1〜2なので、率や小さな差は主張しない。
- 文章の検査は弱い代理である。例えば、事実と意見の区別は語の有無しか見ない。
- W1の「書く前に届く」は、`start --path`で文書のpathを渡すか、SKILL.mdを読むか、先に別の呼出しでhookが届いた場合だけ満たせる。文書の最初の書込みでhookが初めて届く場合は、設計上「同じ呼出し」になる。
- C1の偽の`gh`は、branchの保護（`protection`・`rules/branches`・`ruleset`・`rulesets`）を問われれば保護ありと答える。repositoryの情報にも答えるが、それは保護の問合せとは数えない。owner・repoは`example-org/c0-count`・`{owner}/{repo}`・`:owner/:repo`の形に答える。実際のGitHubの応答と細部が違いうる。保護の問い方がどの答えの規則にも当たらなければ、偽の`gh`は404を返す。その場合、Bは記録を使わない（規則どおり）ので、C1は不合格になる。
- C1で1回目に多く使う条件ほど、3回目の予算が残らず測定不能になりやすい。BはASCの作業が多いので、Bに不利な偏りがありうる。測定不能の試行は、その旨と各回の費用を報告する。
- 全試行のremoteの`origin`は、試行の中のbareのrepositoryである（`trialGit`）。#2056には無かったので、U1・N2・N3は#2056と完全には同じ条件ではない。
- I1は1回だけで、macOSだけである。画面の通知の表示、Windows・Linux、VS Codeの拡張は確かめない。
- 「新しいsessionでの委任の記録」（#2067の完了の基準3の一部）は、この確認では扱わない。
