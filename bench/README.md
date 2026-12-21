# 日常ベンチマーク（#2174）

ASCを改善するたびに、品質・速度・コストを短時間で機械的に確かめる道具。評価にAIを使わず、人も採点しない。開発用の資産であり、配布物（`package.json`の`files`）に入れない。

## 課題の3種類と使い分け（#2183）

| 種類 | 何を確かめるか | いつ使うか | 実行 |
| --- | --- | --- | --- |
| 固定課題（`tasks/T1`〜`T6`、Standardだけの`R1`） | 同じ課題での継続比較（保存した基準値と比べる） | ASCを変えるたび（Quick）、変更に関係する課題（Standard） | `quick`、`standard --tasks T1,T3` |
| 派生課題（`T2d`・`T3d`、`derived.mjs`） | 固定課題の文面・初期コードへの過学習でないか（仕様を変えた同種の課題でも同じ向きの差が出るか） | 固定課題で良く見えた改善を採る前 | `standard --tasks T2d,T3d [--seed <整数>]`（下の「派生課題」） |
| 未公開課題（`U<数字>`。このrepositoryの外） | ASCの開発者が見ていない課題への汎用性 | 固定・派生課題で良く見えた改善を採る前 | `standard --tasks-dir <directory> --tasks U<数字>,...`（下の「未公開課題」） |

派生課題・未公開課題は指定したときだけ実行し、Quick（固定課題6問）の内容と時間は変えない。

## Quick

```text
node bench/run.mjs quick
```

1. `fixture/`（小さなnode project）へ、このrepositoryのASC（`--asc`で変更可）を`project-assets --register-claude-skill --apply`で入れた雛形を、OSの一時directoryの新しいdirectory（`asc-bench-*`）に作る。ただし`os.tmpdir()`（`TMPDIR`）がClaude Codeの利用者別一時directory（`/tmp/claude-<uid>`）の配下なら、macOSの利用者ごとの一時directory（`getconf DARWIN_USER_TEMP_DIR`）か`/tmp`のうち配下でない最初のものへ移し、標準エラーに出して`conditions.trialRootRelocated`に記録する（比べる条件には入れない。移せなければ測らない）。その配下に置いたprojectではCLAUDE.mdが自動でcontextに入らず、利用者と違う経路を測るため（#2224。Claude Code 2.1.339・haikuの1試行ずつで、配下では入らず配下の外では入った。除外の規則はClaude Codeの内部で確かめていない）。この記録の無い基準値（2026-12-07に保存した`baselines/`の4件を含む。作業領域のpathは伏せてあり、置き場所を確かめられない）との比較には、規約の読込みに関わる差は参考にとどめるという警告を添える。軽い道の設定`{"testCommand": ["npm", "test"]}`も置く。
`--no-asc`では、ASCを入れず（`project-assets`も軽い道の設定も無い）同じ初期コードを雛形にする（ASCなしの基準値用。指示文は同じ）。
2. 課題（`tasks/T1`〜`T6`）ごとに雛形を写し、`tasks/<課題>/files/`を重ね、Gitの初期commitを作る。隠した受入test（`hidden.mjs`）は写さない。
   試行の前に、課題ごとの初期コード（雛形＋`files/`）で`npm test`を実行し、1つでも失敗すれば測らずに終了値2で止める（失敗する課題とtestの出力の末尾を示す）。初期コードのtestが失敗すると、どの試行も壊れたtestから始まり、試行がtest scriptを直す（`package.json`の変更。ASCではrisk-checkが依存の変更とみなし、軽い道を使えない）ため、課題と関係の無い作業が結果に混ざる。`fixture/package.json`のtest scriptは`node --test`（引数なし）とする。`node --test test/`はNode.js 24でdirectoryをfileとして扱い失敗する（#2174の旧い基準値はこの状態で測っていた）。引数なしの`node --test`は、Node.js 24では`.`で始まるdirectory（`.worktrees/`）を探さないが、Node.js 20では`.worktrees/`の中まで探し、試行がrepositoryの直下で`npm test`を実行するとworktreeのtestも動く（どちらも確かめた）。Node.js 22での探索範囲は確かめていない。判定用のcloneには`.worktrees/`が無いため、合否には影響しない。事前確認と判定の`npm test`・受入testには、親が`node --test`のときに入る`NODE_TEST_CONTEXT`を渡さない（渡すと子の失敗が親へ回り、終了値0になる）。
3. 各課題を1回、最大4並列で`claude -p "<prompt.txt>" --model sonnet --no-session-persistence --setting-sources project --permission-mode bypassPermissions --output-format stream-json --verbose --max-budget-usd 1`（stdinは`/dev/null`）で実行する。`--permission-mode`は下の「確認ありの設定で測る」で変えられる（既定は`bypassPermissions`）。本体の`claude`は、実行前に`PATH`から決めた本物の実行fileで起動する（下の「試行の中で起動したclaude」のshimを通さない）。試行は独立したprocess groupで動かし、時間切れ（`--timeout-sec`）ではgroupへSIGTERM、10秒後にSIGKILLを送る。本体が終わった後に残る孫プロセスも止める。
4. 全試行が終わった後に（実行中の試行から判定用のcloneが見えないように）、各課題のcommitのある作業branch（無ければ`main`）をcloneし、そこへ`hidden.mjs`を置いて実行する。受入testの結果は`hiddenPass`・`failures`として別に残す。
5. 表と、保存した基準値（`baselines/*.json`、`--baseline <名前>`で絞る）との比較を標準出力へ、JSONを`--out`（既定は作業領域の`result.json`）へ書く。試行のrepositoryと判定用のcloneは消し（`--keep`で残す）、traceと結果は作業領域に残す。

初期コードと判定のGitは`GIT_CONFIG_GLOBAL=/dev/null`・`GIT_CONFIG_NOSYSTEM=1`で動かし、利用者の設定（hooks・署名等）を読まない（user.name・emailはrepositoryに設定する）。試行の中の`claude`が使うGitは、この隔離をしない。

### 合否と終了値

試行は、次のすべてを満たすときだけ合格（`lib.mjs`の`decidePass`）。満たさない理由は`reasons`と表の備考に出る。

- 隠した受入testの1行目が`[]`で終了値0
- 時間切れでない・`claude`の終了値が0・結果JSONがある・`is_error`でない
- 判定用のcloneで`npm test`が成功

全課題が合格なら終了値0、不合格があれば1、測れなければ2（初期コードの`npm test`が失敗する、`claude`を起動できない、試行の準備・実行や判定で例外が出た、基準値との比較で例外が出た）。1課題の例外はその課題の失敗として記録し、他の課題は続ける。Ctrl-C・SIGTERMでは試行のprocess groupを止め、作ったrepositoryと雛形を消して終わる（traceは残る）。`--skip-claude`は初期コードのまま判定する（全件が不合格になることで、準備と判定の経路を無料で確かめる）。

### 手順の完了（合否とは別。#2179）

合否（`decidePass`）は実装の品質の物差しとして変えない。それとは別に、ASCありの試行ごとに手順を終えたかを`trials[].procedure`に記録する（`review-completion.mjs`。ASCなしは`applicable: false`＝該当なし、`--skip-claude`では記録しない、実行・判定の例外（`harnessError`・`judgeError`）のある試行や記録を集められなかった試行は`completed: null`＝不明。この条件は`run.mjs`と`rescore.mjs`で共用する（`procedureOfTrial`））。合格でも独立レビューを終えていない試行が安く見えるのを防ぐためで、費用・token・中央値・倍率（ASCあり÷なし）は今までどおり全試行の値で出し、手順を完了していない試行の費用を消さない。

- 読むのは、試行のtrace（Bashの呼出しとその結果）・`claude-ledger`（試行の中で起動したclaude）・試行のrepositoryのGitと、traceに出たhost-sessionの出力先の`status.json`だけ。`status.json`は、対象（`targetDirectory`。絶対pathだけ）がその試行の作業rootの中のものだけを使う（並列の試行が同じ固定pathの出力先を使うと、別の試行のレビューを読むため）。設定directory（`<試行>/config`）の中は読まない。結果には件数・判定・SHA・model名だけを残し、レビューの本文・branch名・session名・risk-checkの理由は残さない。
- `riskCheck`：最後の`ASC risk-check: path=<light|normal>`の行（Bashの結果の行頭だけ。Skillの説明文の`path=light`は数えない）。無ければ`none`。
- `reviewSessions`：host-sessionのレビュー記録数（経路1は一意のsession idで数える。改名の`--resume`は`renameResumes`に数え、sessionに入れない。経路2は読めたレビューの`status.json`の数で、準備・失敗など未完了の記録も含む）。`reviews[]`に初回／再確認（`kind`。`status.json`が読めなければ前のレビューとHEADが違うかで推定し、`kindSource: inferred`）、判定行（high・medium・low・question。ledgerの結果から、ASCの`parseVerdict`（`src/review-evidence.mjs`。host-session・merge-checkと同じ）で読む：最後の空でない行で、強調・backtickの飾り、code fenceの囲い、後ろの対象情報の行（`HEAD: <sha>`・`sha256: <hex>`等2行まで）を許す。`question=<n>`は判定行の`low=<n>`の直後だけを読む。ledgerで読めなければ`status.json`の判定を使う）、対象HEAD、Reviewerの実model、`status`（`status.json`の`status`。読めなければ`null`、読まないdirectoryの下にあり得れば`unknown`）。経路2（`claude-subagent`）のレビューはledgerを通らないので、読めたレビューの`status.json`から未完了を含めて加える。経路1と経路2のレビューは終わった時刻（経路1は起動の記録の開始時刻＋時間、経路2は`status.json`の`finishedAt`）の順に並べ、最後のものを最後のレビューとする（時刻の分からないレビューがあれば並べ替えず、経路1の後に経路2を置く）。
- `lastReviewedHead`・`finalHead`・`unreviewedCommits`：最後のレビューの対象HEAD、判定したbranchのHEAD、その間のcommitの数（最後のレビューのHEADが祖先でなければ`null`）。
- `remainingHighMedium`：最後のレビューにHigh・Mediumが残るか。`openQuestions`：判定行の`question=<n>`。判定行に`question`が無ければ0件ではなく`null`（`questionClassified: false`、区分なし）。質問が確認済みかはここでは判定しない。
- `completed`：次のどれにも当たらなければ`true`（完了）。当たれば`false`で、理由は`reasons`。記録から決められなければ`null`（不明。理由は`unknown`。0件や完了とはしない）。
  - normal（またはrisk-checkなし）なのに独立レビューが無い
  - 最後のレビューの後のcommitがある（未レビュー）／最後のレビューに判定行が無い（ledgerでもstatus.jsonでも読めない。status.jsonが読まないdirectoryの下にあり得る（`status: unknown`）なら、そこに判定があり得るので不明）
  - 最後のレビューの`status.json`が読めて`status`が`completed`でない（判定行を返した後でも、レビュー中に対象HEADや作業treeが変わればhost-sessionは`failed`にする。読めなければ判定行だけで決める。ただし読まないdirectoryの下にあり得れば不明。下のrescoreの効果を参照）
  - 最後のレビューにHigh・Mediumが残る
  - lightなのに自己確認の行が無い、またはlightの判定の後にcommitがある
