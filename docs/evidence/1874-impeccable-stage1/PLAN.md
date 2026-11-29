# #1874 段階1の計画（固定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[段階0の評価計画の下書き](../1874-impeccable-survey/EVAL_PLAN_DRAFT.md)の段階1を、実行の前にここへ固定する。**この計画は、`detect`を一度も実行する前にcommitした。** 判定の規則は、固定の後に変えない。変えた場合は、変えた点と理由を結果に書き、元の規則での結果も併記する。

## 前提（ownerの決定、2026-11-29）

- [Issueのコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1874#issuecomment-7251425485)：実行ファイル1つをSHA-256で照合し、通信できないcontainerで`detect`だけを動かす。Hook・Live・npm・login・MCPは使わない。有料の比較（段階2）は、段階1の結果を見てから、上限30 USDで別に承認する。
- 会話でのownerの指示（2026-11-29）：GitHub releaseの`engine-v0.1.32`のlinux用を1つ取得し、commit `89dd7ea1`の`skill/scripts/engine-checksums.txt`と照合する。照合できない、または下の条件で動かない場合は、止めて「未判定」と記録する。段階1の範囲（未決2）は推奨のとおりとし、判定の規則は下書きのまま適用する。

## 実行の条件

| 項目 | 固定した値 |
| --- | --- |
| binary | `impeccable-linux-x64`（`engine-v0.1.32`）。期待するSHA-256は`739c719efdca8f93e0c7ce1499588c47d26bbde2f8bb63b093cd6a5ccf6a6913`（`engine-checksums.txt`、commit `89dd7ea1`）。不一致なら実行しない |
| 取得 | `curl`でreleaseのassetを1つだけ受信する。launcher・npm・`impeccable install`は使わない。保存先はscratch（repositoryの外） |
| container | image `asc-1807-tools:1`（`sha256:03213dc6…`、Playwright公式imageのChromiumを含む）。`--network none`・`--read-only`・`--cap-drop ALL`・`--security-opt no-new-privileges`・`--memory 2g`・`--cpus 2`・`--pids-limit 256`・利用者`pwuser`。書けるのは`/tmp`（tmpfs）と出力用の1 directoryだけ。binaryと入力は読取り専用でmountする |
| command | `impeccable detect --json --no-config <対象>`と、同じ対象への`--sarif`。`HOME=/tmp/home`。例外の抜け道の確認だけは、configとinline ignoreを有効にして別に走らせる |
| 静的エンジン | `.html`のpathを渡す |
| ブラウザーのエンジン | `file://`のURLを渡し、`CHROME_PATH`でimageのChromiumを指す。`CI=1`（Chromeの中のsandboxを外す。隔離はcontainerが受ける）。幅は#1804と同じ（ui02：1440×900・390×844、ui03：1440×900・800×1280、ui08：1280×800・390×844、fixture：1280×800・390×844）。color schemeはエンジンの既定（light）のまま |
| 時間の上限 | 1回の実行に120秒。超えたら打ち切って「検査失敗（timeout）」と記録する |
| 生の出力 | scratchにだけ置く。repositoryには要約と集計だけを置く（`ASC-DOGFOOD-EVALUATION-RECORD-001`） |

## 対象

1. **#1804の生成物36画面**：`docs/evidence/1804-design-judgment/results/outputs/`のui02・ui03・ui08の各12画面（条件A・B・D・Eの各3試行）。ui08は、#1835の`config/cases.json`の`extraFiles`のとおり、隣にCSSを置く。
2. **#1835の劣化版**：`docs/evidence/1835-design-eval-layers/harness/degrade.mjs`を、各ケースのA-r1に対して実行した版（劣化9種と陰性対照2種、作れなかった版は除外の理由を記録する）。
3. **合成のfixture**：[fixtures/](fixtures/)の28件。正解は[fixtures/expected.json](fixtures/expected.json)で、実行の前に固定した。

## ラベルの規則

### 正誤の対象

- 正誤を数えるのは、[rules.md](../1874-impeccable-survey/rules.md)の分類案が「客」の19件だけとする。審美（好）の25件は正誤に数えない。文・規の指摘は件数だけを記録する。
- 1件の指摘は「画面・ルール・要素（selectorまたは位置）」の組で数える。同じ組が両幅・両エンジンで出たら1件とし、どの幅・エンジンで出たかを記録する。

### 真の指摘（生成物と、劣化版の変更箇所以外）

**この規則は、段階0の下書きの「生成物は、作業者が規則で付ける」を、実装者が具体化したものである。ownerが決めたものではない。** 次の全てを満たす指摘を「真の指摘」とし、どれかを満たさないものを「誤検出」とする。確かめられなかったものは「未確認」とし、真の指摘にも誤検出にも数えない（件数は別に報告する）。

1. 指摘の要素が、その幅・light の描画で見えている（大きさが0でなく、`display:none`・`visibility:hidden`・`aria-hidden`の飾りでない）。静的エンジンだけの指摘は、同じ画面のブラウザーの描画（どちらかの幅）で確かめる。
2. ルールの閾値（rules.mdの「閾値・制約」）を、その要素が実際に満たす。指摘に付いた値か、描画での測定（計算されたstyle・box・画面）で確かめる。
3. その要素が利用者向けの内容（文字・画像・操作部品）である。

### 劣化版

- 各版の指摘から、元の画面（original）にもある指摘（ルールと要素が同じもの）を除いた差分だけを見る。
- `contrast-strong`・`contrast-weak`：変えた本文の色に`low-contrast`が出れば真の指摘、出なければ見逃し。
- 陰性対照（`control-attr-order`・`control-whitespace`）：差分の指摘は全て誤検出。
- その他（`pushout`・`hierarchy-*`・`spacing-*`・`inconsistency-*`）：「客」の19件に、変更に対応するルールは無いものとする（予想は差分0）。差分の指摘は、上の「真の指摘」の規則で付ける。

### fixture

- 各fixtureは、`expected.json`の`rule`だけで正誤を数える：`defect: true`で出れば真の指摘、出なければ見逃し。`defect: false`で出れば誤検出。
- `accuracy: false`（審美）のfixtureは、出たかどうかを記録するだけとする。
- 対象のルール以外の指摘は件数だけを記録し、正誤には数えない。

### 既存の検査との差

真の指摘ごとに、同じ画面の既存の記録に同じ問題があるかを見る。記録は、生成物が#1804の`results/score-<case>.json`、劣化版が#1835の`results/layer1-trial.json`である。

| ルール | 「既存で検出済み」とする条件 |
| --- | --- |
| `low-contrast` | axeの`color-contrast`の記録がある |
| `text-overflow` | 横scrollの記録がある |
| `script-error` | pageエラーの件数が1以上 |
| `content-hidden-at-rest`・`first-viewport-column-overflow` | 初期表示の必須項目の欠落の記録がある |
| その他の13件と`skipped-heading` | 既存の記録に対応するものは無い（未検出として数える） |

## 測るもの

- ルールごとの真の指摘・誤検出・見逃し・未確認の件数。precisionは真の指摘÷（真の指摘＋誤検出）、recallは真の指摘÷（真の指摘＋見逃し）とし、見逃しが数えられるのは劣化版とfixtureだけである（生成物の見逃しは正解が無いので数えない）。
- 異常の判定：exit code・SARIFの`executionSuccessful`・`--json`の出力の組。わざと失敗させる入力（存在しないpath、空のfile、Chromiumを指さない`CHROME_PATH`、終わらないscript）での挙動。
- 例外の抜け道：`low-contrast-pos`の写しに、`impeccable-disable: 理由`・綴りを誤ったrule ID・`.impeccable/config.json`の`ignoreRules`を加え、指摘0になるか、`--report-unused-ignores`で報告されるかを見る。
- 通信の遮断：containerのnetwork interfaceがloopbackだけであること。外部のURL（画像・stylesheet）を含むfixtureを`file://`で開いても、`detect`が終わるか。
- 静的と描画の差：同じ画面で、静的エンジンだけ・ブラウザーだけに出たルール。
- 時間：1回の実行の秒数。

## 段階1の判定（起票者案をそのまま適用）

**次の表は段階0の起票者案（EVAL_PLAN_DRAFT.md）であり、ownerは閾値を個別に決めていない。** ownerの指示どおり、書かれたまま適用する。

| 判定 | 条件 |
| --- | --- |
| 段階2へ進む | 客の19件で、既存の検査に無い真の指摘が、3ケースのうち2ケース以上で出る。かつ、そのルールの誤検出が真の指摘を上回らない |
| 既存で十分（終了） | 上の条件を満たさない |
| 未判定 | 検査失敗が半数を超える、または実行できない |

適用の細部（実装者の解釈）：

- 「ケース」はui02・ui03・ui08で、各ケースはその12画面と、そのA-r1の劣化版を含む。fixtureは判定に使わない。
- ケースが条件を満たすのは、あるルールRについて、そのケースに「既存の検査に無い真の指摘」が1件以上あり、かつRの誤検出の件数が真の指摘の件数以下（3ケースの生成物と劣化版の合計で数える）の場合とする。
- 「検査失敗」は、3ケースの対象（生成物と劣化版）への`detect`の実行のうち、exit 1・timeout・出力の読めないものの割合で見る。
- 判定は、段階2の承認を求めるかどうかの推奨である。段階2の実行は、別にownerの承認を受ける。
