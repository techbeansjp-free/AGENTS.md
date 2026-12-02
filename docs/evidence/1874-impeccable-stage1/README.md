<!-- evidence-summary: Impeccableの検出エンジンの精度（段階1、0 USD）：段階2へ進む（ownerの決定。`cramped-padding`の閾値は読み方B） -->
# #1874 段階1の結果（検出エンジンの精度、0 USD）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

計画は[PLAN.md](PLAN.md)で、`detect`を実行する前にcommit `5f30924c`（2026-11-29T15:30:54+09:00）で固定した。binaryの受信は15:31:02、最初の`detect`の実行はその後である。PLAN.mdとfixtureは固定の後に変えていない。調査の背景は[段階0](../1874-impeccable-survey/README.md)にある。有料のモデルの呼出しは無い（0 USD）。

## 結論

**判定は「段階2へ進む」である（ownerの決定、2026-11-29）。** 判定は`cramped-padding`の閾値の読み方に依存し（下の「判定が依存する読み方」）、ownerは読み方B（報告された箱自身のpaddingだけを閾値と比べる）を採り、生成物の15件を真の指摘として数えると決めた（[Issueのコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1874)、2026-11-29T08:35:23Z）。この読み方では、条件を満たすケースはui02とui03の2つで、起票者案の規則の「2ケース以上」に届く。段階2（有料の比較）は上限30 USDで行う（同じ決定）。

| ケース | 既存の検査に無い真の指摘（読み方B） | 条件 |
| --- | --- | --- |
| ui02（LPに近い） | `cramped-padding` 14件（静的エンジンだけ。箱自身のpaddingが0〜2px）。`cramped-padding`の誤検出は0（真15・誤0） | 満たす |
| ui03（高密度ダッシュボード） | `body-text-viewport-edge` 4件（800px幅で本文が左右14px、閾値16px）、`tiny-text` 2件（11.5px、閾値12px）、`cramped-padding` 1件。どのルールも誤検出0 | 満たす |
| ui08（既存のデザインシステム） | 客の19件の指摘が1件も無い | 満たさない |

記録として残す別の読み方：作業者が推奨した読み方A（実効の余白）では、`cramped-padding`の15件は全て誤検出で、条件を満たすのはui03だけになり、判定は「既存で十分（終了）」だった（PR #1905の当初の記載）。ownerはこの推奨を採らなかった。観察として、ui03の6件は閾値との差が0.5〜2pxであり、読み方Bでも段階2へ進む根拠の一つ（ui02）は静的エンジンだけの`cramped-padding`で、同じツールのブラウザーのエンジンは再現しない。害の大きさは判定していない。

### 判定が依存する読み方（ownerはBを採った）

`cramped-padding`の閾値は、PLAN.mdが参照するrules.mdの要約では「縦はmax(4, 0.3×字の大きさ)未満、横はmax(8, 0.5×字の大きさ)未満」としか書かれていない。生成物の15件は全て静的エンジンの「children flush against …（no inset）」の指摘で、これはルールのもう一つの分岐（箱のpaddingが2px以下で、子が4px以上離れておらず、文字が端に接する。`crates/core/src/browser/quality.rs:2503-2672`、commit `89dd7ea1`）である。静的エンジンの同じ分岐（`crates/html/src/quality.rs:860-915`・`:630-660`）も条件は同じだが、子の余白を宣言された値（padding・margin、4段まで）だけで見て、行の高さによる余白は見ない。ブラウザーのエンジンは描画した位置で判定する。この分岐の条件はrules.mdの要約に無く、実行の後に両方の実装を読んで当てた。**事前に固定した規則の具体化であり、実行の後に選んだ解釈として明記する。**

| 読み方 | `cramped-padding`（生成物） | ui02 | 判定 |
| --- | --- | --- | --- |
| A：実効の余白（子の余白・行の余白を含めて、文字が枠から4px以上離れるか）。ルールの分岐の条件を描画で判定したもので、同じルールのブラウザーのエンジンも両幅で報告していない。liの余白は字の大きさと行の高さからの推定 | 真0・誤15 | 満たさない | 既存で十分（作業者の推奨。記録として残す） |
| B：報告された箱自身のpadding（計算されたstyle）だけを閾値と比べる | 真15・誤0（liの6件はpadding 0〜2px、他の9件はpadding 0） | 満たす | **段階2へ進む**（ui02とui03の2ケース。**ownerが採った読み方**） |
| A′：liの6件だけをBで数える | 真6・誤9 | 満たさない（誤検出が上回る） | 既存で十分 |

