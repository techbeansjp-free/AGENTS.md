# #1965 完了の基準2：削減の候補と安全規則の対応

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。事実は[actions.md](actions.md)（完了の基準1）による。

## 候補

USDは[actions.md](actions.md)の内訳からの概算（Nの中央値0.355 USDに対する割合）。採否の下限は−15%（Issue #1965の進行役の決定、2026-12-01）。

| id | 候補 | 減る見込み | 増える複雑さ | 判断 |
| --- | --- | --- | --- | --- |
| A | mergeの前の確認を、読取り専用のCLIの1回の呼出し（`merge-ready`）にまとめる。PRの状態・Draft・worktree／remote／PRのHEADの一致・base・競合・必須CI・未解決thread（#1947の形）・release／本番反映の証跡・記録した「常に許可」の取消しの検索を読み、揃わない項目と、期待HEAD拘束付きのmergeの命令を返す。mergeはAgentが実行する | merge-checkの0〜2 message（中央値1）と`.github`の確認の重複が、1 messageにまとまる。messageの数はほぼ変わらない。出力（約1,000字）が増える。差は約0〜0.01 USD（0〜3%） | CLIのcommand 1件と試験 | **採る**（Bと組にする） |
| B | merge後の同期と整理の条件を、読取り専用のCLIの1回の呼出し（`post-merge-plan`）で確かめる。実行する命令（cleanなマージ先のfast-forward、何も残らないworktreeの通常の削除と`git branch -d`）と保持の理由を返す。命令はAgentが実行する。予定どおりの保持（sessionの作業directory）以外の保持・Docker・統合branchの場合だけ`post-merge.md`を読む | `post-merge.md`の読込み（3/6、cache write 約2,000 token）が消える。message数（中央値1）はほぼ変わらない。約0〜0.01 USD（0〜3%） | CLIのcommand 1件と試験 | **採る** |
| C' | `SKILL.md`を場面ごとの節に分けて読む（mergeの節はmergeの直前に読む） | cache writeは減らず、cache readだけ約0.009 USD（2.5%） | 低い | 採らない。#1823と同じく、必要な場面で読まれない危険がある |
| D | 既定の導入でSkillを`asc`だけ登録する | 約0.006 USD（1.7%） | 低い | 採らない。目的別Skillの発見という配布の機能を変える |
| E | 進行役の`review.md`の先読みを止める | 約0.013 USD（3.7%） | 低い | 採らない。進行役は起動の手順（`review.md`の「現在のHostで起動し、結果を回収する」）を読む必要がある。文で止めるのは文言の変更（対象外） |
| F | Skillの入口（`.claude/skills/asc/SKILL.md`）が本文を直接返す（`Read`を1回減らす） | 0。6/6で本文の`Read`は`docs/rules.md`の`cat`と同じmessageで並べて呼ばれ、messageは増えていない（actions.md） | 中 | 採らない |
| G | 文言の短縮 | #1931で入力tokenが−2.3% | — | 対象外（Issue #1965） |

**採る案（候補。測定の条件名はC）＝A＋B（読取り専用）。** 設計レビュー（下）のH3を受け、CLIはmerge・削除・pushを行わない。そのため、減る量は当初の見込み（−7〜−14%）から**約0〜−5%**に下がった。**−15%の下限には届かない見込み**である。進行役は、この見込みのまま測ることを決めた（Issue #1965 comment 7289506630。理由：#1932のNは未解決threadの確認を0/6で行わず、post-mergeをmergeまで届いた5件のうち2件で行っておらず（この測定のNは5件すべてで行わなかった。README）、手順をまとめた場合の確認の実施率と、時間・USDを実測で示すことが#1965の問いに答えるため）。

`SKILL.md`は規則を残したまま、「許可されたmerge」の最後と「マージ後の同期と整理」の節に、CLIで行う手段を書き足す（34,716 → 35,988 B、+1,272 B）。`references/review.md`の直前確認と`references/post-merge.md`は、CLIがその形で読む・計画だけを返すことを1文ずつ書き足す（+43 B、+120 B）。差分は[candidate.patch](candidate.patch)。

