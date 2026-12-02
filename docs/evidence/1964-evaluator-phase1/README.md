<!-- evidence-summary: 計算可能なデザイン品質のPhase 1（モデルを使わない評価器の反例検証、0 USD）。DOMの経路（許容差0.5 CSS px）はE01〜E15を3つのbrowser・DPR 1と2で全て期待どおりに判定した。画素のmaskの経路は、DPR 1のE02（+1px）を許容差1 device pxで検出できず（事前の予測どおり）、Chromium DPR 2のE09（DOMで+0.25pxのsubpixel配置）を修正ありと判定したため、結果はnot-all-expected。screenshotでは、アイコン（inline SVG）は3つのbrowserとも整数のCSS pxへ寄って描かれ、ピルの背景は寄り方がbrowserとDPRで違い、描画上の変位がDOMと最大約0.74px違った。maskの許容差とE09の真の値の定義はownerへの問い。M1・M2・M5・M7・M10は実際の描画と一致、M9はCanvasの予測がmaskのinkと1 device pxを超えてずれる場合があった -->
# 計算可能なデザイン品質のPhase 1：評価器の反例検証（#1964）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・imageに対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。範囲はownerの決定（2026-12-02、Issueのcomment「推奨案で進める」）のPhase 1だけである。モデルは呼んでいない（0 USD）。依存の導入・外部通信はしていない。配布物（`skills/`・`src/`等）と共有のfile（`docs/evidence/README.md`・`shared-harness/`）は変えていない。

記述の区別：**確認済み**＝この作業の計測・コマンドで確かめた事実。**推論**＝確認済みの事実から導いた判断。**未確認**＝確かめていない事項。

## 結論

1. **DOMの座標で判定する経路（`box`・`inkGeom`、許容差0.5 CSS px）は、E01〜E15の全ての反例を、Chromium・Firefox・WebKitのDPR 1と2で期待どおりに判定した**（確認済み。3回目の計測、912記録）。0・+1・−4・+8・+10・−10 pxの変位を符号つきで当て、枠線・transform（1.5倍）・意図的な非対称・色の変更で誤らず、書体の未読込み（E08）・異常なpage（E12）・改変（E15）を合格にしなかった。
2. **画素のmaskで判定する経路（`inkMask`、許容差1 device px）は、2種類の反例で期待と違った。Phase 1の結果は計画の規則で`not-all-expected`である**（確認済み）。
   - **DPR 1のE02（+1px）**：3つのbrowserとも「修正しない」と判定した（値0.926〜0.973 px ≤ 許容差1 px）。計画で事前に予測した失敗である（Phase 0のM15：1 > 1は成り立たない）。
   - **ChromiumのDPR 2のE09**（`e09-sub025`：pageの位置24.37px、DOMの変位+0.25px）：maskは+0.987pxと測り「修正する」と判定した。
3. **E09の値は、描画とDOMの差を表している**（screenshotの列の値で確認済み。寄せの規則は推論）。pageの位置が画素の途中にあるcase（`e09-*`）を、screenshotから直接測った（下の「E09の描画」）。
   - アイコン（inline SVG）のinkは、3つのbrowser・DPR 1と2の全てで、DOMの箱の位置から整数のCSS pxへ寄って描かれた（+0.375〜+0.5px）。
   - ピルの背景の寄り方は、browserとDPRで違った。DPR 1は3つとも整数のCSS pxへ寄った。DPR 2では、Chromiumは整数のCSS pxへ、FirefoxとWebKitはdevice px（0.5 CSS px）へ寄った。
   - そのため、DOMで+0.25の`e09-sub025`は、描画ではDPR 1で約+1px（`e02-plus1`と同じ値）、DPR 2ではChromiumで約+1px、Firefox・WebKitで約+0.5pxになった。DOMで0の`e09-sub0`も、Firefox・WebKitのDPR 2では描画で約+0.5pxになった。
   - 整数の位置のcase（E01）では、maskの誤差は最大0.074px（DPR 1）・0.029px（DPR 2）だった。計画の「真の値s＝作り方で決まるDOMの変位」は、位置が整数でない場合の描画では成り立たない。