作業者の推奨はA（ルール自身の定義に沿い、ブラウザーのエンジンの結果とも一致するため）だったが、ownerはBを採った（2026-11-29）。Bでも、段階2へ進む根拠の一つは静的エンジンだけの`cramped-padding`で、同じツールのブラウザーのエンジンは再現しない。これは段階2の計画（条件の選択）で考慮する。

## 実行の条件（実測）

| 項目 | 結果 |
| --- | --- |
| binary | GitHub releaseの`engine-v0.1.32`から`impeccable-linux-x64`だけを`curl`で受信した。SHA-256 `739c719e…6913`は、commit `89dd7ea1`の`skill/scripts/engine-checksums.txt`と一致した（ELF x86-64 static-pie）。`--version`は`0.1.32+engine`。launcher・npm・`impeccable install`は使っていない |
| container | `asc-1807-tools:1`（`sha256:03213dc6d4b2…`。tagは手元のimageだけで、全ての実行（`run.mjs`・`probes.mjs`・`verify.mjs`）の間にpullや再buildはしていない。digestは`run.mjs`の終わりに記録した）。`--network none`・`--read-only`・`--cap-drop ALL`・`--security-opt no-new-privileges`・`--memory 2g`・`--cpus 2`・`--pids-limit 256`・`pwuser`。binaryと入力は読取り専用でmountした。書けるのは`/tmp`のtmpfsと出力のdirectoryだけ |
| 通信の遮断 | container内のIPv4の経路は0件、IPv6はloopbackだけだった。`https://`のURLは`net::ERR_INTERNET_DISCONNECTED`でexit 1。外部の画像・stylesheet・`fetch`を含むページは、`file://`でも静的でも、exit 0で検査を終えた（外部の要求の失敗は報告されない） |
| ブラウザーのエンジン | imageのPlaywrightのChromium（`chromium-1148`）を`CHROME_PATH`で指し、`CI=1`（Chromeの中のsandboxを外し、隔離はcontainerが受ける）で動いた |
| 使わなかったもの | Hook・Live・npm・login・MCP・launcher。外部への送信は無い |
| 実行 | 対象100件（生成物36、劣化版36（各ケースのA-r1の原本と11版）、fixture 28）×4回（静的JSON・静的SARIF・ブラウザー2幅のJSON）＝400回。exit 0が211回、2が189回、検査失敗（exit 1・timeout・読めない出力）は0回。SARIFは静的の実行だけで取り（PLAN.mdの「同じ対象への`--sarif`」は静的に当てた）、`executionSuccessful`は100回とも`true` |
| 時間 | 静的は中央値0.18秒（最大0.31秒）、ブラウザーは1幅で中央値2.3秒（最大4.2秒）。containerの起動を含めて1画面約6秒 |

## ルールごとの結果（客の19件）

単位は「画面・ルール・要素」の1件（両幅・両エンジンで出ても1件）。ラベルの規則はPLAN.mdのとおりで、生成物は描画の実測（[harness/verify.mjs](harness/verify.mjs)、同じimageで`--network none`）で付けた。1件ごとの記録は[results/labels-generated.json](results/labels-generated.json)にある（`cramped-padding`の15件のラベルは読み方Aで付けたまま残した。ownerの採った読み方Bでは、この15件を真の指摘として数える）。

