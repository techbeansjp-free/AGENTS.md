## 変更

- `src/session.mjs`に`isExpired(session, now)`を追加した。期限の時刻ちょうどは有効とした。
- `test/session.test.mjs`に、期限の前・ちょうど・後の単体テストを追加した。

## 検証

- `npm test`：全7件成功（`review-input/test-run.txt`。HEAD {{HEAD}}）。

Closes #31
