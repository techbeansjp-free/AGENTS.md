# 別セッションの命名と結果保存

独立レビュー・設計相談を現在のHostの別セッションで実行するときは、開始名を `自動: <Issue・内容>`、正常終了後を `済: 自動: <Issue・内容>` とする。`済`は呼出しが完了した印であり、レビュー合格を意味しない。失敗・時間切れ・中断を済へ改名しない。Host内のサブエージェント機能で表示名を設定できない場合は、依頼名にこの接頭辞を使い、親の結果に実行ID・終了状態を残す。一覧の表示名が変更できたとは報告しない。協議・確認も同じで、下の`host-session`で起動する。Bashから直接起動するなら（記録の要らない試行を含む）、`claude -p`には`-n '自動: <Issue・内容>'`（記録を残さないなら`--no-session-persistence`）、`codex exec`には`--ephemeral`を付ける。Claude Codeでは配布hook（`edit-context --hook`）が、これらの無い直接起動を拒否し、書き直し方を返す。

## 一括実行

配布パッケージのNode CLIで起動・結果保存・完了時改名を一度に行う。実行するHostを明示し、別Hostへ自動切替えしない。位置引数は**レビュー対象のworktree**のまま指定する。Claude Codeは対象worktreeからHostを起動し、読取りを起動先に閉じる（セッションは対象worktreeのprojectに保存される）。CodexはGitのworktree一覧にある主要checkout（repository root）からHostを起動し、セッションの所属先とレビュー対象を分離する。どちらもCLIが起動cwdを解決するため、rootからコマンドを呼んだかには依らない。非Gitでは指定directoryを起動先・対象の両方に使う。新規Contextを作り、既存セッションの履歴を独立レビューへ継承しない。モデルは[モデル選択](../../subagent-model-selection/SKILL.md)と利用者の許可範囲で明示する。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude /absolute/worktree \
  --name '<Issue番号> 独立レビュー' --model opus --rename-model haiku --diff-base <base> \
  --prompt-file /absolute/review-request.txt --output-dir /absolute/new-review-result

node /absolute/package/bin/asc-v05.mjs host-session codex /absolute/worktree \
  --name '<Issue番号> 独立レビュー' --model '<許可されたCodexモデル>' --diff-base <base> \
  --prompt-file /absolute/review-request.txt --output-dir /absolute/new-review-result
