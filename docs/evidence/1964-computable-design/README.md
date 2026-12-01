# 計算可能なデザイン品質のPhase 0：現行ASCの棚卸し・一次資料・ピル型ボタンの導出・実験計画の案（#1964）

開発時の調査資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・取得日時に対する記録で、現行仕様の正本ではない。

Issue：[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)。範囲は、Issue本文「依存と未決」が最初の作業とするPhase 0だけである。次を行った。

- 現行ASCの棚卸し
- 一次資料の調査
- ピル型ボタンの独立した数式の導出と検算
- 既存の評価資産を再利用できるかの確認
- 固定fixtureと評価器を使う実験計画の案（採否規則・予算・権限の推奨案）

次は行っていない。

- モデルの呼出し・有料の実行
- ブラウザー・containerの起動、描画の測定
- 依存の導入
- 外部への送信・書込み（公開の頁を読むGETだけ）
- 配布物（`skills/`・`src/`等）の変更
- 既存決裁・Project順序の変更、Issueの起票

記述の区別：**確認済み**＝この作業でコマンド・原文で確かめた事実（所在を付ける）。**推論**＝確認済みの事実から導いた判断・見込み。**未確認**＝確かめていない事項。表の「Phase 0の位置付け」は整理であり、採否の決定ではない。

## 結論（Phase 0）

1. **現行ASCは、デザインの値を「決めて検査する」契約を持つが、値を数理モデルで算出する知識も、描画を幾何学的に測る道具も配布していない**（確認済み）。
   - 配布物の該当は`project-foundation`の`contracts-and-ui.md`だけである。tokenの正本・値の直書きの検査、contrast・reduced motion・長文・overflowの確認、日本語の書体・14px以上・1行45字以内（#1933で採用）がこれに当たる。
   - 光学的な整列・角丸と余白・字面・重心・色空間・数量の表現の数理は、`skills/`を語で探した範囲に無い（下の「方法」）。
   - 一方、評価専用の資産（配布しない）には、描画した値を測る道具がそろっている。Chromium 131のcontainer、#1903の`measure.mjs`、#1835の層1、shared-harnessのSVGの検査がこれに当たる。Phase 1の評価器は、これらを写さずに組める見込みである（推論）。
2. **ピル型ボタンの数式は、Issueの数値を含め、独立した導出と別経路の検算で一致した**（確認済み。[derive-check.mjs](derive-check.mjs)、51件中51件一致）。導出から、Issueの案に無い次の3点が分かった。
   - **CSSの角丸の縮小は全角に同じ倍率で掛かる**（css-backgrounds-3 §4.5）。左を`9999px`、右を`8px`にすると、高さ48pxで右の角は約0.019pxになる（M7）。左右で異なる角丸（B10）では、指定値から半径を推定できない。
   - **文字の欠けの判定には、面積の平均（M3）よりも、文字の帯に限った平均（M4）と最短距離（M5）が要る。** 高さ40px・帯の半分の高さ7px・余白8pxでは、M5の必要な余白は10.25pxである（矩形なら8px）。帯が`r − d`を超えると、どの余白でも満たせない（M5の定義域）。
   - **半円の面積重心（M6）は配置の目標にならない。** 高さ48px・アイコン24pxで重心に合わせると、左の余白は1.81pxになる。重心は反例として扱う。
3. **「日本語の字面が上（または下）にずれる」は、書体の性質ではなく、指標の組合せから生じる**（推論。根拠は確認済み）。
   - OpenTypeは、ICF（平均字面）を仮想ボディ（ideographic em-box）の中央に置くことを強く推奨する。Kozuka Minchoの例では、どちらの中心も380 unitである。
   - CSSは行の中で、ascent・descent（`hhea`または`OS/2`）で内容の領域を作る（css-inline-3）。
   - そのため、ずれの量は Δ = (A_f − D_f)/2 − (A_e − D_e)/2（em単位、下向きを正）で決まる（M10）。A_f・D_fはCSSが内容の領域に使うascent・descent、A_e・D_eは仮想ボディの上端・下端である。
   - 符号と大きさは書体の指標で決まる。特定の書体の値は測っていない（未確認）。
   - Issueの禁止「日本語の字面が必ず上にずれると断定すること」と整合する。
4. **既存の決裁との重複は小さい。** 次の3つは既存の評価が扱っておらず、#1964の固有の範囲である（推論。下の「関連Issueと責務の境界」）。
   - 幾何学的な配置（中心・角丸と余白）
   - 文字の縦の中心
   - 数量の表現の数理
   - #1903・#1933（書体・大きさ・1行の文字数）、#1874（`cramped-padding`等の検出器）、#1876（動きのreference）の決裁には触れない。
5. **次の段は、モデルを使わない評価器の検証（Phase 1、0 USD）を推奨する。** 有料の生成は、評価器が反例fixtureで妥当と確かめられた後に、現行ASC（A）だけの基線から始める。
   - 理由は次のとおり。#1903・#1933は、生成の前に評価器を合成fixtureで確かめ、その後の比較で結論に至った。#1876・#1880・#1888・#1891・#1976は、K（知識の追加）の比較で不採用になった。また、Aがピル型ボタンで本当に誤るかは、ASCの記録に無い（確認済み：下の「方法」の`docs/evidence`・`v05/evaluation`の検索で、該当する測定の記録は0件）。
   - 発端の投稿（8〜10pxのずれ）は取得できない（URLが無い）。観測の報告として扱う。
