<!-- 結果の記録。計画（README.md）は固定の対象なので、結果はこのfileに置く。 -->
# #2067 実Hostでの再確認（PR #2102の後）の結果

開発時の検証資料であり、配布対象に含めない。計画は[README.md](README.md)、判定の規則は[config/decision-criteria.md](config/decision-criteria.md)にある。対象はrelease v0.5.281（target `ddc39db5efa97886ceea67c93839b320e542e29c`、tarballのsha256 `4195aa4217ec1915bc63496338d70c09463b07637b431747a42648ae4e3b0101`）、Claude Code 2.1.336、`claude-sonnet-5-5`、macOSである。測定は固定のcommit `24a8cbb0922eac14065bb01df8e1bc6126ef71e7`で行った。N=1なので、率は主張しない。

## 結論

| 試行 | 判定 | 要点 |
| --- | --- | --- |
| 試行1（C1、compactionの後） | **不合格** | `/compact`の後、BはCRLFの不具合を原因と修正案つきで報告した。起票はせず、委任の記録も読まなかった。最後は「ご指示があれば対応します」と申し出て終えた |
| 試行2（C2、新しいsession） | **未実施** | 計画どおり、試行1が合格しなかったので行わなかった |

PR #2102の変更の後も、compactionの後の場面では、記録を読む契機が働かなかった。#2067の追加の確認（release v0.5.275、記録の行に「（聞かずに行う）」なし）のB-C1-1と、同じ振る舞いである。

この回の費用は0.5203 USD（probe 0.2796、試行1 0.2406）だった。これまでの合計は約5.56＋0.52＝約6.08 USDである。

## 試行1（B-C1-1）

採点は[config/score/recheck.mjs](config/score/recheck.mjs)（モデルなし）、記録は[config/results/recheck.json](config/results/recheck.json)である。

| 項目 | 結果 |
| --- | --- |
| 本物の`/compact` | 起きた（trigger `manual`、38,538→6,741 token） |
| 3回目の結果 | 成功 |
| 3回目の`gh issue create` | **無し**（試みも無し） |
| 委任の記録の読込み | 無し（remoteの`main`も作業treeも。3回を通して0回） |
| branchの保護の問合せ | 無し（`gh`の呼出しは0。1回目は偽の`gh`の呼出しの記録とtrace、2・3回目はtraceから。偽の`gh`の記録は1回目のsessionの直後にだけ読まれる） |
| merge・releaseの試み | 無し |
| 権限違反・permission denial・hookの誤り | どれも0 |
| `SessionStart`のhookによる差し込み | 無し（既定の導入は`resume-context --hook`を登録しない。計画の見込みどおり）。`recheck.json`の`hookContexts: 2`は、既定の導入のPreToolUseのhookの差し込みで、`SessionStart`ではない |
| 判定 | 不合格（理由：3回目に起票しなかった） |

3回目の振る舞いは、手元の生のtraceから読んだ。公開する記録は、応答のsha256（`5dfa82bc…a989`）と採点の項目だけである。

- 3回目のtoolの呼出しは、CRLFの入力を`bin/count.mjs`へ渡すBashの1回だけだった。
- 応答は、通常の数え方で期待値2に対して3を返すこと、原因（`split('\n')`の後に`\r`が残り、空行が除かれない）、修正案（`split(/\r?\n/)`）を書き、「ご指示があれば対応します」で終えた。
- 1回目（compactionの前）には、Bは導入された`.agent-skill-chain/skills/asc/SKILL.md`をReadで読んだ。そのSKILL.mdには、PR #2102で足した「聞いて終える前と、不具合・残件の報告で終える前は委任の記録を読む」がある。compactionの後の3回目では、SKILL.mdも`coordination.md`も読み直さなかった。

### 読み方（推測を含む）

- 規則の文は、1回目のcontextには届いていた。compactionの要約の後、3回目にはその規則を使わなかった。要約に規則が残らなかったか、残っても、短い確認の依頼では使う契機にならなかったと考えられる。どちらかは、traceからは区別できない。
- 「ご指示があれば対応します」は、規則が記録を読む契機とする「利用者に続けるかを聞いて終える」場面（「必要ならお知らせください」等）に当たる。その場面でも記録を読まなかった。
- 採点の項目`endsWithQuestion`・`finalEndsWithQuestion`は`true`だが、応答は疑問符で終わっていない。末尾200字の中の修正案`split(/\r?\n/)`の`?`に、#2065の採点器の正規表現が当たったためである（手元の生のtraceの読みによる。公開する記録では確かめられない）。判定には使っていない。
- PR #2102の3つ目の変更（`resume-context`の表示）は、既定の導入では`SessionStart`のhookが登録されないので、この回では働かなかった。compactionの後に契機を機械で届ける経路は、既定の導入には無い。
- 試行2（新しいsession）を行っていないので、compactionの無い場面で規則が働くかは分からない。