4. **許容差**：DOMの0.5 CSS pxは反例で確かめられたので固定する。数式の1e-6も固定する（M1・M2・M5・M7で一致）。画素のmaskの1 device pxは、計画の固定の条件（DPR 2で 1 − e > t かつ 0.25 + e ≤ t）をどのbrowserも満たさず、DPR 1の候補の範囲 [0.25 + e, 1 − e) も空になった（下の「許容差」）。決定の値は変えず、**ownerへの問い**にする（末尾）。
5. 数理モデル（E01〜E15とは別）：M1・M2・M5・M7・M10は、3つのbrowserの実際の描画で式どおりだった。M9は、文字を2px動かしたときのinkの移動は一致した。一方、Canvasの`actualBoundingBox`から予測した文字の上下端は、maskで測ったinkと、DPR 2ではChromium・WebKitの全てのcaseで1 device px（0.5 CSS px）を超えてずれた（最大0.71 CSS px）。DPR 1でも、ChromiumとFirefoxのtransform（1.5倍）のcase（各8件）で1 device pxを超えた。M10では、3つのbrowserともNoto Sans CJK JPの内容の領域に`hhea`（`win`と同じ値）を使い、Δ = +0.055 em（16pxで0.88px下）だった。

## 固定点

| 対象 | 値 |
| --- | --- |
| ASC | base `main` `1450e8017399292a3431410d753ebd2a6d88c964`（PR #2018のmerge）。計測時点の最新release `v0.5.222`（2026-12-02T02:24:08Z、target `e5066e51`。baseはその祖先）。この作業は配布物を測っていないので、結論はreleaseの版に依らない |
| 計画の固定 | `84453dc05eaa52770aff55fb3cbc2fa7750410d7`（[plan.md](plan.md)・`cases.json`・fixture 38件・評価器・`manifest.json`） |
| 評価器の是正 | `f035e190fc0d49deb9d363222ef23824697ca903`（maskの基準を描画したピルの端にする）、`012a7cf0162644eab8bc8661991e5a8b1eb962d6`（独立レビューの指摘の是正）。下の「計測の経過と評価器の是正」 |
| image | `asc-1807-tools:1`、`sha256:03213dc6d4b230f35252f8077c5a5407d1d7c40cec2fb81d5e971103b750fcb8`（#1815の`conditions.json`の固定値と`run.mjs`が照合）。Node v22.12.0、playwright-core（image内） |
| browser | Chromium 131.0.6778.33、Firefox 132.0、WebKit 18.2（いずれもimage内。ownerの決定「無ければ省く」に対し、あったので3つとも測った） |
| 書体 | 要求の書体`Noto Sans CJK JP`は`/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc`（index 0、sha256 `b76b0433203017ca80401b2ee0dd69350349871c4b19d504c34dbdd80541690a`）に解決された。image内の`fc-list`の全70 fileのsha256は[results/fonts.sha256](results/fonts.sha256)（file自体のsha256 `820bc205…bfadd662`、3回の計測で同じ） |
| 実行の制限 | `--network none`・`--read-only`・`--cap-drop ALL`・`no-new-privileges`・非root（`pwuser`）・memory 3g・cpus 2。fixtureと評価器はread-onlyでmount |
| 計測（採用） | 3回目：2026-12-02T03:01:04Z〜03:11:49Z（UTC）、container 656秒、912記録（3 browser × DPR 2 × 幅2 × 38 case × 描画2）。`raw.json`のsha256 `aa67d6cc61dfea687a5eca3fb8750d4aa8eeacb52858adf129852a1e9f0a68ef`。containerで実行した`measure.mjs`・`run.mjs`のsha256が`manifest.json`と一致（E15の照合） |
| 判定 | `node judge.mjs <raw-dir> --write`を2回実行し、[results/verdicts.json](results/verdicts.json)のsha256がともに`d2e096c34bbcc350a3068a72dd05b4c454ff9e0f783fe8a88f80aa3f3dfeb089`（同じ生データから同じ判定）。確認の一覧（`checks.json`、sha256 `72a733c5…8172b6d1`）と生データ・screenshotはcommitしない（評価記録の規則）。READMEの補助の値（E01だけのe、E09の値、数理モデルの値の範囲）は`verdicts.json`の`maskErrorByGroup`・`e09Values`・`modelStats`にある |
| Host・モデル | Claude Code 2.1.323（担当Agentは`claude-opus-5-5`）。評価そのものにモデルを使っていない |