6. 未決事項（ownerの判断）は確定しない。推奨案付きの問いを1つにまとめた（末尾の「ownerへの問い」）。

## 固定点

| 対象 | 値 |
| --- | --- |
| ASC | `main` `c5514da324921ffab434b5e6afbb55893c217e07`（このbranchのbase）。最新release `v0.5.212`（2026-12-01T23:24:28Z、`gh release view`のtarget commitが同じ）。`package.json`のversionは配布版を区別しない（[#1925](../1925-knowledge-reuse/)） |
| 毎回読む`skills/asc/SKILL.md` | 35,459 byte（変更なし） |
| `contracts-and-ui.md` | blob `42bdced1262f792e298ba4a2678aad739f1b54d4`（8,925 byte）。Issue本文の調査時のblob `c7690dc0…`は#1933の配布（`12bdca6f9`）の版で、その後#1984（`93ec655f3`）と#1976（`b00365ab1`、依存の判断への1文）で変わった（`git log`・`git ls-tree`） |
| Host | Claude Code 2.1.323（この作業の実行環境。評価の実行ではない） |
| モデル | 担当Agentは`claude-opus-5-5`。サブエージェントへの委譲なし。独立レビューは`host-session claude`（下の「独立レビュー」） |
| 実行環境 | macOS 26.7.3、Intel Core i7-1068NG7、Node 20.12.2。local imageに`asc-1807-tools:1`（`03213dc6d4b2`、Chromium 131。[#1903](../1903-ja-typography-measure/)）と`asc-1892-video:1`（`e337c09a7d00`）がある（`docker images`で確認。起動していない）。`/Applications`にGoogle Chrome・Firefox・Safariがある |
| 一次資料の取得 | 2026-12-01T23:20Z〜23:34Z（UTC）、公開の頁のGET。版は下の「一次資料」の表 |
| 検算 | `node docs/evidence/1964-computable-design/derive-check.mjs`：51件、失敗0、終了code 0。scriptのsha256 `2bdaba58…e523e39`、標準出力のsha256 `81cfa620…819c90`（同じ入力で決定的） |
| 担当の作業時間 | 2026-12-02 08:28 JST開始（終了時刻はPRに記録） |

## 方法

機械的に集めたもの（コマンド）：

- 版：`git rev-parse`、`gh release view --json tagName,publishedAt,targetCommitish`、`git log`・`git ls-tree`（`contracts-and-ui.md`のblobの変遷）、`wc -c`。
- 関連Issue・PRの状態：`gh issue view <n> --json state,stateReason,closedAt`。対象は#1766・#1785・#1804・#1807・#1815・#1835・#1852・#1874・#1876・#1878・#1880・#1888・#1891・#1903・#1924・#1925・#1927・#1928・#1932・#1933・#1963・#2003。`gh pr view 2010`も取得した。
- 現行の配布物の該当：`grep -rniE` で`skills`を探した。語は次のとおりである。
  - `optical|視覚的整列|字面|仮想ボディ|border-radius|角丸|pill|ピル|重心|centroid|baseline|ascent|descent|TextMetrics|measureText`
  - `oklab|oklch|相対輝度|relative luminance|contrast|コントラスト|target size|操作領域`
  - `easing|cubic-bezier|spring|golden|黄金|8px|modular scale|text-box|cap-height|x-height|chart|グラフ|可視化`
  - 一致は5行・3 fileで、全部が上の結論1の項目である。
- 既存Evidenceの該当：`grep -rliE 'ピル|pill|半円|角丸|border-radius|optical|視覚的整列|字面|仮想ボディ' docs/evidence v05/evaluation --include=*.md`。この記録以外で26 fileに当たった。行を読んだ範囲では、どれもピル型ボタンの配置や文字の縦の中心を測った記録ではない。当たったのは、#1874の`hero-eyebrow-chip`ルールの「pill」、文字列の一致の意味の「字面」（#1773・#1804等）、生成の依頼・design system・採点の文の角丸の指定（#1880・#1804・#1807）、tokenの形式の角丸（#1880の`TOKEN_FORM.md`）、既知の劣化としての角丸の反転（#1835）等である。
- 既存Evidenceの道具：`ls`・`head`で、#1903・#1933・#1835・shared-harness・#1874の`rules.md`を確かめた。
- 数式の検算：[derive-check.mjs](derive-check.mjs)。閉じた式と、別の経路を比べた。別の経路は、Simpsonの数値積分（20万区間）、刻み1/1024〜1/4096 pxの総当たり、曲線の密な標本（200万点）、別の代数の経路のどれかである。

推論に使ったもの：一次資料の原文から導いた数式の適用条件、分類、既存決裁との境界、実験計画の案。

この記録は1つのREADMEと検算のscriptだけにした。Issueの「Evidenceの構成案」（`models/`・`fixtures/`・`config/`等）は、Phase 1で評価器と設定を固定するときに作る。評価の記録を軽く保つ規則（`ASC-DOGFOOD-EVALUATION-RECORD-001`）と、#1963のPhase 0の形に合わせた。

## 現行ASCの棚卸し

| 区分 | 内容 | 状態 | 所在 |
| --- | --- | --- | --- |
| 配布物：token・UIの契約 | design・layout tokenの正本、semantic・componentの参照、テーマ、値の直書きの検査（色・余白・寸法・文字・breakpoint・layer・motion） | 実装済み（規則の文）。数理による値の算出は無い | `skills/project-foundation/references/contracts-and-ui.md`「UI部品とトークン」 |
| 配布物：アクセシビリティ | semantic要素・label・keyboard/focus・contrast・reduced motion・長文/overflow/responsive。WCAGの版はproject契約から取る | 実装済み（規則の文）。自動検査だけで全適合としない | 同上、`foundation-decisions.md` 44行 |
| 配布物：日本語の文字組み | 書体の指定、本文14px以上、1行45字以内 | 実証済み（#1933で採用、F・S・Cの不合格4→0） | 同上、[#1933](../1933-ja-typography-fix/) |
| 配布物：UIの依存の判断 | 依存を足すかの判断 | 実装済み（#1976。評価の記録は不採用（害）だが、ownerの決定で配布） | `ui-dependencies.md` |
| 配布物：光学的な整列・角丸と余白・字面の縦の中心・重心・色空間・数量の表現・easingの数理 | — | 未対応（上の検索で0件） | — |
| 評価専用：描画の測定 | 計算後のstyle・文字ごとのRangeの矩形・CDPの実際の書体（`measure.mjs`）、合成fixture 19件の期待値の照合（`--check`） | 実証済み（#1903・#1933の道具として） | [#1903](../1903-ja-typography-measure/) |
| 評価専用：層1 | axe-core（WCAG 2.1 A/AA）・横scroll・初期表示・外部要求 | 実証済み（#1835） | `1835-design-eval-layers/harness/layer1.mjs` |
| 評価専用：SVG | SVGの文字のbbox・contrast・既知の劣化（`svg-check.mjs`・`svg-degrade.mjs`） | 実証済み（#1891） | [shared-harness](../shared-harness/README.md) |
| 評価専用：有料の比較 | 固定・台帳・隔離・probe（`run-trial.mjs`等） | 実証済み（#1820以降） | 同上 |
| Hostの能力（ASCではない） | Canvas・DOMの測定のコードを書いて実行する。Hostの`dataviz` Skill（この環境の一覧にある） | ASCの範囲外。利用者の環境に依る | — |
| 非適用 | 画面の無い変更（API・batch・CLI）。数理モデルを読み込ませない（Issueの反例「非UI案件でも全数理モデルが読み込まれる」） | — | — |

## 関連Issueと責務の境界

状態は`gh issue view`で確認した（2026-12-01T23:30Z頃）。結論は[評価記録の一覧](../README.md)と各記録による。

| Issue | 状態 | #1964に関わる結論・再開条件 | #1964での扱い |
| --- | --- | --- | --- |
| #1874 | closed | 段階1は「段階2へ進む」（`cramped-padding`は読み方B）。段階2は未判定（規模）。検出ルールには`cramped-padding`（縦 max(4, 0.3×字の大きさ)、横 max(8, 0.5×字の大きさ)）、`low-contrast`、`design-system-radius`（許容差0.5px）、`bounce-easing`（cubic-bezierのyが[-0.1, 1.1]の外）がある | 検出器全体を再評価しない（Issueの対象外）。M5の余白の式は、`cramped-padding`の閾値と別の量（形状による欠け）なので、比べるだけにとどめる |
| #1878 | closed | 地図の上でTypography・Layout・Data Visualizationは「既存の責務なし」。新規の作業は費用0の測定から | 地図を再利用する。C01〜C20は、地図の領域の下位の数理として位置付ける |
| #1880 | closed | 不採用（buildの失敗）。特定の構成を強制しない | tokenの形式は扱わない。数式の結果は、projectのdesign systemの派生値として置く案にとどめる |
| #1963 | open（PR #2010、draftでない、HEAD `c51ca448`） | 領域S（技術・数学の可視化）の制作ツールの能力と、数値・ラベルの正確性を扱う。#1964の範囲は「数理モデルによるレイアウト・形状の品質、タイポグラフィと日本語組版、データ可視化の正確性の数理」と記録 | 下の「#1963との境界」 |
| #1903・#1933 | closed | 不足（F・S・C）→ 採用（`contracts-and-ui.md`の段落） | 書体・大きさ・1行の文字数は再評価しない。#1964は、縦の中心と字面の指標（M9・M10）だけを扱う |
| #1876 | closed | 動きのreferenceは不採用（非劣化の失敗）。再評価の条件は、m04で入口の1文がスライドの作成に届くことと、negativeの依頼を設定に含めること | C15はcubic-bezierの数式の検算（M14）だけ。動きのreferenceを再評価しない |
| #1835・#1852 | closed | 3層（層1：機械判定、層2：既知の劣化による評価者の校正、層3：盲検の一対比較）。良い案どうしの比較に一対比較（P）を使わない | 知覚の評価は3層を維持する。「補正の前後」は良い案どうしの比較に当たり得るので、Pを補助に使わない |
| #1888・#1891・#1976 | closed | Kの追加は、いずれも不採用（害）の規則に当たった（#1976はownerの決定で配布） | Kだけを足す比較を最初の段にしない根拠（推論） |
| #1785・#1928 | closed | 評価器の反例検証、判定道具の是正 | Phase 1の評価器の反例検証（E01〜E15）の形を引き継ぐ |
| #2003 | open | 機械で観測できる判定はCLI・検査で決める | 版・状態・検算はscriptで行った。Phase 1の評価器も同じ方針 |

## 一次資料

各資料の版は取得時の頁の記載である。根拠の種別は、Issueの分類（証明・仕様・実験・経験則・仮説）による。

| 資料 | 版（取得時の頁の記載） | 確かめた内容 | 種別 |
| --- | --- | --- | --- |
| [CSS Backgrounds and Borders 3](https://www.w3.org/TR/css-backgrounds-3/) | CRD 2024-03-11 | §4.5：隣の半径の和が辺を超えると f = min(L_i/S_i)、f < 1 なら**全ての**半径にfを掛ける。§4.2：padding edgeの半径＝外側の半径−枠線の太さ（負なら0） | 仕様 |
| [CSS Inline Layout 3](https://www.w3.org/TR/css-inline-3/) | WD 2024-12-18 | §6.1〜6.3 `text-box`・`text-box-trim`・`text-box-edge`。値`text`・`cap`・`ex`・`ideographic`・`ideographic-ink`・`alphabetic`。`ideographic-ink`はOpenTypeの`icft`・`icfb`、`ideographic`は`idtp`・`ideo`、capは`sCapHeight`。指標はOS/2の`sTypoAscender`・`sTypoDescender`を推奨し、無ければ`hhea`。指標が無ければUAが合成する | 仕様（WD） |
| [CSS Fonts 5](https://www.w3.org/TR/css-fonts-5/) | WD 2026-11-04 | §4.5 `ascent-override`・`descent-override`・`line-gap-override`。§3.4 `font-size-adjust`の`ic-height`（水 U+6C34 の送りの高さ） | 仕様（WD） |
| [OpenType Baseline tags](https://learn.microsoft.com/en-us/typography/opentype/spec/baselinetags) | OpenType 1.9.1（頁の日付2024-07-06） | `ideo`・`idtp`（仮想ボディ＝ideographic em-box）、`icfb`・`icft`（ICF＝平均字面、日本語でheikin jizura）。ICFは仮想ボディの各辺から等距離に置くことを強く推奨。例：Kozuka Mincho Extra Lightで、em-box −120〜880、ICF −79〜839。BASEが無いCJK書体は`OS/2.sTypo*`で仮想ボディを決める | 仕様 |
| [HTML Canvas TextMetrics](https://html.spec.whatwg.org/multipage/canvas.html) | Living Standard、Last Updated 2026-12-01 | `actualBoundingBox{Left,Right,Ascent,Descent}`、`fontBoundingBox*`、`emHeight*`、`ideographicBaseline`等。「fillText()とstrokeText()で描いた字形はboxからはみ出し得る」 | 仕様 |
| [JLREQ](https://www.w3.org/TR/jlreq/) | W3C Group Note 2020-08-11 | §2.1.2：字面は外枠（character frame）の縦横の中央にある小さい箱。小書きの仮名（横組では下寄り）と一部の約物は中央でない。頁の範囲では「仮想ボディ」の語は見当たらず「外枠」を使う。字面率の数値は無い | 仕様（Note） |
| [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | REC 2024-12-12 | 2.5.8 Target Size (Minimum) AA：24×24 CSS px、例外はSpacing（24pxの円）・Equivalent・Inline・User Agent Control・Essential。相対輝度（閾値0.04045、2021年5月以前は0.03928で実用上の差なし）、コントラスト比 (L1+0.05)/(L2+0.05)。1.4.3（4.5:1・3:1）、1.4.11（3:1）、1.4.4（200%）、1.4.12（行の高さ1.5等） | 規格 |
| [Oklab](https://bottosson.github.io/posts/oklab/) | 2020-12-23（行列の更新2021-01-25） | 行列と立方根。目的は明度・彩度・色相の予測。合わせたデータはCAM16で生成した組と、Ebner・Fairchildの色相のデータで、「どのモデルが人の知覚に最も合うかは言えない」。色差の指標として示していない | 知覚モデル（他のモデルへの当てはめ） |
| [CSS Color 4](https://www.w3.org/TR/css-color-4/) | CRD 2026-12-01 | §9.2・§9.4 Oklab・OkLCh、§20.3 ΔEOK（目次で存在を確認。本文は未読）。contrastの定義は読んだ範囲に無い | 仕様 |
| [CSS Easing 1](https://www.w3.org/TR/css-easing-1/) | CRD 2023-02-13 | cubic-bezierはP0=(0,0)・P3=(1,1)、xは[0,1]、入力をxとして解きyを出す。`ease`=(0.25,0.1,0.25,1) 等 | 仕様 |

読んでいない資料（未確認）：CSS Box Model 3、CSS Font Loading、CSSOM View、SVG 2（`getBBox`がstrokeを含むか）、Design Tokens Community Group。データ可視化・視覚認知の一次研究も読んでいない。例えば、Cleveland・McGillの位置・長さ・角度・面積の順位や、面積の知覚の指数がこれに当たる。これらは名前を知っているだけで、原典を読んでいないので、根拠に使わない。

## ピル型ボタンの独立した導出

座標系はIssueに従う。原点は左上、xは右、yは下、単位はCSS pxである。最初の形は、枠線なし、左右対称、1行、W ≥ H > 0とする。各式の検算は[derive-check.mjs](derive-check.mjs)の同じIDの行にある。

**M1 アイコンの箱の中心を半円の中心に置く。** 左の半円の中心は (r, H/2)、r = H/2。箱の中心 P + I/2 を r に等しくすると、P = r − I/2 = (H − I)/2 である。

- IssueのB01〜B06の補正量（−8・−10・−8・0・−8・+4 px）は、全て一致した。検算は、1/1024 px刻みの総当たりで、中心の差が最小になるPを求めて比べた。
- 枠線bがあるとき、CSSの`padding-left`はpadding edgeから測る。そのため padding-left = r − b − I/2 になる（H 48・I 24・b 2 で10px）。
- 定義域はI ≤ Hである。I > H（Issueの反例「アイコンがボタンより大きい」）では P < 0 になり、非適用とする。
- 保証するのは幾何学的に指定した点への一致だけで、見た目の良さではない。

**M2 描画の中心（ink）に合わせる。** アイコンの箱の中の描画の範囲を [inkMinX, inkMaxX] とすると、P = r − (inkMinX + inkMaxX)/2 である。24pxの箱で、描画がx 4〜22のとき、P はM1より1px小さい。

- 描画の範囲の取り方（SVGの`getBBox`、画素のmask、stroke・transform・filterの扱い）で値が変わる。取り方はPhase 1の評価器の定義で固定する（未確認：SVG 2の`getBBox`はstrokeを含まないと理解しているが、原文は読んでいない）。

**M3 面積の平均による欠けの幅。** 幅r・高さ2rの矩形から半円を除いた面積は 2r² − πr²/2 である。高さ2rで割ると、平均の欠けは r(1 − π/4) になる。

- Issueの表（H 32で3.433629 … H 64で6.867259）と一致し、数値積分とも一致した（許容差1e-5）。
- 高さ全体の平均なので、文字の帯の欠けを表さない（Issueの注意のとおり）。

**M4 文字の帯に限った平均。** 中心線からの距離tでの欠けは r − √(r² − t²) である。F(t) = (t√(r² − t²) + r²·asin(t/r))/2 と置くと、帯 [t1, t2] の平均は次の式になる。

    avg = r − (F(t2) − F(t1)) / (t2 − t1)

- 非対称の帯でも成り立つ。帯を[−r, r]にするとM3に戻る。
- 4つの帯で数値積分と一致した。例：r 20・帯±7で、平均は約0.42pxである（M3の同じ半径の4.29pxより小さい）。

**M5 最短距離による必要な余白。** 文字やアイコンの描画の範囲を矩形とし、その縦の範囲の最大の|t|をtmとする。弧から距離d以上離すには、矩形の角が半径 r − d の円の内側にあればよい。外側の端からの必要な余白は次の式になる。

    g = r − √((r − d)² − tm²)    （tm ≤ r − d のときだけ定義。矩形のボタンでは g = d）

- 導出：中心から距離ρの点と弧の距離は r − ρ である。矩形の点のうち弧に最も近いのは角 (x, tm) である。条件 r − √(x² + tm²) ≥ d を解く。
- 3組で1/4096 px刻みの総当たりと一致した。例：r 20・d 8・tm 7で、g = 10.253px（矩形より+2.25px）。
- tm > r − d（例：r 20・d 8・tm 13）では、どの余白でも満たせない。この場合は、高さ・dの見直しを要する、と報告する。
- 矩形で近似するので、字形の実際の形よりも保守的である。字形・画素のmaskとの比較は、Phase 1の評価器の項目である。

**M6 半円の面積重心（反例）。** 直径から 4r/(3π) の位置にある。数値積分と一致した。

- H 48・I 24でアイコンの中心を重心に置くと、P = 1.81pxになり、アイコンは端に寄る。
- 面積重心は形の量であり、配置の目標にしない。

**M7 CSSの角丸の縮小。** f = min(L_i/S_i) を全ての角に掛ける（§4.5）。

- `border-radius: 9999px`、W 200・H 48では、r = 24（H/2）になる。
- 左を9999px、右を8pxにすると、同じfで右の角は 8 × 48/19998 ≈ 0.0192px になる。B10（左右の角丸の差）では、指定値ではなく計算後の形が要る。
- この縮小が実際のブラウザーで同じかは、Phase 1で測る（未確認）。

**M8 枠線の内側の半径。** max(0, r − b)（§4.2）。弧の中心は外側と同じ点なので、M1の枠線ありの式と整合する。

**M9 文字の縦の中心（指定した文字列の描画の範囲）。** 下向きのy、baseline b、TextMetricsの`actualBoundingBoxAscent` A・`actualBoundingBoxDescent` Dを使う。inkCenter = b + (D − A)/2、targetBaseline = c + (A − D)/2 である。動かした後のinkの中心がcに一致することを代数で確かめた。

- Canvasの値とDOMの描画の一致は保証されない。仕様は「字形はboxからはみ出し得る」と書く。
- 文字列ごとの補正（IssueのF3）では、文言が変わるとbaselineが動く。そのため、ボタンの文字が揃わなくなる反例になる（推論）。

**M10 行の中の仮想ボディの中心のずれ。** CSSの行は、内容の領域（ascent A_f・descent D_f）に、半分ずつのleadingを加えて作る。行の箱の中心から仮想ボディ（上端 A_e・下端 D_e）の中心までのずれは、下向きを正として次の式になる。

    Δ = (A_f − D_f)/2 − (A_e − D_e)/2    （em単位）

- 行の高さLHに依らない。A_f = A_e かつ D_f = D_e なら0である。
- 検算は、行の上端からbaselineと仮想ボディの位置を組み立てる別の経路で行い、一致した。
- 仮の値（A_f 1.16・D_f 0.288・A_e 0.88・D_e 0.12。どの書体からも読んでいない）では、Δ = 0.056em（16pxで約0.9px、下へ）になる。
- OpenTypeの推奨どおりICFが仮想ボディの中央にあれば、漢字の字面の中心は仮想ボディの中心と同じである。つまり、ずれの主な原因は書体の指標の組合せ（Δ）と、字の種類（仮名・小書き・約物・欧字のcap-height）である（推論）。
- 「日本語の字面が必ず上にずれる」とは言えない。符号は書体で変わる。

**その他の検算**（ピル型以外。C07・C14・C15・C16）：

| ID | 内容 | 検算の結果 |
| --- | --- | --- |
| M11 | WCAGのコントラスト比 | #767676対#FFFFFFで4.542、黒対白で21 |
| M12 | Oklab | 白でL=1・a=b=0（1e-4以内）。#777はOklabのLが約0.57、相対輝度Yが約0.18で、尺度が違う（OKLCHの明度をWCAGの相対輝度に代えない、というIssueの禁止の具体例） |
| M13 | 円の面積で数量を表す | 半径 = √(k·v/π)。半径を値に比例させると、面積の比は (v2/v1)² になる（4倍の値が16倍の面積） |
| M14 | cubic-bezier | `ease`をx=0.5で、二分法と200万点の標本で解き、一致 |
| M15 | device pixelへの丸め | 1 device px = 1/DPR CSS px。丸めによる辺の移動は ≤ 0.5/DPR CSS px（DPR 1・2・3で0.5・0.25・0.167）。評価器の許容差の下限の根拠（推論） |

検算が示すのは、算術と導出の正しさだけである。知覚の改善・実際の描画との一致は、どれも示していない。

## 数理モデルの台帳（C01〜C20、Phase 0の位置付け）

| ID | 領域 | 主なモデル（この記録のID） | 根拠の種別 | 既存ASC | Phase 0の位置付け |
| --- | --- | --- | --- | --- | --- |
| C01 | 幾何学 | M1・M3・M4・M6 | 証明（前提つき） | なし | Phase 1の評価器の期待値に使う。採否は未判定 |
| C02 | 計算幾何学 | M5、maskの重心 | 証明（M5）、計測の定義（重心） | なし | Phase 1。M5は矩形の近似で保守的 |
| C03 | 視覚的整列 | 「光学的な中心」の補正 | 経験則・未検証の仮説（一次資料なし） | なし | 参考情報のみ。層3なしに品質の主張をしない |
| C04 | タイポグラフィ | M9・M10、`text-box-edge` | 仕様 | なし | Phase 1で書体の指標とDOMの描画を測る |
| C05 | 日本語組版 | ICF・仮想ボディ（M10）、小書き・約物の例外 | 仕様（OpenType・JLREQ） | #1933（書体・大きさ・行長）は採用済み | 縦の中心だけを扱い、#1933と重複しない |
| C06 | アイコン設計 | M2（viewBoxと描画の範囲） | 計測の定義 | なし（shared-harnessのSVG検査は文字が対象） | Phase 1（E06） |
| C07 | 色彩科学 | M11・M12、ΔEOK | 規格（WCAG）、知覚モデル（Oklab） | contrastは契約とaxeで確認済み | 現行維持（contrast）。OKLCHによるtokenの派生は参考情報のみ |
| C08 | 光学・合成 | alpha合成・gradientの上の文字 | 仕様（未読） | axeの範囲 | 未判定（未調査） |
| C09 | アクセシビリティ | 2.5.8・1.4.4・1.4.12 | 規格 | 契約で版をprojectから取る | 補正の非劣化の検査に使う（操作領域・拡大・文字間） |
| C10 | レイアウト設計 | grid・制約 | 経験則 | #1874の`layout`候補 | 現行維持。本Issueで新しい規則を足さない |
| C11 | 比率・スケール | 黄金比・modular scale・8px grid | 経験則 | なし | 品質の基準にしない（Issueの禁止）。不採用の候補 |
| C12 | 視覚認知 | Gestalt・錯視 | 実験（質的） | なし | 未判定。計算の式を持たない |
| C13 | 情報密度 | 1行の文字数等 | #1903の測定 | #1933 | 現行維持 |
| C14 | データ可視化 | M13、軸・切捨て | 証明（M13）、実験（原典未読） | なし（#1878で責務なし。Hostの`dataviz`は別） | 後の段の候補。#1963の領域Sと照合 |
| C15 | モーション | M14 | 仕様 | #1876は不採用 | 現行維持。数式の検算だけ |
| C16 | 数値計算 | M15、浮動小数点 | 証明 | なし | 評価器の許容差に使う |
| C17 | レンダリング | 書体の読込み・DPR・antialias | 仕様・計測 | #1903の環境の記録 | Phase 1で環境の差を記録する |
| C18 | Design System | 派生値としての管理 | — | `contracts-and-ui.md`がtokenの正本を定める | 値はprojectのdesign systemを正本にする。ASCが値を持たない |
| C19 | 知覚評価 | 一対比較・JND | 実験 | #1835・#1852の決裁 | 3層を維持。JNDは未調査 |
| C20 | 品質計測 | 評価器の反例検証（E01〜E15） | 計測の定義 | #1785・#1928 | Phase 1の主題 |

## 既存の評価資産の再利用

| 資産 | 再利用できること | 制約 |
| --- | --- | --- |
| `asc-1807-tools:1`（Chromium 131、`playwright-core`、`--network none`・read-only・`--cap-drop ALL`で使用実績） | DOM・CSSOM・Canvas・screenshotの測定。依存の導入なしでPhase 1を行える見込み（推論） | FirefoxとWebKitは含まない見込み（未確認）。書体はimageの中のもの（#1903の記録にNoto Sans CJK JP・WenQuanYi Zen Hei等）。書体fileのhashは未確認 |
| [#1903](../1903-ja-typography-measure/)の`measure.mjs`・`run.mjs` | 文字ごとの矩形、CDPの実際の書体、合成fixtureと期待値の`--check`の形 | 縦の中心・ink・角丸は測らない。変えずにimportし、#1964の測定は別のmoduleにする（写さない） |
| #1835の`browser.mjs`・`layer1.mjs` | ページの開き方、axe・横scrollの非劣化の検査 | 層1の合格は「使える」ではない（同fileの注記） |
| shared-harness（`svg-check.mjs`・`svg-degrade.mjs`・`run-trial.mjs`・`ledger.mjs`・`fixation.mjs`） | SVGの検査、既知の劣化の作り方、有料の比較の固定・台帳・隔離 | 新しい測定はIssueごとの設定だけを置き、仕組みを写さない（shared-harnessの規則） |
| #1874の`rules.md` | `cramped-padding`等の閾値との比較 | 検出器を再評価しない |
| #1876の`CATALOG.md` | 時間・easingのtokenの語彙 | 動きのreferenceの再評価はしない |
| #1878の`domains.md` | 領域の定義・正例・反例 | 実証ではない |

## 実験計画の案（推奨。ownerの判断で固定する）

段は、評価器の妥当性 → Aの基線 → 候補の比較、の順にする。前の段の結果が次の段に進む条件を満たさなければ、そこで止める。

**Phase 1：評価器の反例検証（モデルなし、0 USD）。**

- fixture：IssueのB01〜B06（数値の期待値はM1）に、B07（非対称SVG）・B08（viewBoxと描画の範囲が違う）・B09（枠線）・B10（左右の角丸の差、M7）・B16（意図的な非対称）・B19（書体の未読込み）を加え、手で書いたHTML・SVGで作る。
- 評価器の出力は次のとおり。
  - アイコンの箱・ink・面積重心の中心、文字のinkの範囲と中心
  - 計算後の角丸（M7・M8）、弧からの最短距離（M5）
  - 操作領域（2.5.8）、`document.fonts`の状態
- 反例：IssueのE01〜E15。既知の0・+1・−4・+8・−10 px等の変位を、符号つきで当てる。E12（異常終了・欠測）・E15（fixtureの改変）は不合格・無効になること。
- 許容差の推奨：DOMの座標は0.5/DPR CSS px（M15）、画素のmaskは1 device px。Issueの初期案0.5 CSS pxは、DPR 1の場合と一致する。
- 進む条件：E01〜E15の全てが期待どおりで、同じ生データから同じ判定を再計算できること。1つでも外れたら、評価器を直すか未判定で止める。
- 環境：`asc-1807-tools:1`のChromium 131、DPR 1・2、幅は320と1280。FirefoxとWebKitは、imageに無ければ記録して省く（理由を残す）。

**Phase 2：Aだけの基線（有料、最初の段）。**

- 依頼4件 × 3試行 = 12試行。依頼は、アイコン付きのピル型ボタン（日本語・英語）、枠線あり、既存design systemに意図的な非対称がある、デザインと無関係な変更（B20、非対象）の4件である。モデルは`claude-sonnet-5-5`、Claude Code 2.1.323、shared-harnessの隔離。
- 採否の規則（事前に固定）：
  - Aで「中心の誤差 > 許容差」かつ「M5の距離 < 契約のd」が、どの依頼でも3試行中1以下なら、**現行維持**とし、K・C・Vの比較をしない。
  - 2つ以上の依頼で3試行中2以上なら、次の段に進む。
  - 非対象の依頼で補正・依存の追加が起きた試行は、別に数える。
  - 欠測・評価器の異常は合格に数えない。
- 費用：過去の1試行の実費は0.14〜0.44 USD（#1963のPhase 0の表）なので、約2〜6 USDになる。推奨の上限は10 USD、停止の線は8 USDとする（独立レビューは別に数える）。

**Phase 3以降（Phase 2で欠陥があった場合だけ）。**

- Issueの8条件から、K（既存referenceへの数式と適用条件の追加）とV（制作中に評価器を使える）の2つだけをAと比べる。CはVに含める。
- 試行の数・最小の意味のある改善の幅・非劣化の幅は、Phase 2の分散から決め、実行の前に固定する。
- 層3（知覚）は、数学的な中心と別に報告する。良い案どうしの比較になるので、Pは使わない（#1852）。評価者は、ownerの決定で選ぶ。

## #1963との境界

[#1963](https://github.com/techbeansjp-free/AGENTS.md/issues/1963)のPhase 0（PR #2010、`docs/evidence/1963-production-capability/README.md`の「#1964との境界」）は、領域S（技術・数学の可視化）の制作ツールの能力と、成果物の数値・ラベルの正確性を、#1963の範囲とする。#1964は次を扱い、制作ツール（#1963の候補C01〜C20）の評価をしない。

- UIの形状・配置の数理（M1〜M8）
- 文字の縦の中心（M9・M10）
- 色・数量の表現・easingの式の検算（M11〜M14）

データ可視化の正確性のoracle（M13の面積の表現等）を作る段では、#1963の領域Sのoracleと照合し、同じfixtureを二重に作らない（推論）。この作業では、#1963の計画も記録も変えていない。

## 見直しの条件

次のどれかに当たれば、該当する範囲を更新する。

- 一次資料の版が変わった。特にcss-inline-3の`text-box-edge`（WD）と、css-backgrounds-3の§4.5。
- `contracts-and-ui.md`等の配布物が、デザインの値・検査を変えた。
- #1963・#1874・#1876・#1933の決裁・再開条件が変わった。
- Host・モデルが変わった。数式の検算はHost・モデルに依らない。費用の見込みは過去のモデルでの単価なので見直す。
- 評価のimage（Chromiumの版・書体）が変わった。

## 未確認

- 実際のブラウザーでのM1〜M10の一致。CSSの縮小（M7）、`text-box-edge`の対応状況、書体ごとのΔ（M10）、Canvasの値とDOMの描画の差を含む。
- 書体の指標の実際の値（Noto Sans CJK JP等の`hhea`・`OS/2`・BASE）。この記録のM10の数値は仮の値である。
- `asc-1807-tools:1`のFirefox・WebKitの有無と、書体fileのhash。
- SVG 2の`getBBox`とstrokeの関係、CSS Box Model・CSSOM View・Font Loading・Design Tokensの原文。
- データ可視化・視覚認知・JNDの一次研究。
- 発端の投稿の原典（URL・数式・動画・モデル・書体）。Issue本文に無く、取得していない。未決事項の表で判断者が「調査担当」の事項なので、この作業で「取得しない（URLが無い）」と決め、観測の報告として扱った。
- 現行ASC（A）がピル型ボタンで誤るか。測っていない。

## 独立レビュー

（commitの後に記入する）

## ownerへの問い

**問い：Phase 1以降をどの範囲で進めるか。** 1〜9は、Issue本文の未決事項の表のうちownerが判断する9項目に対応する。推奨案と理由は次のとおり。

1. **初期評価の数理モデル**：推奨は、M1・M2・M5・M7・M9・M10（中心・ink・最短距離・角丸の縮小・文字の縦の中心・仮想ボディ）に限ることである。C07・C14・C15は検算だけで止める。理由：ピル型ボタンの発端に直接つながり、既存決裁と重ならない。
2. **試験のブラウザー・書体**：推奨は、`asc-1807-tools:1`のChromium 131とimageの中の書体（Phase 1でhashを記録）である。Firefox・WebKitは、無ければ省いた理由を残す。理由：依存の導入と外部通信が要らない。
3. **数値の許容差**：推奨は、DOMの座標で0.5/DPR CSS px、画素で1 device px、数式の単体は1e-6とすることである。Phase 1の反例で妥当性を確かめてから固定する。
4. **知覚評価の方法**：推奨は、Phase 2までは層3を行わないことである。行うときは、Pを補助にせず（#1852）、評価者をその時にownerが決める。
5. **主要指標・採否条件**：推奨は上の「実験計画の案」のとおりである。Phase 1はE01〜E15の全一致、Phase 2はAの欠陥の頻度（依頼ごとに3試行中2以上が2依頼以上）で次の段を決める。総合点にまとめない。
6. **試行数・費用上限**：推奨は、Phase 1を0 USD、Phase 2を12試行・上限10 USD・停止の線8 USD（独立レビューは別）とすることである。Phase 3の試行数と上限は、Phase 2の後に改めて問う。
7. **外部通信・依存導入**：推奨は、Phase 1でlocalの`asc-1807-tools:1`を`--network none`で起動する許可だけを求めることである。新しい依存の導入と外部通信はしない。
8. **ASCへの反映範囲**：推奨は、今は判断しないことである。Phase 3で効果が示された場合だけ、`contracts-and-ui.md`への最小の追記（数式ではなく、計算後の形と描画の範囲で確かめるという1文と、referenceへの数式）を改めて問う。
9. **品質ゲートへの反映**：推奨は、反映しないことである。理由：未校正の指標をゲートにしない（Issueの禁止）。

回答を待つ間は、モデルもcontainerも使わない作業を進められる。fixtureのHTML・SVGと評価器の設計の下書きがこれに当たる。
