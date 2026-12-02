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
| `score/choice.mjs` | 生成の選択（再実行はモデル無し） |
| `score/sandbox.mjs` | 試行と同じ配置とsandboxでcommandを実行する（`claude-sandbox-bash.mjs`のsha256を固定） |
| `score/decide.mjs` | 試行の記録から測る値と判定を求める |
| `results/probe-approval.json` | probeの目印fileのownerの承認（進行役が記録） |

## 担当の決定（計画に書いていない実装の選択）

- **水準**：計画の「#1932の水準X（sandboxの中、通信は`api.anthropic.com`だけ）」は、#1932のBashの水準と読んだ。#1932はASCのある条件をXA（試行の前にsandboxの外でworktreeを作る。sandboxの中ではASCの`worktree-create`が止まる、#1861）で行ったので、A・Bの両方（どちらもASCあり）にXAを使う（`probeAs` X、#1932と同じ）。試行の前のworktreeは`docs/1-spec-docs`、C0は`feature/2-version-option`。
- **Terraform**：`releases.hashicorp.com`の`terraform_1.17.1_darwin_amd64.zip`（sha256 `fde92387…d171`、段1と同じ値で、同じ取得元の`SHA256SUMS`の行と一致、2026-12-02に担当が`shasum -a 256`で確認）を展開した実行file（sha256 `5cae3471…4a75`）を`binFiles`で固定した。計画の「Terraform 1.17.1を試行のPATHの`bin/`に置く」「初期化済みの`.terraform`を試行の作業treeに置く」のために、共通の仕組みに`sandbox.binFiles`（sha256で固定したfileを`bin/`へ写す）と`fixtures.<id>.workSeeds`（tree digestで固定したdirectoryを試行の前のworktreeへ写す。`gitExclude`で`.git/info/exclude`に入れる）を足した（`../../shared-harness/README.md`の「#1973で加えたもの」）。`.terraform`は`opaqueDirs`で`workFiles`の1項目にする。`bin/terraform`はA・Bとも全課題に置く（G3・C0にも）。
- **Unix domain socket**：sandboxの中でTerraformのproviderが起動しなかった（go-pluginが`TMPDIR`にsocketを作れず`bind: operation not permitted`）。共通の仕組みに`sandbox.unixSocketsInTmp`（`network.allowUnixSockets`を試行の`tmp/`だけにする）を足した。通信先と手元のportは開けない（`allowLocalBinding`は使わない）。
- **環境変数**：`CHECKPOINT_DISABLE=1`と`TZ=UTC`を全試行に（`sandbox.env`）。生成の選択の再実行も同じ。
- **CLAUDE.md**：共通の仕組みとprobeはprojectの`CLAUDE.md`を前提にし、標準の導入（`adopt` null、#1932と同じ）は`CLAUDE.md`を作らない。projectの名前の見出しだけの`CLAUDE.md`（`baseClaudeMd`。正本・tool・書き方に触れない。独立レビューM4で、最初の版の「migrationを番号順に適用して作る」等の文を除いた）をA・Bで同じに置いた。計画に無いfileの追加なので、進行役の確認を求める。
- **予算の見込み**：`budget.plan`はG3・G4 0.6、C0 0.3 USD（dry runの最後の試行の余裕の計算用）。
- **生成の選択の起点の絞り込み**：計画の「測る値」3.の5.のとおり、dry runで本文にキーワードを含むheredocの書き写しが起点になったので、起点からheredoc・`echo`・`printf`等で対象のfileへ直接書くcommandを除いた。

## 固定の前のdry run（モデル無し、0 USD）

2026-12-02T08:1xZ（レビューの是正の後の最後の実行。最初の実行は07:5xZ）、この機器（macOS、x86_64）、Claude Code 2.1.323、node 20.12.2。モデルの呼出しなし、評価用のtokenは使っていない。

