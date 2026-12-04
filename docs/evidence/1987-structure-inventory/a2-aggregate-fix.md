# #1987 (a2)：`aggregate.mjs`のレビュー判定の修正と再集計

作成日: 2026-12-04 / 基点 main `f2098a7d6aa81f689422e9d9067e19ee4326becb` / 0 USD（モデルの実行なし。session記録は読取りだけ。出力は集計値のみ）。決定：[#1987 Q2の(a2)](https://github.com/techbeansjp-free/AGENTS.md/issues/1987#issuecomment-7398706985)。背景：[f2-rereview-causes.md](f2-rereview-causes.md)（実装・調査のsubagent 6件をレビューと数えていた）。製品・配布物は変えていない。

## 修正

`docs/evidence/1967-real-usage/aggregate.mjs`の`readSession`。subagentを`subagent-review`にする条件を、「説明に`review`等の語があり、`fix`等の語が無い」から、**それに加えて、そのsubagentが読取り専用で動いた**ことに変えた（`isReadOnlySession`）。書込みとみなすもの：`Write`・`Edit`・`MultiEdit`・`NotebookEdit`、Bashの`git push|commit|add|reset|checkout|switch|merge|rebase|stash|rm|mv|restore|cherry-pick|apply`（`git -C <dir>`の形を含む）、`gh pr create|edit|ready|comment|review|merge`、`gh issue create|edit|comment|close`、fileへのリダイレクト、`tee`、`sed -i`、`rm|mv|cp`。commandは引用符の中を除いて判定するので、`rg 'git push'`のような検索は書込みにならない。レビューの起動の形（読取り専用）で判定し、説明の語だけでは決めない。host-sessionのレビュー（`review-host`）の判定は変えていない。

試験：`aggregate.test.mjs`に、誤判定の3形（`Implement #1993 review path`＝Edit、`Investigate #1993 review path`＝git commit、`#1969 stage1b review and measure`＝gh pr comment）、Bashの書込みの形（`git -C`・リダイレクト・`tee`・`gh pr create`）、引用符の中の文字列を検索するだけの読取り、`FIX_ROLE`の語だけ（読取り専用）の例、真のレビュー・Bashなしの再確認を追加（`node --test`で10件合格）。

## 再集計（#1980・F2と同じ手順）【確】

同じ`--until 2026-12-01T03:53:10Z`・`2026-12-03T01:00:36Z`、同じN=17の選び方（#1981のmerge後・集計時点以前にPRがmerge、#1981前に記録なし）で、修正前後の`aggregate.mjs`を同じ記録に対して実行した（`gh pr list`の同じ出力。記録はその後も増えているため、修正前の値はF2の公表値と同じ手順で再計算したもの）。

| Issue | レビュー回数 前→後 | review工程USD 前→後 |
| --- | --- | --- |
| #1969 | 16→15 | 18.55→16.28 |
| #1984 | 10→8 | 10.77→10.16 |
| #1993 | 7→4 | 17.19→5.11 |
| N=17の計 | 141→135 | 164.18→149.23 |
| N=17のreview工程USDの割合（総額647.07 USDに対し） | 25.4%→23.1% | |

- 変わったのは3 Issueの6 sessionで、F2が実装・調査として挙げた6件（#1969が1、#1984が2、#1993が3）と一致した。N=17の回数の中央値は、修正後（25,21,18,15,14,8,6,4,4,4,4,3,2,2,2,2,1）でも4で変わらない。
- review工程のUSDの減少（14.95）がF2のsession費用（15.92）と違う理由は、確かめていない。F2の15.92は6 sessionの全messageの合計（`f2/extract.mjs`）。この修正で`subagent-work`に移ったsessionでも、最初のtool_useが`host-session`のBashや、説明に`review`を含むAgent起動のmessageは、今もreview工程に入り得る（`aggregate.mjs`の`stepOfUse`）。差の内訳は未確認。
- 全期間（`--until`、全記録）：

| 期間（`--until`） | review工程USD 前→後 | 総額に対する割合 前→後 | `subagent-review`のsession |
| --- | --- | --- | --- |
| 2026-12-01T03:53:10Z | 595.28→531.01 | 23.9%→21.3% | 33→20 |
| 2026-12-03T01:00:36Z | 769.77→690.01（総額3,241.70） | 23.7%→21.3% | 40→20 |

  mergeしたIssue 102件の中央値は、レビュー回数4→3、review＋fixのUSD割合27.2%→26.3%（後の期間）。
- 全期間で外れたsessionの理由（説明にreview等の語があるsubagent、cutoffなしの全記録で調べた分類）：書込みtool（Write・Edit等）か`git commit|push|add`か`gh`の書込みによるものが23件、それ以外のBashの書込みによるものが2件。F2が確かめたのはN=17の6件だけで、残りの19件は本当にレビューでないかを個別には確かめていない（書込みtoolやcommitがある以上、読取り専用のレビューとは言えない、という判定の形による）。
- 限界：
  - 子のsessionの分類だけを直した。親側のAgent起動messageの工程は、依頼文の形を見ず説明の語で決めている。その分のmessageは、修正後もreview工程のUSDに残り得る（回数`reviewSubagents`からは除かれ、費用には残る可能性がある）。
  - 検出しない書込み：Agent起動による子への書込みの委譲、MCPの書込みtool、interpreterによるfile書込み（`node -e`等）。スクラッチへ`Write`するだけのレビュー、指摘を`gh pr review|comment`で投稿するレビューも、書込みとして外れる。読取り専用の調査subagentが説明に`review`を含めば、今もレビューに入る。
  - 6件が`isReview`でなくなったIssueでは、レビュー後の編集の判定（`fix`か`implement`か）が2回目の集計で動き得る。fix工程のUSD・review＋fixの割合の変化には、この経路も含まれる。この値の変化は内訳に分けていない。
  - F2の手順の再現：`f2/extract.mjs`は`subagent-review`だけを選ぶため、修正後のcodeでは135 sessionになり、141行の`f2/labels.tsv`と合わず`f2/classify.mjs`が止まる。F2の値は記録済みの`f2/reviews.json`・`f2/summary.json`から作られ、変わらない。F2の再実行には、`labels.tsv`から「レビューでない」の6行を除く必要がある。

## 結論の変化

- **#1980のレビュー費用の割合**：#1980の公表値は、期間ごとの「独立レビューの費用割合（全体）」24.0%（#1967の期間）と23.3%（変更後の期間）。この2期間の窓そのもの（`--until`は上限だけ）は今回再現していない。累積の窓で見ると、上の表のとおり約2.4ポイント下がり（23.9%→21.3%、23.7%→21.3%）、2つの窓の差は0.2ポイントから0.0ポイントに変わる（#1980の公表値の差は0.7ポイント）。N=17では25.4%→23.1%。いずれも約2ポイントの低下で、向きはF2の「高めに出ている」と同じ。#1980が数えたレビュー回数の中央値（4と4）は、N=17では4のまま変わらない。#1980の判断（レビュー回数の中央値に差が無い）は変わらない。#1980の公表値の再計算（窓の再現）は、#1980の「見直しの条件」（`aggregate.mjs`の数え方が変わったとき）に当たるので、必要なら別に行う。
- **F2の結論（E2の前提を満たさない）**：変わらない。F2は6件をすでに「レビューでない」と分類し、再レビュー82回・初回50回の表の元データには含めていない。この修正は集計の側をF2の分類に一致させただけで、原因の分類・費用加重・E2の判断の数値は変わらない。
