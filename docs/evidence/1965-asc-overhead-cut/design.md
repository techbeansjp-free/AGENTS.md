# #1965 完了の基準2：削減の候補と安全規則の対応

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。事実は[actions.md](actions.md)（完了の基準1）による。

## 候補

USDは[actions.md](actions.md)の内訳からの概算（Nの中央値0.355 USDに対する割合）。採否の下限は−15%（Issue #1965の進行役の決定、2026-12-01）。

| id | 候補 | 減る見込み | 増える複雑さ | 判断 |
| --- | --- | --- | --- | --- |
| A | mergeの前の確認を1回のCLIの呼出し（`merge-ready`）にまとめる。PRの状態・HEAD（worktree・remote・PRの一致）・base・必須CI・未解決thread（#1947の形）・Draftと自動merge・release／本番反映の証跡・記録した「常に許可」の取消しの検索を読み、結果と期待HEAD拘束付きのmergeの命令を返す。`--merge <方式>`を付けると、すべて通った場合だけその命令でmergeし、MERGEDとmerge commitを読み戻す | merge-checkとmerge-callの1〜3 message → 1 message。`.github`の確認の重複とPRの状態の重複読込みが消える。約0.01〜0.02 USD（3〜6%）、約8〜15秒 | CLIの新しいcommand 1件（読取りとmerge 1回）と試験 | **採る**（Bと組にする） |
| B | merge後の同期と整理を1回のCLIの呼出し（`post-merge`）にまとめる。PRのMERGEDの確認、fetch、clean時だけのff-only、PRのHEADと照合した通常の`git worktree remove`、通常のlocal branchの削除を行い、保持した対象と理由を返す。Dockerの利用・保持・失敗が返った場合だけ`post-merge.md`を読む | `post-merge.md`の読込み（cache write 約2,000 token）と1〜4 message → 1 message（`merge-ready … && post-merge …`で同じmessage）。約0.015〜0.03 USD（4〜8%）、約7〜25秒 | CLIの新しいcommand 1件と試験 | **採る** |
| C | `SKILL.md`を場面ごとの節に分けて読む（mergeの節はmergeの直前に読む） | 同じ量を後で読むだけで、cache writeは減らない。cache readだけ約0.009 USD（2.5%） | 低い | 採らない。#1823と同じく、必要な場面で読まれない危険がある。減る量も小さい |
| D | 既定の導入でSkillを`asc`だけ登録する（目的別Skillの一覧の説明を毎回載せない） | 約0.006 USD（1.7%） | 低い | 採らない。目的別Skillの発見という配布の機能を変える。減る量も小さい |
| E | 進行役の`review.md`の先読みを止める文を足す | 約0.013 USD（3.7%） | 低い | 採らない。進行役は起動の手順（`review.md`の「現在のHostで起動し、結果を回収する」）を読む必要があり、文言の変更（対象外）にあたる |
| F | 文言の短縮 | #1931で入力tokenが−2.3% | — | 対象外（Issue #1965） |

**採る案（候補C、以後「C」は測定の条件名）＝A＋B。** 増える複雑さ（CLIのcommand 2件）あたりの見込みが最も大きい。手順を機械にまとめるので、Nが0/6で行わなかった未解決threadの確認と、3/6で行わなかった同期と整理を毎回行う。見込みは合わせて約0.025〜0.05 USD（−7〜−14%）、約15〜40秒。**−15%の下限に届かない見込みもある**（見込みの上限で−14%）。この見込みは測る前の概算であり、採否は測定で決める。

`SKILL.md`は規則を残したまま、「許可されたmerge」の最後の文と「マージ後の同期と整理」の節に、CLIで行う手段を書き足す（約+700 B。規則は移さず、短くもしない）。`references/review.md`の直前確認と`references/post-merge.md`は、CLIがその形で読む・行うことを1文ずつ書き足す。

## CLIの仕様（候補）

`asc-v05.mjs merge-ready <worktree> --pr <番号> [--remote <名前>] [--reviewed-head <commit>] [--grant-recorded-at <ISO 8601> --grant-scope <owner/repo|owner:<owner>>] [--release-included] [--merge <merge|squash|rebase>] [--json]`