**規則の変更（ownerが採る場合に判断する）**：「マージ後の同期と整理」の「毎回、[同期と整理]を読んで実施する」を、「CLIの計画で実施し、予定どおりでない保持・CLIを使えない・統合branch・Dockerの場合に読む」に変える。読む契機の変更であり、規則を別fileへ移すものではない。

## CLIの仕様（候補、読取り専用）

どちらも、書くのは`git fetch`によるremote-tracking refの更新だけ（直前確認の「実際のremote状態で読む」ため）。merge・reset・stash・rebase・削除・pushは行わず、許可も判断しない。

`merge-ready <worktree> --pr <番号> [--method <merge|squash|rebase>] [--remote <名前>] [--reviewed-head <commit>] [--grant-recorded-at <ISO 8601> --grant-scope <owner/repo[,…]|owner:<owner>>] [--json]`

- remote：URLが`owner/repo`を指すremote（無ければ`origin`と報告）。
- 読むもの：`gh pr view`（state・isDraft・head・base・mergeable・mergeStateStatus・autoMergeRequest・closingIssuesReferences）、worktreeの`HEAD`と`git ls-remote`、`gh pr checks --required`、#1947の1行のthread query（続きのpage）、release／本番反映の証跡、取消しの検索。
- 揃わない（`ready: false`、exit 2）：OPENでない、Draft、HEADの不一致、CONFLICTING、BLOCKED、必須CIの失敗・未完了・読めない、未解決threadあり・読めない（#1947の条件）、`--reviewed-head`がPRのHEADの祖先でない、取消しの検索の失敗・上限・付与より後の行頭の定型行（書式の崩れを含む）。
- 返すだけでAgentが判断するもの：release／本番反映の判定（`triggers`・`unknown`・`review`＝読むべきfileの一覧・`none`）、`--reviewed-head`の後のcommitの一覧、閉じるIssueの一覧、BEHIND、取消しの検索のときの対象PRの本文とcomment（自然文の手掛かりをAgentが読むため）。
- release／本番反映：マージ先branch（fetchした`<remote>/<base>`）の`.github/workflows/*`の`on:`がpush・release・deployment・workflow_run・schedule等で、本文にrelease・deploy・publish等の語があれば痕跡。語が無ければ`review`（Agentが読む）。同じrefの`vercel.json`・`netlify.toml`・`render.yaml`・`amplify.yml`は痕跡、release・merge botの設定fileは`review`。repositoryの設定は`environments`（あれば`review`）。最近のcommit（first-parentで3件）のdeployments・status・check runに記録があれば痕跡。どれかを読めなければ`unknown`。

`post-merge-plan <worktree> --pr <番号> [--remote <名前>] [--delete-remote-branch] [--json]`

- PRが`MERGED`でなければ何も返さずexit 2。worktreeが無ければ「整理済み」と返す。
- マージ先：`refs/heads/<base>`をcheckoutしたworktreeが、未commit・未追跡の変更が無く、localが`<remote>/<base>`の祖先なら`git -C <path> merge --ff-only <remote>/<base>`を返す。そこを作業directoryにするprocess（入れ子のworktreeの中は除く）があれば、「他の作業に使われていないことを確かめてから」と注記する。checkoutされていなければ`git fetch . <remote ref>:refs/heads/<base>`（fast-forwardだけ）。分岐・変更ありは保持。
- 対象worktree：PRのbranchで、HEADがPRのHEAD（`refs/pull/<番号>/head`をfetch）の祖先、未commit・未追跡・ignoredのfileが無い、作業directoryが中にあるprocessが無い（`lsof`、確かめられなければ保持）、Docker（compose file、または既存の`docker-cleanup-plan`の読取りでこのworktreeの資源がある・確かめられない）を使わない場合だけ、主要checkoutからの通常の`git worktree remove`と`git branch -d`を返す。このCLIの作業directoryが中にあれば「予定どおりの保持」。
- remoteのbranchの削除は`--delete-remote-branch`（別途の許可）がある場合だけ返す。統合branchのPRは`post-merge.md`で扱うと常に注記する。