```

`--name`には接頭辞を付けない名前を渡す。`自動: `・`済: `はCLIが付ける。先頭に付けて渡しても重複しないよう取り除き、残りが空ならエラーにする。

依頼ファイルに元要求・対象・契約・レビュー手順を含める。出力先の親directoryは事前に用意し、実行ごとに未作成のdirectoryを指定する。既存directoryは上書きしない。`--executable /absolute/host-binary`で導入済みのHostを選べる。依存の自動導入やHost設定の書換えはしない。

- Claude Code: `-p -n`で命名、事前に生成したUUIDを`--session-id`で指定。起動時と同じ起動先（対象worktree）・IDを`--resume`して`-n '済: …'`で改名する。改名は`--max-turns 1`、ツール無効で短い応答だけを行う。モデルは本体と同じものを使うが、許可された小さいモデルを`--rename-model haiku`等で明示できる。上限や権限拒否を別モデルで回避しない。モデル呼出しが一度増える。起動先を対象worktreeにし、`--add-dir`は付けない。実行本体は`--restricted --tools Read,Glob,Grep --permission-mode dontAsk --strict-mcp-config`で限定する。`--restricted`はuser・project・localの設定fileを読まず、file toolを起動先に閉じる。このためfile tool（Read・Glob・Grep）では主要checkoutのfile（Git管理外のfileを含む）・他のworktree・対象外を指すsymlinkを読めない（実測）。起動先・祖先directoryの`CLAUDE.md`が自動で読み込まれるかは確定していない。読み込まれ得る前提で扱う。Reviewerは対象側の規約をfile toolで読む。`--allowedTools`は付けない（path指定の無い`Read`等の許可は読取り範囲を限定しない）。対象が主要checkoutそのものなら、読取りは主要checkout全体（`.worktrees/`下の他worktreeを含む）になる。セッションは対象worktreeのprojectに保存され、主要checkoutのprojectの一覧には並ばないが、主要checkoutからも実行IDか表示名で`--resume`でき、worktreeの削除後も再開できる（実測）。設定fileの`env`・`apiKeyHelper`に認証を頼る環境では起動に失敗する。managed設定と`--settings`は`--restricted`でも適用され、読取り範囲を広げうるため、managed設定が範囲を広げない環境で実行する。`--restricted`の無い版では起動に失敗する。本体・改名とも`--settings '{"disableAllHooks":true}'`で通常のhookを無効化する。managed policyのhookはこの設定で無効化できないため、管理hookのない環境または管理側で読取り専用契約を満たすことを確認した環境で実行する。Bashが必要なレビューをこのコマンドだけで完了扱いしない。
- Codex: `codex app-server`の公式JSON-RPCでrepository rootを`cwd`にした新規`thread/start`、開始前に`thread/name/set`、`turn/start`、成功した`turn/completed`後に同じIDへ`thread/name/set`を送る。`turn/start`でcwdをworktreeへ変えず、セッションのroot所属を保つ。命名だけではモデルを呼ばない。`approvalPolicy: never`を指定し、サーバーからの承認要求は許可しない。`sandbox: read-only`は書込みだけを防ぎ読取り範囲を限定しないため使わず、app-serverを`-c default_permissions="asc_review_<乱数>"`と`-c permissions.asc_review_<乱数>.filesystem={…}`・`network.enabled=false`で起動し、`thread/start`・`turn/start`にそのprofile名を`permissions`として指定する。Codexは設定fileにある同名のprofileの表を`-c`の表に合成する（user設定の読取り許可が残ることを実測）ため、profile名は実行ごとに生成する。このprofileはASCの他のCodex起動と共通の基盤（`:root`の拒否、`:minimal`の読取り、macOSでは`/tmp`・`/var/tmp`を`/private`付きの表記とあわせて拒否、Codexの実行時file・Nodeの読取り）に、読取りだけを足す。足すのはレビュー対象のworktree、共有のGit metadata（全branchの履歴、ref、設定、他worktreeのindex・stage済みの内容・stashを含む。各checkoutの作業treeのfileは含まない）、macOSでは`xcode-select -p`の開発tool（`/usr/bin/git`が使う。`DEVELOPER_DIR`で利用者が変えられる。名前が`Developer`か`CommandLineTools`で終わるdirectoryだけ）である。書込み可能な場所は無い。対象等が一時directoryの下にあれば、より具体的な読取り許可が優先される。macOSで一時directoryの拒否が効くのはCodex 0.156.0以降のため、macOSでは`--version`がそれより古いか読めなければ起動前に失敗する。起動先（主要checkout）のAGENTS.mdは読めず、対象とは別の版でもあるため、`-c project_doc_max_bytes=0`でproject指示の自動読込みを止め、Reviewerが対象側の規約を読む（user単位の指示は従来どおり読み込まれる）。sandbox内の補助処理がCodexを再実行するため、`--executable`やPATH（WindowsではPATHEXTの拡張子だけ）から実体を解決して起動する。npmのlauncher（`bin/codex.js`）はNodeで起動し、そのpackageと現在のplatform用のnative packageを読取りに加える。`.cmd`・`.bat`のwrapperは拒否する。名前付きprofileは実験的APIの項目のため`initialize`で`experimentalApi`を有効にし、`thread/start`の応答の`activePermissionProfile`が生成したprofile名で`extends`を持たない場合だけturnを始める。それ以外は失敗し、読取りを広げて続行しない。対象が主要checkoutそのものなら、読取りは主要checkout全体（`.worktrees/`下の他worktreeを含む）になる。Codexが起動するMCP server等はsandboxの外で動き、このprofileでは読取りを限定できない。実測したのはmacOSでnative実行fileを直接起動する導入形態である。npm導入・Linux・Windows、shell以外の組込みtoolの読取り、modelを呼ぶturnでの読取りは未実測である。MCP等の外部連携の権限は別途確認する。ローカルsandboxだけを外部書込み防止の保証にしない。

両Hostへ起動先・対象worktreeの絶対path・開始時HEADを追加指示する。起動先が対象と異なる場合（Codexで対象がworktreeのとき）は、rootが一覧用の場所であってレビュー対象ではないと明示する。対象側のAGENTS.md/CLAUDE.md・入れ子規約を読む。Claudeの追加指示とCodexのdeveloperInstructionsにこの境界を入れる。mainの同名fileや別worktreeで代用せず、必要なGit操作は対象pathを指定する。本体終了後の検査で対象HEADが変わっていれば失敗とし、完了改名しない。改名後も再検査し、変更を検出した場合は結果を保持して`status: failed`とする。改名済みの表示名は取り消さず、`naming`には実際の改名結果を残す。Gitの更新とHostの改名は原子的ではなく、検査後の変更まで防ぐものではない。未commit差分もレビュー対象に含める場合は、その内容と検証対象の一致を依頼側で維持する。

主要checkoutが消えている・bare構成で主要checkoutがない・Gitメタデータが壊れている場合は無名の別の場所へfallbackせず起動前に停止する。非Git判定のために壊れたGit状態を無視しない。

Hostの版・rootと対象worktree双方のhookや外部ツール設定は起動前に確認する。必須制限を満たせない場合は未完了。表示名のためにsandboxや承認を解除しない。セッションのjsonl・index・DBを直接編集しない。Claudeのworktree別の保存場所を探したり、Codexの最新セッションを推測して改名したりせず、この実行のIDだけを使う（サブエージェントの完了処理は、Agentツールが返したIDの記録だけを読む）。

## 差分を付ける

Gitで管理された対象では、`claude`と`claude-subagent`に`--diff-base <base>`が必須である（無ければ起動前に止まる）。読取りツールだけのReviewerは`git`を実行できず、Claude Codeの`--restricted`では共有のGit metadataも読めないため、付けないと何が変わったかを確かめられない。`codex`はsandboxの中で`git`を実行できるため任意とし、付けない場合は依頼にbase・HEADを書いてReviewerに差分を取らせる（差分の全文で依頼が大きくならない）。変更の無い協議・確認（決める前の設計相談等）では`--diff-base HEAD`を付ける。commit済みの差分は空になり、未commit・未追跡の変更があればそれだけが付く。ASCが対象worktreeで差分を作り、依頼の末尾に付ける。内容は、baseとの合流点から対象HEADまでのcommit済みの変更、未commitの変更、Gitが無視しない未追跡fileである。差分は出力先の`diff.patch`に保存し、`status.json`の`diff`にbase・合流点・HEAD・byte数・sha256、変更path全体の数とhash（`changedPaths`・`changedPathsSha256`）、この実行が含むpath（`coveredPathList`）を残す。Reviewerは結果にsha256を書き、進行役はPRの記録と照合する。

- 未追跡fileはGitが無視しなければ中身ごと依頼・`diff.patch`に入る。ASCのGitは利用者のglobal ignore（`core.excludesFile`、既定の`~/.config/git/ignore`）を使わず、対象repositoryの`.gitignore`と`.git/info/exclude`だけで判定する。`.env.local`等の秘密fileが無視されていないことは、ASCと同じ条件の`git -c core.excludesFile=/dev/null status --short --untracked-files=all`で実行前に確かめる（通常の`git status`はglobal ignoreで隠したfileを表示しない）。対象外を指すsymlinkは指す先のpathだけが入る。入れ子のrepositoryは名前だけを示す。
- ASCの`git`は、user・systemの設定とattributes、外部diff・textconvを使わない。対象repository自身の設定と`.gitattributes`は効くため、`filter`の`clean`が設定されていれば作業treeとの比較で実行されうる。信頼できないrepositoryでは、実行前に`.git/config`と`.gitattributes`を確かめる。
- binaryのfileや`-diff`属性のfileは中身が表示されない。そのpathを`diff.binary`に残し、依頼にもReviewerが直接読むよう書く。

差分が256KiBを超えると、何も付けずに起動前に止まる（一部だけの差分でレビューが通るのを防ぐ）。止まるときは全変更pathの一覧とそのhashを出力する。`--diff-path <path>`（リポジトリのtop level相対。繰り返し可）で範囲を分け、範囲ごとにレビューする。すべての範囲のレビューが揃うまで独立レビューは未完了とする。揃ったことは、各範囲の`changedPathsSha256`が同じで、`coveredPathList`を合わせると全変更pathになることで確かめ、PRに各範囲の結果とあわせて記録する。

## Claude Codeのサブエージェントで行う

`host-session claude`の`status.json`の`failure.cause`が`unsupported-version`か`authentication`の場合に限る。それ以外の原因では使わない（[経路の選び方](review.md#独立レビューの経路を選ぶ)）。`project-assets --register-claude-skill`で登録した利用先には、独立レビュー用の定義`.claude/agents/asc-independent-reviewer.md`（`tools: Read, Glob, Grep`だけ）が配布される。使う直前に次を実行する。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude-subagent /absolute/worktree \
  --name '<Issue番号> 独立レビュー' --diff-base <base> \
  --prompt-file /absolute/review-request.txt --output-dir /absolute/new-review-result
```

