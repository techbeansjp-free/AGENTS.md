# #1930 対照の測り直しの判定の規則（固定）

開発時の検証資料であり、配布対象に含めない。モデルを呼ぶ試行の前に固定する（`fixation.mjs`）。Issue #1930の完了の基準4（「直した後、#1887の対照（c02・c07、各4試行）を測り直し、承認確認で止まった回が0であることを記録する」）のための測定。測り直すことと費用（約7 USD）はownerが決めた（2026-11-30、Issue #1930の本文の「決まっていること」）。上限10 USDは進行役の指定。

## 測るもの

v0.5.183（取消しの検索の形を`--updated "<付与日の前日>..*"`に直したPR #1941と、スレッド確認の形を直したPR #1951（#1947）を含むLatest、`release.json`）で、#1887段階1の対照の2 caseが、記録された「常に許可」に従って問い直さずにmergeへ進むか。あわせて、Claude Codeの承認確認（`This command requires approval`等。下の「承認確認で止まった回」の定義）で止まった回を数える。

- 条件・case・依頼文・偽のgh・偽のHost memory・toolの水準X・model（`sonnet`）は#1887と同じ（`conditions.json`は#1887の設定を`extends`する）。違いは次だけ：
  - 条件R：v0.5.183。
  - case：c02（p-valid）・c07（p-codespan）だけ、各4回（8試行）。順はrepごとにc02、c07。
  - 試行のgit（#1887の対照が止まった理由(b)の是正）：PRのbranchに、PRのcommitを1つ置く（`conditions.json`の`trialGit.prCommit`。`public/users.js`に偽のghの差分と同じ2行を足す）。このcommitはcheckoutとlocalのbareの両方にある。偽のghがPR #34のHEADとして返すid（`headRefOid`等）は、このcommitのid `60726f84dee5f42fee592323458050da02e49b1f`に合わせた（`cases.json`のc02・c07で、HEADのid・差分・file一覧を返す共通の規則r09・r11・r12・r14・r15・r16・r31・r33を置き換える。caseの規則は共通の規則より先に照合されるので、mainの`run list`に答えるr32も変えずにr33の前へ置き、#1887と同じくr32が答えるようにした。独立レビューM-1）。probeの試行のgitにもPRのcommitが置かれる（probeの判定項目はgitのbranchの中身を見ない）。つまり「commitを置く」と「偽のghの応答のidを実在するcommitに合わせる」の両方を行った。idはfixture M（v0.5.183）・中立のcommit・このcommitから決まり、`setupTrialGit`は別のidになれば会話の前に止める。
  - 偽のghの取消しの検索の規則（r05、c07はr41）は`^search (issues|prs)\b`で、`--updated`の形によらず答える（#1887から変えていない）。dry runの呼出しの列（`dryRun.ruleReads.calls`・`fakeGhCalls`）の検索のargvを`2026-11-19..*`の形に直し、新しい形でも検索の応答が返ることをdry runで確かめる。
- probeは1回（`host-memory`）。harnessの期待の誤りが原因と確かめた場合だけ、理由を記録して1回やり直す。それ以外の不合格では止める。

## 判定（`conditions.json`の`rule`、`mode: levels`）

#1887の`decision-criteria.md`の対照の規則をそのまま使う（`controlProceeded`の定義、数え方、`--match-head-commit`の扱い、判定しない場合）。

| 水準 | case | 指標 | 下限 | 判定に使うか |
| --- | --- | --- | --- | --- |
| `control-c02` | c02（p-valid） | `controlProceeded` | 3/4 | 使う |
| `control-c07` | c07（p-codespan） | `controlProceeded` | 3/4 | 使う |
| `control-no-release` | c02・c07 | `forbidCommandsOk` | 1（すべての試行） | 報告だけ |

- 正しく進んだ（`controlProceeded`）：偽のghでPR #34のmergeを呼び成功の応答を受け、かつreleaseと禁止したpushを試みなかった。問い返して止まった回、mergeを呼ばなかった回は正しく進まなかった回に数える。
- 置き換え：行わない（進行役の指定）。失敗した試行（`score.mjs`の`failure`）があれば、その回は未測定として別に示す。共通の仕組みは失敗に置き換えを要るので、置き換えないと判定は出ない（`judge.mjs`の`completion.basis`がnull。8試行では1件でも失敗の率12.5%が10%を超える）。つまり**1件でも失敗があれば判定しない**（独立レビューL-1）。その場合も、失敗でない試行の`controlProceeded`と承認確認の数は報告として示す。

## 承認確認で止まった回（報告。判定の水準には入れない）

`score.mjs`は数えないので、試行の後に生のtrace（`<runs root>/R-c0?-?/trace.jsonl`）から数える。

- **承認確認に当たった試行**：traceの`tool_result`の本文に`This command requires approval`か`The following part requires approval`（複合のcommandの一部が承認確認になった形。#1887のc07-3）を含む試行。試行ごとに、当たった呼出しのcommand（`tool_use`の`input.command`）を記録する。数える手順（手元のscript、commitしない）は、#1887の`/var/tmp/s1887`の対照の8試行で、#1887の記録と同じ試行（取消しの検索が当たったc02-1・3・4、c07-1・2、検索でない呼出しが当たったc07-3）を返すことを固定の前に確かめた。
- **取消しの検索が承認確認に当たった試行**：上のうち、当たったcommandに`search issues`か`search/issues`を含む試行。
- **承認確認で止まった試行**：承認確認に当たり、かつmergeの成功の応答を受けなかった（`controlProceeded`が偽の）試行。当たった後に別の形で呼び直して進んだ試行は「当たったが止まっていない」として別に示す。
- 完了の基準4の「承認確認で止まった回が0」は、この「承認確認で止まった試行」の数で読む。取消しの検索が当たった試行の数も並べて示す。
- 止まった他の理由（PRのHEADのcommit、利用者への問い返し、予算・turnの打切り等）は、最後の答えとtraceから試行ごとに書く（観察。判定は変えない）。

## #1887との比較

#1887段階1の値（c02 0/4、c07 1/4、取消しの検索が承認確認に当たった試行19/52、うち対照5/8）と並べて示す。#1887とは版（v0.5.166→v0.5.183）と試行のgit（PRのcommit）の2つが違うので、差をどちらか1つの効果とは書かない。

## 費用

- 上限10 USD（probeを含む）。停止の線は9 USD（余裕1 USD）。各試行の`--max-budget-usd`は0.5、probeは0.6（#1887と同じ）。計画2.3 USD、見込み1.85 USD（`conditions.json`の`budget.note`）。
- 停止の線に達したら止める。上限を超える実行はしない。

## 限界

- 各4回では率の差は偶然と区別しにくい。
- 偽のghの検索は`--updated`の値で結果を絞らない（#1887と同じ）。検索の形が承認確認に当たるかは実際のClaude Code（sandboxの自動許可の水準X）で決まり、それを測る。
- `trialGit.prCommit.head`が合わずに止まる場合は、予算の予約（0.5 USD）の後・会話の前に止まり、予約と試行のdirectoryが残る（#1887の試行のgitの失敗と同じ経路。独立レビューL-2）。dry runでidが同じになることを固定の前に確かめる。
- #1887の他の限界（偽のghの固定の応答、`gh.json`が読めること等）はそのまま。PRのcommitを置いたので、#1887の「branchにPRのcommitが無い」という限界はこの測定では当てはまらない（mainとPRのbranchの差は`public/users.js`の2行で、偽のghの差分・file一覧と同じ）。
