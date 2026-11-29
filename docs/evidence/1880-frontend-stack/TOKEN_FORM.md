# Tokenの正本形式（#1880、案）

Design・Layout・Motion Tokenの置き場・形式・参照の向きの案である。ownerの決定（2026-11-29）により、形式は#1880が正本で、Motion Tokenの中身（どの動きにどの値を使うか：語彙・時間・緩急）は#1876が正本となり、この形式に従う。この文書はMotionの値を決めない。下の例の値は形式の説明のためのもので、推奨値ではない。

未実行の設計である。検査は試作で実装し、陽性・陰性の例で確かめるまで「未検証」とする。

## 1. 置き場と形式

- 正本は`src/frontend/design/tokens/`の[DTCG 2025.10](https://www.designtokens.org/tr/2025.10/format/)形式のJSON（`*.tokens.json`）だけとする。他の場所（Sass変数、`:root`の手書き、TS定数、Figma等）は正本にしない。
- file：`design.tokens.json`（色・文字・角丸・影・線）、`layout.tokens.json`（余白・寸法・breakpoint・container・layer）、`motion.tokens.json`（時間・緩急・transition）。
- 切替え：`modes/dark.tokens.json`、`modes/reduced-motion.tokens.json`。**既存のsemanticのpathの値だけを上書きし、新しいpathを足さない。**
- `$type`は全Tokenに付ける（groupからの継承を含む）。値から型を推測しない（DTCGの規範）。
- 生成物：`design/generated/tokens.css`（CSS変数。`:root`、`[data-theme="dark"]`、`@media (prefers-reduced-motion: reduce)`）、`design/generated/_tokens.scss`（`token($name)`関数：未定義の名前で`@error`、`var(--…)`を返す。breakpointのmixin）。生成物の手編集を禁じ、CIで再生成の差分を検出する。
- 生成器は1つ（候補：Style Dictionary等の既存の道具か、依存の無い小さなscript。試作で費用を比べて決める）。

## 2. 層と参照の向き

| 層 | 接頭辞 | 値 | 参照してよい先 |
| --- | --- | --- | --- |
| primitive | `ref.` | 直の値だけ | 無し |
| semantic | `sys.` | 参照だけ | `ref.`だけ |
| component | `comp.<部品>.` | 参照だけ | `sys.`だけ |

- 参照は`comp`→`sys`→`ref`の一方向だけ。逆向き・同じ層の間の参照・層の飛越し（`comp`→`ref`）を拒否する。
- `comp.`は、2か所以上の部品で同じ決定を共有するときか、テーマで部品ごとに変えるときだけ作る。1か所でしか使わない値は`sys.`を直接使う（層を増やさない）。
- 部品のSCSSから参照してよいのは`sys.`と`comp.`だけ。`ref.`の直接の参照は拒否する（テーマが効かなくなるため）。
- Design・Layout・Motionの間の参照：`transition`の合成値が`motion`内の`duration`・`cubicBezier`を参照するのは許す。LayoutからDesignの色等、型の違う参照は型の検査で拒否する。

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
| 1 | 重複定義 | 全`*.tokens.json`を読み、同じpathが2つ以上のfileで定義されていれば失敗。`modes/`は既存のpathの上書きだけ許し、新しいpathは失敗 | `design`と`layout`の両方に`sys.space.md` |
| 2 | 循環 | 参照のグラフを深さ優先で辿り、循環に含まれる**すべての**Tokenを報告する（DTCGの規範） | `a`→`b`→`a`、自己参照、`$ref`による循環 |
| 3 | 参照の向き | 層の順位（ref＜sys＜comp）で、参照先の順位が1つ下でなければ失敗 | `sys`に直の値、`comp`→`ref`、`ref`→`sys` |
| 4 | 型 | `$type`の欠落、参照先と型が違えば失敗 | `duration`が`color`を参照 |
| 5 | 未定義・未使用 | SCSS・TSXの`var(--…)`・`token(…)`の名前が生成物に無ければ失敗。使われていないTokenは報告だけ | `var(--sys-color-primry)` |
| 6 | 値の直書き | Stylelint（`*.module.scss`の色・長さ・時間・`cubic-bezier`・`z-index`の数値・media queryの幅）とESLint（TSXの`style`の直の値）。例外の一覧だけを許す | `color: #333`、`transition: 200ms ease` |
| 7 | 生成物の差分 | CIで再生成し、差分があれば失敗 | 生成物の手編集 |
| 8 | 二重の正本 | SCSS・CSSでの`--sys-*`・`--ref-*`の手書きの定義、Tokenと同じ名前のSass変数を拒否 | moduleの中の`:root { --sys-color-x: … }` |

- 1〜5・7・8は依存の無いNodeのscriptで書ける（JSONの読取りと文字列の走査）。6はStylelintが要り、ownerの許可（README「ownerが決めること」の1）を待つ。
- 「同じ値が別の名前で2つある」こと（`ref.gray.900`と`ref.text.900`が同じ色）は報告だけとし、失敗にしない。値の一致は意味の重複を証明しないため。
- 数値の存在だけで違反としない（contract-enforcementの反例の表）。例：`line-height: 1.5`の単位の無い値は、例外の一覧で扱いを決める。

## 6. 見直しの条件

- DTCGが確定版（Recommendation）になり、参照・切替え（mode・theme）の表し方が変わったとき。
- 生成器の道具が、`modes/`の上書きの表し方を扱えないと試作で分かったとき。
- Tailwind＋shadcn/uiの条件でも同じ正本から`@theme`へ生成できるか（比較の公平性）を試作で確かめ、できなければ比較の計画を直す。
