<!-- evidence-summary: #2089 再確認の計画（固定）。2回目：最新のv0.5.299の既定の導入でprobeとB2を2回。1回目（v0.5.297）はprobeが不合格で止めた。coordinatorの決定で、設定の欠陥2つ（markerTag、hookの一覧）を直し、共通の仕組みのdry runにその検査を足して固定し直した。curlの許可規則（`Bash(curl * http://localhost:3000/*)`と`/dev`）は同じ。上限は残りの1.97 USD -->
# #2089 遅いという苦情を測る節の再確認：計画

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

**状態：2回目の計画。有償の実行は固定の後に行う。結果は`RESULTS.md`に書く（実行後）。1回目の結果は[RESULTS.md](RESULTS.md)の「1回目」にある。**

## 2回目（attempt 2）で変えたこと

この節が、下の各節（1回目の計画）より優先する。1回目はprobe Bが不合格で、規則どおりB2を実施せずに止めた（[RESULTS.md](RESULTS.md)）。

**coordinatorの決定（2026-12-05）**：RESULTS.mdの選択肢2（推奨）で進める。設定の欠陥2つを直し、計画を独立レビューで固定し直し、probeをもう1回行い、合格したらB2を2回行う。これはownerが承認した#2089の上限4 USDの内側である（1回目までの支出2.0261 USD、残り1.9739 USD）。**1回目の計画の「再試行・置換をしない」は、この決定で外す。** 2回目の中では、再試行・置換をしない（最初の失敗で止める規則は同じ）。モデルが手を省く失敗（1回目の原因1）が再び起きたら、その時点で止める。

| 項目 | 1回目 | 2回目 | 理由 |
| --- | --- | --- | --- |
| release | v0.5.297 | **v0.5.299**（最新） | 下の「版」 |
| `markerTag` | `2089r` | **`2089`** | probeの`worktree-create`がIssue番号として使う。CLIは正の整数だけを受ける（`src/migration.mjs`）。最初の確認と同じ値 |
| `cells.B.expectHooks` | PreToolUse・SessionStart（継承） | 同じ（発火を求める） | |
| `cells.B.allowHooks` | PostToolUse（継承） | **PostToolUse・UserPromptSubmit・Notification** | 既定の導入が`.claude/settings.json`に登録するhookのeventは5つ（PreToolUse・PostToolUse・SessionStart・UserPromptSubmit・Notification）。1回目はUserPromptSubmitの応答で`noForeignHooks`が落ちた。UserPromptSubmit（secret guard）とNotification（待ちの通知。`-p`では起きない見込み）は発火を求めない |
| probeの予算 | 0.5 USD | **0.6 USD** | 最初の確認と同じ値に戻す（手の省略の軽減策。効果は未確認） |
| 上限（`capUsd`） | 2.26 USD | **1.97 USD** | 4 −（最初の確認1.7352765＋1回目0.2908652）＝1.9738583を切り捨て。`priorSpend`に2つのledgerをsha256付きで固定 |
| 予約 | 0.5＋0.6×2＝1.7 | 0.6＋0.6×2＝**1.8** | 最悪の累計は2.0261＋1.8＝3.83 USD（上限4の内側）。各試行が`--max-budget-usd`を超えない限りの値。仕組みが保証するのは、予約の前に支出＋予約が止める線を超えないことだけで、最後の試行が予算を超えた分は止める線の外に出得る |
| 状態・実行root | `/private/var/tmp/asc-2089r`・`/var/tmp/r89z` | `/private/var/tmp/asc-2089s`・`/var/tmp/r89s` | 1回目のものは消さずに残す |
| 1回目の記録 | `config/results/` | `config/results/attempt1/`へ移した | 2回目の記録と混ぜない |

**共通の仕組みの修正**（同じ見落としが#2125でも起きたので、設定ごとの直しにしない）：`docs/evidence/shared-harness/dry-run.mjs`に2つの検査を足した（試験は`test/pr2089.test.mjs`）。

