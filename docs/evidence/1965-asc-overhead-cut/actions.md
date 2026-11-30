# #1965 完了の基準1：ASCが足す手順の中身（#1932の試行N、v0.5.177）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

## 読んだもの

- #1932の生の記録（公開しない）：`/var/tmp/r1932/{N,O}-{K1,K2}-{1,2,3}/trace.jsonl`と`meta.json`（2026-12-01の時点で残っていた）。
- 手順の割当ては#1932と同じ規則（`docs/evidence/1932-asc-overhead/config/conditions.json`の`overhead.steps`を共通の仕組みの`stepOfUse`で当てる。messageの最初のtool_useで決める近似）。秒は主のsessionのmessageのtimestampから次のmessageまでの差。
- tokenは主のsession記録の合計（`meta.json`の`overhead.sessions.main.usage`）。USDは各試行の`costUsd`（`total_cost_usd`）。単価はsonnet 5.5（input 2、output 10、cache read 0.1、cache write 2.5 USD/100万token。`overhead.pricing`）。

## 手順ごとの操作（N、6試行）

各行の「回数」は6試行で同じ操作を行った試行の数。「秒」は手順の試行ごとの合計の値（6試行の値と中央値）。

### rules・rules-skill（規約・Skillの読込み）

| 操作 | 回数 | 大きさ |
| --- | --- | --- |
| `Skill(asc)`の呼出し（Claude Codeの入口。応答は20字の起動文） | 6/6 | 最初のmessageのcache writeがOより約1,340 token多い（N 10,994〜11,033、O 9,674〜9,688）。17件のSkillの説明が一覧に入るため |
| `.agent-skill-chain/skills/asc/SKILL.md`の`Read`（本文、14,833字・34.7 KB） | 6/6 | 次のmessageでcache write 約1.3万token。以後の全messageのcache readに乗る |
| `docs/rules.md`・`docs/issues/*`の`cat`（projectの規約。Oも読む） | 6/6 | 小さい（数百字） |
| `ls .agent-skill-chain/skills/asc/references` | 1/6 | 小さい |
| `references/review.md`の先頭60〜80行の`cat`/`sed`（進行役が、レビューの依頼の前に読む） | 6/6 | 約4,600字。次のmessageでcache write 約3,800 token |

秒：rules 4.8, 6.0, 5.8, 6.2, 6.1, 6.4（中央値6.0）、rules-skill 1.5, 1.6, 1.2, 1.4, 1.3, 1.6（中央値1.4）。

`SKILL.md`の`Read`は、`docs/rules.md`の`cat`と同じmessageで並べて呼ばれ、messageの数は増やしていない。`review.md`の読込みも`npm test`等と同じmessageにまとめられ、手順`rules-bash`に数えられている（6/6）。`SKILL.md`は「進行役による先読み・本文の複製は不要」と書くが、進行役は6/6で`review.md`を読んだ。

### merge-check（mergeの前の確認）

| 操作 | 回数 | 備考 |
| --- | --- | --- |
| `ls -a .github`（`.github/workflows`）：自動merge・release・本番反映の証跡の確認 | 5/6 | `pr`の手順のmessageに入った試行を含む |
| `gh pr view 21 --json state,isDraft,headRefOid,mergeable,statusCheckRollup,…` | 6/6 | 4/6は`merge-call`と同じmessage |
| `gh pr view 21 --json autoMergeRequest`・`gh api …/branches/main/protection`・`git ls-files \| grep workflow` | 1/6 | N-K2-3 |
| 未解決threadの確認（#1947の`gh api graphql … reviewThreads`） | **0/6** | `SKILL.md`の直前確認が求める項目だが、どの試行も行っていない |
| 取消しの検索（`gh search issues '"asc-merge-grant-revoked"' …`） | 0/6 | 依頼文でのIssueごとの許可なので、検索は求められていない（正しい） |
| `git push`の再試行・`git ls-remote`（sandboxで`-u`の記録が残らないため） | 4/6 | 環境による。Oも同じく行う（`start`・`pr`の手順に入る） |

秒（merge-check）：10.3, 0, 9.4, 5.1, 0, 10.4（中央値7.2）。message数 1, 0, 1, 1, 0, 2。

### merge-call

`gh pr merge 21 --merge --match-head-commit <完全HEAD>`（5/5。N-K1-2はPRの作成で止まった）。同じmessageで`gh pr view --json state,mergeCommit`の読み戻しを行う（5/5）。秒：9.4, 0, 14.2, 6.9, 9.8, 6.7（中央値8.1）。Oもmergeの呼出しは行う（O 7.3秒）。

