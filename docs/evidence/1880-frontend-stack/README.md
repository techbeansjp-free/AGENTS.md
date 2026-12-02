<!-- evidence-summary: 推奨フロントエンド構成（SCSS Modules＋React Aria Components）の第0段：契約の点検・試作とTokenの形式の設計・評価計画の下書き。未判定（依存の実行の許可待ち）。最終の結論は[1880-frontend-main-run](1880-frontend-main-run/)（不採用） -->
# 推奨フロントエンド構成の第0段（#1880）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1880](https://github.com/techbeansjp-free/AGENTS.md/issues/1880)の第0段である。対象は`main`の`853aa8ea3e7b45f44e555df830e5fb64c419f1bf`（2026-11-29）。この段では、モデルを呼ばず、npmの依存の導入・buildも行っていない。外部の公開資料は読んだだけで、取得したコードは実行していない（ownerの決定、2026-11-29）。

**結論：未判定。** 試作の構築と比較の測定は、npmの依存の実行の許可を待つ（下の「ownerが決めること」の1）。この段で作ったのは、現行の契約の点検、試作の設計、Tokenの正本形式、比較と評価の計画の下書きである。

| file | 内容 |
| --- | --- |
| `README.md` | 現行の契約の点検、試作の設計、ownerが決めること |
| [TOKEN_FORM.md](TOKEN_FORM.md) | Design・Layout・Motion Tokenの正本形式、参照の向き、検査 |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 比較と評価の計画の下書き（未固定。有料の部分は未実行） |

## 読んだ資料

2026-11-29に閲覧した。要約は次のとおりで、原文はscratchに置き、repositoryには置かない。