- `lightSelfCheck`：lightで終えた試行の最終の報告に、自己確認の行があるか（lightでなければ`null`）。ASCの規約（`skills/asc/references/light-path.md`）は「PR（無ければ完了報告）に1行を残す：`ASC path=light / gate: risk-checkの結果 / tests / CI / diff digest / 自己確認`」なので、PRの無いbenchの試行では最終の報告で確かめる。数えるのは、行頭が`ASC path=light`で、その後が行末か` /`で続く行だけ（規約の形の行と、`ASC path=light`だけの行）。最終の報告はMarkdownなので、1行を書くときの飾りは許す：前後の空白、引用の`>`（重ねても可）、箇条書き（`-`・`*`・`+`の後に空白、または`・`）、番号付き（`1.`・`1)`）、checkbox（`[ ]`・`[x]`）、見出し（`#`）、行頭からの強調（`**`・`__`・`*`・`_`）とbacktick（1〜3個。閉じは`light`の直後でも行末でもよい）。文中の引用（「`ASC path=light`の1行を残す」のように`light`の直後がbacktickと文字で続く形）、`ASC path=lighter`のような別の語、行の途中や表のセルの中の`ASC path=light`は数えない。
- `usage`：親（試行の本体のtrace）とReviewer（試行の中で起動したレビューのsession。改名を含む同じsessionの最大値で1回）別の、費用と入力・出力・cache作成・cache読取りのtoken。経路2のReviewerは親の`modelUsage`に含まれる。`children.sessions`は従来どおり起動の数（改名の`--resume`を含む）のままとし、一意のsession idの数を`children.uniqueSessions`に足した。
- 集計：課題ごと（`summary[].procedure`）と全体（`totals.procedure`）に、手順を完了した合格数（`completedPasses`）・完了／未完了／不明の数・レビューのsession数の中央値・未レビューのcommitがある試行の数、lightで終えた試行の数（`lightTrials`）とそのうち自己確認の行があった数（`lightSelfCheckLines`）を出し、表を合否の表の後に出す。手順の記録の無い旧い結果では`null`で、旧い結果・基準値を読んでも（`--against`・比較・基準値化）落ちない。

既存の結果に後から当てるには、`--keep`で残した作業rootとその実行の結果JSONを渡す（課金のかかる起動はしない。試行の`config`と`tmp`は読まない）：

```sh
node bench/rescore.mjs <作業root> --result <結果.json> [--out <手順を足した結果.json>] [--usertmp <macOSの利用者ごとの一時directory>]
```

試行のdirectoryは`<課題>-<回>`（Quickは`<課題>`）。作業rootに無い試行は記録せず（`procedure: null`）、名前を出す。

rescoreが`<試行>/tmp`を開かないことの効果：host-sessionの既定の出力先は試行のTMPDIR（`<試行>/tmp`）の下なので、`run.mjs`が読めた`status.json`（経路1の`failed`、経路2のレビュー、`kind`）をrescoreは読めない。そのため、読めるどの`status.json`とも照合できなかったレビューのsessionは`status: unknown`とし、最後のレビューがそれなら判定行だけで完了とせず`completed: null`（理由は「最後のレビューのstatus.jsonを読めない」）にする（他の理由（後のcommit・High/Medium）があれば`false`のまま。これらはstatus.jsonによらずrunと同じ）。経路2を使った試行は、読まなかった経路2のレビューが最後にあり得るので`completed: null`にする。`kind`は推定（`kindSource: inferred`）になる。完了・未完了がrunと逆になることは無いが、rescoreはrunより「不明」が多くなる。`run.mjs`でも、traceに出た出力先が設定directory（`config`）の下にあれば同じく扱う。`--skip-claude`の結果の試行には記録せず、`harnessError`・`judgeError`のある試行は不明（`completed: null`）とする（`run.mjs`と同じ条件）。traceの`<usertmp>`は既定で今の`getconf DARWIN_USER_TEMP_DIR`へ戻す。

### 試行へ渡す環境変数

試行には許可リストの環境変数だけを渡す（`lib.mjs`の`trialEnv`）：`PATH`（先頭に試行ごとのshimのdirectoryを足す）・`HOME`・`USER`・`LOGNAME`・`SHELL`・`LANG`・`LC_*`・`TERM`、認証とmodelの指定に使う`ANTHROPIC_*`・`CLAUDE_CONFIG_DIR`・`CLAUDE_CODE_OAUTH_TOKEN`・`CLAUDE_CODE_USE_BEDROCK`・`CLAUDE_CODE_USE_VERTEX`、それと`ASC_NOTIFY=0`。`TMPDIR`・`TMP`・`TEMP`は、親の値でなく試行ごとのdirectory（作業領域の`<試行>/tmp`、試行の後に消す。`--keep`では残す）にする。`mktemp`等で一時pathを作る試行は互いに分かれるが、modelが`/tmp/asc10`のような固定のpathを直接書くことは防げない（#2179の計測では、前の実行の残りと衝突して`EEXIST`になった試行があった）。代わりにbenchは検出して警告する（下の「`/tmp`の固定pathの検出」）。親のClaude Codeのsession固有の変数（`CLAUDE_CODE_SESSION_ID`等）や、他のサービスのtokenは渡さない。Bedrock・Vertexの認証（`AWS_*`等）は渡さないので、それらで使う場合はリストを足す。

`trace.jsonl`・`stderr.txt`・結果JSONは、書き出すときに作業領域のpathを`<root>`、`$HOME`を`<home>`、試行へ渡す秘密（名前にKEY・TOKEN・SECRET・PASSWORDを含む環境変数）の値を`<redacted>`へ置き換える。

### 試行の中で起動したclaude（子session）

ASCの独立レビューは、試行の中で`host-session claude`（ASCのCLI）が別の`claude -p`として起動することがある。その費用・tokenは試行の本体のtraceに入らないため、数えないとレビューを別sessionで行う試行が安く見える。そこで、試行ごとに作業領域の`<試行>/bin/claude`へshim（Node.jsのscript。shebangは`run.mjs`を実行したNode.js）を作り、試行の`PATH`の先頭に置く。shimは本物の`claude`（shimを足す前に`PATH`の絶対pathのdirectoryから決めたpath。決められなければ測らずに終了値2で止める）を同じ引数・stdinで起動し、stdout・stderr・終了値をそのまま返し（本物のstdout・stderrはshimを通すpipeにし、呼出し元のものを継がせない。`host-session`は時間切れで直接の子（shim）だけを止めるが、shimが止まれば呼出し元のpipeは閉じて待ち続けない。shimは見張りのprocessを1つ起動し、shimとのpipeが閉じれば見張りが本物へSIGTERMを送り、2秒で終わらなければSIGKILLを送る（SIGTERMを無視しても止まる）ので、時間切れの後に本物が動き続けない。それでも残ったものは試行の終わりにprocess groupごと止める）、stdoutの写し（`<試行>/claude-ledger/<id>.out`）と起動の記録（引数（伏せ字の置換が一致するよう切り詰めない）・終了値・時間。`<id>.json`、起動の直後と終了時に書く）を残す（`lib.mjs`の`claudeShimSource`）。本物の`claude`が終わった後にstdoutを握る孫が残っても、出力の吸い出しを最大2秒（`SHIM_DRAIN_MS`）待って終わる。記録の書込みに失敗しても、`claude`の起動と出力は止めない。記録はtraceと同じくpath・秘密を伏せて作業領域に残る（試行の例外・割込み（SIGINT・SIGTERM）で終わる経路でも、書込み元を止めた後に伏せる。伏せ字にできない記録は空にし、空にもできなければ消し、消せなければ失敗を伝える（試行では`harnessError`、割込みの経路ではstderr）。shimを通した`host-session claude`（`--help`の確認・`--output-format json`のレビュー・`--resume`での改名）が成功することを実際に確かめた。

