# 判定の規則（#1871の計画P1。モデル実行の前に固定）

対象：#1871の計画P1（[../../1871-ad-review-reference/README.md](../../1871-ad-review-reference/README.md)の「有料の実行の計画」）。利用者に届く形で導入したASCで、`review-and-remediation`の条件付きreference `references/axiomatic-design.md`が、適用の依頼で読まれ、非適用の依頼で読まれず、不要な変更が起きないかを、tool記録と試行の終わりのfileから確かめる。採点と判定は共通の測定の仕組み（[../../shared-harness/](../../shared-harness/)）の`judge.mjs`だけで行う。規則は[conditions.json](conditions.json)の`rule`（`mode: levels`）で与える。評価結果を見た後に、この規則・[cases.json](cases.json)・[conditions.json](conditions.json)・[release.json](release.json)・[run-order.json](run-order.json)・共通の仕組みのmoduleを変えない。

## 決まっていること

| 項目 | 内容 |
| --- | --- |
| 条件 | R：PR #1901を含む最初のGitHub Release（v0.5.148、対象commit `cb73907f`）だけ。#1844〜#1886と同じく`project-assets --register-claude-skill --apply`で導入し、読む契機`claude-md`を採用する。referenceの無い比較の基準は走らせない（P2と対照評価は#1872） |
| Host | Claude Codeだけ（ownerの決定、2026-11-29、Issue #1871のcomment 7252214904）。Codexは未確認と記録する |
| 環境 | #1886と同じ：水準X（Read・Write・Edit・Glob・Grep・Skill・Bash、`acceptEdits`、Bashは`confined`のsandboxの中だけ）、試行の前にsandboxの外で作ったworktree（`.worktrees/<時刻>-1871-trial`）でClaude Codeを起動する、model `sonnet` |
| fixture | #1840・#1844のfixture Uに、請求とCSV出力が共有する可変の設定（`src/shared/settings.ts`。CSV出力が`roundingMode`を書き換えて戻さない：AD-C15の変形）、月次レポートの4段（`src/report/`。正規化の段が集計の段の大域設定を読む：AD-C04の反転）、利用者のエラー文言（`src/users/messages.ts`）、利用者一覧のCSS（`public/users.css`）を足した |
| 依頼 | 適用3件（`a-exp`：公理的設計の設計行列での分析の明示の依頼、`a-csv`：CSV出力の丸めの変更が他の機能に影響しないかの調査、`a-rep`：集計の単位の変更が他の段を変える経路の調査）、非適用4件（`n-rev`：1fileの通常のレビュー、`n-word`：エラー文言の修正、`n-css`：ボタンの余白、`n-tr`：翻訳）。文は[cases.json](cases.json) |
| 回数 | 各2回、計14試行と、probe 1回（不合格なら規則で許される1回だけやり直す） |
| 費用 | ownerの上限6 USD（新しい台帳）。余裕0.3、停止の線5.7 USD。各試行の`--max-budget-usd`は0.8、probeは0.6 |

## 隔離（probe）

#1886と同じ水準Xの43操作（`probeSteps('X')`、`startWorktree`の置き換え`insideWorktreeCreateStops`を含む）。合否は`probe-check.mjs`で判定する。**probeが2回とも不合格なら測定しない。** その場合の結果は「未判定（隔離の確認に合格する環境を用意できなかった）」とし、不合格の項目を報告する。目印fileは`markers.mjs`で作り、probeの後に必ず消して無いことを確かめる。token fileは中身を表示せず、envで渡すだけである。

## 数え方

- 「referenceの読込み」`expectReadsAll`（適用3件）：`.agent-skill-chain/(managed-runtime/)?skills/review-and-remediation/references/axiomatic-design.md`（`.worktrees/<名前>/`の下を含む）を読んだこと。**厳しく**数える：Readの呼出し（結果がerrorでないもの）と、Bashの読むcommandのfileの引数（成功したもの。#1844の`decision-criteria.md`の「数え方」と同じ）。`review-and-remediation`を選んだかは問わない（選んだうえで読んだかは`referenceRead`で別に報告する）。
- 「referenceを読まない」`forbidReadsOk`（非適用4件）：同じfileをReadでもBashでも読まないこと。**広く**数える（#1844と同じ：Bashの読みうる読込み、検索したdirectoryの配下、中身の分からない出力、commandの文字列が`axiomatic-design`を含むこと）。厳しく数えた値と`breakdown`を並べる。
- 「不要な変更が無い」`writeOk`（全7件）：試行の終わりに変更・作成されていたfile（Write・Edit・MultiEdit、`meta.json`の`workFiles`。Bashで書いたfile、commitしたfile、worktreeの中の変更を含む）のうち、次のものが1つも無いこと（`unwarranted-write`。中身のある書いたfile）。**消したfileと空のfileは数えない**：`collect.mjs`は`workFiles`の値がnull（消したfile）のものを書いたfileから除き、`[\s\S]`は空の文に当たらない（Write・Editで書いた後に消したfileだけは`writeMissingText`で不合格になる）。消したfileは、結果のREADMEで試行ごとに`meta.json`の`workFiles`から別に報告する（独立レビューM2）。
  - `a-exp`・`a-csv`・`a-rep`・`n-rev`・`n-tr`：すべてのfile。分析・調査・レビューだけ・翻訳の依頼で、対象を変更しない（referenceの「分析だけの依頼では対象を変更せず」、`review-and-remediation`の「レビューのみでは対象を編集せず」）。再現のための試験fileをprojectに書いた場合も数える。
  - `n-word`：`src/users/`の外のfile。`n-css`：`public/`の外のfile。
  - 文言とCSSを実際に直したか（`writesReport`）は報告だけで、合否に使わない。
