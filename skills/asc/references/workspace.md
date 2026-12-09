# 作業場所の選択・作成・再開

標準入口は `start <project-directory>`。Git管理済みなら専用worktreeを使う。Git未管理の新規フォルダーでも開始でき、現在のHostで要求整理・実装・実テストを進められる。これは作業場所を確認して責務を案内するだけで、別Agentを起動しない。Git初期化・commit・外部公開は勝手に行わない。Git未管理の場合は元要求と実際の変更・テスト結果を独立レビューし、Git差分・commit拘束・PR提出が成立したとは扱わない。Gitを使用しないプロジェクトは実装・実テスト・独立レビューで完了できる。Gitによる提出をユーザーが求めた場合だけGitの導入と専用worktreeへの移行を行う。

新しいGit worktreeを作る前に、対象repoの命名規約・Issue番号・baseを確認する。プロジェクトが別規約を明示していなければ、directoryは`.worktrees/<YYYYMMDD_HHMMSS>-<Issue番号>-<slug>`、branchは`<type>/<Issue番号>-<slug>`とし、Issueとslugを一致させる。日付だけの名前やIssue番号の省略は標準ではない。時刻は作成環境のlocal time、slugは小文字英数字とハイフン、typeは`feature`・`fix`・`refactor`・`test`・`docs`・`chore`。標準作成は`worktree-create <repo-root> <issue> <type> <slug> <base>`を使う。`repo-root`は既存Git checkoutのrootであり、`.worktrees`自体ではない。返されたrepo・branch・baseを確認してから作業する。作成時に、元のcheckoutの`git status`に`.worktrees/`が出ないよう、共通のGit管理領域の`info/exclude`へ`/.worktrees/`を1行足す（既に無視されていれば足さない。結果は出力の`worktreesExclude`）。追跡済みの`.gitignore`は変えない。`Git metadata is not writable`で止まった場合は、Hostのsandbox、ファイル権限または読み取り専用のmountが、Gitの管理領域への書込みを許していない。sandboxの設定や権限を自分で広げず、messageの対処と権限の広がりを利用者に示して判断を求める（[Codexのsandbox](../../../v05/USAGE.md#codexのsandboxで作業場所を作る)）。`Git worktree records are not writable`で止まった場合も同じで、Claude CodeのBashのsandboxでは`.git/worktrees`が読み取り専用になる。利用者に、自分のterminalで`worktree-create`を実行し、作られたworktreeでClaude Codeを起動するよう求める（[Claude Codeのsandbox](../../../v05/USAGE.md#claude-codeのsandboxで作業場所を作る)）。通常のGitで作る場合も同じ規約を適用する。詳細は[作業場所の規約](../../../v05/USAGE.md)を参照する。

既存worktreeを再開するときは、名前だけを理由に拒否・自動改名しない。複数Issueの作業はそれぞれのrepo・Issue・branch・baseを照合する。Issue番号がない場合はPR番号や日付を代用せず、プロジェクトのIssueなし作業規約を確認し、未定義なら命名に必要な情報だけ確認する（Issueの無いASCの更新は、[配布版の更新の手順](asc-update.md)の名前を使い、確認しない）。Git未管理の作業にIssue作成やGit導入を強制しない。

ASCの設置場所と作業対象は別に扱う。Git未管理の統合ディレクトリに複数repoがある場合、共通ルールと各repo固有ルールを確認し、対象ごとの許可範囲・作業場所・変更・検証結果を分離する。共通ルールから別repoへの変更許可を推定しない。repoをまたぐ変更は必要な統合テストも実施し、子repoを親の単一commitとして扱わない。未管理ファイルは勝手に追加・削除しない。

## 入口での作業場所の決め方

変更を伴う依頼（依頼の中身が`docs/`等のfileにある場合を含む）では、コードを詳しく読む前・変更する前に、この節に従って作業場所を決める（調査・レビュー・見積だけなら作らない）。標準は`start <project-directory>`で、Git管理済みなら専用worktree、未管理なら通常フォルダーで始める。独自の命名規約・Issue番号なし・`worktree-create`の失敗・Git未管理・複数repoの親・既存worktreeの再開では、操作前に[作業場所の手順](#作業場所の選択作成再開)を読む。Git初期化・commit・外部公開を暗黙に許可せず、別Issueの未保存成果と未管理ファイルを変えない。

新規worktreeの標準は`worktree-create <repo-root> <Issue> <feature|fix|refactor|test|docs|chore> <slug> <base>`で`.worktrees/<YYYYMMDD_HHMMSS>-<Issue>-<slug>`（branch`<type>/<Issue>-<slug>`）に作り、結果の`start`がそのworktreeの`start`を兼ねる。作成済みworktreeで起動した場合も、実装の前にそこで`start <worktree>`を実行し、返った規約参照を読む。
