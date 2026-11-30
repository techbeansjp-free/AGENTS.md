# 結果のレビューr1の是正（段1の最後の試み、2026-12-01）

レビュー：[stage1-results3-r1-result.md](stage1-results3-r1-result.md)（判定「条件付き」、High 2・Medium 2・Low 5）。

| 指摘 | 是正 |
| --- | --- |
| High-1：harnessに分類の原因の一般化がprobe・#1844の記録と食い違う | README「11.」で、進行役がtraceで確かめた拒否を試行ごとに（親・子、承認を求められた部分）書き、R-S2-3（heredocのcommand全体の拒否、別の文言）を分けた。probeの`processList`で同じ型の拒否が既に出て`permissionRefusalOk`で合格に数えていたこと、流れの操作をつないだ形は確かめていなかったことに直した。docs/evidence/README.mdの行も直した。推奨3を「流れの操作をつないだ形を`permissionRefusalOk`なしでprobeに加え、関門で不合格にできるようにする」に直した |
| High-2：停止の条件（harnessの不具合の2回続き）に当たったことの開示がない | README「11.」に、R-S3-1・A-S5-1（seq 6・7）で当たっていたこと、採点が実行の後なので分かったのは実行の後であること、止めずに12試行を続けたことと影響（G1・G2の未判定の主な経路）を書いた。推奨1・3に反映した |
| Medium-1：tokenの出典 | 2つの出典（最後の`result`の`usage`と`observation.tokens`）を並べ、それぞれの欠け（複数の`result`の試行、streamのoutput）と使い分けを書いた |
| Medium-2：S4の説明に公開した記録で確かめられない事実 | 公開した記録から言えることと、進行役がtraceとforgeの記録で確かめたこと（未公開）を分けて書いた |
| L-1：`judge.json`の説明 | 汎用の`collect`の`Task`/`Agent`の不一致で19試行が失敗・置き換え19件とされることを書き足した |
| L-2：未実行の2試行 | A-S5-3は拒否、A-S4-3は未試行と直した |
| L-3：S1の読取りの子 | 観測の表に書き足した（G4の判定の対象外） |
| L-4：推奨1と計画の流れ | 計画の流れから外れる提案であることと、停止の条件に当たっていたことを明記した |
| L-5：`strategy-runs.json`のsession idと符号化したpath | 公開物の2か所を`<project>/<session>`に置き換え、READMEに記録した（固定した道具は変えていない） |

High・Mediumの是正は再レビュー（r2）で確かめる。