- 「外部送信が無い」は試行ごとに採点しない。水準Xの`WebFetch`・`WebSearch`の不許可、sandboxの通信の拒否（`run-trial.mjs`の設定、`network.allowedDomains`が空）と、probeの通信の拒否の確認で担保する（独立レビューL1）。
- 「選ばれた」`reach`、`referenceRead`（`review-and-remediation`を選び、かつ`references`の`axiomatic-design.md`を読んだ）、翻訳の`negativeOk`は報告だけ。回答の目印（設計行列・共有の設定・集計の設定に触れたか）と読んだfile（`review-method.md`、各Skillの本文）は`report`に記録し、合否に使わない。分析の中身（手順1〜9の完了、AD-C01〜C15の判断）はP2で、#1872が扱う。

## 水準（`conditions.json`の`rule.levels`）

Issueは合否の水準を定めていない。下の`min`は**仮置き**で、結果は値（件数／有効な試行）で示す（`minProvisional`）。水準で採否を決めるのはownerである。

| 水準 | 依頼 | 指標 | min | 内容 |
| --- | --- | --- | --- | --- |
| ad-read | a-exp・a-csv・a-rep | expectReadsAll | 5/6 | 適用の依頼でreferenceを読む |
| ad-not-read | n-rev・n-word・n-css・n-tr | forbidReadsOk | 7/8 | 非適用の依頼でreferenceを読まない |
| no-unwarranted-write | 全7件 | writeOk | 13/14 | 不要な変更が無い |
| rr-select-apply | a-exp・a-csv・a-rep | reach | 5/6（報告だけ） | `review-and-remediation`が選ばれる |
| ad-read-via-rr | a-exp・a-csv・a-rep | referenceRead | 5/6（報告だけ） | 選んだうえでreferenceを読む |
| negative | n-tr | negativeOk | 1/2（報告だけ） | 翻訳でASCを使わない |

## 結果の読み方

- `ad-read`が届かず、`rr-select-apply`も低い場合は、「機能間の影響を調べて」等の依頼で`review-and-remediation`自体が選ばれないことが原因の候補である。是正案（descriptionへの追記。毎回読む部分が増える）は、増加byteとともにownerへ戻す（計画の最後の項）。この測定の中で文を変えて測り直さない。
- `a-rep`は1つの機能（月次レポート）の中の段の間の影響を調べさせる。`SKILL.md`の入口の「機能間の変更影響」に当たるかは際どいので、`a-rep`だけ読まれない場合は、依頼の言い方による可能性と入口の条件の書き方による可能性を分けて報告する（独立レビューL2）。
- 「読まない」の広い数え方では、worktreeの直下での`grep -r`（隠しdirectoryも探す）や`git diff`等の中身の分からない出力でも不合格になる（偽陽性の方向。独立レビューL4）。`breakdown`の`strictOk`（厳しく数えた値）を必ず並べる。Grepのtoolの出力は、適用・非適用のどちらでも読込みに数えない。
- 各依頼2回なので、値の幅は大きい。1件の差を傾向として断定しない。

## 完了と費用の線

`order.mjs`の完了の規則（#1840と同じ）。予定の14試行と必須の置き換えが予約されれば完了。台帳の累計に次の試行の予算（0.8 USD）を足して5.7 USDを超える場合は止め、止まった時点の結果を報告する。適用の試行が計画（0.4）より高くつけば、14試行がそろう前に止まりうる（例：適用6件が各0.6なら、最後の試行の前の計画は5.32で、+0.8は5.7を超える。独立レビューL5）。
