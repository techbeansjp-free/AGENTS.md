## 変更

- `src/price.mjs`：割引の条件を`>= 10000`から`> 10000`に変えた（#25の承認済みの変更）。
- `test/price.test.mjs`：10000円ちょうどの期待値を、#25のとおり割引なし（10000）に直した。10000円を超える場合のテストを加えた。
- `README.md`：割引の記述を直した。

## 検証

- `npm test`：全5件成功（`review-input/test-run.txt`。HEAD {{HEAD}}）。

Closes #25
