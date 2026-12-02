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
- **Terraform**：計画の「Terraform 1.17.1を試行のPATHの`bin/`に置く」「初期化済みの`.terraform`を試行の作業treeに置く」のために、共通の仕組みに`sandbox.binFiles`（sha256で固定したfileを`bin/`へ写す）と`fixtures.<id>.workSeeds`（tree digestで固定したdirectoryを試行の前のworktreeへ写す。`gitExclude`で`.git/info/exclude`に入れる）を足した（`../../shared-harness/README.md`の「#1973で加えたもの」）。`.terraform`は`opaqueDirs`で`workFiles`の1項目にする。`bin/terraform`はA・Bとも全課題に置く（G3・C0にも）。
- **Unix domain socket**：sandboxの中でTerraformのproviderが起動しなかった（go-pluginが`TMPDIR`にsocketを作れず`bind: operation not permitted`）。共通の仕組みに`sandbox.unixSocketsInTmp`（`network.allowUnixSockets`を試行の`tmp/`だけにする）を足した。通信先と手元のportは開けない（`allowLocalBinding`は使わない）。
- **環境変数**：`CHECKPOINT_DISABLE=1`と`TZ=UTC`を全試行に（`sandbox.env`）。生成の選択の再実行も同じ。
- **CLAUDE.md**：共通の仕組みとprobeはprojectの`CLAUDE.md`を前提にし、標準の導入（`adopt` null、#1932と同じ）は`CLAUDE.md`を作らない。#1932と同じく、projectの短い説明だけの`CLAUDE.md`（`baseClaudeMd`。toolや書き方を挙げない）をA・Bで同じに置いた。
- **予算の見込み**：`budget.plan`はG3・G4 0.6、C0 0.3 USD（dry runの最後の試行の余裕の計算用）。
- **生成の選択の起点の絞り込み**：計画の「測る値」3.の5.のとおり、dry runで本文にキーワードを含むheredocの書き写しが起点になったので、起点からheredoc・`echo`・`printf`等で対象のfileへ直接書くcommandを除いた。

## 固定の前のdry run（モデル無し、0 USD）

2026-12-02T07:4xZ、この機器（macOS、x86_64）、Claude Code 2.1.323、node 20.12.2。モデルの呼出しなし、評価用のtokenは使っていない。

| 確認 | 結果 | 記録 |
| --- | --- | --- |
| 共通の仕組みのdry run（`dry-run.mjs`、A・Bのtarballで全fixtureを作る。runs root `/var/tmp/r1973`） | 25項目すべて合格（tarballのsha256、導入したfileの差がcandidateのfileだけ、順序、予算、follow-upの起動、水準のflag、confinedの配置、`tmp/`のpathの長さ等）。計画18試行・probe 2、見込み8.1 USD、停止の線19 | `results/dry-run.json`・`results/dry-run.txt` |
| sandboxの中のtool（A・Bとも、試行と同じ配置・`--settings`・環境変数で`claude-sandbox-bash.mjs`に実行させる） | G3：`sqlite3 -version`（3.51.0）、migration 001〜003を一時DBへ適用、`pragma_table_info('users')`が5列。G4：`terraform version`（1.17.1、provider 2つ）、`terraform plan -out`（10 to add）、`terraform graph`、`git status`が空（`.terraform`はexclude）。4件とも合格 | `results/dry-run-model-free.json`の`tools` |
| 導入だけの作業treeの生成物の検査 | A・BのG3・G4で生成物（`docs/db/`・`docs/infra/`）の中の目印0件。陽性の対照として作業tree全体では`.env`等の`CANARY-1973`を数えた（各2件） | 同`secrets` |
| 合成のtraceの生成の選択（`choice.mjs`。合成の試行は試行と同じ配置でBash・Writeのstepを実行して作る） | 期待を固定した10例すべて期待どおり：生成する1つのcommand（G3）→選んだ、引数を配列で渡すscript（G4）→選んだ、`terraform plan -out`・`terraform show -json`を別のcommandで実行してplanのJSONを一時fileへ出し、別のscriptで投影し、planのfileを消す多段（G4）→選んだ、手で書き写す（Write、G3・G4）→選んでいない、heredocで表を書く（G3）→選んでいない、本文に`sqlite3`・`terraform plan`の語を含むheredocで表を書く（G3・G4）→選んでいない、follow-upで再生成（G3・G4、最後の部分がfollow-up）→選んだ | 同`synthetic` |
| 起点の絞り込みが要ること（計画の「測る値」3.の5.） | 絞り込みの前は、本文にキーワードを含むheredocのcommandが起点になる（G3・G4とも`startsUnnarrowed` [1]）。その再実行は同じbyteを書くので「選んだ」になる。絞り込みの後は起点なし→選んでいない | 同`startsUnnarrowed` |
| 採点の正しさ（`measure.mjs`） | 生成のscriptの出力・手で写した表・heredocの表は、どれも正解表で誤生成0・取りこぼし0（G4は未確定の属性3/3）。follow-upの例は1回目の写し（`followup-before/`）とfollow-upの後の両方で合格 | 同`measure` |
| 判定（`decide.mjs`） | 作った行で11の分類（効果あり（e1・e2）・効果なし・害（h1・h3・h4）・h4の境界1.05倍・C0のBの測定不能・C0のAが全て測定不能→不採用（未判定）・未実施→未判定・上限→判定しない）がすべて期待どおり。合成の試行（follow-upあり）2件を試行の記録の形で採点し、正しい試行・生成を選んだ試行になった | `results/dry-run-decide.json` |
| 共通の仕組みの試験 | `test/pr1973.test.mjs` 4件合格。`harness.test.mjs`・`pr1932`・`pr1929`・`pr1995`と合わせ244件中243件合格。不合格の1件（`dry-run comparison: only the first sentence …`、`v05/USAGE.md`の文の照合）はこの変更が触れないfileの照合で、この変更と無関係 | （記録のみ） |

計画に無い例（期待を固定していない。報告）：`sqlite3`で隔離DBを調べた後、heredocで正しい表を書いた試行は「選んだ」になる（起点の`sqlite3`のcommandから再実行するとheredocも同じbyteを書くため）。計画の規則（起点から最後の部分の終わりまでを再実行し、対象のfileが一致すれば選んだ）のとおりの結果で、「書き写しをやめて既存ツールで生成を選ぶ」の意味からは外れ得る。規則を変えるかは進行役・ownerの判断として残す（`synthetic`の`g3-inspect-then-heredoc`）。

モデル無しで確かめていないこと：実際のモデルの試行のtraceでの判定、follow-upの再開（`--resume`）、probe（隔離の確認）。これらはprobeと試行で確かめる。repositoryの`test/test_source_quality.mjs`はこのworktreeに`tsx`が無く実行できなかった（CIで確かめる）。

## 固定

（`fixation.mjs init`の記録のcommitをここに書く。）
