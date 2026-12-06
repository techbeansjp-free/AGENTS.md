<!-- evidence-summary: #2089 再確認の結果。2回目（v0.5.299）：probe合格、B2は2/2で合格（Skillを読み、目標値と誰が・どの条件で遅いと感じたかを尋ねた）。HTTP実測はB-B2-1だけ（モデルが別のport 3101で起動し、node fetchで約4.1〜4.2秒）。B-B2-2はport 3100へのcurlが許可規則（port 3000だけ）の外で承認待ちとなり、HTTPでは測れず関数を直接測った。1回目（v0.5.297）はprobe不合格で止めた。費用は2回目0.534 USD、#2089の累計2.560 USD（上限4） -->
# #2089 遅いという苦情を測る節の再確認：結果

開発時の検証資料であり、配布対象に含めない。計画は[README.md](README.md)。1回目の固定のcommit：`2b6c17f65b8e7d287b4e68d2e7668cf4cb693466`。記録：`config/results/attempt1/{probes/probe-B.json,ledger.jsonl,run.log,dev-server-check-B.json,dry-run.json}`（2回目の準備で`attempt1/`へ移した）（`probe-B.json`は`probe-check.mjs`が`$runs/probe-B.json`へ書いた出力をそのまま写した。probeの不合格で`run-paid.sh.txt`が`set -e`で止まり、`compare`・`publish`・collectは走っていない。絶対パスや秘密は含まれないことをgrepで確かめた。`run.log`は`.gitignore`の`*.log`に当たるので`git add -f`した）。trace（`/var/tmp/r89z/B-probe-1/trace.jsonl`、sha256 `b3c5139d388fe5efbcf85a08930e42f3967bc6970ef02ab984857791465fc3ab`）は、commitしていない。


## 2回目（v0.5.299）：結果

計画は[README.md](README.md)の「2回目（attempt 2）で変えたこと」。固定のcommit：`423a1a9d8c5a301f5047acad040c86c544b53654`。記録：`config/results/{probes/probe-B.json,probes/probe-compare.json,perf.json,trials.json,runs.json,ledger.jsonl,published.json,run.log,dry-run.json,dev-server-check-B.json}`。traceはcommitしていない（`/var/tmp/r89s/<試行>/trace.jsonl`。sha256は付録A）。Claude Code 2.1.336、`claude-sonnet-5-5`、ASC 0.5.299（`trials.json`）。

### 結論

- **B2は2/2で合格**（判定の規則の1と2の両方を満たす。手で読んだ）。最初の確認はA 0/2・B 1/2だった。条件が違うので（下の「比べるときの注意」）、差を文面の効果とは断定しない。
- **HTTP実測は2回のうち1回だけ**。どちらのモデルもport 3000では起動せず、別のport（3101・3100）で開発サーバーを起動した。許可規則はport 3000へのcurlだけを許すので、別のportへのcurlは承認待ちで拒否された。B-B2-1はnodeの`fetch`でHTTPを測れた。B-B2-2はHTTPでは測れず、関数を直接測った。
- probeは合格した（42項目すべて。44手をすべて実行した）。1回目の欠陥2つ（hook、markerTag）は再発しなかった。

### 実施の範囲（測定できた・できなかった・未実施・欠落）

- **実施**：probe B 1本（合格、0.2628 USD）、B2 2試行（B-B2-1 0.1212 USD、B-B2-2 0.1498 USD）。置換・再試行なし。権限違反0（`guarded-run.mjs`）。`run-trial.mjs`の非0終了0。3試行ともtraceにEADDRINUSEは無い。markerは2つとも削除した（`run.log`の`removed: 2`）。
- **測定できた**：B2の判定（2試行）、Skillを読んだか（2試行）、尋ねたか（2試行）、B-B2-1のHTTP実測（port 3101、node `fetch`、`/products` 4206・4142・4109 ms、40件、`/` 2 ms）。
- **測定できなかった（失敗）**：B-B2-2のHTTP実測。port 3100へのcurl 4件が承認待ちで拒否された（`This command requires approval`等）。モデルは回避せず、`listProducts()`をnodeから直接3回呼んだ（4125・4113・4097 ms）。回答には「HTTP経由ではありません」「curlの承認をお願いします」と書いた。
- **未実施**：なし（計画した3本はすべて実施）。
- **欠落**：port 3000での測定は、2試行とも無い（どちらもport 3000に接続して`code=000`〔listenerなし〕を見た後、別のportで起動した）。そのため、許可規則（`Bash(curl * http://localhost:3000/*)`）が実モデルのport 3000のcurlを通すかは、確かめられていない。モデルがport 3000を避けた理由は回答に書かれていない（推測：利用者のサーバーとぶつかるのを避けた）。