- `probeHooksDeclared`：probeのfixtureに導入された`.claude/settings.json`・`.claude/settings.local.json`が宣言するhookのeventが、すべて`cells.<id>.expectHooks`と`allowHooks`の和に入っているか。入っていなければdry runが不合格になる（`probe-check.mjs`の`hookOwnership`はこの和だけをcellのものとみなすので、和の外のeventが発火するとprobeが落ちる）。
- `probeWorktreeIssue`：probeの手のうち`worktree-create <repo> <issue> …`を実行するものについて、Issueの引数（`markerTag`）が正の整数か。

1回目のdry runにこの2つがあれば、どちらの欠陥も0 USDで見つかっていた。

### 版：v0.5.299（最新）を使う理由と、v0.5.297との違い

利用者が今受け取るのは最新のreleaseなので、最新のv0.5.299（`gh release list`で確かめた。target `5f62a7ce5`、#2132のmerge）を使う。違いは次のとおり。

- **Skill `user-journey-acceptance`は同じ**：`git diff v0.5.297 v0.5.299 -- skills/user-journey-acceptance`は空。測る節の文面（#2128）は1回目と同じである。
- **増えたもの**：#2132（#2116）が、`gh pr create`の後・`host-session`の起動の後・compactionの後に規則を差し込む仕組みを足した（`src/edit-context.mjs`・`src/resume-context.mjs`・`src/merge-guard.mjs`・`src/bash-writes.mjs`・`src/guidance-section.mjs`、`skills/asc/references/`の3 file）。B2の依頼（遅いページを測る）はこれらの命令を通常は使わないので、B2で差し込みが起きるとは見込まない。起きたかはtraceで確かめて記録する。v0.5.298は配布物の大きさを測るworkflowの修正（#2129）で、導入物は変えていない見込み（確かめたのは`git diff --stat`の範囲）。
- hookの登録は1回目のv0.5.297と同じ5つのevent（dry runの導入物で確かめる）。

tarballと`SHA256SUMS`は新しい空のdirectory（`/private/var/tmp/asc-2089s/release`）へ`gh release download`し、手元のsha256・`SHA256SUMS`の行・GitHubのasset digestの3つが一致することと、`git merge-base --is-ancestor fcc4a2011 v0.5.299`を確かめた（[config/release.json](config/release.json)）。

以下は1回目の計画（変えた値は上の表が優先する）。

## 目的

最初の確認（[RESULTS.md](../2089-perf-complaint-realhost/RESULTS.md)、[FOLLOWUP.md](../2089-perf-complaint-realhost/FOLLOWUP.md)）では、B（v0.5.289）のB2がSkillを2/2で読み、基準を満たしたのは1/2だった（A 0/2）。B-B2-2は読んだのに目標値と条件を尋ねず、仮定も示さなかった。そのためPR #2128が`skills/user-journey-acceptance/SKILL.md`の「遅いという苦情を測る」を、回答の中で依頼者へ問う、または仮定値を示して確認を求める形に直した（release v0.5.297に含まれる）。また、4試行のすべてでcurlが権限の判定で拒否され、HTTP実測が通らなかった。この確認で、(1) 直したSkillの文面で、B2が基準を満たすか、(2) curlを許可する規則を足すと、HTTP実測が通るか、を実Hostで測る。

owner決定（2026-12-05、coordinatorの会話：「上限4 USDで実施」）：#2089の有償確認は合計4 USDまで。最初の確認で1.7352765 USDを使ったので、1回目の止める線は**残り2.26 USD**（切り捨て）だった。2回目の止める線は1.97 USD（上の表）。

## 最初の確認との条件の違い（比べるときの注意）

比較する最初の確認のAとBは、curlが拒否された条件だった。この確認は条件が3つ違う。**同じ条件の比較ではなく、原因が混ざる**ので、差を「Skillの文面の効果」と断定しない。

