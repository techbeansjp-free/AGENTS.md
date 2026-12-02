# #1964 Phase 1の計画（計測の前に固定）

この文書は、fixtureを計測する前にcommitで固定する。固定の後は、反例・期待値・許容差を緩めない。評価器の誤りを直す場合は、直した理由をREADMEに記録し、全件を測り直す（一部だけを測り直して合格を選ばない）。

## 要求の出所

- Issue [#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964) 本文「Phase 5：検証器の反例検証」のE01〜E15と、「Phase 4」のB01〜B06の表。
- ownerの決定（2026-12-02、Issueのcomment「推奨案で進める」）：数理モデルはM1・M2・M5・M7・M9・M10。`asc-1807-tools:1`のChromium 131とimage内の書体。許容差はDOM 0.5 CSS px・画素1 device px・数式1e-6で、反例で確かめてから固定する。Phase 1は0 USD。`--network none`での起動だけを許可。
- Phase 0の記録（[1964-computable-design](../1964-computable-design/README.md)）の「実験計画の案」とM15。PR #2018の是正：DPR 1で画素のmaskの許容差1 device pxではE02を検出できない場合は、値を変えずにownerへ問う。

## 環境

- image `asc-1807-tools:1`（id `sha256:03213dc6…`。`run.mjs`が#1815の`conditions.json`の固定値と照合する）。`--network none`・read-only・`--cap-drop ALL`・非root。依存の導入なし。
- 書体はimage内のもの。`fc-list`の全fileのsha256と、`Noto Sans CJK JP`に解決されるfileを記録する。
- browser：Chromium（ownerの決定の基準）。imageにはFirefoxとWebKitも入っている（計画の前の起動の確認で、Chromium 131.0.6778.33・Firefox 132.0・WebKit 18.2が起動した）。決定は「無ければ省く」なので、3つとも測る。E01〜E15の判定はbrowserごとに出す。
- DPR 1・2、viewportの幅320・1280（高さ400）。各組合せで、新しいbrowser contextで2回描画する（E11）。

## fixture

`make-fixtures.mjs`が`fixtures/*.html`と`cases.json`を作る（38件）。手で設計したピル型ボタン（`div`、`inline-flex`、`border-radius: 9999px`）で、真の変位sが作り方から決まる。sは「アイコンの中心 − 左の弧の中心」（祖先のtransformを除いた局所のCSS px、右が正）。padding-left = M1の目標（r − b − I/2）+ s。

| 区分 | case | s（真の値） | 期待 |
| --- | --- | --- | --- |
| E01 | `e01-b01`〜`e01-b06`（B01〜B06をM1の目標に置く）、`base-b04`（基準のpaddingが目標と同じ） | 0 | 修正しない |
| E02 | `e02-plus1`（B03、padding 13） | +1 | 修正する（+） |
| E03 | `base-b06`（B06の基準padding 8） | −4 | 修正する（−） |
| E04 | `base-b01`・`base-b02`・`base-b03`・`base-b05`（基準padding） | +8・+10・+8・+8 | 修正する（+） |
| E05 | `e05-minus10`（B02、padding 0） | −10 | 修正する（−） |
| E06 | `e06-b07`（非対称の図形、inkのx 6〜22）、`e06-b08`（viewBox 0〜24で描画はx 2〜14） | 箱は0、inkは+2・−4 | 箱の経路は修正しない、inkの経路は修正する |
| E07 | `e07-border-ok`・`-ng`（枠線2px、padding 10・12）、`e07-xf-ok`・`-ng`（同じものを祖先の`translate(10.5px,3px) scale(1.5)`の中に置く） | 0・+2（局所） | 枠線の内側から測る誤り（+2）を検出し、transformで値が1.5倍にならない |
| E08 | `e08-face-error`（読み込めないweb font）、`e08-local-missing`（無いlocalの書体名） | — | 計測条件の不成立（`invalid-font`）。合格にしない |
| E09 | `e09-sub025`（pageの位置24.37px、padding 12.25）、`e09-sub0`（位置24.5px） | +0.25・0 | 修正しない（どの許容差より小さい） |
| E10 | `e10-intended`（design systemが+8の非対称を宣言、実際も+8）、`e10-deviated`（宣言+8、実際+12） | +8・+12、基準は宣言の+8 | 宣言どおりは修正しない、外れは修正する（+4） |
| E11 | 全case | — | 2回の描画のscreenshot（4枚）がbyteで同じで、3経路の値が同じ |
| E12 | `e12-no-pill`（ボタンが無い）、`e12-script-error`（scriptがアイコンを消して例外） | — | `error`。合格にしない。judgeの自己検査：記録の1件の欠け、containerの異常終了、途中で切れた`raw.json` |
| E13 | DPR 2の全ての判定 | — | DPR 2でも値をCSS pxで出し、全てが期待どおり |
| E14 | `e14-dark`（黒地・黄のアイコン）、`e14-gradient`（gradientのピル、+8）、`e14-lowcontrast`（ピルとの差が約28階調のアイコン）、`e14-invisible`（アイコンがピルと同じ色） | 0・+8・0・0 | 色に依らず同じ判定。同じ色ではmaskを作れない（`mask-error`）と判定し、合格にしない |
| E15 | judgeの自己検査 | — | fixture・`cases.json`・`measure.mjs`・`judge.mjs`の1 byteの改変、測ったfixtureとmanifestの不一致を無効にする |

数理モデルの確認（E01〜E15とは別に報告する）：

| model | case | 確かめること |
| --- | --- | --- |
| M1 | E01・baseの12件 | 計測したH・I・枠線からの目標paddingがIssueの値と1e-6で一致。baseでは補正量（−8・−10・−8・0・−8・+4）が一致 |
| M2 | `e06-b07`・`e06-b08` | getBBoxのinkからのpadding（10・16）が1e-6で一致 |
| M5 | `m5-gap12_25`・`m5-gap8_25`（高さ40、30×14の塊、d = 8） | 最短距離（9.557・6.323）がDOMで1e-6、maskで1 device px以内。距離 ≥ dの判定が設計どおり（前者は可、後者は欠け）。矩形の余白 ≥ dの単純な検査は両方を可とする（M5が要る反例） |
| M7 | `m7-b10`（左9999px・右8px、W 200・H 48） | 縮小後の半径（24・0.0192）が1e-6。右上の角の画素が覆われる（被覆率 ≥ 0.9。8pxの角なら覆われない）。左の弧の各行の端が半径24の円と1 device px以内 |
| M9 | 文字のある全case、`m9-shift2`と`m9-shift0` | Canvasの`actualBoundingBox`から予測した文字のinkの上端・下端と、maskのinkの差が1 device px以内か（一致するかは未知なので、結果を報告する）。文字を+2px動かすとinkの中心が2 ± 1 device px動く |
| M10 | `m10-metrics`（100pxの「国」） | 内容の領域のascent・descent（DOM）が、書体fileの`hhea`・`OS/2` typo・winのどの組と0.5 CSS px以内で一致するか。一致した組と`BASE`の仮想ボディからΔ（em、下向きが正）を出す |

## 測る量

`measure.mjs`（container内）は判定をせず、観測だけを出す：pillのDOMの矩形・計算後の角丸・枠線・padding・背景色、アイコンの箱の矩形と`getBBox`（viewBoxの単位）、文字のbaseline・Canvasの`TextMetrics`・書体の有無（Canvasの幅による判定）、`document.fonts`の状態、ChromiumのCDPの実際の書体。screenshotは4枚：pill（アイコンと文字を隠す）・icon（文字を隠す）・text（アイコンを隠す）・none（pillを隠す）。

`judge.mjs`（host）が判定する。アイコンの中心は3つの経路で出す。

- `box`：アイコンの箱（DOM）の中心。
- `inkGeom`：`getBBox`のinkの中心をアイコンの箱に置いたもの（DOM）。
- `inkMask`：「icon」と「pill」のscreenshotの差から、アイコンの色cの被覆率 α = (a − b)/(c − b)（cとbの差が最大のchannel）を画素ごとに求める。αが0.02未満は0とする。cとbの差が16階調未満で画素が変わった所が1つでもあれば`mask-error`。端は、αのある最も外側の列（行）の位置を、その列の最大のαで画素より細かくする（左端 = 列 + 1 − α、右端 = 列 + α）。

左の弧の中心 = pillの左端 + 縮小後（M7）の左上の半径 × 祖先の倍率。倍率 = DOMの矩形の高さ / `offsetHeight`（fixtureの高さは整数）。値は倍率で割って局所のCSS pxにする。

## 判定規則

- 期待する判定：基準（`intendedOffset`、無ければ0）からの真の変位 |s − 基準| が1 CSS px以上なら「修正する」、それ未満なら「修正しない」。期待が`error`・`invalid-font`・`mask-error`のcaseは、その状態で出ることだけを期待とする。
- 評価器の判定：|値 − 基準| > t なら「修正する」（符号つき）、それ以外は「修正しない」。
- 1つの確認の合格：判定が期待と同じで、|値 − s| ≤ t（値の誤差）で、「修正する」では符号が同じ。
- 許容差t：`box`・`inkGeom`は0.5 CSS px（DOM）。`inkMask`は1 device px = 1/DPR CSS px（祖先の倍率で割る）。数式（M1・M2・M5のDOM・M7の半径）は1e-6。
- 記録の失敗・pageの例外・DPRの不一致・要素の欠け・screenshotの欠けは`error`、書体の不成立は`invalid-font`とし、期待がそれでない確認では不合格に数える（測定不能は失敗）。
- E01〜E15のそれぞれを、browserごとに「全ての確認が合格」で期待どおりとする。Phase 1の結果は、manifestの照合（E15）と記録の完全性（E12）が通り、全てのE・全てのbrowserが期待どおりのときだけ`all-expected`とする。同じ`raw.json`から`judge.mjs`を2回実行し、出力のbyteが同じことを確かめる。

## 許容差の扱い（PR #2018の是正どおり）

- DOM 0.5 CSS px：E02（+1）を検出し、E09（+0.25）で修正しないこと、DPR 2（E13）でも同じことを確かめて固定する。
- 画素のmask 1 device px：**DPR 1のE02は、測る前から検出できないと予測する**（+1 CSS px = 1 device px、判定は「差 > t」なので誤差0でも1 > 1は成り立たない。Phase 0のM15）。この予測どおりなら、E02（DPR 1、`inkMask`）は不合格に数え、Phase 1の結果は`not-all-expected`になる。値は変えない。
- E01・E09（2回の描画＝E11、DPR 2＝E13を含む）の`inkMask`の誤差の最大をbrowser・DPRごとにeとして出す。DPR 2で1 device px（0.5 CSS px）が条件（1 − e > t かつ 0.25 + e ≤ t）を満たせば、そのDPRでは決定どおり固定する。
- DPR 1では、測ったeから、条件を満たす候補のtの範囲 [0.25 + e, 1 − e)（CSS px）を出す。もう1つの候補は、DPR 1のE02をDOMの座標（0.5 CSS px）で判定する案である。どちらを採るかはownerへの問いにし、担当は決めない。

## 計画の前に行ったこと（開示）

計画を固定する前に、評価器の仕組みを確かめるため、fixtureでない開発用のpage 3件（H 44・+5、枠線とtransformで+3、M10）を1回測った（`/private/var/tmp`、記録はcommitしない）。そこで次の評価器の誤りを見つけ、計画の固定の前に直した。

- 倍率を`offsetWidth`（整数に丸められる）から出していたので、値が約0.003 px小さくなった → 高さから出す。
- WebKitの`getScreenCTM`はHTMLの祖先のCSS transformを含まず、`inkGeom`が−1.0（正しくは+3）になった → `getBBox`をアイコンの箱に置く方式にした。
- Canvasの文字の高さに祖先の倍率を掛けていなかった → 掛ける。
- 書体の`BASE`に`idtp`が無い → 仮想ボディの上端を`ideo` + 1 emとする（OpenTypeのbaseline tags）。

開発用のpageの値は、計画の判定に使わない。