| ルール | 生成物（真／誤） | 劣化版 | fixture（真／見逃し／誤） | 備考 |
| --- | --- | --- | --- | --- |
| `low-contrast` | 1／0（ui02 B-r1、axeが検出済み） | contrastの6版すべてで検出（見逃し0）。差分の指摘74件（エンジン・幅ごとの生の件数）は全て、その版が設定した色を示す（`results/summary.json`の`lowContrastOnChangedColor`）。全てaxeが検出済み | 2／0／0 | `dark-media-pos`（darkだけの不足）は静的だけが検出し、light固定のブラウザーは見逃した。`dark-media-neg`は誤検出なし |
| `body-text-viewport-edge` | 4／0（ui03、800px幅） | 新しい指摘なし | 1／0／0 | ブラウザーだけ |
| `tiny-text` | 2／0（ui03、11.5px） | 新しい指摘なし | 1／0／0 | ブラウザーだけ |
| `cramped-padding` | 読み方B（ownerの採用）で15／0、読み方Aで0／15（ui02 14、ui03 1）（上） | 新しい指摘なし | 1／0／0 | 生成物の15件は静的だけ。子要素の余白や行の余白を見ていない。fixtureの正例はブラウザーだけが検出 |
| `undersized-ui-text` | 0／12（ui02） | 新しい指摘なし | 1／0／0 | 生成物の12件は静的だけ。`clamp(…vw…)`の見出しの中の`.5em`等を7.2〜9.9pxと計算した（描画では14〜36px） |
| `tight-leading` | 0／1（ui02） | 新しい指摘なし | 1／0／0 | 静的だけ。`clamp()`の字の大きさで1.24倍と計算した（描画では1.4倍） |
| `justified-text`・`skipped-heading`・`all-caps-body` | 0／0 | — | 各1／0／0 | 日本語の狭い段の両端揃え（`justified-neg-ja`）は除外どおり出ない |
| `text-overflow`・`script-error` | 0／0 | — | 各1／0／0 | ブラウザーだけ（`text-overflow`は390px幅だけ） |
| `broken-image` | 0／0 | — | 1／0／0 | 静的だけ（ブラウザーには無いルール） |
| 残りの7件 | 0／0 | — | fixture無し | `buried-raster`・`extreme-negative-tracking`・`content-hidden-at-rest`・`edge-flush-cards`・`text-occlusion`・`first-viewport-column-overflow`・`clipped-overflow-container`は、指摘が出ず、正例も無いため未測定 |

- 生成物のprecisionは、読み方B（ownerの採用）で22／35、読み方Aで7／35（0.20）。エンジン別では、静的だけの28件が全て誤検出（Bでは真15・誤13）、ブラウザーの7件（`low-contrast`の1件は両方）が全て真の指摘だった。
- 劣化版：陰性対照2版で新しい指摘は0件。静的の指摘は行番号で位置を持つため、CSSを足した版では原本と同じ指摘が別の行に出る（内容で照合して原本と同じと扱った）。`pushout`・`hierarchy`・`spacing`・`inconsistency`には、客のルールで対応するものは無く（予想どおり）、指摘も出なかった。`pushout`は既存の初期表示の検査だけが検出する。
- fixture：正例13件を全て検出し、負例13件で誤検出0。審美のfixtureは記録だけで、`taste-brand-intended`では意図した書体・紫のグラデーション・kickerに`overused-font`・`ai-color-palette`・`kicker-above-heading`が出た。日本語の全角ダッシュ（`――`、U+2015）の20個には`em-dash-overuse`は出なかった。
- 劣化版の差分の照合と、fixture・ラベルの集計は[harness/label.mjs](harness/label.mjs)で行った。静的の指摘の行番号から要素への対応（`STATIC_LOC`）は、作業者がHTMLの該当行を読んで決めた。

## 静的と描画の差

- 静的エンジンだけの指摘は、生成物でlayoutや`clamp()`・`vw`の解決に依る3ルール（`cramped-padding`・`undersized-ui-text`・`tight-leading`）に集中し、読み方Aでは全てが誤検出だった（`undersized-ui-text`・`tight-leading`の13件は、読み方に依らず描画の実測で閾値を満たさない）。ブラウザーのエンジンは、同じルールを両幅で走らせて報告していない。
- 一方、静的エンジンは全ての`@media`を重ねるため、ダークモードだけのコントラスト不足（`dark-media-pos`）を見つけた。同じ重ね合わせで、十分なコントラストのダークモード（`dark-media-neg`）に誤検出は出なかった。
- ASCで使うなら、静的エンジンの客の指摘は描画で確かめるまで未確認とするのが妥当である（段階0の反例9のとおり）。

## 異常と例外の抜け道（[harness/probes.mjs](harness/probes.mjs)、[results/probes.json](results/probes.json)）