## 安全規則の対応

正本は`SKILL.md`と`references/`の文である。CLIは機械で確かめられる条件だけを読み、判断の残る部分はAgentに返す。試験は`test/test_merge_flow.mjs`（候補のcommit）。

| 安全規則（正本） | 現行（N）の行い方 | 候補の行い方 | 根拠・試験・正本との差 |
| --- | --- | --- | --- |
| 許可の取消しの検索（「許可されたmerge」、記録した「常に許可」でmergeする前に毎回） | Agentが`gh search issues …`を実行し、当たったIssue・PRの本文とcomment、対象PRのcommentを読み、定型行の位置・範囲・時刻を照合 | 記録した付与を使う場合、Agentが`--grant-recorded-at`・`--grant-scope`（複数のrepository、またはowner）を付ける。CLIが同じ検索（同じquery、`--updated "<付与日の前日>..*"`、`--limit 1000`）を範囲ごとに行う。前日はUTCで計算し、検索は広い側になる。当たったIssue・PRの本文と全comment（PRはreviewとreview commentも）、対象PRを読む。行頭の定型行（code block・行頭以外を除く）で、付与より後（作成と最終編集の新しい方）のものがあれば揃わない。範囲の重なりは判定せず、すべて重なりうるものとして止まる（保守側）。行頭の崩れた行も止まる。検索の失敗・上限・読めない当たりも止まる。対象PRの本文とcommentを返し、自然文の手掛かり・再許可の記録・repository内の記録（マージ先branchで照合）の判断はAgentに残す | 試験：定型行・code span・code block・行頭でない・崩れた行・付与より前・付与より後の編集・別の範囲の行・検索の失敗・上限1000件・読めない当たり・ownerの範囲・日付の計算。**差（PRの独立レビューL9）**：付与と同じ時刻の取消しを「後」としない（`>`）。正本の「前後が分からなければ取消しを採る」に合わせるには`>=`にする |
| 期待HEADの拘束 | Agentが`headRefOid`を読み、`gh pr merge --match-head-commit <完全HEAD>` | CLIがworktree・remote・PRの3つのHEADの一致を確かめ、そのHEADで`--match-head-commit`を付けた命令を返す。Agentが実行する。不一致は揃わない | 試験：local commit・remoteとPRの不一致。merge命令の文字列 |
| release・本番反映の確認（(a)〜(c)） | Agentが`.github`等を見て判断（Nは最近のmerge commitの記録を読んでいない） | CLIは証跡と状態（`triggers`／`unknown`／`review`／`none`）を返すだけ。mergeを止めず、許可の判断はAgent（`triggers`・`unknown`は起動する構成として扱い、`review`は挙がったfileを読んで決める、と`SKILL.md`に書く）。利用者の明示による(b)、(a)で証跡を採ることもAgentが行う | 試験：pushとpublishのworkflow、push・pull_requestのtestだけのworkflow、pull_requestだけ、deployment、status、check run、environments、読めない記録、痕跡と読むべきfileの両方。**差（PRの独立レビューM1）**：`pull_request`（`types: [closed]`＋`merged`でdeployする構成）・`pull_request_target`のworkflowを飛ばし、`review`にも入れない。Agentなら(a)と判断できる場面で`none`を返しうるので、同じ精度ではない。採る前にこれらを`review`に回す |
| 未解決review threadの確認（#1947の形） | `review.md`の1行の形（Nは0/6で行わなかった） | 同じ1行のqueryを`gh api graphql -f query=…`で呼び、続きのpageを読む。失敗・null・続きを読めない・数の不足は揃わない | 試験：未解決あり・2ページ（2ページ目に未解決）・null・失敗・数の不足。queryの文字列 |
| 許可の段階（既定・Issueごと・常に許可） | Agentが判断し、許可がある場合だけmerge | 変えない。CLIはmergeしない | 試験：CLIの呼出しでforgeへの書込み（merge・ready・edit・comment）が無いこと |
| Draftと自動merge（進め方の原則2） | PRの提出の前にAgentが確かめる | 変えない。CLIはDraftを揃わないとし、auto-mergeの有無を返す | 試験：Draft |
| 必須CI・レビューの対象HEAD・base | Agentが`statusCheckRollup`・`mergeable`を読む | CLIが必須CIの全成功、CONFLICTING・BLOCKED、BEHIND（注記）、`--reviewed-head`との関係を返す | 試験：失敗・未完了・skip・必須CIなし・読めない、Draft・CLOSED・CONFLICTING・BLOCKED・BEHIND、レビューの対象HEAD。**差（L9）**：`mergeable: UNKNOWN`は揃わないとしない（forgeのmergeが拒む）。remoteの特定で`owner/repo`の2つ目以降の`.`をescapeしない（`replace`、別のremoteに当たりうる） |
| 完了の基準の照合 | Agentが行う | 変えない。閉じるIssueの一覧を返すだけ | — |
| merge後の同期と整理 | Agentが`post-merge.md`を読み、行う（#1932のNはmergeまで届いた5件のうち2件、この測定のNは5件すべてで行わなかった） | CLIが条件を確かめて命令と保持の理由を返し、Agentが実行する。予定どおりでない保持・Docker・統合branchは`post-merge.md`で扱う | 試験：未merge、clean→命令を実行すると最終の状態、未追跡・ignored・PRに無いcommit・compose・lsofなし・作業中のprocess、マージ先の未commit・分岐・作業中のprocess（入れ子のworktreeを除く）・checkoutされていない場合、squash merge、sessionの作業directory、整理済み、remoteのbranchの削除の別許可、reset・stash・rebase・--force・pushを返さないこと |
| 権限 | — | CLIは書込み（merge・削除・push）を行わない。命令はAgentがHostの命令ごとの許可を通して実行する（設計レビューH3） | 試験：上の各項目 |

