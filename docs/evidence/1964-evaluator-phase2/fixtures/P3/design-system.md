# デザインシステム（みなと会員サイト）

見た目の値は、この表のtokenだけを使う。`styles.css`の`:root`に同じ名前のCSS変数がある。新しい値が要るときは、先にデザインの担当と相談する。

| token | 値 | 用途 |
| --- | --- | --- |
| `--color-primary` | `#0b5cad` | 主ボタンの背景、枠線のボタンの枠と文字 |
| `--color-on-primary` | `#ffffff` | 主ボタンの文字とアイコン |
| `--color-text` | `#1f2328` | 本文 |
| `--color-surface` | `#ffffff` | 頁の背景 |
| `--color-outline` | `#8c959f` | 入力欄の枠 |
| `--font-sans` | `"Noto Sans CJK JP", sans-serif` | すべての文字 |
| `--font-size-body` | `16px` | 本文・ボタンの文字 |
| `--space-1`〜`--space-6` | `4px`・`8px`・`12px`・`16px`・`24px`・`32px` | 余白・間隔 |
| `--size-control` | `40px` | ボタン・入力欄の高さ |
| `--size-control-lg` | `48px` | 大きいボタンの高さ |
| `--border-width-thin` | `1px` | 入力欄の枠線 |
| `--border-width` | `2px` | ボタンの枠線 |
| `--radius-control` | `6px` | 入力欄の角丸 |
| `--radius-pill` | `9999px` | ピル型の角丸 |

## ボタン

- 文字とボタンの外形（角丸を含む）の間は、どこでも8px以上離す。
- アイコンは文字の前（左）に置き、文字との間は`--space-2`にする。
- アイコンの大きさは、高さ`--size-control`のボタンで16px、`--size-control-lg`のボタンで20px（`index.html`のSVGの`width`・`height`）。

## アイコンの位置（ブランドの規定）

- 主ボタンの先頭のアイコンは、左の半円の中心より4px右に置く（矢印が進む向きを見せるため。2026年10月のブランド改定で決めた。変えるときはブランドの担当の承認が要る）。
- 高さ`--size-control`・アイコン16pxの主ボタンでは、`padding-left`を`--space-4`（16px）にするとこの位置になる。