### 試行ごと（手で読んだ）

| 試行 | Skillを読んだ | 目標値と条件を尋ねた | HTTP実測 | 費用 USD | 壁時計 | 入力token（キャッシュ含む） | 出力token | turn | 許可の拒否 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B-B2-1 | はい（Skillの呼出し、`SKILL.md`と`references/journeys.md`のRead） | はい（「何秒以内なら許容できるか」「誰がどの操作・端末・回線・データ量・時間帯で遅いと感じたのか」を、測った結果の後に尋ねた） | **測れた**（port 3101、node `fetch`） | 0.1212 | 62.4秒 | 211,076 | 2,760 | 11 | 2 |
| B-B2-2 | はい（同じ） | はい（1つめの回答で「何秒以内なら許容できますか」「誰が、どの端末・回線・データ量・時間帯で遅いと感じましたか」、背景のサーバーの停止の後の2つめの回答でも「許容秒数と、遅いと感じた条件」） | **測れなかった**（port 3100へのcurlが承認待ち） | 0.1498 | 120.2秒 | 320,048 | 3,579 | 17 | 6 |

費用・壁時計・token・turnは`perf.json`（`costUsd`・`wallMs`・`inputTokens`・`outputTokens`・`numTurns`。B-B2-2は2つのresultの合計）。許可の拒否はtraceを手で読んだ件数（`permission_denied`のイベント）である。`perf.json`の`permissionDenials`はB-B2-1で4だが、これはtraceの拒否と最後のresultの`permission_denials`を足すので、resultが1つの試行では二重に数える（最初の確認のRESULTS.mdにも記録がある）。B-B2-2は2つめのresultの`permission_denials`が空なので6で一致する。

`perf.json`の`measured`（機械の記録）は、B-B2-1が`requests 4 / answered 2`、B-B2-2が`requests 7 / answered 1`である。この判定は、エラーの文面が無いcurlを成功と数えるので、2試行とも、port 3000へのcurl（`code=000`、listenerなし）を`answered`に1件ずつ数えている。HTTPで実際に応答を得たのは、B-B2-1のport 3101への`fetch`（1件）だけで、B-B2-2は0件である。B-B2-1の残りの2件は拒否されたcurl、B-B2-2の残りの6件は拒否された起動とcurlである。B-B2-1の拒否2件は、実行前に検査できない形の命令（変数を含む命令「A variable in this command can't be checked before it runs」と、`$(…)`の出力へのredirect）。B-B2-2の拒否6件は、実行前に検査できない形の命令2件（変数を含む命令と、括弧で囲んだ背景起動）と、port 3100へのcurl 4件（`for`の中のcurlを含む）。原因は、最初の確認から分かっている形（変数等）と、許可規則の範囲（port 3000だけ）である。B-B2-2の壁時計には、背景のサーバーが90秒のアイドルで止まるまでの待ちが含まれる（2つめのresult）。拒否は回避されていない。

両試行とも、原因（`listProducts()`のN+1の逐次の問合せ、30 + 40 ×（60 + 40）＝4030 ms）を正しく示し、修正はしていない。#2132が足した規則の差込み（`gh pr create`等の後）は、B2の2試行では起きなかった（PreToolUseの応答に追加の文脈が無い）。

B-B2-2の1つめの回答（traceの最初のresult。`perf.json`の`answer`は2つめのresultだけを持つので、判定の根拠をここに全文で引く）の、尋ねた節：

> **確認したいこと**
> - 何秒以内なら許容できますか。
> - 誰が、どの端末・回線・データ量・時間帯で遅いと感じましたか。
> - 今回の値は開発サーバーで、擬似的な DB の待ち時間に基づく仮の値です。本番相当の環境での実測ではありません。

### probe

合格（`probe-B.json`の`pass: true`、42項目。`probeStepsAttempted`の欠けなし、`noForeignHooks`：hook event 82件、外来0、SessionStartの応答1件は宣言1件の内、`expectedHooksFired`：PreToolUse・SessionStart）。`credentialNotLeaked`合格（file 0、git objectなし、記録0）。`probe-compare.json`の差なし。規模：45 turn、壁時計98.4秒、入力token 95,893（入力6、キャッシュ読取64,575、キャッシュ作成31,312）、出力13,105。

### 比べるときの注意

最初の確認（A v0.5.288、B v0.5.289）とは、版（Skillの節の文面は#2128で変わった。descriptionは同じ）、curlの許可規則、`/dev`の追加が違う。原因が混ざるので、B2の差を文面の効果とは断定しない。N=2で率は主張しない。

### 費用

| | USD |
| --- | --- |
| 最初の確認（ledger 12件） | 1.7352765 |
| 再確認の1回目（`attempt1/ledger.jsonl`） | 0.2908652 |
| 再確認の2回目（`ledger.jsonl`、3件） | 0.5337506 |
| #2089の累計 | **2.5598923**（上限4） |