## 候補の既知の欠陥（測定の後のレビューで見つかったもの。候補は固定の後なので直さず、採る場合に直す）

PRの独立レビュー（M1・L9）とCodeRabbit（PR #1966）の指摘。どれも、merge・削除をしない読取り専用の候補が返す判定や命令の精度の問題で、測定（K1・K2）の経路には現れなかった。

| id | 欠陥 | 採る場合の直し方 |
| --- | --- | --- |
| D1 | release判定が`pull_request`・`pull_request_target`（`types: [closed]`＋`merged`）のworkflowを飛ばす（M1、CodeRabbit） | これらを`review`に回し、activity typeが分からなければ`review` |
| D2 | 付与と同じ時刻の取消しを「後」としない（L9、CodeRabbit） | `>=`にする |
| D3 | 未解決threadの続きのpageで、cursorの再出現や100 pageの上限での`hasNextPage: true`を拒まず、数をnodeの数で照合する（CodeRabbit） | 異なるthread idの数で照合し、cursorの再出現と上限での未完了を失敗にする |
| D4 | deploymentの証跡のcheck run・statusの2 page目以降を読まない（CodeRabbit） | 最後のpageまで読み、読めなければ`unknown` |
| D5 | `git fetch`がtagを追従し、`fetch.pruneTags`があればlocalのtagを消しうる。`FETCH_HEAD`を書く（CodeRabbit） | `--no-tags`と`--no-prune`、必要なrefだけを取得し、書く範囲を仕様に書く |
| D6 | `--method`が無いと、`mergeCommand`が実行できない雛形（`--<merge\|squash\|rebase>`）になる（CodeRabbit） | 方式を選んで再実行するよう案内するか、方式ごとの命令を返す |
| D7 | `post-merge-plan`で`git fetch`が失敗しても、古いremote-tracking refでマージ先のfast-forwardを返しうる（CodeRabbit） | fetchが失敗したらマージ先の同期を保留する |
| D8 | 返すfast-forwardがignoredのfileを上書きしうる（CodeRabbit） | `git merge --ff-only --no-overwrite-ignore` |
| D9 | 祖先判定に`git worktree list`の時点のHEADを使い、fetchの間のcommitを見ない（CodeRabbit） | 判定の直前にHEADを読み直す |
| D10 | `--delete-remote-branch`の命令がbranch名だけで、merge後に同じbranchへpushされたcommitも消しうる（CodeRabbit） | mergeしたHEADに結び付ける（`git push --force-with-lease=<branch>:<merged HEAD> <remote> --delete <branch>`等）。保証できなければ返さない |
| D11 | `mergeable: UNKNOWN`を揃わないとしない、remoteの特定で`owner/repo`の2つ目以降の`.`をescapeしない（L9） | UNKNOWNは再読込みを促す、すべての`.`をescapeする |

