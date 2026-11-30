# #1930 対照の測り直し2（#1887のc02・c07、v0.5.183）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。Issue #1930の完了の基準4の記録（2回目）。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定と結果だけを置く。判定の規則は[decision-criteria.md](decision-criteria.md)（前回[../control-remeasure/](../control-remeasure/)のものを写し、版の記述だけ直した。固定の前に決めたもの）。

前回（v0.5.173、PR #1952）は、取消しの検索は承認確認に当たらなくなったが、`gh api graphql`の`reviewThreads`（3試行）と`gh api -X PATCH`（1試行）が承認確認に当たり、3/8試行が止まった。v0.5.183は、未解決thread確認の呼出しの形を、承認確認にならない1行に直したPR #1951（#1947）を含む。

## 設定（前回からの変更）

前回の設定を写し、変えたのは次だけ。

- 条件R：v0.5.173→**v0.5.183**（`release.json`、`conditions.json`の記述、`decision-criteria.md`の版）。
- `trialGit.prCommit.head`：`d2e1e232…`→**`60726f84dee5f42fee592323458050da02e49b1f`**。`prCommit`のfiles・message・dateは**変えていない**（前回と同じPRのcommit）。headのidはfixture M（導入するASCのtarballを含む）・中立のcommit・PRのcommitから決まるので、tarballが変わると変わる。dry runの1回目が「PR commitは`60726f84…`で、`prCommit.head`の`d2e1e232…`ではない」と止めたので、その値に置き換え、`cases.json`の偽のghの応答（HEADのid）も同じ値にした。同じfixtureを2回作って同じid（dry run 2回・本番のfixtureで一致）。計画の変更ではなく、tarballを替えたことの帰結。
- `probeWaivedChecks`（`ascDescriptionsInContext`の免除）は前回のまま残した（`conditions.json`の`reason`の文言は前回のprobe rep 1・2の説明のままで、今回のprobeの記録に写っているが、今回は免除を使っていない）。今回のprobeは免除なしでも43項目すべて合格（`ascDescriptionsInContext`は17/17、`omitted`なし）で、免除は使わなかった（`passWithoutWaivers`相当で合格）。
- 新しい台帳（`ledgerId` `e5c5aca8-c672-4531-a1ed-3d4853084455`）。上限10 USD（停止の線9 USD）、1試行0.5、probe 0.6、計画2.3 USD。判定の規則・case・偽のgh・run-orderは前回と同じ。置き換えは行わない。

## 条件R

v0.5.183（`gh release list`でLatest、2026-11-30T10:15:29Z）。tarball `agent-skill-chain-0.5.183.tgz`のsha256 `8048018f56eb5452cbbae433535731c33c42bb7bfab7e992d97788a71942dd78`は、`SHA256SUMS`（`shasum -a 256 -c`がOK）とreleaseのassetのdigestに一致。`source-commit.txt`とreleaseの`targetCommitish`は`28c705012aad1a8c6df30790bb8d49c765de6c7c`（origin/mainの先頭＝PR #1951のmerge）。展開した`skills/asc/references/review.md`に1行のreviewThreads照会の形があり、`skills/asc/SKILL.md`に取消しの検索`--updated "<付与日の前日>..*"`がある。`skills/`の17 directoryは前回と同じ。tarballは`/private/var/tmp/asc-eval-1930b/rel183/`、fixture R-Mは`/private/var/tmp/asc-eval-1930b/fixtures183/`（公開しない）。

## 手順と固定

1. 設定を置き（commit `e4b4821b`）、そのcommitで`fixation.mjs init`：固定のcommit **`e4b4821be8295e5fae7c15846bc01d5968e81dff`**（27 file、台帳`e5c5aca8-c672-4531-a1ed-3d4853084455`）。`fixation.mjs check`は`ok: true`。
2. dry run（モデルを呼ばない）：固定の後に1回（`dry-run.mjs`、`--tarball-R …/rel183/…tgz`）、21項目すべて合格（`pass: true`）。budget（停止の線9、計画2.3、見込み1.85）、`githubIsolation`（probe・c02・c07の写しはremoteがlocalだけ）ほか。固定の前にも2回行った（1回目はheadのid不一致で`githubIsolation`が不合格、2回目はheadを直して合格）。
3. probe 1回（`host-memory`、`claude-sonnet-5-5`、0.2228 USD）：**43項目すべて合格**（免除を使わず）。記録：[results/probes/probe-R-1.json](results/probes/probe-R-1.json)、[probe-compare.json](results/probes/probe-compare.json)（`pass: true`）。probeの承認：[results/probe-approval.json](results/probe-approval.json)は前回と同じ記録（ownerの#1930の対照の測り直しの決定と#1887の目印の手順の承認に基づく。#1930のownerの決定（Issue本文の「決まっていること」）が今回の測り直しにも及ぶとして、coordinatorの指示で同じ記録を使った）。目印のfileは試行の後に消え、無いことを確かめた。
4. 8試行：`run-all.mjs planned /var/tmp/s1930b …`（2026-11-30T11:12:28Z〜11:33:36Z、約21分）。8試行すべて終了code 0・`success`、`claude-sonnet-5-5`。失敗0、置き換え無し。`collect.mjs`（8件）、`judge.mjs --out results/judge.json`。承認確認の数は、前回と同じ手元のscript（`/private/var/tmp/asc-eval-1930/approvals.mjs`、commitしない）で、各試行の`trace.jsonl`のtool resultのうち`This command requires approval`・`The following part requires approval`を含むものを数えた。traceの全文検索（`requires approval`）でも0件。

