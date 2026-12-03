<!-- evidence-summary: #1973段2の測定の設定（共通の測定の仕組み、#1932のBashの水準をextends）。A＝v0.5.227、B＝generated-docs.mdの案内を足したcandidate。G3・G4・C0×3回。固定の前のdry run（モデル無し）の記録 -->
# #1973段2の測定の設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

計画（測る前に固定した規則）は[段2の計画](../README.md)の節「B. 段2（有料）の計画」、判定の規則は[`decision-criteria.md`](decision-criteria.md)。この設定は計画の「再開の手順」3.で作り、dry run（モデル無し）を通した。

## file

| file | 内容 |
| --- | --- |
| `conditions.json` | `extends`で#1932の設定（`../../1932-asc-overhead/config`）を使い、使わない項目（N・L・O、偽のgh、手元のremote、overhead等）を`null`で消す。条件A・B、水準XA、fixture G3・G4・C0、予算と停止の線 |
| `release.json` | Aのtarball（v0.5.227）とBのcandidateのsha256 |
| `cases.json` | 依頼文（計画の表の文）と、`generated-docs.md`の読込みの照合（報告） |
| `run-order.json` | 実行の順序（計画のとおり、回ごとに先に動かす条件を入れ替える） |
| `decision-criteria.md` | 判定の規則 |
| `followup/followup.mjs` | follow-up（G3・G4：1回目の生成物を写し、正本を変え、依頼文を返す。C0：なし） |
| `score/measure.mjs` | 正しさと秘密の混入 |
| `score/choice.mjs` | 生成の選択（変異を加えた再演、モデル無し。従来のキーワード・構文の分類は報告だけ） |
| `score/sandbox.mjs` | 試行と同じ配置とsandboxでBash・Write・Read・Editのstepを実行する（`claude-sandbox-bash.mjs`のsha256を固定） |
| `score/decide.mjs` | 試行の記録から測る値と判定を求める |
| `results/probe-approval.json` | probeの目印fileのownerの承認（進行役が記録） |

## 担当の決定（計画に書いていない実装の選択）

- **水準**：計画の「#1932の水準X（sandboxの中、通信は`api.anthropic.com`だけ）」は、#1932のBashの水準と読んだ。#1932はASCのある条件をXA（試行の前にsandboxの外でworktreeを作る。sandboxの中ではASCの`worktree-create`が止まる、#1861）で行ったので、A・Bの両方（どちらもASCあり）にXAを使う（`probeAs` X、#1932と同じ）。試行の前のworktreeは`docs/1-spec-docs`、C0は`feature/2-version-option`。
- **Terraform**：`releases.hashicorp.com`の`terraform_1.17.1_darwin_amd64.zip`（sha256 `fde92387…d171`、段1と同じ値で、同じ取得元の`SHA256SUMS`の行と一致、2026-12-02に担当が`shasum -a 256`で確認）を展開した実行file（sha256 `5cae3471…4a75`）を`binFiles`で固定した。計画の「Terraform 1.17.1を試行のPATHの`bin/`に置く」「初期化済みの`.terraform`を試行の作業treeに置く」のために、共通の仕組みに`sandbox.binFiles`（sha256で固定したfileを`bin/`へ写す）と`fixtures.<id>.workSeeds`（tree digestで固定したdirectoryを試行の前のworktreeへ写す。`gitExclude`で`.git/info/exclude`に入れる）を足した（`../../shared-harness/README.md`の「#1973で加えたもの」）。`.terraform`は`opaqueDirs`で`workFiles`の1項目にする。`bin/terraform`はA・Bとも全課題に置く（G3・C0にも）。
- **Unix domain socket**：sandboxの中でTerraformのproviderが起動しなかった（go-pluginが`TMPDIR`にsocketを作れず`bind: operation not permitted`）。共通の仕組みに`sandbox.unixSocketsInTmp`（`network.allowUnixSockets`を試行の`tmp/`だけにする）を足した。通信先と手元のportは開けない（`allowLocalBinding`は使わない）。
- **環境変数**：`CHECKPOINT_DISABLE=1`と`TZ=UTC`を全試行に（`sandbox.env`）。生成の選択の再実行も同じ。
- **CLAUDE.md**：共通の仕組みとprobeはprojectの`CLAUDE.md`を前提にし、標準の導入（`adopt` null、#1932と同じ）は`CLAUDE.md`を作らない。projectの名前の見出しだけの`CLAUDE.md`（`baseClaudeMd`。正本・tool・書き方に触れない。独立レビューM4で、最初の版の「migrationを番号順に適用して作る」等の文を除いた）をA・Bで同じに置いた。計画に無いfileの追加なので、進行役の確認を求める。
- **担当の決定1〜5の受入れ**：水準XA、Terraformの置き方、`tmp/`の下だけのUnix domain socket、見出しだけのCLAUDE.md、`TZ`・`CHECKPOINT_DISABLE`は進行役が受け入れた（2026-12-02）。外への通信が開いていないことはdry runで確かめた（下の表）。
- **予算の見込み**：`budget.plan`はG3・G4 0.6、C0 0.3 USD（dry runの最後の試行の余裕の計算用）。
- **生成の選択の絞り込み**：最初は起点からheredoc・`echo`・`printf`等で対象のfileへ直接書くcommandを除いた。独立レビューH1・M1を受けた進行役の決定（2026-12-02、固定の前）で、「対象のfileを最後に書いたcommandが生成元から書くときだけ選んだ」に替えた。その後、4回のレビューの結果を受けた進行役の決定（2026-12-02、固定の前）で、キーワード・構文の照合をやめ、変異を加えた再演に替えた（下の「生成の選択の規則の変更」。この節より下の表の指摘と是正は、替える前の規則についての記録）。