このコマンドは親セッションと同じdirectory（親のBashのcwd）で実行する。CLIはそこから親のproject root（Gitのtop level）を求め、そこに配布どおりの定義があることを要求する。主要checkout・対象worktree・親のcwdからrootまでの間にある定義は、あれば配布どおりであることを確かめる。同じ名前（`name: asc-independent-reviewer`）を持つ別のfileがprojectの`.claude/agents/`やuserの定義（Claude Codeの設定directoryの`agents/`。既定は`~/.claude/agents/`）にあれば止まる。projectに定義が無い場所では同名のuser定義が使われ、user定義は`tools`を限らないこともあるためである。確かめた後、追加指示・依頼・差分をまとめた`request.md`を出力先に書き、`status: prepared`（終了コード0）を返す。条件を満たさなければ`failed`で止まり、サブエージェントを起動しない。Claude Codeはセッションの開始時に定義を読み込むため、定義を登録・復元した後は新しいセッションでこの経路を使う。

続けて親がAgentツールで`subagent_type: asc-independent-reviewer`を指定し、依頼には`status.json`の`request`（`request.md`の絶対path）と、そのfileを読んで従うことだけを書く（本文を貼らない）。モデルは[モデル選択](../../subagent-model-selection/SKILL.md)に従いAgentツールで指定する。出力先は親セッションが読取りを許可している場所に置く（サブエージェントは親の許可に従って読む）。表示名は付けられないため、依頼名に`自動: `を使う。

