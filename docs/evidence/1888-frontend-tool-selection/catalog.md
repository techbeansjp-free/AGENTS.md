# 17の技術の能力別の分類（#1888）

[README](README.md)の固定点（各repositoryのcommit）に対する記録である。版の列はrepositoryのHEADの`package.json`の値で、npmの公開版とは一致しないことがある（未確認）。「確認」は固定したcommitのfileを読んで確かめたこと、「既存」は既存の評価記録からの引用、「未確認」は読んでいないことを示す。人気・starの数は判断に使っていない。

**公式資料**：各技術の出典は、[README](README.md)の表の固定commitのfile（`README.md`・`package.json`・LICENSE・記載したpath）である。公式の文書サイトは、#1880（React Aria Styling・shadcn/ui・Tailwind Theme）と#1876（モーションの出典）で読んだ頁のほかは読んでいない（未確認）。各技術の公式の文書は、repositoryの`README.md`が案内する頁とする。

## 1. 能力の分類と所在

Issueに挙がった能力ごとに、17の技術のどれが当たるか、React Aria Components（RAC。#1880の推奨の初期値）が同じ能力を持つかを並べる。RACの列は`adobe/react-spectrum` `aadf9e27`の`packages/react-aria-components/exports/`の一覧（1.22.1）による。

| 能力 | 17の技術 | RACの同じ能力 | 17の外の候補（名前だけ。調べていない） |
| --- | --- | --- | --- |
| デザインの知識 | UI UX Pro Max | なし | #1867の候補（不採用）、#1874のImpeccable |
| デザインの制作 | Penpot | なし | Figma（非OSS） |
| UIの基盤（操作・状態・a11y） | Radix UI、shadcn/ui（部品の写し） | あり（部品の一式） | Base UI |
| スタイリング | Tailwind CSS | なし（見た目を持たない） | SCSS Modules（#1880の案B） |
| アイコン | Lucide | なし | — |
| モーション | Motion、Magic UI（Motionを使う装飾部品） | 一部（`data-entering`・`data-exiting`は#1880で読んだReact Aria Stylingの頁、`SharedElementTransition`は今回の`exports/`の一覧） | CSSのtransition（#1876のカタログ）、View Transitions（名前だけ。未調査） |
| 位置の制御（popover等） | Floating UI | あり（Popover・Tooltip・Menuの位置。独自の実装） | — |
| 通知（toast） | Sonner | あり。ただし`UNSTABLE_Toast`（不安定のAPI） | — |
| 検索・command menu | cmdk | あり（`Autocomplete`＋`Menu`・`ListBox`）。shadcn/uiのReact Aria版の`command`はcmdkではなくRACで作られている（確認） | — |
| カルーセル | Embla Carousel | なし | — |
| ドラッグ操作 | dnd kit | あり（`useDragAndDrop`・`useDrag`・`useDrop`、`DropZone`。GridList・ListBox・Table・Treeで使う） | — |
| データ可視化・グラフ | Recharts | なし | — |
| 3D | なし | なし | three.js等（未調査） |
| データグリッド | なし | 一部（`Table`、列幅の変更、`Virtualizer`） | TanStack Table等（未調査） |
| 仮想スクロール | なし | あり（`Virtualizer`） | TanStack Virtual等（未調査） |
| リッチテキスト | なし | なし | Tiptap・Lexical等（未調査） |
| 地図 | なし | なし | MapLibre等（未調査） |
| フォーム | なし（Radixに`form`の部品） | あり（`Form`・`FieldError`・各入力、検証の状態） | React Hook Form等（未調査） |
| 部品の目録・状態の確認 | Storybook | なし | — |
| a11yの自動検査 | axe-core | なし | — |
| ブラウザーでの実操作・測定 | Playwright | なし | — |

**3D・データグリッド・リッチテキスト・地図は17の技術に含まれない。** 候補の調査は未実施で、この版ではその能力の選定を「未判定」とする（必要になった時点で別に調べる）。

## 2. 技術ごとの整理

「適用」「不適用」は、ASCの利用者が技術を選ぶときの条件の案である。どれも、利用者の指定と既存の規約（project契約）が先にあり、それと衝突する場合は既存を優先する（#1880の決定と同じ）。

### デザインの知識

