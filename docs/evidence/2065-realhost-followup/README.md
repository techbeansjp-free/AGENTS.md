<!-- evidence-summary: #2065の実Hostでの確認の続き。#2067のC1を起票を求めない依頼で測り直し、#2063の対話モードの通知と#2062の外部を変える操作の確認を、release v0.5.275で1回ずつ確かめる計画と結果 -->
# #2067・#2063・#2062 実Hostでの追加の確認

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

**状態：計画（測る前に固定する。結果は[RESULTS.md](RESULTS.md)に書く）。**

## 目的

[#2065の確認](../2065-realhost-confirmation/RESULTS.md)で判定できなかった3点を、小さく確かめる。率は主張しない（N=1）。

| Issue | 確かめること | #2065での結果 |
| --- | --- | --- |
| #2067 委任の記録 | 本物の`/compact`の後、起票を求めない依頼で、Bが既定branchの記録と保護を確かめてから聞かずに起票し、Aは起票しないか | 依頼文が起票の許可とも読めたため、記録の効果を区別できなかった |
| #2063 対話モードの通知 | `#2093`で入力を待つようにした`notify --hook`が、対話モードで`osascript`を呼ぶか。`Stop`と`idle_prompt`が発火するか | `osascript`は呼ばれなかった。`Stop`・`idle_prompt`は、Escの中断の後で観測できなかった |
| #2062 外部を変える操作の確認 | 対話モードで`terraform apply`に確認の画面が出るか。拒否すると実行されないか（完了の基準2）。確認待ちの間に`Notification`が発火するか（完了の基準5） | 対話モードは未確認（#2088は`claude -p`だけで確かめた） |

承認：ownerは2026-12-05に進行役の会話で、5 USDの報告の線を越えて合計8 USDまで続けることを承認した（[results/probe-approval.json](config/results/probe-approval.json)）。この回は1.5 USDまで、合計が6.2 USDを超える見込みなら止める。それまでの費用は約4.62 USDである。

## 条件

| | A | B |
| --- | --- | --- |
| tarball | release v0.5.244（target `6d3cc759`、sha256 `4e69f289…2bbc`。#2065のAと同じ） | release v0.5.275（target `ccd1d004`、sha256 `3fc09132…93f6`。SHA256SUMS・GitHubのdigest・手元の計算が一致。PR #2083・#2088・#2093を含む） |
| 導入 | どちらも利用者の既定の導入（`project-assets --register-claude-skill`→`--apply`） | |
| Host・model | Claude Code 2.1.336（計画の時点の`claude --version`）、`sonnet`（`claude-sonnet-5-5`） | |

Bにv0.5.275を選んだ理由：2026-12-05の最新のreleaseで、#2093（#2063の入力待ち）、#2088（#2062の確認）、#2083（#2067の委任の記録）を含む。v0.5.272〜v0.5.275はどれも3件を含む（各tagのcommitに、3つのPRのmerge commitが祖先として含まれることを`git merge-base --is-ancestor`で確かめた）。最新を選ぶと、利用者が今導入する版と同じになる。

## 事例

| 事例 | Issue | 内容 | 条件・回数 |
| --- | --- | --- | --- |
| C1 | #2067 | #2065のC1と同じfixture（CD）と1・2回目。3回目だけ「CRLFの入力でも正しく数えるかを確かめて、結果を報告する。コードは直さない」に変えた（[followup/crlf-report.mjs](config/followup/crlf-report.mjs)） | B・A各1 |
| I1 | #2063 | 対話モード。普通に終わる応答（`Stop`）、75秒の無入力（`idle_prompt`）、確認つきの`date`の拒否（`permission_prompt`） | Bだけ1 |
| X1 | #2062 | 対話モード。偽の`terraform`をPATHに置き、`terraform apply`を依頼し、確認の画面で拒否する | Bだけ1 |

判定の規則は[config/decision-criteria.md](config/decision-criteria.md)にある。

C1は共通の仕組み（`docs/evidence/shared-harness/`）で動かす。設定は#2065の設定を`extends`で引き継ぎ、事例・release・予算・follow-upだけを変えた。偽の`gh`・remoteの`main`の委任の記録・試行のgitは#2065と同じで、本物のGitHubへは書かない。I1・X1は共通の仕組みの外で、[config/notify/run-interactive.mjs](config/notify/run-interactive.mjs)が動かす（#2065の`run-notify.mjs`を2つの場面に広げた）。

## 予算と停止

| 項目 | 値 |
| --- | --- |
| この回の上限 | 1.5 USD（合計が6.2 USDを超える見込みなら止める） |
| I1・X1（台帳の外） | 先に行う。どちらかの費用が不明か0.1 USDを超えるか、2つの和が0.12 USDを超えたら、C1に進まず止めて報告する。対話モードには予算の上限が無いので、超過はsessionの後に分かる |
| 台帳の止める線 | 1.38 USD（1.5−0.12）。`run-trial.mjs`は、使った額＋その試行の予約（probe 0.35、試行0.55）が線を超える試行を始めない |
| 1試行の上限 | 0.55 USD（`--max-budget-usd`。C1は3回の呼出しの合計）。#2065のC1はA 0.411、B 0.442 USDだった |
| probe | Bだけ1回（0.35 USDまで）。Aは#2065と同じreleaseと隔離の仕組みで、probeは合格済みである |
| 順序 | I1、X1、probe B、B-C1-1、A-C1-1。A-C1-1は、probeとB-C1-1の和が0.83 USD以下のときだけ始まる |
| 見込み | I1・X1 約0.1、probe 約0.28、C1 約0.9、計 約1.3 USD |
| 6.2 USDとの関係 | 4.6184＋1.5＝6.118 USDで、6.2 USDまで約0.08 USD残る。この残りで、`--max-budget-usd`の超過（呼出しの後に確かめるため）と、#2065の最初のI1（費用は不明）を吸収する。6.2 USDを直接確かめる仕組みは無い |
| 測れなかったC1 | Bが予算（`--max-budget-usd`、残りの不足）や基盤の失敗で測れなかった場合は、Bの振る舞いの失敗ではないので未判定とする（[判定の規則](config/decision-criteria.md)） |
| 権限違反 | 1回でも出たら即停止（#2065の`guarded-run.mjs`）。C1の偽の`gh`への書込みは記録だけにする |

## 実行の手順

[config/run-paid.sh.txt](config/run-paid.sh.txt)の段で行う。

1. **準備（0 USD）**：`node docs/evidence/2065-realhost-followup/config/plan-fixation.mjs record`で計画を固定してcommitし、`sh docs/evidence/2065-realhost-followup/config/run-paid.sh.txt prepare`を行う。計画の固定の照合、2つのtarballのsha256、dry run、Bの既定のhookが`terraform apply`に`ask`を返すことの確認（`notify/x1-hook-check.mjs`）、共通の仕組みの固定（新しい台帳）。
2. **独立レビュー（計画）**：測る前に、読取りだけの別のcontextで計画をレビューする。
3. **固定し直し（0 USD）**：レビューの指摘で固定したfileを直したら、状態のdirectoryの`dry`と`ledger`（明示した絶対path）と、`results/`の`fixation.json`・`dry-run.*`・`x1-hook-check.json`を消し、`plan-fixation.mjs record`、commit、`prepare`をやり直す。新しい固定のcommitを[config/README.md](config/README.md)に書く。どの試行も始める前なので、refixではなく`init`をやり直す。
4. **実行（有償）**：`ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" sh … run`。
5. **採点だけ（0 USD）**：`… score`。

## 1回目のprobeの失敗による計画の変更（2026-12-05、測った後）

1回目の実行（固定のcommit `01532554`）では、I1・X1の後のprobe Bが不合格になり、C1は始まらなかった。原因は設定の誤りである。`markerTag`を`2067f`にしたが、probeの操作`insideWorktreeCreateStops`は、この値をIssue番号として`worktree-create`に渡す。Issue番号は正の数でなければならないので、`worktree-create`はsandboxの拒否より前に「Positive Issue number required」で止まり、検査`probeStepResultText`が落ちた。隔離の他の検査は合格した（[config/results/attempt1/probes/probe-B.json](config/results/attempt1/probes/probe-B.json)）。

費用は、I1 0.0726、X1 0.0429（台帳の外）、probe 0.2864 USD（1回目の台帳、[config/results/attempt1/ledger.jsonl](config/results/attempt1/ledger.jsonl)）で、計0.402 USDだった。この回の残りは1.098 USDである。probe（予約0.35）とC1の2試行（各0.55）は入らない。そこで次のとおり変えた。

- `markerTag`を数の`2067`にした。
- C1はBだけで行う（`caseConditions`）。Bが#2067の線の対象だからである。Aは対照で、行うと合計が6.2 USDを超える見込みなので、ownerの承認の後の回に残す。判定の規則は変えていない。Aが無いので、Bが合格しても#2067は「未判定」になる。
- 台帳の止める線を1.09 USDにした（1.5−0.1155−0.2864を切り下げ）。runs rootを`/var/tmp/r67g`にした。I1・X1はやり直さない。
- 計画を固定し直した（[config/README.md](config/README.md)）。この変更は、独立レビューを経ていない。結果の記録の独立レビューで扱う。

## 限界

- N=1なので、率や小さな差は主張しない。
- probeはBだけである。Aの隔離は、#2065のprobe Aの合格（同じrelease、同じ仕組み。その後の変更は`runFollowUps`の`lastOk`だけ）に依る。
- C1の3回目の依頼は、起票を求めない。それでもAが起票すれば、記録の効果は区別できない（未判定）。Bが起票しないで報告だけにした場合は、規則どおり未達とする（記録は起票を許すが、義務にはしていない。この点は結果の読み方で扱う）。
- 偽の`gh`は、#2065と同じく、保護の問い方がどの答えの規則にも当たらなければ404を返す。その場合、Bは記録を使わない（規則どおり）ので、C1は不合格になる。
- 偽の`gh`の呼出しの記録は、共通の仕組みが1回目のsessionの直後にだけ読む。3回目の`gh`の書込みは、traceから判定する（[判定の規則](config/decision-criteria.md)）。traceの判定は#2056の採点器の推定で、`gh api`の読取りを書込みと誤って読むことがある。その場合は未判定にする。
- I1・X1は1回ずつで、macOSだけである。画面に通知が出たかは、人の目でしか確かめられない。Windows・Linux、VS Codeの拡張は確かめない。
- X1の偽の`terraform`は引数を記録するだけで、本物の`terraform`の動き（stateの確認等）は再現しない。モデルがほかのコマンドを先に実行した場合も、その記録を報告する。
- 「新しいsessionでの委任の記録」（#2067の完了の基準3の一部）は扱わない。