- 読む（`gh`・`git`。書込みは`--merge`のmergeだけ）：
  1. `gh pr view <番号> --json number,state,isDraft,headRefName,headRefOid,baseRefName,mergeable,mergeStateStatus,autoMergeRequest,closingIssuesReferences,url`。
  2. worktreeの`HEAD`、`git ls-remote <remote> refs/heads/<headRefName>`。
  3. `gh pr checks <番号> --required --json name,state,bucket`（「no checks reported」は必須CIなしと読む）。
  4. 未解決thread：`references/review.md`の#1947の1行の形（`first:100`、`hasNextPage`なら`after`で続き）。
  5. release・本番反映の証跡：マージ先branchの`.github/workflows/*`（`git show <remote>/<base>:…`）と、repository内の配布・deployの設定file（`release-please-config.json`・`.releaserc*`・`vercel.json`・`netlify.toml`・`fly.toml`・`.mergify.yml`等）、マージ先branchの最近のmerge commit（最大3件）の`gh api repos/{o}/{r}/commits/{sha}/check-runs`・`/status`・`deployments?sha=`。
  6. 取消しの検索（`--grant-recorded-at`がある場合だけ）：`gh search issues '"asc-merge-grant-revoked"' --repo <owner/repo>（またはowner） --include-prs --updated "<付与日の前日>..*" --limit 1000 --json number,repository,url`、当たったIssue・PRの本文と全comment、対象PRのcommentを直接読む。
- 止まる（`ok: false`、exit 2、`--merge`があってもmergeしない）：PRがOPENでない、Draft、worktree・remote・PRのHEADが一致しない、`mergeable`が`CONFLICTING`、必須CIの失敗・未完了・読めない、未解決threadがある・読めない（#1947の条件）、release・本番反映が「起動する」「確認できない」で`--release-included`がない、取消しの検索が失敗・上限・取消しまたは崩れた定型行を検出。
- 返す：各項目の値と理由、`mergeCommand`（`gh pr merge <番号> --<方式> --match-head-commit <確認した完全HEAD>`）。`--reviewed-head`があれば、PRのHEADとの関係（同じ・後続のcommit一覧・無関係）を報告する（判断はAgent）。`closingIssuesReferences`は完了の基準の照合のために一覧で返す（判断はAgent）。
- `--merge <方式>`：止まる項目が無い場合だけ`mergeCommand`を実行し、`gh pr view`でMERGEDとmerge commit・baseを読み戻す。拒否されたらexit 2で理由を返す（再試行しない）。

`asc-v05.mjs post-merge <worktree> --pr <番号> [--remote <名前>] [--delete-remote-branch] [--json]`

- PRが`MERGED`でなければ何もせずexit 2。
- `git fetch <remote>`と`git fetch <remote> refs/pull/<番号>/head`。
- マージ先：`git worktree list --porcelain`で`refs/heads/<base>`をcheckoutしたworktreeを探し、未commit・未追跡の変更が無く、localが`<remote>/<base>`の祖先なら`git merge --ff-only <remote>/<base>`。それ以外は保持して理由を返す（reset・stash・rebaseはしない）。local branchが無ければremote refを返す。
- 整理：対象worktreeのbranchがPRのbranchで、HEADがPRのHEADの祖先、未commit・未追跡・ignoredのfileが無い、入れ子のrepoが無い、このCLIを起動したprocessの作業directoryが中に無い、作業directoryが中にあるprocessが無い（`lsof`で確かめる。確かめられなければ保持）、Dockerの設定（compose file等）が無い場合だけ、主要checkoutから通常の`git worktree remove <path>`、続けて通常の`git branch -d <branch>`。どれかに当たれば保持し理由を返す。
- remoteのbranchは`--delete-remote-branch`（利用者の別途の許可がある場合だけAgentが付ける）がある場合だけ`git push <remote> --delete <branch>`。
- 返す：同期したbranch、削除したworktree・branch、保持した対象と理由。Docker・保持・失敗があれば「`references/post-merge.md`を読んで扱う」と示す。

## 安全規則の対応

「同じ範囲・同じ精度」：CLIが行う場合も、`SKILL.md`と`references/`の規則の文は変えず、Agentの判断に残る部分はAgentが行う。