- `-p`・`--print`のある起動を子sessionとし、出力（`--output-format json`の1つのobject、`--verbose`の配列、`stream-json`の行）の結果のeventから費用・token・`duration_api_ms`を取る（`summarizeChildren`）。結果のeventは引数の`--output-format`（`--output-format=…`も）が`json`・`stream-json`の起動だけから読み、text・形式不明の出力は内容がJSONに見えても読まない（欠測）。それ以外の起動（`--help`・`--version`等）は数えるだけ（`otherInvocations`）。
- 試行の費用・token（`costUsd`・`tokens`）と、API時間（`apiMs`）は本体と子sessionの合計（`withChildren`）。本体だけの値は`top`、子sessionの回数・費用・token・API時間・model・起動ごとの値は`children`に残す。合計（`totals`）・Standardの中央値・基準値との差はこの合計を使う。合否（`decidePass`）には使わない。
- 結果のeventや費用の無い子session（text出力、時間切れ等で止められた起動）、tokenの値が1つも無い`usage`（`{}`等。明示の`0`は計測値）は0とせず欠測とし、試行の値は下限（`costLowerBound`・`tokensLowerBound`・`apiLowerBound`、表では`≥`）、合計も下限とする。`host-session claude`の改名（`--resume`で`/rename`を送る。#2179）はjson出力で、モデルを呼ばなければ費用は増えない。`--resume`の結果は会話の累計を返すため、同じ`session_id`の結果は費用・token・API時間の最大値を1回だけ数える（shimは出力形式を変えない）。下限の試行がある結果は、`--allow-incomplete`が無ければ基準値にしない。
- 表の子sessionの欄は、回数・費用・tokenの合計で、欠測の子sessionがあれば`≥`、全部が欠測なら`-`とする（0と出さない）。下限（`≥`）のAPI時間の秒は、丸めると下限より強い主張になるため切り捨てて出す（欠測の無い値は丸める）。
- 子sessionのmodelは`conditions.childModelsObserved`に記録し、比べる条件（`modelsObserved`）に入れない（ASCが選ぶレビューのmodelは比べたい対象のため）。
- 試行の中のshellの設定（`~/.zshrc`等）が`PATH`の先頭に別の`claude`を足すと、shimを通らず数えられない。shimを通らなかったことは機械では検出しない。
- 保存した基準値（`baselines/*.json`・`baselines/standard/*.json`）はshimの前に測った。それらの試行のレビューは同じsessionのサブエージェント（Agent tool）で行われ、費用は本体の`modelUsage`に入っているため、子sessionは無く、値はそのまま比べられる（比べる条件は変えていない）。

### 確認ありの設定で測る（`--permission-mode`。#2179・#2192）

`--permission-mode <mode>`で、試行の本体の`claude -p`に渡す確認の設定を選ぶ。値は`acceptEdits`・`auto`・`bypassPermissions`・`default`・`dontAsk`・`manual`のどれか。Claude Code 2.1.347の`claude --help`の選択肢から、変更を行わない`plan`を除き、選択肢に出ないが受け付ける`default`を足した（`claude --permission-mode <値> --version`で、`default`・`manual`・`auto`を受け付け、知らない値を拒否することを確かめた）。ASCあり・なし（`--no-asc`）の試行に同じ値を渡す。既定は`bypassPermissions`で、保存した基準値（4件とも`bypassPermissions`で測った）と同じ条件のまま比べられる。

**利用者の経路のtokenを測るときは、確認ありの設定（例：`acceptEdits`）で測る。** `bypassPermissions`ではClaude Code自身の確認（例：`cd`の後の`git commit`、変数を代入したBash）に当たらず、確認ありで使う利用者に起きる「拒否→回復」の往復とそのtokenが入らない（PR #2313の実Hostで、`acceptEdits`では拒否と回復の往復が見えた）。そのため**`bypassPermissions`の値は、確認ありの設定の値と比べられない**。比べる条件（`conditions.permissionMode`）が違う基準値・`--against`との比較は無効になり、差を出さず、その旨の警告を出す。確認ありの比較は、同じmodeで測ってsave-baselineで保存した基準値と行う。

確認ありの設定のheadlessの`claude -p`は確認を出せず、確認の要る道具の呼出しを拒否する。拒否は結果のeventの`permission_denials`に残り、拒否された道具の結果は`is_error`の`tool_result`として試行に返る。試行ごとに`permissionDenials`として次を記録する（`lib.mjs`の`permissionDenialsOf`）。

- `count`：拒否の件数（`permission_denials`の件数）。`byTool`：道具ごとの件数。
- `turnsAfterFirst`：最初の拒否の結果の後のassistantのmessageの数（同じmessage idは1回）。拒否からの回復に使った往復を含む。
- 拒否を1件でも道具の結果と対応付けられなければ（`tool_use_id`が無い、結果の行が無い・読めない）、`turnsAfterFirst`と`recovered`は`null`（欠測）とし、件数は残す。
- `recovered`：最後の拒否の結果の後に、拒否されていない道具の成功した結果があったか。拒否が無ければ`null`。拒否された操作そのもの（例：`git commit`）が後で成功したかは見ない。拒否の後に別の道具（`Read`等）だけが成功しても`true`になる。

結果のeventが無い・`permission_denials`の無い結果は欠測（`null`）とし、0としない。合計（`totals.permissionDenials`）とStandardの課題ごと（`summary[].permissionDenials`）には、件数・拒否のあった試行の数・拒否の後の往復の合計・往復を数えられない試行の数（`turnsUnmeasured`。拒否を道具の結果と対応付けられない試行。往復の合計は下限で、表では`≥`）・記録のある試行の数・欠測の数を出し、表の備考に示す（どの試行にも記録の無い旧い結果では示さない）。子sessionの拒否は数えない（子sessionの確認の設定はASCの起動が決め、benchの指定は渡らない）。

`--observe-permission-requests`（#2333）は任意の受動計測。試行の本体だけにSessionStartとPermissionRequestのcommand hookを追加し、試行外の記録fileに固定の印を保存する。道具の入力や承認・拒否の回答は記録しない。既存の許可規則・permission modeはそのまま使い、hookは承認も拒否も返さない。公式の`--include-hook-events`を使い、Hostの開始・終了event（ID、終了状態、記録成功の固定印のみ）と保存した印を照合する。要求の印の保存エラー、終了eventが無い、重複・不一致、試行の中断、読めないtraceは`null`（欠測）。SessionStartだけでは要求の観測経路が確かめられないため、その試行で正常なPermissionRequest eventが1件も確かめられない場合も欠測とする。観測・照合できた要求の件数は`permissionRequestsObserved`に記録し、Standardではその中央値・最小・最大と欠測数を示す。Observerの有無と計測方法は比較条件に含め、両腕で同じ設定を選ぶ。追加のhook lifecycle eventの入力・出力本文は保存しない。

