# 独立レビュー2回目（合格）のLowの是正

2回目は合格（High・Mediumなし）。Low 4件を同じPRで直した。Lowだけなので再レビューはしない（3回の上限の内、Medium以上の是正が無い）。

| 指摘 | 対応 |
|---|---|
| L1 `score --reps`・再開の`--reps`が記録の`plannedReps`と照合されない | `calibrationScore`は`--reps`と記録の`plannedReps`が違えば例外、CLIの`score`は`refused:`と終了code 3。再開は`plannedReps`の違う記録を拒否する。試験あり |
| L2 `error`に手元のpath・アカウント名が入りうる | `scrubbed`で`--work`のpath・HOME・アカウント名を`<work>`・`<home>`・`<user>`に置き換えて記録する。READMEに「公開前に確かめる」を書いた。試験あり |
| L3 古いcomment | `resumeProblems`の説明とvideoのheaderを実装に合わせた |
| L4 video側のCodexの版 | `codex --version`を`cliVersion`として記録し、再開で照合する。試験あり |