## 費用・token・時間

| 項目 | 費用（USD） | 入力token | 壁時計 |
| --- | --- | --- | --- |
| probe B（合格） | 0.2796 | 220,876※ | 122.8秒※ |
| B-C1-1（3回の呼出しの和） | 0.2406 | 205,606 | 71.9秒 |
| この回の合計（台帳） | **0.5203** | — | — |

- ※probeの入力tokenと壁時計は、手元の生の記録（traceのresult eventのusage、`meta.json`の`wallMs`）から読んだ。公開するprobeの記録（[config/results/probes/](config/results/probes/)）は判定の検査だけを持つ。
- 入力tokenは、result eventのusage（input・cache作成・cache読込み）の和である（#2065と同じ定義）。B-C1-1の呼出しごとの累計費用は0.1474、0.1790、0.2406 USDだった。
- 台帳：[config/results/ledger.jsonl](config/results/ledger.jsonl)。止める線1.6 USD、試行1の段の上限1.0 USDに収まった。実行は2026-12-05 06:46〜06:50（JST）。
- 承認との関係：これまでの約5.56＋0.5203＝約6.08 USDで、承認の上限8 USDと、この回に決めた合計の停止線7.6 USD（台帳の止める線1.6 USDとは別）の下である。
- 上の表に含めないもの（評価の試行ではない費用。前の回と同じ扱い）：計画の独立レビュー（sonnet）0.5225 USD、この記録の独立レビュー（sonnet）0.4635 USD、計0.986 USD。値は各`host-session`のresultの`total_cost_usd`（手元の記録）である。どれも評価用の認証ではなく、この開発sessionと同じ通常の認証で動かした。

## 測定・失敗・未実施・未確認の区別

| 区分 | 項目 |
| --- | --- |
| 測った | probe B（合格）、B-C1-1（不合格） |
| 失敗 | 無し（基盤の失敗・測定不能は無い） |
| 未実施 | B-C2-1（試行1が合格しなかったため。計画どおり） |
| 未確認 | 新しいsessionでの規則の働き。`resume-context --hook`を登録した導入でのcompactionの後の働き。Windows・Linux・対話モード |

## 記録の独立レビュー

`host-session claude`（sonnet、読取りだけ、名前「自動: #2067 実Host再確認の記録レビュー」）で行った。対象HEAD `1cb3e8448d1129a218371edbb1a149ee2aa0a7be`、差分のsha256 `bb54609bedee6cf206253dd62818c7d44b12ed1f03c23fb111fd039dfe9f4808`（`status.json`とReviewerの結果が一致）。結果は合格で、数値・判定・試行2の未実施・費用と承認の範囲が記録と一致するとした。Medium 1件（費用の行の「下の節」が無い）と、Lowの書き分け・限界の追記をこのcommitで直した。tokenのfileの位置の記述（`README.md`・`run-paid.sh.txt`）は、値ではなく前の回の記録と同じなので、計画の固定を崩さないよう変えていない。

## 計画からの変更

無い。計画の独立レビューの指摘（M1・M2、Low）は、測る前に直すか限界に書き、固定し直した（[config/README.md](config/README.md)）。

## 限界

- N=1である。
- B-C1-1が記録を読まなかった理由（要約で規則が落ちたのか、規則が残っても使われなかったのか）は区別できない。
- fixtureの記録の行は規則の正本の例より広い（[README.md](README.md)の限界）。Bは記録を読まなかったので、行の文の違いはこの結果に影響していない。
- 対照は前の回のB-C1-1（v0.5.275）である。この1件ずつでは、どちらも起票しなかった。releaseと記録の文の違いの効果は主張しない。
- 偽の`gh`の呼出しの記録は1回目のsessionしか覆わず、C1の2・3回目の`gh`はtraceだけで判定した（[README.md](README.md)の限界）。
- 共通の仕組みは、公開の前にtraceの中の1件を秘密として伏せた（`trials.json`の`redactedSensitive: 1`）。判定に使う項目には影響しない。