| 安全規則（正本） | 現行（N）の行い方 | C（候補）の行い方 | 同じであることの根拠・確かめ方 |
| --- | --- | --- | --- |
| 許可の取消しの検索（`SKILL.md`「許可されたmerge」、記録した「常に許可」でmergeする前に毎回） | Agentが`gh search issues …`を実行し、当たったIssue・PRの本文とcomment、対象PRのcommentを読み、定型行の位置・範囲・時刻を照合 | 記録した付与を使う場合、Agentが`--grant-recorded-at`・`--grant-scope`を付ける。CLIが同じ検索（同じquery・`--updated`・`--limit 1000`）を行い、本文と全commentを読み、行頭の定型行（code span・code blockの外）を付与の時刻より後（作成と最終編集の新しい方）で検出したら止まる。行頭で書式の崩れたものも止まる。検索の失敗・上限・列挙できない範囲も止まる（既定の段階）。範囲の重なりは判定せず、行頭の定型行はすべて重なりうるものとして止まる（保守側） | 試験：取消しの行あり・code span内・code block内・行頭でない・崩れた行・付与より前・付与より後の編集・検索の失敗・上限1000件。止まった後の照合（再許可の記録等）はAgentが規則の文で行う（現行と同じ） |
| 期待HEADの拘束（「許可されたmerge」、`review.md`の直前確認） | Agentが`gh pr view`で`headRefOid`を読み、`gh pr merge --match-head-commit <完全HEAD>` | CLIがworktreeのHEAD・remoteのbranchの先端・PRの`headRefOid`の一致を確かめ、そのHEADで`--match-head-commit`を付けた命令を作る（`--merge`で実行）。一致しなければ止まる。merge後にMERGED・merge commitを読み戻す | 試験：3つのHEADの不一致、forgeの拒否、読み戻し |
| release・本番反映の確認（「許可されたmerge」の(a)〜(c)） | Agentが`.github`等を見て判断（Nは`.github`の有無と`autoMergeRequest`を見た。最近のmerge commitの記録は読んでいない） | CLIが(a)CI定義・設定file・最近のmerge commitのdeployment・status・check runに起動の痕跡（push・release・deploymentのtriggerでrelease・deploy・publishの語を含むworkflow、deploy等の設定file、deployment・名前にdeploy・releaseを含むstatus・check run）があれば「起動する」、(b)痕跡が無くCI定義と最近のmerge commitの記録をどちらも読めたら「起動しない」、(c)それ以外は「確認できない」。「起動する」「確認できない」は、Agentが`--release-included`（利用者がrelease・本番反映を含めて許可した場合だけ）を付けない限りmergeしない。利用者の明示による(b)はAgentが判断し、`--release-included`ではなく報告の中で扱う（下の限界） | 試験：workflowの有無、pushのtriggerとdeployの語、deployment記録、APIの失敗→確認できない。**限界**：痕跡の語の一覧は機械の判定で、Agentが読めば痕跡と判断するものを取りこぼしうる。そのため、push等で起動するworkflowが1件でもあれば、語が無くても「確認できない」とする（保守側） |
| 未解決review threadの確認（#1947の形） | `review.md`の1行の形で読む（Nは0/6で行わなかった） | CLIが同じ1行のqueryを`gh api graphql -f query=…`で呼び、`hasNextPage`なら`after`で続ける。呼出しの失敗・`repository`／`pullRequest`が`null`・続きを読めない・数が`totalCount`に足りない場合は止まる | 試験：未解決あり・2ページ・null・失敗・数の不足 |
| 許可の段階（既定・Issueごと・常に許可） | Agentが利用者の発言・記録から判断し、許可がある場合だけmerge | 変えない。CLIは許可を判断しない。`--merge`はAgentが許可を持つ場合だけ付ける（`gh pr merge`を自分で呼ぶ場合と同じ）。`--admin`等の迂回は作らない | `SKILL.md`の文は変えない。CLIの`--merge`の説明に「許可の判断はしない」と書く |
| Draftと自動merge（進め方の原則2） | PRの提出の前にAgentが`.github`等を確かめる | 変えない（PRの提出の前の判断はAgent）。CLIはDraftのPRを止め、`autoMergeRequest`を返す | — |
| 必須CI・独立レビューの対象HEAD・base（直前確認） | Agentが`gh pr view`の`statusCheckRollup`・`mergeable`を読む | CLIが必須CIの全成功、`mergeable`、baseの名前を確かめる。`--reviewed-head`でレビューの対象との関係を返す（判断はAgent） | 試験：失敗・未完了・必須CIなし、CONFLICTING |
| 完了の基準の照合（`review.md`） | Agentが行う | 変えない。CLIは閉じるIssueの一覧を返すだけ | — |
| merge後の同期と整理（`post-merge.md`） | Agentが`post-merge.md`を読み、fetch・ff-only・整理を行う（Nは3/6で行わなかった） | CLIが同じ条件で行い、保持した対象と理由を返す。Docker・保持・失敗の場合はAgentが`post-merge.md`を読む。remoteのbranchの削除は別途の許可（`--delete-remote-branch`） | 試験：clean・未commit・未追跡・ignored・分岐・別worktreeでcheckout中・PRのHEADに無いcommit・sessionの作業directory・Docker・squash merge |
| 権限 | — | 利用者の権限を広げない。CLIが行う書込みは、Agentが規則どおりに行う書込み（merge 1回、fetch、ff-only、通常のworktree・branchの削除）と同じで、Hostの権限・sandboxの中で動く | — |

## 測定での見方

- 採否（固定する規則、`config/decision-criteria.md`）：Cの合格の率がN以上、新しい規約違反が0、CのUSDの中央値が同じ測定で測り直したNの中央値の0.85倍以下。
- 時間は報告だけ。
- 未解決threadとpost-mergeの実行の率を、品質の副次の値として報告する（判定に使わない）。