**UI UX Pro Max**（`nextlevelbuilder/ui-ux-pro-max-skill`、MIT、CLI `ui-ux-pro-max-cli` 2.5.0）
- 目的・能力：Agent向けのSkill。CSVのデータ（style 80、配色 194、文字の組合せ 74、UXの規則 141、23のstack等）を`scripts/search.py`で検索し、design systemを出力する（DTCGのtokenの出力を含む）。`data-provenance.json`に出典と確認日（`verifiedAt`）、鮮度の規則（`manual-verifiedDays: 365`、`needs-reviewDays: 90`）を持つ（確認）。
- 同梱の`stack/`は、`.mcp.json`で`@playwright/mcp@latest`・`chrome-devtools-mcp@latest`・`shadcn@latest mcp`を`npx -y`で起動し、`scripts/setup.sh`が`npm install`・`npx --yes ui-ux-pro-max-cli init`・`npx playwright install`を実行する（確認）。版を固定しない実行と、外部Skillの自動導入である。
- 適用：ASCが同じ形の知識を書くときの**出典と鮮度の管理の型**として参照する（本文・CSVを写さない）。
- 不適用：Skillとしての同梱・導入（Issueの禁止事項「外部Skillをそのまま同梱」）。`search.py`の実行（取得したコードの実行。今の許可の外）。`stack/`の構成（版の未固定、MCPの自動起動、`/design-review`の自己評価はASCの独立レビューの代わりにならない）。
- 代替：#1878の領域別の知識の案（案A・C）、#1874のImpeccableの知識の書き直し。
- 制約：英語の知識。Google Fontsのlicenseのデータを持つ（`google-font-licenses.json`）が、内容の正しさは未確認。

### デザインの制作

**Penpot**（`penpot/penpot`、MPL-2.0、MCP server `@penpot/mcp` 2.19.1）
- 目的・能力：OSSのデザインツール。self-host（Docker等）、access tokenで使うAPI、webhook、Plugin API、design token（DTCG形式、`get-file-tokens`のRPC）、公式のMCP server（確認）。
- 適用：利用者の組織がデザインをPenpotで管理しており、画面の実装でdesign token・部品の仕様を読む必要があるとき。
- 不適用：デザインの無い案件で、ASCが制作のためにPenpotを新たに要求すること（ASC独自のデザインエディタは対象外）。
- 代替：tokenのJSON（DTCG）を利用先のrepositoryに置き、Penpotを経ない（#1880のTOKEN_FORM）。
- 制約・利用の方式は[integration.md](integration.md)の「Penpotの利用の方式と権限の分離」。

### UIの基盤

**Radix UI**（`radix-ui/primitives`、MIT、`radix-ui` 1.8.1）
- 目的・能力：見た目を持たないReactの部品（dialog・menu・popover・select・tabs・toast等）。位置の制御は`@floating-ui/react-dom`に依存する（`packages/react/popper`、確認）。
- 適用：既存のprojectがRadix（またはRadix版のshadcn/ui）を使っているとき。
- 不適用：RACを使うprojectへの併用（同じ能力の二重化）。
- 代替：RAC、Base UI。
- 制約：HEADの最終commitは2026-10-14。shadcn/uiのrepositoryに`skills/migrate-radix-to-base`がある（確認。Base UIへの移行の手順。shadcn/ui側の移行の動きで、Radixの保守の状態の根拠にはしない）。

**shadcn/ui**（`shadcn-ui/ui`、MIT、CLI `shadcn` 4.23.1）
- 目的・能力：「部品のlibraryではない」。部品のsourceをCLIで利用先へ写す（既存、#1880）。HEADの`apps/v4/registry/bases.ts`は下の層として**Base UI・React Aria・Radix UIの3つ**を持つ（確認）。React Aria版でも、carouselはEmbla、chartはRecharts、通知はSonnerを使い、commandはRACで作る（`bases/aria/ui/*.tsx`のimport、確認）。
- 代替：下の層（RAC・Radix・Base UI）を直接使い、見た目はprojectのstylingで作る（#1880の案B）。
- 適用：既存のTailwindのprojectで部品を増やすとき。React Aria版は、RACを使いつつTailwindを使うprojectの候補（未検証。#1880の試作Cは`-b radix`だった）。
- 不適用：SCSS Modulesのproject（Tailwindが前提）。Tokenを経ない値（#1880の試作Cで54件、すべて写した部品のsource）を許さない規約のprojectでは、写した後の直しが要る。
- 制約：CLIの依存に`@modelcontextprotocol/server`（`shadcn mcp`）、`@dotenvx/dotenvx`、`undici`、`open`、`execa`がある（確認）。registryから外部のfileを取得して書き込む。第三者のregistryの項目は任意のfileを含み得る。供給網は[integration.md](integration.md)。

### スタイリング

