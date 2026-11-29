# Impeccableの検出ルール62件（#1874）

開発時の調査資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

対象：`pbakaus/impeccable` commit `89dd7ea1627fa5a68fc528212293fa9e46ee8972`（engine 0.1.32）。ルールの一覧は`crates/foundation/src/registry.rs`の`ANTIPATTERNS`（62件、登録順）から取った。各エンジンでの実装は、静的に読んで確かめた。**コードは実行していない。** そのため、各ルールの実際の精度・誤検出は未判定である。

ルールの説明はImpeccable（Apache-2.0）の要約であり、原文の転載ではない。

## 列の意味

**エンジン**

| 記号 | 意味 |
| --- | --- |
| R | ソースの正規表現。`.html`以外の全てが対象（css・scss・jsx・tsx・vue・svelte・astro等） |
| R\* | Rのうち、完全なページ（doctype・`<html>`・`<head>`のどれかがある）の`.html`・`.astro`・`.vue`・`.svelte`だけに走る |
| S | 静的HTMLエンジン（parserとcascadeを持ち、layoutは持たない） |
| S\* | Sのうち、完全なページだけに走る |
| B | ブラウザー（URL、Chrome CDP）。既定の幅は1280×800の1幅で、`prefers-color-scheme: light`に固定する |

JSX・TSXの部品fileには、Rの規則しか走らない。

**分類案**：Issueの5分類を仮に当てた。精度を測る前の起票者案であり、採否ではない。

| 記号 | 意味 |
| --- | --- |
| 規 | 明示的な規約への違反：品質ゲート候補（DESIGN.mdがある場合だけ） |
| 客 | 客観的な品質上の問題：検証結果・指摘候補 |
| 文 | 文脈依存の懸念：警告・レビュー材料 |
| 好 | 審美的な好み：強制の対象外 |

どのルールも、精度を測るまでは「未判定」である。

**ASCの既存**：ASCの既存の検査（いずれも評価用のharnessにあり、配布物には無い）との重なり。

| 記号 | 意味 |
| --- | --- |
| axe | #1807・#1835のaxe-core（WCAG 2.1 A/AA） |
| 初期 | #1815 `first-view.mjs`（必須項目が初期表示にあるか） |
| 横 | 狭幅で横scrollが出るか |
| page | #1807 `render.mjs`・#1835の層1のpageエラーの記録（判定には使わない） |
| — | 該当なし |

実装のpathは`crates/`から書く。「主な実装」の行は、そのrule IDで指摘を作る（または検出の関数を定める）箇所で、test moduleの外の最初のものを選んだ。登録の行は`ANTIPATTERNS`の`id:`の行である。「閾値・制約」は、そのfileを読んだ要約で、行は付けていない（`grep -n '<rule ID>'`等で、その周辺を読めば確かめられる）。ASCの採否と隔離の設計に直接効く記述（結果の扱い・例外の抜け道・入力の範囲）には、下の各節で行を付けた。

## 一覧