| 入力 | exit | `--json` | SARIF |
| --- | --- | --- | --- |
| 存在しないpath | 1 | `[]` | `executionSuccessful: false` |
| ブラウザーが見つからない（`CHROME_PATH`の誤り） | 1 | `[]` | `false` |
| 終わらないscript（ブラウザー） | 1（30秒のnavigationのtimeout） | `[]` | `false` |
| 存在しないpathと正常なfileの混在 | 1 | 正常なfileの指摘だけ | — |
| 空のfile・不正なbyte列・終わらないscript（静的） | 0 | `[]` | — |

- 段階0の読みどおり、失敗でも`--json`は`[]`を出す。区別できるのはexit codeとSARIFだけである。空・不正なfileは失敗ではなく「指摘なし」になる。
- 例外の抜け道（全て`low-contrast-pos`の写しで再現した）：
  - `<!-- impeccable-disable: ブランドの色 -->`は、rule名が無く理由だけを書いた形でも全ルールを止め、exit 0・`[]`になる（実際に指摘を止めているので、`--report-unused-ignores`で報告されないのは仕様どおり）。
  - 注釈でない表示中の文字（`<p>注：impeccable-disable: 説明文</p>`）でも同じく全ルールが止まる。
  - 綴りを誤ったrule ID（`low-contrst`）は何も止めず、`--report-unused-ignores`でも報告されない。
  - `.impeccable/config.json`の`detector.ignoreRules`は指摘を黙って除き、exit 0、SARIFも`executionSuccessful: true`になる。最初の試行では`ignoreRules`を最上位に置き、黙って無視された（読み取る位置は`detector`か`hook`の下）。
  - configは`--no-config`、inlineの例外は`--no-inline-ignores`で無効にでき、無効にして走らせると指摘が戻る（綴りの誤りは元から止まっていない）。

## 記録と再現

- 公開する記録：[results/summary.json](results/summary.json)（実行の集計・fixtureの結果・劣化版の差分）、[results/labels-generated.json](results/labels-generated.json)（生成物の35件のラベル）、[results/probes.json](results/probes.json)。
- 生の出力（findingsの全文・stderr・描画の画面）はscratchにだけ置いた。`results/summary.json`の`rawSummarySha256`が、手元の集計（`summarize.mjs`の出力）のsha256である。
- 再現：検証済みのbinaryを置いて、次を実行する（`--network none`のcontainer、0 USD）。`H=docs/evidence/1874-impeccable-stage1/harness`とする。

```text
node $H/run.mjs <scratch> <binary>
node $H/summarize.mjs <scratch> <scratch>/summary.json
node $H/label.mjs checks <scratch>
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 2g --cpus 2 \
  --pids-limit 256 --user pwuser --tmpfs /tmp:rw,size=512m --shm-size 1g -e HOME=/tmp/home -e NODE_PATH=/opt/node_modules \
  -v <scratch>/in:/in:ro -v <scratch>/checks.json:/checks.json:ro -v $PWD/$H/verify.mjs:/opt/verify.mjs:ro \
  -v <scratch>/verify-out:/out -w /opt asc-1807-tools:1 node /opt/verify.mjs /checks.json /out
node $H/label.mjs publish <scratch> docs/evidence/1874-impeccable-stage1
node $H/probes.mjs <scratch> <binary> docs/evidence/1874-impeccable-stage1/fixtures
```

`run.mjs`は#1835の`degrade.mjs`を読み込んで使い、写していない。`verify.mjs`はラベルのための描画の実測（要素の計算されたstyle・box・周辺の画面）で、`detect`と同じ隔離の条件で実行した。ラベルの判断そのもの（どの実測値で真・誤としたか）は`label.mjs`の`LABEL`と、`labels-generated.json`の`reason`にある。生の出力が手元に無い第三者は、公開した集計・ラベルと実装の対応までを確かめられる。

## 範囲の外・未確認

- 審美（好）の25件と文・規のルールは、正誤に数えていない（件数だけ`results/summary.json`）。
- 7つの客のルールは、正例が無く未測定である（上の表）。
- ブラウザーのエンジンはlight固定で、ダークモードの描画は検査していない。ui02のページは時計を固定していない（#1835の`fixedNow`は使っていない）。
- 真の指摘の規則は、閾値を満たすかを見るもので、利用者への害の大きさは判定していない。