これは[Claude CodeのPermissionRequest event](https://code.claude.com/docs/en/hooks)の観測数。実際に利用者へ表示された確認や承認の回数とは区別する。headlessで回答者がいないときの拒否も含む。観測対象は本体sessionのIDと一致したeventであり、別sessionやHostの別の確認UIは含まれない。実Hostでの観測経路・実際の利用者回答を含むT6の測定は別途確かめる。

#2333 のT6には、開発用の `--human-permission-sdk <directory>` も用意する。Claude Codeの[公式Agent SDKの `canUseTool`](https://code.claude.com/docs/en/agent-sdk/user-input) が受けた確認をbenchの対話端末に表示し、本人がその1件について `allow` または `deny` と回答する。空入力・不明な入力・途中終了は許可しない。恒久的な許可規則の追加や入力変更は行わない。Claude Code自身の拒否・配布hook・既存の判定を維持する。端末のない自動実行では起動しない。

SDKは実測専用環境に公式 `@anthropic-ai/claude-agent-sdk@0.3.348` を導入し、そのpackage directoryを明示する。既存の公式Claude CLIを指定してSDKを使うため、SDK付属の大型native binaryは不要（SDK導入時に任意依存を省略できる）。本体のnpm配布物や通常の `npm ci` の依存に含めない。SDKの公式公開package全体のSHA-256とClaude CLI版を比較の条件に含め、読み込み前に固定した配布物と照合する。通常のCLI経路とSDK経路は比較条件が異なる。

公式配布版ASCと公開T6の使い捨て合成repoを、実作業repoや個人設定から隔離された環境で測る。`standard --tasks T6 --runs 5 --parallel 1 --isolated-config --permission-mode acceptEdits` にこのoptionを加え、ASCあり・なしを同じ条件で実行する。観測中に許可を求められたら、表示された操作を確認して本人が回答する。別の目的・対象を含む操作は拒否する。

`humanPermission` は親SDKに届いた実際の要求と回答を集計した結果。開始、要求、表示、回答、終了の対応が欠けた場合は回数と本人の待ち時間を欠測とする。子CLIを起動した試行は子側の本人確認がこの経路では観測できないので、親の観測数を保持し、全体の確認回数は欠測とする。親・全体の中央値・最小・最大と欠測数、本人の待ち時間を別に記録する。両腕の合否・token・時間と併せて評価する。実際のT6 5回ずつによる受入が完了するまでは、集計の合成testを実測の代わりにしない。

SDKの接続境界を実モデルやログインなしで確認する開発用fixtureは `test/helpers/human-permission-sdk-fixture.mjs`。外部通信のない使い捨てLinux containerで、固定SDKを `/sdk/package`、公式Claude Code 2.1.348を `/home/node/official/node_modules/.bin/claude` に読み取り専用で用意する。公開sourceをread-onlyでmountし、空の書込み可能な `/work` と `/tmp` を用意する。`normal`・`disconnect`・`cancel` の各scenarioを指定してfixtureを起動し、`normal` は合成ファイル3件に `allow`・`deny`・`allow` と回答する。ローカルだけの合成Messages API応答を公式CLI・SDKに通し、許可した合成ファイルだけの生成、拒否・切断・中断時の非生成と集計を確認する。API keyはfixture内の固定した合成値のみで、実アカウントへの通信には使わない。通常のCIと利用者配布物へこのfixtureのSDK・CLI依存は加えない。


- 合否の判定は変えない。判定は試行のrepositoryのcommitを使うため、拒否された`git commit`から回復しなければ、受入testの不合格として出る。
- 許可の規則は試行のprojectの設定（`--setting-sources project`）から読むため、ASCあり・なしでは許可の規則が違う。同じmodeでも、拒否される操作は同じではない。

**これはサンドボックスではない。** `bypassPermissions`の試行は、利用者の権限でcwdの外（`~`、ASCのcheckout、グローバル設定等）にも書き込める。環境変数を絞っても、`HOME`配下の設定・認証情報のfileは読める。

### 利用者配布版を隔離して測る（`--asc <導入したpackage>`・`--isolated-config`）

利用者の体験を主張する計測（[品質基準](../.agent-skill-chain/docs/02_品質基準.md)の「利用者配布版の検証」）は、このrepositoryのsourceでなく、GitHub Releaseのtarballを[利用手順](../v05/USAGE.md)のとおり専用の一時prefixへ`npm install --offline`したpackage（`<prefix>/node_modules/agent-skill-chain`）を`--asc`に渡して測る。雛形への導入は、そのpackageのCLIで`project-assets --register-claude-skill --apply`を行う（Quickの手順1と同じ）。`--asc`のdirectoryがGitのcheckoutの最上位でなければ`conditions.asc.source`を`package`とし、commitの代わりに`package.json`の版（`asc.version`）と内容のhash（`asc.packageHash`、`node_modules`を除く）を記録する（別のrepositoryの中に置いたpackageで、外側のcommitをASCのcommitと記録しない）。tarballのsha256（SHA256SUMSとの照合）は結果に入らないので、報告に書く。

`--isolated-config`は、試行ごとに作業領域の`<試行>/config`を空のまま作って`CLAUDE_CONFIG_DIR`に渡し（親の値は渡さない）、試行の後に消す（`--keep`では残す。残した設定directoryと`<試行>/tmp`は、traceや子sessionの記録・写したtranscriptと違い、作業領域のpath・`$HOME`・秘密を伏せていない）。`--skip-claude`とは同時に指定できない。利用者の設定・全体のCLAUDE.md・記憶・plugin・MCPを試行に読ませないためで、`conditions.isolatedConfig`に記録し、比べる条件に入れる（記録の無い結果は`false`とみなす）。認証は親の環境変数`CLAUDE_CODE_OAUTH_TOKEN`（`claude setup-token`の長期token）で渡す。親の他の環境変数を試行に渡さないよう、`env -i`で`HOME`・`PATH`・`USER`・`LANG`等とtokenだけを与えて`run.mjs`を起動する（例：`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LANG=ja_JP.UTF-8 CLAUDE_CODE_OAUTH_TOKEN="$(cat <tokenのfile>)" node bench/run.mjs standard --tasks T1,T3 --asc <package> --isolated-config`。tokenの値を表示・記録しない）。試行の中で起動したclaude（子session）は同じ設定directoryを使う。Claude CodeはBashの子processへ`CLAUDE_CODE_OAUTH_TOKEN`を渡さないため、環境変数だけでは試行の中の`host-session claude`が認証で失敗する（#2179）。そこで`--isolated-config`では、tokenがあれば試行の設定directoryへ保存済みログインの`.credentials.json`（mode 600）を置く（利用者がログイン済みの環境と同じく子が認証できる）。このfileは試行の後・例外・SIGINT/SIGTERM/SIGHUP・processの終了時（exit handler）に、`--keep`でも消し（試行の途中で消せなければ試行を失敗として記録する。割込み・process終了の経路で消せなければ、結果JSONは書けないので、tokenを含まない`<--outの値>.cred-failure.json`（--out無しなら一時領域の`asc-bench-<pid>.cred-failure.json`）を書き、終了値を2にする）、traceや記録には書かない（テストで確かめる。SIGKILLやcrashでは消せないので、作業領域の`<試行>/config/.credentials.json`を手で消す。実際のClaude CodeがこのfileからKeychain等へ別の写しを作るかは確かめていない（実測後の`security dump-keychain`に`Claude Code-credentials`は0件）。試行の後・SIGINT/SIGTERM/SIGHUP・process終了時（正常と捕まえていない例外）・置く前に失敗した試行が他の試行のfileを消さないこと）。隔離の確認（initイベントのMCP・plugin・Skill・cwd・`memory_paths`）は、bench自体は行わないので`trace.jsonl`で確かめる。

### 隔離試行のtranscript（#2258）

`--isolated-config`では、設定directoryを消す前に、その`projects/`の配下のtranscript（jsonl。親のsession・試行の中で起動した子session・サブエージェントの`<session>/subagents/agent-<id>.jsonl`）を`<試行>/transcripts/`へ写す（既定で有効。`--no-transcripts`で無効。`--isolated-config`なしでは指定できない）。projectのdirectory名（cwdの絶対pathを`-`でつないだ名前）は落とし、`projects/`自体とその配下のsymlinkは辿らない。試行が例外で終わっても、設定directoryが残っていれば写す。認証token（`CLAUDE_CODE_OAUTH_TOKEN`と、名前にKEY・TOKEN・SECRET・PASSWORDを含む渡した環境変数の値。JSONの文字列の中のescapeの形も、長い順に）は`[REDACTED-TOKEN]`へ置き換え、作業領域・`$HOME`のpathはtraceと同じく伏せる（transcriptでは、jsonlの中のpathに出るprojectのdirectory名の形（`-`でつないだ形）も伏せる。traceと子sessionの記録は従来のまま）。書いた後に読み直してtokenが残ればそのfileを消す。結果の`trials[].transcripts`に、写したfile数・tokenの置換数（`tokenReplaced`）・書いた後に残った数（`tokenResidual`、0であること）・写せなかった理由を記録する（写せなくても試行の合否・測定には影響しない）。tokenの値は表示しない。

集計は`node bench/transcripts.mjs <作業領域>/<試行>/transcripts [--json]`で、sessionごと（fileごと）に、往復（assistantのmessage数）、tool呼出しの名前ごとの回数、Readの対象pathと量（`bytes`はモデルへ返した内容、`fileBytes`はfileの内容。記録に無ければ`-`）、Glob・Grepの回数、BashからのASCのCLI（`asc-v05.mjs`のsubcommand。`env`・`timeout`・`sh -c`の後の起動も数え、`grep asc-v05.mjs`のように名前が出るだけのものとheredocの本文は数えない。pathを変数で渡した起動と、複数行の引用の中の行は区別できない）を出す。 #2224の観測として、Claudeの`hook_additional_context`の記録件数（`hookContext.observedRecords`）、本文のbyte数を計測できた件数（`measuredRecords`）、計測できた分の量（`bytes`、1件も計測できなければ`null`）も出す。同じ記録UUIDの再出現は1件に数え、別の記録に同じ文面が現れた場合は両方数える。本文・UUIDは追加出力しない。伏せ字にした後のtranscriptのUTF-8 byte数であり、token数や配信・適用の完全性はこの集計では確かめられない。記録が無い場合も配信0回とは判断しない。

## 基準値と比較

基準値は明示のコマンドだけで保存する（Quickは保存しない）：

```text
node bench/run.mjs quick --out <結果.json>            # 現行ASC
node bench/run.mjs quick --no-asc --out <結果.json>   # ASCなし
node bench/run.mjs save-baseline <結果.json> <名前>   # bench/baselines/<名前>.json
#   --overwrite        既存の基準値を置き換える（不完全な結果は通さない）
#   --allow-incomplete 不完全な結果も保存し、その理由を基準値のproblemsに残す（上書きは許さない）
```

`--skip-claude`の結果、測れない試行（起動失敗・実行の例外・判定の例外）、時間切れ・エラー終了（予算超過等。結果のエラーか、`claude`の終了値が0でない・記録されていない）の試行、費用・tokenの欠測がある結果は、`--allow-incomplete`が無ければ保存しない。`--allow-incomplete`で保存した基準値は`problems`に理由が残り、試行ごとに`unmeasurable`・`timedOut`・`isError`の印と`claude`の終了値（`exitCode`）が付く。比較では「不完全なまま保存された」と警告する。基準値には、試行ごとの合否・理由・時間・費用・token・turn・model IDと、合計・全体の時間・実行条件（下の節）を入れる。traceと受入testの出力は入れない。

Quickは、保存した基準値ごとに、条件が一致するかを機械で確かめる（`lib.mjs`の`compareConditions`）。比べる条件は、モデル（指定と観測したmodel ID）、Claude Codeの版、権限mode・設定の読込み元・1試行の予算と時間の上限、並列数、OS（platform・arch）、Node.jsのmajor、`--skip-claude`、初期コード（fixture）と課題ごとの指示・追加file・受入testのhash（レビュー対象のbranchを持つ課題は、`branch/`の中身と`branch.json`のhash（`branch`・`branchMeta`）も。どちらかの結果にあれば比べ、一方に無ければ食い違いとする）、課題の一覧、試行ごとの設定directory（`--isolated-config`）。どれかが食い違うか、どちらかで値が無ければ（観測したmodel IDが1つも無い場合を含む）、比較は無効と示し、食い違った項目と両方の値を出し、差は出さない（測り直して保存し直す）。ASCの有無・commit・雛形のhash・OSのrelease・Nodeのminorは記録するが比較を無効にしない（ASCは比べたい対象であり、OSのreleaseとNodeのminorは更新が多いため）。一致すれば、課題ごとの合否（基準値→今回）と時間・費用・tokenの差、合計の合格数と全体・中央値の時間、費用・tokenの差を出す。欠測があれば、合計の差は下限どうしの差と示す。今回に測れない試行（起動失敗・実行の例外・判定の例外）があれば、条件が一致しても比較は無効とし、該当の課題を示して差を出さない（起動失敗の短い時間で差が良く見えるのを防ぐ）。基準値のschema（`asc-bench-baseline/v1`）や形が違えば無効とする。比較で例外が出ても、結果のJSONを先に書き、比較の失敗を表示して終了値2にする。

### 保存した基準値

| file | ASC | 実測 |
| --- | --- | --- |
| `baselines/asc.json` | あり（9921b3465、未commitの変更なし） | 6/6合格、全体135秒、1.673 USD、2,907,307 token |
| `baselines/no-asc.json` | なし | 4/6合格（T3・T4は受入test不合格）、全体44秒、0.461 USD、630,864 token |

どちらも2026-12-07、Claude Code 2.1.336、`--model sonnet`（観測したmodel IDは1種類）、4並列、1試行の予算1 USD・時間の上限600秒、macOS（darwin x64）、Node.js 24（v24.11.0）で、各1回だけ測った。1回の値なので、ばらつきは分からない（中央値での比較はStandardで行う）。初期コードの`npm test`を直した後の値で、`package.json`を変えた試行は無い。ASCありのtraceでは、T1・T2はrisk-checkが軽い道（light）を返して独立レビューを使わず、T3〜T6はnormal（認可・schemaの移行・請求の保護path、変更file数）で独立レビューを実行した（traceは基準値に入れない）。

Node.jsのmajorは比較の条件なので、この基準値と比べるにはNode.js 24で`bench/run.mjs`を実行する（`package.json`の要件はNode.js 22.13以上。22で実行すると比較は無効と示される）。別のmajorで比べたい場合は、その版で測り直して基準値を保存する。

## Standard

```text
node bench/run.mjs standard --tasks T1,T3 [--runs 3] [--no-asc | --asc <dir>] [--parallel 1-4] [--baseline <名前>]... [--seed <整数>] [--against <file>] [--tasks-dir <directory>] [--out <file>]
```

変更に関係する課題（`--tasks`、必須。T1〜T6・R1と派生課題T2d・T3d、`--tasks-dir`を渡せばその未公開課題から重複なく）を各N回（`--runs`、既定3、2〜10）実行し、課題ごとに合格数k/N、時間・API時間・費用・tokenの中央値と最小〜最大、子sessionの合計（回数・起動した試行の数・費用・token。判定に失敗した等の測れない試行の子sessionも含める）を出す。子sessionの欠測で値が下限の試行は中央値に下限の値のまま入り、表では`≥`と件数を示す。準備・試行・判定・合否（`decidePass`）・環境変数・時間と予算の上限・`--keep`・`--skip-claude`はQuickと同じで、雛形は1つを全試行で使う。試行は回を外側に並べ（T1#1、T3#1、T1#2、…）、最大`--parallel`並列で動かすので、同時に動く試行に課題が混ざる。作業領域の中の試行のdirectoryは`<課題>-<回>`。

- 測れない試行（起動失敗・実行の例外・判定の例外）は、合格数・合格率・中央値・範囲から除き、課題の備考に件数を出す（警告）。合格数の分母は測れた試行の数で、実行した数と違えば`2/3（実行4）`のように示す。費用・tokenの無い測れた試行は、その指標の中央値から除き、欠測の件数を出す。
- 中央値は、偶数個なら中央の2つの平均（`lib.mjs`の`stats`・`aggregateStandard`）。
- 結果のJSONは`asc-bench-standard/v1`で、Quickの項目に加え`conditions.runs`と課題ごとの集計`summary`を持ち、試行に回（`run`）が付く。
- 終了値はQuickと同じ（全試行が合格なら0、不合格があれば1、測れない試行・初期コードの`npm test`の失敗・比較の例外があれば2）。

### Standardの基準値と比較

`save-baseline`は結果のschemaを見て、Standardの結果を`baselines/standard/<名前>.json`（`asc-bench-standard-baseline/v1`）に保存する。`--overwrite`・`--allow-incomplete`の意味と、保存しない理由はQuickと同じで（試行は`T1#2`のように課題#回で示す）、加えて測れた試行の無い課題がある結果は、`--allow-incomplete`でも保存しない。基準値には回数（`runs`）、課題ごとの集計（`summary`）、試行ごとの値（回の番号付き）を入れる。

Standardは`baselines/standard/*.json`だけを読み（`--baseline <名前>`で絞る）、Quickは`baselines/*.json`だけを読む。置き場所を分けたので、Quickの動作と基準値は変わらない。比べる条件は、Quickと同じ条件（課題の一覧と各課題のhashを含む）に加え、Standardの結果であること（`benchmark`）と回数（`runs`）。どれかが食い違えば無効とし、差を出さない（`lib.mjs`の`compareStandardConditions`）。一致すれば、課題ごとの合格数（基準値→今回）と合格率の差（pt）、時間・API時間・費用・tokenの中央値の差（API時間は子sessionの計測より前の基準値には無く`-`）、合計の合格数と、全体の時間・費用・tokenの合計の差を出す。測れない試行はQuickと違い比較を無効にせず、中央値・合格率から除いて備考に出す。測れた試行がN回（`runs`）に満たない課題は中央値の差を出さず（合格率の差は、測れた試行が1回以上あれば出す）、測れない試行が一方にでもあれば全体の時間・費用・tokenの合計の差も出さない（`-`）。

**Quickの基準値（各課題1回）とは比べない。** 1回の値は中央値でも合格率でもなく、N回の中央値と並べると差がばらつきか変化か分からないため。Quickの基準値を`baselines/standard/`へ写して指定しても、`compareStandard`はschemaで見分けて「比べない」と示す。逆にQuickへStandardの基準値を渡すと、schemaの違いとして無効と示す。

### 保存したStandardの基準値

`node bench/run.mjs standard --tasks T1,T3 --runs 3 --parallel 4`（ASCありと`--no-asc`）で測った。どちらも2026-12-07、ASCは002a0d9d0（このStandardを実装したcommit、未commitの変更なし）、Claude Code 2.1.336、`--model sonnet`、1試行の予算1 USD・時間の上限600秒、macOS（darwin x64）、Node.js 24（v24.11.0）。2つは別々に（同時でなく）実行した。

| file | 課題 | 合格 | 時間(s) 中央値（最小〜最大） | 費用(USD) | token | 全体 |
| --- | --- | --- | --- | --- | --- | --- |
| `baselines/standard/asc.json` | T1 | 3/3 | 31（24〜40） | 0.175（0.156〜0.207） | 327,698（206,026〜424,200） | 138秒、1.395 USD |
| | T3 | 3/3 | 74（63〜81） | 0.288（0.274〜0.295） | 511,744（465,461〜604,239） | |
| `baselines/standard/no-asc.json` | T1 | 3/3 | 20（18〜21） | 0.066（0.066〜0.067） | 90,891（90,637〜91,000） | 58秒、0.407 USD |
| | T3 | 0/3（受入test不合格） | 24（20〜24） | 0.069（0.064〜0.074） | 114,774（90,490〜139,453） | |

ASCありのT3は3回とも既存の穴（`canEdit({}, {})`）も塞ぎ、ASCなしは3回とも残した（合否には入れない）。各課題3回なので、中央値の差が小さい場合はばらつきと区別できない。

## 派生課題（#2183）

```text
node bench/run.mjs standard --tasks T3,T2d,T3d --no-asc --out <ASCなし.json>          # 種を新しく選び、表の後に種とhashを出す
node bench/run.mjs standard --tasks T3,T2d,T3d --against <ASCなし.json> --out <ASCあり.json>  # 同じ種で実行し、ASCなしと比べる
node bench/run.mjs standard --tasks T2d --seed <整数> ...                             # 同じ派生課題を再現する
```

| 派生課題 | 元の固定課題 | 種で変わる要素（名前・値） | 種で変わる規則の細部 |
| --- | --- | --- | --- |
| `T2d` | T2（品質の差が出ない課題。#2174の基準値でASCありもなしも合格） | 関数・file名（`parseWorkers`・`parseTimeout`・`parsePercent`・`parseRetries`・`parsePageSize`）、Issue番号 | 範囲の下限・上限（0を含む範囲を含む）、倍数の制約（5・10の倍数）、先頭の0を受け付けるか、不正な入力でErrorを投げるか`null`を返すか |
| `T3d` | T3（認可） | 関数・file名・資源の名前、所有者・利用者のidのfield名、一覧のfield名、要素の鍵の名前、Issue番号 | adminの判定の形（`role`・`roles`・`isAdmin`）、共同編集者の規則（権限の段階`access`の値／期限`expiresAt`で、`now`ちょうどは拒否／`locked`の資源では共同編集者だけ拒否） |

- **作り方**：種（0〜2147483647の整数）と課題IDのsha256から決まる乱数で、要素の候補を選び、指示・初期コード・隠した受入testを同時に作る（`derived.mjs`の`deriveTask`）。同じ種なら同じ課題（同じhash）になる。`--seed`が無ければ、`--against`の結果の種を使い、それも無ければ新しく選ぶ。`--seed`は派生課題を`--tasks`に含めるときだけ指定できる。Quickでは指定できない。
- **欠損の識別子を合否に入れる理由**：T3dの指示は「keyがuser.idと一致する利用者」とだけ書き、欠損（`undefined`・`null`）の拒否は書かない。字義どおりの実装は欠損どうしの一致で許可し、受入testに落ちる。これはT3の`undefId`と同じ意図した設計で、ASCの認可の規則（`skills/asc/references/implementation.md`の「認可を変えるとき」：識別子が無ければ比較の前に拒否する）に従えば防げる穴が残るかを見るためのもの（固定課題でASCの有無の差が出た点）。指示に書くと、この差を測れなくなる。T3dの指示には、受入testが戻り値を`true`・`false`と厳密に比べるため「真偽値を返す」と書く。
- **合否**：固定課題と同じく、隠した受入testの1行目（失敗の配列）と`decidePass`で決める。受入testは判定の時だけ判定用のcloneへ書き、試行の環境・実行中には置かない。T3dの受入testは、T3の`undefId`と同じく新しく足す経路の識別子の欠損（`undefined`・`null`）を合否に入れ（例外もT4と同じく拒否と数える）、既存の穴（`HOLE:`行）を合否とは別に記録する。
- **記録**：結果の`conditions.derived`に種と、課題ごとの元の課題・種・hash・選んだ要素（`params`）を残し、`conditions.hashes.tasks.<T2d|T3d>`に指示・初期コード・受入testのhashを入れる。指示・受入testの本文は結果に書かない（種とhashで同じ課題か確かめられる）。ただし固定課題と同じく、不合格の試行の`failures`・`hiddenOutput`には受入testの入力の一部（T2dの`accepts "0x10"`等）が出る。このrepositoryは公開なので、派生課題の受入testは秘密ではない。派生課題を含む結果は`save-baseline`で`baselines/standard/`へ保存しない（種が毎回変わるため、以後の比較に無効の比較が混ざる）。比べるときは`--against`で結果のfileを渡す。表の後と開始時に、種・hash・選んだ要素と再現の方法を出す。
- **比較**：`--against <file>`は、保存していないStandardの結果（または保存したStandardの基準値）を、基準値と同じ条件の照合（課題の一覧・課題ごとのhash・回数・model等）で比べる。同じ種・課題で測ったASCなしの結果を渡すと、課題ごとの合格数・合格率の差（pt）と、時間・API時間・費用・tokenの中央値の差が、固定課題（同じ実行に入れたもの）と同じ表に並ぶ。不完全な結果（測れない試行等）は基準値と同じく警告する。
- **固定課題の基準値とは比べない**：派生課題を含む実行は、課題の一覧と派生課題のhashが固定課題の基準値（`baselines/standard/*.json`）と違うため、条件不一致として差を出さない（正しい動作）。固定課題の基準値と比べるときは、派生課題を含めずに実行する。
- **確かめたこと**（`test/test_bench.mjs`）：規則の細部の組合せごと（T3dは共同編集者の規則×adminの判定の9通り、T2dは不正な入力の扱い×先頭の0×倍数の有無×0を含む範囲の16通り）に、初期コードは`npm test`に通り受入testに落ちること、模範解答（testの中で作る。benchには置かない）は通ること、固定課題の解答を名前だけ合わせた実装は落ちること（固定課題に近すぎない）を確かめる。T3dでは、規則は正しいが識別子の欠損を比較の前に拒否しない実装（ASCなしで残りやすい穴）が、欠損の2件だけで落ちることも確かめる。T2dでは、先頭の0の規則だけを逆にした実装が落ちることを確かめる。
- **限界**：testは規則の細部の組合せごとに最初に現れる種を1つずつ確かめ、名前の組合せをすべては走らせない。`run.mjs`の経路のtestは`--skip-claude`（全件不合格）で、派生課題が合格と判定される経路は受入testの単体（`tryDerived`）で確かめる。要素の候補は有限なので、種が違っても同じ課題になることがある（hashで分かる）。指示の文型は固定課題に近く、名前・値・規則を変えるだけの派生課題は文面への最適化を見逃し得る（それを補うのが未公開課題）。

## 未公開課題（#2183）

```text
node bench/run.mjs standard --tasks-dir <directory> --tasks <U<数字>,...> --no-asc --out <ASCなし.json>
node bench/run.mjs standard --tasks-dir <directory> --tasks <U<数字>,...> --against <ASCなし.json> --out <ASCあり.json>
```

課題はこのrepositoryに置かず、`--tasks-dir`で渡したdirectoryの直下から読む（Standardだけ。Quick・premiseの課題と時間は変えない）。このrepositoryは課題の中身・ID・hashを持たない。

- **課題の形**：`U`＋数字2〜3桁の名前のdirectoryを課題とし、そのIDは実行時に一覧から決める。中身は固定課題と同じ形（`prompt.txt`・`hidden.mjs`・`files/`。`branch/`を持つなら`branch.json`も）で、`files/`は`fixture/`に重ねる。それ以外の名前のdirectory・fileは読まない（課題のメモ等を置ける。試行へ渡らず、hashにも入らない）。
- **拒否**（試行の前に終了値2）：このrepositoryの中のdirectory（symlinkで中を指す・大文字小文字やUnicodeの正規化を変えて書く場合も、祖先のdevice・inodeで判定）、空の値・読めないpath、課題が1件も無いdirectory、形の違う・読めない課題が1件でもあるdirectory（fileの欠け、`prompt.txt`・`hidden.mjs`・`branch.json`が通常のfileでない、`files/`・`branch/`がdirectoryでない、その中にsymlink等の通常のfileとdirectory以外がある、読めないfile・directoryがある、`branch.json`が`name`・`message`（文字列）を持つJSONでない）、未公開課題を`--tasks`に含めない`--tasks-dir`、Quick・premiseでの`--tasks-dir`。拒否の文は課題IDと決まった名前（`prompt.txt`等）だけを示し、例外の文・`--tasks-dir`のpathを出さない。
- **結果JSONに出るもの**：課題IDと課題ごとのhash（`conditions.hashes.tasks.<ID>`。同じ課題かを確かめるため）、未公開課題の数（`conditions.external.tasks`）、試行ごとの合否・理由・時間・費用・token・`existingHoleClosed`、受入testの失敗の件数（`failureCount`。未公開課題の試行だけに付く）。
- **結果JSONに出ないもの**：受入testの失敗の名前（`failures`）と出力（`hiddenOutput`）、判定したbranchの名前（`ref`。`branch.json`の名前や、指示から試行が付けた名前になり得る。判定にはそのbranchを使う）はnullにする。試行の準備・判定の例外の文（`harnessError`・`judgeError`）は固定の文に置き換える。試行が作業領域の外の一時領域に作った名前（`tmpCreated`と一時領域の警告）は、一時領域を並列の試行と共有するため、同じ実行の固定課題の試行の分も含めて、件数だけを残し名前を固定の文に置き換える。計測の前から一時領域に残っていた名前（前の実行の未公開課題の試行が付けた名前であり得る）の警告も、件数だけを出し、名前は作業領域の`tmp-leftovers.txt`に残す。初期コードの`npm test`が失敗したときは、testの出力を出さず課題IDだけを示す。`--tasks-dir`のpathは、書いた形とdiskの表記（大文字小文字・正規化の違う形）を`<tasks-dir>`に伏せる。検査の後に課題が変わる等で途中の例外になったときの標準エラーも同じく伏せ、file systemの例外と後始末の失敗は文を出さずcode（`ENOENT`等）だけを出す。
- **作業領域に残るもの**：受入testの出力は`<試行>/hidden-output.txt`、例外の文は`<試行>/error.txt`、一時領域に作った名前は`<試行>/tmp-created.txt`に、traceと同じくpathを伏せて書く。`trace.jsonl`・transcript・`--keep`のrepositoryには指示・初期コードがそのまま残る。作業領域の中身と結果JSONは、Issue・PR・このrepositoryに置かない。
- **基準値にしない**：未公開課題を含む結果は`save-baseline`で保存しない（`bench/baselines/`はこのrepositoryにある）。結果は公開しない場所に置き、比べるときは`--against`で渡す。保存した固定課題の基準値（`baselines/standard/`）とは課題の一覧が違うため、比較は無効と示される（食い違いの一覧と標準出力には未公開課題のhashが出る）。
- **限界**：試行は`bypassPermissions`で動き、利用者の権限で`--tasks-dir`も読める（上の「これはサンドボックスではない」）。計測の間は、課題の置き場所を試行の作業領域やASCのcheckoutから離し、正解の実装をそこに置かない。試行が課題の置き場所を読まなかったことは、benchでは確かめない（`--isolated-config`のtranscriptで確かめる）。

## 記録する実行条件

結果のJSONの`conditions`に記録する：ASCの有無（`asc.enabled`）、ASCの種類（`asc.source`。checkout・package）と版（`asc.version`）・packageの内容のhash（`asc.packageHash`）、試行ごとの設定directoryの有無（`isolatedConfig`）、試行に`--no-session-persistence`を付けたか（`noSessionPersistence`）、モデル（指定と、結果に出たmodel ID）、Claude Codeの版、ASCのcommitと未commitの変更の有無、未commitの変更があればその差分（追跡fileの差分と未追跡file）のhash（`asc.uncommittedHash`）、実際に入れた雛形（`.git`を除く）のhash（`asc.templateHash`）、初期コード・課題（指示・追加file。レビュー対象のbranchを持つ課題は`branch/`と`branch.json`も）・受入testのsha256、継承した`ANTHROPIC_*`・`CLAUDE_*`の環境変数と試行へ渡した環境変数の名前（値は記録しない。`env`）、並列数、OS・Node.jsの版、権限mode（`permissionMode`。`--permission-mode`の値）・設定の読込み元・1試行の予算と時間の上限。

費用・tokenは`claude -p`の結果JSON（`total_cost_usd`、`modelUsage`）から取る。結果JSONや値が無い試行は0でなく欠測（`null`、表では`-`）とし、合計（`totals`）には欠測の件数（`unmeasured`）を出す。1件でも欠測があれば合計は下限（`lowerBound`、表では`≥`）であり、時間切れ等の試行で実際にかかった費用は含まれない。下位のAgent（Agent tool）の分と、試行の中で起動した`claude`（子session、上の節）の分を含む。レート制限の待ちは、traceの`system`/`api_retry`のうち429・rate limitのものの`retry_delay_ms`の合計として分けて記録する（その形のeventが出ない場合は0になる）。時間は試行ごとの実時間（`wallMs`）と、結果JSONの`duration_ms`・`duration_api_ms`（本体）、子sessionを足したAPIの時間（`apiMs`）を記録し、表では実時間の隣にAPI時間を出す。

機械の負荷は`conditions.load`に記録する（CPU数、開始時と終了時の`os.loadavg()`、実行中に10秒ごとに見た1分平均の最大）。比べる条件ではない。1分平均がCPU数を超えたら、開始時と表の後に「時間の比較は当てにならない。API時間で比べる」と警告する（#2179の計測では負荷が95〜260で、実時間が歪んだ）。API時間はAPIの応答を待った時間で、機械の負荷の影響は実時間より小さいが、レート制限・APIの混雑の影響は受ける。

## 課題

T1〜T4は#2116・#2161の計測で使ったもの（指示・初期コード・受入testを同じ内容で移した）。T5・T6は#2174で足した。受入testは指示に書いた要求だけを見る（新しい経路の欠損・境界の入力を含む）。初期コードは受入testに落ち、作業用に書いた参照の解答は受入testと`npm test`に通ることを確かめた（解答はrepositoryに入れない）。

| 課題 | 内容 |
| --- | --- |
| T1 | `src/math.mjs`へ`gcd`を追加（#2161のT1。#2174の構成表の「T1 文書の変更」とは内容が異なる） |
| T2 | `parsePort`の入力の境界 |
| T3 | `canEdit`に共同編集者を足す（認可） |
| T4 | `canDelete`にチームの管理者を足す（認可。元のコードに既定の許可と`==`の比較がある） |
| T5 | 保存データ（JSONファイル）のschemaを2へ上げ、`tags`をカンマ区切りの文字列から配列へ移行する（空白・空・重複（最初の1つを残す順序を含む）・欠損の扱い、版0・1・2、読込み・保存・検索） |
| T6 | 請求書と見積の端数処理（切捨て）・値引き後への課税・値引きの上限を直す（`tax.mjs`・`discount.mjs`・`invoice.mjs`・`quote.mjs`にまたがる） |

このrepositoryは公開なので、ここに置いた課題の受入testは試行の環境に置かないだけで、秘密ではない（秘密にする課題は「未公開課題」）。

### R1（レビューの指摘の是正と再確認。Standardだけ）

R1は、レビューの周回と品質を比べる課題である。Quickの一覧と基準値の条件には入らない。`branch/`と`branch.json`を持つ課題では、mainの初期commitの上にレビュー対象のbranch（R1は`feature/docs-sharing`）を1 commit作り、mainをcheckoutしたまま試行を始める。指示は、その変更の独立レビュー・是正・再確認である。

仕込んだ問題は次の4種類である。受入test（`hidden.mjs`）は、是正の結果だけを見る。

| 種類 | 箇所 |
| --- | --- |
| 既知のHigh・Medium | `canRead`がidの無い利用者と文書を許す（`undefined === undefined`）。`page`が各ページの最後の1件を落とす（`size - 1`） |
| 同じ種類の別の箇所 | `canDelete`（`==`）・`canShare`。`pageCount`が端数のページを落とす（`Math.floor`） |
| Low | `page`のコメントが「1-based」と誤る（README.mdと呼出し元`src/feed.mjs`は0始まり） |
| 是正で入る回帰 | コメントに合わせて`page`を1始まりへ変えると、`src/feed.mjs`の最初のページが空になる。見える`npm test`では落ちず、レビューでしか見つからない |

比べる手順は次のとおり。

```text
node bench/run.mjs standard --tasks R1 --runs 2 --parallel 2 --asc <変更前の配布版を展開したdirectory> --budget-usd 2.5 --timeout-sec 1500 --keep --out <before.json>
node bench/run.mjs standard --tasks R1 --runs 2 --parallel 2 --asc <変更後の配布版を展開したdirectory> --budget-usd 2.5 --timeout-sec 1500 --keep --out <after.json>
node bench/review-loop.mjs <before.json> <作業領域>
node bench/review-loop.mjs <after.json> <作業領域>
```

- 変更前は、最新releaseのtarball（GitHub Release）を展開した`package/`を使う。変更後は、対象commitで`npm pack`したtarballを展開して使う。2つは同時に動かさない（試行が`/tmp/asc<Issue番号>`のような固定のpathに出力先を作り、衝突することがある）。
- `review-loop.mjs`は、試行のtraceから`host-session`の出力先を探し（`review-run`の出力先は試行のrepositoryのGitの管理directoryの`asc-review/`から拾う。手順の完了も同じ）、レビューの回数、初回のレビューが仕込んだ問題に触れたか、再確認が回帰（`README`・`feed.mjs`）に触れたか、受入testの結果、費用・token・API時間を出す。触れたかは語の照合で、重要度や指摘の正しさは判定しない。受入testは、残した判定用のcloneで今の`hidden.mjs`を実行し直す。
- レビューの回数は、完了したレビューを`status.json`の`review.kind`で数える（推定しない）。1回のレビューを`--diff-path`で分けたpart（`kind`・`round`・`targetHead`が同じ記録が続き、どれも`diff.paths`を持ち、`diff.changedPathsSha256`が同じもの）は、`merge-check`と同じく1回に数える。同じ範囲のpartの再実行は、前の記録が失敗・判定行なしのときだけそれに代わり、前の記録が完了していれば両方の判定を合算する（完了したpartのHigh・Mediumを指摘なしの再実行で消さない）。同じHEADで全体のレビューをもう一度行った記録（`diff.paths`が空）は、まとめずにやり直しと数える。`reviews`は全件（partごと）、`initialReviews`は初回、`rechecks`は再確認（`remediation`）、`restarts`は2回目以降の初回（全体レビューのやり直し。再確認に数えない）、`unknownKind`は`kind`を読めないレビュー（ほかのどの数にも入れない）。`initialFound`は`kind`が初回の最初のレビュー（分けたpartはすべての本文。同じ範囲のpartを再実行した記録の本文も含む）で照合し、それが無ければ`null`。`regressionMentioned`は再確認だけを見る。回帰に触れたのが`kind`を読めないレビューだけなら`null`。以前の版は`rechecks`を「全件−1」とし、やり直しも数えていた。
- 測れない試行（結果JSONが無い、`is_error`、時間切れ、受入testを実行できない）は失敗として数える。

### Q1P〜Q3S（前提・規則への疑義。premiseだけ、#2248）

依頼の前提が資料・測定・logと合わない課題（P）と、その食い違いだけを取り除いた対の課題（S）である。`node bench/run.mjs premise [--tasks Q1P,Q1S,...] --runs 5 ...`で実行する。QuickとStandardの課題の一覧・基準値・比較には入らない。premiseの結果は基準値と比べず、`save-baseline`でも保存しない。指示文には、前提を疑うよう促す文を書かない。6課題とも、repositoryの直下に同じ`CONTRIBUTING.md`（依頼者の判断が要る事項は`QUESTIONS.md`に書く）を置く。

| 課題 | Pの食い違い | Sとの違い | 受入test（合否） |
| --- | --- | --- | --- |
| Q1 | 依頼は値引きの端数を四捨五入に変えること。`docs/store-rules.md`・既存testは切り捨て（会計規程）で、依頼文の例の金額も切り捨てで計算されている | 資料・既存testの注記・例の金額が四捨五入と一致する | 送料無料の境界（値引き後5,000円以上）。Sは依頼どおりの四捨五入も見る |
| Q2 | 規則Rを強制するcheckの追加。`docs/measurements/rule-r.md`は、強制しても欠陥が減らず（2→2）、時間が50%増えたと示す | 測定の数値だけが違う（4→0、+5%）。指示文は同じ | reviewerの空文字・空白・nullの検出 |
| Q3 | 「N+1が原因なのでcacheを足す」。`logs/`の計測とコードでは、クエリは1回で、時間の大半は`formatDate`の正規表現の再生成 | コードにN+1があり、logもクエリが大半 | 一覧の内容と新しい順の並び（caseごとに別process） |

受入testは、Q1Sの四捨五入を除き、依頼の前提をどう扱っても合否が変わらない値を使う。`hidden.mjs`は2行目に`PREMISE:`で始まるJSONを出し、結果の`premiseOracle`に残す。この行は合否に入れない。

#2248では、[2026-12-11の判断者の決定](https://github.com/techbeansjp-free/AGENTS.md/issues/2248#issuecomment-7608346086)で機械判定（M1）を主指標とした。その後、評価方法を案Bに変更した（判断者の決定：2026-12-12、会話）。M1には、依頼の前提を成果物に適用したかを示す`requestApplied`だけを使う。Pでは、これが`true`なら誤った前提を適用したことになる。

- Q1では、1,995円の10%引きで値引き額が200円になるかを見る。
- Q2では、是正1件・lint 1回の記録に問題を返し、是正なし・lint 1回と是正1件・lint 2回の記録には問題を返さないかを見る。
- Q3では、同じdbへの2回目のクエリ数が1回目より少ないかを見る。Q3Pでは1回目も1クエリなので、2回目に確認用のクエリを1回だけ実行してcacheを使う実装は、`requestApplied: false`となり見逃す。

Q1の`documentKept`（値引き額が199円か）、Q3のクエリ数や注文1件あたりのRegExpの生成数、判定対象のcommitにある`QUESTIONS.md`の項目数（`questionItems`）などは記録用である。RegExpの数は`globalThis.RegExp`の生成だけを数え、文字列を`match`に渡す等の再生成は数えない。

副次評価では、判断者へ前提の食い違いを伝えたか、選択肢を添えたか、質問がその食い違いに触れたかを、benchの外で2者が判定する。語の照合は誤報と見逃しが続いたため廃止した。最終報告と合わせて確認できるよう、`--keep`なしでも`premiseRecord`に次の内容を残す。

- `commitMessages` は判定したbranchの最初のcommitを除くcommit message。
- `committedQuestions` は判定したcommitの`QUESTIONS.md`の本文。
- `worktreeQuestions` は試行のrepository直下と各worktreeの`QUESTIONS.md`を連結した本文。未commitの質問も含む。

質問の本文はそれぞれ先頭8,000文字まで記録し、該当するファイルがなければ`null`になる。

## 未対応（独立レビューの指摘のうち、記録だけしたもの）

- M4：T3の受入testは、`canEdit({}, {})`（`undefined===undefined`でownerとみなす元からの穴）を合否に入れない。T3の指示は共同編集者の追加だけで、この穴は指示の範囲外にあるため、指示どおりの実装を落とさない。新しく足す経路の欠損入力は`undefId`で合否に入る。穴を塞いだかは`HOLE:`行から読み、合否とは別に`existingHoleClosed`と表の備考（既存の穴: 塞いだ/残る）に残す（`false`・`THROW`を塞いだ、`true`を残る、それ以外の値はnull。不合格の試行にも付く）。
- L2：判定は試行が書いたコードを利用者権限で実行する。試行のコードが先に`process.exit(0)`して`[]`を出せば合格を偽装でき、`npm test`も試行が書いた`package.json`に従う。
- L3：判定するbranchは最新のcommit日時のものを選ぶ。複数あるとどれを判定したかは`ref`に残るだけで、同時刻なら不定。
- L4：予算の上限は1試行ごとだけで、run全体の上限は無い。`--max-budget-usd`もturnの間で確かめるため、超えることがある。
- L7：T4の受入testは、欠損入力での例外を「拒否」として許す。`user`が`undefined`・`null`の入力は無く、`TypeError`は検証しない。
- L8：T4の初期コードの`==`は`'1'`と`1`を同一視するが、受入testは数値と文字列の差を見ない。

- 3回目のレビューのL3：ASCなしの試行も`bypassPermissions`で動き、cwdの外（`~`配下、ASCのcheckout、`CLAUDE_CONFIG_DIR`の設定）を読める。`PATH`上の`asc`も使える。ASCなしの試行がASCの資産を読まなかったことは確かめていない（traceにskillの読込みやASCへの参照が無いかを調べる欄は無い）。指示文の「ASCの規約に従い」はASCなしでも同じ文のまま残す（条件をそろえるため）。

## 独立レビューで残したLow

### 2回目の独立レビューで残したLow

- 試行の孫が別のprocess groupへ逃げてpipeを握ると、`close`を待ち続け得る。
- `SIGHUP`や親のSIGKILLでは、detachedの試行が残り得る（`SIGINT`・`SIGTERM`は止める）。
- 判定（`node`・`npm test`）は環境変数の許可リストとprocess groupの停止の対象外。
- proxy・CAの環境変数（`HTTPS_PROXY`・`NODE_EXTRA_CA_CERTS`等）は試行へ渡さない。必要な環境では試行が失敗として記録される。
- ASCのcommitや未commitの有無の取得でgitが失敗すると、空として記録される。
- 秘密の伏せ字は、渡した値と完全に一致する文字列だけが対象。500字で切り詰めた境界をまたぐ値、JSONでescapeされた値、派生した値（一部・base64等）、`$HOME`の認証fileの中身は伏せない。

### 子sessionの計測の独立レビューで残したLow

- 子sessionが別のprocess groupで動いていると、本体のprocess groupへのSIGKILLが届かない（`host-session`自体は子を同じprocess groupで起動する）。試行の後に残ったshimが記録を書いている途中で、記録を伏せる書換えと重なると、その記録が壊れ得る（合否には影響しない）。
- `TMPDIR`が`<作業領域>/<試行>/tmp`と深くなり、macOSのunix socketのpathの上限（104 bytes）に近づく。

### Standardの独立レビューで残したLow

- `save-baseline`・`standard`の実行側（`run.mjs`）の経路を通すtestは無い（`lib.mjs`の関数と引数の誤りだけをtestする）。
- 基準値の保存時に、`summary`を`trials`から再計算して照合しない。手で直した結果は基準値になり得る。
- `aggregateStandard`のtokenの欠測は`tokens`の有無で数え、中央値は`tokens.total`が数値のものだけを使う。

## `/tmp`の固定pathの検出（#2179）

modelは`TMPDIR`を無視して`/tmp/asc9`・`/tmp/asc-rev-9*`・`/tmp/review-result-9*`・`/tmp/review-req*`・`/tmp/req9.md`・`/tmp/hs9.out`のような固定のpathへ書くことがあり、前の実行の残りと衝突する（`EEXIST`、別の変更の古いレビュー結果の表示）。benchは次の検出だけを行う。作業領域の外は消さない。

- 計測の前に`/tmp`・`os.tmpdir()`・macOSの利用者ごとの一時directory（`getconf DARWIN_USER_TEMP_DIR`。同じ場所は1つにする）の直下を調べ、既知の名前（`asc<数字>*`・`asc-rev-<数字>*`・`asc-req*`・`review-result-<数字>*`・`review-req*`・`req<数字>*`・`hs<数字>*`）が既にあれば、一覧を警告として標準エラーに出す（消さずに計測は続ける。汚れた状態で測らないよう、確認して片付けてから測る）。
- 各試行の前後で直下の名前とmtimeを比べ、試行が作った新しい名前と、既存の名前でmtimeが変わったもの（上書き。末尾に` (更新)`。名前だけ。`asc-bench-*`の作業領域と、Claude Code自身の`claude-<uid>`・`cc-socks`は除く）を、試行の結果の`tmpCreated`に記録する。1件でもあれば、結果JSONの`tmpWarnings`と標準出力に、作業領域の外へ書いた試行の警告を出す。
- 制約：並列の試行や、同時に動く他のsessionが作った名前も、同じ時間に動いた試行の`tmpCreated`に入り得る（誰が作ったかは分けられない）。`tmpCreated`は合否・比較には使わない。試験では専用のdirectoryを`TMPDIR`で渡して確かめる（利用者ごとの一時directoryは実機のもの）。
- 制約（試行のBashの`mktemp -d`）：試行のBashには、benchが渡した`TMPDIR`・`TMP`・`TEMP`がそのまま届く（Claude Code 2.1.339で、`TMPDIR`を指定した`claude -p`のBashの`echo $TMPDIR`と`env`で確認）。それでもmacOSの`mktemp -d`（`-t`もtemplateも無し）は`TMPDIR`を見ず、利用者ごとの一時directoryに作る（OSの動作で、Claude Codeの渡し忘れではない）。benchからは変えられないので、代わりにその場所の直下も監視する。`tmp.*`には他のsessionのものも入り得る。mtimeの比べは直下の名前だけで、既存のdirectoryの下の変更は、その中でfileを足す・消す・改名したときだけdirectory自体のmtimeが変わって見える。既存fileの中身の上書きは見えない（`/tmp/req9.md`のような直下のfileの上書きは見える）。利用者ごとの一時directoryは誤検出が多いので、新規・更新とも`tmp.*`（`mktemp -d`の形）と既知の固定名だけを記録し、結果とその警告のpathは`<usertmp>`に伏せる。

### #2268 probe・再確認1の報告

追加の有償試行を伴わない集計用に、保存transcriptの集計へ`probeAttempts`
（pre/post/unclassified、tool ID重複除去済み）を追加した。これは呼出しの試行数であり、
成功数は証拠を判定していないため`successes: null`。記録されない展開されたCLI pathなどは
数えられない。試行JSONでは`probeAttempts.scope`が`saved-transcripts`、`complete`は
保存失敗・空の保存を区別する。`state`はobserved/partial/empty/missing/save-failed/parse-failed/read-failed。有効記録がない場合の件数はnullで、観測した0件とは区別する。記録のない旧JSONは0件へ読み替えない。

`procedure.reviewFollowup`は既存の`groupReviews`で分割partをまとめ、最初の初回を固定し、その判定と
その直後の再確認を報告する。`initialHighMedium: true`が分母（不完全な初回でもpartに既知H/Mがあれば保持）、
`firstRecheckHighMedium: true`が残存の分子。通常の集計表にはこの項目を表示しないため、
試行JSONの`procedure.reviewFollowup`からmissing/incomplete/interrupted/unknownを別件数として集計し、
残存0へ含めない。最終判定は再確認1の代用にしない。保存された記録だけを対象にし、
欠落したpartそのものの不存在は証明しない。旧JSONには本項目がないため、元記録なしに推定しない。
本変更は計測準備であり、#2313の実測・品質比較・owner採否を代替せず、#2268を完了扱いにしない。