| # | ID | 種類・重大度 | 検出対象（要約） | エンジン | 主な実装 | 閾値・制約（要約） | 分類案 | ASCの既存 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | side-tab | slop | 角丸の箱の片側だけの色帯 | R,S,B | `detect/src/regex_matchers.rs:313`、`core/src/checks/side_bar.rs:136`（登録`foundation/src/registry.rs:34`） | 幅2〜12px、角丸4px以上 | 好 | — |
| 2 | border-accent-on-rounded | slop | 角丸カードの太い強調枠 | R,S,B | `core/src/checks/rules.rs:415`（登録`foundation/src/registry.rs:44`） | — | 好 | — |
| 3 | overused-font | slop | 頻出書体（Inter・Roboto・Arial等16種） | R,S\*,B | `foundation/src/constants.rs:85` `OVERUSED_FONTS`（登録`foundation/src/registry.rs:54`） | ブラウザーでは文字の5%以上で使う書体だけを見る | 好 | — |
| 4 | flat-type-hierarchy | slop | 見出しと本文の大きさの差が全段で1.25倍未満 | S\*,B | `core/src/checks/rules.rs:2627`（登録`foundation/src/registry.rs:64`） | 役割が3つ以上 | 文 | — |
| 5 | gradient-text | slop | グラデーションの文字 | R,S\*,B | `core/src/checks/html_patterns.rs:739`（登録`foundation/src/registry.rs:74`） | 単色のグラデーションは除く | 好 | — |
| 6 | ai-color-palette | slop | 紫系のグラデーション、暗い地の上のcyan | R,S,B | `core/src/checks/rules.rs:946`（登録`foundation/src/registry.rs:84`） | DESIGN.mdが紫を宣言していれば除く | 好 | — |
| 7 | cream-palette | slop | 暖色の生成り色の地 | S\*,B | `html/src/page.rs:656`（登録`foundation/src/registry.rs:94`） | — | 好 | — |
| 8 | nested-cards | slop | カードの入れ子 | S\*,B | `html/src/page.rs:497`（登録`foundation/src/registry.rs:104`） | — | 文 | — |
| 9 | monotonous-spacing | slop | 余白の値が単調 | R\*,S\*,B | `detect/src/regex_matchers.rs:2908`（登録`foundation/src/registry.rs:114`） | 標本10以上、最多の値が60%超かつ種類3以下 | 文 | — |
| 10 | bounce-easing | slop・advisory | bounce・elasticのeasing | R,S,B | `core/src/checks/html_patterns.rs:856`（登録`foundation/src/registry.rs:124`） | cubic-bezierのyが[-0.1, 1.1]の外 | 好 | — |
| 11 | pulsing-dot | slop | 点滅する状態の点 | S\*,B | `core/src/checks/css_scan.rs:3198`（登録`foundation/src/registry.rs:134`） | reduced-motionの節は除く | 好 | — |
| 12 | blinking-cursor | slop・advisory | 飾りの点滅カーソル | Bのみ | `core/src/browser/element_checks.rs:6335`（登録`foundation/src/registry.rs:144`） | 計算後のanimationが要る | 好 | — |
| 13 | shape-assembled-illustration | slop・advisory | 基本図形を寄せ集めたSVGの絵 | S\*,B | `core/src/checks/html_patterns.rs:296`（登録`foundation/src/registry.rs:154`） | — | 好 | — |
| 14 | organic-clip-path | quality | clip-pathで描いた有機的な輪郭 | S\*,B | `core/src/checks/css_scan.rs:2619`（登録`foundation/src/registry.rs:164`） | 頂点10以上のpolygon、または曲線のpath | 文 | — |
| 15 | buried-raster | quality | 画像が覆いや不透明度で埋もれている | S,S\*,B | `core/src/checks/css_scan.rs:2840`、`html/src/quality.rs:786`（登録`foundation/src/registry.rs:174`） | 覆いのalpha 0.9以上 | 客 | — |
| 16 | hard-offset-shadow | quality・advisory | ぼかしの無いずらした影 | S,B | `core/src/checks/hard_offset_shadow.rs:34`（登録`foundation/src/registry.rs:184`） | ずれ4px以上 | 好 | — |
| 17 | dark-glow | slop | 発光する影 | R\*,S,S\*,B | `core/src/checks/rules.rs:2307`（登録`foundation/src/registry.rs:194`） | ずれ0、ぼかし3px以上 | 好 | — |
| 18 | radial-halo | slop | 暗い地の放射状グラデーションの後光 | R\*,S\*,B | `core/src/checks/css_scan.rs:350`（登録`foundation/src/registry.rs:204`） | — | 好 | — |
| 19 | radial-spotlight-glow | slop | 飾りのspotlight | S,B | `core/src/checks/measures.rs:89`（登録`foundation/src/registry.rs:214`） | 実効alpha 0.14以上 | 好 | — |
| 20 | marquee | slop | 自動で横に流れる帯 | R\*,S\*,B | `core/src/checks/css_scan.rs:3022`（登録`foundation/src/registry.rs:224`） | `<marquee>`または無限の横移動keyframes | 文 | — |
| 21 | icon-tile-stack | slop | 見出しの上に積んだアイコンのタイル | S,B | `core/src/checks/rules.rs:1760`（登録`foundation/src/registry.rs:234`） | — | 好 | — |
| 22 | italic-serif-display | slop | 斜体のserifの大見出し | S,B | `core/src/checks/rules.rs:1847`（登録`foundation/src/registry.rs:244`） | h1・h2 | 好 | — |
| 23 | hero-eyebrow-chip | slop | h1の直上の小さな大文字ラベル・pill | S,B | `core/src/checks/rules.rs:2032`（登録`foundation/src/registry.rs:254`） | — | 好 | — |
| 24 | kicker-above-heading | slop | 見出しの上のkicker | S\*,B | `core/src/checks/text_rules.rs:151`（登録`foundation/src/registry.rs:264`） | 14px以下。ブラウザーではDESIGN.mdが名指しした部品を除く | 好 | — |
| 25 | numbered-section-labels | slop・advisory | 小さな番号付きの節ラベル | S\*,B | `core/src/checks/text_rules.rs:331`（登録`foundation/src/registry.rs:274`） | 13px以下、2つ以上 | 好 | — |
| 26 | em-dash-overuse | slop・advisory | em dashの多用 | R\*,S\*,B | `core/src/checks/text_rules.rs:579`（登録`foundation/src/registry.rs:284`） | 8個以上かつ500字に1個以上。日本語の除外は無い | 好 | — |
| 27 | marketing-buzzword | slop | 宣伝の決まり文句 | R\*,S\*（Bなし） | `detect/src/regex_matchers.rs:2950` `BUZZWORDS`（登録`foundation/src/registry.rs:294`） | 英語29句。1件で出る。日本語は対象外 | 文 | — |
| 28 | aphoristic-cadence | slop | 「Xではない。Yだ。」型の警句調 | R\*,S\*（Bなし） | `detect/src/regex_matchers.rs:3049`（登録`foundation/src/registry.rs:304`） | ASCIIの英文だけ。3件以上 | 文 | — |
| 29 | oversized-h1 | slop | 大きすぎるhero見出し | S,B | `core/src/checks/measures.rs:464`（登録`foundation/src/registry.rs:314`） | 72px以上かつ40字以上 | 文 | — |
| 30 | extreme-negative-tracking | slop | 字間を詰めすぎ | S,B | `html/src/quality.rs:1219`（登録`foundation/src/registry.rs:324`） | −0.07em以下。CJKは除く | 客 | — |
| 31 | broken-image | quality | 壊れた・仮の画像 | R,S（Bなし） | `detect/src/regex_matchers.rs:2737`、`html/src/adapters.rs:1966`（登録`foundation/src/registry.rs:334`） | 空・欠落・仮のsrc | 客 | — |
| 32 | script-error | quality・error | 読込み時の未捕捉のscriptのerror | Bのみ | `browser/src/lib.rs:1545`（登録`foundation/src/registry.rs:344`） | 広告系のerrorはadvisory | 客 | 一部（page。`user-journey-acceptance`のconsole確認の案内） |
| 33 | content-hidden-at-rest | quality・error | 静止状態で本文が見えない | Bのみ | `core/src/checks/measures.rs:1065`（登録`foundation/src/registry.rs:354`） | 隠れた文字150字以上かつ30%超 | 客 | 一部（初期） |
| 34 | edge-flush-cards | quality | scrollerの端にカードが接する | Bのみ | `core/src/browser/page_checks.rs:3943`（登録`foundation/src/registry.rs:364`） | — | 客 | — |
| 35 | text-occlusion | quality | 文字が他の要素に覆われる | Bのみ | `core/src/browser/page_checks.rs:5156`（登録`foundation/src/registry.rs:374`） | hit test | 客 | — |
| 36 | first-viewport-column-overflow | quality | 1列が初期表示を引き伸ばす | Bのみ | `core/src/browser/page_checks.rs:5664`（登録`foundation/src/registry.rs:384`） | — | 客 | 一部（初期） |
| 37 | gray-on-color | quality | 色の付いた地の上の灰色の文字 | R,S,B | `core/src/checks/rules.rs:1052`（登録`foundation/src/registry.rs:394`） | — | 文 | 一部（axeのcolor-contrast） |
| 38 | low-contrast | quality | 文字のコントラスト不足 | S,B | `core/src/checks/sampled_contrast.rs:494`、`core/src/browser/visual.rs:4468`（登録`foundation/src/registry.rs:404`） | 4.5:1（大きい文字は3:1）。助言の帯4.2・2.8。画像やグラデーションの上は画面を標本にする | 客 | **重複**（axeのcolor-contrast） |
| 39 | line-length | quality | 行が長すぎる | Bのみ | `core/src/browser/quality.rs:2310`（登録`foundation/src/registry.rs:414`） | 80字＋5。CJKは全角で数える | 文 | — |
| 40 | cramped-padding | quality | 内側の余白が窮屈 | S,B | `html/src/quality.rs:954`（登録`foundation/src/registry.rs:424`） | 縦はmax(4, 0.3×字の大きさ)未満、横はmax(8, 0.5×字の大きさ)未満 | 客 | — |
| 41 | body-text-viewport-edge | quality | 本文が画面の端に接する | Bのみ | `core/src/browser/quality.rs:2770`（登録`foundation/src/registry.rs:434`） | 16px未満（幅480px以下では12px未満） | 客 | — |
| 42 | tight-leading | quality | 行間が狭い | S,B | `html/src/quality.rs:1013`（登録`foundation/src/registry.rs:444`） | 1.3倍未満 | 客 | — |
| 43 | skipped-heading | quality | 見出しの段を飛ばす | S\*,B | `html/src/quality.rs:1285`（登録`foundation/src/registry.rs:454`） | — | 客 | 一部（axeの`heading-order`。ASCが走らせるWCAGのtagには含まれない） |
| 44 | heading-rhythm | quality | 見出しが直前の塊に詰まる | Bのみ | `core/src/browser/page_checks.rs:2645`（登録`foundation/src/registry.rs:464`） | 上下の余白の比 | 文 | — |
| 45 | justified-text | quality | 狭い段の両端揃え | S,B | `html/src/quality.rs:1048`（登録`foundation/src/registry.rs:474`） | 1行45字以下。CJKは除く | 客 | — |
| 46 | straggler | quality・advisory | 最終行の孤立 | Bのみ | `core/src/browser/line_breaks.rs:352`（登録`foundation/src/registry.rs:484`） | CJKは除く | 好 | — |
| 47 | unbalanced-heading | quality・advisory | 見出しの改行の偏り | Bのみ | `core/src/browser/line_breaks.rs:420`（登録`foundation/src/registry.rs:494`） | CJKは除く | 好 | — |
| 48 | tiny-text | quality | 本文が小さすぎる | S,B | `html/src/quality.rs:1081`（登録`foundation/src/registry.rs:504`） | 12px未満、20字超 | 客 | — |
| 49 | undersized-ui-text | quality | 操作部品の文字が小さい | S,B | `core/src/browser/quality.rs:3052`（登録`foundation/src/registry.rs:514`） | 11px（注記は10px） | 客 | — |
| 50 | all-caps-body | quality | 大文字だけの本文 | S,B | `html/src/quality.rs:1158`（登録`foundation/src/registry.rs:524`） | 80字以上 | 客 | — |
| 51 | wide-tracking | quality | 本文の字間が広い | S,B | `html/src/quality.rs:1198`（登録`foundation/src/registry.rs:534`） | 0.05em超。CJKは除く | 文 | — |
| 52 | text-overflow | quality | 内容が箱からあふれる | Bのみ | `core/src/browser/element_checks.rs:6129`（登録`foundation/src/registry.rs:544`） | layoutが要る | 客 | 一部（横） |
| 53 | repeated-container-text | quality | 1つの箱で同じ文が繰り返される | S\*,B | `html/src/page.rs:625`（登録`foundation/src/registry.rs:554`） | 3回以上 | 文 | — |
| 54 | clipped-overflow-container | quality・advisory | 絶対配置の子がoverflowで切れる | S,B | `html/src/adapters.rs:2320`（登録`foundation/src/registry.rs:564`） | — | 客 | — |
| 55 | design-system-font | quality | DESIGN.mdに無い書体 | R,S,B† | `detect/src/design_system.rs:1858`（登録`foundation/src/registry.rs:574`） | DESIGN.mdのYAML frontmatterに`typography.*.fontFamily`が要る | 規 | — |
| 56 | design-system-color | quality・advisory | DESIGN.mdに無い色 | R,S,B† | 同上（登録`foundation/src/registry.rs:584`） | 各channelの許容差6 | 規 | — |
| 57 | design-system-radius | quality・advisory | DESIGN.mdに無い角丸 | R,S,B† | 同上（登録`foundation/src/registry.rs:594`） | 許容差0.5px | 規 | — |
| 58 | design-system-font-size | quality・advisory | DESIGN.mdに無い字の大きさ | R,S（HTMLの文字列だけ）,B† | 同上（登録`foundation/src/registry.rs:604`） | 許容差0.5px | 規 | — |
| 59 | gpt-thin-border-wide-shadow | slop・advisory | 細い枠と広い影の組合せ | S,B | `core/src/checks/measures.rs:957`（登録`foundation/src/registry.rs:614`） | 3枚以上のカード、ぼかし32px以上 | 好 | — |
| 60 | repeating-stripes-gradient | slop・advisory | 縞のrepeating-gradient | S\*,B | `core/src/checks/html_patterns.rs:935`（登録`foundation/src/registry.rs:624`） | 実際に繰り返すもの | 好 | — |
| 61 | codex-grid-background | slop・advisory | 飾りの格子の背景 | R,S\*,B | `core/src/checks/css_scan.rs:270`（登録`foundation/src/registry.rs:634`） | 縦横の細い線、固定の升目 | 好 | — |
| 62 | theater-slop-phrase | slop・advisory | 「〜theater」型の言い回し | S\*,B | `core/src/checks/html_patterns.rs:963`（登録`foundation/src/registry.rs:644`） | 英語27語。日本語は対象外 | 文 | — |