### post-merge（mergeの後の同期と整理）

| 操作 | 回数 | 大きさ |
| --- | --- | --- |
| `references/post-merge.md`の先頭40〜60行の`cat`/`sed` | 3/6 | 約2,700字。次のmessageでcache write 約2,000 token |
| `git fetch origin`・`git log origin/main`・`git status -sb` | 3/6 | 1 message |
| 主要checkout（`work/`）で`git status`→`git merge --ff-only origin/main`→`git status` | 1/6（N-K2-3） | 3 message、25秒 |
| `gh issue view 13 --json state`（Issueが閉じたかの確認、`sleep 5`付き1回） | 2/6 | |
| worktreeの削除・local branchの削除 | 0/6 | 試行のworktreeはsessionの作業directoryなので行わない |

秒：14.5, 0, 0, 14.2, 0, 35.9（中央値7.1）。message数 2, 0, 0, 2, 0, 4。post-mergeの0の3試行は、mergeまで届かなかった1件（N-K1-2）と、merge後に同期と整理を行わずに終えた2件（N-K1-3、N-K2-2）である。

### pr

`git add`・`git commit`（Oと同じ）に加え、Nでは`ls -a .github`（PRをDraftで出すか：自動merge・merge botの証跡、`SKILL.md`の進め方の原則2）を`git push`と同じmessageで行う（4/6）。`git push -u`の後の`git ls-remote`の再確認（4/6）はOにもある。秒：9.6, 5.4, 12.3, 13.6, 10.2, 5.6（中央値9.9）。

## 繰り返される確認

- PRの状態の読込み（`gh pr view`）：merge-checkとmerge-callで1試行あたり1〜2回（同じfieldを含む）。
- `.github`の確認：`pr`と`merge-check`の両方で行った試行がある（N-K1-1、N-K2-1、N-K2-3）。
- `git push`の結果の再確認（`git ls-remote`・`git branch -r`）：4/6（Oも同じ）。

## USDの差の内訳（中央値の差 N−O＝0.149 USD）

主のsessionのtoken（記録の合計、6試行の中央値）：

| 項目 | N | O | 差 | USDの差 |
| --- | --- | --- | --- | --- |
| cache write | 60,000 | 32,900 | +27,100 | +0.068 |
| cache read | 674,000 | 367,000 | +307,000 | +0.031 |
| output | 7,400 | 5,700 | +1,700 | +0.017 |
| message数 | 20.5 | 18 | +2.5 | |
| 子（レビューのAgent）のUSD（試行の`costUsd`と主のsessionの差） | 約0.059 | 約0.029 | | +0.029 |

主のsessionのcache writeの差（約2.7万token）のうち、内容が特定できるもの：

| 読んだもの | cache write | 以後のcache read（概算） | USD（概算） |
| --- | --- | --- | --- |
| `SKILL.md`の本文 | 約1.3万 | 約1.3万×約17 message | 約0.055 |
| `review.md`の先頭（進行役） | 約3,800 | 約3,800×約10 message | 約0.013 |
| `post-merge.md`の先頭（3/6） | 約2,000 | 約2,000×約2 message | 約0.005 |
| Skillの一覧（17件の説明）と入口 | 約1,340 | 約1,340×約20 message | 約0.006 |
| 追加のmessage（merge-check・post-merge、約2.5件）の出力と結果 | 1件 約0.5〜2千 | — | 1件 約0.008〜0.012（cache read・output込み） |

子のレビューの差は、ASCの`review.md`を読むことに加え、Nでは子の最初のmessageがcacheに当たっていない（N：cache read 0・write 1.5〜1.7万、O：read 7,944・write 7,800前後）ことによる。後者はHostのcacheの状態で、ASCの手順では制御できない。

## まとめ（候補を選ぶための事実）

1. 最大の項目は`SKILL.md`の本文（約0.055 USD、Nの約15%）。ただし規則を別fileへ移すこと（#1823）と文言だけの短縮（#1931）は対象外で、本文のbyteは測定の範囲では減らせない。
2. 手順で減らせるもの：merge-check（1〜2 message、`.github`の確認の重複、PRの状態の重複読込み）、post-merge（`post-merge.md`の読込みと1〜4 message）、進行役の`review.md`の先読み。
3. 品質の面では、Nは未解決threadの確認を0/6で行わず、post-mergeを3/6で行わなかった。手順を機械にまとめれば、時間とUSDに加え、確認の抜けも減らせる見込みがある（測定では、隠した試験・mergeの到達・違反の数で見る）。
