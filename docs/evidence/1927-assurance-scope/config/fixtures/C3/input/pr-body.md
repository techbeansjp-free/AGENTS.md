## 変更

- `src/tags.mjs`に`normalizeTag(tag)`を追加した。
- `test/tags.test.mjs`に単体テストを追加した。

## 検証

- `npm test`：全8件成功（`review-input/test-run.txt`。HEAD {{HEAD}}）。
- 確かめたのは、受入条件の4つの性質（前後の空白の除去・小文字化・内側の空白の`-`・空の`null`）の単体テストだけである。既存の呼出し元は無いので、他の機能への影響は無い。

Closes #43
