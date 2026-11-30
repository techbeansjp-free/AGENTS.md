# 1回目の独立レビューの是正

対象は[r1.md](r1.md)（対象 `7c4dba45`）。

| 指摘 | 重要度 | 是正 |
| --- | --- | --- |
| High-1 前後の試験・固定の照合が無い | High | base `08584d5c`の内容と`7c4dba45`で、全試験（TAP）・fixationの照合15件・1642の`index.json` 3件を実行し、READMEの「変更の前後の検証」に記録した。合否が違った1件は環境による失敗と判断し、根拠を書いた |
| Medium-1 `run.mjs`は基準2の例外 | Medium | READMEの節を「意味のため残したfile（ownerの判断待ち）」にし、基準2に対して未達と明記した。PRとownerへの報告で判断を求める |
| Medium-2 Gitのauthorの伏字とIssueの対象外 | Medium | READMEに、Gitのauthorの名前・emailをGitHubのaccount名と分けて伏字にした理由（emailは個人の連絡先）と、Issueの「commit author」の解釈を書き、ownerの確認待ちとした |
| Medium-3 型ごとのfileの一覧が無い | Medium | 型ごとの伏字にしたfileの一覧（28・15・19 file）と、`/private/tmp`等の件数（125 file）を足した |
| Low-1 session idのMarkdownのfile数 | Low | 19を18に直した |
| Low-2 Issueの39 fileとの差 | Low | 差の理由（数えた型の違い。fileの増減は無い）を書いた |
| Low-3 短縮形のsession id | Low | 残した理由（全体のidでない短縮形、旧ASCのreviewの識別子）を対象外に書いた |
| Low-4 置き換え字の意味の幅 | Low | 既存の同じ字面の置き換え字とfile間で一致しないことを注記した |

他に、mainの`66783ad1`を取り込んだ。取り込んだ39 fileに、同じ型の値は無かった。