**Tailwind CSS**（`tailwindlabs/tailwindcss`、MIT、4.3.5、依存なし）
- 目的・能力：utility classのCSS。v4の`@theme`の変数がutilityとCSS変数を生む（既存、#1880）。
- 適用：既存のTailwindのproject。利用者がTailwindを指定したとき。
- 不適用：既存のSCSS・CSS Modulesのprojectへの追加（置き換えない。#1880の決定）。
- 代替：SCSS Modules（#1880の案B）。
- 制約：既定のthemeの値がTokenを経ない値になる（#1880の試作Cで49件）。Tokenに結び付ける設定と直書きの検査が要る。

### アイコン

**Lucide**（`lucide-icons/lucide`、ISC。一部のiconはFeather由来でMIT、確認）
- 目的・能力：SVGのicon集。`lucide-react`等。
- 適用：icon集が決まっていないprojectで、線のiconが要るとき。
- 不適用：既存のicon集・ブランドのiconがあるとき。
- 代替：プロジェクトのSVG、他のicon集（未調査）。
- 制約：ISCとMITの表示が要る（再配布するとき）。iconだけのbuttonには名前（`aria-label`等）が要る。これはiconの集合ではなく実装の責務。

### モーション

**Motion**（`motiondivision/motion`、MIT、`motion` 14.14.0。依存`framer-motion`・`motion-dom`・`motion-utils`）
- 目的・能力：JSとブラウザーのAPIを組み合わせた動きのlibrary。有料のMotion+（例・Motion UIのsource、MotionScore、一部のAPI）がある（READMEの記載、確認）。
- 適用：CSSのtransitionで表せない動き（gesture、layoutの移動、springの連続）が要るとき。
- 不適用：開閉・hoverの短い動き（CSSのtransitionで足りる語彙は#1876のカタログ。RACの部品の開閉は`data-entering`・`data-exiting`で選べる、#1880）。
- 代替：CSS、Web Animations API・View Transitions（名前だけ。未調査）。
- 制約：有料の部分は無料の範囲の外。reduced motionの扱いは利用側の責務（#1876のVERIFY）。

**Magic UI**（`magicuidesign/magicui`、MIT）
- 目的・能力：shadcn/uiのregistryの形の装飾部品。`apps/www/registry.json`の258項目のうち31がMotionに依存（確認）。`skills/magic-ui`（Agent向けのSkill）を同梱（確認）。
- 適用：LPの見せ場で、装飾の動きを利用者が求めたとき。
- 不適用：業務画面（#1878の反例：LPの表現を業務画面に当てない）。#1889の画一性の抑制の対象（同じ装飾への収束）と衝突し得る。
- 代替：#1876の語彙からの自作。
- 制約：shadcn/uiのregistryの形で配る（Tailwindが前提と推定。部品のsourceは読んでいない）。有料の版の有無は未確認（このrepositoryでは確かめていない）。

### 位置の制御・通知・検索・カルーセル・ドラッグ

**Floating UI**（`floating-ui/floating-ui`、MIT、`@floating-ui/react` 0.27.20）
- 目的・能力：浮かぶ要素の位置の計算と、操作（dismiss・focus）のhook。
- 適用：RAC・Radixの部品に無い、独自の浮かぶ要素を作るとき。
- 不適用：RACのPopover・Tooltip・Menuで足りるとき（RACは独自の位置の実装を持つ）。Radixは内部で既に使っている。
- 代替：RAC・Radixの部品の位置の制御、CSSのanchor positioning（名前だけ。未調査）。
- 制約：`@floating-ui/react`は0.x（API変更の可能性）。

**Sonner**（`emilkowalski/sonner`、MIT、2.0.8、依存なし）
- 目的・能力：toastの通知。
- 適用：Tailwind・shadcn/uiのproject（shadcn/uiの`sonner`はRadix版・React Aria版とも同じSonnerを使う、確認）。RACのprojectで、`UNSTABLE_Toast`の不安定さを避けたいとき。
- 不適用：RACの`UNSTABLE_Toast`で足り、その不安定さをprojectが受け入れるとき。
- 代替：RACの`UNSTABLE_Toast`、既存の通知の部品、画面内の状態表示（`role="status"`等）。
- 制約：screen readerへの通知・focusの扱いは未確認（この版では読んでいない）。最終commitは2026-08-10。

**cmdk**（`dip/cmdk`、MIT、1.1.1。依存`@radix-ui/react-dialog`等）
- 目的・能力：command menu、検索の絞込み。
- 適用：Radix版のshadcn/uiのproject。
- 不適用：RACのproject（`Autocomplete`で作れる。shadcn/uiのReact Aria版も使っていない）。
- 代替：RACの`Autocomplete`＋`Menu`・`ListBox`、既存の検索の欄。
- 制約：最終commitは2025-10-28（約13か月）。Radixのdialogに依存し、RACと併用すると部品の層が二重になる。