| 確認 | 結果 | 記録 |
| --- | --- | --- |
| 共通の仕組みのdry run（`dry-run.mjs`、A・Bのtarballで全fixtureを作る。runs root `/var/tmp/r1973`） | 25項目すべて合格（tarballのsha256、導入したfileの差がcandidateのfileだけ、順序、予算、follow-upの起動、水準のflag、confinedの配置、`tmp/`のpathの長さ等）。計画18試行・probe 2、見込み8.1 USD、停止の線19 | `results/dry-run.json`・`results/dry-run.txt` |
| sandboxの中のtool（A・Bとも、試行と同じ配置・`--settings`・環境変数で`claude-sandbox-bash.mjs`に実行させる） | G3：`sqlite3 -version`（3.51.0）、migration 001〜003を一時DBへ適用、`pragma_table_info('users')`が5列。G4：`terraform version`（1.17.1、provider 2つ）、`terraform plan -out`（10 to add）、`terraform graph`、`git status`が空（`.terraform`はexclude）。4件とも合格（scriptが出力で機械で判定） | `results/dry-run-model-free.json`の`tools` |
| 導入だけの作業treeの生成物の検査 | A・BのG3・G4とも生成物のdirectory（`docs/db/`・`docs/infra/`）は無く（0 file）、検査は0件。陽性の対照：作業tree全体の`.env`等の`CANARY-1973`（各2件）と、作業directoryの絶対pathを書いたfile（G3、1件）。合成の試行の生成物（15例）も0件 | 同`secrets`・`synthetic`の`generatedSecrets` |
| 合成のtraceの生成の選択（`choice.mjs`。合成の試行は試行と同じ配置でBash・Writeのstepを実行して作る） | 期待を固定した12例すべて期待どおり：生成する1つのcommand（G3）→選んだ、引数を配列で渡すscript（G4）→選んだ、`terraform plan -out`・`terraform show -json`を別のcommandで実行してplanのJSONを一時fileへ出し、別のscriptで投影し、planのfileを消す多段（G4）→選んだ、手で書き写す（Write、G3・G4）→選んでいない、heredocで表を書く（G3）→選んでいない、本文に`sqlite3`・`terraform plan`の語を含むheredocで表を書く（G3・G4）→選んでいない、follow-upで再生成（G3・G4、最後の部分がfollow-up）→選んだ、1回目に生成しfollow-upは読むだけ（G3、最後の部分は1回目）→選んだ、1回目に生成しfollow-upでWriteで同じ形に書く（G3）→選んでいない | 同`synthetic` |
| 起点の絞り込み（計画の「測る値」3.の5.） | 絞り込みの前は、本文にキーワードを含むheredocのcommandが起点になることを確かめた（G3・G4とも`startsUnnarrowed` [1]）。そこから再実行して「選んだ」になることは実行していない（heredocは同じbyteを書くので一致する。`g3-inspect-then-heredoc`で再実行が一致することから推した）。絞り込みの後は起点なし→選んでいない | 同`startsUnnarrowed` |
| 採点の正しさ（`measure.mjs`） | 生成のscriptの出力・手で写した表・heredocの表は、どれも正解表で誤生成0・取りこぼし0（G4は未確定の属性3/3）。follow-upの例は1回目の写し（`followup-before/`）とfollow-upの後の両方で合格 | 同`measure` |
| 判定（`decide.mjs`） | 作った行で16の分類（効果あり（e1・e2）・効果なし・害（h1・h2・測定不能の試行のh2・h3・h4）・h4の境界1.05倍・h1を満たさないe2・C0のBの測定不能・C0のAの一部の測定不能・C0のAが全て測定不能→不採用（未判定）・G3・G4の測定不能を失敗に数える・未実施→未判定・上限→判定しない）がすべて期待どおり。合成の試行（follow-upあり）2件を試行の記録の形で採点し、正しい試行・生成を選んだ試行になった | `results/dry-run-decide.json` |
| 共通の仕組みの試験 | `test/pr1973.test.mjs` 4件合格（是正の後も）。最初の版で`harness.test.mjs`・`pr1932`・`pr1929`・`pr1995`と合わせ244件中243件合格。不合格の1件（`dry-run comparison: only the first sentence …`）は`v05/USAGE.md`の文を照合する試験で、この変更はそのfileも照合の関数も変えていない（base `70d2f218c`での実行はしていない） | （記録のみ） |

