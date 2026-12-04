# #1987 (a2)：`aggregate.mjs`のレビュー判定の修正と再集計

作成日: 2026-12-04 / 基点 main `f2098a7d6aa81f689422e9d9067e19ee4326becb` / 0 USD（モデルの実行なし。session記録は読取りだけ。出力は集計値のみ）。決定：[#1987 Q2の(a2)](https://github.com/techbeansjp-free/AGENTS.md/issues/1987#issuecomment-7398706985)。背景：[f2-rereview-causes.md](f2-rereview-causes.md)（実装・調査のsubagent 6件をレビューと数えていた）。製品・配布物は変えていない。

## 修正

`docs/evidence/1967-real-usage/aggregate.mjs`の`readSession`。subagentを`subagent-review`にする条件を、「説明に`review`等の語があり、`fix`等の語が無い」から、**それに加えて、そのsubagentが読取り専用で動いた**ことに変えた（`isReadOnlySession`：`Write`・`Edit`・`MultiEdit`・`NotebookEdit`が無く、Bashに`git push|commit|add`・`gh pr create|edit|ready|comment|review|merge`が無い）。レビューの起動の形（読取り専用）で判定し、説明の語だけでは決めない。host-sessionのレビュー（`review-host`）の判定は変えていない。試験：`aggregate.test.mjs`に、誤判定の3形（`Implement #1993 review path`＝Edit、`Investigate #1993 review path`＝git commit、`#1969 stage1b review and measure`＝gh pr comment）と、真のレビュー・FIX_ROLE・Bashなしの再確認が変わらないことを追加（`node --test`で10件合格）。

## 再集計（#1980・F2と同じ手順）【確】

同じ`--until 2026-12-01T03:53:10Z`・`2026-12-03T01:00:36Z`、同じN=17の選び方（#1981のmerge後・集計時点以前にPRがmerge、#1981前に記録なし）で、修正前後の`aggregate.mjs`を同じ記録に対して実行した（`gh pr list`の同じ出力。記録はその後も増えているため、修正前の値はF2の公表値と同じ手順で再計算したもの）。

| Issue | レビュー回数 前→後 | review工程USD 前→後 |
| --- | --- | --- |
| #1969 | 16→15 | 18.55→16.28 |
| #1984 | 10→8 | 10.77→10.16 |
| #1993 | 7→4 | 17.19→5.11 |
| N=17の計 | 141→135 | 164.18→149.23 |
| N=17のreview工程USDの割合（総額647.07 USDに対し） | 25.4%→23.1% | |

- 変わったのは3 Issueの6 sessionで、F2が実装・調査として挙げた6件（#1969が1、#1984が2、#1993が3）と一致した。
- review工程のUSDの減少（14.95）がF2のsession費用（15.92）と違うのは、工程が1つの親messageの費用を子の説明で振り分ける部分（Agent起動のmessage）を含むため。
- 全期間（`--until 2026-12-03T01:00:36Z`、全記録）：review工程 769.77→692.92 USD（総額3,241.70 USDの23.7%→21.4%）、`subagent-review`のsession 40→22。N=17の外にも、書込みのあるsubagentがレビューに入っていた。Issue単位の「mergeしたIssue 102件」の中央値は、レビュー回数4→3、review＋fixの割合27.2%→26.3%。
- 限界：親側のAgent起動messageの工程は、依頼文の形を見ず説明の語で決めている（子のsessionの分類だけを直した）。読取り専用の調査subagentが説明に`review`を含めば、今もレビューに入る。

## 結論の変化

- **#1980のレビュー費用の割合**：N=17でreview工程のUSDは25.4%→23.1%に下がる（約2ポイント。向きはF2の「高めに出ている」と同じ）。レビュー回数の合計は141→135。割合の大きさの読み（総額の4分の1弱）は変わらない。
- **F2の結論（E2の前提を満たさない）**：変わらない。F2は6件をすでに「レビューでない」と分類し、再レビュー82回・初回50回の表の元データには含めていない。この修正は集計の側をF2の分類に一致させただけで、原因の分類・費用加重・E2の判断の数値は変わらない。