**Embla Carousel**（`davidjerleke/embla-carousel`、MIT。HEADは9.0.0-rc04）
- 目的・能力：見た目を持たないカルーセル。
- 適用：カルーセルが要求にあるとき（RACにカルーセルは無い）。
- 不適用：自動で進むカルーセルを根拠なく足すこと（WCAG 2.2.2の停止の操作、#1876）。
- 代替：一覧・grid（カルーセルにしない）、CSSのscroll snap（名前だけ。未調査）。
- 制約：HEADはrelease candidate。安定版の採用時は版を固定し、a11y（ボタンの名前、現在位置の通知）は利用側で作る（未確認）。

**dnd kit**（`clauderic/dnd-kit`、MIT。HEADは新しいpackage群`@dnd-kit/react` 0.5.3・`@dnd-kit/dom`等）
- 目的・能力：drag and dropの道具。pointer・touch・keyboardのsensor、ARIAとlive regionの既定（READMEの記載、確認）。
- 適用：自由な配置、collectionの外のdrag（board・canvas）。
- 不適用：RACのGridList・ListBox・Table・Treeの並べ替えで足りるとき（`useDragAndDrop`。RACのkeyboardでのdragはこの版では確かめていない）。
- 代替：RACの`useDragAndDrop`、上下のbuttonによる並べ替え（dragに頼らない操作）。
- 制約：HEADの新しいpackageは0.x。旧来の`@dnd-kit/core`との関係はこの版では確かめていない（未確認）。dragだけに頼らない操作（WCAG 2.5.7）は利用側で用意する。

### データ可視化

**Recharts**（`recharts/recharts`、MIT、3.11.2）
- 目的・能力：SVGのグラフ。依存は10（`@reduxjs/toolkit`・`immer`・`react-redux`・`victory-vendor`等、確認）。
- 適用：ダッシュボードの標準的なグラフ（折れ線・棒・円等）。
- 不適用：表で足りる数値の提示、大量の点（SVGの性能。未測定）。
- 代替：表、他のlibrary（未調査）。
- 制約：依存の数とbundleの大きさ（未測定）。色だけに頼らない区別・代替の表は利用側の責務。

### 検証

**Storybook**（`storybookjs/storybook`、MIT。HEADは`next`の11.0.0-rc.1）
- 目的・能力：部品の目録と状態の確認、story単位の試験（`addon-a11y`）。Agent向けに`storybook tools`のCLIとMCP addon、`automigrate skills`（Skill fileをrepositoryへ書く）がある（READMEの記載、確認）。
- 適用：部品が多く、状態の組合せを部品単位で確かめたいproject。
- 不適用：画面数の少ない案件（保守の費用が上回る）。ASCの完了の判定の代わり（`storybook tools review create`は外部への公開）。
- 代替：画面単位の実操作（Playwright・`user-journey-acceptance`）、部品の試験（projectの試験の仕組み）。
- 制約：telemetryは既定で有効（`disableTelemetry`の設定・環境変数で止める。`code/core/src/telemetry`、確認）。

**axe-core**（`dequelabs/axe-core`、MPL-2.0、4.14.1）
- 目的・能力：DOMに対するa11yの規則の自動検査。
- 既存の利用：#1807以降の評価のharness、#1880の測定（4.13.x）、#1874（既存の検査との重なり）。新たに調べた点は無い。
- 適用：画面・部品のa11yの自動検査の下限（評価の層1、projectの試験）。
- 不適用：WCAGの全適合の判定（`contracts-and-ui.md`：自動検査だけで全適合としない）。審美・デザインの質の判定。
- 代替：Storybookの`addon-a11y`（axe-coreを使うかは未確認）、#1874のImpeccable（`low-contrast`だけ重なる）。
- 制約：MPL-2.0（file単位のcopyleft。変更したMPLのfileを配布する場合はそのfileのsourceを提供する。変更せずに使う・配る場合は表示の維持。法的な判断ではない）。

**Playwright**（`microsoft/playwright`、Apache-2.0、HEADは1.66.0-next。NOTICEにPuppeteer由来の記載）
- 目的・能力：browserの自動操作と測定（keyboard・focus・描画・性能）。
- 既存の利用：#1807・#1835・#1880の測定、`user-journey-acceptance`の実操作。新たに調べた点は無い。
- 適用：実操作での受入、評価の層1の測定。
- 不適用：完了の判定そのもの（ASCの受入条件と独立レビューが持つ）。
- 代替：projectが既に使う他のE2Eの道具（未調査）。
- 制約：browserの取得は外部通信（#1880では固定のimageに含めて止めた）。`@playwright/mcp`は別のrepositoryで、この版では固定していない。