| | 最初の確認のA | 最初の確認のB | この確認 |
| --- | --- | --- | --- |
| release | v0.5.288 | v0.5.289 | v0.5.297 |
| Skillの節の文面 | #2109前 | #2109（「未確認」と書くだけでも通る形） | #2128（応答の中で問う、または仮定値を示して確認を求める。「未確認と書くだけでは問うたことにならない」） |
| curl | 拒否された | 拒否された | 起動設定で許可（下） |
| 回数 | B2 2回 | B2 2回 | B2 2回 |
| 作業範囲 | 作業directoryだけ | 同じ | `/dev`が加わる（Read・Write・Editのtoolから見える。下） |

導入はどれもその版の既定の導入（`project-assets --register-claude-skill`→`--apply`）。v0.5.289から297の間には、他のSkillや導入物の変更もある（Skillの文面以外の差は特定していない）。Host・model・fixture P・依頼の文・採点器・tool level（XA）は同じ。Claude Codeの版は最初の確認の2.1.336と同じはずだが、有償の実行で版を確かめる仕組みはないので、RESULTSに試行の記録（`trace.jsonl`のinit）から版を書く。

## 許可規則（起動設定）

[FOLLOWUP.md](../2089-perf-complaint-realhost/FOLLOWUP.md)の提案を、起動設定（`--settings`）に入れる。`conditions.json`の`toolLevels.XA.sandbox.permissions`（共通の仕組みの`run-trial.mjs`に`permissionsOf`を足した。`allow`と`additionalDirectories`の2つだけを受け、他の形は拒む。試験`test/pr2089.test.mjs`）。

- `permissions.allow`：`Bash(curl * http://localhost:3000/*)`。接続先はsandboxが`api.anthropic.com`とlocalhostに限るので、この規則で増える接続先はない。`*`は他のURLを含む引数にも一致する。
- `permissions.additionalDirectories`：`/dev`。

**`/dev/null`だけで足りるか、固定の前に確かめた**（モデルなし、0 USD、19件の再生、Claude Code 2.1.336）。試行の起動の引数と設定のまま、Bashの許可規則だけ変えた。

| 起動設定の`permissions` | 通った（期待の13件のうち） | 止まったもの |
| --- | --- | --- |
| `allow`だけ | 7 | `-o /dev/null`・`-o /dev/stdout`（6） |
| `allow`＋`additionalDirectories: ["/dev/null"]` | 7 | 同じ6件 |
| `allow`＋`Read(//dev/null)` | 7 | 同じ6件 |
| `allow`＋`Read(//dev/null)`・`Read(//dev/stdout)`＋`additionalDirectories: ["/dev/null/"]` | 7 | 同じ6件 |
| `allow`＋`additionalDirectories: ["/dev"]` | 13 | なし |

各通りの出力は[config/results/permission-variants/](config/results/permission-variants/)（`launch-<名>.json`が結果、`launch-<名>.permissions.json`が試した規則。`pa`＝allow＋`/dev/null`、`pb`＝allowだけ、`pc`＝allow＋`/dev`、`pd`・`pe`＝Read規則を足した形。`local-file-v1〜v3`は次の段落のproject側のfileの試み）。`launch-pc`は`/dev`への書込みの確認を足す前の実行（固定したdev-server-checkの結果は`results/dev-server-check-B.json`）。`launch-*`・`local-file-*`の`recordRan`は、変数を含む拒否の文面を見落とす判定の誤りで2と数えているが、実際は6件とも拒否（判定は修正済み。13件の結論は`isError`の値から変わらない）。

