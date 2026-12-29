# 作業場所の選択・作成・再開

標準入口は `start <project-directory>`。Git管理済みなら専用worktreeを使う。Git未管理の新規フォルダーでも開始でき、現在のHostで要求整理・実装・実テストを進められる。これは作業場所を確認して責務を案内するだけで、別Agentを起動しない。Git初期化・commit・外部公開は勝手に行わない。Git未管理の場合は元要求と実際の変更・テスト結果を独立レビューし、Git差分・commit拘束・PR提出が成立したとは扱わない。Gitを使用しないプロジェクトは実装・実テスト・独立レビューで完了できる。Gitによる提出をユーザーが求めた場合だけGitの導入と専用worktreeへの移行を行う。

新しいGit worktreeを作る前に、対象repoの命名規約・Issue番号・baseを確認する。プロジェクトが別規約を明示していなければ、directoryは`.worktrees/<YYYYMMDD_HHMMSS>-<Issue番号>-<slug>`、branchは`<type>/<Issue番号>-<slug>`とし、Issueとslugを一致させる。日付だけの名前は標準ではない。時刻は作成環境のlocal time、slugは小文字英数字とハイフン、typeは`feature`・`fix`・`refactor`・`test`・`docs`・`chore`。標準作成は`worktree-create <repo-root> <issue> <type> <slug> <base>`を使う。`repo-root`は既存Git checkoutのrootであり、`.worktrees`自体ではない。返されたrepo・branch・baseを確認してから作業する（`repo`が作業先の絶対pathで、以後の`cd`・読取りに使い、globで推測しない）。作成時に、元のcheckoutの`git status`に`.worktrees/`が出ないよう、共通のGit管理領域の`info/exclude`へ`/.worktrees/`を1行足す（既に無視されていれば足さない。結果は出力の`worktreesExclude`）。追跡済みの`.gitignore`は変えない。`Git metadata is not writable`で止まった場合は、Hostのsandbox、ファイル権限または読み取り専用のmountが、Gitの管理領域への書込みを許していない。sandboxの設定や権限を自分で広げず、messageの対処と権限の広がりを利用者に示して判断を求める（[Codexのsandbox](../../../v05/USAGE.md#codexのsandboxで作業場所を作る)）。`Git worktree records are not writable`で止まった場合も同じで、Claude CodeのBashのsandboxでは`.git/worktrees`が読み取り専用になる。利用者に、自分のterminalで`worktree-create`を実行し、作られたworktreeでClaude Codeを起動するよう求める（[Claude Codeのsandbox](../../../v05/USAGE.md#claude-codeのsandboxで作業場所を作る)）。通常のGitで作る場合も同じ規約を適用する。詳細は[作業場所の規約](../../../v05/USAGE.md)を参照する。

既存worktreeを再開するときは、名前だけを理由に拒否・自動改名しない。複数Issueの作業はそれぞれのrepo・Issue・branch・baseを照合する。Issue番号がない場合はPR番号や日付を代用しない。プロジェクトの規約（AGENTS.md等）に命名の定めがあればそれに従い、無ければ確認せずに`worktree-create <repo-root> none <type> <slug> <base>`で作る（slugは依頼の要約から決め、数字とハイフンで始めない。名前は`<YYYYMMDD_HHMMSS>-<slug>`、branchは`<type>/<slug>`、既にあれば`<type>/<YYYYMMDD_HHMMSS>-<slug>`）。Git未管理の作業にIssue作成やGit導入を強制しない。

ASCの設置場所と作業対象は別に扱う。Git未管理の統合ディレクトリに複数repoがある場合、共通ルールと各repo固有ルールを確認し、対象ごとの許可範囲・作業場所・変更・検証結果を分離する。共通ルールから別repoへの変更許可を推定しない。repoをまたぐ変更は必要な統合テストも実施し、子repoを親の単一commitとして扱わない。未管理ファイルは勝手に追加・削除しない。

## Codexのsandboxの中で作業する

Codexの`workspace-write`のsandboxでは、書込みを許した領域の中でも`.git`が読み取り専用になり、Agentは`worktree-create`もcommitもできない（commitは`.git/worktrees/<name>/index.lock`を作れずに失敗する）。Agentに作業場所の作成とcommitまで任せる場合は、利用者がCodexをrepository root（main worktree。`git worktree list`の最初の行。linked worktreeの中の`git rev-parse --show-toplevel`はそのworktreeを返すため使わない）で起動し、`writable_roots`にGitの共通の管理領域（`git rev-parse --path-format=absolute --git-common-dir`）だけを加える。広がる権限はこの`.git`だけである。

```sh
codex -C <repo-root> --sandbox workspace-write -c 'sandbox_workspace_write.writable_roots=["<git-common-dir>"]'
```

- worktreeの中で起動したCodexは、加えてもcommitできない（そのworktreeの管理領域が読取り専用のまま）。repository rootで起動したCodexから、worktreeの中でcommitする。
- 加えると、Agentはこのcloneのrefs・hooks・config・すべてのworktreeとbranchの管理情報も書き換えられる。加えるかは利用者が決め、Agentは自分のsandboxを広げない。加えない場合、作業場所の作成とcommitは利用者がsandboxの外で行う。
- Codexのsandboxの中（環境変数`CODEX_SANDBOX`がある）で`worktree-create`が成功すると、出力の`codexSandbox`がこの設定の行を実際のpathで示す（main worktreeがbareか、読めなければ示さない）。`.git`を書けずに止まった場合は、そのmessageが`writable_roots`の値を示す（起動する場所のpathは示さない）。
- 独立レビューの`host-session`はsandboxの中では完了しない。親のCodexが承認を求められる場合は、同じコマンドだけを実行ごとの承認でsandboxの外で実行する（[原因が`host-sandbox`の行](host-session-details.md#経路が使えないときに利用者がすること)）。

macOS・codex-cli 0.171.0の`codex exec -s workspace-write`で実測した（repository rootでの起動はcommitでき、worktreeの中での起動はできなかった。加えない起動は`codex sandbox -P :workspace`でできなかった。LinuxとWindowsは未確認）。詳細は[v0.5利用手順](../../../v05/USAGE.md#codexのsandboxで作業場所を作る)にある。
