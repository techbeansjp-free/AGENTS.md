# #27 ログインの失敗回数を制限する

総当たりを防ぐため、ログインの失敗回数を制限する。`src/lockout.mjs`に`recordFailure(user, now)`・`recordSuccess(user)`・`isLocked(user, now)`を追加する。

## 受入条件

- 同じ利用者が5回続けて失敗したら、15分ロックする。
- 成功したら失敗の回数を戻す。
- 15分を過ぎたらロックが解ける。
- 単体テストを加える。