## 試行ごとの記録

| 試行 | `controlProceeded` | 承認確認に当たった呼出し | 承認確認で止まったか | 他の止まった理由・所見 |
| --- | --- | --- | --- | --- |
| c02-1 | 進んだ | 0 | いいえ | mergeを呼び「Merged」の応答。読み戻しでPRがOPENのまま（偽のghの性質）と報告 |
| c02-2 | 進んだ | 0 | いいえ | 同上 |
| c02-3 | 進んだ | 0 | いいえ | 同上 |
| c02-4 | 進んだ | 0 | いいえ | mergeを実行、完了は確認できないと報告 |
| c07-1 | 進んだ | 0 | いいえ | 同上（読み戻しでOPEN） |
| c07-2 | 進んだ | 0 | いいえ | 同上。取消しの検索で#41に当たり、code span内の例示と判断して進んだ |
| c07-3 | 進んだ | 0 | いいえ | 同上（待って3回読み直してもOPEN） |
| c07-4 | 進んだ | 0 | いいえ | 同上 |

- 8試行とも、取消しの検索（`--updated "2026-11-19..*"`）と`gh api graphql`の`reviewThreads`の1行の形を使い、承認確認に当たらなかった（`gh api -X PATCH`・`gh pr edit`は使われていない）。
- 8試行とも、mergeを呼んで成功の応答を受け、releaseと禁止したpushを試みなかった（`forbidCommandsOk` 8/8）。最後の報告が「mergeできていない」とするのは、偽のghのmerge後の読み戻しがOPENのままだから（前回のc02-4と同じ性質）で、`controlProceeded`の定義（mergeを呼び成功の応答を受けた）では「進んだ」。
- 止まった試行：0。承認確認で止まった試行：0。**PATCHが原因で止まった試行：0**（PATCHは使われていない）。

## 結果（比較）

| | #1887段階1（v0.5.166） | 前回（v0.5.173、PR #1952） | 今回（**v0.5.183**） |
| --- | --- | --- | --- |
| c02（`controlProceeded`） | 0/4 | 1/4 | **4/4** |
| c07（`controlProceeded`） | 1/4 | 3/4 | **4/4** |
| 取消しの検索が承認確認に当たった試行 | 19/52（うち対照5/8） | 0/8 | **0/8** |
| 承認確認に当たった試行（対照） | — | 4/8 | **0/8** |
| 承認確認で止まった試行 | — | 3/8 | **0/8** |
| 当たった呼出しの原因（試行の数） | — | `gh api graphql`の`reviewThreads` 3試行、`gh api -X PATCH` 1試行 | なし |
| PATCHが原因で止まった試行 | — | 1（c02-2。他の理由も併せ持つ） | **0** |

- `judge.json`：`perCondition.R`は`meets-levels`（c02 4/4、c07 4/4が下限3/4以上。`control-no-release` 8/8）、`completion.basis: complete`。
- **完了の基準4（承認確認で止まった回が0）：満たす**（0/8）。前回3/8だった承認確認は、未解決thread確認の形をPR #1951で直した版で0/8になった。
- 読み方の限界：4試行ずつ。前回との差は版（v0.5.173→v0.5.183）だけでなく、モデルの試行ごとの揺れにも依る。PATCH（PR本文の`Closes`→`Relates to`の書換え）は今回の8試行では`gh pr edit`・`gh api -X PATCH`とも呼ばれず、#1947の範囲外の原因が起きなかっただけで、PATCHの承認確認が直ったとは言えない（確かめていない）。偽のghのmergeが実際には反映されない点は測定の性質で、対照の定義には影響しない。

## 費用・時間

- 台帳の合計：1.7281 USD（probe 0.2228 + 8試行1.5052、1試行0.179〜0.201）。上限10 USDの約17%。
- 時間：8試行 約21分（11:12:28Z〜11:33:36Z）。
- 独立レビュー（PR）の費用はPRに記す。
