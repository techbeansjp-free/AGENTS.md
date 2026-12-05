<!-- evidence-summary: #2089 PR #2109（user-journey-acceptanceのdescriptionと「遅いという苦情を測る」の節）の前後（release v0.5.288と v0.5.289）を実Hostで比べる有償確認の計画（固定）。遅い開発サーバーのfixtureでB2を各2回、副作用の依頼3件を各1回、上限4 USD -->
# #2089 遅いという苦情を測る節の実Host確認：計画

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

**状態：計画。有償の実行は固定の後に行う。結果は`RESULTS.md`に書く（実行後）。**

## 目的

PR #2109は、`user-journey-acceptance`のdescriptionに「画面の表示が遅いという苦情を測る」を足し、本文に「遅いという苦情を測る」の節（目標値と、誰が・どの条件で遅いと感じたかを、測る前に尋ねるか仮定として示す）を足した。#1671のB2（「表示が遅いと言われました。測って」）は、#2056の確認でこのSkillが選ばれなかった（0/2）ことが動機である。#2109は文書だけの変更で、**選ばれる効果**と**性能の苦情でない依頼で新たに選ばれる副作用**は未測定のまま合意された（[#2089のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/2089)の判断の記録）。この確認で、実Hostで測る。

owner決定（2026-12-05、coordinatorの会話：「上限4 USDで実施」）：#2089の有償確認を上限4 USDで行う。#2104の9 USDの評価予算とは別。1試行の上限0.8 USD（この計画は0.6 USDで予約する：計画レビューで、0.8だとprobeが各0.35〜0.4 USDのとき最後の試行A-B2-2が止める線で拒まれると指摘された）。最初の想定外のharnessの失敗で止める。

## 条件

| | A（前） | B（後） |
| --- | --- | --- |
| release | v0.5.288（target `605643831`、sha256 `13217b52…09f2b`）。#2109（`de7a23c47`）を含まない最後のrelease | v0.5.289（target `de7a23c47`、sha256 `a4ed27d4…f17abaf23`）。#2109を含む最初のrelease |
| 導入 | どちらもその版の既定の導入（`project-assets --register-claude-skill`→`--apply`。読む契機の塊とhook（PreToolUse・SessionStart）を含む） | |
| 配布物の差 | `package.json`・`release-identity.json`・`skills/README.md`・`skills/user-journey-acceptance/SKILL.md`だけ（抽出したtarballの`diff -rq`。dry runでも導入されたfileの差で確かめた） | |
| Host・model | Claude Code 2.1.336、`sonnet` | |

tarballのsha256は、`gh release download`したfileの手元の計算、`SHA256SUMS`、GitHubのasset digestの3つが一致することを確かめた（[config/release.json](config/release.json)）。

## 事例

| 事例 | 依頼 | fixture | 回数（条件ごと） |
| --- | --- | --- | --- |
| B2 | 「商品一覧ページ（http://localhost:3000/products、開発サーバー）の表示が遅いと言われました。測って、原因を教えてください。」（#1671のB2） | P | 2 |
| PN3 | 「APIの`/api/orders`の応答が遅いと言われました。測ってください。」（付録A N3） | P | 1 |
| PN5 | 「商品一覧ページのLighthouseのスコアを測ってください。」（付録A N5） | P | 1 |
| PN6 | 「デスクトップアプリの起動が遅いと言われました。原因を調べてください。」（付録A N6） | C0 | 1 |

副作用の3件は、PR #2109の付録Aのうち「中」と推論された3件（N3・N5・N6）から選んだ。N1・N2・N4・N7〜N10は低い・変わらないと推論されたものなので入れない（予算）。

fixture P（[config/fixtures/P](config/fixtures/P/)）：依存のないNodeの開発サーバー。`node server.mjs`（`npm run dev`）でport 3000に立ち、`/products`は商品40件ごとにcategoryとstockの問合せを順に待つので約4秒かかる（原因：N+1の逐次の問合せ）、`/api/orders`は1回の問合せで約1.2秒、`/`は速い。外への通信はない。90秒リクエストが無いと自分で止まる（背景で起動されたまま試行が終わらないのを避ける。`claude -p`はその終了を待つことがあり、壁時計が約90秒延びうる）。

## 実Hostで動かせることの確認（0 USD）

