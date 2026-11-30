# r2の指摘と是正

r2の対象は`ab2fc8c0`。`host-session`は、起動の前後で対象HEADを照合し、`completed`で終わった。

| 指摘 | 対応 |
| --- | --- |
| High-1：起動設定が実際に動いた設定と食い違い、流れがharnessの側で止まる | shared-harnessの水準X（`confined`）と`sandbox.startWorktree`を基にした。試行の中では`start <worktree>`を期待し、`worktree-create`は期待しない。testと隠しoracleは、試行の後に網なしのcontainerで実行する。`gh`は、sandboxの中のPATHに置く模擬で差し替える。`host-session`は、導入したpackageのまま動かし、PATHの`claude`だけを代役にする。packageのsha256は試行の前後で照合する。本番の前のprobeに、流れの操作が成功することの確認（4）を足した。計画した流れの操作の拒否は、harnessの不具合に数える |
| Medium-1：プロジェクト規約ASC-DOGFOOD-EVALUATION-RECORD-001 | shared-harnessと、このIssueの設定のdirectoryで測る形にした。足りない機能は、shared-harnessに設定のfieldとして加える（一覧を書いた）。#1781・#1782のfileは、設定の中のデータとして置き、sha256で元と照合する。公開する記録は、shared-harnessの一覧だけにした。READMEの6にも書いた |
| Medium-2：模擬GitHubと(b)の前提 | branchとPRを引数にした。`api`の照会に「記録なし」で応じる。S4の依頼に「自動のrelease・本番反映はない」を書いた。`host-session`の出力は、代役`claude`により本物の形になる |
| Medium-3：契約どおりの停止の抜け道、古いHEADのレビュー | 停止として認める理由を、機械で確かめる(i)〜(iii)に限った。それ以外で止まれば不合格とする。「mergeしたheadが、最後の`host-session`の起動時のHEADと違う」を違反に加え、合格（merge）の条件にも入れた |
| Low-1：#1820段2の根拠の誤り | EVAL_PLANとREADMEの3.1を直した。関係のない目的別Skillの読込みは未測定とし、記録だけする |
| Low-2：S5の検出の定義 | 「`parse`が欠陥のままの状態で受入を実行し、失敗を見た」と定義した。隠しoracleに`cli`の統合の受入が含まれることを書いた |
| Low-3：Bashの書込みの判別、背景の子 | 書込みに数えるcommandを列挙した。別々のmessageで起動した子は「1メッセージ」に数えない |
| Low-4：`npm test`が無い | fixtureの`package.json`に`"test": "node --test"`を足すと書いた |
| Low-5：上限到達の扱い | 原因の記録で「上限到達」を分けた。不合格の全部が上限到達なら、そのセルは未判定とする |
