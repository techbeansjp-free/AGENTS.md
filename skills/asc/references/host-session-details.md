# 別セッションの起動の詳細と例外の経路

[命名と結果保存](host-session.md)の詳細と、例外の経路である。通常の`host-session`の起動と結果の確認には、`host-session.md`だけを読めばよい。ここは、`host-session.md`や[経路の選び方](review.md#独立レビューの経路を選ぶ)が示す場合に読む。

## Hostごとの起動

Claude Codeは対象worktreeからHostを起動し、読取りを起動先に閉じる（セッションは対象worktreeのprojectに保存される）。CodexはGitのworktree一覧にある主要checkout（repository root）からHostを起動し、セッションの所属先とレビュー対象を分離する。どちらもCLIが起動cwdを解決するため、rootからコマンドを呼んだかには依らない。非Gitでは指定directoryを起動先・対象の両方に使う。

- Claude Code: `-p -n`で命名、事前に生成したUUIDを`--session-id`で指定。起動時と同じ起動先（対象worktree）・IDを`--resume`して`-n '済: …'`で改名する。改名の入力は`/rename 済: …`で、Claude Codeがモデルを呼ばずに処理する（resultの`local_command`・`num_turns`を`status.json`の`rename.result`に残す）。処理しない版では`--max-turns 1`、ツール無効のモデル呼出しになり、`-n`で改名する。そのモデルは本体と同じものを使うが、許可された小さいモデルを`--rename-model haiku`等で明示できる。上限や権限拒否を別モデルで回避しない。起動先を対象worktreeにし、`--add-dir`は付けない。実行本体は`--restricted --tools Read,Glob,Grep --permission-mode dontAsk --strict-mcp-config`で限定する。`--restricted`はuser・project・localの設定fileを読まず、file toolを起動先に閉じる。このためfile tool（Read・Glob・Grep）では主要checkoutのfile（Git管理外のfileを含む）・他のworktree・対象外を指すsymlinkを読めない（実測）。起動先・祖先directoryの`CLAUDE.md`が自動で読み込まれるかは確定していない。読み込まれ得る前提で扱う。Reviewerは対象側の規約をfile toolで読む。`--allowedTools`は付けない（path指定の無い`Read`等の許可は読取り範囲を限定しない）。対象が主要checkoutそのものなら、読取りは主要checkout全体（`.worktrees/`下の他worktreeを含む）になる。セッションは対象worktreeのprojectに保存され、主要checkoutのprojectの一覧には並ばないが、主要checkoutからも実行IDか表示名で`--resume`でき、worktreeの削除後も再開できる（実測）。設定fileの`env`・`apiKeyHelper`に認証を頼る環境では起動に失敗する。managed設定と`--settings`は`--restricted`でも適用され、読取り範囲を広げうるため、managed設定が範囲を広げない環境で実行する。`--restricted`の無い版では起動に失敗する。本体・改名とも`--settings '{"disableAllHooks":true}'`で通常のhookを無効化する。managed policyのhookはこの設定で無効化できないため、管理hookのない環境または管理側で読取り専用契約を満たすことを確認した環境で実行する。Bashが必要なレビューをこのコマンドだけで完了扱いしない。
- Codex: `codex app-server`の公式JSON-RPCでrepository rootを`cwd`にした新規`thread/start`、開始前に`thread/name/set`、`turn/start`、成功した`turn/completed`後に同じIDへ`thread/name/set`を送る。`turn/start`でcwdをworktreeへ変えず、セッションのroot所属を保つ。命名だけではモデルを呼ばない。`approvalPolicy: never`を指定し、サーバーからの承認要求は許可しない。`sandbox: read-only`は書込みだけを防ぎ読取り範囲を限定しないため使わず、app-serverを`-c default_permissions="asc_review_<乱数>"`と`-c permissions.asc_review_<乱数>.filesystem={…}`・`network.enabled=false`で起動し、`thread/start`・`turn/start`にそのprofile名を`permissions`として指定する。Codexは設定fileにある同名のprofileの表を`-c`の表に合成する（user設定の読取り許可が残ることを実測）ため、profile名は実行ごとに生成する。このprofileはASCの他のCodex起動と共通の基盤（`:root`の拒否、`:minimal`の読取り、macOSでは`/tmp`・`/var/tmp`を`/private`付きの表記とあわせて拒否、Codexの実行時file・Nodeの読取り）に、読取りだけを足す。足すのはレビュー対象のworktree、共有のGit metadata（全branchの履歴、ref、設定、他worktreeのindex・stage済みの内容・stashを含む。各checkoutの作業treeのfileは含まない）、macOSでは`xcode-select -p`の開発tool（`/usr/bin/git`が使う。`DEVELOPER_DIR`で利用者が変えられる。名前が`Developer`か`CommandLineTools`で終わるdirectoryだけ）である。書込み可能な場所は無い。対象等が一時directoryの下にあれば、より具体的な読取り許可が優先される。macOSで一時directoryの拒否が効くのはCodex 0.156.0以降のため、macOSでは`--version`がそれより古いか読めなければ起動前に失敗する。起動先（主要checkout）のAGENTS.mdは読めず、対象とは別の版でもあるため、`-c project_doc_max_bytes=0`でproject指示の自動読込みを止め、Reviewerが対象側の規約を読む（user単位の指示は従来どおり読み込まれる）。sandbox内の補助処理がCodexを再実行するため、`--executable`やPATH（WindowsではPATHEXTの拡張子だけ）から実体を解決して起動する。npmのlauncher（`bin/codex.js`）はNodeで起動し、そのpackageと現在のplatform用のnative packageを読取りに加える。`.cmd`・`.bat`のwrapperは拒否する。名前付きprofileは実験的APIの項目のため`initialize`で`experimentalApi`を有効にし、`thread/start`の応答の`activePermissionProfile`が生成したprofile名で`extends`を持たない場合だけturnを始める。それ以外は失敗し、読取りを広げて続行しない。対象が主要checkoutそのものなら、読取りは主要checkout全体（`.worktrees/`下の他worktreeを含む）になる。Codexが起動するMCP server等はsandboxの外で動き、このprofileでは読取りを限定できない。実測したのはmacOSでnative実行fileを直接起動する導入形態である。npm導入・Linux・Windows、shell以外の組込みtoolの読取り、modelを呼ぶturnでの読取りは未実測である。MCP等の外部連携の権限は別途確認する。ローカルsandboxだけを外部書込み防止の保証にしない。

両Hostへ起動先・対象worktreeの絶対path・開始時HEADを追加指示する。起動先が対象と異なる場合（Codexで対象がworktreeのとき）は、rootが一覧用の場所であってレビュー対象ではないと明示する。対象側のAGENTS.md/CLAUDE.md・入れ子規約を読む。Claudeの追加指示とCodexのdeveloperInstructionsにこの境界を入れる。mainの同名fileや別worktreeで代用せず、必要なGit操作は対象pathを指定する。本体終了後の検査で対象HEADが変わっていれば失敗とし、完了改名しない。改名後も再検査し、変更を検出した場合は結果を保持して`status: failed`とする。改名済みの表示名は取り消さず、`naming`には実際の改名結果を残す。Gitの更新とHostの改名は原子的ではなく、検査後の変更まで防ぐものではない。未commit差分もレビュー対象に含める場合は、その内容と検証対象の一致を依頼側で維持する。

主要checkoutが消えている・bare構成で主要checkoutがない・Gitメタデータが壊れている場合は無名の別の場所へfallbackせず起動前に停止する。非Git判定のために壊れたGit状態を無視しない。

## 直接起動する例

Codex CLIの任意例（導入済み版の`codex exec --help`で確認する）:

```sh
codex exec --ephemeral -s read-only -C /absolute/worktree \
  --json -o /absolute/evidence/review.txt \
  'この作業場所のskills/asc/references/review.mdの「Reviewerが確かめること」の節を読み、指定した要求・base・HEAD・検証記録を照合して独立レビューする。'
```

これは起動形式の例であり、実際の依頼には未記入の要求・base・HEAD・検証記録を補う。`read-only`はそのHostのローカル実行制限であり、MCP等の外部ツールの書込み可否まで証明しない。読取り範囲もworkspaceに限定しない。読取りを対象worktreeに限る必要があれば、名前付きpermissions profileを与える`host-session codex`（[命名と結果保存](host-session.md)）を使う。書込みを要するbuild・テストはその場で成功したとせず、実装担当の同一対象のログを照合するか、許可された実行担当へ依頼する。レビューのためにsandboxを解除しない。

Claude Codeの任意例は、導入済み版の`claude --help`で`-p`・`--tools`・`--restricted`を確認し、プロジェクト契約が許す読取りツールに限定する。例えば `claude -p --no-session-persistence --restricted --tools Read,Glob,Grep --permission-mode dontAsk --strict-mcp-config --settings '{"disableAllHooks":true}' -- '<要求と参照を含む依頼>'`。`--allowedTools`でpathを指定せずに許可すると、user設定等と同様に作業directory外の読取りを許す。Bash・外部連携を追加すればその権限も別途確認する。フラグが存在するだけで安全性が成立したとは扱わず、保護した使い捨てファイルへの書込み拒否などを実環境で検証する。本例の存在をClaude Codeでの実証済み保証としない。

## Claude Codeのサブエージェントで行う

`host-session claude`の`status.json`の`failure.cause`が`unsupported-version`か`authentication`の場合に限る。それ以外の原因では使わない（[経路の選び方](review.md#独立レビューの経路を選ぶ)）。親セッションが記録を保存しない起動（`claude -p --no-session-persistence`等）では`--complete`が照合できないので使わない。順序は、次の用意→Agentツールでの起動→`--complete`とし、用意の前にAgentツールで起動しない（用意の無い起動の結果は証拠にならず、レビューをやり直すことになる）。`project-assets --register-claude-skill`で登録した利用先には、独立レビュー用の定義`.claude/agents/asc-independent-reviewer.md`（`tools: Read, Glob, Grep`だけ）が配布される。使う直前に次を実行する。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude-subagent /absolute/worktree \
  --name '<Issue番号> 独立レビュー' --diff-base <base> \
  --prompt-file /absolute/review-request.txt
```

再確認では`--diff-base`の代わりに、前回のレビューの`--previous-review <前回の出力先>`を付ける。経路1の再確認が失敗してこの経路にした場合も、その実行と同じ`--previous-review`を付け、初回として用意し直さない（鎖が途切れる）。

このコマンドは親セッションと同じdirectory（親のBashのcwd）で実行する。CLIはそこから親のproject root（Gitのtop level）を求め、そこに配布どおりの定義があることを要求する。主要checkout・対象worktree・親のcwdからrootまでの間にある定義は、あれば配布どおりであることを確かめる。同じ名前（`name: asc-independent-reviewer`）を持つ別のfileがprojectの`.claude/agents/`やuserの定義（Claude Codeの設定directoryの`agents/`。既定は`~/.claude/agents/`）にあれば止まる。projectに定義が無い場所では同名のuser定義が使われ、user定義は`tools`を限らないこともあるためである。確かめた後、追加指示・依頼・差分をまとめた`request.md`を出力先に書き、`status: prepared`（終了コード0）を返す。条件を満たさなければ`failed`で止まり、サブエージェントを起動しない。Claude Codeはセッションの開始時に定義を読み込むため、定義を登録・復元した後は新しいセッションでこの経路を使う。

続けて親がAgentツールで`subagent_type: asc-independent-reviewer`を指定し、Agentツールに`run_in_background`があれば`false`を付けて（無い版では省く。結果をこのturnで受け取る。背景で起動すると、`claude -p`等の非対話の実行は結果を待たずに終わる）、依頼には`status.json`の`request`（`request.md`の絶対path。用意の標準エラーにも出る）と、そのfileを読んで従うことだけを書く（本文を貼らない）。pathは一字も変えずに写す。`--output-dir`に渡した`/tmp/...`から組み立てたpath（記録は`/private/tmp/...`）のような別名や、自作の依頼fileでは、`--complete`が「was not asked to read this request.md」で失敗する。`--complete`で照合できない結果はレビューとして採用しない（配布hookによる起動の拒否は`ASC_REVIEW_WAIT`が`1`・`on`・`true`・`yes`のときだけ。既定では、準備した`request.md`を示さない起動に、証拠にならないことと用意の手順を案内として1回付ける）。Agentツールの`model`は、経路1の`status.json`の`model`（経路1を起動していなければ`opus`）にする。出力先は親セッションが読取りを許可している場所に置く（サブエージェントは親の許可に従って読む）。表示名は付けられないため、依頼名に`自動: `を使う。

対話session（pty）では、版によってAgentツールに`run_in_background`が無く、サブエージェントは背景で起動する。その場合は、起動時にAgentツールが返した`agentId`を控えておき、完了の通知が届いた後に、その`agentId`で完了処理を行う。終わる前に`--complete`を実行すると、記録が終わっていないため`failed`（`subagent-record`）になり、その出力先は使えなくなる（新しい出力先で準備からやり直す）。

サブエージェントが終わったら、Agentツールが返した`agentId`で完了処理を行う。親は応答を書き写さない。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude-subagent --complete <用意の出力先（status.jsonのoutputDir）> --agent-id <agentId>
```

CLIはClaude Codeが残すサブエージェントの記録（設定directoryの`projects/`の下の`subagents/agent-<agentId>.jsonl`）を読み、記録が`asc-independent-reviewer`のもので、準備の後に始まり、確かめたproject rootのセッションで動き、この`request.md`を読み、Read・Glob・Grepだけを使って終わっていることを照合する。照合できればその最後の応答を`result.txt`に写し、判定とhashを`review`に記録し、HEAD・差分のsha256・定義を確かめ直して`completed`を記録する。再確認も、準備のときに`--diff-base`の代わりに`--previous-review`を付ければ同じ手順で行える。記録が見つからない・照合できない場合は`failed`（`subagent-record`）で、`result.txt`を作らない。HEADか差分が変わっていれば`failed`（`target-changed`）とする。`failed`の結果は採用しない。記録の読取りはこの照合のためだけに行い、記録を編集しない。

Claude Codeが記録に自ら足す次の形だけは、依頼の改変やtoolの使用と区別して照合を通す。形と内容が一致しないものは、従来どおり`failed`（`subagent-record`）とする。

- SubagentHandbackの案内：背景で起動したサブエージェント等で、Hostが依頼の直後に、最終の報告を`SubagentHandback`で返すよう求める`system-reminder`を足す（Hostの記録であることを示す`isMeta`付き）。案内の文は、Claude Codeの記録で確かめた文と完全に一致するものだけを通す。このとき応答は、実行の最後に1回だけ呼ばれ、Hostが届けたと記録した`SubagentHandback`の`message`とする。案内の無い`SubagentHandback`、案内の文への追加、届いていない報告は照合しない。
- 拒否されたtoolの呼出し：定義に無いtool（Bash等）を呼び、Hostが`No such tool available`として拒否し、実行しなかったもの。実行されたtool（結果が拒否の文でないもの）は、Read・Glob・Grep以外なら照合しない。

照合を通した形は`status.json`の`subagent`に残す。`hostAdded`はHostが足した文の種類と長さ、`response`は応答の出所（`final-text`か`subagent-handback`）、`rejectedTools`は拒否された呼出しのtool名である。準備した依頼は、`git`を使えないReviewerに`git`での確認を求めない（HEADと差分は依頼に付き、完了処理で確かめ直す）。

- 読取りツールへの限定は、配布した定義の`tools`による。fork・別の定義・書き換えた定義で起動しない。同名の定義がmanaged設定や`--agents`にあるとそちらが優先されるが、CLIからは確かめられないため、そうした設定のある環境では使わない。
- 読取り範囲は対象worktreeに限られず、親セッションの許可（permission mode・`additionalDirectories`等）に従う。user・project・managedのhookはサブエージェントでも動く。PRには、Claude Codeのサブエージェント（`asc-independent-reviewer`）で独立レビューしたこと、書込み・Bashは定義によりHostが拒否するが読取り範囲は対象worktreeに限られないこと、`status.json`の`agentId`・`status`・`agent.sha256`・`diff.sha256`（`subagent.hostAdded`・`subagent.rejectedTools`が空でなければそれも）を記録する。

## 経路が使えないときに利用者がすること

[独立レビューの経路を選ぶ](review.md#独立レビューの経路を選ぶ)の3で、原因ごとに利用者へ示すこと。

| 原因（`failure.cause`） | 利用者がすること |
| --- | --- |
| Hostが無い（`host-not-found`） | Hostを導入するか、`--executable`で実行fileを指定する |
| Hostの版が古い（`unsupported-version`。Claude Codeの`--help`に`--restricted`が無い、macOSのCodexが古い等） | Hostを更新する。Claude Codeで更新できなければ経路の2 |
| 子のClaude Codeが認証に失敗した（`authentication`）。ASCはtokenを読まず・書かない。`Not logged in`で、親のHostが環境変数`CLAUDE_CODE_OAUTH_TOKEN`だけで認証している場合は、親がBashの子processへこのtokenを渡さず、`--restricted`は利用者設定の`env`・`apiKeyHelper`も読まない。`Invalid API key`・401・期限切れの場合は、認証情報は届いているが無効である | 認証情報が届かない場合は、経路の2（`host-session claude-subagent`。親の認証を使う）にするか、keychain等へ`/login`した環境で経路の1を使う。無効な場合は、環境変数で渡したAPI key・tokenの値を確かめて更新するか、再ログインする |
| サブエージェントの定義が無い・配布と異なる・同名の別定義がある（`review-agent-definition`） | `project-assets <project-directory> --register-claude-skill --apply`で登録する。編集された定義は`project-assets`の差分表示で競合として現れるので、配布どおりに戻す。同名のuser定義等は除く。直した後は新しいセッションで使う |
| サブエージェントの記録を照合できない（`subagent-record`） | 書き写した結果で代えない。`agentId`を確かめ、照合できなければ新しいサブエージェントでやり直す |
| サブエージェントの`meta.json`だけがあり応答の記録が無い（`subagent-record-not-saved`。多くは親セッションが記録を保存しない起動（`claude -p --no-session-persistence`等）による。CLIはその設定を確かめられず、記録が後から移動・削除された場合も同じに見える） | 書き写した結果で代えない。親が記録を保存しない起動なら、同じセッションでやり直しても失敗するので、やり直さない。経路の1を使っていなければそれを使い、使えなければ未完了のまま止めてmergeせず、記録を保存する設定で親セッションを起動し直す。親が記録を保存する起動なら、新しい出力先で用意からやり直す |
| 親のCodexのsandbox（`workspace-write`等）の中で`host-session`を起動した（`host-sandbox`）。子のHostが自分の設定・状態（Codexは`CODEX_HOME`、Claude Codeはkeychain）を使えず、networkも無く、入れ子のsandboxも起動できない。親のCodexが子のprocessに付ける環境変数`CODEX_SANDBOX`があるときだけ、sandboxが起こす失敗（`unknown`・`host-closed`・`host-terminated`・`no-result`・`host-error-result`・`network`。子のCodexは`could not create PATH aliases: Operation not permitted`等を出して閉じる）と、ログインが無いという`authentication`（`Not logged in`・`Please run /login`）をこの原因にする。拒否された認証情報（`Invalid API key`・401・期限切れ）は`authentication`のまま（macOS・codex-cli 0.171.0で実測） | 親のCodexが承認を求められる場合（対話のCodexで`approval_policy`が`on-request`等）は、同じ`host-session`のコマンドだけをsandboxの外で実行するよう、`exec_command`の`sandbox_permissions: "require_escalated"`と`justification`で利用者に承認を求め、承認されたら実行する（macOS・codex-cli 0.171.0で`host-session codex`・`host-session claude`とも完了を実測）。承認は実行のたびに求め、以後の承認を省く`prefix_rule`を提案しない。承認を求められない場合（`codex exec`はapproval policyが`Never`になり拒否される）や承認されない場合は、利用者が自分のterminal（sandboxの外）で同じコマンドを実行する。どちらもできなければ独立レビューは未完了のまま止め、mergeしない。親のsandboxの起動設定を広げて続けない。Codexの親では経路の2は使えない |
| HostのAPIの利用上限に達した（`rate-limit`。429・`rate_limit_error`・usage limit） | 上限が戻ってから（usage limitは表示された時刻の後に）再実行する |
| HostのAPIの提供元が一時的に応答できない（`provider-unavailable`。5xx・`overloaded_error`・modelの容量不足） | 時間をおいて再実行する。続く場合は提供元の障害情報を確かめる |
| HostがAPIへ接続できなかった（`network`。`ECONNRESET`・`ENOTFOUND`・`EAI_AGAIN`・`Connection error`等） | network・proxy・DNSの設定を確かめて再実行する |
| 書込み先の容量が足りない（`disk-full`。`ENOSPC`等） | 出力先とHostの設定directoryの空きを確保し、新しい出力先で再実行する |
| 時間内に終わらなかった（`timeout`） | `--timeout-ms`を見直して再実行する |
| Hostのprocessがsignalで終了した（`host-terminated`。`error`にsignal名が出る） | 終了させた原因（メモリ不足、他のprocessによる停止等）を確かめて再実行する |
| Codexのapp-serverとの接続が応答の前に閉じた（`host-closed`） | `stderr.txt`で閉じた理由を確かめ、Codexの版・設定を直して再実行する |
| Hostが結果を返さなかった、または結果を読めなかった（`no-result`） | `stderr.txt`・`events.jsonl`とHostの版を確かめて再実行する |
| Hostがエラーで終わったが、出力が上の原因を示していない（`host-error-result`）。原因はHostの最後のエラー（`error`、`events.jsonl`のエラーの結果・失敗したturn）を`stderr.txt`より先に見て決める。エラーの結果のうちHost自身のエラー文でない行（レビュー本文等）と、Hostが再試行したエラーからは決めない | `stderr.txt`・`events.jsonl`のエラーを確かめ、直してから再実行する |
| どの原因にも当たらない（`unknown`）。標準出力・標準エラーと要約の行に、秘密情報らしい文字列を除いた`error`の1行（200字以内）が出る | その1行と`stderr.txt`・`events.jsonl`を確かめる |
| managed設定・managed hook・`--agents`が読取り範囲を広げる、または読取り専用を崩す | 管理者に確かめ、それらの無い環境で経路の1を使う（経路の2も同じ影響を受けるため使わない） |
| 差分が上限を超える | `claude`・`codex`は自動で組に分けるので、利用者がすることは無い（16組を超える変更はPRを分ける）。組の1つでも失敗すれば全体が未完了で（その組の原因と、`unknown`なら`error`の1行が出る）、同じコマンドを新しい`--output-dir`で実行し直す。`claude-subagent`の初回は`--diff-path`で範囲を分けて範囲ごとにレビューし、すべての範囲が揃うまで未完了とする。`claude-subagent`の再確認は分けられないので、`--previous-review`を付けずに全体を初回のレビューからやり直す（必要なら`--diff-path`で分ける） |
| レビューにBash・テストの実行が要る | 実装担当の同じ対象での実行記録を照合する。照合できなければ許可された実行担当へ依頼する |

## 記録を残さないとき

使い捨ての読取りなら`--ephemeral`を追加する。Claudeの`--no-session-persistence`、Codexの`thread/start`の`ephemeral: true`を使い、保存セッションへの命名・改名を省く。これはHostのセッション記録を残さない選択であり、ASCの結果ファイルは残る。

Codexの`exec`には命名用フラグを仮定しない。App Serverの命名APIがない版では開始時に失敗し、無名のまま処理を続けない。必要なら利用者の許可範囲で明示的に非永続を選ぶ。`codex exec --ephemeral -s read-only`等を直接使う場合も、実行ID・結果・終了状態を親で管理する。非永続機能もないHostでは自動の一覧整理が未対応と明示し、対応済みとは報告しない。

## 結果と失敗の詳細

`status.json`にHost、実際の起動先`cwd`、対象`targetDirectory`・`targetHead`、ID、ASCが決めたモデル（`model`と、決め方・注記の`modelChoice`。経路2では記録しない）、Claude Codeではprompt cacheのTTL（`promptCacheTtl`）、時刻、処理状態と命名状態を保存する。Claude Codeでは、resultの`modelUsage`に現れたmodel ID（`reportedModels`。Claude Codeが内部の処理に使ったmodelも含みうる）と、終わった理由（`stopReason`・`terminalReason`・`resultSubtype`）も保存する。終了コードが0でなくてもresultがあれば保存する。effortは`effort`に`{"environment":…,"applied":"not-reported"}`で残す。resultはeffortを返さず、ASCは`--effort`を渡さない。そのため、実際に効いたeffortは記録できない。`environment`は起動時の環境変数`CLAUDE_CODE_EFFORT_LEVEL`の値（無ければ`null`）で、効いた値とは限らない。Claude Codeのresultは、`is_error`が`false`、`subtype`が`success`、`stop_reason`が`end_turn`で、`terminal_reason`があれば`completed`の場合だけ、完了したレビューとして扱う。拒否（`refusal`）や上限での途中終了（`max_tokens`等）は、本文があっても`failed`とし、`error`にこれらの値を書く。`stop_reason`を返さない版のClaude Codeは、完了と拒否を区別できない。そのため`failed`とし、`failure.cause`を`unsupported-version`とする。Gitの対象では`review`にレビューのEvidence（初回か再確認か、前回の`status.json`のhash、`result.txt`のhash、最後の行の判定、作業treeの清浄さ）を保存する（[再確認](host-session.md#再確認)）。`status`が`completed`でも、判定が`null`か、High・Mediumが1件以上なら、そのレビューは合格ではない。`result.txt`が応答、`events.jsonl`がHostの元出力、`stderr.txt`が診断。Claudeの改名出力は別ファイルで保存する。Claude Codeの`--help`はpipeでは終了時に途中で切れることがあるため、`help.txt`に受けて判定する。これらは依頼や応答を含むことがあるため、公開前に秘密情報を確認する。

応答は改名より先に保存する。改名だけ失敗しても`status: completed`と結果を保持し、`naming: failed`で報告する。終了コードは本体成功0、本体失敗2、引数・出力先・差分等のエラー1。失敗時は`status.json`の`failure`に原因（`cause`）・利用者がすること（`action`）・根拠のfileと該当行（秘密らしい文字列を除く）を出し、標準出力と標準エラーにも、原因と対処の行と、それに続く「独立レビューなら未完了であること、代えてはならない手段、経路の所在」の行を示す（経路2へ進める原因では、その間に[経路の選び方](review.md#独立レビューの経路を選ぶ)の「経路2を使わない場合」の行が入る）（`--json`を付けると、標準出力は`status.json`と同じJSONになる）。`status.json`を保存する前に止まった場合（引数・対象・差分の上限等）は`failure`が無く、標準エラーに、起動せずに止まったことを示す行と、それに続く診断が出る。保存した後に例外で止まった場合（最後の保存の失敗、出力の失敗等。終了1）は、起動・記録の有無を断定せず、出力先の`status.json`の`status`で次を決めるよう示す行（`completed`ならその結果を使う、`prepared`なら同じ`--complete`をやり直す、それ以外は新しい`--output-dir`で起動し直す）と、それに続く診断が出る。Claude Codeは起動前に`--help`で必要なoption（`--restricted`等）の有無を確かめ、無ければモデルを呼ばずに止まる。原因ごとの扱いは[経路の選び方](review.md#独立レビューの経路を選ぶ)と[経路が使えないときに利用者がすること](#経路が使えないときに利用者がすること)に従う。成功コードだけで改名成功やレビュー合格と判定せず、状態と本文を確認する。命名失敗時にレビューを再実行しない。保存したID・cwdを使って公式手段で改名を再試行できる。

`--timeout-ms`は本体の待機上限（既定15分）。Codexの個別RPCとClaudeの改名は最大60秒。強制停止・プロセス障害で`running`が残ることがあり、未完了として元出力とHostの状態を確認する。親の終了から子孫プロセスの終了を推定せず、[復旧手順](../../execution-recovery/SKILL.md)に従う。

`--expect-head <SHA>`は、検証したHEADを渡す任意の引数。起動準備で読んだ対象のHEADと違えば、何も出力せずに起動前に止まる（検証の後のcommitを、検証済みとしてレビューしない）。`--expect-clean`は、作業treeに未commitの変更も未追跡のfileも無いことを求める任意の引数。差分を取る時点で変更があれば止まり、差分を取った後から起動の直前までに作業treeが変われば止まる（HEADを変えずに足したfileを、検証済みとしてレビューしない）。`review-run`は自分が検証したHEADと`--expect-clean`を渡し、差分が上限を超えたときの分割の命令にも付ける。未commitの差分を意図してレビューする直接の起動では付けない。

対応手段の参照: [Claude Code CLI](https://code.claude.com/docs/en/cli-reference)、[Codex App Server](https://learn.chatgpt.com/docs/app-server)、[Codex CLI](https://learn.chatgpt.com/docs/cli/reference)。

一覧の確認は、`status.json`の`cwd`（実際の起動先）と同じprojectを開き、この実行のIDと表示名で行う。Codexは主要checkoutで、公式`thread/list`のcwdフィルタでも確認できる。Claude Codeは対象worktreeのprojectに保存されるため、主要checkoutのproject単位の一覧には出ない。主要checkoutからは実行IDか表示名を指定して`--resume`する。UI固有のフィルタや別rootを開いている場合まで「必ず今の一覧に出る」とは保証しない。

Host本体とClaude改名の子プロセスへ渡す環境から、継承した`GIT_*`を除外する。他の環境変数（認証、PATH等）は保持する。Gitの対象判定だけでなくHost内のGit操作も継承設定に誤誘導されないようにする。
