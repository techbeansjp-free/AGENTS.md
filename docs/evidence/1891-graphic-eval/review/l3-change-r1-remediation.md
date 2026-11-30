# 層3の実行の変更のレビュー（1回目）の是正

対象：[l3-change-r1.md](l3-change-r1.md)（条件付き）。是正は`tools/deliberate.mjs`・`tools/test/deliberate.test.mjs`・`config/plan-change-layer3.md`。

| 指摘 | 是正 |
| --- | --- |
| H-1 協議のcwdに組のID | 協議のdirectoryを1回目の束の匿名のID（`r1[0]`）で名付けた。試験：協議のdirectoryが束のIDだけであること |
| M-1 使用の上限の照合が出力の全体 | `errorText`：Fableはresult eventが`is_error`のときの文・subtypeと`error`、Codexは`error`・`turn.failed`のevent、両方ともstderrだけを照合する。試験：道具の結果の中の「quota」「rate-limit」では止まらない |
| M-2 予算の止め方 | 条件を「累計＋worker数×（1＋retries）×0.8 USD ≥ 上限」に改めた。計画の文を「約30.2 USDまで（`--max-budget-usd`のわずかな超過は確かめていない）」に直し、独立レビューの費用を全体35 USDの内に数えると明記した |
| M-3 認証・起動の失敗 | `preflight`（判断と同じ環境・引数で1語の確認の呼出し、失敗で終了code 6）を足し、計画の表に入れた。1つのworkerで答えの無い失敗が2回続いたら、2回目の記録を書かずに止める（終了code 6）。試験：Codexの起動の失敗2回で止まり、1回目は欠けとして残る |
| M-4 要約の効力と順 | 要約に両方の台帳のsha256と呼出しの数、全試行の出力のsha256を入れた。結果を書く両方の指定の実行を、要約のcommitの後にする順を計画に書いた |
| L-1 | 予算で止めた協議のstatusに`packet`を足した |
| L-2 | 1回が同等・もう1回が側の場合を同等とすることを計画に明記した（規則は変えない） |
| L-3 | Fableの環境を呼出しごとに新しい空のdirectory（`mkdtemp`）にした。試験：呼出しごとに別のHOMEで中身は`.claude`だけ |
| L-4 | 「除くことを狙う（未確認）」に直し、確認の呼出しのinit eventの`memory_paths`を記録する |
| L-5 | 協議の呼出しのtimeout・exitが0でないことを失敗として扱う |
| L-6 | `--cap-usd`を`budget.capUsd`以下に限った |
| L-7 | 要約の`keySha256`を`key.json`のbytesのsha256にした |
| L-8 | 固定の表にClaude Codeの版を足し、束の道の限界を記録した |
| L-9 | 有料の経路の試験は無い（限界として計画に記録） |
| L-10 | 対応なし（問題なし） |