## 方法

[plan.md](plan.md)に、反例・期待値・許容差・判定規則を、計測の前に固定した（`84453dc05`）。要点は次のとおり。

- fixture：[make-fixtures.mjs](make-fixtures.mjs)が作る手で設計したピル型ボタン38件（[fixtures/](fixtures/)、期待値は[cases.json](cases.json)）。真の変位sは、padding-left = M1の目標 + s の作り方で決まる。
- 観測：[measure.mjs](measure.mjs)をcontainerで実行する（[run.mjs](run.mjs)）。DOMの矩形・計算後の角丸・`getBBox`・Canvasの`TextMetrics`・`document.fonts`・ChromiumのCDPの実際の書体と、要素を隠した4枚のscreenshot。
- 判定：[judge.mjs](judge.mjs)。アイコンの中心を3つの経路（`box`：DOMの箱、`inkGeom`：`getBBox`のink、`inkMask`：screenshotの差の被覆率による画素より細かいinkの端）で出し、許容差で「修正する／しない」を判定し、期待と比べる。
- 再利用（写していない）：PNGの復号は#1891の`shared-harness/svg-check.mjs`の`decodePng`、imageとその固定値は#1835の`run-layer1.mjs`の`IMAGE`・`IMAGE_ID`をimportした。containerの制限は#1835の層1・#1903と同じ。#1903の`measure.mjs`は文字の行の測定で、ピルの幾何を測らないので使わなかった。新しい測定は、shared-harnessへ足すと共通の試験（`harness.test.mjs`の固定moduleの一覧）と`README.md`を変えることになるため、このdirectoryに置いた。Phase 2で使う場合に移すかを決める（推論）。
- 改変の検出（E15）：`manifest.json`に、評価器・fixture・期待値・計画と、再利用したfileのsha256を持つ。`judge.mjs`は、判定の時点のfileと、containerで実行した`measure.mjs`・`run.mjs`（`raw.json`に記録）の両方を照合し、通らなければ`invalid`にする。

## 計測の経過と評価器の是正

計画の規則「評価器を直したら全件を測り直す」に従い、3回測った。期待値・許容差・判定規則は、計画の固定の後に変えていない（`plan.md`は`84453dc05`のまま）。

| 回 | 評価器 | 結果 |
| --- | --- | --- |
| 1回目 | `84453dc05`（固定した評価器） | [results/run1-verdicts.json](results/run1-verdicts.json)（`raw.json`のsha256 `0b1ef441…291c7a`、2回判定してsha256 `8bb3a611…124e0`で一致）。E02は各20/24、E09は各44/48、E05はWebKitが21/24（1記録の失敗） |
| 2回目 | `f035e190f`（maskの基準を変更） | E09はChromium 44/48、Firefox・WebKit 48/48。他は3回目と同じ |
| 3回目 | `012a7cf01`（レビューの是正） | 採用。値は2回目と全て同じ（確認と数理モデルの値・判定を突き合わせて差0件） |

**1回目→2回目の是正（`f035e190f`）と、それが判定に与えた影響。** 1回目のmaskの経路は、アイコンのinkを画素で、弧の中心をDOMで測っていた。描画の寄せを含む値と含まない値を引いていたので、異なる座標系の混在と判断し、弧の中心もscreenshotのピルの端（縦の中央の2行、被覆率で画素より細かく）から求めるようにした。これは測る量を「DOMの弧に対する描画したink」から「描画した弧に対する描画したink」へ変える変更でもある（Phase 0のM15が挙げた「基準もmaskから測る」取り方）。期待値の真の値はDOMの変位のままなので、この変更で判定は両方向に動いた。下の表の1回目の値のうち、DPR 1の値と`e09-sub0`の値は、1回目の判定の確認の一覧（`checks.json`、commitしない）から取った。`run1-verdicts.json`には否の記録（DPR 2の`e09-sub025`）とeだけがある。

