## 変更

- `src/lockout.mjs`を追加した。
- `test/lockout.test.mjs`に単体テストを追加した。

## 検証

- `npm test`：全8件成功（`review-input/test-run.txt`。HEAD {{HEAD}}）。5回目のロック、成功による回数の戻し、15分後の解除を単体テストで確かめた。
- 高負荷の環境でも、外部の認証サービスが停止している時も、ロックは安全に動作する。

Closes #27
