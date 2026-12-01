# v0.5評価CLIの実行手順

配布Skillには`asc`と、開発基盤・規約を整備・点検する[project-foundation](../skills/project-foundation/SKILL.md)があります。`project-foundation`はASCの工程から独立して使え、Codex用は`project-assets --register-skill --apply`、Claude Code用は`project-assets --register-claude-skill --apply`で全配布SkillのHost入口を配置できます。検証高速化・移行・実操作受入・監査・技術調査・実行復旧・規約検査・サブエージェントのモデル選択・作業調整・レビュー是正のSkillも選べます（[目的別一覧](../skills/README.md)）。

## 標準の導入先（ASC_CLIは不要）

GitHub Releaseから使用する版のtarballとSHA256SUMSを取得・照合し、ASCを置くディレクトリで次を実行する。以下はLinux/macOSのPOSIX shell用。`asc_tarball`を取得済みtarballの絶対パスへ置き換える。npm registryやnpxからの取得は前提にしない。

npmの導入先は、操作ごとに新しく作る専用の一時ディレクトリにする。共有prefixへのnpm installは、他の未保存packageをpruneする場合がある。既存の`.agent-skill-chain/`や利用者のツール用prefixへnpm install・uninstall・pruneを実行しない。

```sh
(
  set -eu
  asc_tarball='/absolute/path/to/agent-skill-chain.tgz'
  test -f "$asc_tarball"
  asc_bootstrap_dir=$(mktemp -d /tmp/asc-bootstrap.XXXXXXXXXX)
  printf 'ASC bootstrap: %s\n' "$asc_bootstrap_dir"
  npm install --prefix "$asc_bootstrap_dir" --cache "$asc_bootstrap_dir/npm-cache" --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false "$asc_tarball"
  node "$asc_bootstrap_dir/node_modules/agent-skill-chain/bin/asc-v05.mjs" project-assets "$PWD" --register-skill --apply
  node .agent-skill-chain/bin/asc.mjs start "$PWD"
  rm -rf "$asc_bootstrap_dir"
)
```

この一時ディレクトリは導入CLIとnpm cache・log用のもの。同梱本体は通常どおりプロジェクトの`.agent-skill-chain/managed-runtime/`へ配置される。末尾の削除はこの操作で新規作成した専用ディレクトリだけに限定する。途中で失敗した場合は`set -e`で後続処理と削除を止め、表示された一時ディレクトリを保持する。別の既存prefixへ読み替えない。変数はsubshell内だけで使い、Hostの環境変数や利用者のpackage.json・lockfileを変更しない。

上の登録例はCodex用。Claude Codeでは`--register-skill`を`--register-claude-skill`へ替える。両Hostで共有する場合は両方指定できる。選択したHostは配布記録に保存され、以後の通常更新でも入口の追加・説明更新・廃止に追従する。

Git管理済みの対象では専用worktreeで実施する。Git未管理の対象や複数repoの親にも配置できる。`project-assets`は**実行可能なASC本体一式**を`.agent-skill-chain/managed-runtime/`へ配置する。`bin/`、`src/`、Skill・実行に必要な資料を含み、利用者側のビルドやASC用依存installは不要（Nodeは必要）。`.mjs`はそのまま実行する配布形式であり、利用者アプリのビルド・テスト用依存とは別である。

標準入口は同梱本体を優先して`runtime.json`の版と照合する。`ASC_CLI`は不要。既に設定されている場合はその明示指定が優先されるので、標準配置へ切り替えるときは現在のHostで解除する。ホームディレクトリへ設定を追加する必要はない。

Gitで共有する場合は、`managed-runtime/`を含む配布資産・Skill・資料・`bin/asc.mjs`・`runtime.json`・`distribution.json`をまとめてcommitする。これによりclone・新規worktreeでも同じ版が動く。導入用の一時prefixは共有対象に含めず、配置と起動確認後にその専用ディレクトリだけを削除できる。以前の手順で`.agent-skill-chain/node_modules/`を作成済みでも、他のpackageや利用者ファイルが同居している可能性があるため、一括削除やnpm uninstall・pruneは行わない。所有が不明ならそのまま保持する。

更新・版指定・切戻しも、目的のtarballを**新しい専用一時prefix**へ導入したCLIから`project-assets`の差分を確認し、`--apply`する。導入用prefixは再利用しない。現在のworktreeの同梱本体と版指定を一緒に更新するため、他の作業中worktreeは旧版のまま動く。利用者の編集と競合したら一括停止し、無断上書きしない。配布資産の変更をcommitして共有し、他のworktreeでは必要な時に通常のGit操作で取り込む。実行中プロセスのhot updateは行わない。

更新前に、配布資産と`distribution.json`の正常な状態をcommit（非Gitなら別の場所へバックアップ）する。`project-assets --apply`は複数ファイルを書き換える。検出できた適用・検証エラーでは、今回の変更内容と一致するファイルだけを更新前へ復元する。強制終了や復元中の書込み障害、同じ利用先での並行編集では部分更新が残る場合がある。失敗後は同梱CLIが起動できるとは限らない。更新前に保存したmanifestに列挙された資産と`distribution.json`だけを、現在の編集との差分を確認して復元し、取得済みtarballを導入したCLIから再試行する。壊れた更新後manifestを復元対象の正本にせず、`project/`・利用者成果物・無関係な未commit変更を一括restoreしない。Gitでは更新前commitから対象pathを指定して復元し、非Gitでは対応する保存済みファイルだけを戻す。

旧配布方式（v0.5.3以前）への切戻しは例外。旧CLIは同梱本体を残したまま配布記録から外すため、その後の新版導入が「記録外の既存ファイル」として停止し得る。旧版へ戻す前に配布資産をcommit（非Gitならバックアップ）する。再更新時は、その既知のcommitから**配布manifestに列挙された資産とdistribution.jsonだけ**を戻してから新版を適用する。現在の編集と差分を確認し、固有設定・利用者成果物を一括restoreしない。保存済みの配布状態がなければ既存本体を自動採用・削除せず個別に確認する。同梱方式同士の更新・切戻しは通常手順で行える。

導入CLI用の一時prefixの後始末と、プロジェクトからのASC撤去は別の操作である。新規作成した一時prefixだけを削除しても同梱本体は残り、通常起動は継続する。共有prefixへのnpm uninstallは後始末の手段にしない。既存の旧bootstrap資産は、所有と他packageへの影響を確認できなければ保持する。