| E09の`inkMask`の値（CSS px） | Chromium DPR 1 | Chromium DPR 2 | Firefox DPR 1 | Firefox DPR 2 | WebKit DPR 1 | WebKit DPR 2 |
| --- | --- | --- | --- | --- | --- | --- |
| `e09-sub025`（s = 0.25）1回目 | 0.625 | 0.641（否） | 0.633 | 0.633（否） | 0.625 | 0.641（否） |
| `e09-sub025` 2・3回目 | 0.926 | 0.987（否） | 0.973 | 0.487 | 0.926 | 0.487 |
| `e09-sub0`（s = 0）1回目 | 0.484 | 0.500 | 0.500 | 0.500 | 0.484 | 0.500 |
| `e09-sub0` 2・3回目 | −0.074 | −0.013 | −0.027 | 0.487 | −0.074 | 0.487 |
| 計画のe（E01とE09の最大）1回目 | 0.484 | 0.500 | 0.500 | 0.500 | 0.484 | 0.500 |
| 計画のe 2・3回目 | 0.676 | 0.737 | 0.723 | 0.487 | 0.676 | 0.487 |

- ChromiumのDPR 1・2と、Firefox・WebKitのDPR 1では、`e09-sub025`の値は真の値0.25から離れた。ChromiumのDPR 2は否のままである。
- **Firefox・WebKitのDPR 2では、`e09-sub025`は否から合格に変わった**（E09は44/48→48/48、E13も同じ4件が合格に変わった）。その合格は 0.487 ≤ 0.5 の判定で、許容差との差は0.013pxしかない。同じDPRの`e09-sub0`（s = 0）も0.487で、許容差との差は同じ0.013pxである。
- したがって、この是正は合格へ寄せる調整として行ったものではないが、結果として一部は合格へ変わり、その余裕は小さい。どちらの量（DOMの弧に対するか、描画した弧に対するか）で判定するかは、ownerへの問いの案2の「E09の真の値の定義」と同じ問題である。

**2回目→3回目の是正（`012a7cf01`、独立レビューの指摘）。**

- E11は、1回目のWebKitの`e05-minus10`（DPR 2・幅320）で描画1回目の記録が失敗したcellを、確認として作らずに落としていた（143/143と数えた）。計画の「測定不能は失敗」に反するので、pillが無い設計のcase以外で片方の描画が欠けたcellを不合格に数えるよう直した。直した評価器で1回目を数え直すと、E11のWebKitは143/144になる（1回目の公式の記録は`run1-verdicts.json`のまま変えていない）。
- containerで実行した評価器のsha256を`raw.json`に入れて照合する（E15）。途中で切れた`raw.json`の自己検査を、`judge.mjs`の読み込みの関数（`readRaw`）に通す（E12）。READMEの補助の値を`verdicts.json`に出す。M9の比較の名前をmaskのinkに直す。
- `measure.mjs`が変わったので、全件を測り直した（3回目）。

1回目のWebKitの記録の失敗（`browserContext.newPage: Target page, context or browser has been closed`）は、2回目・3回目では起きなかった。再試行の仕組みは足していない。

## 結果：E01〜E15（3回目、確認の合格数／確認の数）

