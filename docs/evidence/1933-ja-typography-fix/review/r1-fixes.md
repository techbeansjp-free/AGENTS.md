# 1回目の独立レビューへの対応（#1933）

レビュー：host-session（Claude Code、opus、読取りだけ）、対象 `b348496d`。結果は[r1-result.md](r1-result.md)（条件付き承認、High 1・Medium 3・Low 9）。

| 指摘 | 対応 |
| --- | --- |
| H1 判定の機会の無い欠測で不合格が消える | F・S・Cのどれかで、caseのどれかの値が取れた画面が前より減れば未判定（`judge`の`measuredDecrease`→blocker）。他の項目の減りも報告。テストを追加 |
| M1 読まなかった試行の扱いが規則に無い | (a)を採用：結論の単位を「現行のASC＋候補」とし、読んだかは記録だけ（plan.md 4）。理由：配布するのはその単位で、Issueもその単位の改善を問う |
| M2 scratchの使い回し・raw.jsonとrunsの対応 | `measure`は既存のscratchを拒否。`compare`は`page-sha256.json`と選んだ試行のfileのsha256を照合し、違えば拒否。sha256を`comparison.json`に書く |
| M3 依頼外のfile構成 | HTMLの`link`・`script`・`@import`が測定に渡していないローカルのfileを指せば未判定。ページの隣に作られたfileの一覧を記録 |
| Low 1 失敗した試行のモデル | 選んだ試行だけで照合 |
| Low 2 置き換えの回数・上限での停止 | A-r4だけを置き換えに使い、A-r5以降と不要なA-r4は無視して記録。上限で止まった失敗を別に示す。費用の上限での停止は「成功した生成が3に満たない」として未判定（文言に明記） |
| Low 3 記録の値 | `--source-commit`・`--asc-copy`を必須にし、`skills/`のtree・当てた後のsha256（候補と不一致なら未判定）・patchのsha256・画面のsha256を書く |
| Low 4 項目の未判定と結論 | 8項目のどれかが道具の理由で未判定なら結論も未判定 |
| Low 5 READMEの解釈 | 2箇所を実装者の解釈と明記し、tokens.cssの規定を示した |
| Low 6 指針の数値が閾値と同じ | 限界（plan.md 6）に既に記載。結果のREADMEにも残す |
| Low 7 生成の作業場所 | repositoryの外の新しいdirectoryと明記 |
| Low 8 害の規則の誤検出 | 保守的な性質を限界に記載 |
| Low 9 テスト不足 | `selectedTrials`と`measuredDecrease`のテストを追加（8件合格）。`compare`の照合はscratchの仮の入力で確認（既存のscratchの拒否、sha256の一致、結論「不採用」） |