† ブラウザーでは、design-system-\*は`file://`の対象だけに走る。`http(s)`のURLでは、DESIGN.mdを読み込まない（`detect/src/cli.rs`）。

## 集計

- **エンジン**：Bのみが12件。Bの無いものが3件（27・28・31）。
- **種類**：slop 31件、quality 31件。
- **重大度**：advisoryが16件（slop 9件、quality 7件）。errorが2件（32・33）。
- **分類案**：規4、客19、文14、好25。客の19件のうち、既存の検査と重ならないのは13件である（重複の38と、部分的に重なる32・33・36・43・52を除く）。
- **ASCの既存と重複するもの**：38（axeのcolor-contrast）。部分的に重なるものは32・33・36・37・43・52。
- **Stylelint**：ASCは使っていない（`package.json`にも評価のharnessにも無い）。
- **design token検査**：`contract-enforcement`の反例表に観点の案内があるだけで、ASCは検査器を持たない。

## 入力・状態の範囲（静的に読んだ結果）

| 項目 | ブラウザー（B） | 静的HTML（S） |
| --- | --- | --- |
| 幅 | 既定で1幅（1280×800、`browser/src/lib.rs:1002`）。`--viewport`で変えられる（`detect/src/cli.rs:59`）。複数の幅を自動では回さない | layoutが無い |
| ダークモード | 検査しない（light固定、`browser/src/lib.rs:1165`） | `@media`を条件に関係なく全部重ねる（`html/src/quality.rs:289`）。ダークモードやprintの規則が、表示されない状態の指摘を生み得る |
| 動的状態 | 静止状態だけ。hover・focusを強制しない。読込み後にscrollして表示の演出を起こす | hoverはコントラストだけ |
| 実行時CSS | 計算後のstyleを使う | 外部（http）のstylesheetは読まない |
| 日本語 | CJKの判定（`is_cjk_text`）は、字間・両端揃え・改行・行長・書体の規則だけで使う | 同左。文章の規則（27・28・62）は英語だけ |