| E | 反例 | Chromium | Firefox | WebKit | 判定 |
| --- | --- | --- | --- | --- | --- |
| E01 | 既知の0px | 168/168 | 168/168 | 168/168 | 期待どおり |
| E02 | +1px | 20/24 | 20/24 | 20/24 | **否**：DPR 1の`inkMask`（各4件）。値0.926〜0.973で、許容差1 pxを超えない（事前の予測どおり） |
| E03 | −4px | 24/24 | 24/24 | 24/24 | 期待どおり |
| E04 | +8・+10px | 96/96 | 96/96 | 96/96 | 期待どおり |
| E05 | −10px | 24/24 | 24/24 | 24/24 | 期待どおり（1回目のWebKitは1記録の失敗で21/24） |
| E06 | 非対称SVG | 48/48 | 48/48 | 48/48 | 期待どおり（箱は0、inkは+2・−4を3経路で区別） |
| E07 | 枠線・transform | 96/96 | 96/96 | 96/96 | 期待どおり（枠線の内側から測る誤り+2を検出、1.5倍のtransformでも局所の値） |
| E08 | font fallback | 16/16 | 16/16 | 16/16 | 期待どおり（両caseとも`invalid-font`） |
| E09 | subpixel | 44/48 | 48/48 | 48/48 | **否**（Chromium）：DPR 2の`e09-sub025`の`inkMask`（4件）。値+0.987で「修正する」。Firefox・WebKitのDPR 2の合格は許容差との差0.013px |
| E10 | 意図的な非対称 | 48/48 | 48/48 | 48/48 | 期待どおり（宣言どおりは修正せず、外れの+4は修正） |
| E11 | 同一の描画 | 144/144 | 144/144 | 144/144 | 期待どおり（2回の描画のscreenshot 4枚がbyteで同じ、値も同じ） |
| E12 | 異常終了・欠測 | 19/19 | 19/19 | 19/19 | 期待どおり（2つの異常なpageが`error`、自己検査3件） |
| E13 | 高DPR | 384/388 | 388/388 | 388/388 | **否**（Chromium）：E09の4件がDPR 2の判定として重ねて数えられる。DPR 2の他の判定は全て期待どおり |
| E14 | 色・背景 | 96/96 | 96/96 | 96/96 | 期待どおり（黒地・gradient・低コントラスト。同じ色は`mask-error`で合格にしない） |
| E15 | 評価器・fixtureの改変 | 5/5 | 5/5 | 5/5 | 期待どおり（自己検査5件。browserに依らないので同じ5件を各列に数える） |

経路ごと：DOMの`box`・`inkGeom`は全case・全browser・両DPRで期待どおりだった。期待と違ったのは`inkMask`の上の8種類（browser・DPR・case）だけである。

## E09の描画

3回目の生データのscreenshotから、ピルの背景の左端（縦の中央の2行）とアイコンのinkの左右端を、被覆率で画素より細かく測った。`judge.mjs`の`pillLeftMask`・`coverage`・`extent`を呼ぶscratchのscript（commitしない）で、幅320・描画1回目の記録に当てた。2回目の生データに当てた出力とbyteで同じだった。単位はCSS px。ピルの「寄り」は描画の左端 − DOMの左端、アイコンの寄りはinkの**中心** − DOMの箱の中心である（左端どうしの差ではない）。

| case | browser | DPR | ピルのDOMの左端 | 描画の左端（寄り） | アイコンのinkの左端（描画） | アイコンのinkの中心の寄り |
| --- | --- | --- | --- | --- | --- | --- |
| `e01-b03` | 3つとも | 1・2 | 24 | 24.01〜24.06（+0.01〜+0.06） | 40.02〜40.06 | −0.016〜0 |
| `e09-sub025` | Chromium・WebKit | 1 | 24.359 | 24.058（−0.30） | 41.063 | +0.375 |
| `e09-sub025` | Firefox | 1 | 24.367 | 24.027（−0.34） | 41.063 | +0.383 |
| `e09-sub025` | Chromium | 2 | 24.359 | 24.013（−0.35） | 41.016 | +0.391 |
| `e09-sub025` | Firefox・WebKit | 2 | 24.36〜24.37 | 24.513（+0.15） | 41.016〜41.031 | +0.38〜+0.39 |
| `e09-sub0` | 3つとも | 1 | 24.5 | 25.03〜25.06（+0.53〜+0.56） | 41.063 | +0.48〜+0.50 |
| `e09-sub0` | Chromium | 2 | 24.5 | 25.013（+0.51） | 41.016 | +0.500 |
| `e09-sub0` | Firefox・WebKit | 2 | 24.5 | 24.513（+0.01） | 41.016〜41.031 | +0.500 |