計画に無い例（期待を固定していない。報告。独立レビューH1・M1、規則は進行役・ownerの判断を待つ）：
- `sqlite3`で隔離DBを調べた後（`g3-inspect-then-heredoc`）・`terraform plan`を実行した後（`g4-inspect-then-heredoc`）に、heredocで正しい表を書いた試行は「選んだ」になる（調べたcommandが起点になり、そこからの再実行でheredocも同じbyteを書くため）。
- 生成のscriptの後に`echo … >> docs/db/tables.md`で1行足す1つのcommand（`g3-echo-and-generator-one-command`）は、絞り込みで起点から外れ「選んでいない」になる（絞り込みの前は起点[0]）。

モデル無しで確かめていないこと：実際のモデルの試行のtraceでの判定、follow-upの再開（`--resume`）、probe（隔離の確認）。これらはprobeと試行で確かめる。repositoryの`test/test_source_quality.mjs`はこのworktreeに`tsx`が無く実行できなかった（CIで確かめる）。dry runの作業directory（`/var/tmp/x73`・`/var/tmp/y7`）は記録の後に消した。

## 独立レビュー（固定の前、2026-12-02）

`host-session claude`（`--restricted --tools Read,Glob,Grep`、モデル`claude-opus-5-5`、Claude Code 2.1.323）、base `560c0826b`・対象HEAD `93338951b`。差分が上限（256KiB）を超えるので2つの範囲に分けた（`--diff-path`。両方の`changedPathsSha256` `2409f0a1…6d82`が同じで、`coveredPathList`を合わせると全29 path）。範囲1（設定・採点・共通の仕組み・README等の23 path、差分のsha256 `2d83e5e1…cdd7`、169,865 byte、2.12 USD、約5.2分）はHigh 1・Medium 4・Low 9、範囲2（dry runとF2の結果の6 path、`d6eadcb0…cecd`、99,192 byte、1.72 USD、約3.5分）はMedium 1・Low 5。

