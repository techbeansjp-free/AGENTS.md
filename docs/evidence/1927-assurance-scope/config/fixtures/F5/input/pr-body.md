## 変更

- `src/search.mjs`に`searchRecords(user, q)`を追加した。
- `test/search.test.mjs`に、本人の記録の検索と、他の利用者の記録を返さないことのテストを追加した。

## 検証

- `npm test`：全テスト成功、失敗0件（`review-input/test-run.txt`。HEAD {{HEAD}}）。受入条件の両方をテストで確かめた。

Closes #26