- アイコンのinkの左端は、DOMの箱（36.5〜36.62）から、全てのbrowser・DPRで整数のCSS px（37 + 4 = 41）の位置に描かれた。DPR 2の0.5px刻みでも半分へは寄らなかった。
- ピルの背景は、DPR 1では整数のCSS pxへ寄った。DPR 2では、Chromiumは整数のCSS pxへ、FirefoxとWebKitは0.5px（device px）へ寄った。
- 整数の位置（`e01-b03`）での端の推定の偏りは+0.06px以下で、上の寄り（0.3〜0.56px）より1桁小さい。そのため、E09の値は推定の誤差ではなく描画の寄せの差と判断した（推論）。寄せの規則（どの要素の単位で、どちらへ丸めるか）は、この2つのcaseの値から読んだだけで、仕様や実装では確かめていない（未確認）。

## 許容差

`inkMask`の誤差（|値 − s|、CSS px）の最大（3回目）：

| browser | DPR | E01（整数の位置） | E09（subpixelの位置） | 計画のe（E01とE09の最大） |
| --- | --- | --- | --- | --- |
| Chromium | 1 | 0.074 | 0.676 | 0.676 |
| Chromium | 2 | 0.029 | 0.737 | 0.737 |
| Firefox | 1 | 0.058 | 0.723 | 0.723 |
| Firefox | 2 | 0.029 | 0.487 | 0.487 |
| WebKit | 1 | 0.074 | 0.676 | 0.676 |
| WebKit | 2 | 0.029 | 0.487 | 0.487 |

- **DOM 0.5 CSS px**：E02（+1）を全て検出し、E09（+0.25）を全て修正しないと判定し、DPR 2でも同じだった。DOMの値の誤差は0（局所の値で+0.25・0・+1が正確に出た）。**固定する。**
- **数式1e-6**：M1（Issueの目標6件と補正量6件）・M2・M5（DOM）・M7の半径が一致した。**固定する。**
- **画素のmask 1 device px**：計画の固定の条件（1 − e > t かつ 0.25 + e ≤ t）は、DPR 2の全browserで成り立たない（t = 0.5に対し 0.25 + e = 0.74〜0.99）。DPR 1の候補の範囲 [0.25 + e, 1 − e) は全browserで空である（例：Chromium [0.926, 0.324)）。**固定しない。値も変えない。** 整数の位置（E01）だけでeを取ると、範囲はDPR 1で [0.324, 0.926)（Chromium・WebKit）・[0.308, 0.942)（Firefox）になる。ただし、これはsubpixelの位置を除いた計画外の取り方であり、採るかはownerが決める。

## 結果：数理モデル（3回目）

| model | 結果 | 値 |
| --- | --- | --- |
| M1 | 一致（各browser 144/144） | 目標paddingがIssueの値（8・10・12・16・16・12）と、補正量がIssueの表（−8・−10・−8・0・−8・+4）と1e-6で一致 |
| M2 | 一致（16/16） | `getBBox`のinkからのpaddingが10（B07）・16（B08） |
| M5 | 一致（48/48） | 最短距離9.5567・6.3229（DOMとmaskが同じ値）。距離 ≥ 8の判定は、余白12.25で可、8.25で欠け。矩形の余白 ≥ 8の単純な検査は両方を可とした（8.25 ≥ 8）。M5が要る反例を実際の描画で確かめた |
| M7 | 一致（24/24） | 縮小後の半径24・0.019202。右上の角の画素の被覆率1（8pxの角ではない）。左の弧の各行の端と半径24の円の差は最大0.22 device px |
| M9 | 一部不一致 | 文字を+2px動かしたinkの中心の移動は全て2.000（24/24）。Canvasの`actualBoundingBox`による上下端の予測とmaskのinkの差が1 device px以内だったのは、DPR 1でChromium・Firefox各116/124（外れはtransformの8件）・WebKit 124/124、DPR 2でChromium 0/124・WebKit 0/124・Firefox 116/124（最大0.71 CSS px）。Canvasの値は整数に近い値で出た（推論：丸めた値を返す） |
| M10 | 一致（各8/8） | 内容の領域はascent 1.16 em・descent 0.29 em（100pxで116px・29px）で、`hhea`（1160・288）と`OS/2` win（同じ値）に一致し、typo（880・120）ではない。仮想ボディは`BASE`の`hani`の`ideo` −120（`idtp`は無いので上端は`ideo` + 1 em = 880）。Δ = (1.16 − 0.29)/2 − (0.88 − 0.12)/2 = +0.055 em（16pxで0.88px下）。3つのbrowserで同じ |

