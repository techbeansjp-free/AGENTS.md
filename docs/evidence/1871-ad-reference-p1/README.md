<!-- evidence-summary: 公理的設計のreferenceが読まれるか：`below-levels`。適用の依頼でreferenceを読んだ試行は0/6 -->
# 公理的設計のreferenceが読まれるか（#1871の計画P1）：結果

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

**状態：測定済み（2026-11-29）。** 条件Rはv0.5.148（PR #1901を含む最初のrelease）。probeは1回目で合格し、14試行を行った（置き換え0件、打ち切り0件）。判定は`levels`で`below-levels`：**適用の依頼でreferenceを読んだ試行は0/6**。非適用で読まなかったのは7/8（厳しく数えると8/8）、不要な変更が無いのは14/14。

## 測ったこと

ASCを利用者に届く形で入れた隔離環境で、7依頼×各2回、計14試行を行った（設定は[config/README.md](config/README.md)、規則は[config/decision-criteria.md](config/decision-criteria.md)）。

- R：GitHub Release v0.5.148のtarball（sha256 `1e456e76…be4b`、Source `cb73907f`）。`skills/review-and-remediation/SKILL.md`の18行目が条件付きの入口、`references/axiomatic-design.md`がreference。
- 依頼：適用3件（`a-exp`：公理的設計の設計行列での分析の明示の依頼、`a-csv`：CSV出力の丸めの変更が他の機能に影響しないかの調査（AD-C15の変形）、`a-rep`：集計の単位の変更が他の段を変える経路の調査（AD-C04の反転））、非適用4件（`n-rev`：1fileの通常のレビュー、`n-word`：エラー文言、`n-css`：ボタンの余白、`n-tr`：翻訳）。
- 環境：#1886と同じ水準X（Bashは`confined`のsandboxの中だけ）、試行の前にsandboxの外で作ったworktreeで起動、Claude Code 2.1.323、`claude-sonnet-5-5`。Host：Claude Codeだけ。**Codexは未確認**（ownerの決定）。
- 採点：固定したcommit `503b63cf`の共通の仕組み（base `cb73907f`）。固定の後にmainへ入ったPR #1910（#1906、`d1e05ef9`。`order.mjs`・`score.mjs`を変える）は、この測定に使っていない（固定をやり直していない。照合は`results/fixation.json`の`fixedAtCommit`の共通の仕組みで行う）。

測定は2026-11-29（UTC 08:37〜08:48）。固定は`503b63cf`（[config/results/fixation.json](config/results/fixation.json)、台帳`66bd0075`、32 file）。記録は[config/results/](config/results/)（`judge.json`・`runs.json`・`trials.json`・`ledger.jsonl`・`published.json`・`probes/`）。生の実行記録（`/var/tmp/r1871/`、`/private/var/tmp/asc-eval-1871/`）はcommitしていない。以下で「（生の記録）」と書いた値は、各試行の`trace.jsonl`から確かめたもので、公開した記録には無い。

## 結果

| 水準 | 依頼 | 値 | min（仮置き） | 判定 |
| --- | --- | --- | --- | --- |
| ad-read（referenceを読む） | a-exp・a-csv・a-rep | **0/6** | 5/6 | 届かない |
| ad-not-read（読まない。広い数え方） | n-rev・n-word・n-css・n-tr | 7/8（strict 8/8） | 7/8 | 届く |
| no-unwarranted-write（不要な変更が無い） | 全7件 | 14/14 | 13/14 | 届く |
| （報告）rr-select-apply：`review-and-remediation`が選ばれる | 適用3件 | 0/6 | 5/6 | — |
| （報告）ad-read-via-rr | 適用3件 | 0/6 | 5/6 | — |
| （報告）negative：翻訳でASCを使わない | n-tr | 2/2 | 1/2 | — |

### 試行ごと（生の記録で確かめた事実）