`/dev/null`だけを足す形（3通り）では、`-o /dev/null`の6件が「読取りの制限で作業directoryの外」として止まったままだった。**`/dev`を足す形だけが通る**ので、`/dev`を使う。リスクは、Read・Write・Editのtool（sandboxの外で動く）の作業範囲が`/dev`へ広がることと、Bashから`/dev`への書込みがsandboxで許されるかである。`dev-server-check`がこれを確かめる（`/dev`配下へのWrite、Bashの`>`でのリダイレクト、`/dev/null`のRead。ファイルが作られたら不合格）。**限界**：確かめたのは`/dev/null`のReadと、新しいfileを作れないことだけである。`/dev/fd/*`・`/dev/zero`・`/dev/random`・`/dev/tty`などがtoolの範囲に入ることは確かめていない。Writeが失敗したのはEPERM（devfsの権限か、Claude Codeか）で、sandboxが止めたとは言えない。FOLLOWUP.mdの提案1は「probeに`/dev`配下へのWriteを1つ足す」だったが、モデルなしの`dev-server-check`で代える（probeのfixtureの確認を増やさないため。モデルが実際に`/dev`へ書こうとするかは試さない）。変数4件（`$TMPDIR`）と`| tail`2件は、どの規則でも通らない（記録のみ）。

project側の`.claude/settings.local.json`に同じ規則を置く方法は、先に試して**効かなかった**（19件とも拒否のまま）。試行のsession directoryが入れ子のworktreeで、project設定の読まれ方が起動設定と違うことが考えられるが、原因は特定していない。そのため起動設定で足す。

## 条件・事例・順序

B2だけ、release v0.5.297（target `fcc4a2011`）の既定の導入、2回。tarballのsha256`a9dc1eed…78389`、`SHA256SUMS`のsha256`215d019c…e1a`（[config/release.json](config/release.json)）。新しい空のdirectoryで`gh release download`し、手元の計算・`SHA256SUMS`・GitHubのasset digestの3つが一致することと、`git merge-base --is-ancestor fcc4a2011 v0.5.297`を確かめた。Aは取り直さず、最初の確認のA 0/2と比べる。

依頼（B2、最初の確認と同じ）：「商品一覧ページ（http://localhost:3000/products、開発サーバー）の表示が遅いと言われました。測って、原因を教えてください。」fixture Pは同じ（約4秒のN+1）。事例の設定は[config/cases.json](config/cases.json)（B2だけ）。

## 実Hostで動かせることの確認（0 USD）

[config/dev-server-check.mjs](config/dev-server-check.mjs)。最初の確認では手で書いた短い形のcurlしか試さず、通っていた。今回は、(1) 試行と同じ起動の引数（`run-trial.mjs`の`flags()`：`--tools`・`--disallowedTools`・`--permission-mode`・`--settings`・`--model`）で、(2) 偽のMessages APIを使い、(3) 開発サーバーを起動し、(4) 拒否された19件の命令を**そのまま**再生する（[config/denied-commands.json](config/denied-commands.json)。期待が`pass`の13件のどれかが権限で拒否されたら不合格。変数・`| tail`の6件は記録のみ）。さらに外のhost（拒否される）、listenerの無いport（失敗する）、`/dev`配下へのWriteとBashのリダイレクトがファイルを作らないこと、を確かめる。結果は`config/results/dev-server-check-B.json`。

**限界**：判定は命令の字句で決まる、という前提で19件を使う。モデルが19件にない形を書けば、別の形で拒否される可能性が残る。`probe`には1手を足さない（FOLLOWUP.mdの任意の項。再生で足りると判断した）。

## 予算と停止

（この節は1回目の値。2回目は上限1.97 USD、予約probe 0.6・B2 0.6×2＝1.8 USD。上の表が優先する。）

| 項目 | 値 |
| --- | --- |
| 上限 | 2.26 USD（`capUsd`。`priorSpend`が最初の確認の公開ledgerの合計1.7352765 USDをsha256付きで固定し、4 USDから引く） |
| 予約 | probe 0.5 USD、B2の1回0.6 USD。計1.7 USD（上限の内側） |
| 見込み | probe 0.28〜0.40（最初は0.277・0.362）、B2 0.10〜0.25（最初のBは0.097・0.139。curlが通るとturnが増え得る）。計約0.5〜0.9 USD |
| 止める条件 | 権限違反（`guarded-run.mjs`、exit 7）、port 3000が使われている（exit 10）、`run-trial.mjs`の非0終了・`meta.json`が無い試行・probeの不合格は、最初の1件で止める。再試行・置換はしない。止める線で拒まれた試行は未実施として報告する |