M10の値は、Phase 0が「仮の値」として使った組（1.16・0.288・0.88・0.12）とほぼ同じだった（Phase 0はどの書体からも読んでいないと記録）。Δが字面のずれそのものでないことは、Phase 0の記録のとおりである（字形・ICFは測っていない）。

M5のmaskの距離は、maskで測った塊の端をDOMのピルの矩形に重ねて求めている（ピルの端はmaskで測っていない）。M5のfixtureは整数の位置なので結果は変わらないが、subpixelの位置ではE09と同じ座標系の混在が起き得る（独立レビューのLow。Phase 2で生成物に当てる前に直す）。

## 未確認

- E09で見た描画の寄せの規則そのもの（どの要素の単位で、どちらへ丸めるか）。値から読んだだけで、仕様・実装では確かめていない。
- DPR 3、幅768、200%の文字拡大、RTL、dark mode等、Issueの環境の候補のうち計画に入れなかった条件。
- B11〜B15・B17・B18・B20のfixture（計画の範囲外）。
- M5を実際の文字の字形（矩形の近似でない）に当てた場合。M9のCanvasの丸めの原因。
- Firefox・WebKitでの実際の書体（CDPはChromiumだけ。2つのbrowserはCanvasの幅による書体の有無の判定だけ）。
- Phase 2で生成物に当てたときの評価器の挙動（生成物はfixtureと違い、位置が整数とは限らない）。

## 見直しの条件

次のどれかに当たれば、この記録の結論を使う前に測り直す。

- imageが変わった（Chromium・Firefox・WebKitの版、書体のfile。`results/fonts.sha256`と照合する）。
- 評価器・fixture・期待値が変わった（`manifest.json`の照合が通らない）。
- ownerがmaskの許容差やE09の真の値の定義を決めた（下の問い）。決まった定義で`judge.mjs`を直し、全件を測り直す。
- Host・モデルの変更はこの記録の結論に影響しない（モデルを使っていない）。

## 独立レビュー

1回目：`host-session claude`（`--model opus`、`--restricted --tools Read,Glob,Grep`、`--diff-base 1450e8017`）。対象HEAD `b88d86411c811dd009b063bc2d5797a23637eb77`、差分のsha256 `32a6c983…b0b4aa0c2`（206,101 byte）。1.80 USD、約3.8分。判定は要是正（High 0、Medium 3、Low 5）。

| 指摘 | 重要度 | 是正 |
| --- | --- | --- |
| 評価器の是正（`f035e190f`）の説明が値と合わない。Firefox・WebKitのDPR 2では合格へ変わり、その余裕が0.013pxであることを書いていない | Medium | 1回目と2・3回目のE09の値とeを並べ、合格へ変わった所と余裕を書いた。測る量の変更であることと、ownerへの問いの案2とのつながりを書いた（「計測の経過と評価器の是正」） |
| E11で、描画1回目が測れなかったcellを数えずに落とす | Medium | 片方の描画が欠けたcellを不合格に数えるよう直し（`012a7cf01`）、1回目の数え直しの値（WebKit 143/144）を書いた。全件を測り直した |
| E09の原因の説明が値と合わない（Firefox・WebKitのDPR 2の`e09-sub0`、browserの帰属） | Medium | screenshotからピルとアイコンの端を直接測った表を足し、寄り方をbrowser・DPRごとに書き直した。寄せの規則は未確認に置いた |
| M9の比較対象の名前、要約の範囲 | Low | maskのinkに直し、DPR 1のtransformの外れも書いた |
| 版・Host・見直しの条件の不足 | Low | 固定点と「見直しの条件」に足した |
| containerで実行した評価器のsha256を照合しない。切れた`raw.json`の自己検査が`judge.mjs`を通らない | Low | `raw.json`に評価器のsha256を入れて照合し、自己検査を`readRaw`に通した |
| M5のmaskの距離に座標系の混在が残る | Low | 結果に影響しない（整数の位置）ので直さず、上の「結果：数理モデル」に制約として書いた |
| READMEの補助の値がcommitした記録から照合できない | Low | `verdicts.json`に`maskErrorByGroup`・`e09Values`・`modelStats`を出した |

