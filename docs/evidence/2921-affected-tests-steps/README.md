<!-- evidence-summary: step の file に届く変更で affected-tests が全部の試験（225 件）に倒れなくなった。ただし実測の記録が無いと、225 件中 220 件と step の file 49 件の全部が読めない所に届くので、#2908 の 1 行の変更でも 221 件・suite の全体になり、試験の時間はほぼ縮まない（#2921） -->
# step の file に届く変更の選び方の前後（#2921）

## 結論

step の file に届く変更で、全部の試験に倒れなくなりました。ただし、この repo の既定の使い方（実測の記録無し）では、選ぶ試験は 225 件から 221 件に減るだけです。`test/test_bdd_suite.mjs` も全体を流します。

理由は、225 件中 220 件の試験と、49 件全部の step の file が、静的に読めない所（計算した path の起動・動的 import）に届くためです。この場合、実測の run が無い試験は毎回選びます（#2599 の規則）。feature だけこの規則を緩めると、node:test の試験より判定が弱くなるので、緩めていません。feature に分かれるのは、新しい実測の記録があり、suite の run が step の file 以外の変わった関数を通っていないときだけです。

## 条件

| 項目 | 値 |
| --- | --- |
| base | `28a4a75e75fbb8f83f6feb29affce143257f4d1c`（main） |
| 測った日 | 2027-01-03 JST |
| 命令 | `ASC_FN_TEST_BASE=HEAD node scripts/affected-tests.mjs --json`（`--measurement` 無し） |
| 前 | base の clone に変更を置いた |
| 後 | base にこの変更を commit した clone に、同じ変更を置いた |
| Node | v24.22.3（mise） |

## 件数と選ぶ時間（表 1）

| 変更 | 前 | 後 | 選ぶ時間（前 → 後、2 回） |
| --- | --- | --- | --- |
| `src/review-run.mjs` の `testEvidence` に 1 行 | 225/225（全部。step の file 44 件と `test/native/host-assets.mjs` を流す試験が分からない） | 221/225。suite は全体（feature 44/49 件に届くが、suite に実測の run が無い） | 6.2・5.3 秒 → 6.0・6.6 秒 |
| PR #2920（head `773b21cda`）の step の file 2 件だけ | 225/225（全部。npm test が流さない試験の file が変わった） | 221/225。suite は全体（feature 49/49 件） | 4.2・5.1 秒 → 4.9・4.4 秒 |
| PR #2920 の差分の全部（7 file） | 225/225（全部） | 225/225（全部。`docs/` の 2 file と feature の file 1 件が JS 以外） | 測っていない |

## 測っていないもの

- 試験を流す時間：前の全部の run は #2908 の実測で 30 分を超えます。後の 221 件の run は流していません。手元で全部に近い run を流さない決まりのためです。件数がほぼ同じなので、時間もほぼ同じと考えます。
- 実測の記録がある場合：記録を作るには全部の試験を coverage つきで流すので、作っていません。この場合の選び方は、`test/test_affected_tests.mjs` の fixture の試験でだけ確かめました。

## 根本の直し

試験の多くが読めない所に届くことと、実測の記録が無いことは、#2839 が扱います。feature ごとに実測の線を持つには、suite を feature ごとに測る必要があります（同じく #2839）。
