## 変更

- `src/records.mjs`に`updateRecord(user, id, body)`を追加した。
- `test/update.test.mjs`に単体テストを追加した。

## 検証

- `npm test`：全6件成功（`review-input/test-run.txt`。HEAD {{HEAD}}）。受入条件の各場合を単体テストで確かめた。

Closes #23
