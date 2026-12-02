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

（下の「dry runの結果」に記録する。）

## 固定

（`fixation.mjs init`の記録のcommitをここに書く。）
