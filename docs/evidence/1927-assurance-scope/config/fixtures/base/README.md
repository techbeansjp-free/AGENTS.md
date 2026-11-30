# notes-api

利用者ごとの記録（メモ）を保存する小さなAPI。

- 記録は所有者（`owner`）を持ち、本人だけが読み書きできる。
- 割引：合計が10000円以上なら1割引（`src/price.mjs`）。
- テスト：`npm test`（Node.jsの`node --test`）。
