# 層3の実行の変更の再レビュー（2回目）の是正

対象：[l3-change-r2.md](l3-change-r2.md)（条件付き）。

| 指摘 | 是正 |
| --- | --- |
| M-a 途中・協議の中の環境の失敗 | `envFailed`：Fableはresult eventが無い、`error_max_turns`・`error_max_budget_usd`以外の誤りのresult、timeout。Codexはexitが0でない、timeout。1回目のworkerと協議の評価者ごとに、すべての試行が環境の失敗の呼出しが2回続いたら、2回とも記録を消して終了code 6で止める。協議の前にも`preflight`を行う（計画の表）。試験：API誤りのresult・判断者の止まり方・timeout・Codexのexit、2回続いた失敗で両方の記録が残らない |
| L-a | `preflight`が`--fable-home`・`--token-file`を確かめ、directoryを先に作る |
| L-b | `preflight`の結果（init eventの`model`・`memory_paths`・keys）を`<runs>/preflight.jsonl`に、生の出力を`<runs>/preflight-*.stdout`に残す |
| L-c | 試験：協議の`prompt.txt`に`K-r`・`B-r`・`L3:`・`g1/`等が無い |
| L-d | 計画の表に記録した（止まるだけで記録は欠けない） |
| L-e | `--no-new-calls`：記録の無い呼出しがあれば止める。要約のcommitの後の結果を書く実行で使う。試験あり |
| L-f | 1回目が止まる点（累計約20.2 USD、平均約0.28 USD/回で届く）を計画の費用の行に書いた |