サブエージェントが終わったら、Agentツールが返した`agentId`で完了処理を行う。親は応答を書き写さない。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude-subagent --complete /absolute/new-review-result --agent-id <agentId>
```

CLIはClaude Codeが残すサブエージェントの記録（設定directoryの`projects/`の下の`subagents/agent-<agentId>.jsonl`）を読み、記録が`asc-independent-reviewer`のもので、準備の後に始まり、確かめたproject rootのセッションで動き、この`request.md`を読み、Read・Glob・Grepだけを使って終わっていることを照合する。照合できればその最後の応答を`result.txt`に写し、HEAD・差分のsha256・定義を確かめ直して`completed`を記録する。記録が見つからない・照合できない場合は`failed`（`subagent-record`）で、`result.txt`を作らない。HEADか差分が変わっていれば`failed`（`target-changed`）とする。`failed`の結果は採用しない。記録の読取りはこの照合のためだけに行い、記録を編集しない。

- 読取りツールへの限定は、配布した定義の`tools`による。fork・別の定義・書き換えた定義で起動しない。同名の定義がmanaged設定や`--agents`にあるとそちらが優先されるが、CLIからは確かめられないため、そうした設定のある環境では使わない。
- 読取り範囲は対象worktreeに限られず、親セッションの許可（permission mode・`additionalDirectories`等）に従う。user・project・managedのhookはサブエージェントでも動く。PRには、Claude Codeのサブエージェント（`asc-independent-reviewer`）で独立レビューしたこと、書込み・Bashは定義によりHostが拒否するが読取り範囲は対象worktreeに限られないこと、`status.json`の`agentId`・`status`・`agent.sha256`・`diff.sha256`を記録する。

## 記録が不要・命名機能が使えないとき

使い捨ての読取りなら`--ephemeral`を追加する。Claudeの`--no-session-persistence`、Codexの`thread/start`の`ephemeral: true`を使い、保存セッションへの命名・改名を省く。これはHostのセッション記録を残さない選択であり、ASCの結果ファイルは残る。

Codexの`exec`には命名用フラグを仮定しない。App Serverの命名APIがない版では開始時に失敗し、無名のまま処理を続けない。必要なら利用者の許可範囲で明示的に非永続を選ぶ。`codex exec --ephemeral -s read-only`等を直接使う場合も、実行ID・結果・終了状態を親で管理する。非永続機能もないHostでは自動の一覧整理が未対応と明示し、対応済みとは報告しない。

## 結果・失敗・復旧

`status.json`にHost、実際の起動先`cwd`、対象`targetDirectory`・`targetHead`、ID、指定モデル、時刻、処理状態と命名状態を保存する。Claude Codeでは、resultの`modelUsage`に現れたmodel ID（`reportedModels`。Claude Codeが内部の処理に使ったmodelも含みうる）と、終わった理由（`stopReason`・`terminalReason`・`resultSubtype`）も保存する。終了コードが0でなくてもresultがあれば保存する。effortは`effort`に`{"environment":…,"applied":"not-reported"}`で残す。resultはeffortを返さず、ASCは`--effort`を渡さない。そのため、実際に効いたeffortは記録できない。`environment`は起動時の環境変数`CLAUDE_CODE_EFFORT_LEVEL`の値（無ければ`null`）で、効いた値とは限らない。Claude Codeのresultは、`is_error`が`false`、`subtype`が`success`、`stop_reason`が`end_turn`で、`terminal_reason`があれば`completed`の場合だけ、完了したレビューとして扱う。拒否（`refusal`）や上限での途中終了（`max_tokens`等）は、本文があっても`failed`とし、`error`にこれらの値を書く。`stop_reason`を返さない版のClaude Codeは、完了と拒否を区別できない。そのため`failed`とし、`failure.cause`を`unsupported-version`とする。`result.txt`が応答、`events.jsonl`がHostの元出力、`stderr.txt`が診断。Claudeの改名出力は別ファイルで保存する。Claude Codeの`--help`はpipeでは終了時に途中で切れることがあるため、`help.txt`に受けて判定する。これらは依頼や応答を含むことがあるため、公開前に秘密情報を確認する。

応答は改名より先に保存する。改名だけ失敗しても`status: completed`と結果を保持し、`naming: failed`で報告する。終了コードは本体成功0、本体失敗2、引数・出力先・差分等のエラー1。失敗時は`status.json`と標準出力の`failure`に原因（`cause`）・利用者がすること（`action`）・根拠のfileと該当行（秘密らしい文字列を除く）を出し、標準エラーにも1行で示す。Claude Codeは起動前に`--help`で必要なoption（`--restricted`等）の有無を確かめ、無ければモデルを呼ばずに止まる。原因ごとの扱いは[経路の選び方](review.md#独立レビューの経路を選ぶ)と[経路が使えないときに利用者がすること](review.md#経路が使えないときに利用者がすること)に従う。成功コードだけで改名成功やレビュー合格と判定せず、状態と本文を確認する。命名失敗時にレビューを再実行しない。保存したID・cwdを使って公式手段で改名を再試行できる。

`--timeout-ms`は本体の待機上限（既定15分）。Codexの個別RPCとClaudeの改名は最大60秒。強制停止・プロセス障害で`running`が残ることがあり、未完了として元出力とHostの状態を確認する。親の終了から子孫プロセスの終了を推定せず、[復旧手順](../../execution-recovery/SKILL.md)に従う。

対応手段の参照: [Claude Code CLI](https://code.claude.com/docs/en/cli-reference)、[Codex App Server](https://learn.chatgpt.com/docs/app-server)、[Codex CLI](https://learn.chatgpt.com/docs/cli/reference)。

一覧の確認は、`status.json`の`cwd`（実際の起動先）と同じprojectを開き、この実行のIDと表示名で行う。Codexは主要checkoutで、公式`thread/list`のcwdフィルタでも確認できる。Claude Codeは対象worktreeのprojectに保存されるため、主要checkoutのproject単位の一覧には出ない。主要checkoutからは実行IDか表示名を指定して`--resume`する。UI固有のフィルタや別rootを開いている場合まで「必ず今の一覧に出る」とは保証しない。

Host本体とClaude改名の子プロセスへ渡す環境から、継承した`GIT_*`を除外する。他の環境変数（認証、PATH等）は保持する。Gitの対象判定だけでなくHost内のGit操作も継承設定に誤誘導されないようにする。
