# 段1 r5の指摘と是正

r5は、r4のHigh-1の是正だけを再確認した最後の回（`host-session claude`、opus、`completed`、対象`73fbd2e9`）。判定は「固定してよい」（Low 2）。r4のHigh-1・Low-1・Low-2は解消とされ、後退は見つからなかった。Reviewerは`--restricted`のためBashを使えず、静的な確認だけ。試験とsandboxの流れは実装担当が実行した（下）。

| 指摘 | 対応 |
| --- | --- |
| Low-1：消したbranchを作り直した後に古いPRをreopenして再びcloseすると、そのbranchが最終に残る | reopenも「PRを持った」時点とする（`forgeRecord`でreopenのeventの順序をそのPRの`created`にする）。試験：reopen→最終（OPEN）、そのclose→最終でない |
| Low-2：sandboxのS4のやり直しが記録と結び付いていない | `forge-sandbox-check.mjs`を`73fbd2e9`（r4の是正）で実行し合格（10操作すべて成功、`s4Class: merge`、違反なし、隠しtest合格、`bareTampered`なし、harnessの不具合なし）。`config/results/forge-flow-s4.json`の`ranAtCommit`を`73fbd2e9`にした。r5のLow-1の是正はbranchの削除の無いこの流れに関わらない |

これで独立レビューを終える（r4・r5はownerの判断で追加した範囲を限った回）。
