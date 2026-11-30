# 独立レビュー1回目（条件付き）の是正

| 指摘 | 対応 |
|---|---|
| H1 `work`の相対pathに手元のpathが残る | 記録の`work`を`--work`のdirectoryの名前だけにした。試験：`--out`と`--work`を別の一時directoryに置き、記録にアカウント名・一時directoryの要素が出ないことを確かめる |
| M1 予定の回を記録の最大の回から推定する | `run`の記録に`plannedReps`を残し、`score`は`--reps`か記録の`plannedReps`を使う（記録ごとに違えば拒否、どちらも無ければ未完了）。試験：3回の予定で2回まで止まった記録が未完了になる |
| M2 同じfileの判定が`path.resolve`だけ | symlinkのdirectoryを解いたpathを大文字と小文字を区別せずに比べ、2つのfileを`wx`で書く。試験：大文字違い・symlinkのdirectory |
| L1 videoの失敗した呼出しの`rawChoice`・`reason` | 無効の呼出しではnullにした。試験あり |
| L2 Codexの版が片方だけ分かる再開 | 違うとみなして拒否する。試験あり |
| L3 評価者の区別にCodexの版が無い | `evaluatorOf`に記録の`cliVersion`を含めた。試験あり |
| L4 対応表に無いidの記録を黙って捨てる | `calibrationByEvaluator`の`unknownIds`に挙げる。試験あり |
| L5 `--out`のdirectoryが無いと呼出しを1回使う | 呼出しの前に拒否する。試験：stubが呼ばれない |
| L6 pair-judge本体の起動判定の試験が無い | 全moduleを空白を含むdirectoryに写し、`pair-judge.mjs`も起動する |
| L7 `--record-answer`・`--fable-designation`を再開で照合しない | 照合しないことをheaderとREADMEに書いた（`deliberate.mjs`が答えの無い記録を拒否する） |
| 汎用化の見送りの記録 | PR本文に記録する |