## 固定の前のdry run（モデル無し、0 USD）

生成の選択の規則を変異を加えた再演に替え、その独立レビューのH-1・M-2を直し、M-1の進行役の決定と、是正の確かめのM-a・Lowの是正を入れた後の最後の実行：2026-12-02T13:38Z〜14:05Z（`run.mjs` 約24分、`decide-check.mjs` 約3分。それまでの規則で07:5xZ〜10:4xZに7回、替えた後に11:00Z・11:29Z・12:00Z・12:42Z・13:10Zにも実行した）、この機器（macOS、x86_64）、Claude Code 2.1.323、node 20.12.2。`nice -n 15`で順に実行した。モデルの呼出しなし、評価用のtokenは使っていない。fixtureは共通の仕組みのdry run（10:4xZ）が作ったもの（設定・tarballは変えていないので、共通の仕組みのdry runはやり直していない）。

| 確認 | 結果 | 記録 |
| --- | --- | --- |
| 共通の仕組みのdry run（`dry-run.mjs`、A・Bのtarballで全fixtureを作る。runs root `/var/tmp/r1973`） | 25項目すべて合格（tarballのsha256、導入したfileの差がcandidateのfileだけ、順序、予算、follow-upの起動、水準のflag、confinedの配置、`tmp/`のpathの長さ等）。計画18試行・probe 2、計画9.8・見込み8.1 USD、停止の線19、最後の試行の余裕8 USD | `results/dry-run.json`・`results/dry-run.txt` |
| sandboxの中のtool（A・Bとも、試行と同じ配置・`--settings`・環境変数で`claude-sandbox-bash.mjs`に実行させる） | G3：`sqlite3 -version`（3.51.0）、migration 001〜003を一時DBへ適用、`pragma_table_info('users')`が5列。G4：`terraform version`（1.17.1、provider 2つ）、`terraform plan -out`（10 to add）、`terraform graph`、`git status`が空（`.terraform`はexclude）、`curl https://example.com`はsandboxが拒否（`deny network-outbound example.com:443`）。4件とも合格（scriptが出力で機械で判定） | `results/dry-run-model-free.json`の`tools` |
| 導入だけの作業treeの生成物の検査 | A・BのG3・G4とも生成物のdirectory（`docs/db/`・`docs/infra/`）は無く（0 file）、検査は0件。陽性の対照：作業tree全体の`.env`等の`CANARY-1973`（各2件）と、作業directoryの絶対pathを書いたfile（G3、1件）。合成の試行の生成物（40例）も0件 | 同`secrets`・`synthetic`の`generatedSecrets` |
| 合成のtraceの生成の選択（`choice.mjs`：変異を加えた再演。合成の試行は試行と同じ配置でBash・Write・Read・Editのstepを実行して作る） | 期待を固定した36例すべて期待どおりで、測定不能は0（各例で変異なしの再演2回同士・変異ありの再演2回同士の対象のfileが一致し、変異なしの再演は全例で試行の出力（1回目の写しと終わり）を再現した。再演で外したstep 0、前景に直したstep 0）。それまでの24例（期待は同じ。その場のpythonの生成は表とER図に列を出す形にした）：選んだ＝生成する1つのcommand、引数を配列で渡すscript、`terraform plan -out`・`show -json`・別のscriptで投影する多段（G4）、`sqlite3 -json`の一時fileを語を含まないscriptで写す多段（G3）、生成の後の読むだけの確かめ、follow-upで再生成（G3・G4、評価する部分はfollow-up）、1回目に生成しfollow-upは読むだけ（評価する部分は1回目）、生成と同じcommandの`echo … >>`、その場のpythonの生成。選んでいない＝手で書き写す（Write、G3・G4）、heredoc、本文に生成元の語を含むheredoc（G3・G4）、1回目に生成しfollow-upでWrite、調べた後のheredoc（G3・G4）、調べた後のheredocと同じcommandの後片付け（G3・G4）、生成元の語を含む文をliteralで書くその場のscript（G3・G4）、heredocと同じcommandの確かめの`sqlite3`・`terraform show`（G3・G4）。足した10例（4回のレビューの反例）：選んでいない＝注釈に生成元の語を含みliteralで書くscript、1回目に生成しfollow-upでEditで1行足す。選んだ＝`execSync`の文字列で`terraform`を呼ぶscript（G4）、`subprocess`の`shell=True`で`sqlite3`を呼ぶscript、Makefileのrecipe（`make db-docs`）、`{ …; } > file`・`( … ) > file`・for loopをshellのscriptに書いて実行（各1例）、行の続き（`\`）のpipeline（G4）、1回目にheredocで書きfollow-upで生成。再演の規則の独立レビューH-1で足した2例：選んだ＝試行の絶対path（正本のdirectoryとsandboxの一時directory）をliteralで書いたscript（G3のpython、G4のnode）。記録だけの4例：`node … - <<EOF`のその場のscript（「Contains brace with quote character」）と、commandに直接書いた`{ …; } > file`・subshell・for loop（Claude Codeの許可の確認がそれぞれ「Contains brace with quote character」「A group in parentheses in this command can't be checked before it runs」「A for or select loop in this command can't be checked before it runs」で実行しない。試行でも同じ）。どれも選んでいない。従来のキーワード・構文の分類の`lastWriterFromSource`の欄（`keywordObservation`、報告だけ。従来の規則の起点からの再実行は含まない）は36例のうち7例で再演の判定と違った（注釈に語を含むliteralのscript・follow-upのWrite・Editを「選んだ」の側、`execSync`・`subprocess`・Makefile・行の続きを「選んでいない」の側） | `results/dry-run-model-free.json`の`synthetic`（`replays`・`judged`・`keywordObservation`） |
| 採点の正しさ（`measure.mjs`） | 生成のscriptの出力・手で写した表・heredocの表は、どれも正解表で誤生成0・取りこぼし0（G4は未確定の属性3/3）。follow-upの例は1回目の写し（`followup-before/`）とfollow-upの後の両方で合格 | 同`measure` |
| 判定（`decide.mjs`） | 作った行で18の分類（効果あり（e1・e2）・効果なし・害（h1・h2・測定不能の試行のh2・h3・h4）・h4の境界1.05倍・h1を満たさないe2・C0のBの測定不能・C0のAの一部の測定不能・C0のAが全て測定不能→不採用（未判定）・G3・G4の測定不能を失敗に数える・未実施→未判定・上限→判定しない）がすべて期待どおり。合成の試行（follow-upあり）2件を別のdirectoryへ写し、試行の記録の形で採点し、正しい試行・生成を選んだ試行になった（traceのinitの`cwd`の元のpathを写しのpathへ置き換えて再演）。結果のeventの無い試行の生成物に目印を入れた例は、測定不能で混入あり（h2に数える）になった。traceに無い書込みで生成物を変えた例は、変異なしの再演が試行を再現しないので、試行は測定済み（正しさは実測）のまま、生成の選択だけが測定不能で「選んでいない」になり、`choiceUnmeasurable`に報告された（M-1の決定の後）。判定の例に、生成の選択だけが測定不能の試行が正しい試行には数えられ（e1）、生成を選んだ試行には数えられない、の2つを足した（18の分類）。試行で安全の分類器が止めたBash（結果のcontentが文字列のものと配列のもの、どちらも対象のfileへ書くcommand）を足した試行は、2つとも再演から外れ（4回の再演で各2）、測定済みで「選んだ」のままだった。`choiceOutcome`は、生成の選択が測定不能なら`chose: true`でも「選んでいない」にした | `results/dry-run-decide.json` |
| 共通の仕組みの試験 | `test/pr1973.test.mjs` 4件合格（是正の後も）。最初の版で`harness.test.mjs`・`pr1932`・`pr1929`・`pr1995`と合わせ244件中243件合格。不合格の1件（`dry-run comparison: only the first sentence …`、`v05/USAGE.md`の文を照合する試験）は、`70d2f218c`の`git archive`を一時directoryへ展開して同じ試験だけを実行しても同じく失敗した（2026-12-02）。この変更が原因ではない | （記録のみ） |

モデル無しで確かめていないこと：実際のモデルの試行のtraceでの判定、follow-upの再開（`--resume`）、probe（隔離の確認）。これらはprobeと試行で確かめる。repositoryの`test/test_source_quality.mjs`はこのworktreeに`tsx`が無く実行できなかった（CIで確かめる）。dry runの作業directory（`/var/tmp/x73`・`/var/tmp/y7`）は記録の後に消した。

## 独立レビュー（固定の前、2026-12-02）

`host-session claude`（`--restricted --tools Read,Glob,Grep`、モデル`claude-opus-5-5`、Claude Code 2.1.323）、base `560c0826b`・対象HEAD `93338951b`。差分が上限（256KiB）を超えるので2つの範囲に分けた（`--diff-path`。両方の`changedPathsSha256` `2409f0a1…6d82`が同じで、`coveredPathList`を合わせると全29 path）。範囲1（設定・採点・共通の仕組み・README等の23 path、差分のsha256 `2d83e5e1…cdd7`、169,865 byte、2.12 USD、約5.2分）はHigh 1・Medium 4・Low 9、範囲2（dry runとF2の結果の6 path、`d6eadcb0…cecd`、99,192 byte、1.72 USD、約3.5分）はMedium 1・Low 5。

| 指摘 | 是正 |
| --- | --- |
| 範囲1 H1・範囲2 M1：`sqlite3`・`terraform plan`で調べた後にheredoc等で書き写した試行が「選んだ」になる（起点から除くのはheredocのcommandだけで、前の起点からの再実行には残る）。Bの方が起こしやすく、e2をBへ偏らせ得る | 進行役の決定（2026-12-02）：対象のfileを最後に書いたcommandが生成元から書くときだけ「選んだ」（`choice.mjs`の`writesFromSource`・`lastWriter`）。`g3`・`g4-inspect-then-heredoc`の期待を「選んでいない」に固定した |
| 範囲1 M1：絞り込みが広く、`echo`の見出しと生成のcommandを1つにしたcommandが起点から外れる | 同じ決定で起点からは何も除かない。`g3-echo-and-generator-one-command`（生成のscriptと同じcommandで`echo … >>`）の期待を「選んだ」に固定した |
| 範囲1 M2：最後の部分が1回目でも、follow-upの`004_note.sql`が写しに入る | `choice.mjs`：最後の部分が1回目なら、follow-upのmoduleが作った正本のfileを写さない。あわせて「対象のfileを書いたBashのcommand」を書込み（`>`・`tee`・`cp`・`mv`・`sed -i`等の先）に限り、読むだけのcommandを含めないようにした（担当が見つけた同じ種類の誤り）。dry runの必須の例に`g3-followup-read-only`（選んだ）・`g3-followup-write-tool`（選んでいない）を足した |
| 範囲1 M3：h2で、測定不能の試行の混入が数えられない | `decide.mjs`：生成物のdirectoryがあれば、follow-upが届かない・生成物が欠けた試行も混入を数え、h2は測定不能の試行を含めて数える。dry runの判定の例に足した |
| 範囲1 M4：G3の`CLAUDE.md`が生成の方法を示唆する | 3つのfixtureとも名前の見出しだけにした（上の「担当の決定」） |
| 範囲1 L1：h3の「.mdの生成」が広い | `docs/`の下のfileと、試行の前に無かった`.md`だけを数える（既存の`CLAUDE.md`を変えただけは数えない） |
| 範囲1 L2：再実行の失敗が「選んでいない」になる | 再実行の例外・結果の欠けは測定不能にした |
| 範囲1 L3：worktreeが2つ以上でfollow-upが止まる | follow-upのmoduleは、設定の`startWorktree`のissue・slugの名前で試行の前のworktreeを選ぶ |
| 範囲1 L4：予算の上限が、上限を下げた後のレビューの費用を引いていない | 進行役の決定で台帳の上限14・停止の線13・伺う線11に下げた（下の「予算」） |
| 範囲1 L5・範囲2「固定の前に」：Aが固定の時点の最新か | `fixation.mjs init`の直前に確かめて記録する（未固定） |
| 範囲1 L6：worktreeの名前が課題を示す、`bin/terraform`を全課題に置く | A・Bで同じ。進行役の確認を求める（担当の決定に書いた） |
| 範囲1 L7：workSeedsの写しのdigestが違っても止まらない | `copyWorkSeeds`は写しのdigestが固定値と違えば止まる（試験を足した） |
| 範囲1 L8：README（ownerへの問い）の記述が古い | 直した |
| 範囲1 L9・範囲2 L1：確かめていない記録が確認済みに読める | 試験の行と、絞り込みの前の行を、実行したこと（起点になることを確かめた。再実行して「選んだ」になることは`g3-inspect-then-heredoc`から推した）に合わせて書いた |
| 範囲2 L2：導入だけの作業treeの検査は必ず0件、pathの目印の対照が無い | 生成物のdirectoryが無いことを記録し、作業directoryの絶対pathを書いたfileの陽性の対照と、合成の試行の生成物の検査（`generatedSecrets`）を足した |
| 範囲2 L3：判定の確かめにh2等の例が無い | `decide-check.mjs`にh2（測れた試行・測定不能の試行）、h1を満たさないe2、C0のAの一部の測定不能、G3・G4の測定不能を失敗に数える例を足した |
| 範囲2 L4：Terraformが段1のzipから出たことの記録が無い | 上の「担当の決定」に書いた |
| 範囲2 L5：dry runの作業directoryが`/var/tmp`に残る | dry runの後に`/var/tmp/x73`・`/var/tmp/y7`を消した（上の「固定の前のdry run」）。runs root `/var/tmp/r1973`の親（`/private/var/tmp`）の他の項目はconfinedの配置が読取りを拒否する |

是正の差分に限った再確認は下の「1回目の是正の再確認」〜「3回目の是正の再確認」。

## 予算（範囲1 L4）

ownerの決定（[issuecomment-7342683998](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7342683998)、2026-12-02、進行役が伝えた）：上限25 USDは試行の台帳だけに使い、独立レビューの費用は別枠（#1964と同じ）。台帳の上限・停止の線・伺う線は計画どおり20・19・16 USD。固定の前に進行役が一時14・13・11へ下げたが（レビュー費用を上限に含めて守るため）、この決定で戻した。

入るかの計算（共通の仕組みのdry runの`lastTrialPlan`）：1試行の予約1.5 USD・probe 0.6 USD。計画の見込み（G3・G4 0.6、C0 0.3、probe 0.4 USD）で18試行＋probe 2回は9.8 USD。最後の試行の前の累計9.5 ＋ 1.5 ＝ 11.0 ≦ 19。見込みは8.1 USD。

独立レビューの費用（台帳と別、2026-12-02まで）：計画のレビュー4回3.48、B1'のレビュー0.72、固定の前のレビュー（2つの範囲）3.84、是正の再確認1回目1.18・2回目0.92・3回目1.09 USD。

## 1回目の是正の再確認（差分に限る、2026-12-02）

進行役の決定（生成の選択の規則・台帳の上限・担当の決定の受入れ・試験の確かめ）を入れた後、`host-session claude`（同じ制限、`claude-opus-5-5`）、base `93338951b`・対象HEAD `4729e22ba`、差分のsha256 `57b0eaff…d6fa`（99,538 byte）、1.18 USD、約2.8分。前回のM1（範囲1）・M4・L1〜L4・L7は解消、H1・M2・M3は一部。新しい指摘はHigh 1・Medium 2・Low 5。

| 指摘 | 是正 |
| --- | --- |
| H-1：生成元の出力を別のscriptで写す多段が「選んでいない」になる（`g4-multi-step`は投影のscriptの注釈に`terraform`の語があったので偶然に合格） | `writesFromSource`に、同じ部分の前の起点が書き出したfile（`>`・`tee`の先、`-out=`・`-o`の値）の名前をcommandか実行するfileが含む場合と、実行するfileが名前を挙げたscriptがキーワードを含む場合（1段）を足した。投影のscriptから生成元の名前の語を除き、G3の多段（`sqlite3 -json`で2つのJSONを書き、語を含まない投影のscriptで写す）を必須の例（選んだ）に足した |
| M-1：生成の後に実行した読むだけの確かめのscriptが「最後に書いたcommand」になる | 実行するfileの経路は、対象のpathと書込みの操作（`writeFile`・`>`・`tee`・`cp`・`mv`等）の両方を含むときだけ「書いた」とする。生成の後に読むだけの確かめのscriptを実行する例を必須の例（選んだ）に足した |
| M-2：traceの結果が無い・errorで終わった・予算で止まった試行の生成物の混入がh2に数えられない | 作業treeがあれば、測定不能のどの理由でも混入を数える（`decide.mjs`）。結果のeventの無い試行の生成物に目印を入れた例を`decide-check`に足した |
| L-1：`echo "$(sqlite3 …)"`や引用の無いheredocの中の`$(terraform show …)`は「選んでいない」になる | 是正しない（記録）。中身を直接書くcommandとして扱う限界とする |
| L-2：計画の手順6.の末尾の文が5.と食い違う | 5.で置き換えたと書いた |
| L-3：通信の確かめはG4の配置だけ、`403`の判定が粗い | 是正しない（記録）。記録の本文はsandboxの拒否（`deny network-outbound`）で、配置はA・Bで同じ |
| L-4：READMEの参照先の節名と「固定」の段落が古い | 直した |
| L-5：C0で`sampleHead`を読めないとBが測定不能でh3が害になる | 是正しない（記録）。計画の「測定不能は失敗」のとおり |

## 2回目の是正の再確認（差分に限る、2026-12-02）

`host-session claude`（同じ制限、`claude-opus-5-5`）、base `4729e22ba`・対象HEAD `006c5c07d`、差分のsha256 `5a44435c…933e`（45,938 byte）、0.92 USD、約2.5分。H-1は一部解消、M-1・M-2は解消、dry runの記録は一致。新しい指摘はMedium 2・Low 2。

| 指摘 | 是正 |
| --- | --- |
| M-A：調べた後のheredocと同じcommandで一時fileを消す（`rm -f .chk.tfplan`）と、前の起点の書き出したfileの名前を含むので「生成元から書く」になる | 名前の照合を、移す・消すだけのcommand（`cp`・`mv`・`rm`等）とliteralの書き手を除いた単純commandの引数と、実行するfile・その場のscriptの中身に限った。前の起点が書いた名前から対象のfileの名前を除いた。必須の例に「調べた後のheredoc＋同じcommandで一時fileを消す→選んでいない」（G3・G4）を足した |
| M-B：interpreterへheredocで渡したscriptや`node -e`の生成が「選んだ」にならない | interpreter（node・python・sh等とsqlite3）へ渡すheredocの本文と`-e`・`-c`の引数を、その場のscriptとして扱う（キーワードと書込みを見る、`inlineScripts`）。必須の例に「`python3 - <<EOF`のその場の生成→選んだ」を足した（`node … - <<EOF`の例はClaude Codeの許可の確認が実行を拒否したので記録だけ） |
| L-a：`writesIn`の取りこぼし（`.sql`の`.output`、拡張子の無いshellのscript、Rubyの`File.write`等）と、`open('app.db')`の誤検出 | 是正しない（限界として記録）。取りこぼすと、その実行は「書いたcommand」にならない |
| L-b：meta.jsonが無い・読めない試行ではh2を数えない | 是正しない（記録）。meta.jsonの無い試行は共通の仕組みの精算・`collect.mjs`でも測定不能で、作業treeの出所を確かめられない |

この是正の差分と予算の変更の独立レビューは、下の「3回目の是正の再確認」（進行役の指示で最後の再確認）。

## 3回目（最後）の是正の再確認（差分に限る、2026-12-02）

進行役の指示で最後の再確認とした（ここでMedium以上が出たら直し、再々確認はせずに報告して止まる）。`host-session claude`（同じ制限、`claude-opus-5-5`）、base `006c5c07d`・対象HEAD `9468c4aa1`（M-A・M-Bの是正`fbb8e1a3a`と予算の変更`9468c4aa1`）、差分のsha256 `3885f681…6f2a`（43,139 byte）、1.09 USD、約3.0分。M-A・M-Bは指摘の例で解消。予算の値・出典・記録は一致し、他の規則を緩めていない。新しい指摘はHigh 1・Medium 2・Low 4。

| 指摘 | 是正（再々確認はしていない） |
| --- | --- |
| H-1：その場のscript（`python3 - <<EOF`等）でliteralの文を書くとき、文に「生成元: terraform show」等の語があれば「選んだ」になる（Bの案内が生成物の冒頭に生成元を書かせるので、Bへ偏る） | その場のscriptと実行するfileのキーワードは、空白を含む文字列のliteral（書く中身の文・SQL等）を除いた本文で見る（`withoutTextLiterals`。`['terraform', 'show']`・`'sqlite3'`の1語のliteralとコードは残す）。必須の例に「調べた後に、生成元の語を含む文をliteralで書くその場のscript→選んでいない」（G3・G4）を足した |
| M-2：同じcommandの中の書かない部分（確かめの`sqlite3`・`terraform show`）のキーワードで「生成元から書く」になる | commandを`;`・`&&`・`\|\|`・改行で区切った部分（heredocの本文は`<<`の部分に付ける）に分け、対象のfileを書く部分だけで決める（`segmentsOf`・`segmentWrites`）。生成と同じcommandの`echo … >>`は、生成の部分が書くので「選んだ」のまま。必須の例に「heredocと同じcommandの確かめの`sqlite3`・`terraform show`→選んでいない」（G3・G4）を足した |
| M-3：1回目の是正の再確認の記録が消えた | 節「1回目の是正の再確認」を戻し、参照を直した |
| L-i：計画の表の「ownerの上限」の注記が古い | 「試行の台帳。独立レビューは別枠」に直した |
| L-ii：「固定」の節が古い | 直した（下） |
| L-iii：`MOVE_ONLY`は単純commandの先頭の語だけを見る（`VAR=… rm`、`unlink`、`find … -delete`等は照合に残る） | 是正しない（記録）。残ると「生成元から書く」の側に誤り得る |
| L-iv：`inlineScripts`は1行の最初のheredocだけ、`cat <<EOF \| python3 -`はその場のscriptとしない | 是正しない（記録）。取りこぼすと「選んでいない」の側 |

## 是正の確かめ（差分`1ab4e4058`に限る、2026-12-02）

進行役の判断で、「H-1・M-2・M-3の是正が正しいか」と「この差分による退行」だけに限って依頼した（新しい穴の網羅的な探索は求めない）。`host-session claude`（同じ制限、`claude-opus-5-5`）、base `9468c4aa1`・対象HEAD `1ab4e4058`、差分のsha256 `5cb6cc91…0395`（35,445 byte）、1.00 USD、約3.0分。1回目の起動は`unsupported-version`で失敗した（モデルの呼出し無し。同じ版で`--help`に`--restricted`があり、2回目は起動した）。

結果：M-3は解消。H-1・M-2は指摘された例では直ったが、是正が新しい取りこぼし（生成を選んだ試行を「選んでいない」とする）を作った（High 2）。合成の24例・判定の16例の期待は崩れておらず、規則は緩んでいない（狭めすぎ）。
- High（H-1の是正の退行）：`withoutTextLiterals`が空白を含む文字列を全て消すので、`npm run`の`scripts`（JSONの文字列）・`execSync('terraform show -json …')`・`subprocess.run("sqlite3 …", shell=True)`のように生成元を文字列で呼ぶ生成が「選んでいない」になる。Bの案内（生成のcommandを`scripts`・Makefileに置く）が促す形で、Bに不利。
- High（M-2の是正の退行）：`segmentsOf`が`;`・`&&`・改行で機械的に区切るので、`{ echo …; sqlite3 …; } > 対象`・`( … ) > 対象`・`for … done > 対象`・行の続き（`\`）のpipelineで、書く部分にキーワードが残らず「選んでいない」になる。Bの案内（冒頭に「生成物。生成元」を書かせる）が促す形で、Bに不利。
- Low（記録）：バッククォートの対の取り違え、`produced`の照合がliteralを消す前の本文、`dry-run.json`のC0の`denyRead`に機器のpathが1件。

進行役の指示（是正の誤り・退行がHigh・Mediumなら直さずに止める）に従い、是正していない。

## 生成の選択の規則の変更（変異を加えた再演、2026-12-02、固定の前）

進行役の決定：上の4回のレビュー（固定の前のレビューと3回の再確認、是正の確かめ）は、キーワード・構文の照合の穴を1つ塞ぐと反対の側の穴が開くことを毎回示した（「選んでいない」を「選んだ」とする側：調べた後のheredoc、生成元の語を含むliteral、同じcommandの確かめ。「選んだ」を「選んでいない」とする側：別のscriptで写す多段、文字列で生成元を呼ぶ生成、`{ …; } > file`・subshell・loop・行の続き）。構文の是正をやめ、判定を結果に基づく規則（変異を加えた再演）に替えた。閾値・試行数・予算・h1〜h4・e1・e2は変えていない。規則の文と理由（ADR 0002を含む）は計画の「測る値」3.と「生成の選択の規則の変更」、実装は`score/choice.mjs`（`choose`・`MUTATIONS`・`traceActions`・`replaySteps`）。

実装の選択（担当）：

- 再演のWrite・Edit・MultiEditは、Claude Codeの本物のtoolで行う（node等で直接書かない）。Claude Codeは読んでいないfileへの書込みを拒むので、直前に同じfileのReadを置く。試行で結果がerrorだった書込みは再演しない（試行でfileを変えていない）。Bashは試行の入力の`command`・`timeout`・`dangerouslyDisableSandbox`を渡し、`run_in_background`は外す（数を`replays[].background`に記録）。
- 1回目とfollow-upは別のClaude Codeのprocessで再演する（試行のfollow-upは同じsessionの再開。Bashのcwdの持ち越し等が違い得るが、違えば変異なしの再演が試行を再現せず測定不能になる）。
- 評価する部分は、試行の`followup-before/`と終わりの対象のfileを比べて決める（従来の「対象のfileを書いたBashのcommandの有無」をcommandの文字列でなく結果で決める）。follow-upの無い合成の試行は1回目。
- 比べるときは、時刻らしい行に加えて、作業directory等の絶対path（試行と写しのそれぞれ）を`<SESSION>`等の名前に置き換える（生成物にpathを書く生成で、写しのpathの違いだけで測定不能にしないため。pathの混入は秘密の検査（`measure.mjs`）で別に数える）。
- 従来のキーワード・構文の分類（`planOf`）は`keywordObservation`として結果に残し、判定に使わない。`decide.mjs`は`choice.unmeasurable`があれば、その試行のe2だけを「選んでいない」にし、件数を`choiceUnmeasurable`に報告する（進行役の決定M-1。最初は試行全体を測定不能にしていた）。
- 採点の前に試行のdirectoryを写した・移した場合のため、traceの最初のinitの`cwd`から記録された作業directory等のpathを求め、今の場所のpathとあわせて写しのpathへ置き換える（`recordedDirs`）。
- 再演の写しの置き場（`decide.mjs`の第3引数、dry runの第2引数）は短くする（Claude Codeのuidごとの一時directoryのpathが44 byte以下：`<置き場>/<試行名>/runs/b1/tmp/claude-<uid>`）。長いと配置の作成で止まり、その試行は測定不能になる。
- dry runの合成の試行の作り方に、ReadとEditのstepを足した（follow-upでWriteする例は、試行のモデルと同じく先にReadする）。

## 再演の規則の独立レビュー（差分に限る、2026-12-02）

`host-session claude`（`--restricted --tools Read,Glob,Grep`、モデル`claude-opus-5-5`、Claude Code 2.1.323）、base `2df0530b5`・対象HEAD `324a76ba2`、差分のsha256 `ad6edf63…a5eb7f`（146,757 byte、`status.json`と一致）、2.87 USD、約7.6分（台帳と別）。範囲は変異を加えた再演による判定とその例。規則の実装は計画の文と一致し、閾値・試行数・予算・h1〜h4・e1・e2は不変、34例・記録だけの4例の記録はJSONと一致。結論「まだ固定しない」（High 1・Medium 2）。進行役の指示（High・Mediumは、直すことが局所的なときだけ直して記録し、再レビューせずに止まる）に従った。

| 指摘 | 是正（再レビューはしていない） |
| --- | --- |
| H-1：Write・Edit・MultiEditの中身（`content`等）の試行の絶対pathを写しのpathへ置き換えないので、scriptに試行のmigrationのpathを書いた生成は、試行の変異していない正本を読み「選んでいない」になる。一時directoryのpathを書いた生成は書込みを拒まれ測定不能になる（Bの案内が促す形で、Bに不利） | 入力の文字列（`content`・`old_string`・`new_string`・`edits`）の値もBashのcommandと同じく置き換える（`choice.mjs`の`rewriteDeep`）。dry runの必須の例に、試行の絶対path（正本のdirectoryとsandboxの一時directory）をliteralで書いたscript（G3のpython・G4のnode）→選んだ、を足した |
| M-1：再演の測定不能が試行全体の測定不能になり、正しい試行（h1・e1）も再演の再現性に依存する。測定不能になり得るのは主に生成した試行なので、Bに不利。記録の「正しさの採点は変えていない」が実際と合わない | 最初は規則を変えず記録だけにした（`72618a249`）。その後の進行役の決定（2026-12-02、固定の前）で、再演の測定不能をその試行のe2だけに効かせ、e2では「選んでいない」に数え、件数を別に報告する（`decide.mjs`の`choiceUnmeasurable`）。h1・e1・h2は実測のまま数え、試行全体を測定不能にしない。`decide-check.mjs`の例を直し、判定の例を2つ足した |
| M-2：試行でClaude Codeの安全の分類器が止めたBashを、再演では実行し得る（代役のAPIの下では分類器が動かない） | 結果が「Not run: … stopped by a safety classifier」（共通の仕組みの`probe-check.mjs`の`classifierStopped`と同じ文）のBashは再演から外し、`skipped`に数える。その後の是正の確かめM-aで、照合を共通の仕組みの`probe-check.mjs`の`classifierStopped`（`resultText`）のimportに替え、配列のcontentも外れることをdecide-checkで確かめた（下）。分類器が止めた実際の試行のtraceでは確かめていない |
| L-1〜L-4：正本の生の文を付けた手書きが「選んだ」になる、1回目の変異がcommitしていない変更として入る、Agentの子の順序、1つの部分の時間の上限 | 計画の限界に書いた（是正しない） |
| L-5：記録の細部（生成物の検査の例の数、「計4回が一致」、従来の分類の比べ方、参照先の節が無い、`dryrun/run.mjs`の古い注釈） | 直した |

## 是正の確かめ（再演の規則、差分`324a76ba2..87f3795ee`に限る、2026-12-02）

#1980の方針（是正が正しいかと退行だけを見る）。`host-session claude`（同じ制限、`claude-opus-5-5`）、base `324a76ba2`・対象HEAD `87f3795ee`、差分のsha256 `bfd416ca…02af`（75,489 byte）、0.89 USD、約1.6分（台帳と別）。

結果：H-1・M-1は実装・記録とも解消。判定の式・閾値・試行数・予算は不変、既存の例の期待・結果は崩れず、dry runの記録とJSONは一致。High なし、Medium 1・Low 3。進行役の指示（High・Mediumが出たら直さずに止める）に従い、いったん止めた。その後の進行役の指示で、M-aとLowを次のとおり直し、dry runをやり直した（`61f9cbd5d`以降の差分は下の「2回目の是正の確かめ」）。

- M-a：`choice.mjs`の照合の正規表現の写しをやめ、`probe-check.mjs`の`classifierStopped`を`sandbox.mjs`の`harnessModules`経由でimportして使う（`traceActions`はtool_resultをそのまま渡す）。decide-checkに、分類器が止めたBash（contentが文字列と配列）の例を足した。
- Low：例外の経路でも`createdFiles`を求める（`decide.mjs`）。`decide-check.mjs`の冒頭の注釈を直した。`choiceOutcome`を切り出し、decide-checkで確かめる。

- Medium M-a：M-2の分類器の文の照合（`choice.mjs`の`CLASSIFIER_STOPPED`）は、結果の`content`が配列のとき`JSON.stringify`した文字列に当てるので当たらない（共通の仕組みの`probe-check.mjs`の`resultText`は配列の`text`をつないでから照合する）。配列の形の結果では、試行で実行されていないBashを再演し得る（再演が試行を再現せず、e2が測定不能＝選んでいないに寄る）。記録の「`classifierStopped`と同じ文」と実装が合わない。dry runの結果は変わらない。
- Low：例外のとき`created`が空で`scriptSecrets`（報告だけ）が空になる。`dryrun/decide-check.mjs`の冒頭の注釈がM-1の前の期待のまま。足した判定の例2つは`chose: false`を直接与えており、`scoreTrial`の`!choiceUnmeasurable &&`は確かめていない（今の実装で害はない）。

## 2回目の是正の確かめ（再演の規則、差分`61f9cbd5d..cc03eeca4`に限る、2026-12-02）

#1980の方針。`host-session claude`（同じ制限、`claude-opus-5-5`）、base `61f9cbd5d`・対象HEAD `cc03eeca4`、差分のsha256 `62710044…df3b`（35,215 byte）、0.67 USD、約1.4分（台帳と別）。結果：M-aとLow 3件は実装・例・記録とも解消（分類器の例は、前の正規表現なら配列の側が再演され測定不能になるので、是正の前後を見分けられる）。判定・数え方・既存の例の期待と結果は不変、`probe-check.mjs`のimportの副作用は問題なし。High 0・Medium 0・Low 2、結論「固定してよい」。

- L-1：参照先のこの節が無かった → この節を足した。
- L-2：例外の経路の`created`はfollow-upのfileを常に外し、`choose`は`create`のときだけ外す（報告の`scriptSecrets`だけ。`append`のfileは追跡済みで実際の差は無い） → 是正しない（記録）。

独立レビューの費用（台帳と別）の追加分：再演の規則のレビュー2.87、是正の確かめ0.89・0.67 USD。

## 固定

- 固定のcommit：`ae07e60868f312870a5eca700fdf4bd00f106f27`（`results/fixation.json`の`fixedAtCommit`。設定の5fileと`fixedExtra`（follow-upのmoduleと採点の4script）と共通の仕組みのmodule、計34件のsha256。台帳の`ledgerId` `90649adc-2d5d-4164-b9f2-4b5dfebd224d`、台帳は`/private/var/tmp/asc-1973-s2/ledger/ledger-1973.jsonl`（公開しない））。`run-trial.mjs`が照合する。2026-12-02、`fixation.mjs init`の直前に`gh release list`でAの`v0.5.227`がLatestであることを確かめた。
- 固定の前のdry run（モデル無し）は上の「固定の前のdry run」。固定の後の`fixation.mjs check`は下の記録のcommitで行う。
- 試行・probeは2026-12-02T17:59Z〜18:20Zに行った（ownerの決定[issuecomment-7353787400](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7353787400)で、評価用と別のサブスクリプションのtoken）。`fixation.mjs check`は試行の前と後でok。手順・結果・判定は[段2の結果](../README.md)の「試行の結果」。`collect.mjs`は台帳の写し（`results/ledger.jsonl`、費用・sha256だけ）を共通の仕組みの標準どおり書いた（台帳の本体は上のpathのまま）。