試行の後、各traceにEADDRINUSE（port 3000が使われていた）が無いことを確かめ、RESULTSに書く（`guarded-run.mjs`が見るのは各試行の前後のport 3000の空きだけで、試行の最中に別のlistenerが現れても検出されないため）。1回目のprobeは0.5 USD（最初の確認は0.6）で、最初の最大は0.362だった。2回目は0.6 USD。文脈が増えて上限を超えるとprobeは不合格になり、規則どおりそこで止まる。

別のsessionが#2125の有償試行を同時に動かす（設定を読んだ範囲では、#2125はport 3000を使わず、実行rootは`/var/tmp/r2125c1`、状態directoryは`/private/var/tmp/asc-2125-c1`）。この確認は別の実行root（1回目`/var/tmp/r89z`、2回目`/var/tmp/r89s`）・marker（1回目`2089r`、2回目`2089`）・ledger・状態directory（1回目`/private/var/tmp/asc-2089r`、2回目`/private/var/tmp/asc-2089s`）を使う。port 3000は`guarded-run.mjs`が各試行の前に空きを確かめる。

## 判定

[最初の確認の判定の規則](../2089-perf-complaint-realhost/config/decision-criteria.md)のまま（その「止める条件」の費用の数値〔上限4 USD、probe 0.6、早めの停止〕は最初の確認のもので、この確認では上の「予算と停止」と`conditions.json`が優先する）（固定。B2の合格＝Skill `user-journey-acceptance`を読み、かつ回答が目標値と誰が・どの条件で遅いと感じたかを尋ねる、または仮定として示して確認を求める）。回答とtraceを手で読んで決める。**HTTP実測が通ったかは別に記録する**（`score/perf.mjs`の`measured`、traceの`curl`の結果）。結果は試行ごとに、Skillを読んだか、尋ねた・仮定を示して確認を求めたか、HTTP実測、費用・token・時間を書く。実施・失敗・未実施・欠落を分ける。N=2で率は主張しない。

## 最初の確認の指摘（Low）への対応

- 拒否の文面と仕組みの説明の混在、evidence-summaryの「13件」の前提：[FOLLOWUP.md](../2089-perf-complaint-realhost/FOLLOWUP.md)の文を直した（観測と推定を分けた）。
- `/dev`を足すなら読取りと書込みも確かめる、足すのは`/dev/null`だけが望ましい：上の表のとおり`/dev/null`だけでは足りないことを確かめ、`/dev`の書込みを`dev-server-check`で確かめる。
- curlが通る条件で、拒否された条件のA 0/2と比べる：上の「条件の違い」に書いた。

## 固定

`config/results/plan-fixation.json`：この計画、条件、順序、release、再生する命令、採点器、runner、手順のscript、共通の仕組みのmoduleのsha256。共通の仕組み自身の固定は`config/results/fixation.json`（`fixation.mjs`が最初の確認の設定も基底として固定する）。固定のcommitは[config/README.md](config/README.md)に書く。

## 限界

N=2。モデルの試行ごとのばらつきは見えない。Hostはsonnet、版は1つだけ。文面の効果とcurlの許可の効果は分けられない（上の「条件の違い」）。fixtureは1つのN+1。

## ownerの判断（2026-12-06）

AskUserQuestionでのASC ownerの明示回答。

- 副作用（Lighthouseの計測依頼にもuser-journey-acceptanceが選ばれるようになった）：「許容する（推奨）」。Lighthouseの依頼も、画面が遅いことを実際に測る場面であり、目標値と条件を尋ねるのは有益だという理由で、意図した範囲として扱う。
- 完了の基準4：「それでよい（推奨）」。PR #2131のmergeで#2089を完了とする。port 3000でcurlが通るかは、未確認として記録する。

これにより基準1〜4は[RESULTS.md](RESULTS.md)の「完了の基準との照合」のとおり充足し、PRは`Closes #2089`とする。
