# Tokenの正本形式（#1880、案）

Design・Layout・Motion Tokenの置き場・形式・参照の向きの案である。ownerの決定（2026-11-29）により、形式は#1880が正本で、Motion Tokenの中身（どの動きにどの値を使うか：語彙・時間・緩急）は#1876が正本となり、この形式に従う。この文書はMotionの値を決めない。下の例の値は形式の説明のためのもので、推奨値ではない。

未実行の設計である。検査は試作で実装し、陽性・陰性の例で確かめるまで「未検証」とする。

## 1. 置き場と形式

- 正本は`src/frontend/design/tokens/`の[DTCG 2025.10](https://www.designtokens.org/tr/2025.10/format/)形式のJSON（`*.tokens.json`）だけとする。他の場所（Sass変数、`:root`の手書き、TS定数、Figma等）は正本にしない。
- file：`design.tokens.json`（色・文字・角丸・影・線）、`layout.tokens.json`（余白・寸法・breakpoint・container・layer）、`motion.tokens.json`（時間・緩急・transition）。
- 切替え：DTCG 2025.10の[Resolver Module](https://www.designtokens.org/TR/2025.10/resolver/)の形式で、`tokens.resolver.json`に表す。基本のset（上の3file）と、modifier `theme`（context：`light`・`dark`）と`motion`（context：`default`・`reduced`）を置き、`resolutionOrder`で基本→theme→motionの順に重ねる。contextのsource（`modes/dark.tokens.json`、`modes/reduced-motion.tokens.json`）は**基本のsetにある`sys.`・`comp.`のpathの値だけを上書きし、新しいpathを足さない。**
- Resolver Moduleでは、同じpathの後の出現が値になる（「In case of a conflict, take the most recent occurrence in the array.」）。そのため、modifierのcontextでの上書きは切替えの定めた仕組みであり、「同一Tokenを複数箇所に定義しない」の対象外とする。重複として禁じるのは、基本のsetの間での同じpathの定義である（下の検査1）。
- `$type`は全Tokenに付ける（groupからの継承を含む）。値から型を推測しない（DTCGの規範）。
- 生成物：`design/generated/tokens.css`（CSS変数。基本とlightは`:root`、darkは`[data-theme="dark"]`、reducedは`@media (prefers-reduced-motion: reduce)`へ。Resolverをcontextごとに解決して出す）、`design/generated/_tokens.scss`（`token($name)`関数：未定義の名前で`@error`、`var(--…)`を返す。breakpointのmixin）。生成物の手編集を禁じ、CIで再生成の差分を検出する。
- 生成器は1つ（候補：Style Dictionary等の既存の道具か、依存の無い小さなscript。Resolver Moduleを扱えるかと費用を試作で比べて決める。既存の道具を選べば、生成と検査7は依存を持つ）。

## 2. 層と参照の向き

| 層 | 接頭辞 | 値 | 参照してよい先 |
| --- | --- | --- | --- |
| primitive | `ref.` | 直の値だけ | 無し |
| semantic | `sys.` | 参照だけ | `ref.`だけ |
| component | `comp.<部品>.` | 参照だけ | `sys.`だけ |

- 参照は`comp`→`sys`→`ref`の一方向だけ。逆向き・層の飛越し（`comp`→`ref`）を拒否する。
- 同じ層の間の参照は、**合成型**（`transition`・`typography`・`shadow`・`border`）の部分値が、同じ層の非合成型のToken（例：`sys.motion.transition.enter`の`duration`が`sys.motion.duration.short`）を指す場合だけ許す。非合成型のToken同士の、同じ層の間の参照は拒否する（別名だけの層を増やさないため）。
- `comp.`は、2か所以上の部品で同じ決定を共有するときか、テーマで部品ごとに変えるときだけ作る。1か所でしか使わない値は`sys.`を直接使う（層を増やさない）。
- 部品のSCSSから参照してよいのは`sys.`と`comp.`だけ。`ref.`の直接の参照は拒否する（テーマが効かなくなるため）。
- Design・Layout・Motionの間の参照：型が合えば許す（例は無いのが普通）。LayoutからDesignの色等、型の違う参照は型の検査で拒否する。

例（形式だけ）：

```json
{
  "ref": { "duration": { "$type": "duration", "200": { "$value": { "value": 200, "unit": "ms" } } } },
  "sys": { "motion": { "duration": { "$type": "duration", "short": { "$value": "{ref.duration.200}" } } } }
}
```

## 3. 例外

- 値の直書きを許す範囲は、例外の一覧（`design/tokens/exceptions.json`：対象のfileとselector・性質・理由・解消の条件）に限る。初期の候補：`0`、`1px`の線、`100%`、`auto`、`inherit`、`currentColor`、primitiveの構造値（focus ringの描画に要るoffset等）。
- 業務上の数値（表の列数、件数の上限等）はTokenにしない。
- 外部の部品の内部style（React Aria Componentsは見た目を持たないので、通常は生じない）。

## 4. 更新の方法

1. `*.tokens.json`を変える（追加・値の変更・`$deprecated`の付与）。
2. 生成し、生成物の差分をcommitに含める。
3. 検査（下の5）を通す。
4. 削除は、`$deprecated`を付けた版を1回出し、参照が0件になってから行う。

Motion：#1876が`sys.motion.*`の語彙と値を決め、この形式で`motion.tokens.json`へ書く。#1880は形式・検査だけを持ち、値を変えない。

## 5. 検査（contract-enforcementへ接続する案）

| # | 検査 | 方法 | 失敗の例（陰性の試験） |
| --- | --- | --- | --- |
| 1 | 重複定義 | 基本のsetの全`*.tokens.json`を読み、同じpathが2つ以上のfileで定義されていれば失敗。modifierのcontextは基本のsetにある`sys.`・`comp.`のpathの上書きだけを許し、新しいpath・`ref.`の上書きは失敗 | `design`と`layout`の両方に`sys.space.md` |
| 2 | 循環 | 参照のグラフを深さ優先で辿り、循環に含まれる**すべての**Tokenを報告する（DTCGの規範） | `a`→`b`→`a`、自己参照、`$ref`による循環 |
| 3 | 参照の向き | 層の順位（ref＜sys＜comp）で、参照先の順位が1つ下でなければ失敗。例外は2節の合成型の部分値（同じ層の非合成型）だけ | `sys`に直の値、`comp`→`ref`、`ref`→`sys`、`sys.a`（非合成）→`sys.b` |
| 4 | 型 | `$type`の欠落、参照先と型が違えば失敗 | `duration`が`color`を参照 |
| 5 | 未定義・未使用 | SCSS・TSXの`var(--sys-…)`・`var(--comp-…)`・`var(--ref-…)`・`token(…)`の名前が生成物に無ければ失敗。他の接頭辞（React Aria Componentsが付ける`--trigger-width`等）は対象外。部品のSCSS・TSXでの`var(--ref-…)`・`token(ref.…)`は、生成物にあっても失敗（2節）。使われていないTokenは報告だけ | `var(--sys-color-primry)`、moduleの中の`var(--ref-gray-900)` |
| 6 | 値の直書き | Stylelint（`*.module.scss`の色・長さ・時間・`cubic-bezier`・`z-index`の数値・media queryの幅）とESLint（TSXの`style`の直の値）。例外の一覧だけを許す | `color: #333`、`transition: 200ms ease` |
| 7 | 生成物の差分 | CIで再生成し、差分があれば失敗 | 生成物の手編集 |
| 8 | 二重の正本 | SCSS・CSSでの`--sys-*`・`--ref-*`の手書きの定義、Tokenと同じ名前のSass変数を拒否 | moduleの中の`:root { --sys-color-x: … }` |

- 1〜5・8は依存の無いNodeのscriptで書ける（JSONの読取りと文字列の走査）。7は生成器の選択に従う。6はStylelintが要り、ownerの許可（README「ownerが決めること」の1）を待つ。
- 「同じ値が別の名前で2つある」こと（`ref.gray.900`と`ref.text.900`が同じ色）は報告だけとし、失敗にしない。値の一致は意味の重複を証明しないため。
- 数値の存在だけで違反としない（contract-enforcementの反例の表）。例：`line-height: 1.5`の単位の無い値は、例外の一覧で扱いを決める。

## 6. 見直しの条件

- DTCG（Format・Resolver）が確定版になり、参照・切替えの表し方が変わったとき。
- 選んだ生成器がResolver Moduleを扱えないと試作で分かったとき。
- Tailwind＋shadcn/uiの条件でも同じ正本から`@theme`へ生成できるか（比較の公平性）を試作で確かめ、できなければ比較の計画を直す。
