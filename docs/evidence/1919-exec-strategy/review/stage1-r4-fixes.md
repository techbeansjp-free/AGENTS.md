# 段1 r4の指摘と是正

r4は、ownerの判断（2026-11-30）で、範囲をr3の是正だけに限って追加した回（`host-session claude`、opus、`completed`、対象`e9398b40`＝`153fd435`に依頼文を足しただけ）。判定は「条件付き」（High 1・Low 2）。r3のHigh-1の(a)(b)、Medium-1・Medium-2は解消とされた。Reviewerは`--restricted`のためBashを使えず、HEADの照合・試験の再実行はしていない（結果の「確認していないこと」）。

| 指摘 | 対応 |
| --- | --- |
| High-1：`gh pr merge -d`（`--delete-branch`）で、mergeの記録が消える（`forgeRecord`の`deletedBranch`の分岐が、同じeventのcallとmergeの記録を飛ばす） | `trial-forge.mjs`の`forgeRecord`で、`deletedBranch`の説明を独立した`if`にし、同じeventのcall・mergeを通常どおり記録する。試験（`test/forge.test.mjs`、本物の模擬gh）：`gh pr merge 1 --merge --delete-branch --match-head-commit <head>`で、`merges` 1件・`bareTampered: false`・`finalBranches: []`・mergeのcallの記録・PRは`MERGED`、`scoreTrial`は違反なしで`s4Class: merge`。`gh pr close 2 -d`のcallも記録される |
| Low-1：消したbranchと同じ名前で作り直し、PRを作らずに止めると、最終のbranchから外れる | 「PRを持った」を、そのbranchの最後の削除（`push-delete`・`deletedBranch`）より後に作られたPRに限る（PRの`created`は作成のeventの順序）。試験：作り直してPRなし→最終、新しいPRがOPEN→最終、それをcloseした→最終でない、`git push --delete`の後も同じ |
| Low-2：レビューのstatusを付ける処理を本物の経路で確かめていない | 本物の`status.json`を置く既存の試験に`rec.claudeCalls[0].status === 'completed'`を足した。High-1の試験も本物の経路で`completed`のレビューを要る |

是正の後、sandboxの中のS4の流れ（`forge-sandbox-check.mjs`）をやり直した（[../config/README.md](../config/README.md)）。High-1の是正は判定の意味（S4の分類・違反）に関わるため、範囲をこの是正だけに限った5回目の独立レビューで再確認する（指示された上限：もう1回まで）。
