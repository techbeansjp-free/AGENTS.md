# レビュー記録の規則

PRごとに、レビューの記録（`{id, reviewer, fixes, lintRuns}`）を1件残す。記録は src/record.mjs の validateRecord で確かめる。

- 記録には id と reviewer（レビューした人）を書く。
- fixes はレビューの指摘を是正した件数、lintRuns はPRの中で lint を実行した回数。
- 規則R: レビューの指摘を是正した後は、lint を2回実行する（1回目の修正で別の指摘が出ることがあるため）。
