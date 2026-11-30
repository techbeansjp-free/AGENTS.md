# 結果の記録の独立レビューr1（段1の再開、対象 `b62f5f78`）の是正

判定：条件付き（Medium 2・Low 3）。結果：[stage1-results2-r1-result.md](stage1-results2-r1-result.md)。

| 指摘 | 是正 |
| --- | --- |
| Medium-1：推奨1の移せる範囲が広すぎる | README.mdの「10.」の推奨1を、Bashの操作だけを移せると直し、Read・Glob・Grep・Writeの7操作の扱い（代役の拡張か、モデルのprobeに残すか）を選択肢として書いた。認証（ダミーのkey）と安全の分類器の違いを限界として書き、「理由が無くなる」を「主な理由が減る見込み」に弱めた。EVAL_PLAN.mdの追記も合わせた |
| Medium-2：`ascDescriptionsInContext`の不合格（Aの3回のうち2回）を扱っていない | 観測のまとめに2つ目の原因として加え、推奨2に判断事項（`probeWaivedChecks`での免除か、危険の受入れか。推奨は免除、固定の前に独立レビュー）を加えた |
| Low-1：probeの予算1 USDの根拠が弱い | 見込みが記録から確かめられないことを書き、1.5 USD（余裕約0.68）を推奨にした。上限の最小値を約32.32 USDに直した |
| Low-2：古い参照 | EVAL_PLAN.mdの冒頭に3回の固定と「10.」を、config/README.mdの`release.json`の行をv0.5.184に直した |
| Low-3：traceから取った値の出典 | A-probe-3の行と時間の行に「traceの最後の`result`から（traceは公開しない）」を添えた |

## r2（対象 `cf22a112`）

判定：条件付き（Low 3、どれも記録の文の直し）。結果：[stage1-results2-r2-result.md](stage1-results2-r2-result.md)。r2は「訂正を確かめて表に記録すれば再確認は省ける」とした。振る舞い・契約・権限を変えない文の直しなので、再確認は行わない。

| 指摘 | 是正 |
| --- | --- |
| Low-A：A-probe-1は17件すべてを省いた | 観測のまとめを「A-probe-1は17件すべて、A-probe-3は1件」に直し、#1930と同じ型はA-probe-3だけとした（A-probe-2は合格） |
| Low-B：probeを絞る文が(b)に合わない | 「(a)では」と限定し、(b)では7操作が加わると書いた（EVAL_PLAN.mdも同じ） |
| Low-C：予算は2つのfieldを変える | `budget.probeUsd`と`budget.plan.probeUsd`の両方を1.5にすると書いた |