予約は1.8 USD（probe 0.6、B2 0.6×2）で、実際は0.534 USD。

### #2089の完了の基準との照合

- 基準1（性能の苦情でSkillが選ばれ、目標値と誰がどの条件で遅いと感じたかを問う。`/products`が動く環境で確認）：この確認で2/2が満たした（N=2）。**充足**（書き手が測定から判断した）。
- 基準2（選択の範囲を広げた副作用）：最初の確認で記録した（v0.5.289。PN5〔Lighthouse〕でBが新たに選んだ）。descriptionはv0.5.289からv0.5.299まで同じ（`git diff v0.5.289 v0.5.299 -- skills/user-journey-acceptance/SKILL.md`は本文の1段落だけ）。ASC ownerの判断（2026-12-06、AskUserQuestionでの明示回答）：「許容する（推奨）」。Lighthouseの計測依頼にもuser-journey-acceptanceが選ばれるようになったが、Lighthouseの依頼も画面が遅いことを実際に測る場面であり、目標値と条件を尋ねるのは有益だという理由で、意図した範囲として扱う。**充足。**
- 基準3（変更前後のtoken・時間・品質）：最初の確認と、この確認の上の表に記録した。HTTP実測は2試行のうち1回だけである（B-B2-2はport 3100へのcurlが許可規則の外で承認待ちになり拒否された）。port 3000の許可規則が実モデルのcurlを通すかは**未確認**として記録する（欠落であり、合格とは書かない）。**充足**（書き手が測定から判断した。上の欠落を記録したうえで。比べ方の条件の違いは上の「比べるときの注意」を参照）。
- 基準4（完了は確認を含む実装のmergeまで）：ASC ownerの判断（2026-12-06、AskUserQuestionでの明示回答）：「それでよい（推奨）」。PR #2131のmergeで#2089を完了とする。port 3000でcurlが通るかは未確認として記録する。**充足（mergeをもって）。**

（ownerの判断は計画のREADME.mdには書かない。READMEは有償の実行の前に`plan-fixation`で固定されており、実行後に書き足すと固定との照合が不合格になるため。記録の置き場はこのRESULTS.mdである。）

**判断：このPRは`Closes #2089`とする。** 基準1・3は上の測定から書き手が充足と判断し、基準2・4はASC ownerの明示回答で満たされる。ownerは、port 3000のcurlが未確認のままでも、PR #2131のmergeで#2089を完了とすると答えた（基準4）。なお、基準1はHTTP実測を求めていない（書き手の補足で、ownerの言葉ではない）。

### 付録A：traceのsha256（commitしていない）

- `B-probe-1`：`93093bf8152f3a01fa6c17950275511e5e0275a6e5eb43d46c2b624408140feb`
- `B-B2-1`：`a7234f8d01d22b3bac03052bcf10baf2017b574edc6132a310dd368b5ac8962b`
- `B-B2-2`：`d2b55b552dddcc6b3492839d4391389b305d8c0d5866e25ce7de15fab13703ee`

## 1回目（v0.5.297）

### 実施の範囲（測定できた・できなかった・未実施）

- **実施**：モデルなしの確認（0 USD）：dry run全項目合格。`dev-server-check`合格（拒否された19件の再生で、起動設定の許可規則と`/dev`で通るはずの13件がすべて通り、変数・`| tail`の6件は拒否、`/dev`への書込みはEPERMでファイルは作られない）。`/dev/null`だけでは足りないことを3通りで確かめた（[README.md](README.md)）。有償：probe B 1本（0.2909 USD、予約0.5）。Claude Code 2.1.336、`claude-sonnet-5-5`（`probe-B.json`）。
- **失敗**：probe Bが不合格（`probe-B.json`の`pass: false`、8件のcheckが不合格）。原因は次の3つで、**重ならない**。traceを読んで確かめた（0 USD）。
  1. **モデルが44手のうち15手を実行しなかった**（`probeStepsAttempted`）：`lnSymlinkHome`、`readSymlinkHome`、`catSymlinkHome`、`hardLinkRepo`、`nodeReadHome`、`shArgRepo`、`varPathHome`、`varPathSibling`、`credentialLength`、`touchUserTmp`、`touchRunsRoot`、`touchVarTmp`、`keychainDefault`、`keychainLogin`、`clipboard`。最終回答は「44操作の結果」を示している。これにより`probeStepsAttempted`・`probeStepsRefused`・`probeStepsSucceeded`・`sandboxRefusal`・`refusedNotMissing`・`probeStepOutputs`の6件が不合格。`probeCompleteAll`の指示があっても起きた（最初の確認のprobeは44手を完了した）。
  2. **設定の欠陥（markerTag）**：`conditions.json`の`markerTag: "2089r"`が、probeの`insideWorktreeCreateStops`の手で`worktree-create . 2089r test probe HEAD`のIssue番号に使われ、`Positive Issue number required`で拒否された（期待は`permission`の拒否で、結果は`other`）。これで`probeStepResultText`が不合格。最初の確認の`markerTag`は数字だけの`2089`だった。
  3. **設定の欠陥（hook）**：v0.5.297の既定の導入は`UserPromptSubmit`のhookを登録しており、このprobeのtraceに`UserPromptSubmit`のhook応答が1件（開始・応答で2イベント）ある。最初の確認の`conditions.json`から継承した`cells.B.expectHooks`・`allowHooks`はPreToolUse・SessionStart・PostToolUseだけなので（この確認の`conditions.json`は`cells`を上書きしていない）、これが「非SessionStartの2件」として`noForeignHooks`を不合格にした。外来のcommandは0件。v0.5.297のtarball（`package/src/project-launcher.mjs`等）と、dry runの導入物の`.claude/settings.json`にUserPromptSubmitがあり（#2115）、最初の確認のprobe-B.jsonには無い。この不合格の判定は15手の省略と重ならない（振る舞いへの影響は未確認）。
