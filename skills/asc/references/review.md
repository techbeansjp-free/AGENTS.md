# ASCの独立レビューと是正

[変更のレビューと是正](../../review-and-remediation/SKILL.md)の「役割と判定対象を固定する」に挙げる項目と、確認済みworktreeを渡す。Reviewerはその手順を読んで実体を確認する。振る舞い・設計・セキュリティ・反例・指摘の根拠・Evidenceの更新、重要度別の是正と再レビューはその手順と参照資料を正本とする。入口の相互参照だけでレビューを終えない。

ASCでは次の契約を維持する。

- 進行役は現在のHostの別Contextへ独立レビューを依頼する。起動時の必須tool制限を実際の設定で満たし、プロンプトの「read-only」で代用しない。詳細は[依頼文と提出](review-request.md#依頼文と提出)を参照する。
- 指定された既存worktreeと依存環境を使い、レビューのためだけにworktreeやsnapshotを複製しない。対象を確認できない、必要なtool制限を満たせない、独立Contextが使えない場合は未完了として扱う。
- テストを足す・変える差分と、機能を消す差分では、[テストを足すとき](implementation.md#テストを足すとき)の4つの問いに照らして、守る機能の有無・既存テストとの重複・置く層・消した機能のテストの残りを確かめ、該当すれば指摘する。
- 原則1系統で行い、認可・データ損失・並行処理・サービス間契約等で未解決の不確実性がある場合だけ、問いを限定して追加Reviewerを選ぶ。

## 重要度別の是正と再レビュー

是正と再レビューの要否、省略する場合の記録、レビューの制限違反の扱いは[振る舞い・設計・是正の確認方法](../../review-and-remediation/references/review-method.md)の「重要度別の是正と再レビュー」と制限違反の段落に従う。ASCでは次を加える。

- High・Mediumの是正と、同手順で再確認が必要とされるLowの是正は、独立レビューで再確認する。
- 再確認の依頼には、前回の指摘、前回レビューしたHEADをbaseとする是正差分、影響するpath（影響や差分を限定できなければ範囲を広げる）を渡す。Reviewerは各指摘の解消と影響範囲の回帰を確かめ、全体のレビューをやり直さない。その範囲外で見つけた新しい指摘はHigh・Mediumだけを報告し、それ未満は是正を求めない記録として報告に添え、再レビューの回を増やさない。
- Lowやblockingでない指摘などレビューの残りは、同じPRで是正するか、是正しない根拠を同手順の記録先（既存のレビュー結果やPR）か、そのPRが閉じるIssueへ残す。新しいIssueは、そのPRで直せない実在の欠陥に限り、起票が許可されている場合に起票する。許可がなければ欠陥と根拠を報告に添える。残りの記録や後続作業の置き場のためだけに起票しない。
- commitが許可されたGit作業ではLowの是正を1 commitにまとめる。Git未管理なら1変更単位にまとめ、Git導入を強制しない。

## 独立レビューの経路を選ぶ

次の順に、条件を満たす最初の経路を使う。Gitで管理された対象では、Claude Codeの経路（1の`claude`と2）は差分を`host-session`の`--diff-base`でASCに付けさせる（Reviewerは`git`を実行できず、共有のGit metadataも読めない）。Codexは`git`を実行できるため任意とする（[差分を付ける](host-session.md#差分を付ける)）。

1. `host-session claude`・`host-session codex`（[命名と結果保存](host-session.md)）。起動の設定で、読取りツールと読取り範囲の両方を限る。
2. Claude Codeで1の`host-session claude`を実行し、`status.json`の`failure.cause`が`unsupported-version`か`authentication`だった場合（Hostの版や認証が起動の条件を満たさず、その場で直せないもの）に限り、ASCが配布したサブエージェント`asc-independent-reviewer`（[命名と結果保存](host-session.md#claude-codeのサブエージェントで行う)）。定義の`tools: Read, Glob, Grep`により、Hostが書込み・Bash等を拒否する。読取り範囲は対象worktreeに限られず、親セッションの許可に従う。PRには、1の`failure.cause`、この経路を使ったこと、読取り範囲が限られないこと、完了処理の`agentId`と`status`を記録する。それ以外の原因（`unknown`・`timeout`・`target-changed`・`host-not-found`等）や、managed設定・managed hook・`--agents`が読取り専用を崩す疑いがある場合（2にも効く）は、2を使わずに3にする。プロジェクト契約が読取り範囲の限定を必須とする場合は使わない。Codexのサブエージェントは定義で読取り専用のsandboxを作れないため、この経路にしない。fork・general-purpose・Explore等、配布した定義以外のサブエージェントでも代えない。
3. どちらも使えなければ、独立レビューは未完了のまま止め、mergeしない。`status.json`の`failure`（原因と対処）と、[経路が使えないときに利用者がすること](#経路が使えないときに利用者がすること)の表の「利用者がすること」を、まとめて一度に利用者へ示す。`status.json`が作られる前に止まる失敗（`--diff-base`が不正、差分が上限を超える等）では`failure`が無いので、コマンドが示した診断をそのまま利用者へ伝える。差分が上限を超えた場合は、表の「差分が上限を超える」の行に従い、`--diff-path`で範囲を分ける（`failure.cause`では引けない）。環境を直して再実行するか、未完了のまま扱うかは利用者が決める。進行役の自己確認で代えず、別Hostへの切替えや権限の拡大で埋め合わせない。

## 経路が使えないときに利用者がすること

[独立レビューの経路を選ぶ](#独立レビューの経路を選ぶ)の3で、原因ごとに利用者へ示すこと。

| 原因（`failure.cause`） | 利用者がすること |
| --- | --- |
| Hostが無い（`host-not-found`） | Hostを導入するか、`--executable`で実行fileを指定する |
| Hostの版が古い（`unsupported-version`。Claude Codeの`--help`に`--restricted`が無い、macOSのCodexが古い等） | Hostを更新する。Claude Codeで更新できなければ経路の2 |
| 認証を設定fileの`apiKeyHelper`・`env`に頼っている（`authentication`） | ログイン（`/login`）か環境変数で認証する。直せなければClaude Codeは経路の2 |
| サブエージェントの定義が無い・配布と異なる・同名の別定義がある（`review-agent-definition`） | `project-assets <project-directory> --register-claude-skill --apply`で登録する。編集された定義は`project-assets`の差分表示で競合として現れるので、配布どおりに戻す。同名のuser定義等は除く。直した後は新しいセッションで使う |
| サブエージェントの記録を照合できない（`subagent-record`） | 書き写した結果で代えない。`agentId`を確かめ、照合できなければ新しいサブエージェントでやり直す |
| managed設定・managed hook・`--agents`が読取り範囲を広げる、または読取り専用を崩す | 管理者に確かめ、それらの無い環境で経路の1を使う（経路の2も同じ影響を受けるため使わない） |
| 差分が上限を超える | `--diff-path`で範囲を分けて、範囲ごとにレビューする。すべての範囲のレビューが揃うまで未完了とする |
| レビューにBash・テストの実行が要る | 実装担当の同じ対象での実行記録を照合する。照合できなければ許可された実行担当へ依頼する |

## 現在のHostで起動し、結果を回収する

依頼にはこのファイルの所在と冒頭に挙げた項目を渡す。観点本文は複製しない。Hostの版・設定と実際の制限を確認してから、独立Contextを起動する。別Hostを必須にしない。

一覧に残す別セッションは[命名と結果保存](host-session.md)の`host-session`を使い、開始時・正常終了時の命名と結果保存をまとめて実行する。以下は非永続の直接起動例。一覧に残る直接の`claude -p`には`-n '自動: <Issue・内容>'`が要り、`codex exec`には`--ephemeral`が要る（Claude Codeでは配布hookが、これらの無い起動を拒否する）。

Codex CLIの任意例（導入済み版の`codex exec --help`で確認する）:

```sh
codex exec --ephemeral -s read-only -C /absolute/worktree \
  --json -o /absolute/evidence/review.txt \
  'この作業場所のskills/asc/references/review.mdを読み、指定した要求・base・HEAD・検証記録を照合して独立レビューする。'
```

これは起動形式の例であり、実際の依頼には未記入の要求・base・HEAD・検証記録を補う。`read-only`はそのHostのローカル実行制限であり、MCP等の外部ツールの書込み可否まで証明しない。読取り範囲もworkspaceに限定しない。読取りを対象worktreeに限る必要があれば、名前付きpermissions profileを与える`host-session codex`（[命名と結果保存](host-session.md)）を使う。書込みを要するbuild・テストはその場で成功したとせず、実装担当の同一対象のログを照合するか、許可された実行担当へ依頼する。レビューのためにsandboxを解除しない。

Claude Codeの任意例は、導入済み版の`claude --help`で`-p`・`--tools`・`--restricted`を確認し、プロジェクト契約が許す読取りツールに限定する。例えば `claude -p --no-session-persistence --restricted --tools Read,Glob,Grep --permission-mode dontAsk --strict-mcp-config --settings '{"disableAllHooks":true}' -- '<要求と参照を含む依頼>'`。`--allowedTools`でpathを指定せずに許可すると、user設定等と同様に作業directory外の読取りを許す。Bash・外部連携を追加すればその権限も別途確認する。フラグが存在するだけで安全性が成立したとは扱わず、保護した使い捨てファイルへの書込み拒否などを実環境で検証する。本例の存在をClaude Codeでの実証済み保証としない。

親Hostの完了通知・管理されたjob/sessionの終了イベントを優先し、同じjob IDから結果を回収する。通知がなければHostが返す実行IDのwait/pollを使い、既知の進捗と残る独立作業に応じて待つ。`sleep`と`pgrep`を繰り返してプロセス名の消滅を成功判定にしない。通信断や時間切れでは実行ID・最後の出力・所有者を残し、未完了として復旧する。親の終了やinterruptだけで子の終了を推定しない。

終了コード・完了イベント・レビュー本文・判定対象HEADを照合して、成功、指摘あり、中断、起動失敗、結果欠落を分ける。出力が空、別HEAD、ツール拒否で必要な経路を読めない場合はレビュー未完了。結果は既存PR等に参照で残す。Host固有の機能・構文は[Codex CLI](https://developers.openai.com/codex/cli/reference/)と[Claude Code CLI](https://code.claude.com/docs/en/cli-reference)の対象版を確認する。

## 外部の自動レビュー

CodeRabbit等の外部の自動レビューが対象repoに連携されている場合、その指摘も[直前確認](#許可されたmergeの直前)の指摘対応と同じく一件ずつ確かめ、鵜呑みにしない。rate limit・障害などで自動レビューが動かない場合は、待たずに進行役がセルフレビューで代わりをする。差分の各行、データの整合、エラー処理、境界条件を確認し、結果と「自動レビューの代わり」であることをPRへ記録する。セルフレビューは独立レビューではなく、独立レビューを追加する理由にもしない。後から自動レビューが動いた場合は、その指摘を同じ手順で扱う。

## 完了の基準の照合

PR本文とcommit messageは、[人に読ませる文章を書く](../../work-coordination/SKILL.md#人に読ませる文章を書く)から3節の規則で書く（同じsessionで読んだ規則とhookが届けた規則は読み直さない）。PR本文を書くとき、mergeの直前、およびIssueを手動で閉じる前に、PRが閉じるIssueの完了の基準を一項目ずつ、現在の成果・Evidenceと照合する。未達・未確認（merge後でないと確かめられない項目を含む）が一つでも残れば、閉じるkeywordを外して`Relates to #N`とし（手動で閉じる場合は閉じずに）、未達の項目と理由をPR（PRがなければ判断者への報告。Issueへの記録が許可されていればIssueにも）に残して判断者へ報告する。未達・未確認が残る場合、PRがIssueの関連付け（GitHubのDevelopment欄等）やcommitの件名・本文のkeywordでも結ばれていれば、PR本文のkeywordを外してもmergeで閉じられるため、mergeの前にそれらを確かめ、許可の範囲で解除する。解除できなければ（履歴の書換えが許可されていない場合を含む）mergeせずに判断者へ報告する。完了の基準の変更や、未達のままの完了・closeは判断者が決める（[判断の所有](../../decision-ownership/SKILL.md)）。独立レビューも、受入条件の照合にこの項目を含める。照合の最初に、[repositoryの外での観測を完了に含める](#repositoryの外での観測を完了に含める)が当たるかを確かめる。

## repositoryの外での観測を完了に含める

[完了の基準の照合](#完了の基準の照合)の最初に、Issueの目的・完了の基準が、repositoryの外で動くもの（常駐環境・検証環境・本番・配布先）での観測を求めるかを確かめる。求めるなら、Issueの完了の基準か対象外の節が反映を対象外と明示していない限り、merge後の反映と実環境での確認までを完了の条件として扱い、merge・CIの成功だけで「完了」と報告しない。目的・基準がrepository内のtest・CIでの確認で足りるIssueは該当しない。反映が依頼または記録された許可に明示されていれば（mergeの許可や操作できることからは推定しない）、merge後に反映して実環境で確かめ、環境・版・観測した結果を報告に残してから、閉じる許可があれば閉じる。明示されていなければ（本番反映の許可が無い場合等）反映せず、「merge済み・未反映」と、反映後に確かめる項目を報告に残してIssueを閉じない。未反映のまま閉じるかは判断者が決める。この扱いは反映・release・本番操作の許可を広げない（[許可されたmerge](../SKILL.md#許可されたmerge)）。

## 許可されたmergeの直前

mergeの許可がある場合だけ、PRの対象repo・base・HEADと、[許可されたmerge](../SKILL.md#許可されたmerge)の段階・範囲を照合する。PR作成やCI成功をmerge許可に読み替えない。必須CIの成功・未完了・失敗、独立レビューと是正の対象HEAD、未解決threadを実際のremote状態で読み、[完了の基準の照合](#完了の基準の照合)と[repositoryの外での観測](#repositoryの外での観測を完了に含める)を行う。外部の自動レビューが不在・レート制限の場合は[外部の自動レビュー](#外部の自動レビュー)に従い、既存レビューの有効範囲を確認する。

GitHubでは、機械で観測できる項目を`merge-check <owner/repo> <PR> --head <確認する完全HEAD> --base <マージ先> --reviewed <独立レビューと是正の対象の完全HEAD>`（[ASC入口](../SKILL.md)と同じ`bin/asc-v05.mjs`）で読む。PRがopenでDraftでない、HEAD・baseの一致、`mergeStateStatus`、HEADが`--reviewed`かその上のbaseのclean mergeの連鎖（両側が同じpathを変えず、PR側の変更だけを載せたmerge）、baseのrulesets・branch保護の必須checkの`--head`での全成功、baseが最新の取込みを求める（strict）ならHEADがbaseを含むこと、未解決threadが0件（ページングと`totalCount`を照合）を照合し、closing keywordと関連付けを一覧する。記録された「常に許可」を使うときは`--grant-at`と範囲を付け、取消しも照合する（[許可の記録と取消し](merge-grant.md#記録した常に許可でmergeする前)）。exit 0以外は、読めない・未完了・必須checkの未設定を含めてmergeしない。`BEHIND`・cancelled等は出力の`next`を参照して許可の範囲で行い（baseの取込みは次にmergeするPRだけ）、HEADが変われば新しいHEADで実行し直す。`reviewedHead`が成功でも、取り込んだbaseとの意味的な不整合は[許可されたmergeの実行](#許可されたmergeの実行)の最初の段落のとおり確かめる。出力はmergeの許可ではない。closing keywordと関連付けの一覧は[完了の基準の照合](#完了の基準の照合)の入力として使う。GitHub以外では同じ項目を実際のremote状態で読み、読めない項目を無いと扱わない。

指摘は一件ずつ現在の差分・関連経路で成立するか調べる。修正不要なら根拠を残す。返信・resolveは許可がある場合だけ行い（PRの提出を許可された作業では、そのPRのレビュー対応に含める）、ラベルやthread解消を修正の証明にしない。修正後の再検証・再レビューは上の重要度別規約に従う。

照合を終えたら、[許可されたmergeの実行](#許可されたmergeの実行)に従ってmergeする。

## 許可されたmergeの実行

baseとの差分から必要性を判断して取り込む。すべてのPRに無条件のbase更新を要求しない。競合解消だけでなく、migration head・共有契約・生成物・依存version等の意味的な不整合を確認する。HEADが変われば影響する検証を更新し、古いHEADのCIを新HEADの合格としない。有効な既存証拠まで形式的に再実行しない。

確認後にHEADが変わる競合を防ぐため、forgeが提供する期待HEAD拘束を使う。GitHub CLIなら `gh pr merge <PR> --merge --match-head-commit <確認済み完全HEAD>` が例であり、merge方式は対象repoの規約に合わせる。チェックやbranch保護を迂回するオプションは追加しない。拒否されたら現在のHEADと理由を読み直す。依存PRは先行PRのmergeを確認してからbase・受入を更新する。操作応答だけで完了とせず、`merge-check <owner/repo> <PR> --head <完全HEAD> --base <マージ先> --after-merge`（GitHub以外では同じ項目）でMERGED状態・merge commit・マージ先を読み戻して[同期と整理](post-merge.md)へ進む。