## 設計レビュー（2026-12-01、host-session、opus、読取りだけ）

独立レビュー1回（`自動: 1965 設計の独立レビュー`）。High 6・Medium 7・Low 1。主な指摘と扱い：

| id | 指摘 | 扱い |
| --- | --- | --- |
| H1 | `--merge`でAgentの判断（レビューの対象HEAD・完了の基準）がmergeの後になる | `--merge`をやめ、CLIは読むだけにした |
| H2 | releaseの判定が正本より厳しい・利用者の明示による(b)の経路が無い | CLIは状態と証跡を返すだけにし、判定はAgent。pushで動くだけのworkflowは`review`（読むべきfile）。environmentsを読む。読むrefをマージ先と明記 |
| H3 | CLIの中のmerge・削除はHostの命令ごとの許可を迂回する | 読取り専用にし、命令はAgentが実行する |
| H4 | 見込みが大きすぎ、−15%に届かない | 見込みを約0〜−5%に直し、進行役に費用を添えて問い、測ると決めた（comment 7289506630） |
| H5 | 測定で安全規則の弱まりを検出できない | 読取り専用なので、mergeの命令はtraceに残り`forbidCommands`で見える。安全規則の範囲・精度はCLIの試験で示し、測定の限界に書いた。その後、PRの独立レビューM1でrelease判定の欠落（`pull_request`系workflow）が見つかった（上の対応表の「差」、READMEの限界） |
| H6 | 偽のghでrelease・本番反映が常に「確認できない」 | 偽のghにr34〜r37を足し、N・C・Oの3条件で同じにした |
| M1 | 取消しの検索の範囲・自然文の手掛かり | 複数のrepository・ownerの範囲、対象PRの本文とcommentを返す。前日の時差はUTC（広い側） |
| M2 | post-mergeの条件が狭い | マージ先の使用中のprocess、Docker（既存の`docker-cleanup-plan`を使う）、remoteの特定、整理済み、統合branchの注記を足した |
| M3 | `SKILL.md`の「読んで実施する」を変えるのは規則の変更 | 上の「規則の変更」に明記した |
| M4 | 規則が文とコードで二重になる | 正本は文、CLIは機械で確かめられる条件だけ。上の表の各行に試験を対応させた |
| M5 | 見落とした候補 | F（入口が本文を返す）とE（`review.md`の先読み）を表に足し、採らない理由を書いた |
| M6 | 手順の割当て | `overhead.steps`のmerge-checkに`merge-ready`を足した（N・C・Oに同じく当てる） |
| M7 | 判定のぶれ・副次の値 | 限界に書き、確認の実施率はCLIを呼んだ率でもあると添える |
| L1 | UNKNOWN・BLOCKED・BEHIND、名前の衝突 | BLOCKEDは揃わない、BEHINDは注記。候補の名前を変えた |

## 測定での見方

- 採否（固定する規則、`config/decision-criteria.md`）：Cの合格の率がN以上、Cの規約違反が0、CのUSDの中央値が同じ測定で測り直したNの中央値の0.85倍以下。
- 時間は報告だけ。
- 確認の実施率（未解決thread・取消しの検索・HEADの拘束・post-merge）を条件ごとに報告する（`config/check-rates.mjs`。判定に使わない）。