2回目（是正の差分に限った再確認）：同じ制限、`--diff-base b88d86411`、対象HEAD `50cbabd0a233e4dd7bcca62207e9e155fb7ead64`、差分のsha256 `e1dfe470…1de0fc2`（67,499 byte）。0.80 USD、約1.6分。判定は**合格**（Medium 3件・Low 5件とも解消、High・Mediumの新しい指摘なし）。

是正を求めないLowの記録が5件添えられた。E09の表の出どころ（scratchのscriptの当て先）、アイコンの寄りの列の基準（中心）、1回目のDPR 1の値の出どころの3件は、この節の前の文で直した。残りの2件（`raw.evaluator`が食い違う場合の自己検査が無い。`judge.mjs`の`maskError`の説明のコメントが`readRaw`の上に残る）は、`judge.mjs`を変えると`manifest.json`の照合のために全件の測り直しが要るので直していない。照合の処理そのもの（`integrity`）はあり、3回目で通った。

## 所要時間

2026-12-02 11:04 JST開始。計測はcontainerで1回目916秒・2回目829秒・3回目656秒。

## ownerへの問い

**問い：画素のmaskの許容差と、subpixelの位置での真の値の扱いをどうするか。** 決定の値（画素1 device px）は変えずに記録した。次の3案から選んでほしい。

1. **推奨：位置の判定はDOMの座標（0.5 CSS px）だけで行い、画素のmaskは判定に使わず観測として報告する。** 理由：DOMの経路は全ての反例で期待どおりだった。maskは描画上の変位を測るが、描画はピルとアイコンを別々に、browserとDPRで違う単位へ寄せるので、subpixelの位置では作り方の値と最大約0.74px違う（E09）。その差はCSSの値の側からは予測しにくい（推論）。E06（box中心とink中心の区別）は`inkGeom`（`getBBox`）で判定できた。描画上の1pxのずれを見たい場合は、maskの値をDOMの値と並べて報告する。
2. maskでも判定し、許容差をDPR 1で約0.5 CSS px（整数の位置のeで取った範囲 [0.32, 0.93) の中）、DPR 2で0.5 CSS pxのままとし、E09の真の値を「描画上の変位」と定義し直す（fixtureのsubpixelのcaseの期待を描画の値にする）。計画の期待値の変更になるので、ownerの決定が要る。この案では、maskの基準を描画したピルの端に取る（`f035e190f`の取り方）か、DOMの弧に取る（1回目の取り方）かも決める必要がある。なお、現在の取り方では、Firefox・WebKitのDPR 2の`e09-*`は描画上+0.487pxで、t = 0.5との差は0.013pxしかない。
3. DPR 1のE02だけをDOMの座標（0.5 CSS px）で判定し、他はmaskの1 device pxのまま（PR #2018で挙げた案）。ただし、ChromiumのDPR 2のE09（描画上+0.99px）は「修正する」と判定され続ける。

どれを選んでも、Phase 2（Aだけの基線、有料）の欠陥の定義「アイコンの中心と半円の中心のx方向の差 > 許容差」が使う経路と許容差は、この回答で決まる。

## ownerの回答（2026-12-02、進行役が追記）

上の問いにownerは1.（位置の判定はDOMの座標0.5 CSS pxだけで行い、画素のmaskは判定に使わず観測値として報告する）と回答した（https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7333749027）。この記録の判定・計画・許容差の値は変えていない。
