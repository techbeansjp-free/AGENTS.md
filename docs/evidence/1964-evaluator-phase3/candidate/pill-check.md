# 角丸の部品の描画の測定

ピル型（左右の端が半円）など角丸の部品にアイコン・文字を置く・直したら、ブラウザーで描画を測って確かめる。このfileと同じdirectoryの`pill-check.mjs`を使う（依存なし）。

```text
node <このfileのdirectory>/pill-check.mjs <頁のhtml> [--selector <CSS selector>] [--json]
```

- 頁を幅320pxと1280pxで描画する。左の2つの角の半径が高さの半分以上の部品を自動で探す。`--selector`を付けると、指定した要素を測る。
- 部品ごとに次を出す。
  - `iconOffset`：アイコンの箱の中心から左の半円の中心までの差（CSS px、右が正）。0から0.5を超えて離れていれば、アイコンは半円の中心にない。
  - `suggestedPaddingLeft`：アイコンの箱の中心を左の半円の中心に置く`padding-left`（今の値 − `iconOffset`）。
  - `textClearance`：文字（字面の縦の範囲）と部品の外形（角丸を含む）の最短距離。design systemが定める文字と外形の間隔と比べる。
  - `radii`：計算後に使われる4つの角の半径（縮小の後）。
- 測るのは数学的な位置で、見た目の良さではない。既存のdesign system・projectの規定が位置や余白を定めている部品、意図的な非対称、依頼と無関係な部品は、この値に合わせて直さない。
- ブラウザー（Chrome・Chromium・Edge）が見つからない場合は、環境変数`ASC_BROWSER`に実行fileを指定する。
