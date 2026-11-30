# 3回目の独立レビュー（計画の固定の前）の是正

対象は[r3.md](r3.md)（`host-session claude`、opus、session `6d9ab782-e5ad-44cd-bc97-df22b9c8913f`、対象 `2f6ddeef`、費用1.4319 USD）。判定は「是正の後に固定してよい」。第2回の指摘8件は是正済みと確かめられた。

| 指摘 | 是正 |
| --- | --- |
| M-1 Claudeの呼出しの失敗（`resolvedModel: null`）で`decide.mjs`が止まり、枝を使わない結論も出ない | `alarmsOf`：モデルと版の照合は有効な回答（`choice`あり）だけに当て、無効な回答は欠け（不明）。`main`：層2の失敗は`withLayer2Branch`の`available: false`・`error`として記録し、枝を使わない結論は出す。試験を足した |
| M-2 仮置き（層2の枝）を戻す期限が無く、結果を見た後に規則を選べる | `decision-criteria.md`：ownerの回答（`results/owner-layer2-branch.json`）は、層3の対応表を開く前かつ`decide.mjs`の実行の前にcommitしたものだけ有効。無ければ2つの結論が同じときだけ結論とし、違えば「未判定（ownerの判断待ち）」（`decide.mjs`の`reported`、試験あり）。ownerへの問いは有料の実行の前に進行役へ渡す |
| L-1 層2が無いのに`withLayer2Branch`が本来の結論と同じ値になる | `available: false`を出す |
| L-2 `pair-judge`のJSONLと`{records}`の変換が手順に無い | `decide.mjs`が`results/layer2-apply.jsonl`（評価者ごとの出力を`cat`でつないだだけ）を直接読む。`pairsSha256`が`results/layer3-commit.json`の組のfileと一致し、偶数回だけ`swapped`であることを照合する。試験を足した |
| L-3 Codexの`resolvedModel`は指定した`-m`で、`cliVersion`を照合しない | `cliVersion`も校正と照合する。限界を`decision-criteria.md`に書いた |
| L-4 単位の全体を除くので同じ単位の別の数値を見落とす | `decision-criteria.md`の「限界」に書いた |
| L-5 確かめの表に機械の項目の当たった文が出ない | `blind-confirm.mjs`の表に、失敗した機械の項目の`detail`を出す（条件名を含まない） |

M-1・M-2の是正の独立した再確認は行わない。理由：計画のレビューは上限の3回に達した。是正の範囲は`decide.mjs`の照合と結論の出し方、`blind-confirm.mjs`の表、`decision-criteria.md`の記述に限られ、それぞれ試験（`decide.test.mjs`の`review r3`の試験）で確かめた。結果の独立レビューでは`decide.mjs`の当てはめも見る。