## 結果の扱い（実装から）

- **exit code**：0は主な指摘なし（advisoryは数えない）、1は対象を検査できなかった、2は指摘あり。一部だけ検査できた場合は1が優先する（`detect/src/cli.rs:1180-1189`）。
- **`--json`**：指摘が無ければ、検査に失敗しても、標準出力は`[]`になる（`detect/src/cli.rs:1222-1223`）。失敗した対象があっても、他の対象の指摘があれば、その指摘だけを出す（`:1190-1193`）。どちらの場合も、失敗を区別できるのはexit codeだけである。
- **`--sarif`**：失敗の時は`executionSuccessful=false`を出す（`detect/src/sarif.rs:8`・`:74`）。
- **`--github`**：指摘の注記だけを出し、失敗の注記を出さない（`detect/src/cli.rs:1194-1199`。指摘が無い時は何も出さない、`:1222-1229`）。

ASCで使う場合は、exit codeとSARIFの`executionSuccessful`を必ず見て、`[]`を合格と読まない。

## 例外・無効化の抜け道（実装から）

- **directiveの書式**：inlineのdirective（`impeccable-disable`）は、注釈の中でなくても行のどこにでも当たる（正規表現が注釈の記号を要求しない、`foundation/src/inline_ignores.rs:15-26`）。rule名の無い`impeccable-disable: 理由`は、`:`より後を理由として捨て、rule名が空なので`*`（全ルール）になる（`:66-80`）。`impeccable-disable`はfile全体に効く（`detect/src/cli.rs:124`の説明）。
- **`.impeccable/config.json`の`ignoreRules`・`ignoreFiles`**：検査の後で指摘を取り除く（`detect/src/cli.rs:1085`、`detect/src/config.rs:859-871`）。除いた件数は報告しない（この経路に件数を数えるcodeが無いことからの推定）。
- **`--report-unused-ignores`で見つからないもの**：rule IDの綴りの誤り（`detect/src/unused_ignores.rs:92-95`・`:111-113`）、そのfileのエンジンでは走らないルールの例外（`:96-99`・`:126-131`）、URLでの検査の例外（`detect/src/cli.rs:129`の説明）。

したがって、例外の設定を変えるだけで、不適合な成果物を「指摘0」にできる。ASCで使う場合は、例外の差分を独立レビューの対象にし、`--no-config --no-inline-ignores`で別に走らせて照合する必要がある（案）。

## 実行が要るため行っていない確認（段階1で行う。ownerが2026-11-29に承認した）

- ルールごとの適合・違反の正例と負例での精度（誤検出・見逃し）。
- 意図的に採用した書体・配色・グラデーション・装飾の誤判定。
- LP・業務画面・高密度ダッシュボード・既存デザインシステムでの誤検出。
- 日本語表示・狭幅・実行時CSSでの実際の挙動。
- 異常終了・timeout・不正な出力の再現。
- 外部通信が無いことの実測。

どれも、エンジンのbinaryを実行しないと確かめられない。計画は[EVAL_PLAN_DRAFT.md](EVAL_PLAN_DRAFT.md)の段階1にある。