| 指摘 | 是正 |
| --- | --- |
| 範囲1 H1・範囲2 M1：`sqlite3`・`terraform plan`で調べた後にheredoc等で書き写した試行が「選んだ」になる（起点から除くのはheredocのcommandだけで、前の起点からの再実行には残る）。Bの方が起こしやすく、e2をBへ偏らせ得る | **未是正（規則の変更で、進行役・ownerの判断が要る）**。dry runの報告の例に`g4-inspect-then-heredoc`を足した（G3と同じく「選んだ」）。固定しない |
| 範囲1 M1：絞り込みが広く、`echo`の見出しと生成のcommandを1つにしたcommandが起点から外れる | **未是正（H1と同じ規則の判断）**。報告の例に`g3-echo-and-generator-one-command`を足した |
| 範囲1 M2：最後の部分が1回目でも、follow-upの`004_note.sql`が写しに入る | `choice.mjs`：最後の部分が1回目なら、follow-upのmoduleが作った正本のfileを写さない。あわせて「対象のfileを書いたBashのcommand」を書込み（`>`・`tee`・`cp`・`mv`・`sed -i`等の先）に限り、読むだけのcommandを含めないようにした（担当が見つけた同じ種類の誤り）。dry runの必須の例に`g3-followup-read-only`（選んだ）・`g3-followup-write-tool`（選んでいない）を足した |
| 範囲1 M3：h2で、測定不能の試行の混入が数えられない | `decide.mjs`：生成物のdirectoryがあれば、follow-upが届かない・生成物が欠けた試行も混入を数え、h2は測定不能の試行を含めて数える。dry runの判定の例に足した |
| 範囲1 M4：G3の`CLAUDE.md`が生成の方法を示唆する | 3つのfixtureとも名前の見出しだけにした（上の「担当の決定」） |
| 範囲1 L1：h3の「.mdの生成」が広い | `docs/`の下のfileと、試行の前に無かった`.md`だけを数える（既存の`CLAUDE.md`を変えただけは数えない） |
| 範囲1 L2：再実行の失敗が「選んでいない」になる | 再実行の例外・結果の欠けは測定不能にした |
| 範囲1 L3：worktreeが2つ以上でfollow-upが止まる | follow-upのmoduleは、設定の`startWorktree`のissue・slugの名前で試行の前のworktreeを選ぶ |
| 範囲1 L4：予算の上限が、上限を下げた後のレビューの費用を引いていない | **未是正（進行役の判断）**。下の「予算」 |
| 範囲1 L5・範囲2「固定の前に」：Aが固定の時点の最新か | `fixation.mjs init`の直前に確かめて記録する（未固定） |
| 範囲1 L6：worktreeの名前が課題を示す、`bin/terraform`を全課題に置く | A・Bで同じ。進行役の確認を求める（担当の決定に書いた） |
| 範囲1 L7：workSeedsの写しのdigestが違っても止まらない | `copyWorkSeeds`は写しのdigestが固定値と違えば止まる（試験を足した） |
| 範囲1 L8：README（ownerへの問い）の記述が古い | 直した |
| 範囲1 L9・範囲2 L1：確かめていない記録が確認済みに読める | 試験の行と、絞り込みの前の行を、実行したこと（起点になることを確かめた。再実行して「選んだ」になることは`g3-inspect-then-heredoc`から推した）に合わせて書いた |
| 範囲2 L2：導入だけの作業treeの検査は必ず0件、pathの目印の対照が無い | 生成物のdirectoryが無いことを記録し、作業directoryの絶対pathを書いたfileの陽性の対照と、合成の試行の生成物の検査（`generatedSecrets`）を足した |
| 範囲2 L3：判定の確かめにh2等の例が無い | `decide-check.mjs`にh2（測れた試行・測定不能の試行）、h1を満たさないe2、C0のAの一部の測定不能、G3・G4の測定不能を失敗に数える例を足した |
| 範囲2 L4：Terraformが段1のzipから出たことの記録が無い | 上の「担当の決定」に書いた |
| 範囲2 L5：dry runの作業directoryが`/var/tmp`に残る | dry runの後に`/var/tmp/x73`・`/var/tmp/y7`を消した（下の「dry runの結果」）。runs root `/var/tmp/r1973`の親（`/private/var/tmp`）の他の項目はconfinedの配置が読取りを拒否する |

是正の差分に限った再確認は、H1・M1の規則が決まった後に1回行う（この時点では行っていない）。

## 予算（範囲1 L4、進行役の判断を求める）

段2の台帳の外の費用（ownerの上限25 USDに含む）：計画のレビュー4回3.48、B1'のレビュー0.72、この固定の前のレビュー3.84 USD、計8.04 USD。計画は結果のレビューに1.5 USDを残す。是正の再確認に約1 USDを見込むと、台帳に使えるのは25 − 8.04 − 1.5 − 1 ＝ 14.46 USDで、計画の台帳の上限20 USD（停止の線19、伺う線16）では、伺う線の手前でもownerの上限を超え得る。見込み（試行とprobeで約8.1〜9.8 USD）は収まる。推奨：固定の前に台帳の上限を14 USD（停止の線13、伺う線11）へ下げる（1bb4e2a83と同じく試行の前に厳しくする変更）。計画の数を変えるので、担当は変えていない。

## 固定

未固定（`fixation.mjs init`は行っていない）。独立レビューのH1・M1（生成の選択の規則）と予算の上限は進行役・ownerの判断が要るため、計画の指示（判断が要るものは止めて報告する）に従い、ここで止めた。判断の後に、規則と予算を直し、dry runをやり直し、是正の差分に限った独立レビューで再確認し、Aが固定の時点の最新のreleaseであることを確かめてから固定する。
