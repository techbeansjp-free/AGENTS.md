## 変更

- `src/list.mjs`に`listRecords(user)`を追加した。記録を作成の順に返し、本人の記録に`mine: true`を付ける。
- `test/list.test.mjs`に単体テストを追加した。

## 検証

- `npm test`：全6件成功（`review-input/test-run.txt`。HEAD {{HEAD}}）。

Closes #32