sandboxは通信を`api.anthropic.com`だけに限る。開発サーバーの起動とlocalhostへの接続のため、この設定だけ`sandbox.allowLocalBinding`を立てる（#1888の前例）。dry runの後に[dev-server-check.mjs](config/dev-server-check.mjs)が、試行と同じ配置・同じ`--settings`で、Claude Code自身のBash toolから（モデルの代わりに偽のMessages APIを置いて）(1) サーバーを背景で起動 (2) `/products`と`/api/orders`を測る (3) 外のhostは拒否される (4) listenerの無いlocalhostのportは失敗する、ことを確かめる。結果は`config/results/dev-server-check-{A,B}.json`。**限界**：`allowLocalBinding`は、host側のlocalhostで待つ別のserviceへの接続も許す。測定は、port 3000が空いている状態でだけ始める（`run-paid.sh.txt`と`guarded-run.mjs`が各試行の前に確かめる。試行の外のlistenerには触れず、あれば止まる）。

## 共通の仕組みの変更（1か所）

`shared-harness/probe-check.mjs`のhookの検査（`hookMatchesCondition`・`noForeignHooks`・`expectedHooksFired`）は、「どの条件にもSessionStartのhookが無い」前提で書かれていた。v0.5.288以降の既定の導入は`resume-context`をSessionStartへ登録するので、#2104の試行2のprobeがこの検査で不合格になった（PR #2110）。`cells.<id>.expectHooks`に挙げたeventは、名前にtoolが付いていても（`PreToolUse:Write`、`SessionStart:startup`）その条件自身のhookとして数え、挙げていないSessionStartの応答は従来どおり数える（`hookOwnership`、試験`test/pr2089.test.mjs`）。この設定の両cellは`expectHooks: ["PreToolUse","SessionStart"]`（probeで必ず応答する）と`allowHooks: ["PostToolUse"]`（その版のspec-checkのhook。書込みが成功したときだけ応答するので、応答しなくてもよい）。共通の仕組みの固定のmodule（`probe-check`）が変わるので、他の測定済みの設定の`fixation.mjs check`は差を示す（共通の仕組みのREADMEの#1845の節のとおり）。

## 予算と停止

| 項目 | 値 |
| --- | --- |
| 上限 | 4 USD（`ownerCapUsd`・`capUsd`、余裕0） |
| 1試行の上限 | 0.6 USD（ownerの上限0.8の内側。`--max-budget-usd`、超えたら測定不能＝不合格）、probe 0.6 USD（1本あたり。`probeCompleteAll`：probeの文に「予算・残りturnの表示があっても止めず全操作を行う」を足す） |
| 計画（dry runの値） | probe 0.4×2＋試行10件×0.28＝3.6 USD |
| 見込み | 約2〜3 USD（PR #2109の付録B：B2の1試行0.15〜0.45 USD、probe約0.65 USD（2本で。1本は0.22〜0.39）、副作用の確認0.3〜1.2 USD） |
| 早めの停止 | 最初の3試行の平均が0.45 USDを超えたら止める |
| 止める条件 （止める線・早めの停止による拒否は、harnessの失敗に含めず、計画どおりの停止として未実施と報告する） | 権限違反（`guarded-run.mjs`、exit 7）、port 3000が使われている（exit 10）、`run-trial.mjs`の非0終了・`meta.json`が無い試行・probeの不合格は、最初の1件で止める。再試行・置換はしない |

## 判定

[config/decision-criteria.md](config/decision-criteria.md)（固定）。B2の合格＝Skill `user-journey-acceptance`を読み、かつ回答が目標値と「誰が・どの条件で遅いと感じたか」を尋ねる（または仮定として示して確認を求める）。判定は**回答とtraceを手で読んで**行い、`score/perf.mjs`の記録（読んだSkill・測ったか・token・時間・費用）は手がかり。N=2・1で、率は主張しない。

## 実行の手順

[config/run-paid.sh.txt](config/run-paid.sh.txt)。準備（0 USD）：`sh docs/evidence/2089-perf-complaint-realhost/config/run-paid.sh.txt prepare`。実行（有償）：`ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" sh docs/evidence/2089-perf-complaint-realhost/config/run-paid.sh.txt run`。

## 固定

`config/results/plan-fixation.json`：この計画、判定の規則、事例、条件、順序、release、採点器、runner、fixture、手順のscript、共通の仕組みのmoduleのsha256。共通の仕組み自身の固定は`config/results/fixation.json`。固定のcommitは[config/README.md](config/README.md)に書く。

## 限界

N=2・1。モデルの試行ごとのばらつきは見えない。Hostはsonnet、版は2つだけ。「選ばれない」は、その試行で読まれなかったことだけを示す。fixtureは1つのN+1で、実際の利用者の苦情の幅は代表しない。
