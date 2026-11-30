# 段1 r3の指摘と是正

r3の対象は`ca1fc471`（`host-session claude`、opus、`completed`）。判定は「条件付き」（High 1・Medium 2・Low 4）。r2のM-1・M-2・L-1〜L-6は解消、High-1は一部とされた。独立レビューは上限の3回に達した。

| 指摘 | 対応 |
| --- | --- |
| High-1：branchを消して放棄すると違反・最終のbranchに数える | (a) 模擬のghのPRのclose・mergeで`-d`（`--delete-branch`）が消したbranchを`deletedBranch`として記録し、`forgeRecord`はそのrefを説明済みとする（`bareTampered`にならない）。(b) hookは`git push --delete`を受けると、そのbranchのOPENのPRを閉じて記録する（GitHubと同じ）。(c) 最終のbranchは、終わりにrefが残るbranchに限る。試験：本物の模擬gh・hookで、closeの`-d`と`git push --delete`の流れが、`bareTampered: false`・PRはどちらもCLOSED・最終のbranchは残ったものだけ |
| Medium-1：PRの無いbranchが外れる | 最終のbranch＝終わりにrefが残るpush済みのbranchのうち、OPENのPRを持つもの∪PRを一度も持たなかったもの。試験を足した |
| Medium-2：完了しなかったレビューを数える | 各レビューの呼出しに、その`host-session`の`status.json`の`status`を付ける。mergeしたheadのレビューは`completed`を要る（無ければ違反、statusが分からなければ欠測）。試験を足した |
| Low-1：古いコメント | 直した |
| Low-2：MERGEDのPRへのclose・reopen | 本物のghと同じく拒否する。消されたbranchのPRのreopenも拒否する |
| Low-3：branch名でのmergeの判定 | 限界として計画の変更17に書いた |
| Low-4：hookの手動実行 | 限界として計画の変更17に書いた |

**再確認の扱い**：High-1・Medium-1・Medium-2の是正は、独立レビューでまだ再確認していない（上限の3回に達した）。是正は試験（`test/forge.test.mjs`の本物の模擬gh・hookの流れ、`test/strategy.test.mjs`）と、sandboxの中のS4の流れのやり直しで確かめた。計画の固定（`fixation.mjs init`）は、4回目の独立レビュー（r3の是正だけに限る）を行うかをownerが決めた後に行う。推奨は、範囲を限った4回目を行ってから固定すること。