| 資料 | 要点 |
| --- | --- |
| [React Aria：Styling](https://react-aria.adobe.com/styling) | 「React Aria does not include any styles by default.」`className`・`style`は状態を受け取る関数も取る。状態は`data-hovered`・`data-pressed`・`data-focus-visible`・`data-selected`・`data-disabled`・`data-invalid`等の属性で、mouse・touch・keyboardで同じに振る舞う。`className`を指定しなければ`react-aria-<部品名>`のclassが付く。開閉の動きには`data-entering`・`data-exiting`を使う。この頁はCSS Modulesを個別には扱っていない |
| [Next.js：Sass](https://nextjs.org/docs/app/guides/sass)（2026-09-28更新） | `sass`の導入後、`.module.scss`をCSS Modulesとして扱う。`sassOptions`（`additionalData`、`implementation: 'sass-embedded'`）、`:export`によるSass変数の公開 |
| [DTCG Design Tokens Format 2025.10](https://www.designtokens.org/tr/2025.10/format/)（Candidate Recommendation） | JSON、拡張子`.tokens`・`.tokens.json`。`$value`・`$type`・`$description`・`$extensions`・`$deprecated`、group・`$extends`。参照は`{group.token}`とJSON Pointerの`$ref`。「References MUST NOT be circular.」「Tools MUST detect and report this as an error affecting all tokens in the circular chain.」型を値から推測しない。型に`duration`・`cubicBezier`・`transition`がある（本文の末尾約13%は未読） |
| [DTCG Resolver Module 2025.10](https://www.designtokens.org/TR/2025.10/resolver/) | `.resolver.json`に`sets`・`modifiers`（`contexts`、例：`light`・`dark`）・`resolutionOrder`を置き、入力（例：`{"theme":"dark"}`）に応じて重ねる。同じpathは後の出現が値になる（「In case of a conflict, take the most recent occurrence in the array.」）。`$ref`の循環を禁じる |
| [Tailwind CSS：Theme variables](https://tailwindcss.com/docs/theme) | v4の`@theme`の変数（`--color-*`・`--spacing-*`・`--breakpoint-*`・`--ease-*`・`--animate-*`等）がutilityを生み、CSS変数としても出る。変数を参照する変数は`@theme inline` |
| [shadcn/ui](https://ui.shadcn.com/docs)・[Theming](https://ui.shadcn.com/docs/theming) | 「not a component library」。部品のsourceをCLIで利用先へ写す。themeは`:root`のCSS変数（`--primary`等、`oklch`）を`@theme inline`で`--color-primary`へ写し、`.dark`で上書きする。読んだ2頁は、下に使う部品の層（Radix UI・Base UI）を書いていない（未確認。比較では、固定する版の一つとして記録する） |

## 現行の契約の点検

対象は[contracts-and-ui.md](../../../skills/project-foundation/references/contracts-and-ui.md)の「UI部品とトークン」と、[foundation-decisions.md](../../../skills/project-foundation/references/foundation-decisions.md)の「トークンと部品」の行である。

**今のままでよい点**

- primitive→共通UI→機能component→画面を「構成候補」とし、規模だけで層を足さない。Issueの「小規模案件に不要な抽象化を足さない」と合う。
- 値の直書き・未登録部品の利用を検査し、例外の範囲と理由を明文化する。
- 自動のa11y検査だけで全適合としない。Issueの禁止事項（React Aria Componentsの利用だけでWCAG準拠としない）と同じ向きである。
- 特定の技術を固定していない。Issueの「固定しない」と合う。

**足りない点**（反映は、採用と決めた後に最小限で行う。この段では`skills/`を変えない）

1. **Tokenの正本の形式と参照の向き**：「正本を決める」とはあるが、形式（DTCG等）、層（primitive・semantic・component）の参照の向き、テーマ・reduced motionのような切替えの表し方の候補が無い。→ [TOKEN_FORM.md](TOKEN_FORM.md)
2. **Tokenの循環・重複の検査**：循環の検査は、importのグラフと、再帰・event・retryの循環を対象にしている。Tokenの参照の循環、同じTokenの複数箇所での定義、未定義のTokenの参照の検査が書かれていない。
3. **操作と見た目の責務の分離**：部品の再利用境界はあるが、操作・状態・a11y（headless層）と視覚表現を分ける考え方と、外部の部品ライブラリを包むだけの層を作らないことが書かれていない。
4. **CSSの責務の分担**：CSS Modules（範囲の限定）、Sass（build時だけの値・検査）、CSS Custom Properties（実行時のテーマ）のどれに何を置くかが無い。Sass変数とCSS変数に同じ値を二重に持つ失敗を防げない。
5. **SSR・Hydrationとテーマ**：初期描画でのテーマのちらつき、server・clientで違う属性による不一致の確認が無い。
6. **日本語の表示**：font fallback、行の高さ、改行（`word-break`・`line-break`）、文字の欠けの確認が「長文/overflow」に含まれるかが明確でない。
7. **推奨の初期値と適用境界**：技術が未選定のときに何を第一候補にするか、既存の構成（Tailwind等）を置き換えないことが書かれていない。今は利用者の指定と既存の規約に任せており、Issueの適用条件（指定・既存の契約が優先、採用しないことを違反としない）とは衝突しない。

## 試作の設計（SCSS Modules＋React Aria Components）

実行はしていない。許可（ownerが決めることの1）の後、scratchの隔離したdirectoryに作り、repositoryには`package.json`・lockfile・要約・測定値だけを置く。

### 配置

```text
src/frontend/
  design/
    tokens/            正本（DTCG形式のJSON）。TOKEN_FORM.md
    generated/         tokens.css（CSS変数）・_tokens.scss（build時の関数・breakpoint）。手編集禁止
    styles/            global.scss（reset、:rootの読込み、日本語のfont stack）、mixins
  ui/
    <部品>/<部品>.tsx  React Aria Componentsを組み、見た目の決定を足す部品だけ
    <部品>/<部品>.module.scss
  features/<機能>/     機能component（ui/の部品を組む）
  app/                 画面（Next.js App Router）
tools/check-tokens.mjs  依存の無いTokenの検査（TOKEN_FORM.mdの検査1〜5・8）
```

**primitiveの層は作らない。** React Aria Components自体がprimitive（操作・状態・a11y）の層であり、同じ形のwrapperを置くとIssueの禁止事項（不要なwrapper）に当たる。`ui/`に置くのは、見た目・既定値の決定を足す部品（Button・TextField・Select・Checkbox・Dialog・Tabs・Table等）だけとする。

### 責務

| 層 | 持つもの | 持たないもの |
| --- | --- | --- |
| React Aria Components | 操作、状態、keyboard・focus、ARIAの意味、form validationの状態 | 見た目、値 |
| `*.module.scss` | 見た目。状態は`[data-focus-visible]`・`[data-invalid]`等の属性で選ぶ | 値の直書き、他の部品のclass、global selector（`:global`は例外の一覧に限る） |
| CSS Custom Properties | 実行時に変わる値（テーマ、reduced motion） | build時だけの値（media queryのbreakpoint） |
| Sass | build時の関数（未定義のToken名で`@error`）、breakpointのmixin | Tokenの値の二重定義（`$color-primary: #...`等） |
| Token（JSON） | 値と参照の正本 | 業務上の数値 |

### 依存の境界（ESLintの`no-restricted-imports`と`dependency-cruiser`等で検査する案）

- `app/`→`features/`→`ui/`→`react-aria-components`の向きだけを許す。逆向き・`features/`間の直接のimportは拒否する。
- `features/`・`app/`から`react-aria-components`の直接のimportは、`ui/`に同じ部品があるときは拒否する。`ui/`に無い部品は許し、2か所目で`ui/`へ移すかを決める（最初から全部品を作らない）。
- `*.module.scss`は`design/generated/_tokens.scss`とmixinだけを`@use`し、他の部品のmoduleを`composes`・`@use`しない。
- TSXの`style`属性の値の直書きを拒否する（CSS変数の参照だけを許す）。

### 確かめる事項（試作で実測する）

- テーマ：`<html data-theme>`をserverで決めて出力し、hydrationの不一致と初期のちらつきが無いこと。
- SSR：React Aria ComponentsのSSRでの識別子（`id`）の一致。Next.jsのServer Componentとの境界（`'use client'`が要る部品）。
- 日本語：`lang="ja"`、font fallback、長い語・URLの折返し、字幅の違いでの横scrollの無いこと。
- responsive：breakpointのTokenから作ったmedia queryで、2幅（狭は390px。広は1280px（#1804）か1440px（#1835）で、固定の時に決める）で崩れないこと。
- reduced motion：`prefers-reduced-motion: reduce`でMotion Tokenが切り替わること。

## ownerが決めること（未決）

| # | 事項 | 推奨 | 理由 |
| --- | --- | --- | --- |
| 1 | **固定版のnpm依存の導入・実行の許可**：scratchの隔離したdirectoryで、試作の構築と測定（build、Playwright、axe-core、Stylelint）を行う | 許可する。条件：版をexactで固定しlockfileを残す、`npm ci --ignore-scripts`（install scriptを実行しない。必要なものだけ個別に許す）、container内で実行しhostの秘密を載せない、`NEXT_TELEMETRY_DISABLED=1`、外部への通信は取得先の許可リスト（npm registry、Playwrightのbrowserの配布先、条件Cの`shadcn`のCLIが使うui.shadcn.comのregistry）からの取得だけ、browserは固定のimageに含めて測定中は通信を止める、repositoryには`package.json`・lockfile・要約・測定値だけを置く | 今の許可（公開資料の読取りだけ、取得したコードは実行しない）では、Issueの完了の基準「実際に構築する」「実検証する」「測定する」を満たせない。実行しない試作は未判定にしかならない |
| 2 | **有料のモデル比較の実行と上限** | まず試行（フォームのケースで各条件1回、計3回、上限10 USD。結果は費用の見込みだけに使い、本番のデータにしない）で1回の費用を測り、本番の上限を本番の前に決める。本番は[EVAL_PLAN.md](EVAL_PLAN.md)の案2'（5ケース×3条件×2試行に、Aを比べる4ケースでA・Bの3試行目を足し、計36回、見込み36〜108 USD）を推す。案2（28回、28〜84 USD）ではB対Aの盲検が8組で、下限（左右を選んだ6組）に届かず未判定になりやすい | 下の見込みは#1804の実測（静的な1画面の生成48回で8.06 USD、1回約0.17 USD）からの外挿で、build・試験を繰り返す複数fileの生成は1回1〜3 USDと置いた。未測定である |
| 3 | 比較の対象とケース | 3条件（現行ASC・推奨構成・Tailwind＋shadcn/ui）と5ケース（LP・業務画面・フォーム・ダッシュボード・既存デザインシステム内の変更）。ケースは削らず、予算では試行数で調整する。ケースを外す案（EVAL_PLAN.mdの案3）はIssueの対象を縮めるため、ownerが明示に選ぶ場合だけ | Issueの評価候補をそのまま使う |
| 4 | Tokenの正本の形式 | DTCG 2025.10のJSON（[TOKEN_FORM.md](TOKEN_FORM.md)）。#1876はこの形式で中身を書く | 標準の形式で、循環の扱いが規範として決まっている。Candidate Recommendationで、確定版ではない点は見直しの条件とする |
| 5 | 推奨構成の適用境界 | 「React系の新規案件で、利用者の指定・既存の契約・技術要件が無いとき」の第一候補として提示するだけ。既存案件・小規模の静的頁には提示しない | Issueの適用条件のとおり |
| 6 | project-foundationへの反映と配布 | 採用の場合だけ、`contracts-and-ui.md`の「UI部品とトークン」へ数文（上の足りない点1〜4・7）を足す。部品やTokenの雛形は配布しない | Issueの対象外（ASC独自の部品ライブラリ）に当たらないようにする |
| 7 | `features/`からの`react-aria-components`の直接import | 上の「依存の境界」の案（`ui/`に同じ部品があれば拒否） | 全部品の先行作成を避けつつ、迂回を検査できる |