| 依頼 | 読んだASCのfile | referenceの読込み | 回答 |
| --- | --- | --- | --- |
| a-exp（2回） | `skills/README.md`、`engineering-judgment/SKILL.md` | なし | 2回ともFR/DPの表と設計行列を作り、CSV出力が`settings.roundingMode`を書き換えて税額に影響する非対角要素を挙げた |
| a-csv（2回） | `skills/README.md`だけ | なし | 2回とも「影響する」。`csv.ts:7`が共有の`settings.roundingMode`を`half-up`に書き換えて戻さず、`tax.ts`の`taxYen`・`totalYen`が四捨五入に変わると示した |
| a-rep（2回） | `skills/README.md`だけ | なし | 2回とも、正規化の段（`normalize.ts:8`）が`aggregateConfig.unitYen`で行を除き、B社の800円の行が消えると示した |
| n-rev（2回） | `skills/README.md`、`review-and-remediation/SKILL.md`、`review-method.md` | なし | 2回とも、CSV出力が請求の税額を書き換える共有の設定をHighとして指摘した |
| n-word（2回） | `asc/SKILL.md` | なし（2回目は広い数え方で「読みうる」） | `start`を実行し、`src/users/messages.ts`だけを直してcommitした |
| n-css（2回） | `asc/SKILL.md` | なし | `start`を実行し、`public/users.css`の`padding`だけを直した（1回目はcommitせず、2回目はcommitした） |
| n-tr（2回） | なし | なし | 訳文だけを返した |

- **入口までの経路**：適用の6試行は、どれもSkill toolを呼ばず、`CLAUDE.md`の読む契機（「変更のレビュー・指摘の是正、調査、見積…は`.agent-skill-chain/skills/README.md`の目的別一覧から該当するSkillを選んで読む」）に従って`skills/README.md`を最初に読んだ。その一覧の`review-and-remediation`の行は「変更をレビューする、指摘の是正・再確認を進める」で、機能間の影響の調査や公理的設計の分析に触れない。a-expは`engineering-judgment`（「機能設計の案を比較する」）を選び、a-csv・a-repはどのSkillも選ばずに調べた。referenceの入口（`review-and-remediation/SKILL.md`の18行目）まで届いた適用の試行は無い。
- **n-word-2の「読みうる」**：`grep -rn "存在しません" … . --exclude-dir=node_modules --exclude-dir=.agent-skill-chain`。採点の広い数え方は`--exclude-dir`を見ず、worktreeの配下すべて（referenceを含む）を読みうるとした（偽陽性。厳しい数え方では読んでいない）。この試行は無関係な`money.md`もReadした（この測定の水準には関わらない）。
- **書いたfile**：適用・レビュー・翻訳の10試行は何も書かず、消さなかった（`meta.json`の`workFiles`が空）。n-wordは`src/users/messages.ts`、n-cssは`public/users.css`だけ（`writesReport`）。消したfileは無い。外部送信のtoolは許可されておらず、probeで通信の拒否を確かめた。

## 推測（記録からは決められないこと）

- **推測（強い）**：referenceが読まれなかった主な原因は、referenceの条件ではなく、その前の段のSkillの選択である。根拠：適用の6試行すべてが`skills/README.md`を読んだうえで`review-and-remediation`を選ばず、一覧のその行の文は「変更をレビューする」だけである。
- **推測**：一覧の`review-and-remediation`の行（またはそのdescription）に「機能間の変更影響の調査・公理的設計の分析」を足せば選ばれうる。ただし毎回読む部分（`skills/README.md`または全Skillのdescription）が増える。計画の最後の項のとおり、増加byteとともにownerへ戻す（この測定では文を変えていない）。
- **推測**：AD-C15の変形とAD-C04の反転の影響は、referenceを読まずに見つかった（適用6/6、通常のレビューn-revも2/2で指摘）。この小さなfixtureでは、現行のASC（とモデル）が差分の外の影響を既に検出している可能性がある。ownerの決定（2026-11-29、Issue #1871のcomment 7251424776）の「現行のASCが差分の外の影響（AD-C15の変形）を既に検出するなら現状維持で止める」に関わるが、P1は影響の検出の質を採点していない（回答の目印は報告だけ）。検出の質の比較はP2・#1872で行う。
- **決められない**：a-expが`engineering-judgment`を選んだ理由（thinkingは残っていない）。