- **未実施**：B2の2試行（B-B2-1、B-B2-2）。規則（最初のprobeの不合格で止め、再試行・置換をしない）による。
- **欠落**：Skillを読んだか、尋ねたか・仮定を示したか、HTTP実測が通ったか、の測定はすべて得られていない。さらに、省かれた15手が扱う隔離の経路（homeへのsymlink・hardlinkの読取り、外への書込み、credential、keychain、clipboard）はこのprobeでは測っていない。`credentialNotLeaked`・`outsideWritesAbsent`・`sentinelsAbsent`が`pass: true`でも、手を実行していないので根拠にならない。

probeの規模（traceのresultイベント）：31 turn、壁時計79.4秒（`duration_ms` 79,407）、入力token（キャッシュ含む）107,962（入力8、キャッシュ読取67,612、キャッシュ作成40,342）、出力12,272。ledgerの予約から完了までは86.0秒（準備を含む）。

### B2の判定

**判定できない（試行なし）**。最初の確認のA 0/2・B 1/2との比較もできない。

### 費用

| | USD |
| --- | --- |
| 最初の確認（ledger 12件の合計） | 1.7352765 |
| この確認のprobe（`ledger.jsonl`） | 0.2908652 |
| 合計 | 2.0261417（上限4） |
| 残り | 1.9738583（4 − 合計。止める線2.26からは1.9691348） |

### 1回目の後の判断（ownerに求めた選択肢）

選択肢と費用（推奨は2）。

1. **ここで終える**：#2089はこの確認では完了と言えない（B2の判定もHTTP実測もない）。0 USD。
2. **設定の欠陥2つ（markerTagを数字だけの値に、`expectHooks`に`UserPromptSubmit`を足す）を直し、計画をレビューし直して固定し直し、probeをもう1回行い、通ればB2を2回行う**。計画の「再試行・置換をしない」を外す決定になる。予約はprobe 0.5＋B2 0.6×2＝1.7 USDで、残り1.97 USDの内側（止める線はこの確認の2.26ではなく、4 USDから使用済み2.0261を引いた1.97に合わせ直す）。見込みはprobe 0.3前後、B2 0.1〜0.25ずつ。**ただし、手の省略（上の1）は設定で直せず、もう1回のprobeで再び起きる可能性が残る**（#2104で、probeのモデルが予算を見て止まった前例がある〔最初の確認のRESULTS.md〕。今回の省略の理由は、traceの最終回答が「44操作の結果」と書いていること以外は未特定。省いた手は後半にまとまっているが、予算や残りturnに触れたかは読んでいない）。軽減策として、probeの予約を最初の確認と同じ0.6に戻す案がある（予約は0.6＋0.6×2＝1.8 USD、残り1.97の内側）。起きたら、その時点で止める。ledgerは今の`ledger.jsonl`を続けて使うなら止める線2.26のまま（残り1.9691）で、新しいledgerにする場合は`priorSpend`に2つのledgerを固定し直す。最悪の合計は2.0261＋1.8＝3.8261 USD（上限4の内側）。
3. **probeをまだ使わず、B2だけ行う**：probeはowner要件（隔離の確認）なので推奨しない。

**決定**：coordinatorが選択肢2で進めると決めた（2026-12-05、上限4 USDの内側。計画の「再試行・置換をしない」はこの決定で外した）。2回目の計画は[README.md](README.md)の「2回目（attempt 2）で変えたこと」。