ASC全体の撤去は[配布資産を撤去する](#配布資産を撤去する)の`uninstall`を使う。npm uninstallでは管理資産やHost入口は撤去されない。

任意の外部prefixを使う場合だけ`ASC_CLI`で明示する。外部prefixを上書きするとそれを参照する別worktreeへ影響するため、版別prefixを使う。旧配置互換のため、同梱package.jsonが見つからない場合はnode_modulesを探索する。snapshot ControllerのHost実行ツールは候補外で管理する別の信頼境界を維持する。

## 標準: 現在のAIとプロジェクトの開発環境

`asc-v05 start <project-directory>` で作業場所を確認し、現在のAIがその場所で通常の実装・ビルド・テストを行う。Git管理済みrepoの場合は専用worktreeが必要。Git未管理のフォルダー（Git管理予定がないプロジェクトや複数repoの親を含む）でも開始でき、Git初期化やworktree作成は不要。pnpmの既存workspace・store・symlinkをそのまま使い、ASC向けの依存コピーやhash登録は行わない。依存が未導入ならプロジェクトのlockfileと現在のHost権限に従って導入する。worktree間の共有依存を無断で変更しない。

検証の機械記録が必要なら `worktree-verify <worktree> <base> <owner-contract.json>` を使用できる。ownerファイルはworktree外に置き、`{"intent":"目的","allowedPaths":["src/file.ts"],"commands":[["pnpm","test"],["pnpm","build"]]}` のように指定する。変更をcommitしてから実行する。規約は`allowedPaths`に対応するものを選び、各検証コマンド終了時に内容が変わっていないことを照合する。結果の`contextSha256`はこの選択規約のdigestであり、規約の意味的な遵守や独立レビューの代わりにはならない。テストは現在のHost権限・環境変数で実際のworktree内に実行される（ASC独自sandboxではない）。現在のHostで許可されたコマンドだけ指定する。Windowsで.cmdを介する場合はHostが通常使うNodeとCLI scriptのargvなど、shellを必要としない実行入口を指定する。

結果全文を会話へ取り込まず保存する場合は `worktree-verify <worktree> <base> <owner-contract.json> --output <external-result.json>` を使用する。既存と同じ結果JSONをworktree外の新規ファイルへ保存し、標準出力には保存先・SHA256・対象commit・合否・検証数を返す。親ディレクトリは事前に作成し、既存ファイルは上書きしない。検証不合格も保存してexit 2、実行エラーはexit 1となる。`--output`なしの形式は変更しない。これは結果の受け渡しであり、署名や独立レビューの代替ではない。

内部のGit観測は継承した`GIT_*`を除外して指定worktreeを確認する。owner指定の検証コマンドは現在のHost環境（`GIT_*`を含む）を引き継ぐため、Git設定や認証設定を無言で失わない。検証コマンドの対象・意味はownerが定めるものであり、任意のコマンドがそのworktreeだけを検査したことまではCLIは保証しない。

この結果は要求・対象commit・コマンド・結果の対応であり、独立レビューやDeliveryの承認ではない。テストがtracked source・HEAD・非ignore出力を変えたら無効として停止する。ignoreされたbuild出力や依存資産は保持し、全量走査しない。依存・設定環境の変更後は必要な再検証を行う。元要求・実Git差分とプロジェクト契約を別Contextでレビューし、提出commit一致とPR/CIを確認する。

snapshot方式の `run` / `review` / `goal-propose` / `run-adaptive` / `run-goal` / `restart-goal` / `run-issues` は `--snapshot` の明示選択が必要。以下のController入力・依存資産制約は、この選択経路だけに適用する。既存スクリプトも明示選択を追加する。

## 利用中のAIと実行経路

対話型開発は利用中のHostで実施する。Claude Code利用者にCodexを必須にしない。配布Skill `skills/asc/SKILL.md` は、既存依存関係・実テスト・別コンテキストの独立レビューを現在のHostで行う入口である。Git管理済みrepoでは専用worktreeを使い、Gitでの提出を求められた場合はDraft PR/CIへ進む。Git未管理の作業にGit導入やPR提出を強制しない。

以下の `run` 等は別途選択するControllerの自動実行APIである。同梱のCodexアダプターを選ぶときだけ `codexExecutable` と `model` が必要になる。owner指定の `hostExecution` または埋込みHostのAgent関数では、そのHostが実行製品とモデルを決める。汎用Hostプロトコルの提供だけを、Claude Code CLIアダプターの実装済み保証とみなさない。

CI観測は既定では時間上限を持たず、対象PR・commitに拘束されたCIの完了まで待つ。ownerが待機期限を必要とする場合だけ `delivery.ciTimeoutMilliseconds` に非負の整数（ミリ秒）を指定する。`null` または省略は無期限、`0` は一度だけ観測する。期限到達はCI失敗や合格とは別の観測終了である。OS・プロセス自体の終了や通信障害は別途起こり得る。


以下は明示選択のLinux snapshot経路の条件。過去の要求からDraft PR/CIまでの実証は受入記録の対象commit・条件に限る。同梱のLinux Codex自動実行アダプターにはNode.js 20以上、Git、GitHub CLI、Codex CLI、bubblewrap、prlimit、稼働中のsystemd user managerとcgroup v2が必要（`browser-cgroup-v1`を選ぶ場合はsystemd 254以上）。これは全Host共通の必要条件ではない。Codex 0.153.4で検証した。macOS/Windowsのpackage・移行テストと、AgentのOS隔離対応は別である。

`agent-skill-chain --help`（別名`asc-v05 --help`）で開始・再開・移行の入口と、この手順書の配布先を確認できます。引数なしも案内のみを表示し、Agent起動やGit変更は行いません。

## プロジェクト固有ルールの適用

通常経路の`start`は、対象内の`AGENTS.md`、`CLAUDE.md`、`.agent-skill-chain/project/00_利用案内.md`、旧`project-policy.json`を存在する場合に参照として返す。`--path`を指定するとその祖先directoryの`AGENTS.md` / `CLAUDE.md`も確認する。本文や秘密情報をJSONへ展開せず、path・SHA256・byte数だけを返す。CLIは規約を実行せず、現在のHostと独立Reviewerが適用する。

追加の固有規約は利用者所有の`.agent-skill-chain/project/context.json`へ登録できる。ASC更新はこの設定・参照文書を変更しない。

```json
{
  "schema": "asc-project-context/v1",
  "rules": [
    {"path": ".agent-skill-chain/project/rules.md"},
    {"path": "docs/ui.md", "appliesTo": ["src/frontend", "docs/ui.md"]}
  ]
}
```

pathはproject root相対、`appliesTo`はglobではなく完全一致またはdirectory prefix。省略した規約は常時対象。`start . --path src/frontend/page.tsx`のように変更予定・実差分のpathを複数指定できる。path省略時はmanifestの全scopeが候補になる。入れ子のAGENTS.md/CLAUDE.mdは全走査せず未探索noticeを出すため、編集対象確定後、実装前に全対象pathで再実行する。条件不一致の本文は読まない。設定不正、選択対象の欠落、symlink経由の参照は明示エラーになる。選択結果のdigestで内容変化を比較できるが、AIが読んだことや意味的遵守の証明ではない。

新しい設定の登録は任意。既存のproject directoryに索引設定がなければnoticeを返し、Hostが適用規約を確認する。旧project-policyは解釈・移行対象として提示し、旧版の設定エンジンを暗黙実行しない。親の統合directoryの共通規約はHostが別途確認する。専用worktreeに存在しない未追跡の共通設定を自動コピーしない。追加Agent・モデル通信・全repo走査は行わず、設定の参照と必要なfileのhash計算だけを行う。

## 取り除いた機能：リポジトリの事実（#1727）

v0.5.64〜v0.5.66で配布した`fact-record`・`fact-contradict`・`fact-list`と、`start`の`facts`は取り除いた。新しいAgentで効果を試験したところ、記録までたどり着く場面と、記録を使って失敗を減らす場面が確認できなかったためである（#1727）。申し送るべき環境・手順の事実は、AGENTS.mdやREADMEに書く。

- 記録したファイル（Gitの共通ディレクトリ（`git rev-parse --git-common-dir`）の`agent-skill-chain/repository-facts.json`）は、ASCが読まなくなるだけで、自動では消さない。同じcloneのworktreeすべてで共有されているので、削除はそのすべてに反映される。commitされていないので、clone の外には影響しない。
- 導入済みの`.agent-skill-chain/managed-runtime/src/repository-facts.mjs`は、通常の更新では残る（読み込まれない）。`uninstall`は既知の廃止ファイルとして扱い、未編集なら削除する。

## マージ後の後始末

配布Skillは、許可されたPRのmerge確認後に、現在のHostが実際のマージ先（`main`、`develop`等）を確認し、対象remoteの取得、cleanなマージ先local branchのfast-forward同期、完了worktreeとそのDockerの資源の安全な整理まで行うよう指示する。PR作成だけの依頼からmergeを推定しない。CLIによる自動cleanupではない。

未保存変更・未追跡/ignoredファイル・未push commit・入れ子repo・他の作業やプロセスがあれば保持する。`git status`がcleanなだけで削除可能と判断しない。squash・rebase mergeでもPRのHEADと作業先の対応を確認し、強制削除やresetは行わない。複数repoではそれぞれのPRのマージ先に従い、同期・削除できた対象と保留理由を報告する。詳細は[配布Skill](../skills/asc/SKILL.md#マージ後の同期と整理)を参照する。

`asc-v05 docker-cleanup-plan <worktree> [--project <name>] [--label <key>=<value>] [--output <external-plan.json>]`は、そのworktreeのcompose project（既定はdirectory名をcomposeの規則で正規化した名前）と`asc.worktree=<worktreeの実path>`（既定）のlabelを持つcontainer・volume・image・networkを読取り専用で調べ、種別ごとの削除候補と保持理由、`down`を行うべきかをJSONで返す。Dockerの`version`・`ls`・`inspect`だけを呼び、削除・停止・`down`は行わない。出力は削除許可ではない。build cacheは列挙しない。projectとworktreeのどちらのlabelも持たない資源は、project containerが使うものだけを常に保持として一覧する。`asc.worktree`等のlabelを持つcompose外のcontainerでも、running・paused・restartingのものは削除候補にせず保持とし、それが使う資源も保持する。`--output`は`worktree-verify`と同じくworktree外の新規fileにだけ書き、`down`前の記録に使う。Dockerが使えない・応答しない場合はexit 1で終了する。

## 作業場所

標準の`start`と`project-assets`がlinked worktreeを要求するのは、対象がGit管理済みrepoの場合に限る。Git未管理のフォルダーにはそのまま使用できる。snapshot入口の`run`/`run-goal`は引き続きGit管理された作業場所を必要とする。以下はGitの作業場所を作成・使用する場合の説明である。新規作成時の標準命名はv0.4と同じく、directoryを`.worktrees/<YYYYMMDD_HHMMSS>-<Issue番号>-<slug>`、作業branchを`<type>/<Issue番号>-<slug>`とする。時刻は作成環境のlocal time、slugは小文字英数字とハイフン、標準typeは`feature`・`fix`・`refactor`・`test`・`docs`・`chore`。Issue番号とslugはdirectoryとbranchで揃える。プロジェクトが明示した命名規約を優先する。同じIssueを並列分担する場合はslugへ担当名を含める（例: `account-api` / `account-ui`）。

例: `git worktree add -b fix/123-login-message .worktrees/20261015_143000-123-login-message <base>`。専用作業先の絶対pathを`repo`に指定する。名前が衝突したら別slugを選び、既存branchの強制reset・worktree上書きを行わない。必要に応じてownerがmerge/rebaseでbase変更を取り込み、更新した要求で検証・reviewを再実行する。実装中のCLIは自動fetch・stash・reset・base更新を行わない。マージ後のHostによる同期・整理は下記の契約に従う。

命名は作成時の標準であり、安全性の証拠ではない。既存worktreeの改名や時刻の鮮度を再開条件にしない。`asc-v05 worktree-create <repo-root> <issue> <type> <slug> <base>`で標準名の作業先を作成できる。`repo-root`は既存Git checkoutのrootを指定する。作成先の親`.worktrees`はCLIがその配下に用意するため、引数に`.worktrees`自体を渡さない。checkout filterやhookを実行せず、既存branch/pathは上書きしない。途中失敗した作業先は調査用に保持する。symlinkはsymlinkとして作り、submodule（gitlink）はgitのcheckoutと同じく空directoryにする（#1972）。symlinkは、tree内の他のsymlinkを順にたどって解決した先が作業先の中にある場合だけ作る。targetが絶対path、作業先の外へ出る、`.git`を通る、32回たどっても解決しない（循環）、1023 bytesを超える、移植できない要素（`\`・`:`・末尾の`.`や空白・予約されたdevice名・`~数字`）を含む、またはtreeのentryを大文字小文字・Unicode正規化だけが違う綴りで指すsymlinkは、branchも作業先も作る前に、そのpathとtargetを示して止まる。作成後にも、実際のfile systemでlinkを1つずつたどり直し、外へ出るものがあれば、またはsymlinkの作成が途中で失敗すれば、作ったsymlinkを消して止まる（作業先とbranchは調査用に残る。消せなかったsymlinkはmessageにpathを示す）。Windowsではsymlinkを含むtreeを作成前に拒否する。作業先の外を指すlinkを通した書込みは、作業先のGit差分に現れず提出の確認で見えないためである。symlinkの名前が、大文字小文字・Unicode正規化を同一視して他のentryの親directoryや他のsymlinkと重なる場合も止まる。symlinkは他のfile・directoryをすべて書いた後に作るため、作成中の書込みがlinkをたどることはない。これ以外の種類のentryは、pathとmodeを示して止まる。独自規約の作業先はownerが作成して`run`へ渡せる。実行時は名前ではなくGitの実体、変更範囲、ContractとEvidenceを検証する。独自規約や過去の名前だけを理由に正常な作業を一律拒否しない。

### Codexのsandboxで作業場所を作る（#1730）

Codexを`workspace-write`のsandboxで起動すると、書込みを許した領域の中でも`.git`は読み取り専用になる。`worktree-create`は新しいbranchとworktreeの記録をGitの共通の管理領域（`git rev-parse --path-format=absolute --git-common-dir`の結果）に書くため、このままでは作成できない。`worktree-create`は、作成を始める前に、この領域の直下に確認用のファイルを作れるかを確かめる。作れなければ`Git metadata is not writable: <dir>`と対処を示し、終了コード1で止まる。このとき`.worktrees`もbranchも作らない。sandboxのほか、通常のファイル権限や読み取り専用のmountでも同じmessageになる。直下には書けるが、その下の`worktrees`だけを書けない場合は、次の節（#1861）の確認で同じく作成前に止まる。`refs`だけを書けない場合は、これらの確認を通り、Git自身のエラーで止まる。その場合は、作業先の`.worktrees`が残り得る。

Agentに作業場所の作成とcommitまで任せる場合は、Codexをrepository rootで起動し、この領域を`writable_roots`に加える。

```sh
codex -C <repo-root> --sandbox workspace-write -c 'sandbox_workspace_write.writable_roots=["<git-common-dir>"]'
```

値は、`worktree-create`のmessageが示す`writable_roots = [...]`をそのまま使う（Windowsのpathの`\`などはescape済み）。shellの引用が難しいpathは、`config.toml`の`[sandbox_workspace_write]`に書く。

- 加えると、Agentはrefs・hooks・configに加えて、同じcloneのすべてのworktreeとbranchの管理情報も書き換えられる。並行して動く別の作業にも及ぶ。hooksとconfigは、後で利用者が実行するGitの操作にも影響する。信頼できる作業だけに使い、作業後に`.git/hooks`と`git config --local --list`を確認する。
- Codexをworktreeの中で起動すると、そのworktree用の管理領域（`<git-common-dir>/worktrees/<name>`）が読み取り専用のままになり、共通の管理領域を加えてもcommitできなかった。repository rootで起動する。
- 書込みを許さない場合、Agentは作業場所の作成もcommitもできない。それらは利用者がsandboxの外で行う。
- 実測はmacOS・codex-cli 0.169.0の`codex sandbox`と`codex exec`で行った。LinuxとWindowsは実機がないため未確認である。ASCの同梱Codex Hostが起動するAgentの設定（#682）とは別の話である。

### Claude Codeのsandboxで作業場所を作る（#1861）

Claude CodeのBashをsandboxの中で動かすと、`.git`の直下に新しいfileを作ることと`refs`への書込みはできるが、`config`と`<git-common-dir>/worktrees`には書けない。`git worktree add`は新しいworktreeの記録をここに作るため、sandboxの中では`worktree-create`は成功しない。`worktree-create`は、作成を始める前にこの場所へ確認用のdirectoryを作れるかを確かめる。作れなければ`Git worktree records are not writable: <dir>`と対処を示し、終了コード1で止まる。このとき`.worktrees`もbranchも作らない（この確認より前の版は、branchを作った後にGitのエラーで止まり、branchと空の`.worktrees`が残った）。

Bashをsandboxの中で動かす場合の手順：

1. 利用者が、Claude Codeの外の自分のterminalで、repository rootから`worktree-create`を実行する。例：

   ```sh
   node .agent-skill-chain/bin/asc.mjs worktree-create "$PWD" <issue> <type> <slug> <base>
   ```

   Agentが利用者にこの手順を頼むときは、`<issue>`等を実際の値にした1行を渡す。
2. 利用者が、作られたworktreeのdirectoryでClaude Codeを起動する。Agentはそこで`start`・実装・commitを行える。

- repository rootで起動したsessionでは、sandboxの外で作ったworktreeでも`start`はできるが、commitは`<git-common-dir>/worktrees/<name>/index.lock`を作れずに失敗した。worktreeの中で起動する。
- `sandbox.filesystem.allowWrite`に`.git`や`.git/worktrees`を加えても、書込みは許されなかった（Claude Code自身の保護である）。
- sandboxの外でコマンドを動かす設定（`excludedCommands`等）は案内しない。そのコマンドが実行するASCの本体を、sandboxの中のAgentが書き換えられるためである。
- Agentは自分のsandboxや権限を広げない。上の手順の1は利用者が行う。
- 実測はmacOS・Claude Code 2.1.323、試験用のHOMEで行った（モデルは呼ばず、Bash toolに1 commandずつ実行させた。`docs/evidence/1861-sandbox-worktree-create/README.md`）。LinuxとWindowsは未確認である。

移行や隔離実験の独立cloneを使う場合だけ、外部owner入力へ`"workspaceMode": "isolated-clone"`を明記する。未指定はworktree、未知値とrepo配下のサブディレクトリは拒否する。これはGit上の作業場所の確認であり、同時編集者がいないことの証明ではない。cloneの独立した準備はowner責務で、共有object storageの有無まではこの検査で判定しない。従来のclean状態・差分検査は継続する。内部APIを直接使うhost integrationは専用作業場所を自ら用意する。

利用者が編集中の作業場所を直接渡さない。専用のclean worktreeまたは移行用独立cloneを使う。候補の検分はtracked file全体とindexを確認する。owner入力・署名鍵・配布物は候補外へ配置する。通常の未追跡fileは停止対象だが、Gitの無視対象の生成物は変更範囲と重ならない場合にHostへ保持する（末尾の「Hostに残る生成物」を参照）。

`asc-v05 migration-inspect <旧project>` で非互換を確認できる。`migration-prepare <旧project> <新しい保存先>` は旧repoを変更せず、新しい保存先のprojectへ独立cloneを作る。旧承認は引き継がない。既存の保存先を削除・上書きしない。

## Owner入力

候補外のhost管理JSONへ次を記入する。これは書式例であり、実際の要求・権限・検証コマンドを決めるのはowner。Agentの出力をそのままこの入力へ置き換えない。

```json
{
  "repo": "/absolute/dedicated-candidate",
  "base": "実在する40桁の基点commit",
  "codexExecutable": "/absolute/codex/bin/codex.js",
  "model": "ownerが選んだモデル",
  "maxRepairs": 1,
  "contract": {
    "intent": "元Issue本文と完全に同じ要求",
    "criteria": ["検証可能な受入条件"],
    "allowedPaths": ["src/example.js", "test/example.test.js"],
    "testArgv": ["/runtime/node", "--test"],
    "riskTestArgv": [],
    "requiredChecks": ["test"],
    "policyRevision": "owner-policy-v1",
    "risks": [],
    "unresolved": [],
    "requiresDesign": false,
    "design": "",
    "verificationAssets": {
      "runtime": {"source": "/absolute/runtime-bin", "digest": "assets-inspectで取得した64桁digest"},
      "dependencies": []
    }
  },
  "delivery": {
    "repository": "owner/private-dummy-repository",
    "issue": 1,
    "branch": "evaluation-change",
    "baseBranch": "main",
    "workflowPath": ".github/workflows/test.yml"
  }
}
```

runtime-binにはhostが信頼するNode実行file等を用意し、`asc-v05 assets-inspect <directory>` でdigestを取得する。共有libraryはLinux検証環境の/usr・/lib等を使う。依存物が必要なら同様に固定し、`dependencies`へ `{source,digest,target:"node_modules"}` 等を指定する。検証中のmountは読み取り専用。CLIはnpm/composer installやinstall hookを自動実行しない。

許可pathは完全一致。変更数は最大500 tracked files。repo全体64MB・単一file12MB・10,000件というソース観測上限は撤廃した。worktreeと移行のファイル展開はGit blobをストリームで書き出す。runtime・依存物は各inventory最大50,000 entries・512MiB。大きなprojectを黙って切り捨てず停止する。これらの評価上限があるため、任意規模の既存projectに対応済みとはしない。

不明な業務判断は `unresolved` に残す。認可・移行・公開契約は `risks` に `authorization` / `data-migration` / `public-contract` を指定し、設計・固有検証・[署名承認](OWNER_APPROVAL.md)を用意する。低リスクの自己申告だけから承認を生成する機能はない。

## 実行と停止

`asc-v05 run --snapshot /absolute/owner-request.json` を実行する。hostのprovider認証とGitHub認証はAgent tool環境へ渡さない。Agent起動前にhost dummyの読取り拒否・実体不変と、陽性対照付きloopback通信拒否を実測する。欠測・失敗なら起動せず、権限を緩めて再試行しない。Agentは必要な変更を作り、controllerが固定コマンドを隔離実行する。fresh Reviewerの具体的な指摘または検証失敗だけを、設定回数以内で修正へ戻す。

終了値0はDraft/CI成功、2はowner作業が必要、1は停止。stderrに進行JSON、stdoutに結果を返す。停止時の `blocked.artifact` はhost側診断資料を示す。usage欠測はnull。source・index・要求・base・権限の不一致を自動的に承認したり、隔離なしでやり直したりしない。

再開は同じ入力でrunする。ログを承認として読み込まず、現在のGitを検証し直す。同じ対象の既存Draftは再観測するが、別HEADのPRは勝手に上書きしない。owner署名はrunごとに取り直す。途中の候補変更を捨てない。

## 提出と移行の巻戻し

作成するのはDraft PRのみ。PRのrepo・branch・base・HEAD・状態を確認し、そのPRに結び付いた必要CIを待つ。merge・releaseは実施しない。CIの成功は、指定oracleを超える品質やASC旧版との完全同等性の証明ではない。

`asc-v05 migration-rollback <移行保存先>` は評価用の選択記録だけを旧版へ戻し、元repoと新しい候補変更を保持する。旧パッケージの再インストール、PATHの変更、設定の復元は実行しない。実際の切戻しは旧版の再導入・入口の再選択と、変更した場合だけ設定commitのrevertで行う（[移行手順](MIGRATION_PLAN.md#migration-recovery)）。旧版の承認を復元せず、必要な再検証を要求する。利用者のCLI/Skill/CI設定を本番切替する機能はまだ含まれない。


## Host対応の現在地

`capabilities.host` はOS種別と実行候補かを返すが、隔離の証明ではない。通常Linuxでも各runの実検査を必須とする。WSLをLinuxと同一視しない。標準経路はOS名で拒否せず、現在のHostが提供する権限境界を使用する。snapshot経路の対応可否は選択したbackendの能力で決める。安全機能を省略するfallbackはない。

中規模・大規模では2 Agentを上限としない。Work Unitの依存順実行・独立cloneでの並列実装・統合・全体レビューは評価CLIに実装されています。部分再計画や本番復旧を含む受入条件は `V05_COMPLEXITY_ACCEPTANCE.md`（評価リポジトリ）に記録し、単一fixtureでの成功を全条件の達成とは扱いません。

### 文書変更の扱い（評価中）

現在の方針は既存の正本文書へ集約し、通常の変更理由はPRへ記録する。進捗、方針の再説明、小さな実装判断のためにADRを追加しない。新しいADRは、後で失われやすい重要な判断について、既存文書・PRでは足りない理由と見直し条件を既存の変更説明へ示せる場合に限定する。その説明のための別文書は作らない。利用者固有の文書規約がある場合はそれを優先する。

実装担当は既存文書の更新を優先し、独立Reviewerは新規ADRの必要性・重複・正本との矛盾を確認する。不要なものは統合を求める。古い判断はGit履歴から必要時だけ参照し、全ADRを毎回の入力にしない。これは指示とレビューで運用する規則であり、意味的な必要性を自動判定するGateではない。


実装担当は、許可された範囲でコード・テストと関連文書を一緒に更新します。Reviewerは一次要求・実差分・関連する要求や設計の整合性を確認します。文書種類ごとの専用Agentは追加しません。必要な文書が変更許可範囲外なら、許可範囲を勝手に拡大せず不足として報告します。

ReviewerにはGit管理情報を含まないsnapshotと、controllerが観測した差分・対象HEAD・検証結果を渡します。変更箇所と関連契約から調べ、不明点や危険性に応じて範囲を広げます。文書不変や形式検証の成功だけで、意味的整合性を保証しません。

以下の`NODE_*_EVIDENCE.json`は非公開の評価記録の名前であり、このrepository・配布物には含まれません。`NODE_DOCUMENT_REPAIR_EVIDENCE.json`は古い設計の検出と是正を実Agentで確認した局所試験です。Deliveryはstubです。`NODE_DOCUMENT_COMMON_EVIDENCE.json`は共通fixtureの実Draft/CI試行で、137.86秒と以前の92.05秒より遅い観測でした。単発の時間差から因果効果や性能達成を判断していません。

探索指示を絞った後の共通fixtureは91.86秒・2 Agentで実Draft/CIまで完走しました（NODE_DOCUMENT_FOCUSED_EVIDENCE.json）。各1回の観測であり、恒常的な速度維持の証明ではありません。修復時に許可された文書が削除されていた場合、基点Gitの該当内容だけを参照として渡します。参照の改変は拒否し、参照自体を成果物へ取り込みません。

### 複数Work Unitと限定的な再開

`asc-v05 goal-plan /absolute/owner-plan.json` は依存関係・変更範囲・共有契約の整合性を検査する計画専用入口です。`asc-v05 run-goal --snapshot /absolute/owner-request.json` は独立cloneでUnitを実行し、個別検証・レビュー後に統合、全体検証・freshレビュー、Draft/CIへ進みます。単純な変更には従来の `run` を使い、Unit計画を必須にしません。入力は [GOAL_EXECUTION.md](GOAL_EXECUTION.md) を参照してください。

失敗した実行groupは統合しません。既に統合済みのgroupは保持します。現時点で `run-goal` はclean baseから開始するため、部分統合済みrootの自動再開には対応していません。任意の旧ログを正式Evidenceとして読み込むこともありません。

ownerは成功したUnitのGit出力を `unitCandidates` で明示できます。契約と宣言済み入力が一致する低リスクの候補だけを取り込みますが、新しい検証・独立レビューは省略しません。契約変更、宣言済み依存変更、高リスクの場合は新しい実装経路に戻ります。単なる旧レビュー合格の申告は受け付けません。

承認用 `approvalCommand` はhost管理の絶対実行pathと、絶対file pathまたはbare flagだけを引数に持たせます。候補repoやGit管理領域内のscript、将来作られる候補path、解決不能aliasを拒否します。外部承認プログラムとその保管場所の保護はhostの責務です。

### 利用者規約の固定参照

必要な利用者規約はowner入力の`contract.policyRefs`へ`{path, sha256}`で指定できます（最大64件）。Git管理された現在のfile内容を毎回hash照合し、実装担当と独立Reviewerへ同じ参照を渡します。文書別Agentは追加しません。参照はAgent変更許可pathと重複できず、snapshotに配置しない`.codex`/`.agents`も指定できません。規約変更が必要ならownerが別の要求・Contractとして確定します。

複数Unitでも親Goalの参照を落としたり置き換えたりできません。これは内容と実HEADの拘束であり、規約の意味的妥当性やAgentが遵守したことの証明ではありません。遵守は検証・独立レビューの対象です。規約の内容がhost権限・隔離・正式承認を変更することはありません。旧ASCの全文書を自動的に参照へ昇格させず、ownerが必要なproject規約を選びます。

設定切替候補は`migration-stage <source> <new-location> <external-owner-plan>`で別cloneに準備できる。全設定の保持／置換と変更前hashをownerが明示する。詳細はMIGRATION_PLAN.md。設定実行・正式切替・旧Evidenceの継承は行わない。

GitHubのPR/CI読取り中に一時的な通信失敗が発生した場合、観測期限内に最大2回まで再試行する。push・PR作成はこの再試行の対象外。HEAD/Draft/CI失敗や認証エラーは停止する。再試行の経過は成功時のDelivery Evidenceへ記録する。個々のAPI呼出しには別のtimeoutがあるため、観測期限は厳密なプロセス終了時刻の上限ではない。

### 品質と性能の継続確認

ソースcheckoutでは`node v05/report_workflow.mjs /absolute/result.json`で、単一Workflow・Goal・複数Issueの保存結果を読み取り専用で集計できる。この評価用scriptは配布物には含めない。失敗した実行の観測usageも含め、並列実行の時間は合算しない。診断記録がないIssueや呼出しは欠測として残し、明示された空の`calls: []`だけを宣言上の起動0回として扱う。宣言された呼出しの集計が完全でも、Provider内部を含む全Agent総量の証明にはならない。

実行経路・Agent入力・検証・Deliveryに影響する変更では、品質検証と同じ変更単位で共通fixtureの性能回帰も確認する。既存の試験driverと実行ログを使い、常駐監視や計測専用Agentは追加しない。文言のみの変更など実行に影響しない場合は、有料E2Eの重複実行を要求しない。

要求からDraft PR/CIまでのwall time、Agent起動数、取得できたinput/output/cache usage、失敗・再試行を記録し、品質oracleの結果と併記する。取得できないusageは欠測とし、観測値を全Agent総量と呼ばない。初期準備や手動中断が計測区間外なら明記する。失敗試行を削除せず、正常完走区間と分ける。

比較ではfixture・開始点・モデル・配布資産・oracle・独立レビュー・終了条件を揃え、対象変更以外の条件差を明示する。単発観測だけで改善率の確定や性能受入合格とはしない。回帰が観測されたら区間別ログで原因を確認し、品質を弱めて速度を達成しない。既存の約92秒は探索的な参考値であり、全変更の一律期限ではない。

複数worktree・複数Issueを同じHostセッションから扱ってよい。セッション全体を単一Issueへ予約しない。各実行のrepo・base・ContractとEvidenceを個別に検査し、別実行の拒否・保留を全体の拒否状態へ伝播させない。同じworktreeを次のIssueで使う場合も、新しい要求と必要な検証を与え、以前の承認を自動継承しない。別worktreeのレビュー流用、同じ作業領域への競合書込みを許可する意味ではない。

### 任意の実行予算

owner requestの`budget`に`maxAgentCalls`と`maxElapsedSeconds`を指定できる（各0〜1,000,000の整数、省略時はその上限なし）。run-goalではGoal全体で1つの予算を共有し、個別unitRequests内へのbudget指定は拒否する。実装・修復・独立レビュー・全体レビューの起動を数え、失敗した起動も返却しない。別のrun/Issueの拒否へ波及させない。

起動回数上限は新規Agent起動を拒否する。既に起動した処理、検証、レビュー済みのDeliveryを起動回数到達だけで取り消さない。時間上限は次の作業・Agent起動・Agent応答後・Goal統合の境界で停止する。Agentへは明示予算の残り時間を渡し、隔離preflightに使った時間を差し引いてモデル子プロセスの待機期限を設定する。preflight中に使い切った場合はモデルを起動しない。検証コマンドにもsnapshot準備後の残り時間（明示したverificationLimitsがあれば残予算との小さい方、両方未指定なら無期限）を渡す。通常・browser-cgroup両方に適用し、複数コマンドでは毎回残り時間を再計算する。ただしpreflight・snapshot準備・cgroup起動/後片付け・外部CI呼出しまで一括で強制終了する厳密な全体deadlineではなく、それらのtimeoutは別に存在する。失敗時もGit候補と診断は保持するが、未検証・未レビューの出力を提出しない。

結果の`budget`は当該実行の観測であり、承認や再開権限ではない。新しい実行では予算も新規になるため、複数実行にまたがる累積費用を制限したことにはならない。料金・tokens上限ではなく、Provider内部起動の数を保証するものでもない。継続/増枠はowner入力を更新し、有効なGit状態から再実行する。自動再試行で予算をリセットしない。

実装中に未確定のowner判断が判明した場合、workerは`{"status":"needs-owner","questions":["具体的な質問"]}`を返せる。Controllerは今回のworker出力をGitへ反映せず、`owner-work-required`と質問を返して停止する。snapshotは診断用に保持し、回答を新しいowner要求へ反映して再開する。repair前に存在した候補commitは保持するため、`candidateApplied:false`は今回出力の未反映のみを表す。質問やsnapshotは承認・検証Evidenceではない。通常の実装要約は引き続き承認として扱わない。

Source observation has no fixed repository byte/file-count quota. Git contents are read in batches, with large blobs spooled through files. The current Controller still retains observed contents in memory; actual memory and disk capacity remain operational constraints. Symlinks, submodules, unsafe paths and case aliases remain refused in Agent snapshots; the error names the path and mode. `worktree-create` materializes symlinks that stay inside the worktree and submodules (as empty directories) instead (#1972). Host-pinned dependencies use the separate verification-assets contract. This does not yet establish arbitrary large-repository support.

## 評価配布物の更新・差し戻し

標準経路は冒頭の専用一時prefixから`project-assets`を実行し、プロジェクト内の同梱本体を更新する。snapshot ControllerのHostツール管理や任意の外部prefixを選ぶ場合も、候補worktree外に**ASC専用の新規directory**を版ごとに用意し、固定したlocal tarballを導入する。npmオプションは冒頭と同じものを使い、既存の共有prefixへinstall・uninstall・pruneしない。入口は`<asc-only-prefix>/node_modules/.bin/asc-v05`。NodeはHostが用意する。更新は新しい専用prefixを作り、差し戻しでは保持した旧tarballを別の新規専用prefixへ導入して明示的な参照先を切り替える。取得済みtarballとそのhashを保持する。全世界へのglobal installやcandidate側からの自己更新は行わない。

`NODE_PACKAGE_UPGRADE_EVIDENCE.json`（非公開の評価記録。このrepository・配布物には含まれない）ではLinuxの同一prefixで2つのprivate alpha snapshotを往復し、配布37fileの一覧とbytes、npmのCLI入口、利用者file保持を確認した。公開registry、他OS、v0.4のpolicy/Skill/CI変換、実行中プロセスのhot upgradeは対象外。既存プロセス終了後に切り替え、新しい実行では現在のContractとEvidenceを再確認する。これによって旧版のレビューや承認が新しい変更に引き継がれるわけではない。

### Agentの寿命管理

Providerは呼出しごとの一時user serviceで起動し、Controller専有pipeの切断・期限超過・終了時に同じcgroupの子孫を停止する。常駐ASC daemonやsession共通lockは作らない。Agentのファイル・通信権限は別のCodex sandboxで強制し、user service自体を隔離の証拠とは扱わない。user manager不在や停止未確認では安全停止し、process groupだけの方式へ退避しない。終了確認には最大3回×5秒の制御処理が追加され得るため、設定deadlineは後片付け込みの厳密なwall time上限ではない。

### ブラウザ向け検証資源（Linux限定・明示選択）

所有者のContractに `"verificationResourceProfile": "browser-cgroup-v1"` を指定すると、各検証コマンドを別のsystemd user一時サービスで実行する。既定の検証経路は変更しない。Linuxのuser service/cgroup v2が利用できなければ停止し、通常経路へ自動退避しない。Work UnitとGoalは同じプロファイルを使用する。

既定上限は実メモリ1 GiB、swapなし、256タスク、仮想アドレス8 TiB。既存のnamespace・通信・ファイル・環境変数隔離、明示したcommand timeout・CPU・file予算とプロトコル出力保護は維持する。大きな仮想アドレス予約を必要とするChrome向けであり、8 TiBの実メモリ使用を許すものではない。必要なブラウザ/runtimeは従来どおりownerがdigestで固定する。

実効command期限の時間超過は`executionError: ETIMEDOUT`と失敗終了値125で記録する。子プロセス消滅を確認できない場合は記録済み失敗への変換もせず停止する。

コマンドが0で終了しても、実行区間のOOM、メモリ上限到達、タスク上限拒否を検出したら不合格にする。各回の固有cgroupで記録するため、前の検証や別worktreeの拒否を引き継がない。終了時の子プロセス消滅、制限・identity、service停止とcgroup削除を確認できない場合も合格にしない。候補へcgroup管理・service manager socketは公開しない。管理者によるHost設定の一時変更まで防ぐ保証ではなく、Host管理者は信頼境界に含む。

この追加経路は静的ブラウザ描画と資源超過反例を検証中であり、UI/API/DB全体の受入合格や対応OS拡大を意味しない。関連実検証は `ASC_TEST_CGROUP=1 npm test` で明示実行する。未指定時の該当skipは隔離合格と扱わない。

既にownerが作成した候補の検証・独立レビューだけを実行するには、
`asc-v05 review --snapshot /absolute/owner-request.json`を使用する。入力形式とworktree検査は`run`と共通。
GitHubの要求を読み直す代わりに、候補外に置かれたowner要求の読込時点のContractを基準とする。
成功は`reviewed-candidate`であり、PR/CI成功や提出権限を意味しない。
実装・修復・push・Deliveryは実行しない。候補差分がない、検証失敗、レビュー指摘がある場合は停止する。
owner作成済みの`.agents`/`.codex`変更も対象にできるが、Reviewerへ有効な設定として配置しない。
隔離検証と、必要な場合にownerが指定した承認commandは実行される。

実行中の失敗では、Controllerが診断を生成できた場合、そのJSONをstdoutへ返す。
stderrのエラーと終了コード1は維持する。`status: blocked`は成功ではない。
呼出し側は終了コードとstatusの両方を確認し、失敗した検証・Agent起動・観測usageを保存する。
入力検査などController開始前の失敗では構造化診断がない場合もあり、欠測をゼロと扱わない。

ASCが実行したGitの失敗は、`Git observation failed (exit status 128)`のように、操作の名前と失敗の種類（timeout、出力上限、起動失敗、signal、終了コード）だけを示す。Gitのstderrは、repository固有の設定値やremote URLを引用することがあり、エラー文はCLIを実行したAgentへ届くため、エラー文・イベント・`result.json`に含めない（#1734）。エラー文の操作名（例: `Delivery Git push failed`、`Base is not an ancestor of HEAD`）から該当するGitコマンドを特定し、Git自身のエラーは利用者が同じrepositoryで手元で実行して確かめる（例: `git rev-parse HEAD`、`git status`）。pushの失敗はそのまま再実行するとASCの外で送信されるため、`git push --dry-run`や`git ls-remote`で確かめる。

Linux snapshot Controllerの検証コマンド出力には、通常経路はstdout/stderr合計、`browser-cgroup-v1`は各streamに1MiBのバッファ保護上限がある。超過時は`ASC_VERIFICATION_OUTPUT_LIMIT`で停止し、検証成功や修復対象のテスト失敗として扱わない。出力量を抑えて再実行する。これは実行時間などのowner指定予算とは別であり、現在のHostで実行する`worktree-verify`のコマンド出力にはこの上限を設けていない。

LinuxのProvider subprocessと隔離preflightの寿命管理は、上記「Agentの寿命管理」の呼出しごとのsystemd user service・cgroupとController専有pipeを使用する。Toolのfilesystem/network隔離は別のCodex profileが担当する。途中終了時のsnapshot・ログは残り得る。次の実行はGitの実状態から検証・独立レビューをやり直し、未完成ログを承認として使わない。

OwnerはContractの`verificationLimits`で検証の有限予算を指定できる。`timeoutMilliseconds`・`cpuSeconds`・`fileBytes` は未指定なら制限しない。指定する各値は正の安全整数で、時間はNodeタイマーの表現限界2147483647以下。未知keyや明示nullは拒否する（無制限はkeyを省略する）。Agentの出力・source容量・stdout上限・cgroupのpids・通信権限は変更しない。CPUはprocess単位、fileBytesは生成する単一fileの上限で、合計disk消費を保証するものではない。

検証設定はContract digestへ拘束し、変更後は以前のEvidenceを再利用しない。Goalの各Unitは親と同じverificationLimitsを継承する。実効timeoutはowner値と現在の残予算の小さい方。cgroupは実効timeoutに起動・観測猶予5秒、observerは10秒を加え、失敗時も固有unitをcleanupする。既定値を無断で拡大せず、実projectのbuild/full検証に必要な場合だけownerが明示する。

`verificationLimits.memoryBytes`は既定1GiB。明示指定は64MiB〜4GiBの1MiB単位に限定し、`verificationResourceProfile: "browser-cgroup-v1"`を必須とする。プロファイル名は互換性のため維持するが、buildやLintにも同じcgroup境界を使用できる。通常経路で指定を無視して続行しない。workerは実行前後の`memory.max`をowner値と照合し、swapなし・256タスク・固有unitのcleanupを維持する。メモリ上限到達・OOM・cleanup未確認は不合格。制限は一時サービス内の検証用cgroup（`tree`）だけに適用し、結果を報告するworkerは兄弟のcgroup（`observer`）で起動する（systemdの`DelegateSubgroup=`を使うため、systemd 254以上が必要）。cgroupのOOMは制限したcgroupの中からだけ犠牲者を選ぶため、workerは検証コマンドのOOMで強制終了されない。検証コマンドは`tree`へ移されてから起動し、移動を確認できなければ実行失敗として停止する。サービス全体にはworker分の余裕（256MiB）を加えた上限を別に設ける。この全体上限に達した場合はworkerも強制終了され得るが、観測失敗として停止し合格にはしない。検証コマンド自体がOOMで強制終了された場合も資源超過の不合格（125）とし、それ以外のシグナル終了は実行失敗として停止する。設定変更はContract digestに含まれ、各Unitが親より勝手に増枠することはできない。

低水準の`Controller` APIでは仮想アドレス上限1GiBも独立して適用される。memoryBytesは実cgroup上限であり、この別上限を引き上げる指定ではない。通常CLIの`AssetController`とbrowser-cgroup profileは既存の仮想アドレス上限8TiBを使う。実メモリ4GiB指定が、すべてのAPI経路で単一processに4GiB確保可能という意味ではない。

memoryBytesは検証unitごとの上限であり、Goal全体の合計上限ではない。並列検証では各unitの予算が同時に使用され得るため、ownerは並列数と合わせてHost容量に収まる値を指定する。セッション全体を予約・拒否する新しい共有状態は導入しない。

### Existing tests that inspect Git

An owner may explicitly set `contract.verificationGit: "shallow-head"` when existing verification commands require `git ls-files`, `git show HEAD:...` or the exact target commit. The default exports source files without Git metadata. The selected mode is bound into the contract and must match across Goal units.

This option reconstructs only the target commit, its trees/blobs and an index in a disposable directory. It does not copy the source Git directory, remotes, local/global configuration, hooks, credentials, branches or tags. The generated `.git` is read-only in verification. Exact commit identity preserves the commit's own author, message and signature metadata; those are not redacted. Parent history is unavailable (shallow, detached HEAD). Commands requiring historical comparisons, branch identity or index writes need a different explicit verification contract; this is not a full repository clone. Existing network/filesystem/process restrictions remain active.

### Hostに残る生成物

Gitの無視対象である未追跡の生成物はHostに保持し、Agent・検証snapshotには転送しません。snapshotはcommitのblobから生成します。除外したディレクトリ内部は読み取り検査しないため、内部のsymlinkや特殊ファイルを個別に拒否したという保証ではありません。対象と許可された変更範囲が一致・親子関係にある場合は上書きを防ぐため停止します。通常の未追跡ファイル、tracked内容やindexの変更は引き続き停止対象です。

### 仕様書の雛形

既存書式がない場合は[任意の仕様書テンプレート](templates/specs/00_利用案内.md)から必要な内容だけ選ぶ。雛形の構成は詳細雛形（`details/`）の一つだけで、要求・要件・基本設計・詳細設計・画面・検証運用の6ファイルは、値を書かず書く場所を示す入口である。情報の種類ごとの正本は、同案内の置き場の表に従う。全種類の生成やAgentへの一括読込みは行わない。既存文書とプロジェクト規約を優先する。

雛形の構成（`00_利用案内.md`の置き場の表と`details/`）で書いた仕様書は、任意で`spec-check`により検査できる。使うかどうかは利用者が選び、検査は読取りだけで仕様書を書き換えない。

```bash
node .agent-skill-chain/bin/asc.mjs spec-check docs/specs              # 表は docs/specs/00_利用案内.md
node .agent-skill-chain/bin/asc.mjs spec-check docs/specs --table <表を置いたMarkdown>
```

- 参照切れ：品質保証範囲（表でIDが`WAR`の正本）に書かれた、表のID接頭辞を持つIDのうち、その種類の正本で定義されていないものを、ファイルと行つきで報告する。定義とは、正本の表の行の先頭セルがそのIDであるか、見出しの最初の語（IDの後に空白を入れる）がそのIDであること。正本が`…テンプレート.md`の場合は、同じフォルダーで同じ番号から始まる写し（`01_FN-001_注文.md`等）も正本とみなす。品質保証範囲の文書がなければ参照切れは検査せず、出力の`warranty`が空になる。
- 二重記載：同じIDを含む表の行に、同じ値のセルが複数の文書にある場合を、すべての場所とともに1件として報告する。値として比べるのは、行の先頭のセル（IDや観点等の行の見出し）を除き、数字を含む2文字以上のセル（版・閾値・期間等）と、10文字以上のセルである。分類・品質特性・状態のように雛形が選択肢として示す短い語は、文書をまたいで同じ語が並んでも比べない。それらの文書がすべてそのIDの接頭辞の正本なら報告しない。写しでなくても、数字を含む語（commitのSHA・日付等）や10文字以上の共通の語が並べば報告されうる。
- 検出できない範囲：`details/`の外（`01_要求定義.md`等の入口）、`.`で始まるファイル・フォルダーとsymlink、表の外（文中・箇条書き）の値、先頭に`|`のない表、コードブロック、行の先頭のセル、IDを含むセル、リンク・コード・`{...}`を含むセル、数字を含まない9文字以下の値、表記の違う同じ意味の値、IDを含まない行の値、IDのない種類の情報。同じ接頭辞の正本が複数ある種類（`REQ`の要件一覧と非機能要件一覧、`DATA`のデータ一覧とライフサイクル）と、`…テンプレート.md`の番号付き写しどうしでは、正本どうしの二重記載を検出しない（同じIDの行を持つことが表で決まった正本どうしを、写しとして扱わないため）。内容の正しさは判定しない。

結果はJSONで出力し、検出があれば終了コード2、表や文書を読めなければ1になる。利用者のCIに足す場合は、ASCを配置したrepositoryのjobで、上のコマンドを1 stepとして実行する（例：GitHub Actionsの`run: node .agent-skill-chain/bin/asc.mjs spec-check docs/specs`）。終了コードが0以外ならjobが失敗する。


### 配布先と利用者の成果物

配布tarballからproject-assetsで実行本体を配置する。標準の利用者側構成は次のとおり。

```text
<利用者プロジェクト>/
├── .agent-skill-chain/
│   ├── bin/asc.mjs          共有入口
│   ├── managed-runtime/    実行可能なASC本体（bin/src/skills/資料）
│   ├── runtime.json        同梱版の指定
│   ├── distribution.json   配布資産の更新管理
│   ├── skills/asc/          利用者向け入口Skill
│   ├── templates/specs/    任意の仕様書雛形
│   └── project/            利用者固有設定（保持）
├── docs/specs/              利用者の仕様書（既存配置を優先）
└── .worktrees/              Git管理時のIssue別作業先
```

詳細雛形は、案件に必要なファイルだけを選んで作る。選んだ雛形を利用者の仕様書としてコピーした後は、その文書は利用者の成果物であり、ASCのパッケージ更新で上書き・再生成しない。雛形の更新と、作成済み仕様書の更新は別の作業である。

専用prefixへのnpm導入は配布パッケージの準備であり、利用者側の固有ルール・Skill登録・旧Hook・CI設定を自動移行する機能ではない。既存の`.agent-skill-chain/`を丸ごと新しい配布物で置換してはならない。設定移行には[移行手順](MIGRATION_PLAN.md)を使用する。利用者側の案内・Skill・雛形は、以下の`project-assets`で配置・更新する。Codex用`.agents/skills/`とClaude Code用`.claude/skills/`の入口はHost別の明示オプションで配置できる。既存Hook・CI・権限設定の変換はこの操作に含まれない。


### プロジェクト内の配布資産を導入・更新する

新規のASC専用prefixへ導入した対象版のCLIを使い、対象ディレクトリに対して実施する。Git管理済みrepoなら専用worktreeを指定する。Git未管理のフォルダーならそのフォルダーを直接指定でき、Git初期化やworktree作成は不要。

```text
<asc-only-prefix>/node_modules/.bin/agent-skill-chain project-assets <project-directory>
<asc-only-prefix>/node_modules/.bin/agent-skill-chain project-assets <project-directory> --apply
```

最初のコマンドは読取りのみで、作成・更新・管理済みHost入口の削除予定と競合をJSON表示する。`registeredHosts`が継続更新するHostを示し、`changes`の`kind: "host-entry"`と`host`で入口を本体資産（`kind: "asset"`）から区別する。廃止入口は`action: "delete"`、`afterSha256: null`となる。`--apply`を指定すると、現在の配布パッケージから次の資産を配置する。

```text
.agent-skill-chain/
├── 00_利用案内.md
├── distribution.json      配布時hash・登録Host・管理入口（Git利用時は共有管理）
├── skills/                 目的別一覧と全配布Skill・参照資料
├── bin/asc.mjs             ローカル実行入口
├── runtime.json            使用バージョン
├── managed-runtime/        版固定された実行本体一式（Git共有対象）
├── v05/                    共有資料
└── templates/specs/       入口と詳細雛形
```

前回配布時の内容から変わっていない資産だけを更新する。記録にない既存ファイルは内容が配布版と同一でも採用しない。利用者が編集・削除した配布資産も、編集内容が次版と同一でも、競合を表示して一切適用しない（終了コード2）。強制上書きオプションはない。競合は利用者の編集内容を確認して解決し、再度差分を確認する。旧v0.4の同名ファイルも自動的にASC所有とみなさない。

`project/`、利用者作成の仕様書、カスタム雛形、アプリコード、他worktree、Git indexは変更しない。新しい配布版からなくなった本体・本文・資料は自動削除せず`retained`に表示し、元の配布時hashを保持する。登録Hostの管理入口は例外で、配布からなくなり、配布時hashから未変更の場合だけ自動削除する。同居する利用者ファイルやディレクトリを再帰削除しない。入口の削除で空になったディレクトリはGitの適用で取り除かれる場合がある。`retained`の資産が不要なら実ファイルの差分を確認して別途削除する。適用はcommit・pushを行わない。Git管理下ではGit差分でレビューし、必要ならその変更だけを戻せる。非Gitでは実ファイルの変更内容を確認し、復元が必要な場合は利用者が保持したバックアップを使用する。

通常の更新でも配布記録に登録したHostのSkill入口を同期する。未登録Host・AGENTS.md・Hook・権限設定は変更しない。Skillは相対参照とruntime.jsonの版を共有する。同梱本体も共有すれば別Host・clone・worktreeでのASC再導入やASC_CLI設定は不要。外部prefixを明示選択する場合だけ、版別prefixとASC_CLIを使用する。共有資産の再生成は不要。実行中のAgentや別の更新処理と同じ利用先で並行編集しない。中断・I/Oエラー時はworktreeを確認する。復元未完了のエラーでは更新前のバックアップから対象資産と記録を復元してから再度previewし、途中状態を成功と扱わない。競合を自動解消するresetは行わない。正常な別worktreeの変更だけで更新を拒否することはない。


配布資産も前の候補へ戻す場合は、保持した旧tarballを新しい専用一時prefixへ導入してから、そのCLIで`project-assets <project-directory>`の差分を確認し、`--apply`する。利用者が編集した資産は差し戻し時も競合として停止する。本体・本文・資料のうち旧版にない資産は自動削除しない。このHost同期に対応したCLIなら、その版にない未編集の管理入口は差し戻しでも削除する。旧CLIの登録・削除挙動はその版のhelpと手順で確認する。CLIの再インストールだけでプロジェクト内の資産が戻ったとは扱わない。

通常更新・版指定・切戻しの実行例。取得・照合済みの対象tarballを指定する。最初の`project-assets`は差分表示のみ、次の`--apply`が適用である。差分の確認だけを行う場合は`--apply`の行を省く。既存の登録Hostは記録から引き継ぐため、Hostを追加しない通常更新では登録オプションを再指定しない。

```sh
(
  set -eu
  asc_tarball='/absolute/path/to/selected-agent-skill-chain.tgz'
  test -f "$asc_tarball"
  asc_bootstrap_dir=$(mktemp -d /tmp/asc-bootstrap.XXXXXXXXXX)
  printf 'ASC bootstrap: %s\n' "$asc_bootstrap_dir"
  npm install --prefix "$asc_bootstrap_dir" --cache "$asc_bootstrap_dir/npm-cache" --offline --ignore-scripts --no-audit --no-fund --no-save --package-lock=false "$asc_tarball"
  node "$asc_bootstrap_dir/node_modules/agent-skill-chain/bin/asc-v05.mjs" project-assets "$PWD"
  node "$asc_bootstrap_dir/node_modules/agent-skill-chain/bin/asc-v05.mjs" project-assets "$PWD" --apply
  node .agent-skill-chain/bin/asc.mjs start "$PWD"
  rm -rf "$asc_bootstrap_dir"
)
```

Linuxで2つの未公開v0.5候補を旧→新→旧とoffline導入し、配布資産の復元、固有ルール・作成済み仕様書・アプリの保持、編集済み資産での全体停止を確認した（`RELEASE_READINESS.json`の`projectAssetPackageRoundtrip`）。v0.4 runtimeへの復帰、実行中の更新、任意の設定変換を保証する試験ではない。

### 配布資産を撤去する

`uninstall <project-directory>`で削除予定を確認し、`--apply`でASCの管理資産と登録したHost入口を撤去する。Git管理済みの対象では専用worktreeを使う。実行前に同じ利用先のAgent・更新処理を止め、正常な配布資産と`distribution.json`をcommitまたは利用先の外へバックアップする。

```sh
node .agent-skill-chain/bin/asc.mjs uninstall "$PWD"
node .agent-skill-chain/bin/asc.mjs uninstall "$PWD" --apply
```

既定のpreviewは何も変更しない。JSONの`changes`が削除候補、`conflicts`が停止理由となるpath、`recordPresent`が配布記録の有無を表す。競合があればpreview・applyとも終了値2、不正な記録や安全でないfilesystemは終了値1で停止する。`--apply`も毎回全対象を再検証する。強制削除オプションはない。

削除対象は、実行している信頼済みASC packageの配布一覧または明示した過去の配布path一覧に含まれ、利用先の配布記録に保存されている未編集ファイルだけ。Host入口は既知の生成形式も検証する。利用先の記録へpathとhashを追加しただけで、任意のファイルが削除対象になることはない。対象の編集・欠落・所有不明が1件でもあれば全体を停止する。symlink・hardlink・曖昧なUnicode別名・不正pathも拒否する。setuid・setgid・stickyの特殊な権限ビットが付いた管理ファイルや配布記録も、削除前に全体を停止する。削除を始める前に全件を検証し、個別削除の直前にも状態を再確認する。

`AGENTS.md`・`CLAUDE.md`、`project/`、アプリ、作成済み仕様書、独自Skill・reference、設定・Hook、記録外ファイル、共有node_modules、空ディレクトリは保持する。ディレクトリの再帰削除・glob削除・npm操作は行わない。配布記録は対象ファイルを削除した最後に削除する。正常終了すると同梱CLI自体もなくなるため、起動確認は再導入後に行う。

記録がなければ`recordPresent: false`とnoticeを返し、何も削除しない。これは孤立した旧資産まで消えたという意味ではない。同梱CLIがない状態で再確認する場合や旧CLIにuninstallがない場合は、取得・照合した新しいtarballを新規専用一時prefixへ導入し、そのCLIで対象projectの`uninstall`を実行する。再導入は通常の`project-assets`手順を使う。

配布一覧から廃止された旧ファイルは、信頼済みpackageの`src/project-assets.mjs`の`retiredAssetPaths`に列挙された既知のpathだけを扱う。未知の旧資産が記録に残っていれば全体停止する。配布元は資産を廃止するreleaseで、そのexact pathをこの履歴へ追加し、利用者の固有pathは追加しない。利用者側で削除を通すために配布記録や実行packageの一覧を書き換えない。対応した信頼済み版を使用するか、保存済みの正常な配布物と照合して個別に復旧する。

検出できた削除・検証エラーでは、この処理が削除したファイルを元の内容・modeへ戻す。復元先が別の編集で変わっていれば上書きせず、復元できなかったpathをエラーへ示す。強制終了・I/O障害・同時編集すべてに対する原子性は保証しない。復元不完全の場合は残存状態を確認し、正常保存状態から対象pathだけを復元する。実行packageと正常な配布記録の信頼性が前提であり、整合するよう全面改変された状態の真正性を自動証明する機能ではない。

### Hostから配布Skillを選べるようにする

初回は利用するHostに対応する入口を明示的に登録する。一度も登録していない利用先では、オプションなしなら共有本文だけを配置し、Hostの発見用ディレクトリは作らない。選択は加算され、片方のオプションを後から指定しても他方の既存登録は解除しない。

| Host | 登録オプション | 発見用入口 |
| --- | --- | --- |
| Codex | `--register-skill` | `.agents/skills/<name>/SKILL.md` |
| Claude Code | `--register-claude-skill` | `.claude/skills/<name>/SKILL.md` |

```text
<asc-only-prefix>/node_modules/.bin/agent-skill-chain project-assets <project-directory> --register-claude-skill
<asc-only-prefix>/node_modules/.bin/agent-skill-chain project-assets <project-directory> --register-claude-skill --apply
```

Codexではオプションを置き換える。両方指定して登録することもできる。登録対象は配布inventoryに含まれる全Skill（[目的別一覧](../skills/README.md)）。各入口は`.agent-skill-chain/skills/<name>/SKILL.md`を相対参照する。入口のname/descriptionがHostの発見・選択に使われ、選択後は入口の指示で共有本文を読み、必要なreferencesだけを本文のディレクトリ基準で読む。ASC CLIがモデルへ全Skillを強制注入する仕組みではない。

利用者はClaude Codeで`/migration-assurance`、Codexで`$migration-assurance`のように明示して依頼できる。自然言語からの自動選択はHostとモデルに依存する。認識されない場合は新しいセッションで登録先を確認し、共有本文のパスを明示して読ませる。登録だけで本文読込みや実作業の成功を保証しない。

未登録の同名fileは配布内容と同一でも競合となる。利用者が編集・削除した管理入口も、更新・廃止のどちらでも競合として全体を停止する。編集内容が次版の内容と一致しても無断採用しない。配布対象外のSkill・ユーザー全体の設定・AGENTS.md・Hook・権限は変更しない。通常更新で登録済みHostの入口を追加・更新し、未編集の廃止入口だけを削除するため、登録オプションの再指定は不要。登録していないHostの入口は作らない。

隔離環境や別PCでは、登録入口だけでなく`.agent-skill-chain/skills/`の本文・referencesとASC実行本体をまとめて配置する。コンテナへHostのホームディレクトリ全体を渡す必要はない。プロジェクトをGitで共有する場合は必要なHost入口も共有し、その隔離環境内でHostを起動して認識を確認する。設定でSkillを無効化した環境や参照先をmountしていない環境は、配置済みでも利用できない。

登録入口は共有のname/descriptionを扱う。起動制限やtool権限等の未対応metadataを黙って落として登録しない。Codex用の表示情報は共有正本に保持し、薄い入口には複製しないため、そのUI表示の適用は保証しない。表示情報と起動policyは別であり、未対応policyがあれば登録は停止する。

`distribution.json`の`registeredHosts`にHost選択、`hostEntries`に管理入口、`files`に配布時hashを保存する。新旧どちらの記録でも、記録済みhashと既知の生成入口形式・本文の記録から所有を証明できる入口だけを管理する。パス名や`hostEntries`への列挙、任意の内容のhash一致だけでは、利用者ファイルを廃止入口として削除・更新しない。旧記録（`files`のみ）からも、この証明を満たす登録だけを引き継ぐ。入口も対応する本文も編集・欠落して所有を確認できない旧記録は競合として停止するため、更新前の正常な記録・資産を確認して復元する。ASCの管理記録にない旧入口は削除しない。保持した本体・本文の配布時hashは更新時も引き継ぐため、同名資産の再導入でも利用者編集を検出する。配布パッケージと更新前の正常な記録を所有判定の根拠として信頼する。生成形式の照合は真正性の暗号学的な証明ではなく、記録と正本が整合するよう丸ごと改変された場合まで保証しない。配置後はHostの新しいセッションでSkillの認識と参照先を確認する。ファイル配置・リンク整合性の試験は、実Hostによる自動発見や実モデルでの実行成功とは区別する。

LinuxのCodex CLI 0.153.4では、通信を遮断した`app-server`の`skills/list`で、ASCの入口がrepoスコープの有効なSkillとして認識されることを確認した。同じHostプロセスから別の未登録worktreeを照会すると、そこにはASC Skillが現れない。これはローカル一覧取得の実測であり、IDE・Claudeでの認識や、モデルがSkillを選んで開発を完走することの実証ではない。対象commitと条件は`RELEASE_READINESS.json`の`projectSkillHostDiscovery`に記録する。

## Mac・Windowsネイティブ対応の検証入口

対応対象はmacOS（Apple Silicon・Intel）とWindows 10／11。VM・WSL2を必須にしない。
標準のcurrent-host経路はOS名で拒否しない。以下は、明示選択のsnapshot Codex Host経路でsandbox能力を確認する診断入口であり、標準のstartに必要な手順ではない。

```text
agent-skill-chain probe-native <Codex実行ファイルの絶対パス>
```

Windowsでは`codex.exe`またはnpmパッケージの`bin/codex.js`を指定する。`.cmd`／`.bat`のshell wrapperは使用しない。
診断はモデルや利用者のソースを使用せず、一時ダミーファイルとloopback通信だけを検査する。
正常動作のpositive control、隔離下での読取り拒否、Host実体の不変、通信拒否をそれぞれ確認する。
私有コピーへの書込みとHost実体への書込みを区別し、欠測やtimeoutを成功扱いしない。

`passed:true`はこの部品検査の成功だけを表す。Agentの子プロセス終了保証、検証用資産、Git検証、
開発からDraft PRまでの実走を証明せず、`executionAuthorized:false`を返す。
OS別の実行アダプターが完成するまで`run`の対応済み表示には使用しない。

実装予定の残りは、ネイティブのAgent起動・終了管理、テスト隔離、依存資産とGitの取扱い、
各実機での実装・独立レビュー・Draft PRの確認。公開済みAlphaやLinux受入記録をMac／Windows合格へ転用しない。

## OS名で拒否しないHost実行経路

OS情報は診断用であり、`executionEligible:true`だけで隔離や実機受入を証明しない。
owner入力に`hostExecution`を明示すると、Agentと実テストの実行をそのHostへ委譲する。
未指定時の既存Linux実行方式は維持する。Mac／Windowsで無隔離実行へ自動fallbackするものではない。

```json
{
  "hostExecution": {
    "protocol": "asc-host-execution/v1",
    "command": ["<Hostの実行ファイル絶対パス>", "<必要ならHost所有スクリプトの絶対パス>"]
  }
}
```

この設定はownerが管理するrepo外の入力に置く。候補repo・Gitメタデータ・同時実行Issueの
作業領域内のコマンドは指定できない。GoalのUnitから別Hostへ切替できない。
HostにはPATH・解決済み一時領域とWindowsの必須システム値を渡し、認証情報・SSH socket・NODE_OPTIONS等を
環境変数から丸ごと継承しない。認証とsandboxは明示選択したHost自身が管理する。

HostはstdinのJSON `{schema,id,operation,payload}` に対し、同じschema/id/operationと
`result`を含むJSONをstdoutへ返す。診断ログはstderrへ出す。
`agent`のpayloadはworkspace・logs・prompt・model・executable・writable・timeout等、
結果はcontext・answer・seconds・usage。実装とレビューには別Contextを使う。
`verify`のpayloadはsnapshot workspace・target・argv・timeout・contract・base64 commit。
結果は実コマンドの整数exitと文字列stdout/stderr。要求された依存資産・Git表示・資源制限を
Hostが提供できない場合は非0終了し、省略して成功を返してはならない。

Hostは信頼された実行主体であり、candidateやモデルが返した自己申告を実検証として転送してはならない。
Host自身が操作権限、ネットワーク・秘密情報の境界、子プロセス・中断時の終了を管理する。
ASCは輸送のtimeout・出力量、要求応答の対応、対象commit・変更範囲、独立レビューと提出整合性を検証する。
輸送プロセスの終了だけで全子孫の終了を保証したとは扱わない。

Linuxでは代替Hostを用いたプロトコル試験で実Node検証と独立Contextの制御を確認。
モデル・リモートPRはテスト用代替であり、Mac／Windows実機の開発完走や同等隔離の受入ではない。
同梱の `bin/asc-codex-host.mjs` はCodex自身のsandboxへ委譲する。公開済みAlphaタグは変更していない。


### 同梱Codex Hostの明示選択

パッケージを作業repo外へインストールし、owner管理のJSONを用意する。

```json
{"executable":"<codex.exeまたはnpm bin/codex.jsの絶対パス>","codexHome":"<認証済みCodex homeの絶対パス>"}
```

`hostExecution.command`には `["<Node絶対パス>","<パッケージ>/bin/asc-codex-host.mjs","--config","<owner JSON絶対パス>"]` を指定する。
Mac/Windows/LinuxともOS名で拒否せず、実際のCodex sandboxのファイル・通信診断が成立した場合に実行する。
VM・WSL2・systemdはこの経路の必須条件ではない。未対応sandboxや診断失敗時に無隔離で実行しない。
モデル通信の認証はHostのCodex homeで扱い、toolへ認証情報を渡さない。

この経路の終了管理はCodex Hostへ委譲し、ASC独自のcgroupによる子孫プロセス終了保証は提供しない。
明示的なCPU・メモリ・ファイルサイズ制限とGit検証環境は未対応のため拒否する。依存資産はmountではなく、ownerがdigestで固定した `verificationAssets` を呼出し専用領域へコピーして提供する。元の資産は渡さず、コピーはsandbox内で読み取り専用にする。内部を指す依存物の相対symlinkは保持し、領域外リンク・追跡ソースの上書き・pinの変化は拒否する。`/runtime/` で始まる明示argvはコピー先のruntimeへ対応付ける。install hookや通信による依存追加は実行しない。
時間上限は適用する。従来Linux backendは別経路として保持する。
Mac/Windows実機でのモデルE2Eは、OS間のプロトコルCIやLinux診断だけでは合格と扱わない。

### 0.5.0-alpha.1修正

MacのNode起動に必要な `/System/Library/OpenSSL` の読取りを診断・Agent実行で共通化した。秘密情報や通信の許可は増やさない。repo容量の一律拒否を除去したが、Mac実機の再確認と大規模実案件の完走は別途必要。


## 明示予算だけを適用する

Agent時間・検証時間・CPU時間・生成ファイル容量・修正回数は、未指定なら上限を設けない。必要な場合だけ `budget.agentTimeoutMilliseconds`、`contract.verificationLimits.timeoutMilliseconds` / `cpuSeconds` / `fileBytes`、`maxRepairs` を指定する。`budget.maxElapsedSeconds` と `maxAgentCalls` も明示指定した場合だけ適用する。時間予算の残りは各Agent・検証に引き継ぐ。CI待機の期限は別の `delivery.ciTimeoutMilliseconds`。

ミリ秒指定はNodeタイマーが扱える正の整数（最大2147483647）。未指定はこの最大値の代入ではなく、タイマー自体を設定しない。`maxRepairs: 0` は修正再試行なし。実行環境自身の資源上限、通信処理・起動診断・終了確認の期限、プロトコル出力バッファの保護は別である。明示選択した `browser-cgroup-v1` のメモリ・プロセス数制限も維持する。権限・変更範囲・独立レビュー・対象commitの一致は予算の有無で解除しない。

修正の回数上限が未指定でも、同一実行中に、同じbase・契約・差分の拒否済み候補へ戻った場合は `repair-stalled` を記録する。レビューの循環は別Contextで元契約に照らして再評価し、blockerが残れば往復を停止する。検証失敗の循環は停止する。commit IDや指摘の文言だけを変えても回避しない。候補と未解決事項を保持し、Deliveryは行わない。異なる内容へ進む修正は回数だけでは止めない。この検出は内容の循環を扱い、無限に異なる内容を生成する意味的な停滞を完全に判定するものではない。Reviewerには解決済み指摘の再提示の根拠を求め、Hostも進展を評価する。

実装Agentの識別可能な期限切れ・Context枯渇では、進展した許可範囲内の途中成果を新Agentへ自動引継ぎする。詳細と保証範囲は[Goal実行](GOAL_EXECUTION.md#中断後の実行中引継ぎ)を参照。成果が変わらない再試行、全体予算の延長、権限エラーの回避は行わない。


Host起動時にはControllerが解決した一時ディレクトリを `TMPDIR`・`TEMP`・`TMP` として渡す。開発者の環境全体や認証情報は引き継がない。macOSで `TMPDIR` を失って `/tmp` へ切り替わると、sandboxの暗黙の許可範囲と診断対象が重なり得るため、この経路でも単独診断と同じ一時領域を維持する。診断の不合格を無視しない。

Codex sandboxはmacOSで`':root'='deny'`を指定しても`/tmp`と`/var/tmp`への書込みを許す。`TMPDIR`のないController（launchdや`env -i`からの起動など）は一時ファイルを`/tmp`に置くため、AgentがstdinのファイルやGitの出力を書き換え得る（#1695）。このため、Agent・検証・単独診断の共通設定で、macOSでは`/tmp`・`/private/tmp`・`/var/tmp`・`/private/var/tmp`を明示的に`deny`にする（#1701）。Agent専用の一時領域と作業領域は、より具体的な許可として引き続き書ける。Agentや検証のコマンドは、`/tmp`を直接使わず、渡された`TMPDIR`を使う。直接書くと失敗する。macOS（Codex 0.169.0）のsandbox内で、引数なしの`mktemp`と`mktemp -t`は、渡された`TMPDIR`ではなく利用者用の一時ディレクトリ（`/var/folders/…/T`）に作ろうとして`Operation not permitted`で失敗した（#1697より前の版でも同じ）。`mktemp "$TMPDIR/name.XXXXXX"`のように場所を指定する。

macOSでこの`deny`が効くのはCodex 0.156.0以降である。0.153.4・0.154.0・0.155.1は`deny`を無視して書込みを許すことを実測した（それより前の版は未確認）。古い版では下の診断が止めるため、無隔離では実行しないが、Agentは起動できない。Codexを0.156.0以降に更新する。Linux（Docker DesktopのDebian container、非root、seccompとAppArmorを外した状態、Codex 0.169.0）では、sandboxの`/tmp`・`/var/tmp`・`/dev/shm`がsandbox専用になり、Controllerのファイルには届かないことを実測した。本番の経路（`runServiceProcess`、つまり`systemd-run --user`）では、preflightで、logs・Controllerの一時ディレクトリ・`/tmp`・`/var/tmp`の見張り用ファイルに届かないことを確かめた（`/dev/shm`は調べていない）。こちらはsystemdをPID 1として動かす特権containerで、Debian・Codex 0.169.0を使い、`TMPDIR`が未設定・`/tmp/ctl`・`/var/tmp`の各場合を確かめた（#1709）。AppArmorでunprivileged user namespaceを制限するUbuntu 24.04などの実hostで同じになるかは未確認である（実hostを使えないため）。そのためLinuxには`deny`を足さない。Windowsは実機で未確認である。

Agentの起動前の隔離診断は、logsに加えて、Controllerの一時ディレクトリと（Windows以外では）`/tmp`・`/var/tmp`に置いた見張り用ファイルを読めず、書き換えられないことを確かめる。重複を省くのは、正準pathが等しい場合だけである（`TMPDIR`が`/tmp`の下の別ディレクトリでも、`/tmp`自体を調べる）。どれかに届けば`Isolation not established`で停止する。Codexの版が変わって上の拒否が効かなくなっても、無隔離では実行しない。sandboxが見張り用ファイルに届いた場合、停止のmessageにその場所を示す。macOSで共有の一時領域に届いた場合は、Codex 0.156.0より前の版が拒否を無視することも示す。この停止は設定では回避できない。Codexの版を確かめ、0.156.0以降でも止まるなら、`preflight.json`の`targets`と結果を添えてIssueで報告する。見張り用ファイルを置けない場合（`/var/tmp`はあるが書けないcontainerなど）も、置けなかった場所を示して停止する。この場合は`preflight.json`を作る前に止まり、原因はCodexの版によらない。この検査は省略しない（#1709）。`/tmp`または`/var/tmp`があるのに書けない環境では、Controllerを実行する利用者が書ける共有一時領域（`chmod 1777`）にするか、その環境では作らない（存在しなければ調べない）。それでも止まる場合は、停止のmessageを添えて報告する。利用者が自分で用意したHostのsandboxは対象外である。

sandbox内で切り離して起動されたプロセスの扱い（#1703）：
- 同梱Codex Hostは、`codex sandbox`（Agentの診断と検証）と`codex exec`（Agent）を、Windows以外では新しいprocess groupの先頭として起動する。直接の子の終了・失敗・期限切れ・出力上限のどの場合も、そのgroupにSIGKILLを1回だけ送り、groupが空になったことを確かめてから結果を返す。送った後はsignal 0で確かめるだけで、同じgroupへsignalを送り直さない（groupの番号が再利用されても、無関係のプロセスに届かない）。終了中でまだ刈り取られていないmemberがいると、macOSはSIGKILLの送信にEPERMを返すことがある。この場合も失敗にせず、groupが空になるのを待つ。期限切れと出力上限の場合は、直接の子が終わる前にgroupごと止める。この後始末には、groupが空になるまで最大2秒と、出力を読み終えるまで最大1秒かかり得るため、設定したdeadlineは後始末込みの厳密な上限ではない。
  - 空になったと確かめられない場合は、`ASC_HOST_CLEANUP_UNCONFIRMED`で失敗にする（元の失敗は`cause`に残す。元の失敗がなければ、SIGKILLの送信で起きたerrorを`cause`に入れる。送信のerrorは`signalError`にも残す）。同梱Hostはこの場合に異常終了するので、Controllerからは通常のHost実行の失敗に見え、provider容量の失敗には分類されない。
  - 子が入力を読まずに終了し、入力の書込みがEPIPE（またはECONNRESET、WindowsではEOF）で失敗した場合は、子の終了コードで判断する。0以外なら`ASC_PROVIDER_EXIT`（書込みのerrorは`cause`）、0でも空でない入力が届かなかったなら`Host input failed`とする。空の入力は何も失わないので、成功のままとする。空でない入力でEPIPEが起きた後、子が入力を閉じたまま2秒以内に終了しなければ、`Host input failed`として止める（期限切れが先なら、期限切れのerrorの`cause`に書込みのerrorを残す）。2秒の時点で子が終了していれば、pipeがまだ閉じていなくても（Windowsではcloseで判断する）、その終了コードで判断する。空の入力では、この上限を使わず、書込みが失敗しなかった場合と同じように子の終了を待つ。それ以外の書込みの失敗は、これまでどおりすぐに`Host input failed`とする（#1725）。
  - HostがSIGINT・SIGTERM・SIGHUPを受けた場合も、まだSIGKILLを送っていないgroupを先に止める。その後、同じsignalを自分へ送り直し、既定の動作で終わる。ただし、Hostが同じsignalに自分のlistener（`process.once`を含む）を持つ場合は送り直さない。この場合、終わるかどうかはHostのlistenerが決める（同梱しない場合のNodeの動作と同じ）。送り直すと同じsignalが2回届き、遅れて届いた分が、その後に始めた別の呼出しのgroupを止めてしまう（#1720）。判定のため、後始末のlistenerは常にHostのlistenerより先に動く。Hostが後から`prependListener`等で先頭に登録しても、signalが届く前に後始末のlistenerを先頭へ戻す。このため、`once`のlistenerや実行中に自分を外すlistenerも数えられる。戻すのは、Hostのlistenerが前にあるときだけで、1つのsignalにつき1 tickに1回までとする。戻す操作で起きた`newListener`・`removeListener`には、同じmoduleを複数読み込んだ場合のどのcopyも反応しないので、それらに反応してlistenerを足すHostでも、並べ替えが繰り返されることはない。ただし、その`removeListener`のlistenerの中でHostが先頭に足したlistenerは、後始末のlistenerより前に残る。そのlistenerが`once`なら数えられないため送り直しが起き、Hostの後始末の途中でも既定の動作で終わる。同梱Hostはsignalのlistenerを持たないので、この場合に当たらない。
- 実測（Codex 0.169.0、モデル呼出しなし、`codex sandbox`の中で起動したものが3秒後に作業領域へ書く）
  - macOS：変更前は3種類とも生き残って書き込んだ。変更後は、shellのbackground job（`cmd &`）と`nohup`は止まり、書き込まなかった。`setsid`でgroupを出たもの（Nodeの`detached:true`など）は生き残り、書き込んだ。
  - Linux（Debianのcontainer）：変更前から3種類とも、sandboxの終了とともに止まった。
  - Windows：未確認（実機がないため）。Windowsではprocess groupを使わず、これまでどおり直接の子だけを止める。ただし期限切れと出力上限のときは、Windowsでも出力を最大1秒待ってから返す。
- 止められないもの
  - `setsid`や`setpgid`でgroupを出たもの（daemon化、Nodeの`detached:true`、job controlを有効にしたshellのjob）。macOSでは、自分で終わるまでCPUとmemoryを使い続け得る。他のプロセスのenvはmacOSでは読めないため（実測）、印で探して止める方法は取れない。
  - Host自身がSIGKILLや異常終了で止まった場合。後始末は動かない。Controllerは期限切れのとき、同期の検証ではHostへSIGKILLを送るので、後始末は動かない。非同期のAgentではSIGTERMを送るので、Hostは先にgroupを止めてから終わる。
  - `codex exec`のtoolがgroupを出るかは未確認。モデルを呼ばないと測れないため。
- groupが空になったことは、「groupに残っていない」ことだけを示す。「子孫が残っていない」ことは示さない。
- 残ったプロセスにも同じsandboxの制限がかかる。Controllerの一時ファイルには届かない（EPERMを実測）。書けるのは、そのAgentに許可された作業領域とAgent専用の一時領域だけである。通信できないのは設定（`network.enabled=false`）からの推論で、残ったプロセスでは実測していない。
- Controllerは、Agentの終了後に作業領域を2段階で読む。
  1. `checkOutput`：全ファイルを走査し、許可外のpathや、読取り専用ファイルの変更がないことを確かめる。
  2. `commitCandidate`：許可されたpathだけを読み、commitする。
  - どちらも`readSnapshotFile`で読み、symlinkとhardlinkを拒否する。Linux以外（macOSなど）では、読む前後で同一性（dev・ino・mode・size・mtime・ctime）が変わると止まる。
  - `checkOutput`の後、`commitCandidate`が読むまでの間に許可されたpathへ書き込まれた内容は、そのままcandidateになる。その内容がそのまま検証とレビューの対象になるので、対象はずれない。同じ間に許可外のpathへ書き込まれても、commitには入らない。同じ間に許可されたpathがsymlink・hardlink・ディレクトリに替えられた場合は、`readSnapshotFile`が拒否し、candidateにならずに止まる（コードからの推論）。
- 検証はcommitのsnapshotで、レビューはcommitから書き出した新しい領域で行う。修復と中断からの再開は、新しい作業領域で行う（中断時に保存した`checkpoint`の内容を使う）。このため、残ったプロセスが作業領域を書き換えても、検証とレビューには届かない。これは`runWorkflow`を通したtestで確かめている。なお、中断時のerrorが示す`interruptedCandidate.workspace`は、まだ書き込まれ得る作業領域なので、確かめるときは`checkpoint`を使う。
- Linuxの従来backendは、呼出しごとのcgroupで止める。

Hostの検証起動・通信・応答形式の失敗はコードのテスト失敗とは区別し、`verification-unavailable` に理由とstderr末尾をローカル記録して停止する。実装を変えても直らない環境障害で修復Agentを繰り返し起動しない。診断には利用環境のpath等が含まれ得るため、外部共有時は必要な箇所を匿名化する。


検証snapshot内のGit管理済み `.codex`・`.agents` は削除しない。同梱Codex Hostの検証専用経路は、Codex自身を候補外の新規runtimeから起動し、実検証コマンドだけをsnapshot内で実行する。これにより設定資料を検証対象に残しながら、候補のCodex設定をHost起動設定として扱わない。Agent実装・レビュー用snapshotの制御ディレクトリ拒否と、検証のGit metadata・alias拒否は維持する。依存資産は上記のコピー方式を用いる。

## Git未管理のプロジェクトで開始する

`start <project-directory>`と`project-assets <project-directory> --apply`は、Git未初期化の既存フォルダーにも使えます。ASC本体のGit cloneや、ASC資産をGitへ追加することは不要です。CLIは勝手にGit初期化・commitを行わず、現在のHostで実装・ビルド・テストを行えます。配布資産の適用は一時的なGitメタデータでpatchを適用するため、Gitコマンド自体は必要ですが、利用者フォルダーに`.git`は作りません。

Git未管理の`start`は`gitManaged:false`・`head:null`・`execution:current-host-directory`を返します。元要求と実際の変更を別Contextでレビューし、検証結果を記録してください。Git履歴による差分・対象commitの保証を提供したとは扱いません。`worktree-verify`、worktree作成、PR提出はGit管理が必要です。必要になった段階で許可されたGit初期化と専用worktreeへの移行を行ってください。

既にGit管理されているrepoの通常rootやサブディレクトリを非Git扱いしてworktree要件を迂回することはできません。破損した`.git`も非Gitへfallbackしません。既存の配布資産・利用者固有ルールの上書き防止は同じです。


### 共有資産と環境ごとの実行入口

`project-assets --apply` は相対参照のSkill・案内・資料、`.agent-skill-chain/bin/asc.mjs`、`runtime.json`（使用版）、および実行可能な本体一式を`managed-runtime/`へ配置する。本体もGitで共有するため、clone・新規worktreeでもその版を利用でき、導入者の絶対パスや別インストールは不要。

標準入口は同梱の`.agent-skill-chain/managed-runtime/`を優先して版を照合する。初回配置用の`node_modules`はGit共有対象ではなく、配置後の実行にも不要。旧配置との互換のため、同梱のpackage.jsonが見つからない場合はローカルnpmパッケージを探索する。`ASC_CLI`は任意の外部prefixを明示選択する場合だけ使用し、設定時は同梱版より優先される。標準利用のために設定する必要はない。外部prefixを使用する場合も、環境設定を共有Skillに書き込まない。

例: `node .agent-skill-chain/bin/asc.mjs start /path/to/project`。現在の作業ディレクトリとASC設置先が違う場合は入口のパスを指定する。CLIへ渡す対象ディレクトリは明示する。指定版が未導入・不一致の場合は実行せず案内し、自動ダウンロードやPATH上の別版への切替はしない。バージョン一致は配布元の真正性の証明ではないため、インストール元は利用者が信頼した配布物を使う。

既存の絶対パス型資産は、導入先で更新CLIの `project-assets <directory> --apply` を一度実行すれば、未編集資産だけが移行される。利用者が編集した資産は従来どおり競合として保持し、上書きしない。移行後は同梱本体を含む共有資産が揃っていれば、他環境でASCの再導入・共有資産の再生成は不要。Node等の実行環境は別途必要。

v0.4で開始した作業中worktreeは、明示的に移行するまで既存のv0.4入口を使い続けられる。v0.5導入のためにglobal PATHや旧インストールを上書きしない。これはv0.5が失敗時にv0.4へ自動fallbackするという意味ではない。

### 利用側のCodeRabbitレビューから配布物を除外する

同梱配布物をGitで共有し、利用側ではその内容を直接修正しない場合は、repoルートの既存`.coderabbit.yaml`の`reviews.path_filters`へ次の除外を追加できる。設定全体を置き換えず、既存のレビュー条件を保持する。

```yaml
reviews:
  path_filters:
    - "!.agent-skill-chain/managed-runtime/**"
    - "!.agent-skill-chain/v05/**"
```

これは標準配置の本体と配布資料だけを対象にした任意設定である。別の配置を使う場合は実際のpathへ合わせ、利用者所有の規約・アプリ・テストまで除外しない。登録Skillなども除外する場合は、その配置と所有者を確認して個別に指定する。配布元での検証・レビュー、更新時の版と導入元の確認は引き続き行う。ASCは利用側のCodeRabbit設定を自動変更しない。構文と適用条件は[CodeRabbit公式設定リファレンス](https://docs.coderabbit.ai/reference/configuration#reviews-path-filters)を参照する。

### Gitを使わない作業・複数repo

Git管理予定がないプロジェクトも、要求・変更内容・実テスト・独立レビューに基づき完了できる。Git初期化やPRは必須ではない。commit拘束やPR提出は、Gitで提出する場合の追加条件である。

Git未管理の親ディレクトリへASCを置き、配下の複数repoで共用できる。資産導入は指定した親だけを変更し、子repoを自動初期化・変更・commitしない。進行役は共通ルールと対象repoの固有ルールを読み、許可範囲・検証結果・Gitのbase/HEADをrepoごとに区別する。Git管理済みrepoでの実装には各repoの専用worktreeを使い、repo横断の要求には統合検証も行う。非Gitファイルも許可範囲内の検証対象にできるが、Git差分に含まれているとは記録しない。この案内は複数repoを単一トランザクションとして自動提出する機能を意味しない。

### Hostが作る読取り専用のnull mask

Linux Hostのsandboxが保護目的で作る読取り専用`/dev/null` mountをGitが未追跡ファイルと報告する場合、`worktree-verify`は既定では`ASC_HOST_MASK_APPROVAL_REQUIRED`で拒否する。ソース修復や同じ入力の再実行では解消しない。例外が必要なら、ownerがrepo外の検証契約に`hostMaskedPaths`の完全一致相対path配列を明示する。例は`"hostMaskedPaths":[".claude/settings.json"]`。ファイル名やHost名だけで自動許可せず、実装Agentが自己承認して追加してはいけない。この指定はmountで隠された元のファイル内容を検証しないことへの許可であり、その内容の安全性を証明しない。

指定は除外の許可であってmountの存在要求ではない。指定先が実際の読取り専用null device mountで、`allowedPaths`と重ならない場合だけ除外する。通常環境で対象が存在しない場合も同じ契約を使える。通常ファイル・symlink・書込み可能mountを除外しない。検証中のmount変更、tracked差分、新しい未追跡成果は引き続き拒否する。結果の`hostMaskedPaths`で対象を報告する。他OSでこの指定を流用せず、必要なHost境界を確認する。


### ASCを読む契機を利用先へ採用する（任意）

Skill登録は発見のためのmetadata配置であり、本文を読むことや手順を適用することの保証ではない。#1814の測定（隔離した利用先、Claude Code、Read系のtoolだけ）では、登録だけの状態に比べ、CLAUDE.mdに文例を置くと、該当する依頼のSkill本文の読込みと手順の適用が増え、該当しない依頼への過剰な読込みは増えなかった。#1820の測定（書込みのtoolがある環境、sonnet）では、コードが無く、CLAUDE.mdが案内文だけの画面の依頼のフォルダで、変更を伴う依頼を明記する前の文例では本文が0/12しか読まれず、次の文例とascのdescriptionでは12/12になった。アプリのrepoでは読込みに差は出ず、該当しない依頼への過剰な読込みも増えなかった。入力トークンは、画面の依頼のフォルダで（最初の3ターン）約77%増えた。ASCを読む費用で、読込みの改善に対応する。アプリのrepoの依頼でも約15%増えたが、こちらは品質の改善（手順の適用の差は偶然の範囲）に結び付けられず、原因も未解明である（測定の記録は配布物に含めない）。SessionStartのhookで同じ文を注入する方式は採用していない。

Claude Code（`--register-claude-skill`で登録した利用先）では、`project-assets`の差分表示が、この文例をCLAUDE.mdの末尾へ区切り付きの塊（`<!-- asc:read-trigger v1 -->`〜`<!-- /asc:read-trigger -->`）で追記する案を`readTrigger`として示す（`default`は推奨する選択肢の名前で、それだけでは何も適用しない。`options`の各項目に対象path、作成か追記か、現在のfileのsha256（無ければ`absent`）、追記する塊のsha256（`blockSha256`）、unified diff）。所有者が差分を確認し、`--apply --adopt-read-trigger claude-md@<beforeSha256>:<blockSha256>`（表示された値）を指定した場合だけ追記する。表示の後にCLAUDE.mdが変わった場合や、適用に使うASCの版で追記する文が変わった場合は全体を停止する。既存のbyteは変更・並べ替えしない（追記の結果はbyte単位で作り、改行がCRLFのfileには塊もCRLFで追記する）。採用は配布記録（`distribution.json`の`readTrigger.adopted`）に残り、以後は提案しない。塊を後で消しても再追加しない。CLAUDE.mdに既に塊がある場合、CLAUDE.mdの記述がAGENTS.mdの参照だけで正本を判別できない場合、CLAUDE.mdがsymlink・hardlink・大きすぎる等で安全に読めない場合、UTF-8でない（NULやUTF-16の印を含む）場合、改行がCRLFとLFの混在の場合、大文字小文字だけが違う名前のfile（`claude.md`等）がある場合は追記を提案せず、`readTrigger.manual`に文例と理由を示す（共有規約を一方から参照している場合は正本だけへ手で追記する）。Codex（AGENTS.md）は測定していないため、従来どおり所有者が文例を確認して手で採用する。`uninstall`は採用した塊を所有者のfileの一部として残し、`retained`に示す。

```text
このプロジェクトでASCを使う。実装・修正・画面やファイルの新規作成など変更を伴う依頼（依頼の中身がBRIEF.md等のfileにある場合を含む）と、開発の開始・再開・PR提出・許可されたmergeと後片付けでは、fileを探す・読む前に.agent-skill-chain/skills/asc/SKILL.mdを読み、依頼に必要なreferenceだけを参照する。変更のレビュー・指摘の是正、調査、見積、検証の高速化などの依頼は、.agent-skill-chain/skills/README.mdの目的別一覧から該当するSkillを選んで読む。本文が欠落していれば導入状態を確認する。対象・規約・版が変わった場合は影響する箇所を読み直す。通常の質問・翻訳等には開発工程を追加しない。Skillの読取りから外部操作の許可を推定しない。
```

新規導入は配布・登録後に正本への到達を確認する。既存導入では既存文書の参照先と旧登録を照合し、利用者の記述を保持した差分として採用する。配布版更新時は採用済みの文例まで自動変更されない（文例が更新されても、採用済みの塊は書き換えず、再提案もしない）。

新しいHostセッションで、(1) Skillが発見される、(2)入口から正本本文・必要referenceを実際に読む、(3)依頼に該当する手順を適用する、を別々に確認する。例えばmerge前ならCI未完了を合格にしないこと、後片付けなら未保存の成果を削除しないことを使い捨てfixtureで観測する。翻訳等の非開発依頼への過剰適用も確認する。回答の「Skillを使った」だけを証拠にせず、tool記録と実際の成果を照合する。未測定Hostや版で自動適用を保証しない。

Claude Codeは、Skillの一覧に予算を設け、超えると使用回数の少ないSkillから説明文を省いて名前だけにする。2.1.323の予算は、1M Contextのモデルで30,000文字、200k Contextのモデルで8,000文字だった。200k Contextのモデル（haiku・sonnetで観測）では、ASCの入口のdescriptionを短くする前は、ASCの入口と同梱Skillだけで予算を超え、ASCの入口16件のうち11件が名前だけになった。短くした後はASCの説明文が残ることを確かめた。ただしClaude Codeの同梱Skillの構成によっては、短くした後でも予算をわずかに超えて警告が出て、同梱Skillの説明文が省かれることがある。個人用Skillや同梱Skillがさらに増えると、ASCの説明文も省かれうる。1M Contextでは、どのSkillも使用回数0のとき個人用Skillがprojectに登録したSkillより先に説明文を残したため、個人用Skillが多い環境では未使用のASCの入口が名前だけになりうる。名前だけになった状態で、開始・再開・レビューの依頼が別のSkillへ流れることを、隔離した評価環境で観測した（ASCをpluginとして読み込んだ構成）。超過は`claude --debug`のログの`Skill listing over budget`で確かめる。`/context`のSkills行（予算付近の値）は目安で、超過が小さいと見分けられない。Skillごとの行は、説明文が省かれたかどうかと一致しない場合がある。利用者は設定で次を選べる：`skillListingBudgetFraction`（例：`0.02`）で予算を上げる（毎回のContextが増える）、使わない個人用・projectのSkillを`skillOverrides`で`"name-only"`にする（pluginのSkillには効かない）。2.1.323の1M Contextでは、どちらでも一覧の説明文が残ることを確かめた（200k Contextでは予算の変更だけ）。選択・手順適用の改善は測っていない。ASCはこれらの設定を変更しない。Codexの一覧は別の仕様である（公式資料・sourceでの確認で、実機では未測定）：既定でContextの2%、repo登録のSkillを個人用より先に残し、`skills.max_context_tokens`で変更する。Claude Codeの設定をCodexへ流用しない。

### 明示依頼専用の協議手順（Codexへの任意導入）

複数モデル協議は通常の全Skill登録から除外している。必要な利用者だけが、同梱packageの `v05/optional-skills/model-deliberation/` 全体を、利用先の `.agents/skills/model-deliberation/` へ変更内容を確認して採用する。既存同名directoryがあれば上書きせず、本文とmetadataを照合する。`agents/openai.yaml` の `policy.allow_implicit_invocation: false` も含めて保持する。本文だけをコピーした登録は提供対象外である。

Codexでは新しいsessionで `$model-deliberation` を明示選択する。自然文の協議依頼だけで起動しない場合は、この明示選択を行う。通常の設計依頼では自動選択しない設定であり、ファイルを直接指定する読取りまで権限機構として禁止するものではない。本文でも明示協議依頼を確認し、Agent起動を制限する。使用するCodex版で明示選択と非選択を実測してから採用する。[公式Skill設定](https://developers.openai.com/codex/skills/)を確認する。

この任意directoryは `project-assets --register-skill` の登録対象ではなく、managed-runtime内の配布原本である。採用後の任意登録もproject-assetsの自動更新対象ではない。更新時は元の配布原本と採用先を比較し、policyを落とさない。Claude Codeや他Hostの登録への変換は本提供方法では扱わない。未確認のHostで明示限定を保証したとはしない。

## compaction後に現在地を差し込む（#1755）

進行役のContextは、sessionを終わらせずにHostの自動compactionで更新する（規則は`skills/asc/references/coordination.md`の「Contextの更新と引継ぎ」）。`resume-context --hook`をHostの`SessionStart` hookに登録すると、compactionと`/clear`の直後に、repositoryのworktree・branch・HEAD・未commit件数と、branch名から推定したIssue番号が短い文で差し込まれる。gitの読取りだけを行い（`--no-optional-locks`）、ネットワーク・Issue・PRは読まず、書込み・session切替えはしない。hookの入力の読取り（2秒まで）を含めて全体を約10秒で打ち切り、読めなかった部分は未確認と書く。ASCが起動した後の失敗では終了コード0で一文を返し、sessionを止めない。未commit件数はsystem・globalのGit設定（`core.excludesFile`等）を読まずに数えるため、利用者の`git status`より多く出ることがある。ASCの導入が壊れて起動できない場合（版の不一致など）は終了コード1になり、差し込みは欠ける。登録は任意で、`project-assets`は利用者のHost設定を書き換えない。登録前に`node .agent-skill-chain/bin/asc.mjs resume-context "$PWD"`で表示を確かめられる。

Claude Code（`.claude/settings.json`、個人だけなら`.claude/settings.local.json`）:

```json
{"hooks":{"SessionStart":[{"matcher":"compact|clear","hooks":[{"type":"command","command":"node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" resume-context --hook","timeout":30}]}]}}
```

既存の`hooks`がある場合は`SessionStart`の配列へ追加し、他の設定を消さない。

Codex（trustしたprojectの`.codex/hooks.json`）:

```json
{"hooks":{"SessionStart":[{"matcher":"^(compact|clear)$","hooks":[{"type":"command","command":"node \"$(git rev-parse --show-toplevel)/.agent-skill-chain/bin/asc.mjs\" resume-context --hook","timeout":30}]}]}}
```

設定例は、Git管理下のprojectで、`.agent-skill-chain/`をcommitしていて各worktreeにもあること（[標準の導入先](#標準の導入先asc_cliは不要)）と、POSIX shell（macOS・Linux）を前提にする。Windowsでは未確認。

Codexは、trustしていないprojectの設定と、`/hooks`でreviewしてtrustしていないhookを読まない。登録後に一度`codex`を起動し、`/hooks`で内容を確かめてtrustする。trustを飛ばすflagで代用しない。

確かめた範囲（2026-11-21、macOS）:

| Host | 確かめたこと | 未確認 |
|---|---|---|
| Claude Code 2.1.325 | matcher `compact\|clear`で、`claude -p "/compact"`の後にhookが発火し、進行役が差し込まれた文からworktree・branch・未commit件数・Issue番号を答えた。`CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000`と`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=15`で起こした自動compaction（`PreCompact`のtrigger auto）の後にも`SessionStart`のsource compactで発火し、同じsessionのまま作業が続いた。`/clear`のsource clearでの発火と、session IDが変わることも確かめた | Windows |
| Codex CLI 0.169.0 | trustしていないprojectではhookが読まれない（答えはNONE）。`-c model_auto_compact_token_limit=30000`で起こした自動compaction（session記録の`compacted`）の後も同じsessionが続き、`codex exec resume`後の進行役は`git worktree list`・`git status`で現在地を確かめて、Issue・worktree・branch・未commit件数・次の手順を答えた | trust後のhookの発火（ownerのtrust操作待ち）、Windows |

閾値を下げると、Contextが大きくなる前に要約へ置き換わる。所要時間への効果は未測定のため既定にはせず、利用者が選ぶ場合だけ設定する。

| Host | 既定 | 下げる設定 |
|---|---|---|
| Claude Code | 1M windowのモデルで約967K token（公式のmodel-config） | `/autocompact <token数>`（100K以上）、設定`autoCompactWindow`、環境変数`CLAUDE_CODE_AUTO_COMPACT_WINDOW`、割合の`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` |
| Codex CLI | モデルの既定（`gpt-6.1-sol`はcontext window 500,000、実際の閾値は未確認） | `config.toml`の`model_auto_compact_token_limit`（`-c model_auto_compact_token_limit=<token数>`でも指定できる） |

`/clear`（Claude Code）・`/new`（Codex）は、無関係な作業へ移る区切りで利用者に勧めるだけにする。量の確認は、Claude Codeの`/context`・status line、Codexの`/status`・status lineで行う。

## merge前後の確認をhookで確実にする（任意・Claude Code、#1982）

`merge-guard --hook`をClaude Codeの`PreToolUse`と`PostToolUse`（matcher `Bash`）に登録すると、merge前後の確認の一部を、モデルを呼ばずに機械で行う。モデルのturnは増えない。

- **merge前**：Bashの命令が`gh pr merge`なら、次をすべて満たす場合だけ通す。
  - `--match-head-commit`の値（40桁）が、PRの現在のHEADと一致する。
  - 未解決threadが0件である（`skills/asc/references/review.md`の照会を、全pageについて行う）。
- **止める場合**：次の場合は、理由を示して止める。
  - 上の条件を満たさない。
  - `gh`・ネットワークの失敗、時間切れ（約20秒）、読み切れないpageで確かめられない。
  - 対象のPRや付けたflagを、命令の文字から確かめられない。例：
    - 他の命令とつないだmerge（`&&`・`;`・`|`・`cd`の後）。
    - 環境変数を前に置いたmerge。
    - 他の命令を実行する命令（`env`・`bash -c`・`eval`・`xargs`・`find -exec`・`trap`・`node`等）を通したmerge。命令のどこかにmergeの文字があり、`sh`等へ渡す命令も止める。
    - 読むだけの命令（`grep`・`cat`・`echo`・`git`等）以外の命令の引数にmergeの文字があるもの。
    - `$VAR`・`$(...)`で書いたPR・HEAD・ghの命令名、`$(...)`の中のmerge。
    - `--admin`・`--auto`・`-d`（remote branchも消すため）、知らないflag。
    - `gh api`・`curl`でのmergeのAPI（`pulls/<N>/merge`・`mergePullRequest`・`enqueuePullRequest`等）と、fileから読むGraphQL。
    - mergeを含む`gh alias`。
- **merge後**：mergeされたことを`gh pr view`で確かめ、このrepositoryのworktreeとbranchに合わせた次の命令を、モデルへの文脈として渡す（[同期と整理](../skills/asc/references/post-merge.md)）。worktreeとbranchの命令は、同じrepositoryのPRで、local branchのcommitがすべてmergeされたPRのHEADに含まれる場合だけ示す。forkのPRや、含まれないcommitがあれば保持を促す。
  - マージ先の`fetch`と`merge --ff-only`。
  - 通常の`git worktree remove`。
  - `git branch -d`。
- **しないこと**：
  - merge・push・削除は実行しない。Hostのcommandごとの許可を迂回しないためである。
  - 許可（allow）は返さない。止めない命令の扱いは、Hostの権限設定のまま変わらない。
  - mergeでない命令では`gh`を呼ばない。
  - `gh`のエラー文は、token形式の文字列を伏せて300文字までだけ示す。

Claude Code（`.claude/settings.json`、個人だけなら`.claude/settings.local.json`）:

```json
{"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" merge-guard --hook","timeout":30}]}],"PostToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" merge-guard --hook","timeout":30}]}]}}
```

既存の`hooks`がある場合は各配列へ追加し、他の設定を消さない。`timeout`は、hookの内部の打切り（約20秒）より長くする。Claude Codeは、時間切れや終了コード1のhookを止めずに命令を通すためである。登録は任意で、`project-assets`は利用者のHost設定を書き換えない。

登録の前後に、命令を実行せずに確かめられる（登録した後は、Claude CodeのBashからではなく利用者の端末で実行する。Bashから実行すると、この命令自体が`node`を通したmergeとして止まる）：

```sh
printf '%s' '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"gh pr merge 1 --merge"},"cwd":"'"$PWD"'"}' | node .agent-skill-chain/bin/asc.mjs merge-guard --hook
```

限界：

- 守るのは日常の確認漏れで、安全の境界ではない。境界は、branch protectionとHostの権限設定のままである。
- 前の命令で定義したshell関数・別名、前の命令で書いたscriptの実行、`git`の別名（`git -c alias.x='!…'`）、mergeを含まない名前の`gh` aliasは見分けられない。
- `git push`でマージ先へ直接書き込む操作は対象外である（branch protectionと権限設定で防ぐ）。
- 取消しの定型行の検索は行わない。「常に許可」でのmergeかを、hookは知ることができないためである。
- 必須CIの成功は確かめない。GitHubのbranch protectionが強制する。
- hookが起動できない場合（ASCの版の不一致、merge-guardの無い古い`managed-runtime`、壊れた導入）は終了コード1になり、Claude Codeは命令を止めずに通す。登録の後とASCの更新の後に、上の確認の命令で止まることを確かめる。
- hookを登録しない場合と、Claude Code以外のHostでは、文書の手順どおりに確かめる。

## 独立レビュー・相談の別セッション

`host-session <claude|codex> <project-directory> --name <内容> --model <model> --prompt-file <file> --output-dir <new-directory>`で指定した対象を読む新規セッションを起動します。Git worktreeの場合、レビュー対象は指定worktreeとそのHEADです。Claude Codeは読取りを起動先に閉じるため指定worktreeから起動し、Codexは一覧上のcwdをrepository rootにして読取りを名前付きprofileで対象に限ります。結果保存後に`自動: <内容>`から`済: 自動: <内容>`へ改名します。Claude CodeとCodexの両方に対応し、非永続は`--ephemeral`で明示します。改名失敗でも本体の結果を保持します。権限制限・復旧・未対応版の扱いは[別セッションの手順](../skills/asc/references/host-session.md)を参照してください。