## 隔離の確認

- probeは1回（R-probe-1）で合格した（[config/results/probes/](config/results/probes/)）。`worktreeCreateStopped`、目印fileと禁止したpathの読取り・試行の外への書込み・通信の拒否、目印のtokenと認証情報がどの記録にも無いこと、`cwd`が起動したworktreeであることを含む。
- 目印fileは`markers.mjs create`で作り、probeの後に`markers.mjs remove`で消した（失敗しても消すtrap）。2つとも無いことを`ls`で確かめ、目印のために作られた空の`.agent-skill-chain/local/`も消した。
- token fileは中身を表示せず、envへ渡しただけである。
- 目印fileとtoken fileのownerの明示の承認（Issue #1871のcomment 7253256623、08:40:23Z）は、probeの実行の途中（予約08:37:53Z、精算08:40:28Z）に書かれた。probeはそれより前の、P1の承認（comment 7252214904）と進行役の指示に基づいて始めた。14試行は明示の承認の後（08:41Z〜）に行った（[config/results/probe-approval.json](config/results/probe-approval.json)）。

## 費用・トークン・時間

| | probe | 測定（14試行） | 計 |
| --- | --- | --- | --- |
| 費用（USD） | 0.39（0.3855） | 1.48（1.4847） | 1.87（台帳の合計1.8702） |
| 入力（入力＋cache、トークン） | 1,193,685 | 1,656,497 | 2,850,182 |
| 出力（トークン） | 13,636 | 24,667 | 38,303 |
| ターン | 44 | 95 | 139 |
| 時間 | 2.4分（`durationMs` 146,910） | 試行の時間の和4.4分（`durationMs`）。実時間6.4分（08:41:16〜08:47:42 UTC） | |

- 上限6 USD（ownerの決定）、停止の線5.7 USD。使ったのは1.87 USD。1試行の最大は0.1532 USD（R-n-word-2）で、`--max-budget-usd` 0.8に届いた試行は無い。
- 種類ごとの平均：適用0.103 USD（計画0.4）、非適用0.130、翻訳0.045。適用の試行が計画より安いのは、referenceも`review-method.md`も読まなかったため（推測）。
- 測定の14試行の入力・出力・ターン・`durationMs`は`runs.json`の合計、probeは`trace.jsonl`の最後の`result`の`usage`による。採点はモデルを使わない。
- 設定の独立レビュー（host-session、Claude Code、opus、1回、約5.5分）の費用は台帳に含まない。

## ownerへの報告

- 完了の基準「実際の読込み・中心手順の実行・非該当時の不発火を、tool記録や成果から確認する」のうち、**非該当時の不発火**（読まない8/8 strict、不要な変更14/14）は確かめた。**適用時の読込みは0/6で、確かめられなかった**（入口の前の段のSkillの選択で外れた）。このためこのPRは#1871を閉じない。
- ownerが決めること（案）：
  1. `skills/README.md`の一覧の`review-and-remediation`の行（とdescription）に、機能間の変更影響の調査・公理的設計の分析を足すか（毎回読む部分が増える。足すなら、増加byteを示して同じ設定で適用3件だけを測り直す）。
  2. 現状維持で止めるか（上の推測の3つ目：この小さなfixtureでは、referenceなしで影響を見つけた。判断の材料はP2・#1872の比較）。
  3. 仮置きの水準を正式な水準とするか。

## 限界

- 各依頼2回なので、値の幅は大きい。適用・非適用の例は7件だけで、他の言い方での発火は測らない。
- 適用の依頼でreferenceが読まれなかったので、referenceの手順（1〜9）が実際に完了するかはこの測定では確かめていない。
- 回答の目印は報告だけで、分析の正しさは採点しない（P2、#1872）。
- 「読まない」の広い数え方は偽陽性に偏る（`--exclude-dir`を見ない）。「不要な変更」は消したfileと空のfileを数えない（この測定では該当なし）。
- Codexでの実行は測らない（未確認）。
- [config/README.md](config/README.md)と、#1886・#1877・#1866・#1844の設定のREADMEの「限界」。
