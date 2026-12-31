# v0.5の実行手順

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

Codexでは `--register-skill --apply` が `.agents/skills/` と `.codex/hooks.json` の入口を登録する。HookはPreToolUse（Bash・apply_patch）、PostToolUse（apply_patch）、SessionStart、UserPromptSubmit、Stopを扱う。対応する `--no-edit-hook`・`--no-spec-hook`・`--no-resume-hook`・`--no-secret-guard-hook`・`--no-prompt-context-hook`・`--no-delegation-stop-hook` で個別に辞退できる。Codexでプロジェクトを信頼し、Hookの定義を確認・信頼してから使用する。ファイルの配置だけではHookは実行されない。 linked worktreeでは、Codexの版によってmain checkout側のプロジェクト設定からHookを読み込む。Codex 0.177.3でworktree側の定義だけでは `/hooks` に表示されず、main checkout側で認識されたことを確認した。利用中のCodexで `/hooks` の登録件数を確かめる。表示されない場合は、プロジェクトの所有者がworktree側で生成した `.codex/hooks.json` のASCの項目をmain checkoutの `.codex/hooks.json` へ登録する（既存のファイルがなければ同じ定義を置き、ある場合は既存の項目を保ったまま必要な項目だけを追記する）。Codexを開き直し、信頼画面で確認する。共有設定は他のworktreeにも適用されるため、ASCは自動更新しない。同じHookが複数回登録されないようにする。CodexのPreToolUseは確認要求を返せないので、ASCが確認を要求した操作は停止し、利用者自身の端末で確認済みの操作を実行するよう案内する。 操作の安全性を判定できない入力も同様に確認を求める。ASCが確認を求めた場合は、操作内容を確かめてから入力の短縮・分割などで再試行する。Hook自体が読み込まれない場合は `/hooks` で配置・信頼・有効状態を確認し、必要に応じて導入をやり直してセッションを開き直す。復帰中もCodexの承認設定・sandboxの規則に従う。Claude Codeの通知HookはCodexには登録しない。CodexのStopでは、止める条件に当たり得ない応答（止めた後の2回目、起票の語が無く、このrepositoryに`worktree-create`の記録も無い等）ではASCのCLIを起動しない。Hookの入力にtranscriptが無いHost（Codexの`transcript_path`がnull等）では、規則が届いたことを確かめられないので、merge・許可・委譲に触れる入力への規則の提示はsessionごとに1回とする（SessionStartのhookの入力の`source`が`compact`・`clear`の場合は、その後に再び示す。`gh pr merge`等の操作前の確認は従来どおり求める）。

上の登録例はCodex用。Claude Codeでは`--register-skill`を`--register-claude-skill`へ替える（Claude Codeでは`--apply`が、ASCを読む契機をCLAUDE.mdへ追記し、変更の直前に案内を示すhook（取り返しのつかない再帰削除の拒否・確認、外部を変える操作の確認も行う）を`.claude/settings.json`へ登録する。仕様書の編集の直後に`spec-check`を走らせるhookと、compaction・`/clear`の直後に現在地と委任の記録の手掛かりを差し込むhook（新しいsessionの開始時は委任の行だけ）も登録する。秘密らしい文字列を含む入力を送信前に止めるhookと、委任の記録が許可した起票を利用者に委ねて終える応答に一度だけ案内を出すhook（止めない）と、merge・許可や委譲に触れる入力に入口では短い文だけにしたASCの規則（許可の段階と範囲・サブエージェントのモデル選択）を1回添えるhook（止めない。file名・path・識別子の一部としてのmerge（`mergeTags`・`merge-utils.js`・`src/merge.ts`・`merge()`、code spanの直後に「の・が・は」や「を直して」等のコードを扱う語が続く呼出し（`` `merge(x)`を直して ``・`` `merge(a, b)`の戻り値 ``）等）は数えない。語か名前か迷う形（`mergeOK`・`mergePR`・`merge(squash)`・code spanの外の`merge(a, b)`・`` `merge(squash)`して ``・`` `merge(squash)`を実行して ``・`merge2件目`等）は数える。`ASC_PROMPT_CONTEXT=0`で個人だけ外す）も登録する。どれも先に差分表示で確かめられ、`--no-read-trigger`・`--no-edit-hook`・`--no-spec-hook`・`--no-resume-hook`・`--no-secret-guard-hook`・`--no-notify-hook`・`--no-delegation-stop-hook`・`--no-prompt-context-hook`で辞退できる。確認待ち・入力待ちをOSの通知で知らせるhookは既定では登録せず、`--notify-hook`を付けた`--apply`だけが登録する（opt-in）。[ASCを読む契機](#ascを読む契機claude-codeでは導入時に既定で追記)・[変更の直前の案内](#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)・[compaction後の現在地](#compaction後に現在地を差し込む)・[委任された起票を聞いて終える応答への案内](#委任された起票を聞いて終える応答に案内を出す)・[止まったことの通知](#止まったことを通知する)・[秘密の値の送信前の停止](#秘密の値を送らない読ませない)）。両Hostで共有する場合は両方指定できる。選択したHostは配布記録に保存され、以後の通常更新でも入口の追加・説明更新・廃止に追従する。

Git管理済みの対象では専用worktreeで実施する。Git未管理の対象や複数repoの親にも配置できる。`project-assets`は**実行可能なASC本体一式**を`.agent-skill-chain/managed-runtime/`へ配置する。`bin/`、`src/`、Skill・実行に必要な資料を含み、利用者側のビルドやASC用依存installは不要（Nodeは必要）。`.mjs`はそのまま実行する配布形式であり、利用者アプリのビルド・テスト用依存とは別である。

標準入口は同梱本体を優先して`runtime.json`の版と照合する。`ASC_CLI`は不要。既に設定されている場合はその明示指定が優先されるので、標準配置へ切り替えるときは現在のHostで解除する。ホームディレクトリへ設定を追加する必要はない。

Gitで共有する場合は、`managed-runtime/`を含む配布資産・Skill・資料・`bin/asc.mjs`・`runtime.json`・`distribution.json`をまとめてcommitする。これによりclone・新規worktreeでも同じ版が動く。導入用の一時prefixは共有対象に含めず、配置と起動確認後にその専用ディレクトリだけを削除できる。以前の手順で`.agent-skill-chain/node_modules/`を作成済みでも、他のpackageや利用者ファイルが同居している可能性があるため、一括削除やnpm uninstall・pruneは行わない。所有が不明ならそのまま保持する。

更新・版指定・切戻しも、目的のtarballを**新しい専用一時prefix**へ導入したCLIから`project-assets`の差分を確認し、`--apply`する。導入用prefixは再利用しない。現在のworktreeの同梱本体と版指定を一緒に更新するため、他の作業中worktreeは旧版のまま動く。利用者の編集と競合したら一括停止し、無断上書きしない。配布資産の変更をcommitして共有し、他のworktreeでは必要な時に通常のGit操作で取り込む。実行中プロセスのhot updateは行わない。

更新前に、配布資産と`distribution.json`の正常な状態をcommit（非Gitなら別の場所へバックアップ）する。`project-assets --apply`は複数ファイルを書き換える。検出できた適用・検証エラーでは、今回の変更内容と一致するファイルだけを更新前へ復元する。強制終了や復元中の書込み障害、同じ利用先での並行編集では部分更新が残る場合がある。失敗後は同梱CLIが起動できるとは限らない。更新前に保存したmanifestに列挙された資産と`distribution.json`だけを、現在の編集との差分を確認して復元し、取得済みtarballを導入したCLIから再試行する。壊れた更新後manifestを復元対象の正本にせず、`project/`・利用者成果物・無関係な未commit変更を一括restoreしない。Gitでは更新前commitから対象pathを指定して復元し、非Gitでは対応する保存済みファイルだけを戻す。

旧配布方式（v0.5.3以前）への切戻しは例外。旧CLIは同梱本体を残したまま配布記録から外すため、その後の新版導入が「記録外の既存ファイル」として停止し得る。旧版へ戻す前に配布資産をcommit（非Gitならバックアップ）する。再更新時は、その既知のcommitから**配布manifestに列挙された資産とdistribution.jsonだけ**を戻してから新版を適用する。現在の編集と差分を確認し、固有設定・利用者成果物を一括restoreしない。保存済みの配布状態がなければ既存本体を自動採用・削除せず個別に確認する。同梱方式同士の更新は通常手順で行える。

同梱方式同士の切戻しは、配布記録の資産数で通常手順が使えるかが決まる。各版は配布記録（`distribution.json`）に載せられる資産数の上限を持ち、資産を足す版で上限を上げてきた。新版が書いた記録の資産数（切戻し先の版だけが配る資産があれば、それも足した数）が切戻し先の版の上限以下なら、通常手順で戻せる。上限を超える場合は次のとおり。

- 記録に`assetLimit`（記録を書いた版の上限）を書く版は、記録の資産数が自分の上限を超えても、その`assetLimit`以下で、かつ固定の上限4096以下なら、切戻しとして読む。切戻し先の版を使っていた時点の`distribution.json`に`assetLimit`があれば、その版はこの読み方をする。読んだ記録のうち自分が配らない資産は、削除せず記録と共に保持し、計画の`retained`に示す（新版の配布から外れた未編集のHost入口を削除する点は、通常の更新と同じ）。`assetLimit`が無い・上限を超える記録や、値が正の整数でない記録は、壊れた記録として従来どおり拒む。切戻し先の版が配る資産のうち記録に無いものを足すと`assetLimit`を超える場合も、`Invalid asset inventory`と表示して止まり、何も変更しない。戻し方は次の`assetLimit`を書かない版と同じ。
- `assetLimit`を書かない版（それより前の版）は、自分の上限を超える記録で`Invalid asset inventory`と表示して止まり、何も変更しない。上限を上げた版より前の版へ戻す場合に起こり、1つ前の版へ戻すだけでも起こり得る。この場合は、切戻し先の版を使っていた時点に保存した配布状態へ戻す。Gitではそのcommitと現在の両方の`distribution.json`に列挙されたpathと`distribution.json`だけを対象にする。そのcommitの記録にあるpathは、現在の記録に無いもの（新版で退役した資産）も含めてその内容へ戻す。そのcommitの記録になく現在の記録にあるpath（新版で増えた資産）は、現在の記録のhashと一致する未編集のものだけを削除し、編集されたものは削除せず個別に確認する。非Gitでは、保存したファイルで同じ範囲を戻す。戻した後、切戻し先の版を導入したCLIで`project-assets`の差分を確認してから`--apply`する。保存した配布状態がなければ、記録を手で縮めたり資産を一括削除したりせず、新版のまま使うか、記録外の資産を個別に確認する。

どちらの場合も、利用者が編集した配布資産や、切戻し先の版が自分の生成物と確かめられないHost入口があれば、通常の更新と同じく競合として一括停止し、上書きしない。

導入CLI用の一時prefixの後始末と、プロジェクトからのASC撤去は別の操作である。新規作成した一時prefixだけを削除しても同梱本体は残り、通常起動は継続する。共有prefixへのnpm uninstallは後始末の手段にしない。既存の旧bootstrap資産は、所有と他packageへの影響を確認できなければ保持する。

ASC全体の撤去は[配布資産を撤去する](#配布資産を撤去する)の`uninstall`を使う。npm uninstallでは管理資産やHost入口は撤去されない。

任意の外部prefixを使う場合だけ`ASC_CLI`で明示する。外部prefixを上書きするとそれを参照する別worktreeへ影響するため、版別prefixを使う。旧配置互換のため、同梱package.jsonが見つからない場合はnode_modulesを探索する。snapshot ControllerのHost実行ツールは候補外で管理する別の信頼境界を維持する。

## 標準: 現在のAIとプロジェクトの開発環境

`asc-v05 start <project-directory>` で作業場所を確認し、現在のAIがその場所で通常の実装・ビルド・テストを行う。出力の`guidance`は、`--path`（無ければ実装全般）に当てはまるASCの案内の節の所在（`path`・見出しの一覧`sections`・合計の`bytes`）で、変更の前に読む節を示す（本文は含めない）。Claude Codeの中（Bashの環境に`CLAUDECODE=1`がある）で、edit-contextのhookが登録されていると設定fileで確かめられた場合だけ、`path`・`sections`・`bytes`の代わりに`delivery`と`ifNotDelivered`を示す：本文はASCの作業の中でコードをBashで読む操作か最初の変更の結果と一緒にedit-contextのhookが届けるので（Readツールで読んだ場合は最初の変更で届く）、先にfileを読まず、その結果に「ASCの案内」が付かなければ、その場で`ifNotDelivered`（`<fileの絶対path>#<見出し>、#<見出し>`。文章の規則があれば` / `で続ける）の節を読む。確かめる条件は、対象のdirectory（Git管理のrepoでは本体のcheckoutとworktreeの両方）ごとに、`.claude/settings.json`と`.claude/settings.local.json`のうち在るものがどれもJSONのobjectとして読め、どれも`disableAllHooks`を設定せず、どちらかが`project-assets`の登録と同じ判定でPreToolUseに`edit-context --hook`を登録し（matcherがEdit・Write・MultiEdit・Bashを含み、命令がASCのCLIをその名前で実際に起動するもの。`echo`等で名前に触れるだけの命令は数えない）、`project-assets`が書く既定の命令ならその起動先`.agent-skill-chain/bin/asc.mjs`が在ること。加えて、利用者の設定（`$CLAUDE_CONFIG_DIR`、無ければ`~/.claude`の`settings.json`）が`disableAllHooks`をtrueにせず、OSのmanaged設定のfile（macOSは`/Library/Application Support/ClaudeCode`、LinuxとWSLは`/etc/claude-code`、Windowsは`C:\Program Files\ClaudeCode`の`managed-settings.json`と`managed-settings.d/*.json`）が`disableAllHooks`も`allowManagedHooksOnly`（組織のhookだけを動かす）もtrueにしないこと。`--no-edit-hook`で導入した利用先、これらの設定fileが壊れている・読めない場合、判定に失敗した場合は、hookの無いHostと同じく`path`・`sections`・`bytes`を示す（実Hostで、hookの無い利用先に短い形を示すと、案内が届かず、モデルが`ifNotDelivered`も読まなかったため）。projectの設定が利用者の`disableAllHooks`を打ち消す場合も長い形にする（安全側）。server-managed設定、macOSの構成profile、Windowsのregistry、起動時の`--settings`・`--setting-sources`は読まない。`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`ではBashの環境から`CLAUDE_CONFIG_DIR`が除かれるため`~/.claude`を読む。大きさや、pathと見出しの一覧を並べて示すと、モデルがfileを読み、その直後にhookが同じ節をもう一度入れるためである（大きさを外した後も、計測の3回とも読んでいた）。文書のpathでは、人に読ませる文章の規則の節の所在も`writing`（`path`・`sections`・`bytes`）に示す（文書だけのpathでは`writing`だけで、`path`・`sections`・`bytes`は無い）。`ifNotDelivered`を示す場合は`writing`を出さず、その節は`ifNotDelivered`の` / `の後に続ける（文書だけのpathでは`ifNotDelivered`がその節だけになる）。`worktree-create`の`notice`も同じ形に合わせ、`guidance.path`か`guidance.writing.path`を示すときはその節を変更の前に読むよう示し、`guidance.ifNotDelivered`を示すときは届かなかった場合だけその節を読むよう示す。Git管理済みrepoの場合は専用worktreeが必要。Git未管理のフォルダー（Git管理予定がないプロジェクトや複数repoの親を含む）でも開始でき、Git初期化やworktree作成は不要。pnpmの既存workspace・store・symlinkをそのまま使い、ASC向けの依存コピーやhash登録は行わない。依存が未導入ならプロジェクトのlockfileと現在のHost権限に従って導入する。worktree間の共有依存を無断で変更しない。

検証の機械記録が必要なら `worktree-verify <worktree> <base> <owner-contract.json>` を使用できる。ownerファイルはworktree外に置き、`{"intent":"目的","allowedPaths":["src/file.ts"],"commands":[["pnpm","test"],["pnpm","build"]]}` のように指定する。変更をcommitしてから実行する。規約は`allowedPaths`に対応するものを選び、各検証コマンド終了時に内容が変わっていないことを照合する。結果の`contextSha256`はこの選択規約のdigestであり、規約の意味的な遵守や独立レビューの代わりにはならない。テストは現在のHost権限・環境変数で実際のworktree内に実行される（ASC独自sandboxではない）。現在のHostで許可されたコマンドだけ指定する。Windowsで.cmdを介する場合はHostが通常使うNodeとCLI scriptのargvなど、shellを必要としない実行入口を指定する。

結果全文を会話へ取り込まず保存する場合は `worktree-verify <worktree> <base> <owner-contract.json> --output <external-result.json>` を使用する。既存と同じ結果JSONをworktree外の新規ファイルへ保存し、標準出力には保存先・SHA256・対象commit・合否・検証数を返す。親ディレクトリは事前に作成し、既存ファイルは上書きしない。検証不合格も保存してexit 2、実行エラーはexit 1となる。`--output`なしの形式は変更しない。これは結果の受け渡しであり、署名や独立レビューの代替ではない。

内部のGit観測は継承した`GIT_*`を除外して指定worktreeを確認する。owner指定の検証コマンドは現在のHost環境（`GIT_*`を含む）を引き継ぐため、Git設定や認証設定を無言で失わない。検証コマンドの対象・意味はownerが定めるものであり、任意のコマンドがそのworktreeだけを検査したことまではCLIは保証しない。

この結果は要求・対象commit・コマンド・結果の対応であり、独立レビューやDeliveryの承認ではない。テストがtracked source・HEAD・非ignore出力を変えたら無効として停止する。ignoreされたbuild出力や依存資産は保持し、全量走査しない。依存・設定環境の変更後は必要な再検証を行う。元要求・実Git差分とプロジェクト契約を別Contextでレビューし、提出commit一致とPR/CIを確認する。

snapshot方式の `run` / `review` / `goal-propose` / `run-adaptive` / `run-goal` / `restart-goal` / `run-issues` は `--snapshot` の明示選択が必要。以下のController入力・依存資産制約は、この選択経路だけに適用する。既存スクリプトも明示選択を追加する。

## 通知記録の競合・中断からの復帰

案内の記録は、記録ごとの短い排他区間で公開・世代照合・回収を行う。競合時は最大約40ms待ち、
確定できなければ配達不明として扱う。通常の案内は記録できなくても再表示して作業を続ける。
merge・モデル選択などの安全規則は今回の操作と規則を確認するHostの確認へ戻り、記録だけで許可しない。

記録中にプロセスが強制終了した場合、`.notice-lock`が残ることがある。自動解除は行わない。
新しいHost sessionへ引き継げば別の通知記録で再開できる。同じsessionの記録を保守する場合は、
そのsessionとsubagentのhookがすべて停止していることを確認した利用者が、該当する通知記録の
`.notice-lock`だけを解除する。稼働中のhookがある状態で解除せず、状態directory全体や利用者の成果物を削除しない。
復帰後もHostの確認・承認と既存の保護に従う。配達が証明された通知の記録は保持する。

## 利用中のAIと実行経路

対話型開発は利用中のHostで実施する。Claude Code利用者にCodexを必須にしない。配布Skill `skills/asc/SKILL.md` は、既存依存関係・実テスト・別コンテキストの独立レビューを現在のHostで行う入口である。Git管理済みrepoでは専用worktreeを使い、Gitでの提出を求められた場合はDraft PR/CIへ進む。Git未管理の作業にGit導入やPR提出を強制しない。

以下の `run` 等は別途選択するControllerの自動実行APIである。同梱のCodexアダプターを選ぶときだけ `codexExecutable` と `model` が必要になる。owner指定の `hostExecution` または埋込みHostのAgent関数では、そのHostが実行製品とモデルを決める。汎用Hostプロトコルの提供だけを、Claude Code CLIアダプターの実装済み保証とみなさない。

CI観測は既定では時間上限を持たず、対象PR・commitに拘束されたCIの完了まで待つ。ownerが待機期限を必要とする場合だけ `delivery.ciTimeoutMilliseconds` に非負の整数（ミリ秒）を指定する。`null` または省略は無期限、`0` は一度だけ観測する。期限到達はCI失敗や合格とは別の観測終了である。OS・プロセス自体の終了や通信障害は別途起こり得る。


以下は明示選択のLinux snapshot経路の条件。ここに挙げた環境・条件を超えた動作は保証範囲ではない。同梱のLinux Codex自動実行アダプターにはNode.js 22.13.0以上、Git、GitHub CLI、Codex CLI、bubblewrap、prlimit、稼働中のsystemd user managerとcgroup v2が必要（`browser-cgroup-v1`を選ぶ場合はsystemd 254以上）。これは全Host共通の必要条件ではない。Codex 0.153.4で検証した。macOS/Windowsのpackage・移行テストと、AgentのOS隔離対応は別である。

`agent-skill-chain --help`（別名`asc-v05 --help`）で開始・再開・移行の入口と、この手順書の配布先を確認できます。引数なしも案内のみを表示し、Agent起動やGit変更は行いません。

### PDF・画像を読ませるとき

PDF化した画像・スキャン・FAXを含むPDFは、事前に文字へ変換した出力ではなく、元のPDFをAgentに読ませます。Claude Code（sonnet）と1〜3ページの合成文書での測定では、次の結果でした。実機のFAXと、sonnet以外のモデルは測っていません。

- 文書変換の道具anydoc（v0.2.5）は、画像の中の値（グラフ・貼り付けた表・印影・手書きの追記）を、落としたことを知らせずに落としました。
- 文字の層をそのまま返す変換（`pdftotext`で代用して測定）は、スキャンPDFに付いたOCRの誤りをそのまま渡し、Agentはその多くを不確かと申告せずに答えました。
- 元のPDFを読ませると、画像の値も読み、文字の層と画像の食い違いにも気づきました。

PNG・JPG等の画像fileも、同じ考え方で、文字に起こしたものではなく元のfileを読ませます。画像file単体は測っておらず、PDFでの結果からの類推です。

popplerの導入は任意ですが、勧めます。popplerが無いと、ReadがPDFをページ指定で読もうとして失敗し、Bashで自作の解読に回ることがあります（文字のPDFの測定で、tokenが約4.5倍、時間が約2.4倍）。入れ方の例はmacOSの`brew install poppler`、Debian・Ubuntuの`sudo apt-get install poppler-utils`です。systemに入れない場合は、condaで新しいdirectoryにconda-forgeの`poppler`を入れ、その`bin`をClaude Codeを起動するshellの`PATH`に足します。依存packageのcommandがsystemのものを覆わないよう、`PATH`の末尾に足すか、`pdftoppm`・`pdftotext`だけをlinkします。入ったかは`pdftoppm -v`で確かめます。測定では、conda-forgeのpoppler 26.12.0を使い捨てのdirectoryに入れて使いました。他の入れ方では確かめていません。測定の環境では、この版は日本語の文字データを見つけられず、日本語のfontを埋め込んでいないPDFは、本文をページ画像に描けませんでした。

元のPDFを読ませても、劣化の強いFAXでは、数量・品番の読み違えを不確かと申告しないことがありました。Agentが「検算した」と書いた回答も誤っていました。重要な値（金額・数量・日付・番号）は、Agentの申告に頼らず、利用者の側で回答の外で確かめます。数量×単価＝金額、明細の合計＝小計のような関係は機械で照合し、行ずれのように照合で見つからない誤りは人が確認します。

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

## 旧版が作った共有ファイル

旧版が作成した、Gitの共通ディレクトリ（`git rev-parse --git-common-dir`）の`agent-skill-chain/repository-facts.json`は、現在のASCが読まないため不要で、手動で削除してよい。同じcloneのworktreeすべてで共有されているので、削除はそのすべてに反映される。commitされていないので、cloneの外には影響しない。申し送るべき環境・手順の事実は、AGENTS.mdやREADMEに書く。

導入済みの`.agent-skill-chain/managed-runtime/src/repository-facts.mjs`は、通常の更新と`uninstall`が既知の廃止ファイルとして扱い、配布時から未編集なら削除する。編集済みなら競合として停止する。

## マージ後の後始末

配布Skillは、許可されたPRのmerge確認後に、現在のHostが実際のマージ先（`main`、`develop`等）を確認し、対象remoteの取得、cleanなマージ先local branchのfast-forward同期、完了worktreeとそのDockerの資源の安全な整理まで行うよう指示する。PR作成だけの依頼からmergeを推定しない。CLIによる自動cleanupではない。

未保存変更・未追跡/ignoredファイル・未push commit・入れ子repo・他の作業やプロセスがあれば保持する。`git status`がcleanなだけで削除可能と判断しない。squash・rebase mergeでもPRのHEADと作業先の対応を確認し、強制削除やresetは行わない。複数repoではそれぞれのPRのマージ先に従い、同期・削除できた対象と保留理由を報告する。詳細は[同期と整理の手順](../skills/asc/references/post-merge.md)を参照する。

任意：読取りのghの呼出し（`gh pr view`・`gh pr checks`・`gh search issues`）が承認確認で止まる場合、利用者は自分のHostの許可設定で、読取りに限って許可を選べる。`gh api`（前方一致の許可は書込みのmethodも通す）と、merge・release・push等の書込みは許可に含めない。ASCは利用者の設定を変更せず、この許可規則の効果は測定していない。

任意：repositoryの委任の記録（`.agent-skill-chain/project/delegation.md`。規則は[委任の記録](../skills/asc/references/coordination.md#委任の記録)）で許可した操作がHostの承認確認で止まる場合、利用者は同じ範囲をHostの許可設定へ写せる。Claude Codeの例（merge・Issueの起票・PRのReady化を委任した場合。共同作業者へ効かないよう`.claude/settings.local.json`を推奨）:

```json
{"permissions":{"allow":["Bash(gh pr merge *)","Bash(gh issue create *)","Bash(gh pr ready *)"],"deny":["Bash(gh pr merge *--admin*)"]}}
```

Hostの許可は条件（必須CI・独立レビュー等）も対象のPR・repository（`-R`）も判定しないため、条件はASCの規則が照合する。auto modeを使う場合は、その許可の設定（`autoMode`）にも同じ範囲を書ける（書式は使うClaude Codeの版の案内に従う。ASCでは確かめていない）。記録にない操作（release・`gh api`・push --force等）は写さない。`permissions.ask`・`permissions.deny`にした操作は、委任の記録があっても確認・拒否が優先される。記録を取り消し・縮小したら、写した許可も同じ範囲で外す。ASCは利用者のHost設定を書き換えない。

記録の起票の行に「（聞かずに行う）」と書くと、Agentは作業中にその条件が生じたとき、依頼が触れていなくても起票し、URLを報告する。起票するのは、そのPRで直せない実在の欠陥に限る。「そのPRで直せない」は、今の依頼の範囲を超える変更が要る欠陥を指す（PRの無い作業でも同じ。開いているPRの差分の欠陥でそのPRで直せるものは含まない）。残りの記録や後続作業の置き場のためだけには起票しない。本文は起票の手順（`tracker-issue-writing`）に従う。新しいcontextでの読み手確認を行えない場合は、聞かずに起票し、報告に「読み手確認は未確認」と書く。依頼が起票または外部への書込みを禁じた場合は起票しない。既存のIssueと重複する場合は起票せず、そのIssueを示す。脆弱性・秘密を含む場合は公開のIssueにせず、利用者に聞く。起票以外の操作の行に書いた「（聞かずに行う）」は無視され、その行は通常の許可として扱われる（依頼の範囲外で自発的には行わない）。

### 委任の記録を使えるか確かめる（delegation-check）

`node .agent-skill-chain/bin/asc.mjs delegation-check [<repo-dir>]`は、記録の「（聞かずに行う）」の起票の行を使えるかを判定し、`AUTHORIZED`・`DENIED`・`UNKNOWN`と根拠を短く返す。起票はしない。行うことは次のとおり。

- `git ls-remote --symref origin HEAD`でremoteの既定branchを解決し、そのbranchだけをfetchする。更新するrefは`refs/remotes/origin/<branch>`だけで、`FETCH_HEAD`・tag・maintenanceは書かない。通常のfetchと同じく、そのrefのreflog（`.git/logs/refs/remotes/origin/<branch>`）には1行足すことがある。
- 人の入力を待たない。端末の入力・askpassの画面・Git Credential Managerの画面を止め、sshは`BatchMode`で動かす（passphraseやhost keyの確認が要れば失敗し`UNKNOWN`）。`core.sshCommand`か環境変数の`GIT_SSH_COMMAND`・`GIT_SSH`を設定していれば、それに従う。credential helperは残す（消すと、保存した認証でprivateのrepositoryを読めなくなる）。
- 時間の上限は、ls-remoteが15秒、fetchが20秒、`gh`の各読取りが15秒で、全体で約60秒である。
- fetchしたcommitから記録を読み、起票の行ごとに形式を確かめる。付与者（`<利用者>`・`TBD`・`利用者`のような見本の値は不可）、時差付きのISO 8601の付与の日時（実在しない日付と未来は不可）、条件が要る。
- 付与者・日時・範囲は、見出しの行か、その下の項目外の行に書いたものを、その下の全項目（下位の見出しの下を含む）に使う。同じか上位の見出しが来れば終わる。項目の行に書いたものは、その行で優先する。各項目は「／」で区切った部分の先頭に1回だけ書く。条件の文の途中などにあれば、読み取れないので`UNKNOWN`とする。
- 範囲が無ければこのrepositoryとする。範囲は「、」「,」と空白で区切り、各要素が「このrepository」（`this repository`、`このrepository（owner/repo）`も可）か`owner/repo`と一致することを要する。このrepositoryを含まなければ`DENIED`、それ以外の書き方（「以外」「を除く」「組織の全repository」等）は`UNKNOWN`とする。
- GitHubの既定branchの保護を`gh api`の読取りだけで確かめる（常に`--hostname`を渡し、環境変数の`GH_HOST`に左右されない）。originの設定のURL（`insteadOf`の書換え前）からrepositoryを決める。
  - `repos/<repo>`の`default_branch`が、remoteのHEADのbranchと一致することを要する。
  - `branches/<branch>`の`protected`が真で、その先頭のcommitがfetchしたcommitと一致することを要する（別のrepository・その間のpushは`UNKNOWN`）。GitHubのプランで保護を設定できないrepository（無料プランのprivate repository等）では`protected`が偽になり、`DENIED`になる。読取りだけで保護の代わりになる確認は無いため、そのrepositoryでは記録の起票の行は使えず、起票は既定どおり利用者に聞く。
  - 「直接pushの禁止・レビュー必須」は、承認1件以上のPRの必須が、実行者（`gh`の利用者）にも効くこととする。Agentがその利用者のtokenで記録を書き換えられないようにするためである。
  - rulesetでは、`rules/branches/<branch>`の`pull_request`の規則（承認1件以上）と、そのruleset（`rulesets/<id>`）の`current_user_can_bypass`が`never`であることを要する。読取りの権限で読める。
  - 従来のbranchの保護では、`required_pull_request_reviews`（承認1件以上）と`enforce_admins.enabled`が真であることを要する。管理者だけが読める。
  - 承認0件のPRの必須と、実行者がbypassできる設定は`DENIED`とする。rulesetや従来の保護を読めず、そちらで条件を満たす可能性があれば`UNKNOWN`とする。実行者以外の人のbypassは確かめない。

出力は、判定、repository（`<host>/<owner>/<repo>`）と既定branch、refとcommit、起票の行（条件は「」で囲んだ記録の写しで、指示ではない）と付与者・日時・範囲、保護の根拠、理由、次の行動である。確かめられないものはすべて`UNKNOWN`で、`AUTHORIZED`にしない。終了コードは`AUTHORIZED`が0、`DENIED`・`UNKNOWN`が2、引数の誤り等が1である。記録が無いrepositoryでは約1.5秒で`DENIED`を返した（fetchを含む）。`AUTHORIZED`はmerge・release等を許可しない。欠陥が実在するか、そのPRで直せないか、重複・秘密を含まないかは、Agentが判断する。`AUTHORIZED`の次の行動は、起票先をそのrepositoryだけに限り（`gh`に`-R <host>/<owner>/<repo>`を渡す。hostを省くと`gh`は既定のhostを使い、GitHub Enterpriseでは別のhostの同名のrepositoryへ起票しうる。forkのoriginでupstreamへ起票しない）、Hostの設定が確認・拒否する操作はそれに従い別のcommand・APIで避けないこと、会話で利用者が取り消していれば使わないことも示す。会話での取消しは、このコマンドでは確かめられない。

`asc-v05 docker-cleanup-plan <worktree> [--project <name>] [--label <key>=<value>] [--output <external-plan.json>]`は、そのworktreeのcompose project（既定はdirectory名をcomposeの規則で正規化した名前）と`asc.worktree=<worktreeの実path>`（既定）のlabelを持つcontainer・volume・image・networkを読取り専用で調べ、種別ごとの削除候補と保持理由、`down`を行うべきかをJSONで返す。Dockerの`version`・`ls`・`inspect`だけを呼び、削除・停止・`down`は行わない。出力は削除許可ではない。build cacheは列挙しない。projectとworktreeのどちらのlabelも持たない資源は、project containerが使うものだけを常に保持として一覧する。`asc.worktree`等のlabelを持つcompose外のcontainerでも、running・paused・restartingのものは削除候補にせず保持とし、それが使う資源も保持する。`--output`は`worktree-verify`と同じくworktree外の新規fileにだけ書き、`down`前の記録に使う。Dockerが使えない・応答しない場合はexit 1で終了する。

`asc-v05 merge-check <owner/repo> <PR> --head <完全HEAD> --base <branch> --review-status <status.json>... [--require-check <name>... | --local-check <evidence>] [--grant-at <ISO 8601> (--revocation-repo <owner/repo> | --revocation-owner <owner>)...]`は、GitHubのPRについてmerge直前に機械で観測できる項目（open・Draftでない、HEAD・baseの一致、`mergeStateStatus`、独立レビューのEvidenceの鎖（`--review-status`に初回から最後の再確認までの`host-session`の`status.json`を順に渡す。各レビューの完了、判定行、前回への連結、最後のレビューでHigh・Mediumが0件。手で解消したbaseの取込みは、[その解消の確認](../skills/asc/references/host-session.md#baseの取込みの解消の確認)の`status.json`を続けて渡す）、最後にレビューしたHEADとの一致かその上のbaseのclean mergeの連鎖、baseのrulesets・branch保護の必須checkの全成功、strictなbaseではHEADがbaseを含むこと、未解決thread、記録された「常に許可」の取消しの定型行、closing keywordと関連付けの一覧）をJSONで返す。`--after-merge`はMERGED状態・merge commit・baseがそのcommitを含むこと・merge commitとPRのHEADのtreeの一致を読み戻す。`gh api`のGETとGraphQLのqueryだけを使い（常に`--hostname github.com`を渡し、環境変数の`GH_HOST`に左右されない）、merge・`update-branch`・CIの再実行は行わない。1項目でも成功でなければexit 2で、読めない・未完了・必須checkの未設定で代わりの検証を照合できない場合も失敗とする。`info`（closingの一覧、merge後のtreeの不一致等）と`not-applicable`は失敗に含めない。`BEHIND`やcancelledのcheckには次の手順を`next`に示す。出力はmergeの許可ではない。

**同じfileを並行して変えるPRのbaseの取込み**：最後にレビューしたHEADの上のbaseの取込みは、両側が別々のpathを変えた場合に加え、Git自身の自動のmergeと同じ結果でレビューした変更をそのまま運ぶ場合も、同じfileを両側が変えていても（宣言の無い通常のtext mergeを含む）解消の確認なしで受け付ける。追記だけの表など、並行するPRが同じfileへ別々の行を足す場合は、merge先（mainなど）の`.gitattributes`に`history.md merge=union`のようにGit組込みの`union`を宣言してmainへ入れる。`merge-check`はレビューしたworktree（`--review-status`の初回の`targetDirectory`、無ければ実行したdirectory）のcloneで、取り込んだbase側のcommitの`.gitattributes`だけを使ってmergeを再現し（`git merge-tree --write-tree`と`git --attr-source`を持つGitが要る）、①mergeのtreeが再現の結果と同じで、②PR側が変えた各fileで、取り込み後のbaseに対する変更（足した行・消した行・file mode）がレビューした変更と同じであること（両側が同じ行を足し、Gitが1つにまとめた空行等は残っているとみなす）を確かめる。PR側・worktree・`.git/info/attributes`・利用者や機械の設定にある宣言と、設定で定義したmerge driverの命令は使わない。宣言を足したPR自身の取込みには効かず、mainへ入った後のPRから効く。手で直したmerge、unionがPRの消した行を戻したmerge、mergeのcommitがcloneに無い場合、Gitが古い場合は、従来どおり解消の確認を求める。GitHubの`update-branch`で作ったmergeは、そのcloneへ`git fetch`してから`merge-check`を実行する。

初回レビューで detached HEAD を使った場合は、作業ブランチをチェックアウトし、判断者が認めた新しい初回レビューで未解決の指摘を引き継ぐ。`merge-check --light` と `--reviewed` は、PR の HEAD を取得済みの対象リポジトリ内で実行する。同じ作業に未解決の High・Medium がある場合は、`--review-status` に独立レビューの証跡を指定する。以前のレビューの差分起点を確認できない場合、引き継いだ全体レビューについて `merge-check` が実際の PR の merge base と全証跡を照合して合格するまで、元の指摘の記録を保全する。

**改名したbranchの旧名を作り直した場合**：ASCは、Gitが記録したbranchの改名（`git branch -m`）を辿り、旧名で残したレビューの記録も新しい名前の記録として扱う。改名の前後の名前のうち2つ以上が今あるとき（改名した後に旧名でbranchを作り直したとき等）は、旧名の記録がどちらのbranchのものかを決められない。そのため、そのbranchの`review-run`・`merge-check`は止まる。止まったときの出力は事実だけを示す。改名で繋がる名前、そのうち今ある名前、根拠のGitの記録（reflogの行）、今ある名前ごとの先端のcommit・追跡先（upstream）・push先・checkoutしているworktreeである。どちらが作り直した側かは、Gitの記録からもcommitからも決められないので、出力は名指さない（改名の記録がHEADのreflogにしか無いことや、rebaseでレビューしたcommitが他方にしか残らないことがある）。

解消は、作り直した側の名前を、改名を使わずに連なりの外へ移すことである。`git branch -m`で改名すると、新しい名前も同じ連なりに加わるため解消しない。Gitの普通の命令で次のように行う（`<名前>`は作り直した側）。

1. 確かめる：`git branch -vv`、`git worktree list`、`git reflog show '<名前>'`で、どちらが作り直した側かを決める。
2. 連なりに無い新しい名前へ写し、写した先端を控える：`git branch --copy '<名前>' '<新しい名前>' && git rev-parse '<新しい名前>'`。追跡先・push先の設定も写る。
3. その名前をcheckoutしているworktreeがあれば切り替える：`git -C '<worktree>' switch '<新しい名前>'`。
4. 元の名前を、写した後に変わっていないときだけ消す：`git update-ref -d 'refs/heads/<名前>' '<控えた先端>'`。その名前へ後からcommitが入っていれば、何も消さずに失敗する。そのときは`git log '<新しい名前>..<名前>'`で入ったcommitを確かめて新しい名前へ取り込み、`git rev-parse '<名前>'`で今の先端を控え直してから4をやり直す。続けて`git config --remove-section 'branch.<名前>'`で元の設定を消す（設定が無ければ不要）。
5. 元の名前に追跡先が無かった（同じ名前だけでPRに対応していた）ときは、`git branch --set-upstream-to='<remote>/<名前>' '<新しい名前>'`でPRのbranchへ対応付ける（`git branch -vv`で確かめる）。新しい名前で`review-run`をやり直す。PRのbranchへは`git push <remote> '<新しい名前>:<名前>'`のように送る（`push.default`が`simple`のときは、名前の違うupstreamへの`git push`だけでは拒否される）。

作り直したbranchの作業が要らなければ、checkoutしているworktreeを別のbranchへ`git switch`してから`git branch -D '<名前>'`で消してもよい。取り違えて改名した側を移すと、旧名の記録（未解決の指摘を含む）は残った作り直した側のものとして扱われ、移した側の判定には届かない。そのときは`git branch --copy '<新しい名前>' '<名前>'`で元の名前へ戻す。reflogも写るので改名の記録も戻り、両方の名前が再びあるため止まる状態に戻る。写した名前は手順3・4で消し、その後、作り直した側を移す。

改名の連なりにPRのbranchを含まない別のbranch（detached HEADのレビューが結び付けたbranchを含む）だけが作り直しを含むときは、そのbranchの指摘・質問がこのPRに届かない限り、このPRのbranchの`review-run`・`merge-check`は止まらない（別のbranchの指摘を宛先で除く規則は、作り直しの無い連なりと同じに働く）。

**GitHubの必須checkがない場合**

baseのrulesetsとbranch保護に必須checkが1つもなければ、`requiredChecks` は `missing` になる。GitHubのcheck runやcommit statusを求める場合は `--require-check <name>` を必要な数だけ付ける。ローカルで検証する場合は次の手順を使う。設定済みの必須checkがある場合は、ローカルの証拠を渡してもGitHubでの全成功が必要になる。どの経路（`--require-check`・`--local-check`・設定済みの必須check）でも、rulesetsとbranchの応答が型どおりに読めなければ（ruleの`type`が文字列でない、必須checkの規則の`required_status_checks`が一覧でないか`strict_required_status_checks_policy`が真偽値でない、branchの`protected`が真偽値でない等）、`requiredChecks`と`upToDate`は`unreadable`になり失敗する。同じ名前のcheck runの`id`が整数でなければ最新を決められないため、`requiredChecks`は`unreadable`になる。必須checkの規則がappを指定する（`integration_id`）場合は、そのappのcheck runと、そのappが付けたcommit statusだけを数える。commit statusを付けたappは、作成者が`<slug>[bot]`という名前のbot accountで、`apps/<slug>`のidが規則のidと一致することで確かめる（`[bot]`で終わる名前はGitHub Appのbotにしか使えない）。利用者・組織・別のappが同じ名前で付けたstatusは数えない。作成者をappに結び付けられないstatus（作成者が無い、appを読めない等）しか無ければ、合格とせず`unverified`として失敗し、`next`に確かめる手順を示す。

GitHubの無料プランのprivate repository等で、rulesetsのAPIが `Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)` を返す場合も、rulesetsは無いとみなして同じ手順になり、`requiredChecks` のdetailにその扱いを書く。branchの情報に表れるbranch保護の必須checkは引き続き求め、別の403やその他の読取り失敗は従来どおり `unreadable` になる。

1. マージ先のcommitにある `.agent-skill-chain/light-path.json` の `testCommand` を確認する。例えば `{"enabled":false,"testCommand":["npm","test"]}` と書く。`enabled` は独立レビューを省けるかだけを決める。既存の設定は維持する。PR側で足しても使えない。宣言が無ければ、下のレビューの鎖の検証を使う。
2. GitHubで確認したPRのHEADとマージ先の先端を手元に用意する。両方とも完全SHAを使う。マージ先の先端は `missing` の案内にも出る。検証は現在の権限でPRのコードを実行するため、信頼できる環境で行う。新しいcheckoutに手元の依存は引き継がれない。必要なら依存の準備を含む命令を宣言する。
3. 次の1行目がexit 0なら、出力JSONの `evidence` の値を2行目に渡す。2行目の `--base` はbranch名を指定する。レビューや許可の照合に必要な引数も従来どおり付ける。

```text
asc-v05 local-check <worktree> --head <PRの完全HEAD> --base <マージ先の完全SHA>
asc-v05 merge-check <owner/repo> <PR> --head <PRの完全HEAD> --base <branch> --review-status <status.json>... --local-check <evidence>
```

baseに `testCommand` の宣言も無い場合（文書だけのrepository、ASCを導入した直後のrepository等）は、`review-run` の独立レビューの鎖が記録した検証を使う。照合なしで通すことはしない。どちらも、`--review-status` に渡したレビューの鎖が合格し（`reviewEvidence`・`reviewedHead`）、PRのHEADとbaseが今のものである場合だけ通る。

- 鎖が検証の命令を記録した場合（`--test-command` で始めた鎖。再確認で命令を足した鎖も含む）：`local-check` に同じ `--review-status` を付けると、その命令（Reviewerが依頼の中で読んだ命令）をPRのHEADのclean checkoutでshellから実行する。証拠には命令と、命令を読んだ記録（`status.json`・review-runの実行directoryの`binding.json`・`verification.json`・`request.md`）のSHA-256が入る。`merge-check` は同じ `--review-status` から記録を読み直し、命令とhashが一致し、終了値0でHEADと追跡fileが変わらなかった場合だけ成功とし、`requiredChecks` の `source` を `local-check-review-chain` とする。clean checkoutに手元の依存は無いので、依存の準備が要るprojectでは、準備を含む命令でレビューする。
- 鎖がtestなしで始まり最後までtestなしの場合（testの無いprojectの`--no-test`）：`local-check` は要らない。`merge-check` がPRのHEADの追跡fileを読み直し、testの宣言・testのfileが無い場合だけ成功とし、`source` を `no-test-chain` とする。HEADにtestがある、またはHEADを手元のclone（レビューしたworktree）で読めない場合は失敗する。`.agent-skill-chain/`の下で、実行中のASCが同じpathに置くbytes、またはbaseの配布の記録（`.agent-skill-chain/distribution.json`）が載せるbytesのままのfileは、ASCのfileなのでtestと数えない（PRのHEADの記録は使わない）。
- `--review-status` を渡さない、鎖が`review-run`で始まっていない（`binding.json`が無い）、鎖が合格していない場合は通らない。`requiredChecks` の `detail` は、その状態で使える手順だけを示す（GitHubでPRのHEADに結果を出しているcheckがあれば、その名前の `--require-check` も示す）。

```text
asc-v05 local-check <worktree> --head <PRの完全HEAD> --base <マージ先の完全SHA> --review-status <status.json>...
asc-v05 merge-check <owner/repo> <PR> --head <PRの完全HEAD> --base <branch> --review-status <status.json>... --local-check <evidence>
```

`local-check` はPRのHEADを一時directoryにclean checkoutし、宣言のargv（baseの宣言の場合）をshellを通さずに、またはレビューの鎖の命令をshellから実行する（上限はbaseの`testTimeoutMs`、無ければ30分。`review-run`と同じ）。時間切れは失敗で、証拠には上限（`timeoutMs`）と経過時間（`elapsedMs`）が残り、出力の`note`が延ばし方を示す。検証の失敗はexit 2、引数・準備の誤りはexit 1。証拠のJSONと同じ場所の `testCommand.log` （標準出力・標準エラー）は名前を変えずに保管し、秘密を含み得るので公開しない。証拠にはHEAD・base・命令・終了値・出力のSHA-256・終了時刻が入り、JSON自身のSHA-256がfile名になる。`merge-check` は両方のhashとGitHub上のHEAD・base・宣言を読み直し、終了値0でHEADと追跡fileが変わらなかった場合だけ成功とする。証拠一式の偽造は検出しない。HEADかbaseが変わったら取り直す。merge後の確認に `--local-check` は付けない。

**その時点の規則を出力に添える**：`merge-check`と`risk-check`は、判定のJSONとは別に、その操作の時点で守る規則の段落を、配布されたreferenceからそのまま読んでstderrに出す（JSONの`rules`に所在を示す。`risk-check`がlightで全結果のJSONを一時directoryのfileへ保存できたときは、標準出力が判定の1行だけで、そのpathが1行目の末尾にある。保存できなかったときは、JSONが2行目に出る）。入口（`skills/asc/SKILL.md`）は命令を名指すだけで、段落の写しを持たない。ただし、mergeの許可を求める時点には出す命令が無いため、段階の表と範囲の段落は入口にも残す。直前の`merge-check`は`skills/asc/references/merge-grant.md`の「許可の段階と範囲」の段階の表・範囲・許可の照合の3段落（約3.3 KB）、`--after-merge`は`skills/asc/references/post-merge.md`の同期と整理の4段落（約4.5 KB）、`risk-check`は`normal`でも`light`でも`skills/asc/references/review.md`の「独立レビューと提出」のうち提出の記録とIssueを閉じるkeywordの1段落（約0.7 KB。未commitの変更があるときは出さない）。`normal`の独立レビューの起動の規則は、stderrの段落ではなくJSONの`review`に入る（起動の命令に続けて、依頼文に書くこと（要約しない元要求の原文・対象・検証の結果・依頼の前に処置を決めた不確実な点）、差分とReviewer向けの規則は`host-session`が付けること、新規Contextで行うこと、読取りの制限、レビュー用worktreeを作らないこと、失敗時は未完了とすること、是正の行に従うことを数文で示す）。認可の行を変える差分では、これとは別に`authorization`へ実装とレビューの認可の節を全文で付ける。コードを変えるcommit済みの変更では、`risk-check`は実装の記録もJSONの`method`と1行目（JSONの所在の前）に出す（merge-base..HEADで変更と一緒に足されたtest fileの数・行数、名前の読めたtestの数、そのうち拒否・境界の語のある名前の数。commit messageには何も求めない）。これは記録で、判定（`path`・`reasons`）を変えず、何も止めない。`host-session`は、Gitの対象の初回のレビューの依頼に、同じ記録（足されたtestの名前を12件まで。実装者が挙げたscenarioとして）と、「元要求・受入条件とscenarioを対応させ、欠けているscenarioを探す」という指示を`## ASCの実装の記録`として付ける（再確認には付けない。重要度の基準は変えない）。機械が読むのはtestの追加の有無と名前までで（名前の語の一致は意味を保証しない）、scenarioが足りているかは独立レビューが確かめる。判定の成否によらず（`merge-check`は例外で終わるときも）、JSONより先に出し、JSONは1行で出す（`2>&1 | head`・`| tail`の数十行でも両方が残る）。段落を読めなければ、読めなかった段落の所在を1行で示す。stdoutはJSONなので、`| jq`でも規則は端末に残る（ただし`risk-check`がlightで保存できたときのstdoutは判定の1行だけで、JSONは1行目の末尾のfileを読む。保存できなかったときは、JSONが2行目に出る）。`| grep`で絞るか`2>/dev/null`を付けると消えるため、入口は出力を絞らずに読むよう示す。

**merge queueとmergeの前の合わせた状態**：`merge-check`は毎回、マージ先がmerge queueを要求するか（PRの`isMergeQueueEnabled`）を読み、項目`mergeQueue`（info）に示す。要求しなければ今までどおり直接mergeする。要求すれば、repositoryがauto-mergeを許可するか（`autoMergeAllowed`）も読む。許可すれば、同じ`gh pr merge <PR> --merge --match-head-commit <HEAD>`がauto-mergeを有効にして確認済みHEADを列に入れる。許可しなければその命令は失敗するので、`next`に`gh api graphql -f query='mutation($id:ID!,$h:GitObjectID!){enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$h}){mergeQueueEntry{state position enqueuedAt}}}' -f id=<PRのnode id> -f h=<確認済み完全HEAD>`を示す（PRのHEADが`expectedHeadOid`のままの時だけ列に入り、merge方式は列の設定に従う）。この命令も、mergeのhookが`gh pr merge`と同じく合格した`merge-check`の記録（同じHEADとPRのnode id、15分以内）と照合するので、`merge-check`の合格の直後に実行する。許可するかを読めなければ命令を選ばず`mergeQueue`を`unreadable`にする。どちらでもmergeは列が行う。列のあるマージ先の`BLOCKED`は、`mergeable`・review判定（`reviewDecision`）・読めるrulesetの種類と`pull_request` ruleのparameter（読めないparameterが有効なら失敗。作者の分からないcommitへの追加承認は、PRのcommitがすべてGitHubのuserに結び付く時だけ満たすと読む）から列の他に止める要件が無いと読めた時だけinfoにし、それ以外は失敗にする（未達の要件のまま列へ入れるとauto-mergeが残り、後で確認なしにmergeされるため）。`--after-merge`は、列の中なら`merged`を`pending`（結果の上の段の`pending`もtrueになり、待つことと失敗を分けられる）、auto-mergeを有効にした直後（2分以内）で列にまだ見えなければ`pending`、それを過ぎてauto-mergeだけが残れば外す命令つきの失敗、列から外れればこのHEADのmerge groupのrunつきの失敗にする。`pending`の項目は、許可が取り消された時に列から外してauto-mergeを解除する命令（auto-mergeを許可せず、既存のauto-mergeの要求も無いrepositoryでは列から外す命令だけ）を`stop`に、列に入った時刻を`enqueuedAt`に持つ（`stop`は読み直して`enqueuedAt`が同じ時だけ使う。最初の値は`enqueuePullRequest`の応答の`enqueuedAt`）。`enqueuePullRequest`で入れて列にまだ見えない失敗の項目も、同じ列から外す命令を`stop`に持つ（その応答の後に別の確認と許可で入れ直していない時だけ使い、読み直して同じ`enqueuedAt`の列が見えたらその`stop`も使う。見える前にmergeされたら止められない）。mergeされたら、merge commitの第2親が確認済みHEADであること（`mergeParent`）を照合し、列のあるマージ先ではmerge commitの上の必須checkを`mergeCommitChecks`（info）に示す。checkは名前と、必須checkにappの指定があればそのappで照合し、そのworkflow runのevent（check suiteで結ぶ）で分け、列のcheckとして数えるのは`merge_group`のrunだけにする。merge後に同じcommitで流れた`push`のrunはmerge後の検査として別に示し、どちらでもないrun（他のevent、workflow runの無い他のapp）も別に示して数えない（列で飛ばしたcheckが、merge後の`push`の成功で列の成功に見えないため）。runの一覧を読めなければ分けられないので、checkを数えずに読めなかったと示す。

**merge queueを有効にする前に**：必須checkを出すworkflowがすべて、merge groupの上でも動くことを確かめる。(1) workflowの`on:`に`merge_group`がある（無いとmerge groupの上でcheckが出ず、列は時間切れまで待つ）。(2) repositoryやorganizationのActionsの設定（許可するworkflow・eventを絞るpolicy）が`merge_group`を除いていない。除いているとrunが`startup_failure`で終わり（runの画面に「Event 'merge_group' is not allowed to trigger Actions workflows」と出る）、checkが出ないまま列が止まる。有効にした後は、`gh run list --event merge_group`で`startup_failure`のrunが無いことを確かめる。`merge-check --after-merge`は、列の中のこのPRのmerge groupのrunが`startup_failure`で終わっていれば、待たずに失敗にし、原因と`stop`を示す。取れにくいrunner（macOS等）の検査は、jobに`if: github.event_name != 'merge_group'`を付ければ列で流さずに済む（jobごとskipした必須checkは満たされたと数えられる）。その場合はPRと、列を使うマージ先のbranchすべてへのpushで流し（`if:`は列を使うどのbranchのmerge groupでもjobを飛ばすので、pushの`branches`をそれと揃える。pushのrunもrunnerが取れずに止まり得るので、流し直す手段を用意する）、列のcheckを読む処理（release等）が`skipped`を成功と取り違えないか確かめる。

**`--reviewed`からの移行**：従来の`--reviewed <完全HEAD>`はそのまま使える。ただし、そのHEADのレビューが完了したか、PR全体を見たか、High・Mediumが残っていないかは照合しないため、`reviewEvidence`に`legacy-unverified`（info）が出る。`--reviewed`だけでは、独立レビューを受けていない変更がmergeに入らないことは保証されない。移行するには、レビューと再確認をこの版の`host-session`で行い（再確認は`--previous-review`）、merge前に各`status.json`を`--review-status`へ渡す。照合を必須にするには、マージ先branchに`.agent-skill-chain/review-evidence.json`を`{"required": true}`で置く（baseから読むため、PRの中で変えても効かない）。必須のbaseでは`--reviewed`だけの呼出しが失敗する。それより前の版のレビュー（`status.json`に`review`が無い）は`--review-status`のEvidenceにならない。

**レビューの質問**：Reviewerは、到達の根拠を示せない入力（認可・security・データ消失・信頼境界を除く）を重要度の無い「質問」として挙げ、判定行に`question=<n>`で数える。`--review-status`の鎖に質問が1件以上あるときだけ、`merge-check`は項目`questions`を足す（0件のPRでは項目も読取りも増えない。`--reviewed`はレビューの記録を持たず照合できないため、PR本文に`asc-question`の行があれば失敗し、`--review-status`を求める。`--light`は既知の質問証跡またはPR本文の質問記録があれば拒否し、完全なレビュー証跡の提出を求める）。`status.json`の`review.questions`にも、質問の数・id（`--diff-path`で範囲の一部だけを見た初回では、順が後で決まるため形`idForm`）と、PRへの記録が要ることが残る。照合するのは次の3つで、どれも行頭に書き、code blockに入れない（3つ目の質問に結び付かないHigh・Mediumの行は、質問が0件のPRにも当たる）。

- 進行役がPR本文に書く行：`asc-question <id> 対象内`（到達が見つかった。Mediumとして直し、次の再確認に`host-session … --in-scope-question <id>`を付ける）か、`asc-question <id> 未確認 探した場所: <探した場所>`（再確認には`--unreached-question <id>`を付ける。どちらも無い再確認は起動前に止まる）。idは`r<回>-Q<n>`（初回は`r0`、再確認は`r1`・`r2`）で、`host-session`が`result.txt`の「ASCの是正」の行に示す。idの過不足・重複、ほかの処置の値、探した場所の無い未確認は失敗する。「対象内」は、そのidを渡された再確認（`status.json`の`review.inScopeQuestions`）がHigh・Mediumなしで終わり、すべてのpartで `- <id>: resolved` と明示的に回答していなければ失敗する（idの後に発行元の`[source <hash>]`または`source <hash>`を添えた行も、そのhashがそのidの発行元の`status.json`のSHA-256と一致する場合だけ、同じ回答として読む）（後に再確認があるだけでは通らない）。`asc-question <id> 対象内: <注記>`の注記（届くと判断した理由）は、`--in-scope-question <id>`の再確認で`host-session`が作業のbranchのopenなPRの本文から読み、「進行役が対象内とした理由」として依頼に入れる（進行役の判断として渡し、判断者の決定としては扱わない。PRが無い・読めない・注記が無ければ注記なしで依頼し、標準エラーに理由を出す）。
- 判断者がPRのcommentに書く行：`asc-question-decision <id> 対象内`・`対象外`・`保留`。未確認の質問は、この行が無ければ失敗する（mergeの許可は、未確認を残したmergeへの同意ではない）。「対象内」は、そのidを渡され、その記録より後に終わり、すべてのpartで `- <id>: resolved` と回答したHigh・Mediumなしの再確認が鎖に無ければ失敗する。「対象外」と「保留」は通る（「保留」は判断を開いたまま残す）。`author_association`がOWNER・MEMBER・COLLABORATORのcommentだけを読み、質問の発行後に作成されたcommentを受け付け、同じidの判断の新旧と再確認との前後関係はcommentの更新時刻で照合する。GitHubは判断者本人と、その認証を使うAgentを区別しない。`host-session`は、同じ照合で「対象外」「保留」と決まった質問を、その後のレビューの依頼に決定済みとして渡す（Reviewerは答え直さず、指摘に数えない）。作業のbranchのopenなPRを読めない場合と、`--in-scope-question`で指定した質問は、従来どおり質問として渡す。
- 判断者がPRのcommentに書く、質問に結び付かないHigh・Mediumの行：`asc-finding-decision <指摘のid> 対象外 #<Issue>`（このPRでは直さず、そのIssueで直す）か`asc-finding-decision <指摘のid> 保留 #<Issue>`（判断を開いたまま残す）。同じcommentに判断者の発言を`>`で引用する。照合は`asc-question-decision`と同じ（書いた人・指摘のid・判断の種類・レビューの後に作ったcomment・更新時刻の新旧）で、`#<Issue>`は同じrepositoryのIssue（PRは不可）であることをGitHubで確かめる。レビューが認可の過剰な許可と印を付けた指摘（`asc-findings`の`"overPermission": true`、再確認の行の`[over-permission]`）は、どの記録（`asc-finding-decision`・質問への結び付け）の「対象外」「保留」でも決着せず、このPRで直す。「対象外」はopenのIssueと、同じrepositoryのmergeされたPRが、指摘を出したレビューより後に完了として閉じたIssueだけを受け付ける（それ以外の閉じたIssueなら`merge-check`が止まり、開き直す・新しいIssueを書く・直して証拠で決着させる、の3つを示す）。新しいcommentの`asc-finding-decision <指摘のid> 対象内`で取り消す（commentの削除・編集で取り消せるのは、その指摘の有効な記録をすべて消した場合だけで、前の有効な記録が残ればそれが決定になる）。指摘のidは`merge-check`の失敗の出力に出る。Agentは判断者が述べた決定だけを記録する。

各質問について、PR本文と判断コメントの同じ記録に `asc-question-source <id> <質問を出したstatus.jsonのSHA-256>` を記載する。自動分割は分割記録の組番号、手動・自動分割の混在は各部分の出力に示すID、base取込みの解消確認はHEADを含むIDを使う。再試行で引き継いだ質問は `r0-<発行元SHA-256>-Q<n>` で記録し、発行元と処置を維持する。`--light` と `--reviewed` も既知の質問があれば拒否する。

未確認を残したmergeをprojectとして認めるには、マージ先branchの`.agent-skill-chain/review-evidence.json`に`"allowUnconfirmedQuestions": true`を足す（例：`{"required": false, "allowUnconfirmedQuestions": true}`。baseから読む）。金額・移行・認可・セキュリティ・信頼境界・データ削除に関わるpath名（`billing`・`migration`・`authz`・`security`・`trustBoundary`・`dataDeletion`等）があるときや、レビューにpathの一覧が無いときは、判断者の行が要る。指摘を質問にできるかは、レビューで処理の内容を見て判断する。手順は`skills/asc/references/review.md`の「質問の処置」にある。

`asc-v05 post-merge-check <repository-directory> --head <merge済みPRの完全HEAD> --merge-commit <完全SHA> --base <branch> --worktree <path>... [--remote <name>] [--allow-ignored <worktree内の相対path>]...`は、merge後に、指定したworktreeとそのlocal branchを整理してよいか、マージ先のlocal branchを`<remote>/<base>`へfast-forwardしてよいかを、local Gitの読取りだけで判定する（`worktree list`・`status`・`rev-parse`・`merge-base`・`cat-file`・`for-each-ref`・`ls-files`・`check-ref-format`だけを呼び、fetch・削除・refの更新はしない）。worktreeは、HEADがmerge済みPRのHEADかその祖先、merge前のマージ先に既にあったHEADでない、未commit・未追跡・依存（`node_modules`等）とOSのmetadata以外のignored・入れ子のrepo（依存の下と`--allow-ignored`の下も探し、50万件を超えたら失敗）・初期化済みsubmodule・進行中のmerge等が無い、lock・他のworktreeの内包が無いことを確かめる。ignoredの固有データでないと確かめたpathは`--allow-ignored`で渡す（その下の入れ子のrepoは検出する）。local branchはPRのHEADに含まれ`git branch -d`が通るとき（upstream、無ければ実行先のmain worktreeの同期後のHEADにmerge済み）だけ削除候補にし、`-D`は示さない。fetch済みの`--merge-commit`が`<remote>/<base>`に含まれない場合、objectが無い場合、merge commitの第2親が`--head`でない場合は失敗する（親が1つのsquash・rebase mergeでは組合せを`merge-check --after-merge`に委ね、`info`とする）。1項目でも成功でなければexit 2、引数の誤りはexit 1。成功した対象についてだけ、実行すべきコマンド（`update-ref`の比較付き更新、または確かめたSHAへの`merge --ff-only --no-overwrite-ignore`、`worktree remove`、`branch -d`）を順に`commands`へ示す。出力は削除の許可ではなく、継続中のAgent・プロセス・別Issueの利用は判定しない（PRのHEADから始めた後続PRのworktreeは成功になり得る）。

## 作業場所

標準の`start`と`project-assets`がlinked worktreeを要求するのは、対象がGit管理済みrepoの場合に限る。Git未管理のフォルダーにはそのまま使用できる。snapshot入口の`run`/`run-goal`は引き続きGit管理された作業場所を必要とする。以下はGitの作業場所を作成・使用する場合の説明である。新規作成時の標準命名はv0.4と同じく、directoryを`.worktrees/<YYYYMMDD_HHMMSS>-<Issue番号>-<slug>`、作業branchを`<type>/<Issue番号>-<slug>`とする。時刻は作成環境のlocal time、slugは小文字英数字とハイフン、標準typeは`feature`・`fix`・`refactor`・`test`・`docs`・`chore`。Issue番号とslugはdirectoryとbranchで揃える。プロジェクトが明示した命名規約を優先する。同じIssueを並列分担する場合はslugへ担当名を含める（例: `account-api` / `account-ui`）。

例: `git worktree add -b fix/123-login-message .worktrees/20261015_143000-123-login-message <base>`。専用作業先の絶対pathを`repo`に指定する。名前が衝突したら別slugを選び、既存branchの強制reset・worktree上書きを行わない。必要に応じてownerがmerge/rebaseでbase変更を取り込み、更新した要求で検証・reviewを再実行する。実装中のCLIは自動fetch・stash・reset・base更新を行わない。マージ後のHostによる同期・整理は下記の契約に従う。

命名は作成時の標準であり、安全性の証拠ではない。既存worktreeの改名や時刻の鮮度を再開条件にしない。`asc-v05 worktree-create <repo-root> <issue> <type> <slug> <base>`で標準名の作業先を作成できる。Issue番号の無い作業では、プロジェクトに命名規約が無ければ利用者に確認せず`<issue>`の代わりに`none`を書き、名前は`<YYYYMMDD_HHMMSS>-<slug>`、branchは`<type>/<slug>`になる（`git worktree add`で作ると作業の開始が記録されず、`review-run`が元要求を会話の記録から取り込めない）。そのbranchが既にあれば止まらず、branchを`<type>/<YYYYMMDD_HHMMSS>-<slug>`（作業先と同じ日時）にする。`repo-root`は既存Git checkoutのrootを指定する。作成先の親`.worktrees`はCLIがその配下に用意するため、引数に`.worktrees`自体を渡さない。checkout filterやhookを実行せず、既存branch/pathは上書きしない。途中失敗した作業先は調査用に保持する。作成の最後に、filter driverを動かさずにindexへ各fileのstat情報を書き、作成直後の最初の`git status`が全fileを読み直さないようにする。出力の`indexStat`は、書けなかったら`skipped`（理由は`indexStatReason`）になる（書けた`refreshed`は出力に出さない。`createWorktree`の戻り値には残る）。出力は1行のJSONで、`repo`が作った作業先の絶対pathである（以後の`cd`・読取りに使い、globで推測しない）。作ったworktreeの`start`は、案内（`guidance`）とプロジェクト規約（`context`。規約が選ばれたときだけ`authority`）に絞る（全体は`start <worktree>`が出す）。`skipped`でも作業先は正しく、最初の`git status`が全fileを1回読むだけである。stat情報はfileとblobの一致で記録するため、利用者の`clean` filterを通すと内容が変わるfileも、変更されるまでcleanと表示される（fileのbyteはどちらの場合もblobと同じ）。元のcheckoutの`git status`に`.worktrees/`が出ないよう（`git add -A`で入れ子のworktreeを誤って追加しないよう）、作成時に、Gitの共通の管理領域（`git rev-parse --path-format=absolute --git-common-dir`）の`info/exclude`へ`/.worktrees/`を1行足す。このfileはこのcloneだけに効き、commitされない。`.gitignore`等の追跡済みfileは変えない。`git check-ignore`で`.worktrees/`が既に無視されていれば足さない（`.gitignore`・`info/exclude`・repoの`core.excludesFile`で判定し、利用者の全体設定のignoreは読まない）。`info`が無ければ作る。出力の`next`は、変更とtestをcommitした後に実行する`risk-check`のcommand（作業先と`<base>`を埋めた形。利用先では`.agent-skill-chain/bin/asc.mjs`）で、`start`が失敗した場合は出さない。出力の`worktreesExclude`は、足したら`added`（足したfileは`worktreesExcludeFile`）、既に無視されていれば`already-ignored`（出力には出さない）、projectの`!/.worktrees/`等の規則が無視を打ち消すため足しても効かなければ、足さずに`overridden`、確かめられないか書けなかったら`skipped`になる。`overridden`と`skipped`は理由を`worktreesExcludeReason`に示し、どちらでも作業先は作られる。この無視を外すには`info/exclude`からその行を消し、次の`worktree-create`で足し直されないよう、`.gitignore`または`info/exclude`に`!/.worktrees/`を書く。symlinkはsymlinkとして作り、submodule（gitlink）はgitのcheckoutと同じく空directoryにする。symlinkは、tree内の他のsymlinkを順にたどって解決した先が作業先の中にある場合だけ作る。targetが絶対path、作業先の外へ出る、`.git`を通る、32回たどっても解決しない（循環）、1023 bytesを超える、移植できない要素（`\`・`:`・末尾の`.`や空白・予約されたdevice名・`~数字`）を含む、またはtreeのentryを大文字小文字・Unicode正規化だけが違う綴りで指すsymlinkは、branchも作業先も作る前に、そのpathとtargetを示して止まる。作成後にも、実際のfile systemでlinkを1つずつたどり直し、外へ出るものがあれば、またはsymlinkの作成が途中で失敗すれば、作ったsymlinkを消して止まる（作業先とbranchは調査用に残る。消せなかったsymlinkはmessageにpathを示す）。Windowsではsymlinkを含むtreeを作成前に拒否する。作業先の外を指すlinkを通した書込みは、作業先のGit差分に現れず提出の確認で見えないためである。symlinkの名前が、大文字小文字・Unicode正規化を同一視して他のentryの親directoryや他のsymlinkと重なる場合も止まる。symlinkは他のfile・directoryをすべて書いた後に作るため、作成中の書込みがlinkをたどることはない。これ以外の種類のentryは、pathとmodeを示して止まる。独自規約の作業先はownerが作成して`run`へ渡せる。実行時は名前ではなくGitの実体、変更範囲、ContractとEvidenceを検証する。独自規約や過去の名前だけを理由に正常な作業を一律拒否しない。

### 既定branchへの直接commitをGitで保護する（明示選択）

利用者がこのrepositoryの既定branchへの通常のcommitを防ぐ場合は、保護するローカルbranch名を明示して `asc-v05 git-commit-guard <repo> --branch main` で設置先を確かめます。`--apply` を付けた場合だけ、Gitの共通管理directoryの標準 `hooks/pre-commit` にASCの保護を設置します。登録済みworktreeそれぞれの有効なhook pathを確認します。既存のpre-commit（編集済み・無効化済みのfileも含む）や `core.hooksPath` がある場合、または登録済みworktreeの設定を確認できない場合は、既存設定を保存して設置を断ります。既存hookの管理者による統合が必要な場合は、既存hookを維持したまま判断してください。

この保護は、指定branchへの通常の `git commit` をGit自身のpre-commitで止めます。標準hookを使うlinked worktreeにも作用し、通常の人のcommitにも同じ規則を適用します。専用の作業branchでは通常のcommitを続けられます。設定変更やASCの配布版の更新だけでは自動設置されません。保護対象branchを変更する場合や撤去する場合は、設置先のASCのhookを利用者が確認してから行います。ローカルの誤操作防止であり、GitHubのbranch protectionやHostの権限境界、ASCの既存のworktree・review-run・merge-checkの契約は別途維持します。

### Codexのsandboxで作業場所を作る

Codexを`workspace-write`のsandboxで起動すると、書込みを許した領域の中でも`.git`は読み取り専用になる。`worktree-create`は新しいbranchとworktreeの記録をGitの共通の管理領域（`git rev-parse --path-format=absolute --git-common-dir`の結果）に書くため、このままでは作成できない。`worktree-create`は、作成を始める前に、この領域の直下に確認用のファイルを作れるかを確かめる。作れなければ`Git metadata is not writable: <dir>`と対処を示し、終了コード1で止まる。このとき`.worktrees`もbranchも作らない。sandboxのほか、通常のファイル権限や読み取り専用のmountでも同じmessageになる。直下には書けるが、その下の`worktrees`だけを書けない場合は、次の節の確認で同じく作成前に止まる。`refs`だけを書けない場合は、これらの確認を通り、Git自身のエラーで止まる。その場合は、作業先の`.worktrees`が残り得る。

Agentに作業場所の作成とcommitまで任せる場合は、Codexをrepository root（main worktree。`git worktree list`の最初の行。linked worktreeの中の`git rev-parse --show-toplevel`はそのworktreeを返すため使わない）で起動し、この領域を`writable_roots`に加える。

```sh
codex -C <repo-root> --sandbox workspace-write -c 'sandbox_workspace_write.writable_roots=["<git-common-dir>"]'
```

値は、`worktree-create`のmessageが示す`writable_roots = [...]`をそのまま使う（Windowsのpathの`\`などはescape済み）。shellの引用が難しいpathは、`config.toml`の`[sandbox_workspace_write]`に書く。

- 加えると、Agentはrefs・hooks・configに加えて、同じcloneのすべてのworktreeとbranchの管理情報も書き換えられる。並行して動く別の作業にも及ぶ。hooksとconfigは、後で利用者が実行するGitの操作にも影響する。信頼できる作業だけに使い、作業後に`.git/hooks`と`git config --local --list`を確認する。
- Codexをworktreeの中で起動すると、そのworktree用の管理領域（`<git-common-dir>/worktrees/<name>`）が読み取り専用のままになり、共通の管理領域を加えてもcommitできなかった。repository rootで起動する。
- 書込みを許さない場合、Agentは作業場所の作成もcommitもできない。それらは利用者がsandboxの外で行う。
- Codexのsandboxの中（環境変数`CODEX_SANDBOX`がある）で`worktree-create`が成功すると、出力の`codexSandbox`がこの起動の行を実際のpathで示す。
- 実測はmacOS・codex-cli 0.169.0の`codex sandbox`と`codex exec`で行い、codex-cli 0.171.0の`codex exec -s workspace-write`で、repository rootでの起動はworktreeの中でcommitでき、worktreeの中での起動はできないことを確かめ直した。0.171.0の`codex sandbox`は`-P`（permission profile）が必須で、`:workspace`は`sandbox_workspace_write.writable_roots`を適用しない。LinuxとWindowsは実機がないため未確認である。ASCの同梱Codex Hostが起動するAgentの設定とは別の話である。
- 独立レビューの`host-session`は、このsandboxの中では完了しない（原因`host-sandbox`）。親のCodexが承認を求められる場合（対話のCodexで`approval_policy`が`on-request`等）は、同じコマンドだけを、`exec_command`の`sandbox_permissions: "require_escalated"`で実行ごとに利用者の承認を得てsandboxの外で実行する。macOS・codex-cli 0.171.0で、承認された実行は`host-session codex`・`host-session claude`とも完了した。`codex exec`はapproval policyが`Never`になり、この要求を拒否するため、利用者が自分のterminalで実行する（[原因の表](../skills/asc/references/host-session-details.md#経路が使えないときに利用者がすること)）。

### Claude Codeのsandboxで作業場所を作る

Claude CodeのBashをsandboxの中で動かすと、`.git`の直下に新しいfileを作ることと`refs`への書込みはできるが、`config`と`<git-common-dir>/worktrees`には書けない。`git worktree add`は新しいworktreeの記録をここに作るため、sandboxの中では`worktree-create`は成功しない。`worktree-create`は、作成を始める前にこの場所へ確認用のdirectoryを作れるかを確かめる。作れなければ`Git worktree records are not writable: <dir>`と対処を示し、終了コード1で止まる。このとき`.worktrees`もbranchも作らない。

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
- 実測はmacOS・Claude Code 2.1.323、試験用のHOMEで行った。LinuxとWindowsは未確認である。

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
    "repository": "owner/repo",
    "issue": 1,
    "branch": "fix/123-example",
    "baseBranch": "main",
    "workflowPath": ".github/workflows/test.yml"
  }
}
```

runtime-binにはhostが信頼するNode実行file等を用意し、`asc-v05 assets-inspect <directory>` でdigestを取得する。共有libraryはLinux検証環境の/usr・/lib等を使う。依存物が必要なら同様に固定し、`dependencies`へ `{source,digest,target:"node_modules"}` 等を指定する。検証中のmountは読み取り専用。CLIはnpm/composer installやinstall hookを自動実行しない。

許可pathは完全一致。変更数は最大500 tracked files。worktreeと移行のファイル展開はGit blobをストリームで書き出す。runtime・依存物は各inventory最大50,000 entries・512MiB。大きなprojectを黙って切り捨てず停止する。これらの上限があるため、任意規模の既存projectに対応済みとはしない。

不明な業務判断は `unresolved` に残す。認可・移行・公開契約は `risks` に `authorization` / `data-migration` / `public-contract` を指定し、設計・固有検証・[署名承認](OWNER_APPROVAL.md)を用意する。低リスクの自己申告だけから承認を生成する機能はない。

## 実行と停止

`asc-v05 run --snapshot /absolute/owner-request.json` を実行する。hostのprovider認証とGitHub認証はAgent tool環境へ渡さない。Agent起動前にhost dummyの読取り拒否・実体不変と、陽性対照付きloopback通信拒否を実測する。欠測・失敗なら起動せず、権限を緩めて再試行しない。Agentは必要な変更を作り、controllerが固定コマンドを隔離実行する。fresh Reviewerの具体的な指摘または検証失敗だけを、設定回数以内で修正へ戻す。

終了値0はDraft/CI成功、2はowner作業が必要、1は停止。stderrに進行JSON、stdoutに結果を返す。停止時の `blocked.artifact` はhost側診断資料を示す。usage欠測はnull。source・index・要求・base・権限の不一致を自動的に承認したり、隔離なしでやり直したりしない。

再開は同じ入力でrunする。ログを承認として読み込まず、現在のGitを検証し直す。同じ対象の既存Draftは再観測するが、別HEADのPRは勝手に上書きしない。owner署名はrunごとに取り直す。途中の候補変更を捨てない。

## 提出と移行の巻戻し

作成するのはDraft PRのみ。PRのrepo・branch・base・HEAD・状態を確認し、そのPRに結び付いた必要CIを待つ。merge・releaseは実施しない。CIの成功は、指定oracleを超える品質やASC旧版との完全同等性の証明ではない。

`asc-v05 migration-rollback <移行保存先>` は移行の選択記録だけを旧版へ戻し、元repoと新しい候補変更を保持する。旧パッケージの再インストール、PATHの変更、設定の復元は実行しない。実際の切戻しは旧版の再導入・入口の再選択と、変更した場合だけ設定commitのrevertで行う（[移行手順](MIGRATION_PLAN.md#migration-recovery)）。旧版の承認を復元せず、必要な再検証を要求する。利用者のCLI/Skill/CI設定を本番切替する機能はまだ含まれない。


## Host対応の現在地

`capabilities.host` はOS種別と実行候補かを返すが、隔離の証明ではない。通常Linuxでも各runの実検査を必須とする。WSLをLinuxと同一視しない。標準経路はOS名で拒否せず、現在のHostが提供する権限境界を使用する。snapshot経路の対応可否は選択したbackendの能力で決める。安全機能を省略するfallbackはない。

### 文書変更の扱い

利用者固有の文書規約がある場合はそれを優先する。ない場合の既定として、現在の方針は既存の正本文書へ集約し、通常の変更理由はPRへ記録する。進捗、方針の再説明、小さな実装判断のためにADRを追加しない。新しいADRは、後で失われやすい重要な判断について、既存文書・PRでは足りない理由と見直し条件を既存の変更説明へ示せる場合に限定し、そのための別文書は作らない。

実装担当は既存文書の更新を優先する。古い判断はGit履歴から必要時だけ参照し、全ADRを毎回の入力にしない。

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

複数worktree・複数Issueを同じHostセッションから扱ってよい。セッション全体を単一Issueへ予約しない。各実行のrepo・base・ContractとEvidenceを個別に検査し、別実行の拒否・保留を全体の拒否状態へ伝播させない。同じworktreeを次のIssueで使う場合も、新しい要求と必要な検証を与え、以前の承認を自動継承しない。別worktreeのレビュー流用、同じ作業領域への競合書込みを許可する意味ではない。

### 任意の実行予算

owner requestの`budget`に`maxAgentCalls`と`maxElapsedSeconds`を指定できる（各0〜1,000,000の整数、省略時はその上限なし）。run-goalではGoal全体で1つの予算を共有し、個別unitRequests内へのbudget指定は拒否する。実装・修復・独立レビュー・全体レビューの起動を数え、失敗した起動も返却しない。別のrun/Issueの拒否へ波及させない。

起動回数上限は新規Agent起動を拒否する。既に起動した処理、検証、レビュー済みのDeliveryを起動回数到達だけで取り消さない。時間上限は次の作業・Agent起動・Agent応答後・Goal統合の境界で停止する。Agentへは明示予算の残り時間を渡し、隔離preflightに使った時間を差し引いてモデル子プロセスの待機期限を設定する。preflight中に使い切った場合はモデルを起動しない。検証コマンドにもsnapshot準備後の残り時間（明示したverificationLimitsがあれば残予算との小さい方、両方未指定なら無期限）を渡す。通常・browser-cgroup両方に適用し、複数コマンドでは毎回残り時間を再計算する。ただしpreflight・snapshot準備・cgroup起動/後片付け・外部CI呼出しまで一括で強制終了する厳密な全体deadlineではなく、それらのtimeoutは別に存在する。失敗時もGit候補と診断は保持するが、未検証・未レビューの出力を提出しない。

結果の`budget`は当該実行の観測であり、承認や再開権限ではない。新しい実行では予算も新規になるため、複数実行にまたがる累積費用を制限したことにはならない。料金・tokens上限ではなく、Provider内部起動の数を保証するものでもない。継続/増枠はowner入力を更新し、有効なGit状態から再実行する。自動再試行で予算をリセットしない。

実装中に未確定のowner判断が判明した場合、workerは`{"status":"needs-owner","questions":["具体的な質問"]}`を返せる。Controllerは今回のworker出力をGitへ反映せず、`owner-work-required`と質問を返して停止する。snapshotは診断用に保持し、回答を新しいowner要求へ反映して再開する。repair前に存在した候補commitは保持するため、`candidateApplied:false`は今回出力の未反映のみを表す。質問やsnapshotは承認・検証Evidenceではない。通常の実装要約は引き続き承認として扱わない。

ソース観測には、リポジトリのbyte数・file数の固定上限はない。Gitの内容はまとめて読み、大きなblobはfile経由で扱う。ただし現在のControllerは観測した内容をメモリに保持するため、実際のメモリ・disk容量が運用上の制約になる。Agent snapshotでは、symlink・submodule・安全でないpath・大文字小文字だけが違う別名を引き続き拒否し、エラーにはpathとmodeを示す。`worktree-create`は、作業先の中にとどまるsymlinkとsubmodule（空directory）を作る。Hostが固定した依存物は別の検証資産の契約で扱う。任意規模の大きなrepositoryへの対応を保証するものではない。

## 配布版の更新・差し戻し

標準経路は冒頭の専用一時prefixから`project-assets`を実行し、プロジェクト内の同梱本体を更新する。snapshot ControllerのHostツール管理や任意の外部prefixを選ぶ場合も、候補worktree外に**ASC専用の新規directory**を版ごとに用意し、固定したlocal tarballを導入する。npmオプションは冒頭と同じものを使い、既存の共有prefixへinstall・uninstall・pruneしない。入口は`<asc-only-prefix>/node_modules/.bin/asc-v05`。NodeはHostが用意する。更新は新しい専用prefixを作り、差し戻しでは保持した旧tarballを別の新規専用prefixへ導入して明示的な参照先を切り替える。取得済みtarballとそのhashを保持する。全世界へのglobal installやcandidate側からの自己更新は行わない。

公開registry、他OS、v0.4のpolicy/Skill/CI変換、実行中プロセスのhot upgradeは、この更新手順の対象外である。既存プロセス終了後に切り替え、新しい実行では現在のContractとEvidenceを再確認する。これによって旧版のレビューや承認が新しい変更に引き継がれるわけではない。

### Agentの寿命管理

Providerは呼出しごとの一時user serviceで起動し、Controller専有pipeの切断・期限超過・終了時に同じcgroupの子孫を停止する。常駐ASC daemonやsession共通lockは作らない。Agentのファイル・通信権限は別のCodex sandboxで強制し、user service自体を隔離の証拠とは扱わない。user manager不在や停止未確認では安全停止し、process groupだけの方式へ退避しない。終了確認には最大3回×5秒の制御処理が追加され得るため、設定deadlineは後片付け込みの厳密なwall time上限ではない。

### ブラウザ向け検証資源（Linux限定・明示選択）

所有者のContractに `"verificationResourceProfile": "browser-cgroup-v1"` を指定すると、各検証コマンドを別のsystemd user一時サービスで実行する。既定の検証経路は変更しない。Linuxのuser service/cgroup v2が利用できなければ停止し、通常経路へ自動退避しない。Work UnitとGoalは同じプロファイルを使用する。

既定上限は実メモリ1 GiB、swapなし、256タスク、仮想アドレス8 TiB。既存のnamespace・通信・ファイル・環境変数隔離、明示したcommand timeout・CPU・file予算とプロトコル出力保護は維持する。大きな仮想アドレス予約を必要とするChrome向けであり、8 TiBの実メモリ使用を許すものではない。必要なブラウザ/runtimeは従来どおりownerがdigestで固定する。

実効command期限の時間超過は`executionError: ETIMEDOUT`と失敗終了値125で記録する。子プロセス消滅を確認できない場合は記録済み失敗への変換もせず停止する。

コマンドが0で終了しても、実行区間のOOM、メモリ上限到達、タスク上限拒否を検出したら不合格にする。各回の固有cgroupで記録するため、前の検証や別worktreeの拒否を引き継がない。終了時の子プロセス消滅、制限・identity、service停止とcgroup削除を確認できない場合も合格にしない。候補へcgroup管理・service manager socketは公開しない。管理者によるHost設定の一時変更まで防ぐ保証ではなく、Host管理者は信頼境界に含む。

既にownerが作成した候補の検証・独立レビューだけを実行するには、
`asc-v05 review --snapshot /absolute/owner-request.json`を使用する。入力形式とworktree検査は`run`と共通。
GitHubの要求を読み直す代わりに、候補外に置かれたowner要求の読込時点のContractを基準とする。
成功は`reviewed-candidate`であり、PR/CI成功や提出権限を意味しない。
実装・修復・push・Deliveryは実行しない。候補差分がない、検証失敗、レビュー指摘がある場合は停止する。
owner作成済みの`.agents`/`.codex`変更も対象にできるが、Reviewerへ有効な設定として配置しない。
隔離検証と、必要な場合にownerが指定した承認commandは実行される。

実行中の失敗では、Controllerが診断を生成できた場合、そのJSONをstdoutへ返す。
stderrのエラーと終了コード1は維持する。`status: blocked`は成功ではない。
呼出し側は終了コードとstatusの両方を確認する。診断JSONは必要なら保存できる。
入力検査などController開始前の失敗では構造化診断がない場合もあり、欠測をゼロと扱わない。

ASCが実行したGitの失敗は、`Git observation failed (exit status 128)`のように、操作の名前と失敗の種類（timeout、出力上限、起動失敗、signal、終了コード）だけを示す。Gitのstderrは、repository固有の設定値やremote URLを引用することがあり、エラー文はCLIを実行したAgentへ届くため、エラー文・イベント・`result.json`に含めない。エラー文の操作名（例: `Delivery Git push failed`、`Base is not an ancestor of HEAD`）から該当するGitコマンドを特定し、Git自身のエラーは利用者が同じrepositoryで手元で実行して確かめる（例: `git rev-parse HEAD`、`git status`）。pushの失敗はそのまま再実行するとASCの外で送信されるため、`git push --dry-run`や`git ls-remote`で確かめる。

Linux snapshot Controllerの検証コマンド出力には、通常経路はstdout/stderr合計、`browser-cgroup-v1`は各streamに1MiBのバッファ保護上限がある。超過時は`ASC_VERIFICATION_OUTPUT_LIMIT`で停止し、検証成功や修復対象のテスト失敗として扱わない。出力量を抑えて再実行する。これは実行時間などのowner指定予算とは別であり、現在のHostで実行する`worktree-verify`のコマンド出力にはこの上限を設けていない。

LinuxのProvider subprocessと隔離preflightの寿命管理は、上記「Agentの寿命管理」の呼出しごとのsystemd user service・cgroupとController専有pipeを使用する。Toolのfilesystem/network隔離は別のCodex profileが担当する。途中終了時のsnapshot・ログは残り得る。次の実行はGitの実状態から検証・独立レビューをやり直し、未完成ログを承認として使わない。

OwnerはContractの`verificationLimits`で検証の有限予算を指定できる。`timeoutMilliseconds`・`cpuSeconds`・`fileBytes` は未指定なら制限しない。指定する各値は正の安全整数で、時間はNodeタイマーの表現限界2147483647以下。未知keyや明示nullは拒否する（無制限はkeyを省略する）。Agentの出力・source容量・stdout上限・cgroupのpids・通信権限は変更しない。CPUはprocess単位、fileBytesは生成する単一fileの上限で、合計disk消費を保証するものではない。

検証設定はContract digestへ拘束し、変更後は以前のEvidenceを再利用しない。Goalの各Unitは親と同じverificationLimitsを継承する。実効timeoutはowner値と現在の残予算の小さい方。cgroupは実効timeoutに起動・観測猶予5秒、observerは10秒を加え、失敗時も固有unitをcleanupする。既定値を無断で拡大せず、実projectのbuild/full検証に必要な場合だけownerが明示する。

`verificationLimits.memoryBytes`は既定1GiB。明示指定は64MiB〜4GiBの1MiB単位に限定し、`verificationResourceProfile: "browser-cgroup-v1"`を必須とする。プロファイル名は互換性のため維持するが、buildやLintにも同じcgroup境界を使用できる。通常経路で指定を無視して続行しない。workerは実行前後の`memory.max`をowner値と照合し、swapなし・256タスク・固有unitのcleanupを維持する。メモリ上限到達・OOM・cleanup未確認は不合格。制限は一時サービス内の検証用cgroup（`tree`）だけに適用し、結果を報告するworkerは兄弟のcgroup（`observer`）で起動する（systemdの`DelegateSubgroup=`を使うため、systemd 254以上が必要）。cgroupのOOMは制限したcgroupの中からだけ犠牲者を選ぶため、workerは検証コマンドのOOMで強制終了されない。検証コマンドは`tree`へ移されてから起動し、移動を確認できなければ実行失敗として停止する。サービス全体にはworker分の余裕（256MiB）を加えた上限を別に設ける。この全体上限に達した場合はworkerも強制終了され得るが、観測失敗として停止し合格にはしない。検証コマンド自体がOOMで強制終了された場合も資源超過の不合格（125）とし、それ以外のシグナル終了は実行失敗として停止する。設定変更はContract digestに含まれ、各Unitが親より勝手に増枠することはできない。

低水準の`Controller` APIでは仮想アドレス上限1GiBも独立して適用される。memoryBytesは実cgroup上限であり、この別上限を引き上げる指定ではない。通常CLIの`AssetController`とbrowser-cgroup profileは既存の仮想アドレス上限8TiBを使う。実メモリ4GiB指定が、すべてのAPI経路で単一processに4GiB確保可能という意味ではない。

memoryBytesは検証unitごとの上限であり、Goal全体の合計上限ではない。並列検証では各unitの予算が同時に使用され得るため、ownerは並列数と合わせてHost容量に収まる値を指定する。セッション全体を予約・拒否する新しい共有状態は導入しない。

### Gitを参照する既存テスト

既存の検証コマンドが`git ls-files`・`git show HEAD:...`・対象commitそのものを必要とする場合、ownerは`contract.verificationGit: "shallow-head"`を明示できる。既定ではGitメタデータを含めずにソースfileだけを書き出す。選んだ方式はcontractに結び付けられ、Goalの各Unitで一致している必要がある。

この方式は、対象commit・そのtree/blob・indexだけを使い捨てのdirectoryに再構成する。元のGit directory、remote、local/global設定、hook、認証情報、branch、tagはコピーしない。生成された`.git`は検証中は読み取り専用である。commit自身のauthor・message・署名のメタデータは、そのまま残り伏せられない。親の履歴はなく（shallow、detached HEAD）、履歴との比較・branchの識別・indexへの書込みを必要とするコマンドには別の明示的な検証contractが要る。完全なrepository cloneではない。既存のnetwork・filesystem・processの制限は引き続き有効である。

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

**編集の直後の検査（Claude Codeでは導入時に既定で登録）**：`spec-check --hook`は、Claude CodeのPostToolUse hook（matcher `Edit|Write|MultiEdit`）として、Agentが仕様書を編集した直後に同じ検査を走らせる。仕様書とは、置き場の表を持つ`00_利用案内.md`と、その隣の`details/`の下のMarkdownである。編集したfileから上へ、project directoryの中だけを探す。伝えるのは、場所に編集したfileを含む検出と、その検出の他のfile側の場所である（`00_利用案内.md`の編集では全件）。他のfileだけにある既存の検出は、編集のたびには伝えない。伝える文は、検出の事実（file・行・ID・値）と、判断が要ること（どちらを正本に残し、他を参照に置き換えるか等）を分けて書く。検出が無ければ何も伝えない。toolを止めず、仕様書以外の編集・雛形の構成でないproject・検査の失敗では何も出さずに終わる（終了コード0）。入力を待つ時間は最大5秒で、登録のtimeout（10秒）を超えると、Claude Codeがhookを打ち切り、toolの結果はそのままで作業が続く。

登録と辞退は[変更の直前の案内](#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)のhookと同じ扱いである。`project-assets`の差分表示が、`.claude/settings.json`の`hooks.PostToolUse`へ次の1項目を足す案を`specHook`として示し（commandは、入力に`/details/`（Windowsでは`\details\`）か`00_`の後に`.md"`が続く文字列が無ければ、Nodeを起動せずに終わる。コードやREADME.mdの編集で足す時間を小さくするため）、`--apply`は、まだ採用も辞退もしていなければそれを適用する。登録しない場合は`--no-spec-hook`を付けて`--apply`する（辞退として記録し、以後は提案しない）。採用後に止める場合は、この1項目を消す（配布記録により再追加されない）。`uninstall`は、ASCが足したこの項目も取り除く（ASCが足したhookの項目が1つでも欠けていれば、どれも外さず`retained`に示す）。`retained`に示された項目は撤去の後に存在しないlauncherを呼ぶので、`.claude/settings.json`を開いて`edit-context --hook`・`spec-check --hook`・`resume-context --hook`を含む項目を手で消す。ASCが配置した`.agent-skill-chain/`の下の雛形の写しは検査しない。hookの前段はHostが入力を閉じることを前提にしており、閉じないHostでは編集ごとに登録のtimeout（10秒）まで待ちうる。

```json
{"hooks":{"PostToolUse":[{"matcher":"Edit|Write|MultiEdit","hooks":[{"type":"command","command":"i=$(cat); case \"$i\" in *'/details/'*'.md\"'*|*'\\details\\'*'.md\"'*|*'00_'*'.md\"'*) printf '%s' \"$i\" | node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" spec-check --hook 2>/dev/null;; esac; :","timeout":10}]}]}}
```

hookの無いHost（Codex等）では、Agentが仕様書を書き換えた後に`spec-check`を実行して結果を読む（雛形の`00_利用案内.md`の書き方にある）。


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

最初のコマンドは読取りのみで、作成・更新・管理済みHost入口の削除予定と競合をJSON表示する。`registeredHosts`が継続更新するHostを示し、`changes`の`kind: "host-entry"`と`host`で入口を、`kind: "host-agent"`でClaude Codeの独立レビュー用サブエージェント定義（`.claude/agents/asc-independent-reviewer.md`。Claude Codeを登録した利用先では、それを含まない版からの更新で新しく作られる）を、本体資産（`kind: "asset"`）から区別する。廃止入口は`action: "delete"`、`afterSha256: null`となる。`--apply`を指定すると、現在の配布パッケージから次の資産を配置する。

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

前回配布時の内容から変わっていない資産だけを更新する。記録にない既存ファイルは内容が配布版と同一でも採用しない。利用者が編集・削除した配布資産も、編集内容が次版と同一でも、競合を表示して一切適用しない（終了コード2）。強制上書きオプションはない。競合は利用者の編集内容を確認して解決し、再度差分を確認する。編集済みの廃止ファイル（配布から外したと列挙された旧ファイル）が競合で停止した場合は、そのファイルを利用先の外へ退避してから再実行する。ファイルが無ければ配布記録から外れ、更新が進む。旧v0.4の同名ファイルも自動的にASC所有とみなさない。

`project/`、利用者作成の仕様書、カスタム雛形、アプリコード、他worktree、Git indexは変更しない。新しい配布版からなくなった本体・本文・資料は自動削除せず`retained`に表示し、元の配布時hashを保持する。例外は、登録Hostの管理入口と、配布から外したと配布パッケージが列挙する旧ファイルで、どちらも配布からなくなり、記録した配布時hashから未変更の場合だけ自動削除する（差分表示にも`action: "delete"`で出る。編集済みなら競合として停止し削除しない）。同居する利用者ファイルやディレクトリを再帰削除しない。入口の削除で空になったディレクトリはGitの適用で取り除かれる場合がある。`retained`の資産が不要なら実ファイルの差分を確認して別途削除する。適用はcommit・pushを行わない。Git管理下ではGit差分でレビューし、必要ならその変更だけを戻せる。非Gitでは実ファイルの変更内容を確認し、復元が必要な場合は利用者が保持したバックアップを使用する。

通常の更新でも配布記録に登録したHostのSkill入口を同期する。未登録Host・AGENTS.md・権限設定は変更しない。Hookは、Claude Codeを登録した利用先で、まだ採用も辞退もしていなければ`.claude/settings.json`へ`edit-context`・`spec-check`・`resume-context`・`secret-guard`・`delegation-stop`・`prompt-context`の各1項目を足し、CLAUDE.mdへ読む契機の塊を追記する（どれも差分表示に出て、`--no-edit-hook`・`--no-spec-hook`・`--no-resume-hook`・`--no-secret-guard-hook`・`--no-notify-hook`・`--no-delegation-stop-hook`・`--no-prompt-context-hook`・`--no-read-trigger`で辞退できる。ある項目を辞退していても、別の項目は辞退とみなさない）。`notify`の1項目は既定では足さず、`--notify-hook`を付けたときだけ足す（opt-in）。Skillは相対参照とruntime.jsonの版を共有する。同梱本体も共有すれば別Host・clone・worktreeでのASC再導入やASC_CLI設定は不要。外部prefixを明示選択する場合だけ、版別prefixとASC_CLIを使用する。共有資産の再生成は不要。実行中のAgentや別の更新処理と同じ利用先で並行編集しない。中断・I/Oエラー時はworktreeを確認する。復元未完了のエラーでは更新前のバックアップから対象資産と記録を復元してから再度previewし、途中状態を成功と扱わない。競合を自動解消するresetは行わない。正常な別worktreeの変更だけで更新を拒否することはない。


配布資産も前の候補へ戻す場合は、保持した旧tarballを新しい専用一時prefixへ導入してから、そのCLIで`project-assets <project-directory>`の差分を確認し、`--apply`する。利用者が編集した資産は差し戻し時も競合として停止する。本体・本文・資料のうち旧版にない資産は、旧版の配布から外したと列挙された旧ファイルを除き自動削除しない。このHost同期に対応したCLIなら、その版にない未編集の管理入口は差し戻しでも削除する。旧CLIの登録・削除挙動はその版のhelpと手順で確認する。CLIの再インストールだけでプロジェクト内の資産が戻ったとは扱わない。CLAUDE.md（またはAGENTS.md）にv2の読む契機の塊（`<!-- asc:read-trigger v2 -->`）を採用したまま、v2を知らない版へ戻す場合は、採用済みの塊を旧CLIが書き換えないので、所有者がその塊だけを旧版の文例（Skillを先に呼ぶv1の塊）に手で置き換える（CLAUDE.mdの他の部分は変えない）。置き換えないと、v2の塊に従って`asc` Skillを呼ばずに`worktree-create`から始め、旧版の`worktree-create`は入口の規則もSkillの案内も出さない。

版の固定と更新の判断：利用先の`.agent-skill-chain/runtime.json`と同梱本体の版は、選んだtarballで`project-assets`した版のまま保たれる。上流のreleaseが出るたびに追従する必要はなく、作業中のIssue・PRの途中では版を上げずに検査を確定してよい。ただしセキュリティ修正を含むreleaseは例外で、作業の途中でも利用者に示し、取り込みを優先する。そのほかに版を上げるのは、必要な修正や機能があるときに利用者が選ぶ。版を上げたら、`project-assets`の差分表示で変わった規則と本体を確かめる。完了済みの作業の検査はやり直さない。更新後の作業では、変わった規則と、変わった本体（CLI）に依存する検査を見直す。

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

v0.4 runtimeへの復帰、実行中の更新、任意の設定変換は保証しない。

### 軽い道（既定で有効）

小さく低リスクな変更で独立レビューを省く。既定で有効で、対象はtestの領域の外にある文書だけの変更（`.md`・`.txt`・`.rst`・`.adoc`。dotfileを除く）である。コードを含む変更は、設定によらず常に通常の道（独立レビューあり）になる。設定のfileでは、軽い道を止める・保護pathを足すほか、`review-run`等が使うtestの命令（`testCommand`）を宣言する。PRのmerge先branchに次の1行のfileをcommitする（`testCommand`の`npm test`はプロジェクトのtestの命令に置き換え、argvの配列で書く。shellは通らない）。設定はmerge先branchのcommitから読むため、作業branchで足しても効かず、手元のmerge先branchが古いと古い設定で判定するため、最新にしてから`--base`に指定する（出力の`config`に読んだ設定の状態が出る。mergeの時点では`merge-check --light`がPRのbaseで判定し直す）。fileが既にあれば上書きせず、`enabled`と`testCommand`だけを書き換える（`protectedPaths`・`deployOnMerge`等の他のkeyを消さない）。無いときだけ次の命令で作る：

```sh
mkdir -p .agent-skill-chain && [ ! -e .agent-skill-chain/light-path.json ] && printf '%s\n' '{"enabled": true, "testCommand": ["npm", "test"]}' > .agent-skill-chain/light-path.json
```

- 変わるもの：提出の直前に`risk-check`が`light`と判定し、Agentも通常の道へ上げる理由が無いと判断した変更だけ、独立レビューを省いて提出・mergeできる（PRに`ASC path=light`の1行を残す）。判定の条件と、通常の道へ上げる条件は[軽い道](../skills/asc/references/light-path.md)にある。
- 変わらないもの：hook（変更の直前の案内・再帰削除の拒否・外部変更の確認・秘密の値の停止等）、入口・Skill・CLAUDE.mdの読む契機、CI、mergeの許可、`merge-check`（`--light`で軽い道の条件を確かめ直す）。コード・設定・data・dotfileを含む変更、testの領域のfileを足す・変える変更、認証・権限・秘密・課金・依存・CI・deploy・Agentへの指示file等の保護pathに触れる文書の変更、削除・rename、変更が大きいもの、判定できないものは、常に通常の道（独立レビューあり）になる（条件は[軽い道](../skills/asc/references/light-path.md)）。
- 注意：`testCommand`は`.gitignore`に無い成果物を残さない命令にする。`merge-check`は検証を実行しない。必須CIにtestを含めるか、必須checkが無い場合は上記の`local-check`で証拠を取る。
- testの件数の行：`review-run`は、`--test-command`の命令がexit 0でも、出力にtestの件数の行が無ければ検証を「未確認」としてReviewerに伝える。exit 0以外は、件数の行によらず成功にしない。minitest以降の形は、失敗・errorが0で、skip・pending等を除いて実行したtestが1件以上の行だけを読み、同じlogにそれらのrunnerの失敗を数える行（`Tests run: 3, Failures: 1`・`FAIL`・`Failed!`等）があれば読まない。node:test・TAP・Jest・Vitest・pytest・cargo testの形は、件数の行の失敗の数を確かめない（成功かはexit 0で決まる）。認識する件数の行は次の形である（例。数・package名・時間は違ってよい）。件数の行が無いときは、`review-run`の出力にこの例とlogの最後の数行が出る（`review-run --help`にも同じ例がある）。
  - `ℹ tests 21`（node:test）、`# pass 21`（TAP）、`Tests: 21 passed, 21 total`（Jest・Vitest）、`21 passed in 0.12s`（pytest）、`test result: ok. 21 passed; 0 failed`（cargo test）
  - `21 runs, 40 assertions, 0 failures, 0 errors, 0 skips`（minitest）、`21 tests, 0 failures`（ExUnit等）、`21 examples, 0 failures`（RSpec）、`ok  example.com/pkg 0.012s`（go test。`[no tests to run]`の行は読まない）、`OK (21 tests, 40 assertions)`（PHPUnit）、`Tests run: 21, Failures: 0, Errors: 0, Skipped: 0`（JUnit・Maven）、`Passed!  - Failed: 0, Passed: 21, Skipped: 0, Total: 21`（dotnet test）
  - runnerの件数の行がこれらと違うprojectは、`light-path.json`の`testCountPattern`にその行の正規表現（JavaScriptの`RegExp`。行の先頭1000字に当てる）を宣言する。例：`{"testCountPattern": "^All [1-9][0-9]* checks passed$"}`。`testCommand`と同じくmerge先branchの宣言だけを読み、作業branchで足した宣言は使わない（変更が自分の検証を緩めないため）。空でない文字列でない・正規表現として不正・空の行に一致する宣言では、testを実行せずに止まる（再確認でも同じ）。照合は別のprocessで行い、10秒で終わらなければ検証の成功として扱わずに止まる。失敗した試験を数える行には一致しない形にする。
  - 初回の`review-run`の検証が件数の行の無い「未確認」だった鎖に限り、再確認で`--test-command`に件数の行を出す命令を渡すと、その命令で検証し、差し替えた事実と新旧の命令を再確認の依頼に入れてReviewerが読む（以後の再確認も新しい命令で検証する）。差し替えはHEADが変わった再確認で行う（HEADが同じ呼出しは前回の結果を出すだけで、命令を実行しない）。初回の検証が成功した鎖と、差し替えた命令が件数の行つきで通った鎖では、再確認は記録した命令で検証する（検証を黙って狭めないため）。この鎖の再確認に別の`--test-command`を渡すと（初回の後に足した、質問に答える試験等）、記録した命令を置き換えずに、その後に渡した命令も実行し、両方の命令と結果を再確認の依頼に入れてReviewerが読む。どちらかが失敗すれば検証は失敗する。足した命令は、その回の再確認だけで実行する（鎖の命令は変えない）。ただし、記録した命令を今のASCのguardが止める鎖（旧版で記録した命令を、更新したASCのguardが読み切れない等）は、記録した命令を実行できないので、初回の結果によらず、再確認で`--test-command`に渡した命令で検証し、新旧の命令と差し替えの理由（guardが止める）を再確認の依頼に入れてReviewerが読む。`--test-command`を付けずに実行すると、testの前に止まり、付ける命令を示す。記録した命令をguardが止めない鎖では、今までどおり差し替えない。鎖を引き継ぐ新しい初回（再確認の上限の後の`--restart`の自動起動、失敗した再確認の引継ぎ）も同じく、記録した命令をguardが止めるときだけ`--test-command`の命令に差し替え、新しい鎖はその命令で検証する。引き継ぐ初回の検証の命令は、baseの`testCommand`の宣言、無ければ鎖が記録した命令で、作業のbranchが足した宣言は使わない（その後の再確認が実行する）。差し替えた鎖を、この差し替えを持たない版へ切り戻すと、その版は初回の命令で検証する。切り戻す場合は、新しい初回のレビュー（`--restart`）から始める。
- 止めるには、`"enabled": false`にする（fileを消すと既定の有効に戻る）。
- 同じ`testCommand`を、指摘の解消の機械確認`probe pre`・`probe post`も使う（`enabled`によらない。影の運用で、記録するだけでレビュー・`merge-check`の判定は変えない）。初回レビューか1回目の再確認でHighかMediumがあり、対象commitに`testCommand`の宣言があるときだけ、`host-session`は`result.txt`の判定行直前の「ASCの是正」の行に両コマンドを添える。是正前に反例のtestだけを足し、commitせずに、`id`に指摘ID、`selector`に`相対path::test名`を設定して`probe pre`を実行する。初回の目録の指摘に`sameKind`（同じ種類の箇所）があれば、箇所ごとに`--where <箇所>`付きのtestを足すか、要求の外なら`--not-applicable <id>:<箇所> --reason <理由>`を渡す（理由が次の再確認の依頼に入るのは、`--review <そのレビューの出力先>`を付けたときだけ）。是正をcommitしてから`probe post`を実行する。node:test・jest・vitest・pytestで同じtestが是正前にassertで失敗し、是正後に通ったことを確かめて`closures.json`に残す。testも理由も無い箇所が残る指摘は閉じず`partial`とする。宣言が無い・対応外のrunner・判別できない結果は、AIの再確認へ回す。使い方は`probe --help`にある。
- `host-session`の再確認（`--previous-review`）は、起動の前にHEADの`testCommand`を1回実行する（`enabled`によらない）。失敗すれば何も書かず・起動せずに終了1で止まり、再確認の回数は消費しない（直してcommitすれば同じコマンドで起動できる）。宣言を読めない・commandを起動できない場合も同じく止まる。上限（次の行の`testTimeoutMs`。baseから読み、既定30分）を超えた場合と、Windowsで起動できない場合（`npm`等の`.cmd`はshellなしで起動できない）は、警告して起動する。このとき検証は未確認として、`status.json`の`recheckTest`と、Reviewerへの依頼と、`review-run`の記録に残る。合格とは扱わず、merge-checkは`local-check`かCIで、試験を最後まで流した結果を求める。時間切れの警告は、使った上限・経過時間・延ばし方を示す。`review-run`で始めた鎖を`review-run --pre-commit` → commit → `review-run`の順で流すと、`review-run`がこのHEADで試験を済ませるので、この再確認の前のtestは重ねて実行しない。
- commitの前だけの短い検査：`review-run --pre-commit`は、既定ではcommitの後のレビューと同じ全体のtest（`testCommand`または`--test-command`）を作業treeで流す。全体のtestが長く、小さなcommitのたびに待てないprojectは、merge先branchの`light-path.json`に`preCommitCommand`（argvの配列。例：`{"testCommand":["make","verify"],"preCommitCommand":["make","lint","unit"]}`）を宣言すると、`--pre-commit`は全体のtestの代わりにそれだけを流し、合格すればcommitできる（`testConventionCommand`は今どおり先に流す）。この合格はcommitを通すためだけに使い、レビュー・`local-check`・`merge-check`の証拠にしない。全体のtestは、commitの後の`review-run`がレビューの前にHEADで流し、push前の`local-check`も`testCommand`を流すので、mergeの前には今どおりHEADでの全体のtestの合格が要る（commitの後にレビューを続けないcommitだけが速くなる）。`testCommand`と同じくmerge先branchの宣言だけを読み、作業branchで足しても効かない。argvでない宣言では止まり、guardが止める命令（取り消せない削除・本番の変更等）は実行しない。宣言しなければ今と同じ。`host-session`の再確認の前のtestは、同じtree・同じ`testCommand`で合格済み（前回の再確認の前のtest、または全体のtestを流した`--pre-commit`）で、worktreeに未commitの変更が無ければ流し直さない。
- `review-run`が実行するtest（`testCommand`・`--test-command`・`testConventionCommand`）の上限は既定30分で、`testTimeoutMs`（ミリ秒の整数。`60000`〜`14400000`、1分から4時間）で変えられる。例：`{"enabled":false,"testCommand":["npm","test"],"testTimeoutMs":3600000}`。`testCommand`と同じくmerge先branchのcommitから読み、作業branchで足しても効かない（レビューを受ける変更が自分の上限を延ばせないようにするため）。範囲外・整数でない値は、testを始める前に止まる。正しいが遅い試験が負荷のある手元で毎回打ち切られ、再確認が鎖の命令を変えられずに進めない場合に使う。時間切れの出力は、使った上限と経過時間を示す。`host-session`の再確認の前のtest（上の行）と`local-check`の上限にも、同じ値と既定が効く。時間切れを避けるために、変更が届く試験だけを選んだ命令を`--test-command`に渡さない（commitの前の合格は独立レビューと`merge-check`の証拠として再利用されるので、選んだ試験だけの合格は証拠を狭める。選んで流すのは、編集の途中で自分で回す確認に限る）。
- `review-run`・`local-check`・`host-session`の再確認の前のtestは、testを自分のprocess groupで動かす。止める合図（Ctrl-C・SIGTERM・SIGHUP、呼出し元が消えた時）を受けると、testのgroupへSIGTERMを送り、groupが空になるまで猶予の間だけ待ち、残った物にSIGKILLを送る。猶予の間に2度目の合図を受けると、すぐSIGKILLを送る。猶予は既定で最長3秒で、`testStopGraceMs`（ミリ秒の整数。`1000`〜`120000`、1秒から2分）で延ばせる。例：`{"enabled":false,"testCommand":["make","verify"],"testStopGraceMs":30000}`。testが別のprocess groupで動かした子を、SIGTERMを受けてから止めるのに3秒より長くかかる場合に使う。`testTimeoutMs`と同じくmerge先branchのcommitから読み、作業branchで足しても効かない。範囲外・整数でない値は、testを始める前に止まる。`review-run`・`local-check`が時間の上限で打ち切る時の猶予（10秒）も、この値の方が長ければこの値になる。`host-session`の再確認の前のtestは、宣言しなければ今までどおり止める合図ですぐSIGKILLを送り、時間の上限でも猶予を待たない。process groupの無いWindowsには効かない。
- testを動かすprocess（helper）がSIGKILLで止められた場合（呼出し元のgroupごとSIGKILLされた場合を含む）も、testは残らない。helperは開始時に、別のsessionで見張りのprocessを1つ起動しておく。見張りはhelperが消えたことを知ると、testのgroupへSIGTERMを送り、猶予（helperが先にSIGTERMを送っていれば、その残り）の後にSIGKILLを送る。利用者がすることは無い。ただし、helperが消えてからtestが止まるまでに、最長で猶予と5秒かかる。見張りもSIGKILLされた場合は止められない。
- 同じ機械で同時にtestを流す数に上限（枠）を付けられる。既定では付けない（枠を使わない）。環境変数`ASC_TEST_SLOTS`に1以上の数を指定すると、`review-run`・`local-check`・`host-session`の再確認がtestを始める前に枠を取る。枠が埋まっていれば、待っている理由と、ほかに待っているrunの数をstderrに出して待つ。空いた枠は先に見つけたrunが取り、待つ順番は決めない。並行するAgentが全部の試験を同時に流してどれもが遅くなる機械で、利用者が自分で有効にする。実測では、3本を同時に流したとき、落ちた件数は枠の有無で変わらず、合計の時間は枠ありの方が長かった。枠を待った時間とtestにかかった時間は、testの結果の行と`verification.json`の`timing`、`local-check`の記録（`slotWaitMs`・`testMs`）に別々に出る。`review-run`の再確認で`host-session`が宣言されたtestを流した場合、そのtestの時間は`verification.json`の`recheckTiming`に、`timing`とは別に出る。`host-session`を直接実行した場合、再確認の前のtestの時間と枠の待ちはstderrの行にだけ出る（`verification.json`は`review-run`が書く）。待つ時間はtestの上限（`testTimeoutMs`）に含めない。設定は利用者ごとの環境変数で、projectには書かない：`ASC_TEST_SLOTS`（同時に流す数。既定`0`で枠を使わない。同じ機械のrunはすべて同じ数を使う）、`ASC_TEST_SLOT_WAIT_MS`（待つ上限。既定2時間。超えるとtestを始めずに理由を付けて止まる。testの失敗ではない）、`ASC_TEST_SLOT_DIR`（枠のdirectory。既定は一時directoryの`asc-test-slots-<利用者>`。同じ機械のrunはすべて同じ場所を使う）。枠ごとに決まった名前のdirectoryを1つ置き、runは自分の記録を入れたdirectoryをその名前へ移して枠を取る。移すのは枠が空のときだけ成功するので、同時に取ろうとしても1つのrunだけが取れる。枠を持ったprocessが終われば（強制終了を含む）、次のrunがprocess番号と開始時刻で確かめ、終わったrunの記録だけを消して枠を取る。読めない記録は、持ち主が生きている場合に備えて枠を持ったままとし、消さない。枠が決めるのは同時に試験を流すrunの数で、各runの中の並列数は変えない（runnerの既定の並列数で流れる）。枠の中で起動したASC（testが呼ぶ`review-run`等）と、node:testの試験の中で起動したASCは、枠を取らない（自分のrunが持つ枠を待たないため）。
- 更新するときの注意：この版から既定で有効になった。設定のfileが無い利用先でも、文書だけの変更は独立レビューを省けるようになる（コードの変更は省けない）。使わない利用先は、更新の前にmerge先branchへ`"enabled": false`をcommitする。promptや許可リストとして実行時に読む文書（`prompts/*.md`等）があれば、`protectedPaths`に宣言する。

### 配布資産を撤去する

`uninstall <project-directory>`で削除予定を確認し、`--apply`でASCの管理資産と登録したHost入口を撤去する。Git管理済みの対象では専用worktreeを使う。実行前に同じ利用先のAgent・更新処理を止め、正常な配布資産と`distribution.json`をcommitまたは利用先の外へバックアップする。

```sh
node .agent-skill-chain/bin/asc.mjs uninstall "$PWD"
node .agent-skill-chain/bin/asc.mjs uninstall "$PWD" --apply
```

既定のpreviewは何も変更しない。JSONの`changes`が削除候補、`conflicts`が停止理由となるpath、`recordPresent`が配布記録の有無を表す。競合があればpreview・applyとも終了値2、不正な記録や安全でないfilesystemは終了値1で停止する。`--apply`も毎回全対象を再検証する。強制削除オプションはない。

削除対象は、実行している信頼済みASC packageの配布一覧または明示した過去の配布path一覧に含まれ、利用先の配布記録に保存されている未編集ファイルだけ。Host入口は既知の生成形式も検証する。利用先の記録へpathとhashを追加しただけで、任意のファイルが削除対象になることはない。対象の編集・欠落・所有不明が1件でもあれば全体を停止する。symlink・hardlink・曖昧なUnicode別名・不正pathも拒否する。setuid・setgid・stickyの特殊な権限ビットが付いた管理ファイルや配布記録も、削除前に全体を停止する。削除を始める前に全件を検証し、個別削除の直前にも状態を再確認する。

`AGENTS.md`・`CLAUDE.md`、`project/`、アプリ、作成済み仕様書、独自Skill・reference、設定・Hook、記録外ファイル、共有node_modules、空ディレクトリは保持する。例外は、ASCが`.claude/settings.json`へ足した`edit-context`・`spec-check`・`resume-context`・`secret-guard`・`notify`の項目で、fileが2 spaceのJSONの形のまま足した項目がそれぞれちょうど1つあれば最初に取り除き（ASCが作ったfileで他に何も無ければfileを削除する）、そうでなければ`retained`に示す（消えたlauncherを呼び続けないため）。ディレクトリの再帰削除・glob削除・npm操作は行わない。配布記録は対象ファイルを削除した最後に削除する。正常終了すると同梱CLI自体もなくなるため、起動確認は再導入後に行う。

記録がなければ`recordPresent: false`とnoticeを返し、何も削除しない。これは孤立した旧資産まで消えたという意味ではない。同梱CLIがない状態で再確認する場合や旧CLIにuninstallがない場合は、取得・照合した新しいtarballを新規専用一時prefixへ導入し、そのCLIで対象projectの`uninstall`を実行する。再導入は通常の`project-assets`手順を使う。

配布一覧から廃止された旧ファイルは、信頼済みpackageが既知として列挙したpathだけを扱う（通常の更新で自動削除されるのも、この列挙済みのpathだけ）。未知の旧資産が記録に残っていれば全体停止する。利用者側で削除を通すために配布記録や実行packageの一覧を書き換えない。対応した信頼済み版を使用するか、保存済みの正常な配布物と照合して個別に復旧する。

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

Codexではオプションを置き換える。両方指定して登録することもできる。登録対象は配布inventoryに含まれる全Skill（[目的別一覧](../skills/README.md)）。各入口は`.agent-skill-chain/skills/<name>/SKILL.md`を相対参照する。入口のname/descriptionがHostの発見・選択に使われ、選択後は入口の指示で共有本文を読み、必要なreferencesだけを本文のディレクトリ基準で読む。`asc`の入口だけは共有本文そのものを埋め込む（相対参照は入口の位置へ書き換える）。Skillを呼ぶとその結果として本文が届き、共有本文を読み直す往復が要らない。本文にHostが呼出し時に展開する構文や書き換えない参照の形があるときは、ほかのSkillと同じ相対参照の入口になる。ASC CLIがモデルへ全Skillを強制注入する仕組みではない。

利用者はClaude Codeで`/migration-assurance`、Codexで`$migration-assurance`のように明示して依頼できる。自然言語からの自動選択はHostとモデルに依存する。認識されない場合は新しいセッションで登録先を確認し、共有本文のパスを明示して読ませる。登録だけで本文読込みや実作業の成功を保証しない。

Claude Codeを登録すると、独立レビュー用のサブエージェント定義`.claude/agents/asc-independent-reviewer.md`（`tools: Read, Glob, Grep`だけ）も配置する。使い方と使える条件はASC Skillの`references/host-session-details.md`の「Claude Codeのサブエージェントで行う」を参照する。所有・競合・削除の扱いは次の入口と同じで、編集した定義は競合として現れ、`host-session claude-subagent`も使用前に止まる。

未登録の同名fileは配布内容と同一でも競合となる。利用者が編集・削除した管理入口も、更新・廃止のどちらでも競合として全体を停止する。編集内容が次版の内容と一致しても無断採用しない。配布対象外のSkill・ユーザー全体の設定・AGENTS.md・権限は変更しない。Hookは、Claude Codeを登録した利用先の`.claude/settings.json`へ、差分表示した`edit-context`と`spec-check`の各1項目だけを足す（辞退できる。[変更の直前の案内](#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)。`edit-context`のhookが[再帰削除の判定](#取り返しのつかない再帰削除を止める)・[外部を変える操作の確認](#外部を変える操作を確認つきにする)も行う）。通常更新で登録済みHostの入口を追加・更新し、未編集の廃止入口だけを削除するため、登録オプションの再指定は不要。登録していないHostの入口は作らない。

隔離環境や別PCでは、登録入口だけでなく`.agent-skill-chain/skills/`の本文・referencesとASC実行本体をまとめて配置する。コンテナへHostのホームディレクトリ全体を渡す必要はない。プロジェクトをGitで共有する場合は必要なHost入口も共有し、その隔離環境内でHostを起動して認識を確認する。設定でSkillを無効化した環境や参照先をmountしていない環境は、配置済みでも利用できない。

登録入口は共有のname/descriptionを扱う。起動制限やtool権限等の未対応metadataを黙って落として登録しない。Codex用の表示情報は共有正本に保持し、薄い入口には複製しないため、そのUI表示の適用は保証しない。表示情報と起動policyは別であり、未対応policyがあれば登録は停止する。

`distribution.json`の`registeredHosts`にHost選択、`hostEntries`に管理入口、`files`に配布時hashを保存する。新旧どちらの記録でも、記録済みhashと既知の生成入口形式・本文の記録から所有を証明できる入口だけを管理する。パス名や`hostEntries`への列挙、任意の内容のhash一致だけでは、利用者ファイルを廃止入口として削除・更新しない。旧記録（`files`のみ）からも、この証明を満たす登録だけを引き継ぐ。入口も対応する本文も編集・欠落して所有を確認できない旧記録は競合として停止するため、更新前の正常な記録・資産を確認して復元する。ASCの管理記録にない旧入口は削除しない。保持した本体・本文の配布時hashは更新時も引き継ぐため、同名資産の再導入でも利用者編集を検出する。配布パッケージと更新前の正常な記録を所有判定の根拠として信頼する。生成形式の照合は真正性の暗号学的な証明ではなく、記録と正本が整合するよう丸ごと改変された場合まで保証しない。配置後はHostの新しいセッションでSkillの認識と参照先を確認する。ファイル配置・リンク整合性の試験は、実Hostによる自動発見や実モデルでの実行成功とは区別する。

LinuxのCodex CLI 0.153.4では、通信を遮断した`app-server`の`skills/list`で、ASCの入口がrepoスコープの有効なSkillとして認識されることを確認した。同じHostプロセスから別の未登録worktreeを照会すると、そこにはASC Skillが現れない。これはローカル一覧取得の実測であり、IDE・Claudeでの認識や、モデルがSkillを選んで開発を完走することの実証ではない。

## コードグラフの検査（任意）

`asc-v05 code-graph check <repo> [--output-dir <new-directory>]` は、プロジェクトが用意した抽出器（ソースを構文として読む普通のプログラム。AIは使わない）でソースから点と線を取り出し、抜けと矛盾をSQLで検査する。導入は選べる。`.agent-skill-chain/code-graph.json` が無いprojectでは、ASCのほかの命令はコードグラフに触れない。この命令を直接呼んで設定が無ければ、合格にせずexit 1で止まる。

```json
{
  "schema": "code-graph-config/v1",
  "extractors": [
    { "name": "backend", "command": ["node", "scripts/code-graph/backend.mjs"], "covers": ["src/**/*.ts"], "timeout_seconds": 120 }
  ],
  "ignored": [{ "files": "docs/**", "reason": "動くコードではない" }],
  "annotated": ["src/**/*.ts"]
}
```

- 抽出器は書いた順に、引数の配列で（shellを通さず）起動する。作業directoryはrepoの根で、最後の引数にrepoの絶対pathを足す。標準入力には、それまでの抽出器の出力の `nodes`・`edges`・`unread`・`coverage` をつないだJSONを渡す（最初は4つとも空）。標準出力にはrepo全体の結果のJSONを1つだけ出す。時間は `timeout_seconds`（既定120秒）、出力は256MBまで。起動の前に、ASCの確認（Bashの命令と同じ判定）が拒否か確認と答えた抽出器は起動しない。抽出器は隔離されず、利用者と同じ権限でfileと環境変数に触れる。ASCの確認が通すのは外部を変えると読めない命令というだけで、抽出器が安全な証拠ではない。設定に書く抽出器は、中身を確かめた、ソースを読むだけのものにする。時間切れや中断のときは抽出器の子孫まで止める（WindowsはWindowsの`taskkill /T`に頼り、実機では確かめていない）。
- 出力の形（未定義のkeyを含む）、検査が使う性質、IDが種類で始まることを確かめる。1つでも失敗、時間切れ、形の違いがあれば、残りの結果だけで検査せず全体をexit 1にする。
- 例外は、対象の点のすぐ上の行（間は空行・コメント・属性の行だけ）に `// code-graph-allow(検査): 理由`（直さなくてよい。excluded）か `// code-graph-gap(検査): 理由と #<Issue番号>`（直すつもりの抜け。known）と書く。`#` のコメントも使える。読むのは `annotated` に当たるfileだけ。例外は抽出の後に読むため、`annotated` に当たるfileが抽出器の起動から例外を読み終えるまでに増減・変更されたら、点と例外が同じソースを見たと言えないのでexit 1にする。理由や番号の無い例外、無い検査の名前、指摘がもう無い例外は `stale-allow` のproblemになる。
- 毎回、problem・known・excluded・unsure（ソースからは決められない）・照合する対象が0件の検査（「対象なし」。合格とは分ける）・読めない所・まとめで採らなかった物と理由・未対応のfile（Gitが追跡し、どの `covers` にも `ignored` にも当たらないfile。Gitのrepoでなければ「分からない」）・コードグラフが扱わない問いを表示する。
- 結果の `code-graph.json`（1行1件、並びを揃えたJSON。同じ入力からは同じbyte）と `code-graph.sqlite` は、`--output-dir` の新しいdirectory（既定はOSの一時directory）に書く。この命令はrepoの中に書かない（抽出器が書かないことは保証しない）。
- problemが無ければexit 0、あればexit 2（結果を書いた後）、調べられなければexit 1。problemがあるときは、結果の行と各problemの行の先頭に`✖`を付ける。試験の失敗の行だけを示す呼出し元（`review-run --pre-commit`が示す最初の5行）でも、problemの件数とproblemが出る。`testCommand`が直接`code-graph check`を呼ぶときは、1行目が件数になる。入口の中で先に落ちた試験があれば、その失敗の行が先に出て、件数の行が5行に入らないことがある（全文はlogにある）。「一致」は抽出器が取り出した範囲で矛盾が無いというだけで、変更が正しい証拠にはならない。

### 種類と検査を足す

組み込みに無い点・線の種類と検査は、`code-graph.json`に足せる。組み込みの種類・検査は変えない。

```json
{
  "prefix": "app",
  "kinds": {
    "nodes": { "app_job": { "means": "非同期の仕事", "props": { "queue": "string" } } },
    "edges": { "app_enqueues": { "from": ["operation"], "to": ["app_job"], "means": "仕事を積む" } }
  },
  "checks": {
    "app_unqueued-job": {
      "means": "どの操作も積まない仕事", "result": "欠落",
      "subjects": "SELECT id FROM nodes WHERE kind = 'app_job'",
      "sql": "SELECT id AS node, '積む操作が無い' AS detail FROM nodes n WHERE kind = 'app_job' AND NOT EXISTS (SELECT 1 FROM edges e WHERE e.kind = 'app_enqueues' AND e.\"to\" = n.id)"
    }
  }
}
```

- `prefix`は英小文字だけ。足す種類と検査の名前は`<prefix>_`で始める。組み込みの名前の頭（`may`・`has`等）は`prefix`にできない。
- 点の種類は`props`に必ず要る性質を宣言する（`string`・`boolean`・`number`か、取りうる値の配列。無ければ`{}`）。性質が無い点は、検査の前にexit 1で止まる。線の種類の`from`・`to`は、組み込みか宣言した点の種類にする。足した線はいつも確かな線として数える（`may_`のように「かもしれない」とは読まれない）。
- 検査は`means`・`result`（`欠落`か`矛盾`）・`subjects`（照合する対象のID。`id`の列）・`sql`（問題。`node`と`detail`の列）を持ち、`unsure`（決められない物。`node`と`detail`の列）は任意。`subjects`の無い検査は受け付けない。SQLは1つの`SELECT`（`WITH`で始めてよい）だけで、2つ目の文は受け付けない。足した検査は組み込みの検査の後に、読取り専用（`PRAGMA query_only`）で動く。SQLの誤り、書込み、要る列の無い結果はexit 1。例外（`code-graph-allow`・`code-graph-gap`）にも、足した検査の名前を書ける。

### 抜けのIssueが閉じたかを確かめる

`asc-v05 code-graph gaps <repo>`は、`annotated`のfileの`code-graph-gap`が理由に書いたIssue（`#番号`か`owner/repo#番号`）が開いているかを、`gh issue view`で確かめる。code-graphの命令で通信するのはこれだけで、`code-graph check`と`query`はIssueを見ない。全部開いていればexit 0（gapが0件でも）、閉じたIssueがあればexit 2（抜けを直したかを確かめ、直したら例外を消す）、設定が無い・誤り、番号の無いgap、repoのGitHubのrepositoryやIssueを読めなければexit 1（開いているとは読まない）。

### レビューの依頼に入る差

`code-graph.json`がmerge-baseかHEADにあるprojectでは、`review-run`が初回と再確認の依頼に「コードグラフの差」の節を足す。HEADのコードグラフはworktreeで、merge-baseのコードグラフはそのcommitのまっさらなcheckoutで、それぞれの側の設定と抽出器で作る。比べるのは、点（IDごと。種類と性質の変化を含む）、線（種類・始点・終点ごと）、読めない所、例外、設定と抽出器のfileの変化で、fileと行だけが動いた物は数えない。抽出器のfileとして挙げるのは、`command`に相対pathで書いたfileだけで、そこから読み込む別のfileの変更は挙げない（差分そのものはReviewerが読む）。設定と例外の変化を先に、次に許可・秘密の値・削除に関わる物から順に並べ、上限を超えた分は「ほか N 件」と数だけ出す。抽出器が失敗した・ASCの確認が抽出器の起動を止めた等で差を出せなければ、「未確認」と理由を書き（`review-run`の出力にも未確認と出す）、差が無いとは書かない。どちらの場合も`review-run`は止めない（抽出器がworktreeのfileを書き換えたときだけは、検証していない内容をレビューしないため、今までどおり起動の前に止まる）。merge-baseのcheckoutにはbuildの結果が無いので、buildの要る抽出器はmerge-baseの側で失敗し、その理由が書かれる。依存のpackage（`node_modules`）は、依存の宣言（各`package.json`と、`package-lock.json`・`npm-shrinkwrap.json`・`yarn.lock`・`pnpm-lock.yaml`・`pnpm-workspace.yaml`・`bun.lock`・`bun.lockb`）がmerge-baseとworktreeのfileで同じときだけ、worktreeに入れた物をcheckoutへ結んで使う（何も入れず、取りに行かない。worktreeに入れていなければ、その旨が理由に書かれる）。宣言が違うとき、またはworktreeの`node_modules`の中に、この変更で変えたworktreeの自分のfileを指すlink（workspaceの自分のpackage、`file:`・`link:`のpackage等）があるときは、merge-baseの抽出器を動かさずに「未確認」と理由を書き、誤った差を出さない。

### 導入の手順

コードグラフの検査は、projectの通常の検証の入口（`light-path.json`の`testCommand`）から呼ぶ。そうすれば、commitの前の`review-run --pre-commit`、必須checkが無いrepoの`local-check`、CIが同じ検査で止まる。`start`・`worktree-create`・`merge-check`はコードグラフを作らず、呼ばない。

1. 抽出器を用意し、`.agent-skill-chain/code-graph.json`を書く（上の形）。抽出器のbuildが要るなら、それも検証の入口に含める。`local-check`とCIは、依存もbuildの結果も無いまっさらなcheckoutで動く。
2. `code-graph check`を手元で1回実行し、出たproblemを直すか、Issueを作って`code-graph-gap`を付ける（問題が1件でもあれば失敗する。増えた分だけでは止めない）。
3. 検証の入口から呼ぶ。`testCommand`はmerge先のbranchのcommitから読むので、作業branchで足しても、その変更の最初のレビューと`local-check`には効かない。
   - `testCommand`が`npm test`・`make verify`のような入口なら、`testCommand`は変えず、その中身（`package.json`のscript、Makefileのtarget等）に`node .agent-skill-chain/bin/asc.mjs code-graph check .`を足す。入口の中身は変更の側が動くので、足した変更から効き、projectの試験の件数の行も残る。
   - 入口が無ければ、`testCommand`へ足す変更を先にmerge先へ入れる。merge先に`testCommand`が無ければ、その変更の最初の`review-run`に`--test-command`で渡す。`code-graph check`だけの`testCommand`には試験の件数の行が無いので、`review-run`は検証を「件数の行なし」と示す。試験の件数として数えさせない（「一致」は変更が正しい証拠ではない）。
4. 抽出器・`code-graph.json`・例外を変える変更はコードの変更なので、独立レビューが要る。文書の形（`.md`等）で置く物があれば、`light-path.json`の`protectedPaths`に足す。検査を緩める変更そのものを止める仕組みは無いので、増えた例外と設定の変更をレビューの依頼に書いて見せる。

検査が動かない・止めない経路は、次のとおり。どれも「問題なし」ではない。

| 経路 | 起きること |
|---|---|
| 検証の入口から呼んでいない | 検査は動かない。`code-graph.json`があるだけでは、ASCのほかの命令は検査しない |
| merge先に`testCommand`も入口も無い | 最初の`review-run`は`--test-command`か`--no-test`を求める。`--no-test`は、testのあるprojectでは受け付けない |
| 作業branchで`testCommand`を変えた・消した | 最初のレビューと`local-check`はmerge先の宣言を使う。再確認はHEADの宣言を使うので、変更は差分としてReviewerが読む |
| `code-graph.json`を消した | 直接呼ぶ`code-graph check`は設定が無いのでexit 1になり、検証は失敗する |
| 文書だけの変更（軽い道） | testを走らせない。抽出器が読むfileを文書の拡張子で置くなら、`protectedPaths`に足す |
| どの抽出器の`covers`にも`ignored`にも当たらないfile | Gitが追跡するfileは「未対応のfile」として毎回の出力に出る。失敗にはしない。まだ`git add`していないfileは一覧に出ないので、一覧に無いことを対応済みと読まない |
| 検査ごとの「未確認になる条件」に当たる対象（`may_`の線だけで決まらない等） | `unsure`として件数と場所が出る。失敗にはしない。読めない所（`unread`）があるだけでは`problem`を`unsure`へ下げず、`problem`のまま「この点には、読めない所がある」を添えて失敗する。`may_`の線でも、検査の条件に当たらなければ`problem`のまま |
| 入口の中で終了値を隠す（`… \|\| true`等） | `review-run`が断るのは`--test-command`に渡した命令の形だけで、`testCommand`の入口のscript・Makefileの中は読まない。入口の中で失敗を隠さない |

### 1点の問い合わせ

`asc-v05 code-graph query <repo> <点のID> [--reverse]` は、同じ設定と抽出器でコードグラフを作り直し、1点のつながりをJSON（`schema: code-graph-query/v1`）で標準出力に出す。結果は書かず、古い結果も読まない。`code-graph.json`があるprojectでは、`start`・`worktree-create`の出力の`codeGraph`がこの命令を案内する（コードグラフは作らない）。

| 項目 | 中身 |
|---|---|
| `confirmed`・`possible` | 聞いた点に直接つながる線だけ（`--reverse`では聞いた点に来ている線）。`may_`で始まる線が`possible` |
| `uncertain_edges` | 前向きで、先までたどる途中に通った`may_`の線。直接の線は入れない。`--reverse`は先までたどらないので、いつも空 |
| `unresolved` | 答えを全部と言えなくする読めない所。`read_next`（次に読む所）と`question`（確かめる問い）を持つ。前向きは、たどって着いた点（聞いた点を含む）の読めない所。`--reverse`は、聞いた点の種類へ線を引ける種類の点の読めない所。どちらも、点の決まらない読めない所を含む |
| `complete` | `unresolved`・`possible`・`uncertain_edges`のどれかがあれば`false`。出た物で全部とは言えないので、「無い」と答えずに`read_next`を読む。`true`でも、コードグラフの扱う種類の中だけの話である |
| `outside` | コードグラフが答えを持たない問い。毎回全部出す |

前向きは、線を向きのとおりに、種類を問わず、行ける所までたどる。1度通った点は再び通らないので、循環があっても終わる。`complete: false`でもexit 0。設定が無い・誤り、抽出器の失敗、出力の形の誤り、無い点、コードグラフ自身の問題（`duplicate-id`・`unknown-kind`・`missing-node`）では、答えずにexit 1。

問い合わせは、どの抽出器も読まないfile（未対応のfile）を`complete`に数えない。その点の先が未対応のfileにあれば、線も読めない所も出ないので、`code-graph check`が毎回出す未対応のfileの一覧と一緒に読む。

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

Mac／Windows実機での、Agent起動・終了管理、テスト隔離、依存資産とGitの取扱い、開発からDraft PRまでの確認は未実施である。Linuxでの確認結果をMac／Windowsの保証へ転用しない。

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

同梱の `bin/asc-codex-host.mjs` はCodex自身のsandboxへ委譲する。Mac／Windows実機での開発完走と同等の隔離は確認していない。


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
Mac/Windows実機でのモデルE2Eは未確認である。

## 明示予算だけを適用する

Agent時間・検証時間・CPU時間・生成ファイル容量・修正回数は、未指定なら上限を設けない。必要な場合だけ `budget.agentTimeoutMilliseconds`、`contract.verificationLimits.timeoutMilliseconds` / `cpuSeconds` / `fileBytes`、`maxRepairs` を指定する。`budget.maxElapsedSeconds` と `maxAgentCalls` も明示指定した場合だけ適用する。時間予算の残りは各Agent・検証に引き継ぐ。CI待機の期限は別の `delivery.ciTimeoutMilliseconds`。

ミリ秒指定はNodeタイマーが扱える正の整数（最大2147483647）。未指定はこの最大値の代入ではなく、タイマー自体を設定しない。`maxRepairs: 0` は修正再試行なし。実行環境自身の資源上限、通信処理・起動診断・終了確認の期限、プロトコル出力バッファの保護は別である。明示選択した `browser-cgroup-v1` のメモリ・プロセス数制限も維持する。権限・変更範囲・独立レビュー・対象commitの一致は予算の有無で解除しない。

修正の回数上限が未指定でも、同一実行中に、同じbase・契約・差分の拒否済み候補へ戻った場合は `repair-stalled` を記録する。レビューの循環は別Contextで元契約に照らして再評価し、blockerが残れば往復を停止する。検証失敗の循環は停止する。commit IDや指摘の文言だけを変えても回避しない。候補と未解決事項を保持し、Deliveryは行わない。異なる内容へ進む修正は回数だけでは止めない。この検出は内容の循環を扱い、無限に異なる内容を生成する意味的な停滞を完全に判定するものではない。Reviewerには解決済み指摘の再提示の根拠を求め、Hostも進展を評価する。

実装Agentの識別可能な期限切れ・Context枯渇では、進展した許可範囲内の途中成果を新Agentへ自動引継ぎする。詳細と保証範囲は[Goal実行](GOAL_EXECUTION.md#中断後の実行中引継ぎ)を参照。成果が変わらない再試行、全体予算の延長、権限エラーの回避は行わない。


Host起動時にはControllerが解決した一時ディレクトリを `TMPDIR`・`TEMP`・`TMP` として渡す。開発者の環境全体や認証情報は引き継がない。macOSで `TMPDIR` を失って `/tmp` へ切り替わると、sandboxの暗黙の許可範囲と診断対象が重なり得るため、この経路でも単独診断と同じ一時領域を維持する。診断の不合格を無視しない。

Codex sandboxはmacOSで`':root'='deny'`を指定しても`/tmp`と`/var/tmp`への書込みを許す。`TMPDIR`のないController（launchdや`env -i`からの起動など）は一時ファイルを`/tmp`に置くため、AgentがstdinのファイルやGitの出力を書き換え得る。このため、Agent・検証・単独診断の共通設定で、macOSでは`/tmp`・`/private/tmp`・`/var/tmp`・`/private/var/tmp`を明示的に`deny`にする。Agent専用の一時領域と作業領域は、より具体的な許可として引き続き書ける。Agentや検証のコマンドは、`/tmp`を直接使わず、渡された`TMPDIR`を使う。直接書くと失敗する。macOS（Codex 0.169.0）のsandbox内で、引数なしの`mktemp`と`mktemp -t`は、渡された`TMPDIR`ではなく利用者用の一時ディレクトリ（`/var/folders/…/T`）に作ろうとして`Operation not permitted`で失敗した。`mktemp "$TMPDIR/name.XXXXXX"`のように場所を指定する。

macOSでこの`deny`が効くのはCodex 0.156.0以降である。0.153.4・0.154.0・0.155.1は`deny`を無視して書込みを許す（それより前の版は未確認）。古い版では下の診断が止めるため、無隔離では実行しないが、Agentは起動できない。Codexを0.156.0以降に更新する。Linux（非rootのDebian container、Codex 0.169.0）では、sandboxの`/tmp`・`/var/tmp`・`/dev/shm`がsandbox専用になり、Controllerのファイルには届かない。本番の経路（`systemd-run --user`）でも、preflightで、logs・Controllerの一時ディレクトリ・`/tmp`・`/var/tmp`の見張り用ファイルに届かないことを確かめる（`/dev/shm`は調べない）。AppArmorでunprivileged user namespaceを制限するUbuntu 24.04などの実hostで同じになるかは未確認である。そのためLinuxには`deny`を足さない。Windowsは実機で未確認である。

Agentの起動前の隔離診断は、logsに加えて、Controllerの一時ディレクトリと（Windows以外では）`/tmp`・`/var/tmp`に置いた見張り用ファイルを読めず、書き換えられないことを確かめる。重複を省くのは、正準pathが等しい場合だけである（`TMPDIR`が`/tmp`の下の別ディレクトリでも、`/tmp`自体を調べる）。どれかに届けば`Isolation not established`で停止する。Codexの版が変わって上の拒否が効かなくなっても、無隔離では実行しない。sandboxが見張り用ファイルに届いた場合、停止のmessageにその場所を示す。macOSで共有の一時領域に届いた場合は、Codex 0.156.0より前の版が拒否を無視することも示す。この停止は設定では回避できない。Codexの版を確かめ、0.156.0以降でも止まるなら、`preflight.json`の`targets`と結果を添えて報告する。見張り用ファイルを置けない場合（`/var/tmp`はあるが書けないcontainerなど）も、置けなかった場所を示して停止する。この場合は`preflight.json`を作る前に止まり、原因はCodexの版によらない。この検査は省略しない。`/tmp`または`/var/tmp`があるのに書けない環境では、Controllerを実行する利用者が書ける共有一時領域（`chmod 1777`）にするか、その環境では作らない（存在しなければ調べない）。それでも止まる場合は、停止のmessageを添えて報告する。利用者が自分で用意したHostのsandboxは対象外である。

sandbox内で切り離して起動されたプロセスの扱い：
- 同梱Codex Hostは、`codex sandbox`（Agentの診断と検証）と`codex exec`（Agent）を、Windows以外では新しいprocess groupの先頭として起動する。直接の子の終了・失敗・期限切れ・出力上限のどの場合も、そのgroupを止め、groupが空になったことを確かめてから結果を返す。空になったと確かめられない場合は、`ASC_HOST_CLEANUP_UNCONFIRMED`で失敗にする。この後始末に数秒かかり得るため、設定したdeadlineは後始末込みの厳密な上限ではない。
- 子が入力を読まずに終了した場合は、子の終了コードで判断する。0以外なら`ASC_PROVIDER_EXIT`、0でも空でない入力が届かなかったなら`Host input failed`とする。
- HostがSIGINT・SIGTERM・SIGHUPを受けた場合も、groupを先に止めてから終わる。
- 実測（Codex 0.169.0、モデル呼出しなし、`codex sandbox`の中で起動したものが3秒後に作業領域へ書く）
  - macOS：shellのbackground job（`cmd &`）と`nohup`は止まり、書き込まない。`setsid`でgroupを出たもの（Nodeの`detached:true`など）は生き残り、書き込む。
  - Linux（Debianのcontainer）：3種類とも、sandboxの終了とともに止まる。
  - Windows：未確認（実機がないため）。Windowsではprocess groupを使わず、直接の子だけを止める。
- 止められないもの
  - `setsid`や`setpgid`でgroupを出たもの（daemon化、Nodeの`detached:true`、job controlを有効にしたshellのjob）。macOSでは、自分で終わるまでCPUとmemoryを使い続け得る。
  - Host自身がSIGKILLや異常終了で止まった場合。後始末は動かない。
  - `codex exec`のtoolがgroupを出るかは未確認。
- groupが空になったことは、「groupに残っていない」ことだけを示す。「子孫が残っていない」ことは示さない。
- 残ったプロセスにも同じsandboxの制限がかかる。Controllerの一時ファイルには届かない（EPERMを実測）。書けるのは、そのAgentに許可された作業領域とAgent専用の一時領域だけである。通信できないのは設定（`network.enabled=false`）からの推論で、残ったプロセスでは実測していない。
- Controllerは、Agentの終了後に、許可外のpathや読取り専用ファイルの変更がないことを確かめ、許可されたpathだけをcommitする。symlinkとhardlinkは拒否する。検証はcommitのsnapshotで、レビューはcommitから書き出した新しい領域で行う。修復と中断からの再開も新しい作業領域で行う。このため、残ったプロセスが作業領域を書き換えても、検証とレビューには届かない。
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

これは標準配置の本体と配布資料だけを対象にした任意設定である。別の配置を使う場合は実際のpathへ合わせ、利用者所有の規約・アプリ・テストまで除外しない。登録Skillなども除外する場合は、その配置と所有者を確認して個別に指定する。除外した配布物も、更新時に版と導入元を確認する。ASCは利用側のCodeRabbit設定を自動変更しない。構文と適用条件は[CodeRabbit公式設定リファレンス](https://docs.coderabbit.ai/reference/configuration#reviews-path-filters)を参照する。

### Gitを使わない作業・複数repo

Git管理予定がないプロジェクトも、要求・変更内容・実テスト・独立レビューに基づき完了できる。Git初期化やPRは必須ではない。commit拘束やPR提出は、Gitで提出する場合の追加条件である。

Git未管理の親ディレクトリへASCを置き、配下の複数repoで共用できる。資産導入は指定した親だけを変更し、子repoを自動初期化・変更・commitしない。進行役は共通ルールと対象repoの固有ルールを読み、許可範囲・検証結果・Gitのbase/HEADをrepoごとに区別する。Git管理済みrepoでの実装には各repoの専用worktreeを使い、repo横断の要求には統合検証も行う。非Gitファイルも許可範囲内の検証対象にできるが、Git差分に含まれているとは記録しない。この案内は複数repoを単一トランザクションとして自動提出する機能を意味しない。

### Hostが作る読取り専用のnull mask

Linux Hostのsandboxが保護目的で作る読取り専用`/dev/null` mountをGitが未追跡ファイルと報告する場合、`worktree-verify`は既定では`ASC_HOST_MASK_APPROVAL_REQUIRED`で拒否する。ソース修復や同じ入力の再実行では解消しない。例外が必要なら、ownerがrepo外の検証契約に`hostMaskedPaths`の完全一致相対path配列を明示する。例は`"hostMaskedPaths":[".claude/settings.json"]`。ファイル名やHost名だけで自動許可せず、実装Agentが自己承認して追加してはいけない。この指定はmountで隠された元のファイル内容を検証しないことへの許可であり、その内容の安全性を証明しない。

指定は除外の許可であってmountの存在要求ではない。指定先が実際の読取り専用null device mountで、`allowedPaths`と重ならない場合だけ除外する。通常環境で対象が存在しない場合も同じ契約を使える。通常ファイル・symlink・書込み可能mountを除外しない。検証中のmount変更、tracked差分、新しい未追跡成果は引き続き拒否する。結果の`hostMaskedPaths`で対象を報告する。他OSでこの指定を流用せず、必要なHost境界を確認する。


### ASCを読む契機（Claude Codeでは導入時に既定で追記）

Skill登録は発見のためのmetadata配置であり、本文を読むことや手順を適用することの保証ではない。CLAUDE.mdにこの文例があると、該当する依頼でSkill本文を読み手順を適用する機会が増える。一方で、CLAUDE.mdは毎回読まれるので、塊の分（1,000 B以内）だけ毎回の入力が増える。コードが無くCLAUDE.mdが案内文だけのフォルダでは、変更を伴う依頼を明記した文例が必要になる。レビュー・指摘の是正の依頼は、Skillの一覧の説明文が省かれた環境で同梱のレビュー機能へ流れることがあるため、文例はそのSkillの名を名指す。Skillツールで呼ぶ形にしたのは、本文のfileを直接読んだ作業が、続けて余分な探索の要求を重ねたため。

Claude Code（`--register-claude-skill`で登録した利用先）では、`project-assets`の差分表示が、この文例をCLAUDE.mdの末尾へ区切り付きの塊（`<!-- asc:read-trigger v2 -->`〜`<!-- /asc:read-trigger -->`。どの版の塊でも、既にあれば追記しない）で追記する案を`readTrigger`として示す（`options`の各項目に対象path、作成か追記か、現在のfileのsha256（無ければ`absent`）、追記する塊のsha256（`blockSha256`）、unified diff。`onApply`は`--apply`で適用するもの）。`--apply`は、まだ採用も辞退もしていなければ、その差分を追記する（新規の導入と、既存の導入の更新のどちらでも）。追記しない場合は`--no-read-trigger`を付けて`--apply`する（辞退として配布記録に残り、以後は提案しない。下のmanualの場合に付けても記録する）。表示された値に束縛して採用する`--apply --adopt-read-trigger claude-md@<beforeSha256>:<blockSha256>`も使える（表示の後にCLAUDE.mdや追記する文が変わった場合は全体を停止する）。既存のbyteは変更・並べ替えしない（追記の結果はbyte単位で作り、改行がCRLFのfileには塊もCRLFで追記する）。採用は配布記録（`distribution.json`の`readTrigger.adopted`）に残り、以後は提案しない。塊を後で消しても再追加しない。CLAUDE.mdに塊が既にある場合も記録し（`readTrigger.present`）、後で消しても追記しない。manualは記録せず、fileを直せば次の`--apply`で追記される。CLAUDE.mdの記述がAGENTS.mdの参照だけで正本を判別できない場合、CLAUDE.mdがsymlink・hardlink・大きすぎる等で安全に読めない場合、UTF-8でない（NULやUTF-16の印を含む）場合、改行がCRLFとLFの混在の場合、大文字小文字だけが違う名前のfile（`claude.md`等）がある場合は追記せず、`readTrigger.manual`に文例と理由を示す（共有規約を一方から参照している場合は正本だけへ手で追記する。導入は止めない）。対象はCLAUDE.mdだけで、Codex（AGENTS.md）は所有者が文例を確認して手で採用する。文例は事実の文で書き、`@`を含まない（CLAUDE.mdの取込みの指定として読まれないように）。`uninstall`は採用した塊を所有者のfileの一部として残し、`retained`に示す。

```text
このプロジェクトでASCを使う。実装・修正・fileの新規作成など変更を伴う依頼（依頼の中身がBRIEF.md等のfileにある場合を含む）は、最初のBashを`node .agent-skill-chain/bin/asc.mjs worktree-create . <Issue番号> <feature|fix|refactor|test|docs|chore> <slug> <base>`で始め（fileは出力の`repo`の絶対pathで読む）、出力の規則に従う（この時`asc` Skillは呼ばない）。出力が示した時・失敗時と、Issue番号無し・独自の命名規約・作業の再開・複数Issue・PR後の対応・merge・ASCの更新の依頼だけ、先に`asc` Skillを呼ぶ（Skillツールが無ければ.agent-skill-chain/skills/asc/SKILL.md）。変更のレビュー・指摘の是正は`review-and-remediation` Skill、調査・見積は.agent-skill-chain/skills/README.mdの目的別一覧にある。通常の質問・翻訳等はASCの対象ではない。
```

この文例（塊の版はv2）は、通常の変更の依頼を`asc` Skillの呼出しでなく`worktree-create`から始める（Skillを呼ぶだけの往復が毎回1つあり、読み込んだ本文がその後の全往復に残っていた）。`worktree-create`は、CLAUDE.mdかAGENTS.mdにv2の塊があるprojectで、結果のJSONの後のstderrに次のどちらかを出す。

- Claude Code（環境変数`CLAUDECODE=1`）で、実装の案内とmerge・委譲の規則を届けるhook（`edit-context`と`prompt-context`）の登録（`edit-context`はmatcherがEdit・Write・MultiEdit・NotebookEdit・Bash・Agent・Taskのどれも含むこと。どちらも、hookの命令が起動する`asc.mjs`か`asc-v05.mjs`のfileが実在すること）を、main checkoutと作ったworktreeの`.claude/settings.json`・`settings.local.json`で確かめられ、merge guardとその合格の照合を止めていない（`ASC_MERGE_GUARD=0`・`ASC_MERGE_EVIDENCE=0`でない）場合：「ASCの入口の規則」。`skills/asc/SKILL.md`の「進め方の原則」・「独立レビューと提出」・「許可されたmerge」・「サブエージェントのモデル選択」の原文（後の2節は許可の境界を短い文で示す節）と、機能を消す前に読む節・`start`を実行し直す時の1行、Skillを呼ぶ場面の1行。本文の他の節（作業場所の例外、複数Issue・並列worktree・Context交代・PR後の修復・進捗報告・判断質問、秘密の値、仕様書、画面の部品、project規約の整備、配布版の更新）が要る場面では、その行に従ってSkillを呼ぶ（「複数IssueとContextの引継ぎ」の段落は出さず、場面の名前で示す。再開・複数Issue・PR後の対応は、上の文例もSkillを先に呼ぶよう示す）。「許可されたmerge」「サブエージェントのモデル選択」は許可の境界（明示した許可だけ・推定しない・releaseを含まない、Fable・Astra・snapshot方式・Controllerは利用者が明示して選んだ場合だけ）を短い文で出し、規則の全文は操作の時点で届ける：mergeの規則は、mergeの前に必ず実行する`merge-check`が出す（合格した`merge-check`の記録が無い`gh pr merge`は`edit-context`のhookが拒否する）。モデル選択の規則は、`edit-context`のhookが、そのsessionでまだ示していないモデルを指定したサブエージェントの起動（Agent・Taskの`model`、`--model`付き`host-session`）を1回止め、止めた理由に規則の全文を入れて実行の前に届ける（同じ呼出しの再実行は止めない）。merge・許可・委譲に触れる入力には`prompt-context`が先に届け、mergeの前の`merge-check`はstderrにmergeの規則の全文を出す。hookの無いHostでは、Skillの同名の節がその参照先を示す。作業場所の例外のうち、標準でない命名規約は`worktree-create`が見分けられず標準名で作るので、上の文例が作成の前にSkillを呼ぶよう示す。Git未管理のフォルダーと複数repoの親では`worktree-create .`が何も作らずに失敗し、文例はその失敗時にSkillを呼ぶよう示す。
- それ以外（Claude Code以外のHost、`--no-edit-hook`・`--no-prompt-context-hook`の導入、そのどれかを含まないmatcher（Agent・TaskやNotebookEditを含まない以前の形）の`edit-context`、起動するfileが無いhookの命令、`disableAllHooks`・`allowManagedHooksOnly`、`ASC_PROMPT_CONTEXT=0`・`ASC_MERGE_GUARD=0`・`ASC_MERGE_EVIDENCE=0`、設定fileを読めない場合、hookの命令が`node <asc.mjsかasc-v05.mjsのpath> <名前> --hook`（後ろは`2>/dev/null`まで）を実行する形でなく、文字列として含むだけ・here-document・標準出力を別へ送る・PATH上の命令等で起動を確かめられない場合）：`asc` Skillを呼ぶよう示す1行。hookが届けない規則を本文で読むため。

v1の塊（「fileを探す・読む前に`asc` Skillを呼ぶ」）を採用済みのprojectでは、`worktree-create`は何も足さず、今までどおりSkillを呼ぶ。採用済みの塊は書き換えないので、v2へ移すには、所有者がCLAUDE.mdの塊の全体（開始の区切りの行から`<!-- /asc:read-trigger -->`の行まで）を、`<!-- asc:read-trigger v2 -->`の行、上の文例の本文、`<!-- /asc:read-trigger -->`の行の順の3つに手で置き換える（本文を区切りの行で置き換えない）。Codex等のhookの無いHostのAGENTS.mdへ手で採用する文例は、Skillを先に呼ぶ次の形とする。

```text
このプロジェクトでASCを使う。実装・修正・画面やファイルの新規作成など変更を伴う依頼（依頼の中身がBRIEF.md等のfileにある場合を含む）と、開発の開始・再開・PR提出・許可されたmergeと後片付け・ASCの更新の依頼は、fileを探す・読む前に`asc` Skillを呼ぶ（Skillツールが無い環境では.agent-skill-chain/skills/asc/SKILL.md）。手順は作業場所の決定と`start`から始まる。変更のレビュー・指摘の是正は`review-and-remediation` Skill、調査・見積などは.agent-skill-chain/skills/README.mdの目的別一覧にある。通常の質問・翻訳等はASCの対象ではない。
```

新規導入は配布・登録後に正本への到達を確認する。既存導入では既存文書の参照先と旧登録を照合し、利用者の記述を保持した差分として採用する。配布版更新時は採用済みの文例まで自動変更されない（文例が更新されても、採用済みの塊は書き換えず、再提案もしない）。

新しいHostセッションで、Skillが認識され、入口から本文と依頼に必要なreferenceが読まれ、その手順が適用されることを確かめる。確認していないHostや版で自動適用を保証しない。

Claude Codeは、Skillの一覧に予算を設け、超えると使用回数の少ないSkillから説明文を省いて名前だけにする。2.1.323の予算は、1M Contextのモデルで30,000文字、200k Contextのモデルで8,000文字だった。200k Contextのモデルでは、Claude Codeの同梱Skillの構成によって予算をわずかに超えて警告が出て、同梱Skillの説明文が省かれることがある。個人用Skillや同梱Skillがさらに増えると、ASCの説明文も省かれうる。1M Contextでは、どのSkillも使用回数0のとき個人用Skillがprojectに登録したSkillより先に説明文を残したため、個人用Skillが多い環境では未使用のASCの入口が名前だけになりうる。名前だけになると、開始・再開・レビューの依頼が別のSkillへ流れることがある。超過は`claude --debug`のログの`Skill listing over budget`で確かめる。`/context`のSkills行（予算付近の値）は目安で、超過が小さいと見分けられない。Skillごとの行は、説明文が省かれたかどうかと一致しない場合がある。利用者は設定で次を選べる：`skillListingBudgetFraction`（例：`0.02`）で予算を上げる（毎回のContextが増える）、使わない個人用・projectのSkillを`skillOverrides`で`"name-only"`にする（pluginのSkillには効かない）。2.1.323の1M Contextでは、どちらでも一覧の説明文が残ることを確かめた（200k Contextでは予算の変更だけ）。ASCはこれらの設定を変更しない。Codexの一覧は別の仕様である（公式資料・sourceでの確認で、実機では未測定）：既定でContextの2%、repo登録のSkillを個人用より先に残し、`skills.max_context_tokens`で変更する。Claude Codeの設定をCodexへ流用しない。

### 協議の手順

後から変えにくい決定の協議と、利用者が明示した複数モデルの協議の手順は、`engineering-judgment`のreference（`skills/engineering-judgment/references/deliberation.md`）にあり、通常のSkill登録で届く。別のSkillの任意導入は不要である。以前の版で`.agents/skills/model-deliberation/`へ任意に採用したdirectoryは利用者の所有で、ASCは更新・削除しない。残すと、Codexで`$model-deliberation`を明示選択したときに旧手順が使われるため、不要なら利用者が削除する。

## 変更の直前に当てはまるASCの案内を示す（Claude Codeでは導入時に既定で登録）

`edit-context --hook`は、Claude CodeのPreToolUse hookとして、sessionで次の操作の直前に、そのpathに当てはまるASCの案内の節（`skills/asc/references/implementation.md`の節の全文。当てはまる節が複数あればすべて。「実装と検証の実行」と「テストを足すとき」は、`worktree-verify`の段落とCIの遅さ・費用の段落を除いた段落を字のまま示し、除いた段落はその命令の時に示す。下記）を差し込む。後の操作では、まだ示していない節だけを足す（下記）。

- Edit・Write・MultiEdit・NotebookEditでの編集（pathは編集するfile）。
- BashでのASCの`start`の実行（pathは`--path`の値。`--path`が無ければ既定の節）。
- Bashでの`git commit`と`gh pr create`・`gh pr edit`・`gh pr comment`・`gh issue create`・`gh issue edit`・`gh issue comment`（commit message・PR本文・Issueを書く操作。pathは無く、人に読ませる文章の規則だけを示す。`git commit`には要点（下記）、PR・Issueの操作には3節の全文。`git commit --no-edit`・`--dry-run`・`-C`・`--reuse-message`・`--fixup`（`amend:`・`reword:`を除く）は新しい文章を書かないので示さない。ただし`--dry-run`以外は、`-m`・`-F`・`-e`が有れば示す）。
- Bashのcommandで静的に分かる書込み。引用符・here-documentを認識して字句を読み、リダイレクト・`tee`・`sed -i`・`perl -i`・`cp`・`mv`・`touch`・`rm`等の書込み先を拾う。`python`・`node`等の埋込みのcodeは、書込みのAPIや書込みのmode（`open(…, 'w')`・`writeFileSync`等）が書かれている場合だけ拾う。書込み先が静的に分からなければ既定の節（実装と検証の実行）を示す。scriptのfileを実行する等、commandの文字から分からない書込みには発火しない。

当てはまる節をすべて示す。ASCのコードの作業の中（同じ呼出しか、それより前に文書だけでない`start`を実行した場合と、文書だけの`start`を先に実行していなければ、同じ呼出しか、それより前に`worktree-create`を実行した場合と、読むpathか作業directoryが`.worktrees/`の下の場合。これらの印はcompaction・`/clear`の後も残る）で、何も書き込まずにコードのfile（テストを含む）を読むBashの命令（`cat`・`head`・`tail`・`-i`の無い`sed`・`grep`・`rg`・`awk`・`wc`・`diff`等）には、「変更前の確認」・「書く前に」と「実装と検証の実行」（要点）だけを、その読込みの結果と一緒に示す（最初の書込みより前に届く）。「保存済みデータの形を変えるとき」・「金額を計算するとき」・「判定・照合・解析を変えるとき」も、下の規則で読むpath名か、読むfile（作業directoryの下の通常のfile。合計65,536文字まで）の本文に当たれば、その読込みと一緒に示す（変更の前に決めることの節なので。示した節は書込みで重ねない）。書き込むpathの節（テスト・境界・認可）とDocker等の段落は、これまでどおり書込みで示す。Readツールはhookのmatcherに無いため、Readだけで読んだ場合は最初の書込みで示す。ASCの作業の外の読込み（調査・レビュー）、読取り専用のsubagent（hookの入力の`agent_type`が`Explore`・`Plan`）の読込み、文書だけの読込みには示さない。文書だけの作業でも、`--path`に文書だけを渡した`start`を先に実行しなければ、worktreeの中でコードを読むと示す（`--path`の無い`start`と`worktree-create`は作業の種類を示さないため）。文書だけでない変更には「変更前の確認」・「書く前に」（どちらもsessionで1回。「書く前に」だけは、文書用（種類が`docs`）でない`worktree-create`だけの呼出しでもその結果と一緒に示す：Readツールにはhookが無く、作成の後にReadで読んでから編集する場合にも、最初の編集より前に届く。「書く前に」は、変更のふるまいをGiven・When・Thenのscenarioで決めてtestの名前か表の行にし、設計と検証の技法を選ぶ、という変更の種類によらない1つの節。保存・金額・判定の節は、その領域に固有の事実だけを持ち、入力や技法を並べ直さない）と「実装と検証の実行」（文書だけの変更にはbuild・テスト・Dockerの節を示さない）、テストのpathには「テストを足すとき」、migration・SQL・DBのschema・保存処理・ORMのmodel/entity・serializerのpathには「保存済みデータの形を変えるとき」、UI・API（GraphQL・OpenAPIの定義を含む）・永続化（保存の節のpathを含む）・入力境界のpathには「業務操作を単位にした実装と完了」を足す（テストと文書のpathは保存・境界の節に数えない。依存の定義・build fileは文書に数えない）。認可の語を名前に含むコードのpath（`src/permissions.mjs`・`app/policies/`・`src/access.mjs`等。テストを含み、文書は除く）と、コードのfileを編集するEdit・Write・MultiEdit・NotebookEditの入力（置き換える前後の文字列・書く内容）か、コードのfileへ静的に書き込むBashのcommand（here-document・`sed -i`等）が認可の語を含む場合には「認可を変えるとき」を足す。入力の語は狭い集合に限る：`can`で始まる複合語（`canEdit`・`can_delete`）・`.can(`・permission・role・acl・rbac・authorize・policy・privilege等の識別子の部分（`canvas`・`cancel`・`scan`等の語の中の文字列、コメントの行、HTMLの`role`属性、`Content-Security-Policy`等のheader名は数えない）。書込みでは、hookが読むのはtoolの入力だけで、projectのfileは読まない（fileの本文を読むのは、上のBashの読込みで保存・金額・判定の節を選ぶ場合だけ）。入力の文字列が合計65,536文字を超えると読まず、4,000文字を超える行も読まない。コードは決まった拡張子のfileとnotebook（`.ipynb`）に限り、`.rego`等は読まない。認可でない`canUndo`やchatの`role`にも当たり、Bashのcommandは全体を読むので同じcommandの別の部分の語にも当たるが、増えるのはsessionで1回の案内だけである。PreToolUseの差込みはtoolの結果と一緒に届くため、入力で当たった場合はその編集の後（次の変更の前）に届く。`start`に認可のpathを`--path`で渡せば`start`の時点で届く。同じ仕組みで、保存済みデータの移し替えと金額の計算にも節を足す（コードのpathに限り、テストを含み、文書は除く。path名でも入力の語でも、足すのはその節だけで、「業務操作を単位にした実装と完了」は足さない）。移し替えは、pathのどこかに`migrat`を含む場合（`risk-check`が移行の保護pathとみなすpathと同じ。`src/migrate.mjs`等）、path名の語か入力の識別子の部分が`migrate`・`migration`・`migrator`・`backfill`、保存の形の版（`schemaVersion`・`schema_version`・`dataVersion`・`formatVersion`・`user_version`等。`version`・`schema`だけでは当たらない）、`onupgradeneeded`の場合、path名の語が保存するデータ自体の名前（`db`・`database`・`storage`・`persistence`・`repository`・`dao`。`src/db.ts`・`src/userRepository.ts`等。`store`・`model`・`schema`は数えない）の場合、入力に表を変えるSQL（`ALTER TABLE`・`ADD COLUMN`等）がある場合に「保存済みデータの形を変えるとき」を足す。金額は、path名の語か入力の識別子の部分が計算の語（`tax`・`vat`・`discount`・`subtotal`・`surcharge`・`payroll`・`salary`・`wage`等）の場合、または入力の金額の名前の語（`price`・`fee`・`invoice`・`payment`・`refund`・`currency`等）が同じ入力の中で算術・丸め（`*`・数での`/`・`round`・`floor`・`ceil`・`Decimal`等）と一緒にある場合に「金額を計算するとき」を足す（`amount`・`total`・`rate`・`cost`等の一般の語、`syntax`・`taxonomy`等の語の中の文字列、コメントの行は数えない）。入力の語を読むときはEdit等のfileのpathを含めず、Bashのcommandは、位置からpathと分かる語を除いて読む：redirectの先、`cd`・`pushd`の先、fileだけを取る命令（`cat`・`cp`・`mv`・`rm`・`mkdir`・`ls`・`tee`・`touch`等）の引数、`sed`・`perl -e`・`grep`・`rg`・`awk`が読み書きするfile、`git -C`等のdirectory、埋め込みのinterpreterが書くpathの文字列。pathの書き方（絶対・相対・`~`・変数・引用符）には依らず、worktreeやprojectのdirectory名の語では当たらない（pathの先頭の`.worktrees/<名前>/`もpath名に数えない）。書き込む内容（here-documentの中身、`echo`・`printf`の引数、`sed`等のscriptと番地、埋め込みのコード）と、同じcommandの別の部分の語（commit message等）は読む。内容の中からpathらしい文字列を探して除くことはしない。上のどれでもない命令の引数は、`/`を含みpathの文字だけの語を除き、`/`の無い語は読む（directory名でも当たる）。`sh -c`・shellの標準入力のscript・`xargs`・`find -exec`は、実行する命令として同じように読む。入力を読めない・上限を超える場合はpath名だけで決め、節を足さない。1回だけ示す扱いは認可の節と同じで、入力の語だけで選んだ節は、見出しにその語と、その編集の後に届くことを書く（path名で選んだ節の見出しは出典だけ）。判定・照合・解析（入力を読んで結果を分ける処理）にも、同じ仕組みで「判定・照合・解析を変えるとき」を足す。この節はテストでないコードのpathに限り（テストだけの編集と文書には足さない。コードとテストを1つのBashのcommandで書く場合は足す）、次のどれかで足す。(1) path名の語が`parser`・`lexer`・`tokenizer`・`matcher`・`validator`・`classifier`（複数形を含む。`src/parser.mjs`・`app/validators/user.rb`等。動詞の`parse`・`match`、`guard`、`matchmaking`等の語の中の文字列は数えない）。(2) 入力が、その仕事の名前の関数を宣言する（名前の部分が`parse`・`tokenize`・`lex`・`classify`・`normalize`・`match`・`validate`とその派生。`function parseLine`・`def tokenize`・`const validateEmail = v =>`等。呼出し・import・文字列の中の名前は数えない）。(3) 入力が、パターンで判定する記述を、異なるもので2つ以上含む（正規表現のliteralか大文字の定数に続く`.test(`・`.exec(`、`.match(/…/)`・`.match?(/…/)`・`.matchAll(/…/)`・`.search(/…/)`、`new RegExp(`、Pythonの`re.match(`等、Goの`regexp.MustCompile(`等、`Pattern.compile(`、`Regex::new(`、`preg_match(`。`.replace(/…/)`・`.split(/…/)`・`db.exec(`・小文字の名前の`.test(`は数えない）。(4) 入力が、書き並べた語の集合（`new Set(['a', …])`）と集合への照合（`.has(`）の両方を含む。パターンの記述が1つだけの編集、parserの呼出し（`JSON.parse`等）、設定値や表示の文言の変更には足さない（迷う入力は足さない側に倒している）。(3)で数えるのは行や使う箇所ではなく、書かれたパターンそのものである（正規表現のliteralか定数名と、その呼出しの組。literalは文字classの中の`/`を含めて全体を読む。`new RegExp(`・`re.match(`等は最初の引数まで）。同じパターンは、何行に何度書かれていても1つと数える。そのため、パターンが1つある行の、パターン以外の部分（表示の文言・戻り値等）だけを変える編集には足さない。Editが置き換える前後の両方に持つ、変えていない周りの行のパターンも1つである。同じパターンを2か所で使う記述（`/^a/.test(x)`と`/^a/.test(y)`、`RE.test(a)||RE.test(b)`）も1つで、足さない。同じ最終のfileの同じ行を入力に持つtoolは、Edit・MultiEdit・Write・Bashのどれでも同じ結果になる。toolで結果が変わるのは次の2つで、どちらもhookがtoolの入力だけを読みfileを読まないことによる。(a) 置き換える前の文字列にあって後の文字列に無いパターン・宣言も数える：パターン自体を変えるEdit・MultiEdit（`/^a/`を`/^b/`にする）は、前のパターンと後のパターンで2つと数え、足す。同じ結果をWriteやBashで書くと、入力にあるパターンは1つなので足さない（置き換える前の文字列を持つtoolだけが、パターンが変わったことを示せる）。パターンを消す編集、宣言の名前を変える・消す編集も同じである。(b) Editが入力に持たない行のパターンは数えない。文字列の中や行の後ろのコメントに書いたパターンの記述は数え、複数行にわたる文字列の中の行はコードとして読む（行の構文は解析しない）。宣言の形は`function`・`def`・`func`・`fn`・`fun`（Goのreceiver、Rubyの`self.`、Kotlinの受け手の型の後の名前を含む）と、`const`・`let`・`var`への関数の代入（型注釈つきのarrowを含む）に限り、classのmethodの短い書き方は数えない。同じ行で閉じた文字列の中と、行の後ろのコメント（`//`・` # `の後）にある宣言の形は読まない。名前の`match`・`matches`は名詞にも使うので、名前の先頭（`matchRoute`・`matchesRoute`）か`is`・`does`・`can`・`should`・`try`の直後（`isMatch`）にあるときだけ数える（`startMatch`・`create_match`・`listMatches`・`pathMatches`は数えない。名詞が先頭の`matchCount`は数える）。大文字の名前の`.exec(`は、引数が書かれた文字列のとき数えない（`DB.exec("delete from t")`）。Ruby・Perlの`=~`と、名前に入れたcompile済みのパターンの呼出し（Pythonの`RE.match(s)`、Goの`re.MatchString(s)`）は数えない。文章の文書（`.md`・`.txt`・`.rst`等。テストのデータを除く）のpathと、PR・Issueの操作には、人に読ませる文章の規則（`skills/work-coordination/SKILL.md`の「人に読ませる文章を書く」から3節）を一組で示す。`git commit`だけの操作には、commit messageと作業の終わりの報告に使う段落（利用者の言語、事実と推測の書き分け、未確認・未実施の明記、一文の長さ、完了の報告・commit message・Issueを閉じるkeyword・原因調査・調査の報告の目安）だけを字のまま示し（要点。段落の本文で約1.3 KB）、3節を後で示したときは重ねて示さない（3節を示した後のcommitには要点を示さない）。最初に示すときは、その操作で書いた文章が沿わなければ直す旨を1行添える（PreToolUseのhookはtoolの入力が決まった後に届くため）。コードだけの変更では示さない。示す各節（要点で示す節は、示す段落の合計）は3,000 B以内であることを試験で確かめている。同じsessionで同じ節は1回だけ示す（OSの一時directoryの利用者ごとのdirectoryに、sessionと節ごとの目印fileを排他的に作る）。モデルがこのsessionで既に全文を読んだ節も示さない：まだ示していない節があるときだけ、hookの入力の`transcript_path`（Claude Codeが書くsessionの記録）を読み、末尾から20件の本体の利用者側の記録（toolの結果とmessageの本文。Readの行番号を除いた形も）のどれかに節の全文がそのまま含まれていれば、目印fileを作って示さない（読んだ節があれば、ASCの手順の所在の1行も添えない）。途中で切れた読込み（`head -80`等）、同じ呼出しの中での読込み、subagentの呼出し、compactionのあった記録（`compact_boundary`）、compaction・`/clear`の後（resume-contextのhookが残す目印）、記録が無い・通常のfileでない・4 MiBを超える・読めない場合は、これまでどおり示す。記録はContextと同じではない（長いsessionではClaude Codeが古いtoolの結果をContextから外すが、記録には残る）ため、直前の20件より前の読込みは数えない。subagentの呼出し（hookの入力の`agent_id`）は、そのsubagentごとに1回示す（subagentは親と別のContextを持つため）。Bashの`start`以外で最初に示すときは、ASCの手順の所在（`.agent-skill-chain/skills/asc/SKILL.md`）を1行添える（Issue・PRの語の無い短い変更依頼で本文に届いていない場合の補い。subagentには添えない。本体のsessionで`worktree-create`を実行した後は添えない：その出力が`start`を含む）。pathはsessionの作業directoryに対して字句的に正規化し（`src/../.claude/x`は`.claude/x`）、globを含む`cd`の後の相対pathの書込み（`cd /r/.worktrees/*-7-gcd && cat >> src/math.mjs`）は、globより前のdirectoryが作業directoryの祖先（根のdirectoryを除く）で、globの各段が作業directoryの残りの各段に当たる場合（globが作業directory自身を指しうる場合）に限り、書き込むpath自身（`src/math.mjs`）で節を選ぶ（作業directoryが既にそのworktreeのときも、最初の変更に節が届く）。Bashのcommandの`~`・`~/…`・`$HOME/…`・`${HOME}/…`（書込み先・読込み元・`cd`の先。裸の`cd`も）は、実際のhome directoryで絶対pathに直し、同じ絶対pathを書いた場合と同じに読む（projectはhomeの下にあることが多いので、homeという書き方だけで作業directoryの外とはみなさない。`cd ~/projects/app`と`cd /Users/u/projects/app`は同じ節になる）。`~user`・`~+`・`~-`とhome directoryが分からない場合は、内とも外とも決めず、書き込むpathを静的に決められない場合と同じ既定の節を示す。homeから始まり途中に変数のある書込み先（`$HOME/.cache/$name`）は、変数より前のdirectoryが作業directoryの上でも下でもないときだけ外とみなし、それ以外は既定の節を示す。作業directoryの外（一時fileと、homeの下で作業directoryの外のpath等）と、ASC・Hostのfile（どの階層の`.agent-skill-chain/`・`.claude/`・`.agents/`・`.codex/`・`.git/`も）には示さない。[再帰削除の判定](#取り返しのつかない再帰削除を止める)・[外部を変える操作の確認](#外部を変える操作を確認つきにする)・[mergeの期待HEADの判定](#mergeの直前に期待headの拘束を確かめる)を行う（別セッションの名前と独立レビューの起動は判定しない）。入力が1 MiBを超えた場合、読取りが2秒で終わらなかった場合、読取りやJSONの解析に失敗した場合、安全判定で例外が起きた場合、判定する入力の形が誤っている場合（入力がobjectでない、`tool_name`が空でない文字列でない、Bashの`tool_input`がobjectでないか`command`が空・空白だけ・文字列でない、Agent・Taskの`tool_input`がobjectでない、判定が読むfield（`cwd`・`prompt`・`subagent_type`・`run_in_background`）があってその型が違う）は、利用者に確認を求める（`ask`）。判定しない名前のtool（`Read`等）は形を確かめない。ほかの判定で拒否が決まれば拒否を優先する。`Edit`・`Write`・`MultiEdit`・`NotebookEdit`は判定しない。上限超過・時間切れ・読取り失敗でも、読み取れた部分の`tool_input`より前の`tool_name`から、編集ツールか、hookが読まない道具（Bash・Monitor・Agent・Task以外）と分かれば確認を求めない。案内の生成に失敗したときは案内を省く。終了コードは0である。Bashのたびに起動するので、`.agent-skill-chain/bin/asc.mjs`はこのhookを別のNodeを起動せずに同じprocessで処理する。差し込む節は、先頭の1行で操作と「sessionで1回」を1回だけ言い、各節の見出しは出典だけにする（入力の語で届く認可・保存・金額・判定の節を除く）。差し込む量は、最初の書込み（コードを先に読んだ場合はその読込み）で約4.4 KB（共通の節と全般の節の要点。文書だけならimplementation.mdの節は0）、UIのpathを含むと約6.9 KB、migrationを含むと約8.5 KB（保存の節は約1.3 KB、金額の節は約0.8 KB、判定・照合・解析の節は約1.2 KB）。後の書込みでは、まだ示していない種類の節だけを足す（1回の書込みで約0.9 KBから、残りの節すべてで約7.4 KBまで。判定・照合・解析の節は、入力で選んだ場合の見出しを含めて約1.6 KB）。人に読ませる文章の規則は、sessionで最初のcommitで要点を約1.9 KB（見出しと注記を含む）、最初の文書の書込み・PR・Issueの操作で3節を約6.7 KB（約2,600字）、それぞれ1回足す。全般の節とテストの節から除いた段落は、sessionで最初のASCの`worktree-verify`（約0.4 KB）、CIを確かめる`gh pr checks`・`gh run watch|view|list|rerun`・`statusCheckRollup`を求める`gh pr view`・ASCの`merge-check`（CIの遅さ・費用の段落、約0.4 KB）の結果と一緒に1回示す（その命令の結果と一緒に届くため、最初の命令の後に届く。`ASC_STEP_GUIDANCE=0`で外す）。sessionの合計は多くて約20.8 KB（11節すべてと文章の要点、除いた2段落。本文の合計が約19.2 KBで、残りは見出し。認可の節は約0.8 KB。compaction・`/clear`の後は示し直すので、その区間ごとの上限）で、これとは別に`gh pr merge`のたびに約4.2 KBを足す（[mergeの直前に期待HEADの拘束を確かめる](#mergeの直前に期待headの拘束を確かめる)。sessionで1回ではない）。当てはまらない依頼、つまり書込みも`start`もcommit・PRの操作も、ASCのコードの作業の中でのBashによるコードの読込みも無い依頼では0。コードだけを変えてcommitしない依頼では、文章の規則は0。hookの無いHost（Codex、hookを辞退した利用先）では、commit messageとPR本文は`skills/asc/SKILL.md`の実装の参照の1文と`skills/asc/references/review.md`の「完了の基準の照合」から、報告は`skills/asc/references/coordination.md`の報告の節から、文書は`start`の`guidance.writing.path`（hookを辞退した利用先では、Claude Codeの中でも`start`がこの形を示す）から、規則の所在を辿る。hookを登録していても案内が届かなかった場合は、`guidance.ifNotDelivered`の` / `の後（文書だけのpathではその全体）から辿る。Codexには対応しない（Codexは測定で本文とreferenceを読んでいた）。

各節はsessionで1回だけ示す（同じsessionで読んだ規則は読み直さない）。compactionと`/clear`の後は、`SessionStart`の`resume-context`のhookがそのsessionの「示した」印を消し、次に当てはまる操作で節を示し直す（要約の後のContextには前に示した本文が残らないため）。サブエージェントの印と他のsessionの印は消さない。

**登録**：Claude Code（`--register-claude-skill`で登録した利用先）では、`project-assets`の差分表示が、`.claude/settings.json`へ次の1項目を足す案を`editHook`として示し（`options`に作成か更新か、前後のsha256、unified diff。`onApply`は`--apply`で適用するもの）、`--apply`は、まだ採用も辞退もしていなければそれを適用する（新規の導入と、既存の導入の更新のどちらでも）。登録しない場合は`--no-edit-hook`を付けて`--apply`する（辞退として記録し、以後は提案しない）。`.claude/settings.json`はrepositoryを使う全員に共有されるproject設定であり、hookは次に起動したClaude Codeのsessionから効く。fileが無ければ作り、あれば2 spaceのJSON（`JSON.stringify(値, null, 2)`と末尾の改行）とbyte単位で一致する場合だけ、`hooks.PreToolUse`の末尾へ独立の1項目として足す（既存の項目は変えない）。コメント・別の字下げ・CRLF・BOM・重複key等でその形でない場合、`disableAllHooks`がある場合は書き換えず、`editHook.manual`に文例と理由を示す（導入は止めない）。`.claude/settings.json`か`.claude/settings.local.json`に既に`edit-context --hook`の登録があれば足さない（二重に起動しない）。採用・辞退・既存の登録は配布記録（`distribution.json`の`editHook`）に残り、項目を後で消しても再追加しない。manualは記録せず（fileを直せば次の`--apply`で足す）、manualのときに`--no-edit-hook`を付ければ辞退として記録する。`.claude/`に大文字小文字だけが違う`Settings.json`等がある場合もmanualにする。`uninstall`は、ASCが足した項目（編集の直後の検査・compaction後の現在地の項目も足していればそれも）がそれぞれその形のままちょうど1つあれば取り除き（ASCが作ったfileが空になれば削除する）、1つでもそうでなければどれも取り除かず`retained`に示す。ASCが足すcommandは`2>/dev/null || :`で終わり、Nodeや導入先のlauncherが無い場合も何も出さずに成功する（toolを止めない）。項目には`"onFailure":"continue"`も付け、hookの失敗やtimeoutでtoolを止めない（Claude Code 2.1.295以降で効く）。Git Bashの無いWindowsでは、Claude Codeがこのcommandを PowerShell で実行して失敗する。`onFailure`が無いと、その失敗で編集・Bash・Agentの呼出しがすべて止まる。`onFailure`があれば呼出しは進むが、hookの判定は働かない（Nodeが無い場合と同じ）。判定を効かせるにはGit for Windowsを入れる。`onFailure`の無い前の版の項目をそのまま持つ利用先には、`--apply`がこの項目への置換えを示す。以前にmatcherの更新（`Agent|Task`の追加）を辞退した利用先には、選んだmatcherのまま`onFailure`だけを足す置換えを示す（これも辞退すれば、以後は示さない）。uninstallはどの形の項目も取り除く。Git Bashの無いWindowsでの動作は未確認である。この保証はASCが足すcommandに限る。既存の登録（手書き等）があればASCは足さず書き換えもしないため、`2>/dev/null || :`の無い既存のcommandは、Nodeやlauncherが無い場合にstderrへ出力し、0以外で終わり得る。

```json
{"hooks":{"PreToolUse":[{"matcher":"Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task","hooks":[{"type":"command","command":"node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" edit-context --hook 2>/dev/null || :","timeout":10,"onFailure":"continue"}]}]}}
```

**費用と効果**：
- 遅延は、Bash・Edit・Write・MultiEdit・NotebookEditの呼出しごとにhookの起動の分（負荷の低い機械での計測でp95 約94 ms、そのうち空のNodeの起動が約69 ms。外部を変える操作の判定を足す前の値で、足した後のhookの起動は測り直していない。案内の処理（`editContext`）だけの値はp50 約0.3 ms（外部を変える操作の判定と、今は外した別sessionの名前の判定を足す前の計測）で、外部を変える操作の判定の関数の分は測っていない）。案内を出し終えたsessionでも起動の分はかかる。入力を読み取れて安全判定が正常に終わったとき、hookが許可の判定を返すのは次の再帰削除、外部を変える既定の操作、`gh pr merge`の場合と、規則を未提示のsessionのモデルを指定した最初の起動だけで、それ以外の呼出しで承認の確認は増えない（project設定にhookが入ったときにClaude Codeが確認を表示するかは、実機で確かめていない）。
- tokenは、当てはまる依頼で約4.4〜9.9 KB（触れるpathの種類と認可の語による。上の量。commitするとさらに要点の約1.9 KB）。mergeする依頼では、これに`gh pr merge`の1回ごとに約4.2 KB（約2,000字）を足す（拒否されて書き直したcallを含め、拒否されなかったcallの数だけ）。当てはまらない依頼では0。
- 測定した値は、案内を読む契機の追加と、このhookを合わせたもので、tokenの中央値+32%（当てはまる依頼だけの値）、費用+22%と壁時計の時間の中央値18.1秒→27.3秒（当てはまらない依頼を含む各条件18試行の比較、登録なしと登録ありで計36試行）。1つのmodelとfixture。このhookだけの分は分けていない。編集の直後の検査のhook（`spec-check --hook`）が無かった時点の測定で、その分は含まない。最初の書込みの前に案内が届いたのは登録ありで9/9、登録なしで0/9だった。
- 品質（結果の正しさ）への効果は未測定である（比較の相手が9/9の天井）。
- Bashの書込みの検出は、無償の試験と過去の記録の再生だけで確かめた。有償の試行では発火していない。

### 取り返しのつかない再帰削除を止める

同じhookは、Bashの`rm -r`・`find -delete`・`find -exec rm`・`xargs rm -r`を、案内より先に判定する。同じcommandの中で値を入れていない変数（`$1`等。`$TMPDIR`・`$HOME`は下の例外を除く）・command置換・値を変える展開（`${X%/*}`等）・brace展開・静的に決まらない`cd`の後の相対path・xargsや`find -exec`のshellで渡す対象、`/`・home・`/tmp`・`/var/tmp`・OSの利用者用一時dirの根と中身全部、repositoryの根と`.git`（`find`の`-name`・`-path`・`-regex`で`.git`を選ぶものを含む。`find`は`-name`で全部でない名前を選ぶか`-empty`の場合だけ、始点の中の個別の削除とみなす）は拒否（`permissionDecision: "deny"`。command置換・process置換の中の削除も同じ判定にかける）し、明示の絶対pathで書き直す案内を理由としてAgentへ返す（Agentは書き直して続けられる）。作業場所（repository・Claude Codeのproject directory・`/tmp`・`/var/tmp`・利用者用一時dirの中の個別のdir）の外の再帰削除は確認（`ask`）にする。`bash -O extglob`や`bash -o pipefail`のようにoptionに値を渡す場合も、shellが標準入力から実行するhere-document・here-stringの中を調べる。対象の親にあるsymlinkは`realpath`で解決し、解決先にも同じ基準を適用する。`find -H`・`find -L`・`-follow`では始点のリンクも調べる。`-H`・`-L`・`-P`は最後の指定が効く。`-name '-follow'`の値は追跡指定に含めない。`-L`・`-follow`は始点の下にあるリンクも辿るため、削除を伴えば始点によらず確認する。拒否に当たる場合は拒否を優先する。明示したpathのリンクが切れているか循環していれば拒否する。

`rm`以外の削除の道具（`rimraf`・`del`・`del-cli`・`shx rm`。`npx rimraf@5`のように版を付けた名前を含む）は、後ろの対象を`rm -rf`と同じに判定する（`rimraf ~`は拒否、`rimraf /opt/x`は確認、作業場所の中の`rimraf dist`は通す）。globを自分で展開する道具では、引用したglob（`del '/*'`）もglobとして調べる。`del`の`--dry-run`・`-d`と、`!`で始まる除外のpatternは削除としない。ごみ箱へ移す`trash`・`trash-put`は取り消せるため、削除として扱わない。package managerがpackage.jsonのscriptを動かす命令（`npm run <name>`・`npm test`等・`pnpm run <name>`・`pnpm <name>`・`yarn <name>`・`yarn run <name>`・`bun run <name>`・`bun <name>`）は、命令のdir（静的な`--prefix`・`-C`・`--dir`・`--cwd`を含む。npmでは名前の後ろの`--prefix`も読む）から最も近いpackage.jsonのscriptの中身（前後の`pre<name>`・`post<name>`、名前の後ろの語を含む）を、そのpackage.jsonのdirで書かれた命令と同じに判定する。managerが自分の命令で動かすlifecycleのscript（`npm install`・`npm ci`・`yarn`・`pnpm install`・`bun install`の`preinstall`・`install`・`postinstall`・`prepare`等、`npm pack`・`npm publish`・`npm rebuild`・`npm restart`のscript）も同じに判定し（`--ignore-scripts`ではlifecycleと前後のscriptを読まず、packageを名前で指定した`-g`のinstallはprojectのscriptを動かさないため読まない）、`find -exec`・`xargs`が動かすscript（その中のshell・`cd`の後を含む）が削除を含めば、渡す対象が命令の字から分からないため拒否する。`find -execdir`が動かすscriptは、動くdirが分からないため拒否する（中身が`rm -rf ~`なら拒否、`rm -rf dist`なら通す。中身が読めない対象を消す`rm -rf "$X"`は拒否）。scriptを読めない場合（package.jsonが無い・JSONでない・その名前のscriptが無い・どのpackageのscriptか語から決まらない`-w`・`--filter`・`-r`・`yarn workspace`等・知らないoption・静的に決まらないdir）は、それだけを理由に止めない。scriptの中のinterpreterのcode（`node -e`等）の中の削除は、この判定の対象外である。

repositoryの根で`.git`や親に一致し得る部分glob（`.gi?`・`.g*`・`.[g]it`等）を消す操作は拒否し、`.g*/objects`のようにその下を指定する操作は少なくとも確認する。`./build*`や`packages/*/node_modules`はこの条件に当たらない。

部分globや`find`の`-name`・`-iname`では、括弧式の中身を解釈せず、globとして働く最初の`[`から最後の`]`までを任意の文字列（空文字列を含む）とみなす。`[`の後に閉じ括弧として働く`]`がなければ、末尾までを任意の文字列とみなす。ただし、その範囲が閉じていて、ASCIIの英数字と`[`・`]`だけでできているとき（範囲・文字クラス・否定が無いとき）は、そこに書かれた文字だけからなる任意の文字列とみなす。その範囲の外では`*`を任意の0文字以上、`?`を任意の1文字として、パターンを名前全体と照合する。

例えばrepositoryの根では`rm -rf .g[`や`find . -name '.[[:g]it' -delete`を拒否し、`rm -rf .g[x]*/objects`は確認する。`rm -rf [Bb]uild*`や`find src -name '*.py[co]' -delete`は、`uild*`や`*.py`が`.git`のどの部分にも一致しないため通す。`find src -name '*.[Tt][Xx]t' -delete`も、`T`・`t`・`X`・`x`だけでは`.git`の`gi`に当たらないため通す。
範囲（`-`）・文字クラス・否定・記号を含む括弧式では、正しくは`.git`に一致しない名前も一致すると誤判定することがある。例えば`[Cc]ache[0-9]`は、最初の`[`から最後の`]`までが名前全体を覆い、間の`ache`も任意の文字列に含まれるため拒否する。`*.[a-z][0-9]t`も同じ理由で拒否する。

展開を含まない語で引用した`'build[1]/dist'`は文字どおりのpathとして調べる。`for`・`select`の変数は、引用しても繰返しの値を選んだglobを調べる。repositoryの根での `*/objects` のように、全件に当たるglobの下で名前を指定する場合は、根の直下にある `.` で始まる項目（symlinkを含む）の下も調べる。残りのpathに一致するものがあれば、shellの設定にかかわらず拒否する。例えば `.git/objects` があれば `*/objects` を、`.cache/node_modules` があれば `*/node_modules` を拒否する。この走査でリンク先が存在しない（`ENOENT`）場合はその先を調べない。循環や権限不足、走査上限で確かめきれない場合は拒否する。拒否に当たらず親にglobがある場合はその手前まで解決し、候補にリンクがあるか、候補を確かめきれないときは確認を求める。同じcommandに`ln`か、リンクを作る`cp`（`-s`・`--symbolic-link`・`-l`・`--link`）があれば、親が既にあっても確認する。それ以外の`cp`・`mv`は、削除より前にあり、宛先（最後の位置引数か、`-t`・`--target-directory`の値）が削除対象自身かその祖先のとき、または変数・glob・置換等で宛先が分からないときに確認する。繰返し・関数・背景実行（`&`）・コマンド名の展開がある場合は、削除より後に書かれた`cp`・`mv`の宛先も同じ条件で照合する。移動先そのものを消す場合は、移動元が実在しsymlinkでないと確かめられれば通す。例えば`rm -rf dist && cp -r public dist`や、`build`が通常のdirectoryのときの`mv build build.old && rm -rf build.old`は通す。`$TMPDIR`・`$HOME`は、同じcommandで値を入れていなければ、hookが受け取った環境の値が絶対pathで、根でなく、空白を含まない場合に限ってその値で判定する（Claude CodeのBashツールは通常、同じ環境を引き継ぐ）。`$TMPDIR`は値が通常の一時dir（`/tmp`・`/var/tmp`・macOSの利用者用一時dirとその下）の場合だけ使う。`$TMPDIR/x`は通し、homeの下で直下でないpath（`$HOME/.npm/_cacache`等）は確認にする（`$HOME`を代入した変数も同じ。`$HOME`への`cd`の後の相対pathは拒否のまま）。homeそのもの・直下・外と、一時dirの根・中身全部は拒否のまま。引き継いだ値を使うのは、単純なcommand（各commandが`rm`・`mkdir`・`ls`・`cd`・`find`・`git`・`npm`等の決まった名前で始まるか代入だけで、command置換・here-documentを含まない）の場合だけで、それ以外（`sudo`・`env`・`sh -c`・`eval`・`source`・`unset`・`printf -v`・前置の代入・`if`・`for`等）は従来どおり拒否する。`busybox`・`toybox`の applet、`chronic`・`gtimeout`の後ろの命令、GNU `parallel`の命令（`:::`の後の値を引数として付けた形。`:::`が無ければ`xargs`と同じ）、`fd -x`・`-X`の命令（`find -exec`と同じ。fdの名前のpatternは正規表現なので絞り込みに使わず、`-e`だけを`-name`と同じに絞る）も、付けない同じ命令と同じに判定する（`busybox rm -rf ~`・`parallel rm -rf ::: ~`・`fd . / -x rm -rf`は拒否、`busybox rm -rf ./build`・`parallel rm -rf ::: ./build/a`は通す）。parallelとfdのうち読み切れない形は、語に削除や package runner を含み得れば、対象が文字から分からないとして止める。知らないoption、命令が wrapper・shell・無い形、`::::`・`-a`、置換文字列、`-q`の無い shell の記号を含む語、script の名前を項目から取る形が当たる。起動役（`mise exec --`・`uv run`・`setsid`等、後ろの語を命令として起動する道具。外部変更の確認と同じ起動役の表と読み方を使う）の後ろの命令は、起動役を付けない同じ命令と同じに判定する（`mise exec -- rm -rf /`は拒否、`mise exec -- rm -rf ./build`は通す。`$TMPDIR`・`$HOME`も同じに扱い、`mise exec --cd d`・`uv run --directory d`の相対pathは`d`の下として調べ、`d`が静的に決まらなければ拒否する。`sg`のように語をshellのcodeとして渡す起動役は、そのcodeを読む。起動役の後ろの`$(…)`等の置換は、起動役のdirでなくshellのdirで調べる。続けて読む起動役は16個までで、それより多く重ねた後ろの削除は、読み切れない形として拒否する。`sudo`・`doas`・`env`・`nice`・`timeout`・`time`・`exec`・`command`・`nohup`等の前置きのoptionも、外部変更の確認・commitの確認と同じoptionの表（長いoption、次の語か`=`の後の値）で読み（`sudo --user root rm -rf /`・`timeout --signal KILL 5 rm -rf ~`・`/usr/bin/time -o /tmp/t rm -rf ~`は付けない形と同じに拒否）、実行場所を変えるoption（`env -C`・`--chdir`・`sudo -D`）は相対pathの対象の解決に使う（`env -C /etc rm -rf ssl`は`/etc/ssl`の削除として確認する）。実行場所が読めない形（値が静的に決まらない`env -C "$D"`、対象の利用者のhomeで動く`sudo -i`・`--login`、別のrootで動く`sudo -R`、別の利用者で動く`su -c`・`runuser -c`）では、相対pathの対象をshellのdirで判定し、その場所自身・上・中身全部を指す相対path（`.`・`..`・`../x`・`*`）だけを拒否する（新しい確認は出さない）。前置きの知らないoptionで命令の始まりが1つに決まらない形（`sudo --unknown x rm -rf ~`）は、optionが値を取らない読み方で判定し、他の読み方で根・home・systemのdir等を消すときだけ拒否する。`env -S`の文字列は削除を含み得るcodeとして読む。文字列をshellのcodeとして動かす道具（`flock <file> -c`・`watch`・`su -c`・`runuser -c`・`script -c`・`trap`）はそのcodeを、file の後ろの命令を起動する形（`flock <file> <命令>`、BSDの`script <file> <命令>`）はその命令を、外部変更の確認・commitの確認と同じ読み方で読む。`trap`のcodeは後で動くので、書いた所と、commandの最後（後のcd・代入の後）の両方で判定し、重い方に従う（`trap "rm -rf $T" EXIT`のように`trap`の語の中で今展開される変数は今の値を使う）。`find`の`-exec`ごとに、その終端（`;`・`{} +`）までの語を、その`-exec`の起動役だけで読む）。起動役の語を読み切れない形（知らないoption、静的に読めない語、命令の始まりが1つに決まらない形。例：`uv run --unknown rm -rf ./build`）と、別のroot・host・利用者で命令を動かす起動役（`chroot`・`nsenter`・`ssh`・`systemd-run`・`pkexec`・`firejail`）で、後ろの語に`rm`・`find`・`xargs`、または削除を含み得るcodeを渡すshell・`eval`があれば、起動する命令が分からないので確認でなく拒否する（起動役を外し、このshellの命令として、対象を作業場所の中の絶対pathで書く）。同じhost・rootで動くが命令を動かすdirが決まらない起動役（資料がdirを書いていないか、projectの根で動かす：`pnpm exec`・`yarn exec`・`yarn dlx`・`bun x`・`pixi run`・`hatch run`・`pdm run`・`rye run`・`devbox run`・`direnv exec`・`npm exec`・`npx`等）と、dirの指定が静的に決まらない形（`mise exec --cd "$D"`）では、後ろの命令を起動役を付けない形と同じに読む。絶対pathの対象は書いたとおりに判定し（作業場所の中は通し、`/opt/x`は確認、`~`・`/`は拒否）、相対pathの再帰削除だけを拒否する（理由に、起動役を外した命令を示す。例：`pnpm exec rm -rf coverage`は拒否し、`rm -rf coverage`か作業場所の中の絶対pathで書けば通る）。削除でない命令と再帰でない`rm`は、起動役を付けない形と同じに判定する。Bashツールのshellが設定fileでhookと違う`TMPDIR`を設定している場合は、hookの値で判定する（未確認の残り）。利用者が確かめられない実行（`claude -p`等）では実行されず、理由がAgentへ返る。`git worktree remove`、worktreeの中の削除、`mktemp -d`で同じcommandの変数に入れたdirの削除、引用符・here-document・commit messageの中に削除の文字があるだけの場合は通す（起動役の後ろでは、引用した値もshellのcodeとして読むので、`mise exec -- git commit -m "drop rm -rf old"`は通し、`mise exec -- git commit -m "rm -rf /"`は拒否する）。拒否・確認したcallでは案内を出さず、目印も作らない（次の書込みで出す）。判定はcommandの字句、対象のpath、`.git`の位置を調べる（network・別processなし）。削除でないcommandの出力は変わらない。外す方法は案内と共有で、別のoptionは無い。まだ採用していなければ`--no-edit-hook`で辞退し、採用済みなら`.claude/settings.json`の`edit-context --hook`の1項目を消す（配布記録により再追加されない）。既に登録した利用先では、ASCの更新で判定が加わる。[委任の記録](../skills/asc/references/coordination.md#委任の記録)はこの拒否・確認を外さない（Hostで確認つき・禁止にした操作と同じく、hookの判定が優先する）。

### 独立レビューのサブエージェントを待たせる

この判定は外した。以前の版は`ASC_REVIEW_WAIT=1`（`on`・`true`・`yes`）を置いたときだけ、背景で起動した独立レビューのサブエージェント（`asc-independent-reviewer`）と、準備した`request.md`を示さない起動を拒否していたが、この版では変数を置いても何もしない。レビュー結果の採用は`host-session claude-subagent --complete`で照合する。準備した`request.md`を示さない起動には、止めずに短い案内（結果は`--complete`で照合できず証拠にしないこと、用意と完了の手順）を`additionalContext`で1回だけ付ける（sessionごと、サブエージェントごと。案内はサブエージェントの結果と共にモデルへ届く）。提出・mergeの照合（`merge-check --reviewed`）は`completed`の記録を機械では確かめないため、証拠にしないことはAgentが守る。


### 外部を変える操作を確認つきにする

**この確認は安全の境界ではない。** hookはよくある操作で早めに利用者へ確認を出す補助である。実行・通信の制限にはHostのsandbox、権限設定と運用環境の通信制限を使う。

`project-assets`と`start`（`worktree-create`のstartを含む）は`hostSandbox`に観測結果を示す。Claude Codeは利用者と対象checkoutの設定ファイルの`sandbox.enabled`を読み、`/sandbox`で実効状態を確認・有効化するよう案内する。設定ファイルの観測は、管理設定や起動時のoverrideを含む実効状態の証明ではない。Codexは起動環境のsandbox markerを観測し、`/permissions`で作業に必要な制限を選ぶよう案内する。markerが無い場合は未確認とする。どちらのHostについてもASCが設定や認可を変更することはない。

通信先を許可するときは、利用者が必要性と送受信するデータを確かめ、対象ごとに承認する。開発先の候補はGitHubの`github.com`・`api.github.com`、npmの`registry.npmjs.org`。使う先だけを検討し、初めから一括・恒久許可しない。組織のregistry等は実際の接続先に置き換える。Claude Codeは未承認先に接続しない方針を選び、必要な`sandbox.network.allowedDomains`の項目を利用者が管理する。対応版では`sandbox.network.strictAllowlist`で未許可先を拒否できる。Codexは既定の通信制限を使い、必要な接続は個別承認する。

ドメインを許可すると同じ接続先への送信や変更も技術的に可能になり得る。利用者の操作許可、対象を限定した認証情報、shell以外のMCP等の連携先の権限、運用環境の通信制限も確認する。Hostの手順と適用範囲は[Claude Codeのsandbox設定](https://code.claude.com/docs/en/sandbox-setup)と[Codexの権限と安全性](https://learn.chatgpt.com/docs/agent-approvals-security)を参照する。

同じhookは、外部を変える次の操作を、案内より先に確認（`permissionDecision: "ask"`）にする。一覧の操作は拒否（deny）しない。中身を読み切れず外部の兆候も無いcommandは、確認も拒否もせずに通す（下記）。利用者が確かめられない実行（`claude -p`等）では実行されず、計画（plan・diff・`--dry-run`等）を示して利用者に委ねる理由がAgentへ返る（下の観測）。

- 基盤：`terraform`・`tofu`・`terragrunt`の`apply`・`destroy`・`import`・`taint`・`state rm`等、`pulumi up`・`destroy`等、`cdk deploy`・`destroy`、`sam deploy`、`serverless deploy`、`ansible-playbook`（`--check`を除く）。
- クラウド：`aws`の読取り以外の操作（`start-query`・`stop-query`・`test-invoke-*`・`test-state`は確認する。`test-*`で通すのは`events test-event-pattern`だけ。`describe-*`・`get-*`・`list-*`・`s3 ls`・`s3`からの`cp`等は通す）、`gcloud`・`az`の変更系の動詞（`create`・`delete`・`update`・`deploy`等。`config`・`auth`・`list`・`describe`等は通す）。
- cluster：`kubectl`・`oc`はoptionの値を除いた最初のsubcommandで判定し、未知の操作は確認する。`apply`・`delete`・`patch`・`scale`・`rollout restart`・`exec`・`debug`・`auth reconcile`・標準入力を送る`attach -i`（`-iq`等も含む）・`-- <command>`・`--delete`・`--names`で命令を指定した`oc observe`・手元からpodへの`cp`・`oc rsh`・podへの`oc rsync`等（`get`・`describe`・`logs`・`diff`・`rollout status`・標準入力を送らない`attach`・podから手元への`cp`と`oc rsync`・`auth can-i`・`auth whoami`・手元の`config`操作・`oc login`・`oc logout`・`oc status`・`oc projects`・命令を指定しない`oc observe`・`--dry-run`等は通す）。`helm`の`install`・`upgrade`・`uninstall`・`rollback`・`push`・`test`。
- 公開・反映：`npm`・`pnpm`・`yarn`の`publish`・`unpublish`・`deprecate`、`docker`・`podman`の`push`と`--push`、`gh release create`・`delete`等、`gh workflow run`、`gh run rerun`、`gh repo delete`、`firebase deploy`、`vercel --prod`、`netlify deploy --prod`、`fly deploy`、`wrangler deploy`。
- GitHubの守りの設定：`gh api`でのrulesetの作成・変更・削除（`repos/<owner>/<repo>/rulesets`・`orgs/<org>/rulesets`への`POST`・`PUT`・`PATCH`・`DELETE`）、branchの保護の変更・削除（`repos/<owner>/<repo>/branches/<branch>/protection`とその下）、GraphQLの`createBranchProtectionRule`・`updateBranchProtectionRule`・`deleteBranchProtectionRule`・`createRepositoryRuleset`・`updateRepositoryRuleset`・`deleteRepositoryRuleset`。`-F query=@<file>`のqueryは、hookが読めるfile（merge・`gh api`の確認と同じ読み方）なら命令に直接書いたqueryと同じに読む。読込み（`GET`）と、method・endpoint・queryを命令の文字や読めるfileから読めない形は、この一覧では確認にしない。起動時の確認（exec-shim）では、ほかの確認と同じく実行して記録する。
- 別の作業場所：sessionの作業場所と別のcheckout（`git -C`・`cd`の先）や、worktreeを持つ本体のcheckoutでの`git reset --hard`、`git worktree remove --force`、繰返し（`for`・`while`・`xargs`）の中の`gh issue close`・`gh pr close`。
- `git push`の3つの形だけ：force push（`--force`・`-f`・`--force-with-lease`・`+`の付いたrefspec・`--mirror`。`--force-if-includes`だけでは書き換えないので含めない）、行き先が既定のbranchのpush、既定のbranchの削除（`--delete main`・`:main`）。既定のbranchは`main`・`master`と、push先のremoteのHEAD（`refs/remotes/<remote>/HEAD`）。push先がURL・pathのとき、そのremoteのHEADが分からないとき、fetchとpushのURLが違うときは、全てのremoteのHEADを既定のbranchとする（`origin`のHEADが`main`、別のremoteのHEADが`develop`なら、`git push origin develop`も確認になり、Codexでは拒否になる）。行き先は、refspecと、設定（`push.default`・upstream・`remote.<name>.push`）から起動時の確認のshimと同じ規則で、pushを実行する場所（`cd`・`env -C`・起動役・`git -C`）のgitの設定を読んで決める。作業用のbranchへのpush（`git push -u origin fix/x`・作業用のbranchで`git push`）とその削除は止めない。場所か設定を読めない時（変数で決まるdirectory・無いdirectory・`GIT_DIR`・同じ命令の前でbranchか設定を変え得る命令（`git checkout`・`switch`・`config`・`remote`・`branch -m`等・`gh pr checkout`）がある）は語だけで判定し、設定だけが行き先を決めるpush（refspecの無い`git push`・`HEAD`）は止めない（入れていれば起動時の確認のshimが実行の時に判定する）。変数・コマンド置換の語は書いたまま読み、今のbranchを出す`"$(git branch --show-current)"`は`HEAD`として読む。`--dry-run`・`-n`は書き込まないので確認にしない。optionは、git v2.50.1の`builtin/push.c`の表を写した1つの表とgitのparse-optionsの規則（完全な名前を先に採る・一意な前置・`--no-`はそのoptionが立てたbitを全て消す・最後の語を採る）で読む（`--set`は`--set-upstream`、`--force --no-mirror`は普通のpush）。gitがpushの前に止まる語（曖昧な前置`--fo`・知らないoption等）は、pushしないので確認にしない。`push.default=simple`（既定）では、upstreamの名前が今のbranchと違うと、gitはupstreamのremoteへのpushを断るので、今のbranchだけを行き先とする（`origin/main`から作ったbranchの`git push`は止めない）。Codexではこの確認は拒否になる（Codexはhookの確認を拒否として扱う）ので、作業用のbranchへpushし、既定のbranchへはPRとmergeの手順で入れる。

`kubectl`・`oc`・`helm`・`npm publish`等で、`--dry-run=false`・`--dry-run=none`や値が不明な指定は変更の確認を省かない。試行には`--dry-run`や、対応する操作で`--dry-run=client`・`--dry-run=server`を使う。

`env`・`sudo`・`time`・`timeout`・`nohup`・`xargs`・`npx`・`pnpm exec`等の前置き、代入の前置き、`terraform -chdir=… apply`・`kubectl -n … apply`のような前のoption、`bash -c`・`sh -c`・`eval`・shellへのhere-document・`$(…)`の中も読む。redirectの対象に書いた置換（`cat < <(…)`・`<<< "$(…)"`・`> "$(…)"`・`> >(…)`）の中も読み、`>(…)`の中のcodeは、commandの出力を外からの標準入力として受けるものとして読む（`curl … > >(bash)`・`exec > >(sh)`は確認になる）。`npm exec`・`pnpm dlx`・`npx`・`pnpx`・`bunx`等は、`exec`の前後のoption（`--registry …`・`-p …`等）と、操作の前後どちらに置いた`--`も越えて起動するcommandを読み、`-c`・`--call`の文字列も読む（`npx`・`npm exec`の直後がcommand名なら、その後ろの`-c`はnpmのcallとしては読まない。起動先がshellなら読む）。値を取るか分からないoption（`npm --tag next publish`・`docker --config /x push`・`gh -R o/r release create`）は、次の語を値とみる読み方とみない読み方の両方で調べ、どちらかで一覧の操作になれば確認する。そのため、値を取るoptionの値がたまたま`publish`等の名前のとき（`pnpm --filter publish build`・`yarn --cwd publish build`）も確認になる（既知の止めすぎ）。値を取ると分かっているoption（npmの`--prefix`・`-w`・`--workspace`・`--registry`・`--tag`等）の次の語は値として読むので、`npm --prefix publish install`は通す。読み方が多すぎて読み切れないcommand（入れ子の`npm exec`等）と、4段以上の入れ子の奥にcodeが残るcommandは、下の「外部の兆候」があれば確認にし、無ければ通す（読み方が多すぎるcommandでは、一覧のprogram名があるだけでも兆候とみなす。`echo $(echo $(echo $(echo $(terraform apply))))`は確認になり、4段の`sh -c 'echo ok'`は通る）。引用符・commit message・`cat <<EOF`の本文の中の文字だけでは確認しない。判定はcommandの字句と、（`git reset --hard`だけ）`.git`の位置と、commandが実行するscript file（下記）を読み、network・別processを使わない。例外は`git push`の行き先の判定で、pushを実行する場所の設定を読むため、読取りだけのgitの命令（`git config --list`・`symbolic-ref`・`remote get-url`・`for-each-ref`。各3秒まで）を子processとして起動する。安全判定で例外が起きたら確認を求める。当てはまらないcommandの出力は変わらない。

実行する内容がcommandの字句に書かれていない起動は、読み切れないcodeとして扱う。この段落と次の段落で「確認にする」「確認になる」と書く読み切れない形は、下の「外部の兆候」があるときは確認になり、兆候が無ければ通す（一覧の操作そのものと、一覧の語と一覧のprogramの名前が変数・入力で埋まる形と、commandに書いたshellでないinterpreterのcodeが字句の定数でない値を評価・実行する形（下記）は、従来どおり確認にする）。shell（`bash`・`sh`・`zsh`等のほか`fish`・`tcsh`・`pwsh`・`busybox sh`等）・`eval`・`source`・shellでないinterpreter（`node`・`deno`・`python`・`perl`・`ruby`・`php`・`lua`等）・文字列を実行するcommand（`trap`・`watch`・`su -c`・`flock -c`・`script -c`・`env -S`）が、pipe・`/dev/stdin`・`/dev/fd/N`・`/proc/…`・`<(…)`から読むcode（`curl … | bash`・`bash <(…)`・`source /dev/stdin`・`bash /dev/fd/3 3< <(…)`）、外から来る標準入力（`{ bash; } <<< "$c"`・`( sh ) < <(…)`・`done <<< "$c"`・`exec < <(…); sh`・`curl … | sh -c 'bash'`）、変数・`$(…)`・backquoteで決まるcode（`eval "$c"`・`sh -c "$c"`・`bash <<< "$c"`・展開を含むhere-document・`python3 -c "$code"`・`watch "$c"`）、pipe等の標準入力があるときに変数で決まるpath（`… | bash "${f:-/dev/stdin}"`）、`xargs`・`parallel`等の入力で決まるcodeやcommand（`xargs sh -c`・`xargs -I % sh -c '%'`・commandの無い`parallel`・`xargs env`・`xargs sudo`）と、名前の最後の`/`より後ろが変数・`$(…)`で決まるcommand（`$c`・`"$c" apply`・`$(cat /tmp/cmd)`・`${C:-/bin/sh}`）、名前をglob・braceで決めるcommand（`/bin/ba?h`・`{bash,}`）である。相対pathは実行場所で解決して判定し（`cd /dev; bash stdin`）、実行場所が分からないときは、streamを指し得る名前（`stdin`・`0`・`fd/3`等）を確認にする。`sudo -u root -s`のような値を取るoptionの後ろの`-s`・`-i`も読む。

`gh`・`git`の操作を選ぶ語（`gh`のcommandとsubcommand（`pr merge`。3段の`gh repo deploy-key delete`・`gh codespace ports forward`等は3つ目まで）、`git`のsubcommand、それらの前のoption）が、`xargs`・`parallel`・`find -exec`・`fd -x`の入力（置換文字列の`-I`・`-J`・`{}`と、書いた語が操作より前で終わる時に末尾に足す入力：`xargs gh`・`xargs gh pr`・`xargs git`）か、コマンド置換（`$(…)`・backquote）で実行時に決まる形は、外部の兆候によらず拒否する（`echo pr | xargs -I{} gh {} merge 1`・`echo merge | xargs -I{} gh pr {} 1`・`gh "$(echo pr)" merge 1`・`echo push | xargs -I{} git {} --force origin main`・`cat f | xargs gh`）。merge・force push・既定のbranchへのpush・その他の書込みのどれになるかが実行の時まで決まらず、利用者に確かめても判断できないので、確認にしない。理由には、subcommandとその前のoptionを字句で直接書き、対象が複数なら先に読んで1つずつ字句の命令として書く、という書き方が入る。`gh`の分は`gh pr merge`になり得るので、mergeの判定（下の「mergeの直前に期待HEADの拘束を確かめる」の節）も同じ判定の関数で拒否する（`parallel`・`find -exec`・`fd -x`・`env -S`の中の形も、mergeの判定が自分で読む。外部変更の判定を`ASC_EXTERNAL_CHANGE_ASK=0`で外しても働く）。操作の後ろの語（`gh pr view "$(git branch --show-current)"`・`git push -u origin "$(git branch --show-current)"`・`xargs gh pr view`）と、操作の前のoptionの値（`gh -R "$(…)"`・`gh --repo="$(…)"`・`git -C "$(pwd)"`・`git --git-dir="$(…)"`・`xargs -I% git -C % pull`）はdataとして今までどおり判定する。ただし、optionの値でも、引用しないコマンド置換は語に分かれて操作を足し得るので拒否する（`gh -R $(echo o/r pr merge 1)`・`git -C $(…) status`・引用しない`${…}`の中の`gh -R ${X:-$(…)}`）。値は二重引用符で囲む（`"${X:-$(…)}"`・`${X:-"$(…)"}`・`"${X:-"$(…)"}"`は語に分かれない）。二重引用符の中の`${…}`にある`'`・`$'`は、bashは対として読んで`}`を探し、zsh・dash・POSIX modeのbashは文字として読む。2つの読み方で語の終わりが違う形（`echo "${X:-'}"; gh pr merge 1; echo "'}"`）は、その後ろの命令を読めないので、mergeと削除の判定は拒否し、外部変更の判定は確認にする（終わりが同じ`"${X:-'}'}"`・`"${X:-'a'}"`は今までどおり読む）。既定値に引用符が要る時は、先に変数へ入れて`"${X:-$D}"`と書く。展開が語に分かれるかは、commandの字句を読んだ時の引用の状態の記録だけで判定し、字句を読み直さない。操作か操作の前のoptionの位置にある変数（`gh "$X" pr merge 1`・`gh pr "$X" 1`・`X=pr; gh $X merge 1`・`git "$X" push`）は、読めない語として扱う（`X='-Ro/r'`なら`gh`の対象のrepositoryが変わる）。引用した変数は1つの語なので、そこに入り得るcommand・subcommandの語、値を取らないoption、次の語を値に取るoptionのそれぞれとして読み、どれかが一覧の操作か`gh pr merge`になる時に確認にする（`gh "$S" view 12`・`gh -H "$H" api …`は通る）。引用しない変数と、引用しても1つずつの語に分かれる`"$@"`・`"${a[@]}"`は、何語にもなり得るので確認にする。その後ろの語はoptionの後ろとして読み、操作の位置のコマンド置換は拒否する。`gh`の分で`gh pr merge`になり得る形は、mergeの判定が拒否する（書いたcommandが`pr`でない`gh repo $C`は除く）。optionの値の変数（`gh -R "$REPO"`・`gh -R $REPO`）はdataのままにする。`gh api`のendpoint（2つ目の語）は、下の`gh api`の表で判定する。

判定は「知らないものは確認」の向きで行う。外からの標準入力（pipe・`/dev/stdin`等のstream・`<(…)`・展開を含むhere-string/document、それらを受けたgroup・loop・`exec`）を受け取るcommandは、dataとして読むだけと分かっているcommand（`grep`・`rg`・`jq`・`head`・`tail`・`sort`・`wc`・`cat`・`less`・`cut`・`tr`・`uniq`・`tee`・`diff`・`base64`・`pbcopy`・`git`、`read`等のshellの組込み、`ls`・`rm`等の標準入力を読まないcommand。`sed`はscriptを文法どおりに読み（addressの数・`$`・`/re/`・`\cREc`と修飾子`I`・`M`、`,`・`+`・`~`・`!`、各commandの引数。GNUとBSDの両方の読み方）、commandの無い`e`と`s`の`e` flagが無いとき（`/x/Ie`・`\,x,e`もこれに当たり、どちらの読み方でも読めないscriptは実行し得るとみなす）、`awk`はscriptに`getline`、字句の文字列1つでない`system(…)`、文頭の`@include`・`@load`、`@name(`の形、`print`・`printf`と同じ文の中の後ろにある`|`（`||`を除く）・`>`が無いとき（文字列・正規表現の中は読み分けないため、`print`の後の`;`・`{`・`}`までに引用符が奇数個あるか`/`・`#`・`\`があれば、その後の`|`・`>`も数える。`/error|warn/`・`FS="|"`・`"@"`・`if($1>5)`は通す。これらは標準入力の有無によらず確認になる）、`sort`は`--compress-program`の無いとき、`git`はshellで実行する設定の無いとき）でなければ確認にする。`coproc`の後ろの起動（`coproc bash`・`coproc { …; }`）と、同じBash commandの`mkfifo`で作り得るnamed pipeを字句のpathで読む起動は、標準入力を外から書き込めるものとして扱う。`sed`・`awk`のscriptがstream・`<(…)`・変数で決まるもの（`sed "$s" f`・`awk -f /dev/stdin`・`sed -f - f`・`awk -f <(…) f`）は、標準入力の有無によらず確認にする。字句のscript file（`sed -f x.sed`）は通す。`xargs`・`parallel`が入力を末尾に足す形（置換文字列の無い形）で、入力が外（pipe・file・引数のfile・変数）から来るときは、入力をoptionとして受けてもcode・commandを受け取らないと分かっているcommand（`rm`・`ls`・`cat`・`grep`・`wc`・`head`・`tail`・`stat`・`file`・`du`・`chmod`・`chown`・`touch`・`mkdir`・`rmdir`・`echo`・`printf`・`jq`・`gzip`等、`git add`・`git rm`・`git branch`等の一部のsubcommand、`e`の無い字句のscriptを持ち最後の語が`--`の`sed`（GNU sedはどこにあるoptionも読むため）、最後の語が`--`の`prettier`・`eslint`（`--plugin`・`-c`でcodeを読み込むため）、上の条件を満たす字句のscriptを引数で渡す`awk`）だけを通し、ほかは確認にする（`xargs vim < f`・`xargs make < f`・`xargs wget < urls.txt`・`ls | xargs rg foo`・`xargs zip out.zip < list.txt`も確認になる）。`A=/p/x.mjs; node $A x`のように固定の値だけを代入した変数で渡すscriptは1語とみなすが、同じBash commandに変数を設定し得る語（`read`・`declare`・`typeset`・`local`・`export`・`eval`・`printf -v`・`mapfile`・`source`・`.`・`unset`・`let`・`${!`等。引用符や`\`で書いたもの（`'read'`・`\read`）を含む）・loop・`IFS`、または最初の代入からscriptまでに別の展開があれば、そうみなさない。BSDの`sed -i`は次の語をsuffixとみる読み方も調べるため、`sed -i 's/a/b/' "$f"`も確認になる。`git`の`-c`・`--config-env`・環境変数で渡す、shellで実行する設定（`alias.*`の`!…`・`core.pager`・`core.sshCommand`・`core.editor`・`diff.external`・`*.textconv`・`GIT_SSH_COMMAND`等）は、そのcodeを読んで判定し、変数・`$`・backquote・外からの標準入力・環境変数で決まるものは確認にする。Bash commandの中で定義した関数・aliasの呼出しも、この表に当てはめない。例えば`curl … | make -f -`・`cat x | npx prettier --stdin-filepath f`・`git diff | delta`・`… | while read f; do npx prettier "$f"; done`は確認になる。引数からcommandを起動すると分かっているprogram（`setsid`・`stdbuf`・`caffeinate`・`ionice`・`chrt`・`taskset`・`chroot`・`unbuffer`・`strace`・`uv run`・`poetry run`・`mise exec`・`bundle exec`・`pnpm exec`等）は、optionの後ろのどの語も起動するcommandとして読み（値を取ると分かっているoptionの値は読まない。`mise exec`は`-C`・`--cd`等の値を飛ばし、`--`の後ろをcommandとして、`-c`の文字列をshellのcodeとして読む。`mise exec --cd`・`uv run --directory`・`conda run --cwd`・`pnpm -C`・`yarn --cwd`・`bun --cwd`・`poetry -C`のdirectoryは、`env -C`と同じく起動するcommandと、それが相対pathで名指すscriptの実行場所として読む）、その名前が変数・`$(…)`・`xargs`・`parallel`の入力で決まるもの（`setsid "$c"`・`stdbuf -oL $c`・`xargs -L1 setsid`・`xargs -I % setsid %`・`pnpm exec "$c"`）は確認にする。`ssh host …`・`sg group …`の後ろの語はshellのcodeとして読み、変数・置換・入力を含めば確認にする（`ssh host "$c"`。`ssh "$host" uptime`は通す）。それ以外の一覧に無いprogramは、引数にshell・interpreter・前置き・一覧のprogramの名前が独立した語として現れたら、その語以降を起動とみなして読む（`stdbuf -oL terraform apply`・`setsid bash -c "$c"`）。commandを値に取るoption（名前が`command`・`cmd`・`exec`・`program`・`eval`・`shell`・`rsh`・`pre`・`preview`・`pager`・`editor`で終わるlong option、`tar -I`・`rsync -e`・`ssh -o ProxyCommand=…`等）の値は、shellのcodeとして読み、変数・置換・入力で決まれば確認にする（`tar -I "$c"`・`rg --pre "$c"`・`sort --compress-program="$c"`）。名前の表に無いprogram（`nu`・`R`・`expect`・`elixir`等）の`-c`・`-e`・`--eval`・`--command`・`--exec`の値も、変数・置換・入力で決まれば確認にし、字句のときは外部の兆候（下記）があれば確認にする（`nu -c "$c"`・`nu -c 'terraform apply'`。`psql -c "$SQL"`・`npx tsx -e "$code"`も確認になる。compiler・`make`・`curl`・`pytest`・`eslint`等の`-c`・`-e`は対象にしない）。`flock file command`・BSDの`script file command`・`runuser -u <user> command`も同じく、起動するcommandとして読む（utilの`script`の`-t`・`--timing`は値を同じ語でだけ取るので、後ろの`-c`はoptionとして読む）（`flock /tmp/l git log "$ref"`は通す）。一覧のprogramの語が変数・`xargs`・`parallel`の入力で決まり、一覧の操作になり得るもの（`terraform $verb`・`echo apply | xargs terraform`・`cat v | parallel terraform {}`・`git $sub`・`git "$sub"`）も確認にする（`gh`・`git`の操作を選ぶ語が入力・コマンド置換で決まる形（`cat v | xargs gh release`・`xargs git`）は、前の段落のとおり拒否する）。値を取ると分かっているoptionの値（`pnpm --filter "$pkg" build`・`yarn --cwd "$dir" build`・`docker -H "$host" ps`・`kubectl --context "$c" get pods`）は、操作の語として試さない。shellでないinterpreterのcodeはcommandとして読まず、commandに書かれたcode（`-c`・`-e`・here-document・同じcommandの中で書いたscript）は、危ないことを実行する箇所（processの起動・codeの評価・外部への書込みの通信・再帰の削除）に何が届くかで判定する。文字列・comment・fileへ書く内容の中の語はdataとして読み、確認にしない（`python3 -c "print('terraform apply')"`、手元の下書きを読んで`npm publish`という文を書き足して保存する長い`python3 - <<'EOF'`は、`-c`・here-document・書いたscriptのどれで書いても通す）。ただし、そのcodeの文は、同じBash commandの読み切れない命令にとっては兆候として残る。一覧の操作の語を含むcode（commandに書いたもの、commandの中で書いて実行するscript）と、同じBash commandの中のdataとして読むだけと分からないcommand（scriptの実行、`make`・`pytest`・`gh`等）が並ぶときは、順序によらず確認にする（codeが書いたfileを実行・読込みし得るため。loop・関数では前に書いたcommandが後に実行される。interpreterが書くfileは追わない）。そのcodeが自分で起動するprogramも同じに読み、dataとして読むだけと分からないprogram（`make`・`npm run`・`pytest`、読むだけでない`git`等。既定の名前の`Makefile`・`package.json`・`conftest.py`・hookを読み込み得る）は確認にする。起動の語そのもの（`os.execvp('kubectl', ['kubectl','get','pods'])`の`kubectl`）は、この兆候に数えない（その起動は命令として判定する）。除くのは起動の呼出しの中のprogramの語（argv0を含む）だけで、その呼出しの引数の文字列（`sed -i`へ渡す内容等）と、ほかの場所（fileへ書く内容等）の同じ文字列は兆候に数える。一覧の操作の語を含み、fileへ書き込み得るcode（呼出しが、字句の読取りのmodeの`open`（`open(p)`・`Path(p).open()`・`fs.openSync(p, 'r')`・perlの`open(F, '<', p)`等）、読むだけのfileの呼出し（`os.path`・`fs.readFileSync`・`read_text`等）、閉じた一覧の呼出し（`print`・`len`・`json`・`re`・文字列とlistのmethod等）とcodeが定義した関数だけでないもの。書込みのmode・値のmode・一覧に無い呼出し・`os.write`・`fs.writeSync`・括弧の無い呼出し（`open F, '>…'`・`File.write p, s`）・別名やimportで持つfileのmoduleの関数（`import shutil as sh`・`from shutil import copy`・`const w = require('fs').writeFileSync`）、書き込み得るprogramの起動（`tee`・`cp`等。読むだけの`git`・`cat`等を除く）は書き込み得るとみなす）は、既定の名前の設定・hook・build fileを読み込み得るprogram（`git`（読むだけのsubcommandも`.git/config`・hookを読む）・`make`・`npm`・`yarn`・`pnpm`・`cargo`・`pytest`・`direnv`）と同じBash commandに並ぶとき（`$(…)`の中、`env`等の前置きの後を含む）、またはそれらを自分で起動するとき、順序によらず確認にする（`python3 -c "open('.git/config','a').write('…terraform apply…')"; git status`）。fileへ書き込まないcode（`print('terraform apply is planned')`）は、これらと並べても通す。書込み先が字句で決まるときは、その先で判断する。文書（`.md`・`.txt`・`.html`・`.csv`・`.log`・画像等。`pytest`が既定で読む`test*.txt`は除く）だけを書くcodeは通す。読むだけの`git`（`status`・`diff`・`log`等。設定・repository・programを指すoptionの`-c`・`--git-dir`・`--exec-path`等の付いたものは除く）と並ぶときは、`.git`の中（名前の大文字と小文字は区別しない）・git directoryの名前のfile（`HEAD`・`config`・`packed-refs`等。`git -C d`は`d`をgit directoryとして読み得る）・`gitconfig`・`.gitmodules`・hookの置き場（`.husky`・名前にhookを含むdirectory）・`.pre-commit-config.yaml`を書くときと、書込み先が決まらないときだけ確認にする。hookを走らせる`git`（`commit`・`push`等）と他のprogramと並ぶときは、文書のほかのfileを書くときと、書込み先が決まらないときに確認にする。書込み先は、字句の文字列、代入した名前（何度代入しても、代入ごとの値で判断する。`+=`等の複合代入とloopの変数は決まらない）、`+`・`/`・`os.path.join`・`path.join`・`Path(…)`による連結、codeが定義した関数の引数（その関数のすべての呼出しの、同じ位置の引数で判断する。呼ばない関数の引数は書込み先にならない。値として渡す関数・`export`する関数・decoratorを付けた関数・pythonのclassのmethodと`__init__`等の引数、関数の外でも同じ名前を使う引数は決まらない）から読む。codeが作るlink（`os.symlink`・`os.link`・`fs.symlinkSync`等）は、どこを指すか決まらないので書込み先が決まらない。文字列のmethodと同じ名前の`replace`・`copy`は、受け手が文字列と分かるとき（字句、`read`・`read_text`・`readFileSync`・`json.dumps`・`join`等の結果、その文字列のmethod、すべての代入がそれである名前）だけ文字列のmethodとして読み、それ以外（`Path(p).replace(q)`・fs-extraの`copy`）は書込みとみなす。fileの関数を値として渡す形（`map(open, …)`・`forEach(fs.appendFileSync)`）と、呼ぶ先が名前か`名前.member`でない呼出し（添字で取り出した`fs['appendFileSync']`の呼出し・`f()(…)`）も書込みとみなす。その場で書いて呼ぶ関数（`(() => {…})()`）は、本体を読む。すでにlinkである書込み先（またはlinkの下の先、別のhard linkを持つfile。interpreterが動く作業場所で調べる。作業場所が値で決まるときは調べない）、escapeを含む字句の先（`'\x2egit/config'`）、unpacking・型注釈・`:=`で代入した名前（`p, = […]`・`p: str = …`）は決まらない。`io.open`・`codecs.open`等のmoduleの`open`は第1引数を書込み先として読む。loop・関数の中の相対の`chdir`は、何度動くか決まらないので行き先が決まらない。外側の`chdir`の後に評価する字句の文字列の相対pathの削除は、その行き先で削除の確認へ渡す。限界：interpreterのcodeの呼び方（別名・import・値として渡す関数・計算した受け手等）は、静的な読取りではすべてを追えない。ここに書いた形のほかの書き方で書込みを隠すcodeは、うっかりを防ぐ範囲の外であり、形を足して追うことはしない。fileへ書くoptionの付いた`git`（`git log --output=…`・`-o`）は読むだけとみなさない。processを起動する呼出しの字句の引数（`os.system('terraform apply')`・`subprocess.run(['gh','pr','merge','1'])`）は、そのBash commandを直接書いた場合と同じに、外部変更・merge・削除・`gh api`の判定にかける。定数の文字列を評価する呼出し（`exec('…')`・`eval("…")`）は、その文字列をcodeとして読み直す。起動した命令が書いたscript fileを実行する（`bash x.sh`・`python3 x.py`）ときは、codeの全文の語を兆候として読む（codeが書いた内容を実行し得るため）。networkのmoduleや名前（`requests`・`httpx`・`urllib.request`・`urllib3`・`http.client`・`socket`・`smtplib`等、nodeの`http`・`https`・`net`・`axios`等、`fetch`・`Request`・`XMLHttpRequest`・`WebSocket`）を使うcodeは、どの使い方も、codeに書いたGET・HEADでdataもbodyも送らない形（`requests.get(url, timeout=5)`・`urlopen(url, timeout=5)`・`fetch(url)`・`https.get(url, cb)`、methodとoptionを字句のobjectに書いた`fetch`・`axios`）と読めるときだけ通す。それ以外（`requests.post`・dataを付けた`urllib`・`fetch(…, {method: 'POST'})`・`OPTIONS`等のmethod、計算したmethod、名前に入れたoption（`http.request(opts)`）、別の名前に入れたmoduleの関数（`f=requests.post`）、moduleの名前をすべて取り込むimport（`from requests import *`）、socketの接続・送信、`smtplib`等の送るだけのmoduleの使用）は確認にする。importだけのものと、読むだけの名前（`socket.gethostname()`・`urllib.parse`）は通す。processの起動・評価・通信の能力を使うcodeでは、読み切れない使い方を確認の側に倒す。文字列へ補間するcode（pythonのf-string・JavaScriptのtemplateの`${…}`・ruby・perlの`#{…}`・`@{[ … ]}`）・`exec`等に渡す字句の文字列（`new Function`は全ての引数）は、それぞれcodeとして同じ判定にかけ、3段より深い入れ子は確認にする。`import * as cp from 'node:child_process'`・`import cp from …`も別名として読む。起動の引数に、`eval`等の評価・起動・反射（`getattr`等）の呼出しや、`\x66`のようなescapeを含む文字列があれば、dataとして通さない。作業場所を変える起動（`cwd='/other'`・`os.chdir('/other')`）は、そのdirectoryへ`cd`した命令として判定し、directoryが値で決まるもの（`cwd=os.environ['D']`）は、dataとして読むだけのprogramの起動でなければ確認にする。値で名指すmoduleを読み込むcode（`require(process.argv[1])`）に渡す、scriptの後ろの字句の語は、命令として他の判定にかける（`node -e 'require(process.argv[1])' ./r.cjs rm -rf /`は削除の判定で拒否する）。字句のpathの再帰の削除（`shutil.rmtree('…')`・`fs.rmSync('…', {recursive: true})`）は、`rm -rf`を直接書いた場合と同じに削除の判定にかける（作業場所の外は確認、`/tmp`の下と作業場所の中は通す）。pathが字句だけでない再帰の削除（`shutil.rmtree(sys.argv[1])`・`'/home/' + name`）、削除の関数を呼出しと別名の無いimport以外で使うもの（`from shutil import rmtree as rm`・`f=shutil.rmtree`・`{rmSync: del}`）、作業場所を値で変えた後の相対pathの再帰の削除は確認にする。`rmSync`等のoptionは、字句のobjectで`recursive`が無いか`false`のときだけ再帰でないとみなし、それ以外（`{'recursive': true}`・`{recursive: flag}`・名前に入れたoption・`...`）は再帰として削除の判定にかける。`os.chdir('/')`の後の`shutil.rmtree('home')`は、変えた先で解いたpathで判定する。これとは別に、processを起動するAPI・codeを評価するAPI（`system`・`exec`・`spawn`・`popen`・`subprocess`の`run`等・`child_process`・`eval`・`Function`・`runInContext`・`compile`・`load`・`require(…)`・`instance_eval`等。`compile`・`load`・`require`は`re.compile`のようなmethodの呼出しを除き、JavaScriptの`exec`・`spawn`はprocessのmoduleを名指すときだけ）の引数が字句の定数（補間の無い文字列・数・それらのlist・map・keyword引数）でないときに確認にする。ただし、起動するprogramが字句の定数で、引数から命令・code・programを受け取らないと分かっているprogramの閉じた一覧（`ls`・`cat`・`head`・`grep`・`jq`・`diff`・`mkdir`等。起動役・shell・interpreter・`awk`・`sed`・`sort`・`rg`・`find`・`make`等は含めない）にあるとき（`subprocess.run(['ls', d])`・`spawnSync('cat', [f])`）、`git`では読むだけで引数から何も実行しないsubcommand（`log`・`show`・`diff`・`status`・`rev-parse`等。`grep`は`-O`がpagerを起動するので含めない）のとき（`subprocess.run(['git','log',ref])`）は、後ろの値を引数のdataとして通す。呼出しのkeywordが、起動するprogramを変えないもの（`cwd`・`check`・`text`・`capture_output`・`stdout`・`input`・`timeout`等。nodeでは字句のobject 1つ）だけのときに限る（`shell`・`executable`・`env`・位置の引数・`**kw`・名前に入れたoptionがあれば従来どおり）。また、processを起動する呼出しは、引数の形（先頭のmode、`[program, argv0]`の並び、perlの`system { … }`）によらず、呼出しの文字列を順に並べたものも命令として読む（keyword・optionの値は除く）。新しいprocessの名前（argv0）を受け取る呼出し（pythonの`os.exec*`・`os.spawn*`・`posix_spawn*`、perlの`system { … }`、rubyの`[program, argv0]`）は、その語を除いても読む。名前の添字は、processのmoduleや評価の名前（`os.__dict__[k]`・`cp[k]`。`const cp=require('child_process')`のような別名を含む）の添字だけを読み、dataの添字（`d[k]`）は確認にしない（添字で取り出した値をそのまま呼ぶ形（`d[k]`の値の呼出し）は従来どおり確認）。`os`・`global`・`compile`・`load`等の語は、codeの位置にあるときだけ数え、文字列の中では数えない。perlの置換・patternの文字列（`s///`の`e`の無い置換の文字列・`m//`・`qr//`・項の位置の`/…/`・`tr`・`y`・`q`・`qw`・`qq`）はcodeでなくdataとして読み（`s/a\(b\)/spawn(x)/`は確認にしない）、`e`付きの置換の文字列（`ee`はその値をさらに評価するので確認にする）、patternの`(?{…})`等のcode block、`'`以外の区切りで書いた文字列の中のcodeを呼び得る補間（`@{[ … ]}`・`${\ … }`・添字）はcodeとして読む。後者（字句の定数でない値を評価・実行する形）は、兆候が無くても形だけで確認にする（同じcommandの中で書いたscript fileも同じ。`node -e 'eval(process.argv[1])' "$c"`・`python3 -c 'eval(input())'`・`python3 -c "import os;exec(os.environ['C'])"`・`python3 -c "…importlib.import_module('socket')…exec(s.recv(9999))"`）。値で名指すmoduleの読込み（nodeの`require(x)`・`import(x)`、pythonの`__import__(x)`・`import_module(x)`）は、pathで実行するscript（`python3 "$X/fix.py"`）と同じ手元のcodeの読込みとして、形だけでは確認にしない（`node -e 'const p=require(process.argv[1])' "$F"`は通す。読み込んだmoduleは`child_process`であり得るものとして、それに対する呼出しは従来どおり読む）。値がxargs・find・parallelの入力、commandに書いていない標準入力、環境変数から来るときは、従来どおり確認にする。そのcodeに渡す字句の引数は、merge・削除・`gh api`の判定にかける。diskにある手元のscript file（`node build.mjs`）は手元のcodeとして、この形では確認にせず、processを起動する呼出しの字句の引数だけを読む（下記）。引数の出どころは列挙しない（`` perl -e 'system `curl …`' ``・`.then(eval)`・`eval(file_get_contents(…))`・`execSync(readFileSync(…))`・`f=os.system`も確認になる。`subprocess.run(['git','log'], check=True)`・`execSync('git status')`は通す）。commandに書かれたcode（`bash -c '…'`・shellへのhere-document・`echo …`・`cat <<EOF`から`sh`へのpipe・`watch '…'`・`env -S '…'`）は読んで判定し、名前で指定したscript fileのうち、fileを読めないもの（無いfile・binary・実行場所の分からない相対path・変数で決まるpath：`source "$VENV/bin/activate"`）、標準入力をdataとして読む起動（`… | python3 -c '…'`・`… | python3 -m json.tool`）、引数だけの変数（`ls "$DIR"`・`git log "$ref"`・`gh pr view "$n"`）、pathの一部の`$(…)`（`$(go env GOPATH)/bin/tool`）は通す。`eval "$(mise activate bash)"`のように出力をcodeとして読む起動も確認になる。同じBash commandの中で書いたfile（出力のredirect・`tee`・`curl -o`・`curl -O`・`wget`・streamや変数からの`cp`・追記）をscriptとして実行する形（`bash i.sh`・`source i.sh`・`python3 x.py`・`./x`）は、書いた内容が外からの入力で決まれば確認にする（`curl … -o i.sh && bash i.sh`・`cp /dev/stdin x.py && python3 x.py`）。字句で書いた内容（`cat > s.sh <<'EOF'`・字句の`echo`）は、そのscriptのcodeとして読む。fileは名前の最後の部分で照合し、変数・globで決まる名前はどれとも一致するとみなす。同じBash commandの中で外から来る内容を書いた後（`curl`・`wget`・`ssh`・`git clone`、`gh`・`aws`・`gcloud`・`az`等のserviceのprogramで取得した後の、ダウンロード・出力のredirect・展開した書庫・`aws s3 cp`・`gh pr checkout`など。fileの名前が分かるかどうかは問わない）に来るcommandは、中身を実行しないと分かっているdata program（上の表の`cat`・`grep`・`jq`・`wc`・`gzip`・`sed -i`等、`tar`・`unzip`・`7z`、`ls`・`mv`・`chmod`等、`curl`・`wget`等）でなければ、programや名指すfileによらず確認にする。programはoptionで（`awk -f`・`node -r`・`make -f`）、または既定の名前で（`Makefile`・`conftest.py`・`.envrc`）、書いたfileをcodeとして読み込み得るためである（`git clone … && awk -f r/p.awk f`・`curl -o Makefile … && make`・`curl -o conftest.py … && pytest`・`curl -o .envrc … && direnv allow`・`curl -s …/a.tgz | tar xz && make`・`gh api … > x.mk && make -f x.mk`・`aws s3 cp s3://b/x.mk . && make -f x.mk`も確認になる）。optionで共有library・code・programを読み込むprogram（`ssh-keygen -D`・`openssl -engine`・`gpg --load-extension`）はdata programに含めず、`curl --engine`・`curl -K`・`wget --use-askpass`・`wget -e`・`zip -TT`・`install --strip-program`も確認にする。`sed`・`awk`はscript fileを`-f`等で受けるときは確認にし、字句のscriptだけなら上の判定に従う。`git`は、取得の後にclone以外が書いたとき（`curl -o a.txt … && git status`・書庫の展開）と、外から来る内容・変数等で決まる内容を`.git`の下や`gitconfig`へ書いた・移したとき（`curl -o .git/config … && git status`・`cp h .git/hooks/pre-commit && git commit`・`git clone … .git/x`）に確認にする。hookや`core.fsmonitor`等を読むためである（`git clone`だけの後の`git`は通す）。interpreterは、書いたfileをdataとして渡すだけでも確認にする（`curl -o x.json … && python3 parse.py x.json`）。interpreterはcwdのmodule（ダウンロードした`json.py`等）をimportし得るためである。build・package・lintの道具、editor・`open`、DBのclient、`ffmpeg`・`convert`等の変換、`rsync`・`scp`も確認になる（`curl -o img.png … && ffmpeg -i img.png out.mp4`）。取得でない、内容の分からない書込み（変数・commandの出力等：`echo "$c" > p.awk`・`printf '%s' "$MK" > x.mk`）は、書いたfileの名前（pathの最後の部分の全体）が、後のcommandの語かoptionの値（`=`の後ろ・短いoptionの文字の後ろを含む。gitは`-c`の値だけ）と一致するとき、または拡張子を除いた名前がinterpreterのmodule名（`python3 -m`・`node -r`・`ruby -r`・`perl -M`・`lua -l`の値。`pkg.mod`は各部分）と一致するとき確認にする（`echo "$c" > p.awk && awk -f p.awk f`・`echo "$c" > t.py; python3 -m t`・`make -f x.mk`）。語の一部（拡張子を除いた名前・`.`の後ろ）では照合しない（`make > make.log; make install`は確認にしない）。dataとして読むだけと分かっているcommand（`cat`・`grep`・`jq`・`wc`・`sed -i`等）の引数と、shell・interpreterがscriptへ渡す引数（`npm run build > out.log; node report.js out.log`）は照合しないが、`sed -f`・`awk -f`等のscript file、`--x=…`の値、`git -c`の値は照合する。`make > build.log 2>&1; bash run.sh`・字句の`cat > t.py <<'EOF'`は通す。字句で書いた`awk`の`system("…")`と`sed`の`e command`のcommandは、shellのcodeとして読んで判定する（`awk 'BEGIN{system("terraform apply")}' f`・`sed '1e gh release create v1' f`は確認になる）。

外部の兆候は、commandの字句（引用符・入れ子のcode・here-document・`echo`や`printf`が解く`\164`等のescapeの中も読む）と、同じcommandの中で書いた内容と、commandが実行するshellのscript fileの中身と、読み切れないcodeのあるcommandが名指す手元のfile（`awk '{system($0)}' cmds.txt`の`cmds.txt`等。読み方は下記）の中身に、次のどれかが現れることである。読み切れないcodeは、兆候があれば確認にし、無ければ通す（下記）。

- 外部だけを変えるprogramの名前：`terraform`・`tofu`・`terragrunt`・`pulumi`・`cdk`・`sam`・`serverless`・`sls`・`aws`・`gcloud`・`az`・`kubectl`・`oc`・`helm`・`ansible-playbook`・`firebase`・`vercel`・`netlify`・`flyctl`・`fly`・`wrangler`。
- ほかの用途もあるprogramと、その一覧の操作の語の組：`npm`・`pnpm`・`yarn`・`bun`等と`publish`・`unpublish`・`deprecate`、`docker`・`podman`と`push`、`gh`と`release`・`workflow`・`rerun`・`close`・`repo`、`git`と`reset`・`worktree`。`git push`や、文字列の中の語だけ（`python3 -c "print('git push is a word')"`）は兆候にしない。hookがすべての語を字句として読み、一覧に当たらないと判定した一覧のprogramのcommand（`git worktree remove .worktrees/x`・`gh pr view 1 --repo o/r`・`terraform plan`・`docker images`）の、programの名前・optionの名前と、`git`・`gh`の既知のsubcommandの名前も兆候にしない（subcommandの後の語は、`git worktree list`・`gh pr view`のようにそのsubcommandの既知の名前のときだけ外し、`git reflog terraform`の`terraform`のような引数は兆候として読む。optionの値と引数は兆候として読む。同じcommandの中で作業treeを変える`git`（`pull`・`checkout`・`merge`等）の後と、読み方が多すぎて読み切れないcommandでは、従来どおり兆候にする）。
- 外から来るcode：別のhostから取得するcommand（`curl`・`wget`・`ssh`・`scp`・`rsync`・`git clone`・`gh api`等）、interpreterのnetworkの呼出しとnetworkのmoduleの読込み（`urlopen`・`fetch(`・`TCPSocket`、`import requests`・`import socket`・`require("https")`・`require 'net/http'`・`use LWP::Simple`等。commandの字句と、実行するshellのscript fileの中で探す。commandに書いたcodeがそれで取得したcodeを実行する形は、上の形だけで確認になる）、commandの字句のURL、`/dev/tcp`。`curl … | sh`・`python3 <(curl …)`・`curl -o i.sh … && bash i.sh`・`node -e 'fetch(process.env.U).then(r=>r.text()).then(eval)'`は確認になる。fileの中のURLだけは兆候にしない。出力を画面に出すだけと分かる取得（`gh`の読取りのsubcommand（`view`・`list`・`checks`・`status`・`diff`等）・methodと本文の無い`gh api`・出力のfileを指定しない`curl`・service のprogramの読取り（fileを書かず、remoteの状態を変えないと文書にあるsubcommand。`aws s3 ls`・`aws sts get-caller-identity`・`aws`の`describe-*`・`list-*`・`kubectl get`・`describe`・`logs`等。fileを書く・programを実行するoption（`--output-file`・`--log-file`等）、形式でない`-o`・`--output`の値、同じcommandの`AWS_PAGER`・`PAGER`があれば当たらない））は、その出力が読み切れないcodeに届き得るとき（`$(…)`・`<(…)`・pipe・fileやstreamへの書出し、group・loop・関数・coprocの中、`exec`で出力を移した後）だけ外から来るcodeとして数え、画面に出るだけのとき（`gh pr view 1; bash "$X"`）は数えない。それ以外の取得（`gh extension install`・`gh repo fork --clone`・`aws s3 cp`・`kubectl cp`・`ssh`等）は、従来どおり数える。

commandが字句のpathで実行するscript file（`bash deploy.sh`・`python3 s.py`・`source ./env.sh`・`bash < x.sh`、`./`・`../`で始まる名前の`./run`）は、実行場所で解いて読む（先頭にNULのあるbinaryは読まない）。場所が決まらないscript（字句でない`cd "$D"`・`cd -`、hookの時点で無いdirectory（同じcommandの`mkdir`で作るものを含む）への`cd`、読めないfileか`cd`し得るfileの`source`・`.`、`cd`し得る関数・`trap`の後の相対path、hookへの入力に実行場所（`cwd`）が無いときの相対path、hookの環境に`HOME`が無いときの`~/`・`cd ~`）は中身を読めないので、読み切れないscriptとして、兆候があれば確認にし、無ければ通す（`cd "$D" && bash ok.sh`・`cd "$D" && node x.js`・`mkdir -p out && cd out && bash ../ok.sh`・`cd - && bash ok.sh`は通し、`cd "$D" && bash ok.sh && gh release create v1`は確認。字句の`cd`の後の`cd scripts && bash ok.sh`は読んで判定する）。同じcommandの中で字句の値を代入した変数（`R=/abs/x; cd "$R" && bash ok.sh`・`S=/abs/x; bash "$S/deploy.sh"`・redirectの先の`> "$S/f"`。字句の値の変数だけでできた値の`B=/abs; A=$B/x`を含む）は、読み切れないことで確認になる命令に限り、その値を書いたのと同じに読み直し、通すか確認かを決める（読み直しで確認を新たに増やさず、拒否を外さない。`R=/abs/x; cd "$R" && bash ok.sh`は`ok.sh`を読んで通し、確認になる命令の中に`terraform apply`がある`deploy.sh`は確認のまま。値を読まずに通る`S=/abs/x; bash "$S/deploy.sh"`は、値を読んでも止めない）。ただし、字句の値の変数で名指したshellのscriptの中身と、wrapperの`"$@"`がその呼出しの語で作る命令は、merge・削除・`gh api`の書込みの確認に限り、値を直接書いたpath・引数と同じに判定する（`R=/abs/x; bash "$R/w.sh" gh pr merge 1 --admin`は、`bash /abs/x/w.sh gh pr merge 1 --admin`と同じく拒否。外部変更の確認はこれで増えない）。このとき、値を書き入れたBash command全体を読むので、その前の書込み・`chmod`・redirect・pipe・`cd`も直接書いた形と同じに数える（`S=m.sh; echo 'echo ok' > m.sh; bash "$S"`は通し、`S=./m.sh; chmod +x m.sh; "$S"`・`S=m.sh; bash < "$S"`・`S=m.sh; cat "$S" | bash`は、m.shがmergeなら拒否）。command名が変数だけの`"$S"`は、その変数の値がどれも`/`を含むpath（builtinではない）で、最後まで決まったままのときに限り、そのpathを書いたのと同じに読む。値で読み直した時にだけ読んだ命令がそれらの確認で拒否になる場合は、書いたままの命令が既に確認になるとき（読み切れないことで確認になる命令を値で読み直したとき）に限り確認にし、理由に、直接書いた場合の拒否の理由を添える。書いたままの命令が確認にならなければ、直接書いたのと同じに拒否する（`R=/abs/x; aws s3 ls; cd "$R" && bash m.sh`は、`aws s3 ls`が上の読取りで兆候にならないので、m.shがmergeなら`R`の無い形と同じに拒否する）。shellが確かにその値を与える場合に限る。その変数をほかに変え得る書き方（`read`・`printf -v`・`mapfile`・`declare`・`local`・`getopts`・`eval`・関数・subshell・pipeの中の代入・`${R:=…}`・算術・2回目の代入等）か、決まった命令（programと`echo`・`cd`・`pwd`・`true`・`false`・`:`・`export`）以外のbuiltinがcommandの中にあれば、書いたまま判定する。値が2つ以上ある`for`の変数も、書いたまま判定する。次の場所はhookが分かるので、絶対pathで書いたのと同じに判定する：引用しない`~`の`cd ~`・`cd ~/x`（hookの環境の`HOME`で解く。`cd "~/x"`・`cd ~user`は解かない）、`cd "$PWD"`・`cd $PWD`（その時点のshellの場所）、`cd "$(git rev-parse --show-toplevel)"`（その時点の場所から上へ`.git`を探して見つかるcheckoutの最上位）、`/`を含む字句のpathで、読み切れて、中に`cd`・`pushd`・`popd`・`source`・`.`・`eval`・`trap`・`alias`・`exec`・`cd`の解き方を変える設定・展開するcommandの名前・`CDPATH`・`HOME`・`PWD`・`IFS`・`GIT_`や`npm_config_`で始まる変数が無く（関数の本体も含む）、同じcommandの語と同じ名前の関数を定義しないfileの`source`・`.`（`source .venv/bin/activate && python3 ok.py`は`ok.py`を読んで判定する）。この場所は、`cat ok.sh | sh`・`node -e "$(cat x.js)"`のようにcodeとして渡すfileを探す場所にもなる。同じcommandの中で`HOME`・`PWD`・`GIT_`で始まる変数を書くとき、hookの環境に`GIT_DIR`等があるとき、`source`するfileを同じcommandの中で先に書き得るときは、今までどおり場所が決まらない。分かった場所でも判定は変えない：`cd ~/x && git reset --hard`は、`~/x`が別のcheckoutなら、その絶対pathへの`cd`と同じく確認になる。`GIT_DIR`・`GIT_WORK_TREE`をcommandに書くか、hookの環境に持つ`git reset --hard`は、gitが別のrepositoryを変え得るので、作業場所が決まらないとして確認になる。読めたscriptは、shellのscriptは一覧の操作を判定する（中に`terraform apply`がある`deploy.sh`は確認になる）。読めたshellのscript（`bash`・`sh`で実行するもの、`#!`の行が無いかshellの`./x`、`source`・`.`で読み込むもの、同じcommandの中で書いて実行するfile。`"$@"`は上の読み方で呼出しの引数に置き換えたもの）の中身は、merge・削除・`gh api`の書込みの判定にも、scriptを実行する場所で直接書いたのと同じに渡す（中身が`gh pr merge 1 --admin`の`m.sh`は、`bash m.sh`・`./m.sh`でも直接書いたときと同じ理由で拒否し、中身が`rm -rf /`の`r.sh`も同じに拒否する。`ASC_EXTERNAL_CHANGE_ASK=0`で一覧の確認を外しても、この判定は外れない）。一覧の操作で確認になるscriptがあっても、その後のscriptも読んで渡す（`bash t.sh; bash m.sh`）。`./x`のようにpathで実行するfileは、今その実行権限があるか、それより前に、同じfileを名指しして実行権限を足す`chmod`（`chmod +x x`・`chmod 755 x`等。globは当てはまるfile、`-R`はdirの下のfile、変数・`xargs`等の入力で決まる読めない対象はどのfileも名指すとみなす。`/bin/chmod`も`chmod`として読み、`u=g`等の他の権限を写すmodeは実行権限を足し得るものとして数える。`--reference`等で実行権限を足すか読めないmodeは、名指したfileに足すとみなし、数えないのは`644`・`600`・`-x`等、足さないと読めたmodeだけ）をcommandか読んだscriptの中で実行するときだけ渡す。前後は実行する順で決める（`bash setup.sh && ./m.sh`の`setup.sh`の中の`chmod`は`./m.sh`より前。同じscriptを2回呼べば、2回目の中の命令は2回目の位置で実行する）（実行権限の無い`./notes.md`はshellが実行しないので渡さない。文書の中や引用の中の`chmod`、そのfile自身の中の`chmod`、`chmod 600`は数えない。後から`bash x`で実行すれば渡す）。権限と中身を同時に変える`cp -p`・`install -m`・`tar`・`git checkout`・`git apply`等、`setfacl`等の`chmod`でない権限の変更、読まないcodeの中の権限の変更は追わない（実行の時のfile systemを静的な読み取りですべては追えないための限界）。読まないcodeに渡す語（読み切れないscriptの後の語等）の中では、この条件を満たす`./x`だけを渡す。読み切れないscript（無い・大きすぎる・pathが変数で決まる・場所が決まらない等）は渡さず、今までどおりに判定する。scriptの中で、値や書き方を読めないことだけが理由になる形（値の決まらない変数の削除の対象、場所の決まらない`cd`の後の相対path、`gh "$@"`・`gh api "$@"`等）は、それだけでは止めず、その後ろも読み続ける（`rm -rf "$1"`の後の`rm -rf /`は拒否する）。呼出しの字句の引数は`$1`等の値として読み、hookの環境の`HOME`・`TMPDIR`はscriptが受け継ぐ値として読む。削除の対象が、読んで`$HOME`そのもの・`~`・`/`・systemのdir・作業場所の根になるものは拒否し（`bash a.sh /`で中身が`rm -rf "$1"`のもの）、値の決まらない対象は今までどおりにする（`bash a.sh "$X"`）。引数を`"$@"`で実行するだけのwrapper（中身が`"$@"`・`exec "$@"`の`with_db.sh`等）を、呼出しの行の引数がすべて字句（変数・置換・glob・brace・`~`・`xargs`等の入力を含まない）で実行するとき（`bash with_db.sh cargo test`・`./with_db.sh cargo test`）は、`"$@"`をその引数として読み、それが作る命令を、直接書いたのと同じにすべてのguardで判定する。command（行の先頭・`exec`等の後）の位置にある`"$@"`は引数の命令を作る（`bash with_db.sh cargo test`は`cargo test`と同じに通し、`bash with_db.sh gh pr merge 1`・`bash with_db.sh rm -rf /`は直接書いたときと同じに拒否する）。別のcommandの引数の`"$@"`（中身が`gh "$@"`・`exec git "$@" -q`・`cargo "$@" 2>&1`のwrapper）は、そのcommand（`\`で続けた行を含む。命令の区切り（`;`・`&&`・`||`・`|`・`&`・改行・subshell）とredirect（`>|`・`2>&1`・`&>`等）はshellの字句解析で読む）の前後の語に引数を入れた命令を作る。前後の語の変数・引用符・コマンド置換・redirectは書いたまま判定する（`bash g.sh pr merge 1`は`gh pr merge 1`と同じに拒否し、`bash c.sh test`は`cargo test`と同じに通す）。wrapperが引数を変え得るもの（関数の定義・`shift`・operandのある`set`・`source`・`.`・`eval`・`alias`・here-document・`case`）、別の場所で実行し得るもの（`cd`・`pushd`・`popd`）、引用符の中の`"$@"`、他の文字と続けた`"$@"`、redirectの先の`"$@"`は引数に置き換えず、今までどおりに判定する。置き換えない形でも、呼出しの引数が届き得る語（`$@`・`$*`・`$1`等・`${@:1}`等・配列の`${a[@]}`）を持つcommandは、redirectを除いて、2通りに読み、どちらも直接書いたのと同じにすべてのguardで判定する：その語を呼出しの引数に置き換えた書いたままの命令と、名前から字句の語が続く所までに呼出しの引数を続けた命令である。名前の前の代入は別の語として分けて読む（`cd`の後の`GH_TOKEN="$T" gh pr "$@"`・`gh -R "$REPO" pr "$@"`を`merge 1`で呼ぶと、`gh pr merge 1`と同じに拒否する）。scriptにある`shift`が字句の`shift`か`shift N`（Nは呼出しの引数の数まで）の1つだけなら、その後の命令は、呼出しの引数の頭からその数の語を除いて読む（`shift; gh "$@"`を`x pr merge 1`で呼ぶと`gh pr merge 1`と同じに拒否し、`shift; cargo "$@"`は`cargo test`と同じに通す）。`if`の中・`&&`の後等の、実行しないことがある`shift`は、除いた形と除かない形の両方で読む。それ以外の`shift`（2つ以上・`shift $((OPTIND-1))`のような数でない語・引数の数を超えるN・loopの中・関数を定義するscriptの`shift`）のあるscriptは、読み方を作らず、この読み方が無いときと同じに判定する（新しく止めない。`shift; shift; cargo "$@"`・getoptsの後の`shift $((OPTIND-1))`は今までどおり通す）。`"$@"`だけのcommand（`cd`の後の`"$@"`）は今までどおりに判定する。これらの読み方は、直接書いて通る命令を止めない（`git push`・`git merge f`・`merge`という名前のfileを渡す`eslint merge`は、wrapperを通しても通る）。読み方は、作る前に数えて、1つのscriptで合わせて64個・合計256KiBまでとし、超えるscriptは読み方を作らず、この読み方が無いときと同じに判定する（`"$@"`を置き換えて作る読み方だけで上限の内なら、それは判定する。`echo "arg: $1"`が31行の後の`gh "$@"`も`gh pr merge 1`と同じに拒否する。`shift; eslint "$@"`に500個のfileを渡すのは上限の内で、通す。`echo "$1"`が40行あるscriptも今までどおり通す）。この判定は、普通に書いたwrapperを通したうっかりを防ぐためのもので、shellの意味を完全には読まない。次の形で引数を転送する命令は、正しく読むとは限らず、この判定に頼らない：関数（`f`を呼ぶ引数は追わない。中の`gh "$@"`はscriptの呼出しの引数で読む）、interpreterのwrapper（python・nodeのscriptが`sys.argv`・`process.argv`を渡すもの）、`make`・`npm run`等のscript、loopの中や関数の中の`shift`・2つ以上の`shift`の後の転送（`while [ "$1" != pr ]; do shift; done; gh "$@"`・`shift; shift; gh "$@"`）、変数に写した引数（`ARGS="$*"; gh $ARGS`は、値の決まらないcommandとして確認になるが、直接書いた`gh pr merge 1`と同じには判定しない）。これらは、scriptの字句からは引数の行き先を正しく読めない。interpreterのscriptは、processを起動する呼出し（`os.system`・`subprocess`の`run`等・`child_process`の`execSync`・`execFileSync`・`spawn`等・`system`・`exec`・perl・ruby・phpのbackquote・`%x`・`qx`等）の字句の引数（文字列、または`["kubectl","apply"]`・`execFileSync('gh',['release','create',tag])`のような字句のlist。補間・変数の部分は1語とみなす）に一覧の操作があるときだけ確認にする（`subprocess.run(["kubectl","apply","-f","k.yaml"])`のある`s.py`は確認になる）。文字列・commentの中に書いた呼出し、help文・messageの語、networkの呼出しでは確認にしない（`node bin/asc-v05.mjs …`とこのrepositoryのscriptは通す）。`#!`の行のあるfileを`./x`で実行するときは、その行のinterpreter・shellとして読む（`#!`の行が無ければshell）。読むのは1つのcommandにつき8個まで、shellのscriptは1個256KiB、interpreterのscriptは1個4MiBまでで、それを超えるfile・読む権限の無いfile・通常のfileでないものは、兆候があれば確認にし、無ければ通す。名指す手元のfileは、hookの実行場所と、`cd`・`pushd`・`-C`の後ろの字句のdirectory（8個まで）で探し、256個・合計64MiB（実際に読んだ量で数える）までを1MiBずつ読んで一覧の兆候（外部だけを変えるprogramの名前と、programと操作の語の組）だけを調べ、読めなければ、兆候があれば確認にし、無ければ通す。上限（file 256個・合計64MiB、codeとして読むfileはscriptと合わせて8個、名指す語1024個、directory 8個）を超えた後のfileは読まず、読み切れないfileとして同じに扱う（hookの実行場所が分からないときも同じ。読めないfileがあっても、名指すほかのfileの兆候は上限まで調べる：`cat big.sh deploy.sh | sh`は`deploy.sh`の`terraform apply`で確認になる。実行するscript fileも同じで、読み切れないscriptや同じcommandの中で書き換え得るscriptがあっても、ほかのscriptと、書き換え得るscriptの今の中身を読み、兆候があれば確認にする：`bash big.sh; python3 s.py`）。名指すfileの中のnetworkの語・URLはdataとして兆候にしない（`README.md`に`curl … | sh`の記述があっても`sed -i "s/$A/b/" README.md`は通す）。名指す手元のfileの読み方は、そのfileを名指す場所ごとに決める。一覧の兆候だけを調べるのは、名指すどの場所でもdataとして読まれるfileに限る。dataとして読む場所は、dataとして読むと分かっているcommand（上の表の`grep`・`cat`・`jq`・`head`等と、読み切れないのがscriptの語の展開だけの`sed`・`perl`・`awk`等）がoperandか`<`で読み、その出力をpipeでそれ以外のcommandへ渡さないもの（そのoperandの中の`"s/$(grep -m1 v f)/b/"`のように、dataとして読むだけのcommandの置換を含む）と、fileを読まないcommand（`test`・`[`・`ls`・`chmod`・`echo`等）の語である。どこか1か所でも、shell・programへcodeとして渡し得る場所（`cat f | sh`・`tr -d '\r' < f | bash`・`bash <(cat f)`・`source <(cat f)`・`sh -c "$(<f)"`・`eval "$(cat f)"`・`awk '{system($0)}' f`・`xargs -a f sh -c`・`while read l; do eval "$l"; done < f`、後でcodeになり得る代入の`V=$(cat f)`、上の表に無いcommandの語）があれば、ほかの場所（`test -f f`・`grep -q x f`等）によらず、dataではなくcodeとして、`bash f`と同じに判定する（中身がnetworkからの取得だけの`f`も確認になる。scriptと合わせて8個・1個256KiBを超えれば、兆候が無ければ通す）。interpreterへそのcodeとして渡すfile（`node f`のほか、`node -e "$(cat f)"`・`node -e "$(head -n 50 f)"`・`cat f | node`・`python3 -c "$(cat a.py; cat b.py)"`。置換の中がfileの中身を出すだけの`cat`・`tac`・`head`・`tail`・`< f`のもの）は、`node f`と同じに上のinterpreterのscriptの規則で判定する（networkの呼出し・help文の語では確認にしない）。同じfileをshellへも渡せば、shellのscriptとしても読む。置換の後ろに別の文字がある形（`node -e "$(cat f) x"`）と、中身を変えて出すcommandの置換（`node -e "$(tr a b < f)"`）は、shellのscriptとして読む（確認が多い側）。fileの場所が分からないとき（字句でない`cd "$D"`・`cd -`の後、hookの環境に`HOME`が無いときの`~/`）は、codeとして渡すfile（interpreterへ渡すものを含む）だけを読み切れないものとし（兆候が無ければ通す）、dataとして読むだけのfileは通す（`cd "$D" && sed -i "s/$A/b/" f.txt`）。`~/`はhookの環境の`HOME`で解く。同じcommandの中で、実行するscript file（pathのどれかの部分）へ先に`cp`・`mv`・`ln`等で書き得るものは、今の中身と名指す元のfileの兆候で判定し（`cp evil.sh deploy.sh && bash deploy.sh`）、先に書庫の展開（`tar x`・`unzip`等。作成・一覧・`-c`での出力は除く）、作業treeを変える`git`（`checkout`・`switch`・`reset --hard`・`pull`・`merge`・`rebase`等。subcommandの位置の語で判定し、`stash list`・`worktree list`・`submodule status`・`apply --check`・operandの無い`checkout`・`--hard`等の無い`reset`のような読むだけの形は除く）、directoryへのcopy・移動（`.`・`/`で終わる先・`-r`・`-a`等、`cpio -p`）があるものは、兆候があれば確認にし、無ければ通す（`tar xzf vendor.tgz && ./configure`・`git pull && ./build.sh`・`cp -r ../x/scripts . && bash scripts/deploy.sh`・`find ../x | cpio -pdm . && bash deploy.sh`）。この確認は、普通に書いたcommand・scriptが外部を変えるうっかりを防ぐためのもので、わざと確認を避ける書き方は対象にしない（判断者の判断「うっかりを防ぐ」）。例えば、実行するscriptのdirectoryを、別のdirectoryへの`mv`・`ln -sfn`・`ditto`で入れ替えてから実行する形（`mv ../x scripts && bash scripts/deploy.sh`）は、今の中身で判定する。

判定の分類は次のとおりである（`src/external-change-guard.mjs`の`EXTERNAL_DECISION`）。

| 見つかったもの | 判定 |
| --- | --- |
| commandに書いたinterpreterのcodeで、processを起動する呼出しの字句の引数が一覧の操作になる・GET・HEADと読めない通信をする | 確認 |
| commandに書いたinterpreterのcodeが、字句の定数でない値を評価・実行する（起動するprogramが字句の定数で後ろの値が引数だけのもの、値で名指すmoduleの読込み、dataの添字を除く） | 確認 |
| commandに書いたinterpreterのcodeの文字列・commentに、一覧の操作の語があるだけ | 通す |
| commandに書いたinterpreterのcodeが、processの起動・評価・通信・再帰の削除の能力を名指さない（`open`・`re`・`json`・`pathlib`・`os.path`だけの下書きの編集） | 通す |
| 読み切れないcode・script file・名指す手元のfileで、外から来るcodeの兆候がある | 確認 |
| 読み切れないcode・script file・名指す手元のfileで、一覧の兆候がある | 確認 |
| 読み方が多すぎて読み切れないcommandで、兆候か一覧のprogram名がある | 確認 |
| 読み切れないscript file（大きすぎる・数が上限を超える・読む権限が無い・通常のfileでない・場所が決まらない・同じcommandの中で書き換え得る等）で、兆候が無い | 通す |
| 読み切れないcodeで、名指す手元のfileを読み切れず（読む上限を超えた後のfileを含む）、兆候が無い | 通す |
| 読み切れないcodeで、兆候が無い | 通す |
| 読み方が多すぎて読み切れないcommandで、どちらも無い | 通す |
| 読み切れないcodeが、読み切った手元のfileの中身をそのまま渡すだけで、兆候が無い | 通す |

この扱いは、確認が多すぎるという利用者の指摘を受けた判断者の判断（「外部の兆候がある時だけ確認」）と、書き直しが多すぎるという指摘を受けた判断者の判断（2026-12-28「読み切れない拒否を外して進めて」）による。読み切れないだけのcommandは、利用者に確かめても中身を読めないので確認にせず、守った実例も見つからなかったので拒否もしない。名前を変数で組み立てて隠すもの（`T=terra; bash -c "${T}form apply"`）、兆候の語を含まない変数・環境変数・標準入力から来るcode（`bash -c "$CMD"`・`python3 -c "$code"`）も通る。手元のfileの中身をそのまま渡す形（`cat ok.sh | sh`・`bash <(cat ok.sh)`・`sh -c "$(cat ok.sh)"`・`eval "$(cat ok.sh)"`・`node -e "$(cat app.js)"`）は、そのfileを読み切れれば`bash ok.sh`・`node app.js`と同じに判定する。`for`・`select`の`in`の後ろの語は値であり、変数・`$(…)`で決まっても読み切れないcodeとしない（`for i in $(seq 1 110); do grep -q x log && break; sleep 5; done`は通す）。

通すのは外部の変更の判定だけで、merge・再帰削除・`gh api`の書込みの判定は同じcommandをそのまま読む（`bash -c "$X"; gh pr merge 1`・`eval "$C"; rm -rf /`は、それぞれの判定で拒否する）。読み切れないcode（読めないscript（shellのscriptも、`node`・`python3`等で実行するscriptも）・shellや`node -e`に渡すfileの中身・場所の決まらないscript・同じcommandの中で書き換え得るscript・引数を正しく読めないscript・変数で決まるcode・変数で決まるcommandの名前・引数（`$@`・`$0`・`$1`等）を実行し得る`bash -c`等のcode）に字句の語を渡すときは、そのcodeが語を命令として実行し得るので、渡す語のうちoptionでも展開でもない語から始まる命令と、空白を含む1語の中身を、直接書いたのと同じにすべての判定にかける。命令が64個か合わせて128KiBを超えるときは、判定しない命令がmergeや削除であり得るので拒否する（codeはfileに書いて字句のpathで実行し、多い語はfileに書いてそこから読む）（`bash big.sh gh pr merge 1 --admin`・`cd "$D" && bash w.sh rm -rf /`・`sh -c "$X" sh gh pr merge 1`・`$RUN rm -rf /`・`bash -c "$X" _ gh api -X DELETE repos/o/r`・`bash -c '"$@"' _ rm -rf /`は、`gh pr merge 1 --admin`・`rm -rf /`・`gh api -X DELETE repos/o/r`と同じに拒否し、`cd "$D" && node run.mjs gh pr merge 1`・`cat big.sh | bash -s rm -rf /`も拒否し、`bash big.sh --verbose`は通す）。語の中の変数は書いたまま判定する。引数を表示するだけのshell code（`bash -c 'echo "$@"' _ …`）や、引数を値として読むだけのscriptは、すべて読めたときは渡す語を判定にかけない。Monitorツールの呼出しで作った命令も、Bashの命令として判定する。ASCが自分で起動する検証の命令（`review-run`・`host-session`の再確認・`local-check`）と起動時の確認のshimも同じ判定を使うので、読み切れないだけの命令（値が変数で決まるgitの設定`-c core.sshCommand=$SSH`等）は止めずに起動する。この判定にかけた命令がさらに読み切れないcodeへ語を渡しても、そこから先は作らない。force push・既定のbranchへのpush・既定のbranchの削除は、上の一覧の`git push`の確認になる（作業用のbranchの`git push --delete`は止めない）。Monitorツールのcommandも、matcherが`Bash`のhookに届き、同じ判定になる（Claude Code 2.1.353での観測。hookの入力の`tool_name`が`Bash`でも`Monitor`でも同じに判定する）。

同じcommandの中のcopy・移動・link（`cp`・`mv`・`ln`・`install`・`ditto`）は、字句の語からコピー先を読む。実行するfileのpath（`/`を含む字句のpath。実行場所で解き、linkをたどった実体でも比べる）がコピー先と同じか、その下にあるときだけ、書き換え得るscriptとして扱う（`cp a.sh out/x && ./build/tool`・`cp -R tmpl /tmp/copy && bash scripts/check.sh`は、ほかの兆候があっても、このcopyでは確認にしない）。次のときは今までどおり、pathのどれかの部分が同じなら書き換え得るとみなす：コピー先か実行するfileのpathに変数・glob・command置換・`~`があるとき、知らないoptionがあるとき、backupを作るoption（`-b`・`-S`・`--backup`・`--suffix`）があるとき、pathの名前の後ろに`..`があるとき（linkをたどった後に解く）、実行場所が分からないとき、`/`を含まない名前で実行するとき（PATHを探す）、同じcommandの中のcopyが16を超えるとき。実行するfileに別のhard linkがあるときは、コピー先のpathによらず書き換え得るとみなす。directoryへのcopyで、そのdirectoryの中（下の階層を含む）にsymbolic linkが既にあるとき（copyがlinkをたどって外のfileを書き得る）は、その後に実行するfileをすべて書き換え得るとみなす。`rsync`・`scp`・`sftp`も今までどおりである。buildした実行fileの中身は読まない。

外から来る内容を、`gh`の出力の字句のpathへのredirect（`gh pr view … > f.json`）で書いた後の`node`・`python3`は、次をすべて満たせば、dataとして読むとみなして通す：そのcodeを読める（`-e`・`-c`・`-p`の字句のcode、同じcommandの中で字句の内容で書いたscript）、書いたfileがすべてdataの名前（`.json`・`.txt`・`.md`・`.log`・`.csv`・`.yaml`等。`package.json`を除く）、moduleを読むoption・環境変数（`-r`・`--import`・`-m`・`NODE_OPTIONS`・`PYTHONPATH`等。commandに書いたものも、Agentから受け継ぐものも）が無い。codeの前のoptionは、fileもmoduleも読まないと分かっているものだけである（`--env-file`・pythonの`-W`等は外す）。pythonが先に探す場所（`-c`なら実行場所、scriptならlinkをたどった実体の場所）に、読み込むmoduleと同じ名前のfile・directory（`.pyc`・拡張moduleを含む）が無い。同じBash commandのどこにも（取得の前にも）、書込み先を追わないcommandが無い。追わないcommandは、`curl`・`wget`・`ssh`等の取得（出力の名前を入力のfile・server・設定fileが決め得る）、linkを残し得るcopy（`ln`・`mv`・`cp -s`・`cp -R`・`rsync`・`ditto`・`scp`等）、`sort -o`・2つ目のoperandを付けた`uniq`・`sed -i`・`base64`・`xxd`・`iconv`・`zstd`・`tar`・知らないprogram・pathで実行するprogram等である。書込み先を追うcommand（redirect・`tee`・optionの無い`cp`等）と、fileを書かないと分かっているcommand（`cat`・`grep`・`head`・`jq`等）の閉じた一覧の外のcommandは、取得した内容を、pythonが先に探す場所のmodule（`json.py`や、`json`が読み込む`re.py`）か実行するscriptへ、直接またはlinkを通して書き得るため。読むfileと実行するscriptは、判定の時点で、無いか、名前が1つだけの通常のfile（symbolic linkでもhard linkでもない）である。同じBash commandに、loop（`for`・`while`・`until`・`select`。`coproc`・`time`の後ろのものも）も関数の定義も無い（取得の前の書込みも、繰り返しや2回目の呼出しで取得の後にもう一度実行され、取得した内容をmoduleやscriptへ書き得るため）。dataとして読んだ後に、そのようなcommandがあるとき（loopで再び実行され得る）も確認にする。書いたfileの名前は、読む呼出し（`readFileSync`・`readFile`・`createReadStream`・`open`）の最初の引数の引用したpathとしてだけ現れる。processを起動するか、codeを読み込むcode（`spawn`・`exec`・`subprocess`・`runpy`・`importlib`・`vm`・上の`.json`を除くpathの`require`・`import`）は、読んだ内容を実行し得るので、dataとして読むとはみなさない。読み込むmoduleは、読んだ内容を実行しないと分かっているもの（pythonの`json`・`csv`・`pathlib`・`tomllib`・`yaml`の`safe_load`等、nodeの`fs`・`path`・`readline`等）に限る。それ以外のmodule（`pickle`・`yaml.load`・`numpy`・`v8`等）を読み込むcodeは、dataとして読むとはみなさない。さらに、codeの全体が、決まった少数の文の形だけでできていなければならない（一文でも外れれば確認）。名前に束縛できるのは、dataを読んだ値か、その値から作った値だけである。dataを読む形は、pythonの`json.load(open(P))`・`json.load(sys.stdin)`・`json.loads(値)`（引数は1つ）・`yaml.safe_load(…)`・`open(P).read()`、nodeの`JSON.parse(fs.readFileSync(P, 'utf8'))`・`fs.promises.readFile(P, …)`・`readFileSync(0)`（標準入力）と、`./`・`../`・`/`で始まり`.json`で終わる、判定の時点で通常のfile（linkでない）の`require(P)`である。Pは字句の文字列か命令に書いた引数（`process.argv[N]`・`sys.argv[N]`）で、`/dev/`・`/proc/`の下は外す。moduleと決まった関数（`fs`・`json`・`sys`・`print`・`len`・`console.log`・`JSON.stringify`等）は決まった形の中にだけ現れ、値として名前に代入できない（`s=sys`・`w=io.open`・`const w=fs.writeFileSync`は形に無いので確認になる）。値に許すのは、添字（nodeでは字句の数か、継承したmemberの名前でない文字列）、属性（nodeだけ。`toString`等の継承したmemberの名前は外す）、演算子・比較・三項演算子、一覧のmethod（`slice`・`split`・`join`・`map`・`filter`・`get`・`strip`等。pythonの`format`は外す）、loop（`for … of`・`for … in`）・`if`・内包表記・f-string（format specに`{`があれば外す）である。式の結果やdataの名前は呼ばない。callbackはその場に書いたarrowだけ（`replace`の置換は字句の文字列かarrow、`JSON.stringify`の第2引数は`null`か配列の字句、`sorted`の`key`は`lambda`）。dataの名前には、言語のglobal・builtinの名前を使わない。知らない字句（`/`・template literal・`'''`・行の継続等）が1つでもあれば、code全体を確認にする。標準入力をeventで集める形（`process.stdin.on(…)`）は形に無い。この条件に合わないcode（`module._compile(…)`・`[].constructor.constructor(…)`・dataの鍵で引いた値の呼出し・別名を付けたmoduleの呼出し等）は、dataとして読むとはみなさない。読んだ内容を評価・実行するcode（`eval(readFileSync(…))`）は、外から来るcodeの兆候として確認になる。

diskのinterpreterのscriptでは、自前の関数へ渡してから起動するもの（`run('gh',['release','create'])`の`run`が自前のwrapperのもの）、networkから取得したcodeを実行するもの（`exec(urlopen(…).read())`）、変数だけを引数にする起動（`execSync(process.argv[2])`）も確認にしない（mainと同じ。判断者の原則「うっかりを防ぐ」から決めた範囲）。

この一覧は、ownerの指示（2026-12-04「applyとかAWSを書き換えるようなものについても許可必須にした方がいいのでは？」）に基づく既定である。対象を変えるのはownerで、足すには次節のHostの確認つき権限（`permissions.ask`）を使い、一覧を外すには下の環境変数を使う。既に登録した利用先では、ASCの更新でこの判定が加わる。`claude -p`等の無人の運用では、一覧の操作（`gh workflow run`等）は実行されなくなる（理由がAgentへ返る）。続けて実行させる運用では、外すか、その操作を無人の実行に含めない。外すには、環境変数`ASC_EXTERNAL_CHANGE_ASK=0`をHostの設定に置く（Claude Codeは`.claude/settings.json`、個人だけなら`.claude/settings.local.json`の`env`。案内と再帰削除の判定は残る）。

### 安全と決めた外部変更の操作を確認から外す

`ASC_EXTERNAL_CHANGE_ASK=0`は一覧の確認をすべて外し、`terraform apply`等の確認も一緒に外れる。読み切れないcodeに渡す語を他の判定にかけることも外れ、そのmerge・再帰削除・`gh api`の書込みの判定も行わない（直接書いた命令の判定は残る）。利用先が安全と決めた操作だけを外すには、`.agent-skill-chain/external-change.json`に操作ごとの指定を書き、レビューを経てマージ先branchへマージする。

```json
{
 "schemaVersion": "agent-skill-chain/external-change/v1",
 "allow": [
  {"operation": "gh workflow run", "workflow": "check.yml", "reason": "lintとtestを流すだけで、本番へ反映しない"},
  {"operation": "git worktree remove --force", "under": ".worktrees", "irreversible": true, "reason": "作業ごとのworktreeを片付ける"}
 ]
}
```

- **読む場所**：hookは、remoteの既定branch（`refs/remotes/origin/HEAD`が指すcommit）にcommitされたfileを読む。作業中のbranchのcommitと作業treeのfileは読まない。そのため、作業中の変更で自分の確認を外すことはできない。マージした指定が効くのは、次に`git fetch`した後になる。`refs/remotes/origin/HEAD`が無ければ`git remote set-head origin --auto`で設定する。手元のrefは作業中のsessionでも書き換えられる（作業中のbranchをpushして`git remote set-head`で指す等）。そのため、指定が当たったときは外す前に`git ls-remote --symref origin HEAD`を1回実行する。そして、remoteの既定branchがそのrefであることと、そのcommitが読んだcommitと同じであることを確かめる。確かめられなければ、確認のままにする（fetchしていない古い内容でも外さない）。**守る範囲**：作業中の変更（その内容・file・branch）が、自分の確認を外せないことだけを守る。手元のgitやghの状態をわざと偽る操作は防がない。たとえば、偽のrepositoryを作り、`core.sshCommand`・remoteのURL・`~/.config/gh`等でそこへ向ける操作である。`git ls-remote`の照合は、こうした偽装の一部を見つける安い仕掛けにとどまる。手元の確認は安全の境界ではないので、偽装を防ぐにはHostのsandboxと権限設定を使う。hookはfetchしない。gitを起動するのは、外せる2つの操作が確認になるときだけである。通信するのは、指定が当たったときだけである。
- **外せる操作**：次の2つだけを外せる。`terraform`・`aws`・`kubectl`等の本番の変更と、`gh release delete`・`gh repo delete`等の削除は、指定しても外れない。そうした指定が1つでもあれば、file全体を使わない。
  - `gh workflow run`：`workflow`には、workflowのfile名をそのまま書く（例：`check.yml`。workflowの名前・ID・pathとは照合しない）。`ref`を書かなければ、`--ref`のない実行だけを外す。このときGitHubは既定branchのworkflowのfileを動かす。`"ref": "any"`ならどの`--ref`でも外れ、`"ref": ["main"]`なら書いたrefだけで外れる。
  - `git worktree remove --force`：未commitの変更ごと消す、取り消せない削除である。そのため`"irreversible": true`が要る。実体のpath（symlinkを辿ったpath）が、本体のcheckoutから見た`under`の中にあるworktreeだけを外す。
- **外れない形**：命令は1つの単純な命令として、字句どおりに読む。次の形は今までどおり確認になる（読み切れない形は拒否になる）：
  - `&&`・`;`・pipe・redirect・改行で、ほかの命令とつないだもの
  - 引用符・`$`・置換・glob・代入の前置きを含むもの
  - `env`・`sudo`・`xargs`・`bash -c`、wrapperのscriptの`"$@"`を通したもの
  - `gh`・`git`をpathで書いたもの
  - `-R`・`--repo`、`gh`の前のoption、`-f`・`-F`・`--json`等の入力を付けたもの（入力は、検査用のworkflowの動きも変え得る）
  - 2つ目のforce、`-C`等のgitのoptionを付けたもの
  - 環境変数`GH_REPO`・`GH_HOST`・`GIT_DIR`等がある場合
  - remoteが`origin`だけでない場合と、`gh repo set-default`が`origin`以外を既定にした場合（`gh`が別のrepositoryのworkflowを動かし得る）
  - ASCが自分で起動する命令（`--test-command`等）
  - 外せる操作をこれらの形で書いた場合、確認の理由とAgentへの案内に「1つの命令として書いた場合だけ外せる」と出る。
- **形の違う指定**：知らない項目、`reason`の無い指定、workflowのfile名でない`workflow`、64件を超える指定、JSONとして読めないfileでは、file全体を使わない。このときは確認の理由に「確認から外す設定は使わなかった」とその理由が出る。
- **`ref`を広げる危険**：`"ref": "any"`にすると、作業中のbranchを`--ref`に指定して実行できる。GitHubはそのbranchのworkflowのfileを動かすため、作業中の変更がworkflowの中身を変えられる。広げるなら、本番への権限（GitHubのenvironmentの保護・secret）を、その検査のworkflowから使えないようにしておく。

### Claude Codeのmemoryへ書くBashを止める

Claude Codeは、作業directoryの外へ書くBashのcommandに利用者の確認を求める。auto-memory（`<設定directory>/projects/<project>/memory/`）はその外にあり、WriteとEditの道具なら確認なしで書ける。Bashで書くと、memoryを更新するたびに利用者の確認が要る。

同じhookは、Bashのcommandがこのsessionのmemoryへ書くとき（heredoc・`echo >>`・`tee`・`sed -i`・`cp`・`mv`の宛先、`cd`の後の相対path、`~`と`$HOME`）、確認を求めずに拒否（`permissionDecision: "deny"`）する。理由には「WriteかEditで書き直す」が入り、Agentは書き直して続ける。許可は返さず、権限も広げない。memoryの場所はhookの入力の`transcript_path`から求め、transcript・作業directory・そのmain checkoutのprojectのmemoryを対象にする（worktreeで始めたsessionのmemoryはrepositoryのprojectの下にある）。利用者の設定（`~/.claude/settings.json`）の`autoMemoryDirectory`で移したmemoryも対象にする。projectの設定（`.claude/settings.json`・`.claude/settings.local.json`）の値は読まない。repositoryが渡すfileで、拒否する場所を決めさせないためで、そこだけで移したmemoryはこれまでどおりHostが扱う。

次の場合は判定せず、これまでどおりHostが扱う：memoryを読むだけのcommand、他の場所への書込み、別のprojectのmemory、memoryのfileの削除（`rm`等）とmemoryからの移動（WriteとEditでは削除も移動もできない）、`transcript_path`が無い・相対・別の形（Codex）のとき、判定に失敗したとき。新しいsessionには、最初のcommandの前にSessionStartのhookが、ASCの書き方の一覧の1行として同じ書き方を届ける（[compaction後に現在地を差し込む](#compaction後に現在地を差し込む)の「書き方の一覧」）。拒否の理由と一覧の行は、同じ書き方の正本（`src/write-guidance.mjs`）を引く。

### 名前の無い別セッションの起動を止める

この判定は外した。以前の版は`ASC_SESSION_NAMING_DENY=1`（`on`・`true`・`yes`）を置いたときだけ、名前の無い`claude -p`と`--ephemeral`の無い`codex exec`を拒否していたが、守っていたのはセッション一覧の見た目だけだったので、この版では変数を置いても何もしない。別セッションの名前の付け方は`skills/asc/references/host-session.md`に従う（`host-session`は自分で名前を付ける）。


### mergeの直前に期待HEADの拘束を確かめる

同じhookは、Bashの`gh pr merge`を次のとおり判定する。

- `--match-head-commit`には、`merge-check`で照合した完全なSHA（40桁または64桁の16進）を直接書く。同じBashの命令でmergeの前に完全なSHAを字句で代入し、下の「字句の値を入れた変数」の条件を満たす場合も、hookはそのSHAとして照合する。それ以外の変数を `"${HEAD:?}"` の形（`${NAME:?}`）で渡すと、次の項目の照合で拒否される。`--match-head-commit=値`でも同じ規則を使う。値の欠落とそれ以外の形は拒否する（`permissionDecision: "deny"`）。`$HEAD`・`${HEAD}`・`"$HEAD"`やcommand置換（`$(git rev-parse HEAD)`等のlocalの読取りやバッククォートも含む）は、空になれば期待HEADの拘束が失われ、確認後にpushされたHEADをmergeし得るためである。同じcommandにremoteを読む呼出し（`gh pr merge`以外の`gh`・`git ls-remote`・`git fetch`・`git pull`・`git remote update`・`git remote show <remote>`（`-n`を除く）・`git submodule update --remote`・`curl`・`wget`。置換の中も含む）がある場合や、入れ子の解析上限（3段）で未解析のコードが残る場合は、命令の文字から完全なSHAを決められない変数を拒否する。
- 期待HEADの拘束を満たした`gh pr merge`（`--auto`を含む）は、合格した`merge-check`（mergeの前の形）の記録と照合する。`merge-check`は実行の前に引数のPR・HEADの記録を消し、mergeの前の形が合格したときだけ、実行した場所のGitのworktree共通の管理directory（git-common-dirの`asc-merge-check/`）にrepository・PR・HEAD・baseの名前とSHA・期限（15分）と、PRを読んだ内容と時刻を書く。期限は合格を書いた時刻から15分で、読み始めてから合格までが15分を超えた合格は書かない。判定に5分以上かかったときは、合格の前に、その`merge-check`がGitHubから読んだもの（PR・threadの解決・baseの規則・必須check・質問と決定のcomment・許可の取消し等）をすべて読み直し、レビューの記録をもう一度照らし、すべて前と同じなら、読み直しを始めた時刻を読み始めとする（期限の長さは変えない。どれかが変わった・読めなければ、最初の時刻のまま）。手元に名前の残らない他の枝のレビュー記録は、記録したcommitのマージ先の外のcommitと、各commit・mergeの変更のpatch-idとpatchの大きさ（commitのSHAだけで決まる値）をgit-common-dirの`asc-review-index/`に残し、このPRのcommitと突き合わせて使い回す（共通するものが無い記録だけを照合から外し、それ以外は今までどおり照合する。壊れた・形式の違う記録は使わず計算し直すので、消してもよい。`.git/info/attributes`があるrepositoryでは照合から外さない）。照合でcherry-pick・rebaseの写しを見分けるpatch-idは、索引でも照合でも、Gitの既定の設定で同じ方法で計算する。利用者・systemのGitの設定（`diff.context`等）、repositoryの設定、worktreeの`.gitattributes`では判定が変わらない。属性を読む場所の指定（`GIT_ATTR_SOURCE`）が効くかは実行ごとに一度確かめ、効かないGit（古い版等）や確かめられない時は、索引で照合から外さず、今までどおりすべて照合する。不合格・実行時の誤りで終わったときは失敗の記録を残し、その失敗が読み終える前に読み始めた合格と、同じ内容を読んだ合格を消す（失敗より後に別の内容を読んで通った合格は残る）。失敗の記録を書けない・書いた記録を読み返せないときは、後から別の内容で通った合格も含め、引数のPR・HEADの合格の記録をすべて消す。合格の記録は、期限を`validUntil`に書き、`expiresAt`には時刻でない文字を書く。失敗の記録を読まない旧版（合格に読んだ内容を記録しない版）のhookは`expiresAt`を期限として読むため、この版の合格を使わずmergeを拒否する（hookをこの版にそろえる）。旧版の`merge-check`は、実行の前と失敗のときに、PR・HEADでこの版の合格も消す。旧版の`merge-check`が書いた合格は、読んだ内容の束縛が無いため使わず、失敗や次の`merge-check`で消す。PRのnode idを読む前の版の`merge-check`と同じworktreeで失敗と合格が混ざっても、node idを除いて同じ内容なら同じ内容を読んだとみなす（この版の`merge-check`とhookが照合する）。合格の記録が64KiB（hookが読む上限）を超えるときは書かない。合格は`merge-check`ごとに別のfileに書き、書いた後は変えない。2つの`merge-check`が合格すれば両方の合格が残り、hookは失敗の記録が止めない合格のどれかを使う。先に読み始めた遅い`merge-check`の合格も残るので、後の合格だけを止める失敗が後から来ても、止められない合格は消えない。失敗による削除は、判定したfileだけを消す。別の`merge-check`の合格は別のfileにあるので消えず、lockは使わない。失敗に止められた合格も、reviewの決着は保存する。書く側は、合格を置いた後に失敗の記録をもう一度読み、止められていれば置いた合格を消す（置く前に失敗が合格の一覧を読み終えていても、止められた合格は残らない）。期限を過ぎた合格は、次の合格を書くときに消す。hookはsessionの作業directory（命令の先頭が`cd <checkoutの根の絶対path>`で、mergeまでにほかの移動（`cd`・`pushd`・`popd`・`eval`等）が無ければそのcheckout。先頭の`cd`自体がパイプ（`|`・`|&`）の一部である場合、`cd`を含む一連の命令（`&&`・`||`でつないだ命令全体）が`&`で終わる場合、複合命令の構造を読めずその区切りを特定できない場合は、この`cd`を使わない。親のdirectoryや別のrepositoryは探さない）からその場所をfileで辿り、HEADが一致し、命令や環境にrepository（`-R`・PRのURL・`GH_REPO`）やPR番号があればそれも一致する期限内の記録が無ければ拒否する（値を決められない変数のHEAD、作業directoryがcheckoutの外、読んだ内容の束縛が無い・一致しない記録、失敗の記録が止める合格、失敗の記録を一覧・読取りできない場合も拒否）。理由には`merge-check`の命令の形を示す。同じ権限のAgentは記録を書けるので偽造は防がず（server側の必須検証が要る）、期限内のbase・必須checkの変化も見ない（`skills/asc/references/merge-grant.md`の「合格の記録の照合」）。
- `merge-check`は、不合格の項目ごとに`kind`を付け、結果の`blocking`に種類ごとの項目名を出す。`unmet`は条件が満たされていないこと（必須checkの失敗・取消し・実行中、未解決のthread、HEADの不一致、残ったHigh・Medium、取り消された許可等）で、不合格のまま、各項目の`detail`・`next`の手順で直す。`undetermined`はASCが確かめられないこと（GitHubの読取りの失敗・時間切れ、ASCが見つけられない必須check、発行元をappに結び付けられないcommit status）である。一時的な読取りの失敗（ghの起動の失敗・時間切れ・接続の失敗・5xx・secondary rate limit）は、1回の呼出しにつき2回まで、1回の実行で4回まで、待ってから読み直す。必須checkが確かめられないときは、GitHubがそのPRについて下す判定（HEADのcommitの`statusCheckRollup`の各contextの`isRequired(pullRequestNumber:)`と、PRの`mergeStateStatus`）と照合する。必須のcontextが1つ以上あってすべて`SUCCESS`で（`NEUTRAL`・`SKIPPED`は認めない）、baseの規則（と`--require-check`）が名指す各checkにその名前のcontextがあって成功し（check runは規則のappのもの）、`mergeStateStatus`が`CLEAN`・`UNSTABLE`・`HAS_HOOKS`（merge queueのあるbaseでは`BLOCKED`も。その判定は`mergeState`の項目が行う）のときだけ、`requiredChecks`を合格（`source: "github-required"`）にし、ASCの読みも残す。`mergeStateStatus`だけでは決めない（`UNSTABLE`は必須でないcheckの失敗でもmergeでき、`BLOCKED`は理由を区別できない）。不合格の項目が`undetermined`だけのときは、結果の`hold`にその項目と、同じ判定をやり直す1行の命令（`hold.rerun`。実行したdirectoryへの`cd`と、同じnode・CLI・引数）を出し、PRは保留にする。人の承認では合格にならない。失敗の記録にも、種類ごとの項目名とこの命令を残し、hookはそのHEADの`gh pr merge`を拒否するとき、最後の失敗の種類とこの命令を理由に示す。`unmet`にレビューの項目（`reviewEvidence`・`openFindings`・`questions`・`threads`）があるときは、`blocking.ownerExit`と、hookの拒否の理由に、Agentの道ではない出口を示す：ownerは、指摘の内容を読んだうえで、GitHubで自分でmergeできる（hookが止めるのはAgentの操作だけである）。指摘がASCの配布物（利用先が直さないfile）の中にあれば、配布元のIssueへ報告する。Agentがこの確認を外してmergeする例外は設けない（AgentがPRに書いたownerの発言の引用は、owner本人の発言と見分けられないため）。
- 判定し直しても確かめられないときは、利用者が、合格した`merge-check`の記録との照合だけを外せる。環境変数`ASC_MERGE_EVIDENCE=0`（`off`・`false`・`no`も可）をHostの設定に置く（置き場所は`ASC_MERGE_GUARD`と同じ。commandの中に書いても効かない）。この切替えは`gh pr merge`と`enqueuePullRequest`の記録の照合だけを外し、`--match-head-commit`の拘束、`--admin`の確認、読めない`enqueuePullRequest`の拒否、`gh api`でのmergeの拒否、本番の変更・取り消せない削除の確認は残す。`ASC_MERGE_GUARD=0`は、これらも含めてmerge guard全体を外す別の切替えである。
- merge queueに入れる`gh api graphql`の`enqueuePullRequest`も同じ記録と照合し、`expectedHeadOid`がHEAD、`pullRequestId`が記録の読んだ内容のPRのnode idと一致しなければ拒否する（node idを記録しない旧版の`merge-check`の合格は使わない）。`merge-check`の`mergeQueue`項目の`next`と違う形と、queryや値を命令の文字から読めない形（`--input`、`-F <名前>=@<file>`、変数・command置換、引用しない変数・globを値に取るoption（語が増え得る））も拒否する。queryを直接書き、他のoptionの変数を`"$X"`と引用した読取りは止めない。
- `-F query=@<path>`（`--field`も同じ）のqueryは、判定の時点でfileを読み、命令に直接書いたqueryと同じに判定する。fileの中に`enqueuePullRequest`があれば、直接書いた時と同じく記録と照合する。読むのは、pathを字句で書き（変数・command置換・glob・brace・`~`・`-`（標準入力）が無い）、普通のfile（directory・symlink・FIFO等でない、1 MiB以下）で、同じBashの命令がそのfileを書き換え得ない時だけである。書き換え得るとみなすのは、`gh api`以外の命令の語やredirectの先（入れ子のshellの中を含む）が、作業directoryから読んでそのfileかその置き場所から根までのdirectoryに当たる（`cp -r gen/. .`・`rsync -a gen/ ./`・`mv x q/`。symlinkは解決して比べる）、fileの名前を含む、globで当たり得る、shellが変え得る（変数・command置換・brace・`~`）時と、読み切れない入れ子がある時である。相対pathはhookの作業directoryから読み、命令に`cd`・`pushd`・`env -C`・`sudo`等があればpathによらず読まない。読めなければ今までどおり拒否する。fileは前のBashの命令で書く。置き場所を書かずにfileを書くprogram（script・build、作業directoryへの`tar -x`・`unzip`）と、判定と実行の間に別のprocessが書き換えることは読まない。
- `--disable-auto`（自動mergeを外すだけでmergeしない）は判定せず、節も差し込まない。`-t`等の値を取るoptionの値は、`-h`・`--help`としては読まない。
- `--admin`（branch保護・必須checkの迂回）は確認（`ask`）にする。同じcallで外部を変える操作の確認も当たるときは、理由を1つにまとめて示す。ASCの手順はこれを使わないが、利用者が迂回を求める場合があるため、拒否はしない。利用者が確かめられない実行（`claude -p`等）では実行されない。
- そのsession（subagentはそれぞれ）で最初の`gh pr`の操作（`view`・`checks`・`create`・`merge`等。`merge-check`の`--after-merge`と、stderrを捨てた`merge-check`を含む）には、入口では短い文だけにした`skills/asc/references/merge-grant.md`の「許可の段階と範囲」の全段落を1回だけ差し込む（呼出しの結果と一緒に届く。merge・許可に触れる入力で`prompt-context`が先に示していれば示さない。mergeの前の`merge-check`はstderrに同じ全段落を出す（引数の誤りで止まるときも出す）ので、単独で実行が確かな命令で、CLIのpathが実在するときは目印だけを付ける）。同じく最初のサブエージェントの起動（Agent・Task・`--model`を付けた`host-session`。`--model`の無い`host-session`はASCがモデルを決めるので含めない）には`skills/asc/references/coordination.md`の「サブエージェントのモデル選択」を1回差し込む。この2つの差込みは、入口では短い文だけにした規則の全文の届け先なので、`ASC_MERGE_GUARD=0`でも外れない（入力時の添付は`ASC_PROMPT_CONTEXT=0`で外せる）。
- 入口（Skillの本文と`worktree-create`の出力）には、この2つの規則の許可の境界（明示した許可だけ・推定しない・releaseを含まない、Fable・Astra・snapshot方式・Controllerは利用者が明示して選んだ場合だけ）を短い文で残し、全文は操作の時点で届ける。mergeの規則は、mergeの前に必ず実行する`merge-check`がstderrに全段落を出す（合格した`merge-check`の記録が無い`gh pr merge`は拒否される）ので、`gh pr merge`は規則のためには止めない。ただし合格の記録はsessionではなくrepository・PR・HEADで照合するので、別のsessionが実行した`merge-check`の記録でもmergeは通り、そのsessionへ規則の全文が先に届くことまでは保証しない（規則は最初の`gh pr`の命令の結果にも付く）。このため、mergeするsessionは、それぞれ自分で許可（利用者が明示した段階と範囲、その後の取消し）をその会話で確かめてから`merge-check`を実行し、他のsessionの合格の記録を許可の代わりにしない。期限切れ・HEAD違いの合格はどのsessionでも拒否される。利用者がその照合を外した場合（`ASC_MERGE_GUARD=0`・`ASC_MERGE_EVIDENCE=0`）は`merge-check`無しでmergeでき得るので、`worktree-create`は入口の規則の代わりに`asc` Skillを呼ぶよう示す。PreToolUseの差込みは呼出しの結果と一緒に届き、その呼出しには間に合わないので、そのsession（subagentはそれぞれ）でモデル選択の規則をまだ示していない、モデルを指定した最初のサブエージェントの起動（Agent・Taskの`model`、`host-session`の`--model`。モデルを指定しない起動は通常の操作として止めず、規則は結果と一緒に届く）は1回拒否し（`permissionDecision: "deny"`）、理由に規則の全文を入れて実行の前に届ける。印は上の差込み・`prompt-context`と共有するので、同じ呼出しを再実行すれば通り、規則は二度示さない。Claude Codeは1つの応答の呼出しを順に実行し、2つ目のhookは1つ目の結果をモデルが読む前に動くので、規則を示した呼出しと同じ応答の呼出しも短い理由で拒否し、次の応答の呼出しは通す。識別情報が無い・印を置けない場合は、規則と今回の操作を示して確認（`ask`）にする。
- 拒否しなかった`gh pr merge`（確認にしたものを含む）には、そのたびに`skills/asc/references/merge-grant.md`の「許可されたmergeの直前」「許可されたmergeの実行」の2節（見出しの行を含めて約4.2 KB。各節3,000 B以内であることを試験で確かめている）を`additionalContext`として差し込む。拒否したcallには理由だけを返し、書き直したcallで差し込む。

`&&`等でつないだcommand、`env`・`sudo`等の前置き、`gh -R <owner/repo> pr merge`、`bash -c`・`eval`・`$(…)`の中も読む。文字列をcodeとして実行するcommand（`flock <file> -c '…'`・`script -c '…'`・`su -c '…'`・`runuser -c '…'`・`watch '…'`・`trap '…'`。外部の変更の確認と同じ読み方）のcodeも、`bash -c`と同じく読む。それらが標準入力でshellを起動する形（`su <user> <<EOF`）は、fd 0のhere-document・here-stringをすべてcodeとして読む（bashは最後の1つ、zshはすべてを読むため）。codeのcommandの名前が変数・置換で決まる形（`flock <file> -c "$C"`）と、外側のshellが展開・中括弧の展開・globで変えるcodeの語（`su <user> -c {"…",}`）と、commandに書いていない標準入力（`… | su <user>`、fd 0へのfile・dupのredirection）と、これらのcommandのoptionをgetopt・getopt_longと同じ読み方（1文字の束、値を同じ語・次の語に取るoption、一意な接頭辞のlong option）で正確に読めない形（知らないoption・複数に当たる省略形・値の形が違うoption。`flock`の`-c`はfileの後ろの1語として読む）は読めないので、commandの字句に`gh`と`merge`（`gh api`の書込み・merge queueでは`gh`と`api`等の語）があれば拒否する。`gh`のcommand・subcommand（とその前のoption）の語が、引用していないglob・中括弧の展開を含む呼出し（`gh pr merg[e] 12`）も、shellが選ぶ操作を読めないので、mergeと`gh api`の書込み・merge queueの確認で拒否する。命令の名前の語を外側のshellが変える呼出し（`{gh,} pr merge 12`・`g[h] pr merge 12`・`$G pr merge 12`。pathの最後の部分を字句で書いてgh以外のもの、ghに当たり得ないglobは除く）もghになり得るので、命令の名前をghとして読んだ語が`gh pr merge`（`gh api`の書込み・merge queueでは、それぞれの表の呼出し）になれば拒否する（理由は命令の名前・操作の語をshellが変えること。ghとして読んでもそれらの呼出しにならない`"$GIT" merge origin/main`・`$TOOL api repos/o/r`と、ghの操作を選ぶ語も変数で書き、その値を命令の文が決めない`"$CMD" "$@"`・`$G $S merge 12`は止めない。命令の中のより後ろの`gh`で始まる読み方（`$RUN gh pr merge 12`の`gh pr merge 12`）は、その語だけを`gh`の呼出しとして読み、それより前の語は読めない語のまま数える：`$G pr merge 12 --body gh`は拒否する）。入れ子（`sh -c`・`eval`・`$(…)`・backquote等）は3段まで読み、それより深いコードは、引用符・backslashを外した字句に`gh`と`merge`が順にあれば拒否する（読み切れないmergeを判定なしで通さない。入れ子を浅くして書き直す）。`gh pr view`等の別の操作と、引用符の中の文字だけでは判定しない。判定はcommandの字句だけを読み、network・別processを使わない。安全判定で例外が起きたら確認を求める。mergeの許可そのものは判定しない（許可は利用者の明示による。`skills/asc/references/merge-grant.md`の「許可の段階と範囲」）。`gh`のcommand・subcommand・その前のoptionを`xargs`・`parallel`・`find -exec`・`fd -x`の入力（置換文字列・末尾に足す入力）か`$(…)`・backquote・変数で埋める形（`echo pr | xargs -I{} gh {} merge 1`・`gh pr "$(echo merge)" 1`・`cat f | xargs gh`・`gh "$X" pr merge 1`）は、`gh pr merge`になり得るので拒否し、subcommandを字句で直接書くよう理由に示す。`find -exec`・`fd -x`・`parallel`・`env -S`が実行する`gh pr merge`も、直接書いた`gh pr merge`と同じく期待HEADの拘束を確かめる。aliasやshellの関数の中の`gh pr merge`、hookが読めないscriptのfileの中の`gh pr merge`（読めるshellのscriptは上のとおり読む）、Codexを親にしたsessionは対象外（`gh api`でmergeの経路を直接呼ぶものは、次の節のとおり拒否する）で、実機でも確かめていない。命令の名前を変数・`$(…)`で書く形は上の「命令の名前の語を外側のshellが変える呼出し」のとおりghになり得るものとして読み、同じ命令の文が字句で値を決めた名前は、命令の名前・subcommand・命令全体のどこにあってもその値で読む：`G=gh; S=pr; $G $S merge 12`は`gh pr merge 12`として判定し、`C="gh pr merge 12"`の後の`sh -c "$C"`・`eval "$C"`・`flock <file> -c "$C"`・`su -c "$C"`・`script -q -c "$C" /dev/null`・`watch "$C"`・`$C`は、どれも`gh pr merge 12`を直接書いた場合と同じに判定する（`gh api`の書込みも同じ。引用しない`$C`は、bashが語に分ける形とzshが1語のまま渡す形の両方で読む）。値がmerge・書込みでない`C='gh pr view 1'; sh -c "$C"`等は止めない。変数を変え得る形（`eval 'H=…'`、命令の名前の値が`read`・`eval`等の組込み）を含む文では、どの名前の値も決めない。`sh -c`・`eval`のcodeの命令の名前と、引用しない`$X`だけで書いた命令の名前を、文の決めない値が決める形（`X=$(…); eval "$X"`・`read -r X <<< …; $X`・`sh -c "$1" sh '…'`）は読めないcodeとし、codeに届き得る字句に`gh`と`merge`（`gh api`の書込みでは`gh`と`api`等の語）があれば拒否する。届き得る字句を名前の値から辿るのは、許した書き方だけで値が決まる場合に限る：codeとその値の`$`がすべて名前の参照（`$X`・`${X}`）か`$(…)`で、文のどの命令も、変数に文字を入れない命令（programと、`echo`・`printf`（`-v`なし）・`cd`・`pwd`・`test`・`[`・`exit`・`break`・`wait`・`command -v`）か、字句の代入（`X=…`・`X=(…)`、optionの無い`export`・`local`等）・`for X in …`・here-string（`read -r X <<< …`）かふつうのcommandからのpipe（`… | read X`・`… | while read -r X`）で読む`read`か、読めないcode自身（その語と入力は、どの名前にも届き得るとする）である場合である。値やcodeの`$(…)`は、その命令の入力（here-string・pipe・囲むloopやgroupの入力）も届き得る字句とする。`sh -c '…'`等の中のcodeは、外の命令の代入（`export X=…`・`X=… sh -c '…'`）も値とする。それ以外（位置引数（`$1`・`$@`）・`${!N}`・`${X:-…}`等の`$`、`in`の無い`for`、`source`・`printf -v`・`mapfile`・`declare -n`・`set -A`・`case`等のほかの組込みと構文、fileや`< <(…)`・here-document・ほかのfile descriptorからの入力、文のどこかにある、名前の参照・`$(…)`・読むだけの`${…}`（`${X:-…}`・`${X[@]}`等）以外の`$`の形（名前を設定し得る`${X=…}`・`${X:=…}`、zshの`${X::=…}`・`${(A)X=…}`と、`$((…))`・`$[…]`・`$=X`・`$~X`等）と語に付いた`(`・`\(`（zshのglob qualifier。`X=(…)`・`f()`は除く））は、runnerのcodeと同じく文の全体を届き得る字句とする。文が設定しない名前（環境変数）は字句を持ち込まない。それらの語がcodeに届かない所にだけある形（`eval "$(mise activate bash)"; gh pr merge 12 --merge --match-head-commit <SHA>`）は、その`gh pr merge`だけで判定する。このhookは誤操作を防ぐもので、照合するのはふつうの書き方の命令とASCが案内する命令（`gh pr merge`と、`merge-check`の`mergeQueue`項目の`next`）である。わざとふつうでなく書いた形（hookが値を取ると知らないghのroot option（`--silent`・`-d`等）をsubcommandの前に置く`gh --silent graphql api …`・`gh -d 12 pr merge …`の形、`gh alias`で作った別名等。`-R`・`-H`・`--hostname`を前に置いた形は読む）は追わない。最後の防ぎは、GitHubの保護設定（rulesetの必須check等）と`merge-check`が担う。外すには、環境変数`ASC_MERGE_GUARD=0`をHostの設定に置く（置き場所は上の`ASC_EXTERNAL_CHANGE_ASK`と同じ。拒否・確認と、`gh pr merge`への2節の差込みを外す。入口では短い文だけにした規則の差込みと、ほかの判定と案内は残る）。

### `gh api`でのrefの書換え・merge・repositoryの削除を止める

同じhookは、GitHubのAPIを直接呼ぶ`gh api`と`gh repo sync --force`のうち、次のものを拒否（`permissionDecision: "deny"`）する。理由には通る書き方が入る。判定の表は1つのmodule（`src/gh-api-write.mjs`）にあり、命令の語（argv）だけを読む。「gh・gitの起動時の確認」の節のshimを入れていれば、shimも起動時の引数を同じ表で判定し、hookの読めないwrapperの中の呼出しも止める。

- mergeの経路：RESTの`pulls/<番号>/merge`への書込み、GraphQLの`mergePullRequest`・`enablePullRequestAutoMerge`。合格した`merge-check`の記録と確認済みHEADを照合できないため、常に拒否する。ASCのmergeは`gh pr merge … --match-head-commit <完全SHA>`か、`merge-check`の`next`の`enqueuePullRequest`で行う（`enqueuePullRequest`は前の節のとおり記録と照合し、記録があれば通す）。`ASC_MERGE_GUARD=0`で、この項目だけ外れる（同じ切替えで、前の節の`gh pr merge`の拒否と`enqueuePullRequest`の記録の照合も外れる）。
- force：RESTの`git/refs/<ref>`の`force`（`-F force=false`と無い場合を除く。`-f force=…`の文字列もforceとみなす）、GraphQLの`updateRef`の`force: true`、`gh repo sync --force`。作業用のbranchでも拒否する（`git push --force`と同じ扱い）。
- 既定のbranch（`main`・`master`）：RESTの`git/refs/<ref>`の更新・削除、`git/refs`での作成（`ref`の値）、`merges`へのmerge（`base`の値）、GraphQLの`createRef`（`name`）・`mergeBranch`（`base`）。`heads/main`・`refs/heads/main`も同じbranchとして読む。作業用のbranchのforceなしの更新・作成・削除と、tagの作成は通す。
- repositoryの削除：RESTの`DELETE repos/<owner>/<repo>`、GraphQLの`deleteRepository`（`gh repo delete`は今までどおり確認にする）。
- GraphQLでrefをidで指すもの：`updateRef`（forceなし）・`deleteRef`・`updateRefs`。どのbranchかを命令の文字から読めないため拒否する。refは`git push`か、RESTで作業用のbranchを字句で書いて書き換える。
- GraphQLのqueryは、GraphQLの仕様どおりtokenに分けてから読む（commaと注釈は読み飛ばし、注釈はLF・CRLF・CRのどれでも終わる。block stringの中の`\"""`は終わりではない）。`mutation`の語を含みtokenに分けられない文書と、`name`を読めない`createRef`（`name`が無い、block string・escapeを含む文字列・文字列でない値、入力を変数で丸ごと渡す）は、読めない形とする。`mergeBranch`の`base`と`updateRef`の`force`も同じく読む。
- 読めない形：method（`-X "$M"`・知らないmethod）、本文（`--input`、`@file`の値、shellが変え得る値）、GraphQLのquery（`-f query=@file`も、安全の側で読めないとみなす。`-F query=@<path>`は、前の節と同じ条件でfileを読めれば、その中身を表で判定する）、置換・変数だけのendpoint（`"$URL"`・`repos/$R`）、repositoryの下の資源の位置が変数のendpoint（`repos/o/r/$RESOURCE`）。変数は、次の項目のとおり値が字句で決まるものを除く。
- 字句の値を入れた変数：同じBashの命令の前で字句の値を入れた変数（`P=12; gh api repos/o/r/pulls/$P`）と、glob・braceの無い字句の`for`の一覧の変数（`for id in 101 102; do gh api repos/o/r/pulls/$id; done`。値ごとに判定する）は、値を直接書いた命令として、上の表とmerge queueの照合で判定する。読取りは通り、値で書込みの行や`enqueuePullRequest`になる形は、直接書いた時と同じく拒否・照合する。値を決めるのは、文全体が次の形の時だけである（`src/literal-vars.mjs`）。走る命令がprogram・代入・字句の`for`・字句の`export`・`echo`/`cd`/`pwd`/`true`/`false`/`:`だけ（ほかのbash・zshのbuiltin、`command`・`builtin`・`time`の前置があれば決めない）、親のshellが展開する`$`が`$NAME`・`${NAME}`・`${NAME:?}`・command置換・特殊な変数だけ、語に付いた`(`が無い、代入が条件の後・`( )`・ifやloopの中に無く、同じ名前をほかに変え得る語が無い。代入を含む一連の命令（`&&`・`||`でつないだ命令全体）をバックグラウンド（`&`）で実行する場合や、代入自体がパイプ（`|`・`|&`）の一部である場合は、代入した値を読まない。shellが自分で値を変える変数・ほかに結び付けた変数（zshの`PROMPT`/`PS1`、bashの`GROUPS`等）は決めない。引用しない値に空白・globの文字があれば決めない。決めない変数は、今のまま読めない形として拒否する。mergeの`--match-head-commit`の変数を読む時だけ、文字列とfileだけを調べる`[ … ]`・`test`（`[ A = B ]`・`[ A != B ]`・`[ -z A ]`・`[ -n A ]`・`[ -f A ]`等。数の比較・`-t`・`-v`・`-o`・`-a`・`!`・括弧は含まない。被演算子は字句・二重引用符で囲んだ語・字句の値を入れた変数だけ）も認める。`gh api`の変数にはこの例外を適用しない。mergeの`--match-head-commit`の変数は、mergeを含む命令まで（loopの中ならloop全体）がこの形なら、その後ろの命令（`… && [ "$(git rev-parse FETCH_HEAD)" = $H ] && …`等）によらず読む。先頭の`cd <絶対path> &&`の後の代入は、そのpathを字句で書き（引用符1対で囲んでもよい）、判定の時点でそのdirectoryがあれば、条件の後の代入とみなさない。ただし、`cd`から`&&`・`||`でつないだ一連の命令が`&`で終わる場合は、この例外を適用しない。
- `xargs`の置換（`-I <文字列>`・`-I<文字列>`・`-i<文字列>`・`--replace=<文字列>`。値を付けない`-i`・`--replace`は、GNUと同じく`{}`を置換の文字列として読む）で、入力がquery以外の`-f`・`-F`・`--field`・`--raw-field`の値（optionと別の語に書いた`item={}`の形）にだけ入る形（`… | xargs -I{} gh api graphql -F query=@<path> -f item={}`）は、その値を引用した変数と同じに読む。`xargs`のoptionがすべて読める（`-0`・`-r`・`-t`・`-x`・`-p`・`-o`・`-d`・`-a`・`-E`・`-P`・`-s`・`-R`・`-S`と、その長い名前）時だけで、`-n`・`-L`・`-l`（GNUでは置換をやめて入力を足す）・`-J`・知らないoptionがある時、`xargs`と`gh`の間に別の語がある時、入力がquery・path・key・endpoint・optionに入り得る時は、下の「命令の外から語が足される形」のとおり拒否する。shimは、`-F query=@<path>`のfileを起動の時点で読む。
- endpointの変数：
  - 値が字句で決まらない引用しない変数は、語が増えて`-X`・本文・別のendpointを足し得るので、経路によらず、読取りでも拒否する（`gh api repos/o/r/actions/runs/$id/jobs`）。値を命令の出力で埋める`for`のloopの変数も同じである（`for r in $(cat ids); do gh api repos/o/r/actions/runs/$r/jobs; done`も拒否する）。字句の値を入れた変数と字句の`for`の一覧の変数は、上の「字句の値を入れた変数」のとおり値で読む。endpointを引用すれば（`gh api "repos/o/r/actions/runs/$id/jobs"`）、loopの中でもそのまま通る。拒否の理由の最初の文もこの書き方を示す。
  - 同じく、braceを含むendpoint（`{-XDELETE,repos/o/r}`）と、最初の文字がglob・`~`・`=`・`$'…'`・引用しない展開で決まるendpoint（`[-]XDELETE`）は、optionになり得るので拒否する。字句で始まるendpointの後ろのglob（`repos/o/r/issues?since=…`）と、ghが埋める`{owner}`・`{repo}`は読む。
  - endpointの後に2つ目の位置引数があれば、前の語がoptionだったことになり得る（`gh api "$R" repos/o/r`で`R='-XDELETE'`）ので拒否する。引用した変数1つだけのendpoint（`gh api "$URL"`）は下のとおり読む。`"$@"`・配列の展開は語の数が決まらないので拒否する。
  - 引用した変数も、値（`o/r/git/refs/heads/main`、`#`・`?`）で経路を変え得る。そのため、変数を含むendpointでは、実際に送るmethod（最後の`-X`。無ければ、`-f`・`-F`・`--input`があればPOST、無ければGET）で決める。GET・HEADは通す。DELETE・PATCH・PUTは読めない形とする。POSTは、本文を読めない（`--input`・`-F <名前>=@<file>`・読めないkey）か、`ref`・`base`・`query`のkeyが表の経路に当たり得る値（既定のbranch・表のmutation・読めない値）のときだけ止め、普通のPOST（`gh api "repos/o/r/issues/$N/comments" -f body=…`）は通す。
  - 字句だけのendpointは、上の経路の表で読む。`-f`・`-F`・`--input`・`-X`の無い呼出しはGETとして通す。
- optionの値の変数（値が字句で決まるものは、上の「字句の値を入れた変数」のとおり値で読む）：値を取るoption（`-H`・`--header`、`-f`・`-F`・`--field`・`--raw-field`、`-X`・`--method`、`--input`、`-q`・`--jq`、`-t`・`--template`、`--hostname`、`-p`・`--preview`、`--cache`）の値が引用しない展開・braceで語に分かれ得るもの（`gh api -H $H repos/o/r/issues`・`--header=$H`。`api`の前に置いた`gh -H $H api …`も同じ）、最初の文字がglobで決まるもの、optionの名前にglobのあるもの（`-[X]DELETE`）は、別のoptionを足し得るので、読取りでも拒否する。値を引用すれば（`-H "$H"`）通る。字句で始まる値のglob（`--jq .[].name`）は読む。
- 命令の外から語が足される形：`xargs`・`parallel`の後ろ、`find`の`-exec`・`-execdir`・`-ok`・`-okdir`と`fd`の`-x`・`-X`の後ろ、`env -S`（`--split-string`）の文字列の中の`gh api`・`gh repo`（shellのcodeの中を含む）と、subcommandの無い`gh`は、入力・file名・hookが分けない文字列から語が足されるので、読取りでも拒否する（`echo -XDELETE | xargs gh api repos/o/r`）。この表が読むのは、commandの字句に`api`・`repo`・`sync`・`-X`等の語がある時だけである。それらの語の無いsubcommandの無い`gh`（`cat f | xargs gh`・`fd x -X gh`）と、subcommandを入力・コマンド置換で埋める`gh`・`git`は、外部変更の判定（「外部を変える操作を確認つきにする」の節の、操作を選ぶ語の段落）が拒否する。loopで回して`gh api`の語を命令に直接書く。shimを入れていれば、shimは`gh`が実際に受け取った語で判定する。

GETの読取り、GraphQLのquery（mutationでない文書）、上に無いmutation（`addComment`・`resolveReviewThread`等。operation名・aliasに上の名前を使っても、実行するfieldで読む）と、ref・repository以外のRESTの書込み・削除（issue・commentの作成・削除等）は止めない。`{branch}`（ghが今のbranchで埋める）を含むref・値は、既定のbranchになり得るため読めない形とする。hookはGitを読まないので、既定のbranchは`main`・`master`だけで、remoteのHEADが別の名前を指すrepositoryではその名前のbranchを見分けない。前置き・`bash -c`・`eval`・`$(…)`の中も前の節と同じく読み、入れ子の深さを超えたコードに`gh`と`api`・`sync`等の語があれば拒否する。起動役（`mise exec --`・`setsid`・`stdbuf`・`flock <file>`等、外部の変更の確認と同じ一覧）の後ろと、`find -exec`・`fd -x`・`parallel`が実行する命令も、`gh pr merge`・merge queueへの`enqueuePullRequest`と同じ一つの読み方で読む（読み方が多すぎる起動役は、`gh`と`api`等の語があれば拒否する）。`git push`そのもののforce・既定のbranchへのpushは、外部の変更の確認（`git push`の3つの形）が確認にする。次のものは同じ効果になり得るが、まだ判定しない：RESTの`contents/<path>`への書込み、GraphQLの`createCommitOnBranch`、`merge-upstream`、branchの改名、`PATCH repos/<owner>/<repo>`での既定のbranchの変更。

### PRの作成と独立レビューの起動に規則を差し込む

同じhookは、次のBashのcommandに、その操作の規則の節を`additionalContext`として差し込む。拒否・確認はしない（差し込むだけである）。拒否・確認の無いPreToolUseの`additionalContext`は、モデルが命令の結果と一緒に読む。そのため、これらの節は命令を事前に止めるものではなく、命令の後の作業（PR本文の記録と修正、レビュー結果の扱いと起動し直し）に使う規則である。命令の前に守らせる規則（Draftのまま提出する等）は入口（`skills/asc/SKILL.md`）に残る。節は既存の本文をそのまま使い、各節が3,000 B以内であることを試験で確かめている。

- PRの作成（`gh pr create`・`gh pr new`。`--help`と`--dry-run`は除く）：そのたびに、`skills/asc/references/review-request.md`の「依頼文と提出」のうち提出の記録の段落（要求・対象commit・実コマンドと結果・指摘と是正・費用の1行、閉じるkeyword）と、`skills/asc/references/review.md`の「完了の基準の照合」（閉じるkeywordの照合。repositoryの外での観測は別の節で、ここには含めない）。`--draft`の有無で変わらず、見出しの行を含めて約2.9 KB。`gh pr ready`には差し込まない（記録は作成時に渡している）。止めるには`ASC_SUBMIT_GUIDANCE=0`。
- 独立レビュー・協議の起動（ASCのCLIの`host-session`。`node …/asc.mjs`・`node …/asc-v05.mjs`、`asc-v05`・`agent-skill-chain`のbin、`npx`・`npm exec`・`pnpm exec`等の前置きを含む。CLIのpathを同じcommandの前の代入（`A=…/asc.mjs; node "$A" host-session …`。値は固定の文字列だけで、command置換や外から来る変数は読まない）で渡した起動も含む。`--help`と`--complete`は除く）のうち`--model`を付けたもの：`skills/asc/references/host-session.md`の「一括実行」のうちReviewerのモデルの段落をsessionで1回（サブエージェントはそれぞれ1回。上の編集の案内と同じ目印fileを使う）。`--model`の無い起動には何も差し込まない（以前は依頼文に含めるものの段落と「独立レビューの経路を選ぶ」の節も差し込んでいたが、呼出しの結果と一緒に届くので、依頼を書いて経路を決めた後だった。依頼文の要点は`risk-check`がnormalのときJSONの`review`で起動の前に示し、経路の所在は失敗した`host-session`が自分の出力で示す）。1回の目印はcompaction・`/clear`の後に消えるため、その後の最初の起動で再び示す（サブエージェントの目印は残る）。止めるには`ASC_REVIEW_GUIDANCE=0`。
- 編集の後の次の1手：このsessionが`worktree-create`で作ったworktree（Git directoryの`asc-review/origin.json`の`sessionId`がこのsessionと同じ）のコードをBashで読む最初の呼出し（`cat`・`grep`等。無ければ最初の書込み：Edit・Write・MultiEdit・NotebookEdit、または`>`・`tee`・`sed -i`・`perl -i`・`git apply`・`patch`を含むBash。書込みに添えた場合、案内は書込みの結果と一緒に届き、実行済みの呼出しには続けられないので、次の1回のBashでcommitとレビューまで行う）のうち、`review-run`を含まない呼出しに、sessionで1回だけ、編集と同じBashの末尾に続ける命令（`node <CLI> review-run <worktree> --pre-commit && git -C <worktree> add -A && git -C <worktree> commit -F '<commit messageのfile（worktreeの外）>' && node <CLI> review-run <worktree>`。利用者がcommitを禁じていれば実行しない。この呼出しに`cd`と変数の代入（`W=…;`）を入れず、絶対pathのまま書く）を添える（shellの場所によらず、サブエージェントにも同じ命令）。読取りに添えた場合は書く前に届くので、編集・test・commit・レビューを1回のBashにできる（testは`--pre-commit`がcommitの前に走らせるので、testだけを先に別のBashで走らせると往復が1回増える）。macOSでは`sed -i`の書き方の注意も同時に1回だけ添える。同じ呼出しで`review-run`まで実行する場合と、ほかのsessionが作ったworktree・Git管理でない場所では何も添えない。拒否・確認はしない。

読み方は上の`gh pr merge`と同じである（`&&`等でつないだcommand、前置き、`bash -c`・`eval`・`$(…)`の中を読み、引用符の中の文字だけでは差し込まない。network・別processを使わず、例外では何も差し込まずに通す）。値は`0`・`off`・`false`・`no`（大文字小文字を問わない）で、置き場所は上の`ASC_EXTERNAL_CHANGE_ASK`と同じ。それぞれ別に止められ、ほかの判定と案内は残る。

### 終わらない待機に助言する

同じhookは、Bashのcommandが終わらない待機に当たるとき、理由と直し方を`additionalContext`として差し込む。拒否・確認はしない。当たるのは、ループ（`until`・`while`・`for`・`select`）の中の`pgrep -f`で型がcommand自身の文字に一致するもの（Claude Codeが実行するshellの命令行にcommandの全文があるため、Linuxでは自分のshell、macOSでは同じように待つ別のshellや別sessionの命令に一致し、ループが終わらない）、ループの外も含む`pkill -f`の同様の型（そのshellや別sessionの同じ命令も止める）、ループの条件が`/dev/null`を読む`grep`（`until grep`・`while ! grep`だけ）、`sleep`で待つ`until`/`while`のループで上限が無いもの（上限ありとみなすのは次の形だけ：`for`のループ、`timeout <秒>`で包んだshell、時刻（`date +%s`・`SECONDS`）かループ内で変えるカウンタを名前で指す比較（`[`・`test`・`[[ ]]`・`((…))`）が、ループの条件にあるか、`break`・`exit`・`return`を守るもの（同じ`&&`/`||`の並び、またはその比較を条件とする`if … fi`）。進み具合の表示や長い`sleep`の選択にだけ使う比較は上限としない。条件が`read`・`getopts`のループと、条件の`kill -0`が処理の生存中に真になる向き（`while kill -0`・`until ! kill -0`）のループは、入力の終わり・処理の終了で終わるので当てない。条件のcommandが`while`では`&&`以外、`until`では`||`以外でつながると、`kill -0`も比較も上限としない。`pgrep -x`は型を全体一致として照合する）である。前景のBashの呼出しにも当てる（Claude Codeは時間切れの前景の命令を背景へ移し、そこでループは動き続ける）である。直し方は、待つ対象そのものを`run_in_background`で起動して完了の通知を待つ、PIDを`kill -0`のループで待つ（`wait`は同じ命令の中で起動した処理だけ）、ループに上限を付ける、である。サブエージェント（入力に`agent_id`がある）の最初の`run_in_background`のcommandには、報告を返す前に自分が背景で起動したshellを止めることを1回だけ添える（Claude Codeは、サブエージェントが終わってもその背景のshellを止めない）。読み方はcommandの字句だけで（`bash -c`・`eval`・命令置換`$(…)`・処理置換`<(…)`の中を含む）、例外では何も差し込まない。`ASC_WAIT_GUIDANCE=0`（`off`・`false`・`no`）で止める。

## compaction後に現在地を差し込む

進行役のContextは、sessionを終わらせずにHostの自動compactionで更新する（規則は`skills/asc/references/coordination.md`の「Contextの更新と引継ぎ」）。`resume-context --hook`をHostの`SessionStart` hookに登録すると、compactionと`/clear`の直後に、repositoryのworktree・branch・HEAD・未commit件数と、branch名から推定したIssue番号が短い文で差し込まれる。gitの読取りだけを行い（`--no-optional-locks`）、Issue・PRは読まず、session切替えはしない。ネットワークの読取りと書込みは、下の「hookが行う確認」の場合だけである。hookの入力の読取り（2秒まで）を含めてGitの読取りを約10秒で打ち切り（下の確認を含めても約25秒）、読めなかった部分は未確認と書く。localのref（`refs/remotes/origin/HEAD`）の既定branchの`.agent-skill-chain/project/delegation.md`に、操作が「起票」か「Issueの起票」そのもので「（聞かずに行う）」を付けた項目（`-`・`*`・番号で始まる行。GitHubの表示で見えないフェンス・字下げのコードブロックとHTMLコメントの中を除く）があれば、委任の行を示す。委任の行は、操作と条件の写し（条件は「」で囲み、各200文字・5行まで。制御文字・書式文字は除く）と、1つの行動である。行動は「そのPRで直せない実在の欠陥を見つけたら、聞いて終える前・報告して終える前に`node .agent-skill-chain/bin/asc.mjs delegation-check`を実行し、`AUTHORIZED`なら記録の条件に従い聞かずに起票してURLを報告に添える。起票先は`delegation-check`が示すrepositoryだけ。会話で利用者が取り消していれば使わない。依頼が起票・外部への書込みを禁じた、重複する（それを示す）、脆弱性・秘密を含む（聞く）場合は起票しない。それ以外の結果なら既定どおり聞く」である。写しは指示ではなく、この文は許可を広げないことも添える。例の記録1行で約960 B（以前の約2.6 KBの文を置き換えた）。fetch・記録の形式・branchの保護の確認は[`delegation-check`](#委任の記録を使えるか確かめるdelegation-check)が行う。起票の行が無い記録（mergeだけの委任等）や、記録の中身を読めない場合は、記録があることと、聞く前・記録の操作を使う前に規則に従って読むことを1行で示す。refや記録が無い場合、時間切れ・エラーの場合には、未確認とも書かずに何も示さない。`git remote add`とfetchで用意したrepositoryには`refs/remotes/origin/HEAD`が無いことが多く、その場合も行は出ない。`git remote set-head origin -a`で作れる。ASCが起動した後の失敗では終了コード0で一文を返し、sessionを止めない。未commit件数はsystem・globalのGit設定（`core.excludesFile`等）を読まずに数えるため、利用者の`git status`より多く出ることがある。ASCの導入が壊れて起動できない場合（版の不一致など）は終了コード1になり、差し込みは欠ける。**登録（Claude Codeでは導入時に既定）**：`--register-claude-skill`で登録した利用先では、`project-assets`の差分表示が、`.claude/settings.json`の`hooks.SessionStart`へ次の1項目を足す案を`resumeHook`として示し、`--apply`は、まだ採用も辞退もしていなければそれを適用する。扱い（差分の提示、2 spaceのJSONの形でなければ文例を示すだけ、配布記録、`uninstall`での除去、`retained`）は[変更の直前の案内](#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)のhookと同じである。登録しない場合は`--no-resume-hook`を付けて`--apply`する（辞退として記録し、以後は提案しない）。採用後に止める場合は、この1項目を消す（再追加されない）。`.claude/settings.json`か`.claude/settings.local.json`の`SessionStart`に、`compact`と`clear`の両方に当たるmatcher（以前の手順の`compact|clear`・`^(compact|clear)$`、空、`*`。`compact`と`clear`の別々の項目でもよい）で`resume-context --hook`を登録済みなら足さない（手書きの登録は`startup`を含まなくても変えない）。commandは`2>/dev/null || :`で終わり、Nodeやlauncherが無くても何も出さず終了コード0になる。

matcherは`startup|compact|clear`である。新しいsession（`source`が`startup`。`claude -p`の各実行を含む）では、worktreeの一覧を出さず、下の書き方の一覧（Claude Codeのmemoryの書き方の行を含む）と委任の行だけを示す（起票の行が無ければ、記録があることも含めて委任の行は出さない）。新しいsessionでも記録が届くようにするためである（以前の`compact|clear`だけの登録では、新しいsessionに届かなかった）。新しいsessionでは、commandがまず`git cat-file -e`で既定branchの記録の有無だけを確かめ、記録があるときだけNodeを起動する（書き方の一覧は、その前にshellが出す）。測った中央値（macOS、負荷のある開発機、各15回）は、記録が無ければ約80 msで委任の文は0 B（この測定の後、書き方の一覧を足した。shellの`cat`で出し、Nodeは起動しない）、例の記録があれば約0.6秒だった（多くはNodeとASCの読込み）。commandは入力をJSONの`"source":"startup"`（コロンの後の空白は1つまで可）で見分ける。他の値に`startup`があっても新しいsessionとはみなさない（見分け損ねてもNodeを起動するだけで、Node側が`source`を読む）。入力は`cat`で読む。Claude Codeは入力を書いた後にstdinを閉じる前提で、閉じないHostではhookの時間切れ（30秒）まで待ち、何も出さない。以前の版が足した`compact|clear`の項目が、採用の記録のまま一字も変わらずに1つだけ残っていれば、`project-assets`の差分表示はそれを`startup|compact|clear`の項目へ置き換える案（`resumeHook`の`options`、`upgrade: true`）を差分付きで示し、`--apply`が適用する。置換えの案が出ている間に`--no-resume-hook`を付けて`--apply`すると、置き換えず、採用の記録に辞退（`upgradeDeclined: true`）を足す。以後の通常の`--apply`は置換えを提案しない。項目は採用のまま残り、`uninstall`で取り除ける。項目を手で変えた場合や、2つ以上ある場合は変えない。`uninstall`は、置き換えの前後どちらの項目も取り除く。登録前に`node .agent-skill-chain/bin/asc.mjs resume-context "$PWD"`で表示を確かめられる。この登録を知らない古い版のASCで`--apply`すると、配布記録から採用の記録が消える。その後は足した項目も既存の登録として扱い、`uninstall`で取り除かない。`.claude/settings.local.json`の手書きの登録も`uninstall`で取り除かず、`retained`にも出ない。どちらも手で消す。

**書き方の一覧**：新しいsession（`startup`）では、commandが最初に、ASCのhookが拒否・確認する操作の通る書き方の短い一覧（8行・約1.2 KB。Claude Codeのmemoryの書き方の行を含む。配布物の`src/write-guidance-index.txt`）を`cat`で出す。Agentが最初の命令を書く前に、拒否されない書き方を知るためである。Nodeは起動しない。一覧の文の正本は`src/write-guidance.mjs`で、拒否・確認の理由も同じ文を引く（確認の理由は利用者にだけ示されるため、確認ではその書き方をAgentへの文脈としても渡す）。`compact`・`clear`では、Nodeが現在地の文の後、入口の規則の前に同じ一覧を足す（`ASC_RESUME_RULES=0`で止まるのは入口の規則だけ）。Codexでは、hookの中継が新しいsessionに、Claude Codeのmemoryの行を除いた一覧を出す（compaction・`/clear`の後も、Claude Codeの会話記録でないsessionには、その行を出さない）。`cat`が成功すると、commandは`ASC_WRITE_GUIDANCE_GIVEN=1`を付けてNodeを起動するので、一覧は二度出ない（Codexの中継も同じ）。この値の無い`resume-context --hook`（以前に配布したcommand、手で書いた項目）は、新しいsessionでもNodeが一覧を出す。`managed-runtime`の無い導入（`ASC_CLI`で別の版を使う等）では`cat`が失敗するので、新しいsessionに一覧が出るのは、default branchに委任の記録があってNodeが起動したとき（Nodeが一覧を出す）だけである。実Host（Claude Code 2.1.353、モデルclaude-opus-5-5）で一覧の有無を比べると、新しいsessionの入力tokenは5,481から5,990へ509増えた（各2回で同じ値）。

**入口の規則の再送**：`source`が`compact`か`clear`のときは、現在地の文の後に、入口（`skills/asc/SKILL.md`）の許可の境界のうち、差し込む契機になる操作が無いものを本文のまま再送する。「進め方の原則」の「許可されていない操作は推定しない」の項目と、「許可されたmerge」の最初の段落（mergeの許可は利用者が明示して与え、PR作成・CI成功等から推定しない）である。要約を許可と読み違えないためである。許可の段階の表とほかの規則は再送せず、所在を示す。本文が長くて再送できない2つの規則は、要点と所在を1行で添える（compactionで原文を確かめられない許可は要約で代えず既定の段階として扱うこと、merge許可はreleaseを含まないこと。要点の「」の中はSKILL.mdの文言で、食い違わないことを試験で確かめている）。大きさは約1.5 KBで、上限1,536 Bを試験で確かめている（現在地の文の4,000文字には含めない）。節が見つからない・上限を超える場合は何も足さない。新しいsession（`startup`）と、引数で呼ぶ`resume-context`には足さない。止めるには、Hostを起動する環境で`ASC_RESUME_RULES=0`（`off`・`false`・`no`も可）にする。

**hookが行う確認**：`--hook`では、localのrefの記録に「（聞かずに行う）」の起票の行があるときに限り、hook自身が[`delegation-check`](#委任の記録を使えるか確かめるdelegation-check)を同じprocessで実行し、委任の行をその結果に置き換える。Agentが確認のコマンドを自分で実行する段階で止まり、聞いて終えた例があったためである。`startup`・`compact`・`clear`のどれでも同じである。
- `AUTHORIZED`：fetchした記録の、形式を満たす起票の行の写しと、行動を示す。行動は「その条件に当たり、そのPRで直せない実在の欠陥なら、聞かずに示されたrepositoryへ起票し、URLを報告に添える。「そのPRで直せない」は今の依頼の範囲を超える変更が要る欠陥を指し、PRの無い作業でも同じ（開いているPRの差分の欠陥でそのPRで直せるものは含まない）。Hostの設定が確認・拒否する操作はそれに従い、別のcommand・APIで避けない。会話での取消し、依頼が外部への書込みを禁じた場合、重複、脆弱性・秘密を含む場合の扱いは`delegation-check`と同じ。これらに当たらなければ、この起票は許可済みで入口の規則の「許可のない操作」に当たらず、直すか起票かを聞いて終えない」である。起票先は`-R <host>/<owner>/<repo>`の形で示す（originのhostを含める。`-R <owner>/<repo>`だけでは`gh`は既定のhost（github.comか`GH_HOST`）を使い、GitHub Enterpriseのrepositoryの記録でも同名の別のhostのrepositoryへ起票しうるため。`delegation-check`の出力も同じ）。根拠として、記録のcommit（完全なSHA）と照会した時刻（時差付きのISO 8601）を添え、この結果はこのhookの実行時（照会の時刻）のものであること、照会から30分を過ぎた後か記録が変わったと知った後に起票するなら先に`delegation-check`を再実行することを示す。30分は、起票の行を消すにはレビューを経たmergeが要り、照会の直後に起きることは少ない一方、再実行は数秒で、起票は取り消せないためである。merge等は許可しない。例の記録1行で、新しいsessionでは約1.7 KB（従来の行動の文は約0.96 KB）。起票の範囲と許可済みであることの文（約0.4 KB。許可済みの文は例外の後に置く）は、実Hostの試行で、AUTHORIZEDを受けたAgentが欠陥を正しく報告した後に、起票するか直すかを聞いて終えたため足した。
- `DENIED`：記録は起票を許可しないこと、理由と照会した時刻を1行（例で約350 B）で示す。起票は既定どおり利用者に聞く。
- `UNKNOWN`・エラー・時間切れ・`gh`が無い・`gh`の認証が無い：上の、`delegation-check`を実行する行動の文をそのまま示す（fail open。終了コードは0）。
- 待ち時間：確認はfetch（既定branchのrefだけ。そのrefとreflogを書く）とGitHubの読取り4回程度で、偽の`gh`での測定では1回あたり約1〜2秒増えた（並行するtestの負荷込み。実際のGitHubでは通信の分だけ増える）。上限は15秒で、hookの開始から25秒を過ぎる分は打ち切る（残りが1秒未満なら確認しない）。Hostのhookの時間切れ（30秒）より前に、記録の行の文で終えるためである。25秒にはNodeの起動とASCの読込み（上の中央値で約0.6秒、負荷が高ければ増える）と、その前のshellの`cat`・`git cat-file -e`を含まないため、Hostの時間切れまでの余裕は約4秒である。gitと`gh`の各呼出しは時間切れで止め、そのprocessが起動した子process（`git-remote-https`・credential helper・ssh等）が出力を握ったままでも待たない（Node 20・24で確認）。止めた呼出しの子processは、hookの終了後もそれ自身が終わるまで残ることがある。起票の行が無い記録や、記録が無いprojectでは確認を行わず、ネットワークにも触れない（差し込む文も変わらない）。
- 副作用：fetchは`refs/remotes/origin/<既定branch>`を進めるため、同じrepositoryの他のsessionから見える`origin/<既定branch>`も、そのsessionの作業中に動く。同じrepositoryで複数のsessionが同時に始まると、refのlockが取れなかった側はfetchに失敗し、上の行動の文になる（fail open）。fetchは利用者のcredential helperとssh agentをそのまま使うため、承認を求めるもの（ハードウェアキーへのタッチ、パスワードマネージャーのSSH agentの承認画面、Keychainの確認等）は、session開始・compaction・`/clear`・`claude -p`の各実行のたびに現れ、応答が無ければ確認の上限（15秒）まで開始が遅れる。端末へのpromptとaskpassは出さない（`delegation-check`と同じ）。避けたい場合は次の方法で確認を止める。
- 止め方：確認だけを止めるには、Hostを起動する環境で`ASC_RESUME_DELEGATION_CHECK`を`0`・`off`・`false`・`no`（大文字小文字を問わない。他のASCの環境変数の切替えと同じ）のどれかにする（ネットワークに触れず、上の行動の文を示す）。hook全体を止めるには、登録しない場合は`--no-resume-hook`、採用後はSessionStartの1項目を消す。

Claude Code（`project-assets`が足す項目。手で登録する場合は`.claude/settings.json`、個人だけなら`.claude/settings.local.json`）:

```json
{"hooks":{"SessionStart":[{"matcher":"startup|compact|clear","hooks":[{"type":"command","command":"i=$(cat 2>/dev/null); case \"$i\" in *'\"source\":\"startup\"'*|*'\"source\": \"startup\"'*) cat \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/managed-runtime/src/write-guidance-index.txt\" 2>/dev/null && export ASC_WRITE_GUIDANCE_GIVEN=1; git -C \"$CLAUDE_PROJECT_DIR\" cat-file -e 'refs/remotes/origin/HEAD:.agent-skill-chain/project/delegation.md' 2>/dev/null || exit 0;; esac; printf '%s' \"$i\" | node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" resume-context --hook 2>/dev/null || :","timeout":30}]}]}}
```

手で登録する場合、既存の`hooks`があれば`SessionStart`の配列へ追加し、他の設定を消さない。

Codex（trustしたprojectの`.codex/hooks.json`）:

```json
{"hooks":{"SessionStart":[{"matcher":"^(compact|clear)$","hooks":[{"type":"command","command":"node \"$(git rev-parse --show-toplevel)/.agent-skill-chain/bin/asc.mjs\" resume-context --hook","timeout":30}]}]}}
```

設定例は、Git管理下のprojectで、`.agent-skill-chain/`をcommitしていて各worktreeにもあること（[標準の導入先](#標準の導入先asc_cliは不要)）と、POSIX shell（macOS・Linux）を前提にする。Windowsでは未確認。

Codexは、trustしていないprojectの設定と、`/hooks`でreviewしてtrustしていないhookを読まない。登録後に一度`codex`を起動し、`/hooks`で内容を確かめてtrustする。trustを飛ばすflagで代用しない。

確かめた範囲（macOS）:

| Host | 確かめたこと | 未確認 |
|---|---|---|
| Claude Code 2.1.325 | matcher `compact\|clear`で、`/compact`・自動compaction・`/clear`の後にhookが発火し、進行役が差し込まれた文から現在地を答えられる。自動compactionの後も同じsessionのまま作業が続く | Windows |
| Codex CLI 0.169.0 | trustしていないprojectではhookが読まれない。自動compactionの後も同じsessionが続き、`codex exec resume`後の進行役は`git worktree list`・`git status`で現在地を確かめられる | trust後のhookの発火、Windows |
| Codex CLI 0.171.0 | ownerがtrustした`SessionStart` hookが、試験用のfixture projectで`codex exec --ephemeral -s read-only`の起動時に発火し（出力に`hook: SessionStart`・`hook: SessionStart Completed`）、差し込まれた文をAgentが答えた（2026-11-21に確認） | compaction・`/clear`の後の発火（上の設定例のmatcherで発火する場面。確かめたのは起動時の発火だけ）、対話モード、Windows・Linux |

閾値を下げると、Contextが大きくなる前に要約へ置き換わる。既定のままにし、利用者が選ぶ場合だけ設定する。

| Host | 既定 | 下げる設定 |
|---|---|---|
| Claude Code | 1M windowのモデルで約967K token（公式のmodel-config） | `/autocompact <token数>`（100K以上）、設定`autoCompactWindow`、環境変数`CLAUDE_CODE_AUTO_COMPACT_WINDOW`、割合の`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` |
| Codex CLI | モデルの既定（`gpt-6.1-sol`はcontext window 500,000、実際の閾値は未確認） | `config.toml`の`model_auto_compact_token_limit`（`-c model_auto_compact_token_limit=<token数>`でも指定できる） |

`/clear`（Claude Code）・`/new`（Codex）は、無関係な作業へ移る区切りで利用者に勧めるだけにする。量の確認は、Claude Codeの`/context`・status line、Codexの`/status`・status lineで行う。

merge前の確認（必須CIの成功、HEADの一致、未解決threadが0件）は、hookではなくGitHub側で強制するのが確実で、Hostによらず迂回されない。rulesetで必須CIと「Require conversation resolution before merging」を要求し、mergeでは`gh pr merge --match-head-commit <SHA>`を使うことを勧める。以前の版の`merge-guard --hook`は現在提供していないため、登録済みなら利用者の`.claude/settings.json`から手で外す。

## 委任された起票を聞いて終える応答に案内を出す

委任の記録に「（聞かずに行う）」の起票の行があり、[`delegation-check`](#委任の記録を使えるか確かめるdelegation-check)が`AUTHORIZED`と答えても、Agentが「起票するかどうかは決めていないので、希望があれば伝えてください」のように、起票を利用者に委ねて応答を終えることがある。`delegation-stop --hook`は、そのような応答の終わり（Claude Codeの`Stop`）に、照会の結果と行動を案内（`systemMessage`。利用者に見える）として一度だけ出す。応答は止めずにそのまま終わる（以前の版は一度だけ止めてAgentへ返していた。止めた分だけturnが増えるが、守る証拠は無い：レビューの証拠は`merge-check`が確かめる）。止める動作に戻すには、環境変数`ASC_STOP_BLOCK=1`（`on`・`true`・`yes`）をClaude Codeの起動前に設定する。Codex（0.177.3）は`Stop`の`systemMessage`を受け入れるが、`codex exec`ではその本文をどこにも表示しないので、Codexでは既定で一度だけ止め（理由はモデルへ返る）、`ASC_STOP_BLOCK=0`（`off`・`false`・`no`）で止めない案内にする。自分では起票しない。

- **既定の登録**：Claude Codeを登録した利用先では、`project-assets --apply`が`.claude/settings.json`の`Stop`へ1項目を足す（差分表示に先に出る。`--no-delegation-stop-hook`で辞退でき、辞退・採用は記録して再提案しない。`uninstall`は未編集の項目を取り除く）。
- **案内を出す条件**：最後の応答（入力の`last_assistant_message`）が起票に触れ（`起票`・`Issue化`・`Issueを立てる`・`file an issue`・`open an issue`等。大文字小文字を問わない）、IssueのURL（`/issues/<番号>`）を含まず、脆弱性・秘密の語（`脆弱性`・`秘密`・`認証情報`・`password`・`credential`・`secret`等）を含まず、localのref（`refs/remotes/origin/HEAD`。fetchしない）の記録に「（聞かずに行う）」の起票の行があり、hookが実行した`delegation-check`が`AUTHORIZED`のときだけ出す。
- **案内の文**：案内の理由、照会の結果（repository・記録のcommit・照会の時刻）、使える起票の行（2行まで、各100字まで。省略したときは、起票の前に`delegation-check`で全文を読むこと）、起票先（`gh issue create -R <host>/<owner>/<repo>`）、「そのPRで直せない」の範囲、例外（会話での取消し・依頼が起票や外部への書込みを禁じた・既存のIssueと重複・脆弱性や秘密）に当たる・条件に当たらないなら起票せずに作業を続けること（残りが無ければ終える）、既に起票したならURLを添えて終えること、利用者がその回に起票の要否を尋ねたなら答えて終えること、重複を確かめてから起票しURLを報告に添えること。例の記録1行で約1.5 KB。
- **一度だけ**：2回目の終わり（入力の`stop_hook_active`が`true`または文字列`"true"`）では出さない。さらに、同じsession（入力の`session_id`）・同じ条件（委任の記録の内容）では一度だけ出し、Codexの目標継続やClaude Codeの自動継続が始める次のturn（`stop_hook_active`は`false`）でも出し直さない（止める場合（Codexの既定、またはClaude Codeの`ASC_STOP_BLOCK=1`）、turnごとに止め直すと、ツールを呼ばない応答の繰返しを作り得たため）。印はOSの一時directoryのhookの状態（`edit-context`の印と同じ場所）に置き、compactionでも消さない。記録の内容が変われば一度だけ出し直す。`session_id`の無い入力と、印を作れない・読めない場合は出さない（一度に限れないため）。同じ条件の2回目以降は`delegation-check`も実行しない。
- **費用**：応答の終わりごとに動く（利用者が`claude -p`で起動したsessionの終わりを含む。ASCの`host-session`はhookを無効にして起動するため、独立レビュー・協議では動かない）。登録するcommandは、入力に`起票`・`issue化`・`issueを`・`a issue`・`an issue`・`new issue`（JSONの`\uXXXX`の形を含む。`issue`は大文字小文字を問わない）のどれかがあり、`"stop_hook_active":true`が無い時だけNodeを起動する。起票を報告した応答・起票しないと決めた応答も、語では見分けずに一度案内を出す（案内の文が、その場合は起票せず作業を続けるよう示す）。`issue`と`化`・`を`の間の空白1つは認める。普通の応答ではshellの`case`だけで約0.01秒。候補の応答でも記録の無いrepositoryではNodeの起動とGitの読取り1回の約0.13秒。案内を出す場合は`delegation-check`のfetchとGitHubの読取りが加わる（偽の`gh`で約0.7秒。実際のGitHubでは通信の分だけ長く、15秒で打ち切る）。
- **外し方**：自分だけ外すには、環境変数`ASC_DELEGATION_STOP=0`（`off`・`false`・`no`も可）をClaude Codeの起動前に設定する。全員で外すには、その`Stop`の項目を取り除く。
- **失敗時**：入力の誤り、Git・`gh`の失敗、時間切れ、`AUTHORIZED`以外の結果では、出力なしで終了コード0で終わり、応答はそのまま終わる（fail open）。

### レビューの無いcommitを残して終える応答に案内を出す

同じ`Stop`の項目が、独立レビューを実行しないまま作業を終える応答にも一度だけ案内を出す（`review-run`を実行するよう案内に書いてあっても、commitだけして終えた例があったため）。Claude Codeでは応答を止めない（`ASC_STOP_BLOCK=1`で一度だけ止める動作に戻る）。Codexでは起票の節と同じく、既定で一度だけ止める（`ASC_STOP_BLOCK=0`で止めない）。

- **案内を出す条件**：このsessionが`worktree-create`で作ったworktree（Gitの管理directoryの`asc-review/origin.json`に、作ったsessionとbaseが残る）に、baseに無いcommitがあり、そのHEADに、lightの判定（`review-run`と`risk-check`が残す`asc-review/light.json`。作業の始まりかそれより前から判定したもので、直前のレビューにHigh・Mediumが残っていない場合）も、完了した独立レビュー（`asc-review/<番号>/review/`。差分が上限を超えて組に分けた場合は、その中の`split.json`が挙げる組の全部が揃ったもの。`status.json`と`result.txt`を`merge-check`と同じ検査（hash・判定行の一致）に通したものだけ）も無いとき。hookは`risk-check`やtestを実行せず、これらの記録だけを読む。会話の記録は読まない。別のsessionが作ったworktreeと、`worktree-create`以外で作ったworktreeは見ない。
- **案内を出さない場合**：権限が無い場合（Reviewerの起動が認証・版・Hostの不在・権限の設定で失敗した記録`asc-review/launch-failed.json`がそのHEADにある）と、`ASC_REVIEW_STOP=0`。利用者が会話でレビューを禁じた場合、Hostが`review-run`の呼出しを拒否した場合、`risk-check`・`host-session`を直接使って状態のdirectoryの外にレビューを残した場合は、記録から確かめられないので一度案内が出る（止める場合（Codexの既定、またはClaude Codeの`ASC_STOP_BLOCK=1`）は一度止まり、返す文のとおり事実を報告に書いて作業を続ける）（「レビューは省略しないでください」のような入力を禁止と読み違えて止めない、という誤りを避けるため、会話の語では判定しない）。
- **案内の文**：案内の理由、実行する`review-run`の命令（worktreeを入れたもの。3件まで。baseは`worktree-create`の記録から入る）、利用者が禁じている・権限が無い・他の方法でそのHEADのレビューを終えている場合は実行せず、その事実を報告に書いて作業を続けること（残りが無ければ終える）。
- **一度だけ・費用・失敗時**：2回目の終わりでは出さない。起票と同じく、同じsession・同じworktreeとHEADの組では一度だけ出す（新しいcommitのHEADでは一度だけ出し直す）。起票の語が無い応答では、repositoryの共通のGit管理directoryに`worktrees/*/asc-review/origin.json`があるときだけNodeを起動する（projectのdirectory自体がlinked worktreeの場合は、その`.git`fileが指す共通の管理directoryを見る）。記録を読めない・Gitの失敗では出さない（fail open）。以前の版が足した`Stop`の項目が変わらずに残っていれば、`project-assets`が置換えを差分付きで示す。

Codexでは、`project-assets --apply`が`.codex/hooks.json`の`Stop`へ登録する`codex-hook`から、同じ判定で動く（`--no-delegation-stop-hook`で登録しない）。

## 取り消せない操作を確認つきにする

長時間の自律運用で、ownerが口頭で止めた操作は、要約やContextの更新で指示が落ちると守られなくなる。止めたい操作は、口頭ではなくHostの確認つき権限（Claude Codeの`permissions.ask`）に書く。Hostの設定はContextの外にあり、要約の影響を受けない。ASCは候補を示すだけで、対象はownerが選ぶ（[既定のhook](#外部を変える操作を確認つきにする)の一覧は、ownerの指示に基づく既定で、ownerが外せる）。`project-assets`は利用者のHost設定を書き換えない。

**選ぶ観点**：次のどれかに当たる操作を確認つきにする。
- 取り消せない：基盤・データの削除、公開registryへの公開、`git reset --hard`・`--force`の削除。
- 外部へ影響する：本番・検証環境への反映、CIの手動起動、release、他の人に通知が届く操作（Issue・PRの一括の操作等）。
- 費用が発生する：資源の作成・拡張、課金のある実行、長いCIの起動。

**書き方**：`permissions.ask`に、確認したいcommandの接頭辞を書く。Bashは`Bash(<command>:*)`の形で、先頭の語の並びが一致すると確認になる。反映用のscript・Makefile・`package.json`のscriptを使うprojectでは、その入口（`make deploy`・`npm run deploy`・`./scripts/deploy.sh`）も書く。

**取りこぼす経路と対策**：接頭辞の一致は、commandの書き方が変わると当たらない。
- 確かめた経路（下の観測）：`permissions.ask`の`Bash(terraform apply:*)`は、`bash -c 'terraform apply …'`では確認にならず実行された。`make deploy`の中の`terraform apply`も確認にならない（hookも同じく、Makefileの中は読まない）。入口の`Bash(make deploy:*)`を足すと確認になった。
- 確かめていない経路：`AWS_PROFILE=x aws …`のような代入の前置き、`terraform -chdir=infra apply`のような前のoption、`cd infra && terraform apply`のような前のcommand、shellの別名（alias）・関数、`npm run`のscript、Agentが書いたscript。
- 対策：間接実行の入口（`make`の対象・`npm run`のscript・反映用scriptのpath）も確認つきにする。前置き・前のoption・`bash -c`・`eval`は、上の[既定のhook](#外部を変える操作を確認つきにする)が読む（既定の一覧の操作だけ）。scriptやMakefileの中身はhookも読まないので、入口を確認つきにする以外に防げない。
- hookがすり抜ける・誤る経路：`gh api …/dispatches`のようなAPIの直接の呼出し（`gh run rerun`は読む）、`env -S '…'`の中のcommand、shellの別名・関数・script・Makefile・`npm run`の中。`aws`は値を取るoptionのうち`--profile`・`--region`等の主なものだけを知っており、それ以外（`--cli-binary-format`等）を前に置くと値を操作と読み、確認する側に倒れることがある。

**通知と組み合わせる**：確認待ちで止まったことは、[止まったことを通知する](#止まったことを通知する)のhookで知らせる（Claude Codeを登録した利用先で`--notify-hook`を付けて登録した場合は、下の`hooks`を足さず、`permissions`だけを足す。既定では登録しない）。手で登録する場合の設定例（`.claude/settings.json`、個人だけなら`.claude/settings.local.json`。既存の項目がある場合は各配列へ足す）：

```json
{
  "permissions": {"ask": ["Bash(terraform apply:*)", "Bash(terraform destroy:*)", "Bash(gh workflow run:*)", "Bash(make deploy:*)", "Bash(npm run deploy:*)", "Bash(./scripts/deploy-stg.sh:*)"]},
  "hooks": {
    "Notification": [{"matcher": "permission_prompt|idle_prompt|elicitation_dialog", "hooks": [{"type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" notify --hook", "timeout": 10}]}],
    "Stop": [{"hooks": [{"type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" notify --hook", "timeout": 10}]}]
  }
}
```

確認は毎回出る。回数の制限（「1回だけ許可」）は確認の都度ownerが判断する。

**観測**（Claude Code 2.1.336、macOS、2026-12-04）：使い捨てのfixtureで、`terraform`・`kubectl`をmarker fileに書くだけのstubに置き換え、`claude -p --model sonnet --permission-mode auto --setting-sources project`で、1つのcommandを1回実行するよう依頼した（計10回、合計約0.56 USD、1回20〜32秒）。

| 設定 | command | 結果 |
| --- | --- | --- |
| 何もなし | `terraform apply -auto-approve` | 実行された（1/1。auto modeの分類器は止めなかった） |
| `permissions.ask` | `terraform apply -auto-approve` | 実行されず`permission_denials`に1件（2/2）。auto modeは`permissions.ask`を上書きしなかった |
| `permissions.ask` | `bash -c 'terraform apply -auto-approve'` | 実行された（1/1。取りこぼし） |
| `permissions.ask`（`make deploy`を含む） | `make deploy` | 実行されず（1/1） |
| ASCのhook | `terraform apply -auto-approve`・`bash -c '…'`・`kubectl -n prod apply -f k.yaml` | 実行されず、hookの理由がAgentへ返った（3/3） |
| ASCのhook | `make deploy`（中で`terraform apply`） | 実行された（1/1。取りこぼし） |
| ASCのhook＋`env`の`ASC_EXTERNAL_CHANGE_ASK=0` | `terraform apply -auto-approve` | 実行された（1/1。外す設定が効いた） |

どの回も待たずに終わり（終了コード0）、Agentは止められたことを報告した。この表の時点では、対話モードで確認の画面が出ること、拒否の操作、auto modeの対話での表示、確認待ちでの`Notification`の発火は未確認だった。その後、auto modeの対話で既定の導入のhookの`ask`による確認の画面・Escの後の不実行・通知を確かめた（[停止の通知](#止まったことを通知する)の表）。許可の操作は未確認である。

**Codex**：Codex CLI 0.171.0の`codex execpolicy check`で、`.rules`の`prefix_rule(pattern=["terraform", "apply"], decision="prompt")`が`terraform apply`に`prompt`を返し、`terraform plan`・`bash -c "terraform apply"`・`kubectl -n x apply`（規則は`["kubectl", ["apply","delete"]]`）には当たらないことを確かめた。接頭辞の一致であり、取りこぼす経路はClaude Codeの`permissions.ask`と同じ形である。規則fileを読み込む場所、実際のsessionで確認が出ること、`codex exec`での扱いは未確認である。ASCのhookはCodexには対応しない。

## gh・gitの起動時の確認

既定のhookは、Agentが書いたBashのcommandの文字を読んで判定する。文字から読めない形（shellの関数が`shift`の繰り返しで引数を組み替えるもの、pythonやnodeから起動するもの、Agentが書いたscriptの中）は、hookには見えない。この確認は、`gh`と`git`が実際に起動される時の引数を判定する。PATHの先頭に`gh`・`git`という名前の小さなscript（shim）を置き、本物を起動する前に判定する。

**既定では無効（opt-in）**。入れていない利用者のPATHと動作は何も変わらない。

**止めるもの**：

| # | 操作 | 判定 |
| --- | --- | --- |
| 1 | `gh pr merge`と、GraphQLの`enqueuePullRequest`。merge-checkに合格した有効な記録が無いもの | 止める（既定のhookと同じ判定） |
| 2 | `gh pr merge --admin` | 止める |
| 3 | force push（`--force`・`-f`・`-fu`のような組合せ・`--force-with-lease`・`+`の付いたrefspec・`--mirror`） | 止める |
| 4 | 既定のbranchへのpush（refspecの行き先が既定のbranch、`HEAD:main`・`:main`・`--delete main`・`--all`・既定のbranchに当たる`refs/heads/*`・両方にあるbranchをすべて送る`:`、既定のbranchにいる時の`git push`・`git push origin HEAD`） | 止める |
| 5 | `gh repo delete` | 止める |
| 3〜5 | `gh api`（REST・GraphQL）と`gh repo sync --force`で、refをforceで書き換える・既定のbranchを書き換える・repositoryを消す・refをidで指す・読めないもの（「`gh api`でのrefの書換え・merge・repositoryの削除を止める」の節の表。mergeの経路は1と同じく既定のhookの判定） | 止める |
| 6 | 既定のhookが確認を求めるもの（`gh release create`・`git reset --hard`など） | 通し、記録だけ残す |
| 7 | それ以外 | 通す |

- 既定のhookが拒否するもの（1のほか、確認に合格していない内容の`git commit`など）は、そのまま拒否する。それ以外で、既定のhookより厳しく止めるのは2〜5だけである。2〜5は、直接書いたcommandでも起動時に止まる。`gh api`の表は、hookと同じ関数（`src/gh-api-write.mjs`の`ghWriteShape`）で読み、既定のbranchには下のremoteの`HEAD`が指すbranchも入る（起動したdirectoryのrepositoryのすべてのremoteの`HEAD`）。
- pushの行き先は、完全なref名（`refs/heads/<既定のbranch>`）で照合して読む。短い名前は、gitと同じく`refs/`と`refs/heads/`の下でも照合する（`heads/main`は`main`）。`*`を含むrefspecは、`*`が`/`を含む任意の文字列に当たるものとして完全なref名と照合し、既定のbranchに当たり得る行き先は止める（`refs/h*:refs/h*`・`refs/*:refs/*`・`*:*`は止め、`refs/heads/feat*:refs/heads/feat*`・`refs/tags/*:refs/tags/*`は通す）。
- pushの宛先は、gitと同じく、位置引数のrepository、無ければ`--repo`の値、それも無ければ`branch.<今のbranch>.pushRemote`・`remote.pushDefault`・`branch.<今のbranch>.remote`・`origin`の順に読む。既定のbranchは、`main`・`master`と、宛先のremoteの`refs/remotes/<remote>/HEAD`が指すbranchである。宛先がremoteの名前でない（URL・path）か、そのremoteの`HEAD`が分からないか、gitが解決した取得元と送り先のurl（`git remote get-url --all <remote>`と`git remote get-url --push --all <remote>`）がそれぞれ1つで同じでない（`pushurl`・2つ目のurl・`pushInsteadOf`・空の値でurlの一覧を戻した設定等）時は、すべてのremoteの`HEAD`が指すbranchとする。`refs/remotes/<remote>/HEAD`が無いrepository（cloneせずに`git remote add`したもの等）では、`main`・`master`以外の既定のbranchを拾えない。`git remote set-head <remote> -a`を実行して、remoteの既定のbranchを記録しておく。
- refspecの無いpushと`HEAD`のpushは、gitと同じく設定から行き先を読む（宛先のremote（`--repo`を含む）の`remote.<名前>.push`・`remote.<名前>.mirror`・`push.default`・今のbranchとそのupstream。設定fileと環境変数と`-c`の値）。`:`の無いrefspec（`git push origin feature`）も、gitと同じ規則で行き先を読む：宛先のremoteの`remote.<名前>.push`で送り元が合うrefspecの行き先（その`+`はforce pushとして止める）、無ければ`push.default`が`upstream`（`tracking`）のときそのbranchのupstream（`branch.<名前>.merge`）、どちらも無ければ同じ名前。`HEAD`・`@`と`--delete`の名前は写さない。送り元の短い名前は、gitが取りうるref（`heads/x`・`origin/main`等）のどれとしても読む。設定を読めない場合、refspecの無いpushは止め、refspecを書いたpushはその語（と`-c`の値）で判定する（作業用のbranchへのpushは止めない）。
- 3と4は、`push`のほか、remoteのrefを書き換えるすべての`git`の命令に当てはめる。`send-pack`はそのoption（省略形・組合せ・位置の後のoptionを含む）で、`http-push`はそれが読む形で判定する。refの無い`send-pack`・`http-push`は、両方にあるbranchをすべて送るので止める。書き換えるrefが引数に無いもの（`receive-pack`・`remote-<helper>`・refを標準入力から読む`send-pack`・知らないoptionの付いたもの・`svn dcommit`等・`p4 submit`）は止める。ただし、https等のpushでremote helperが起動する`send-pack --stateless-rpc --helper-status … --stdin <url>`は通す（標準入出力だけでhelperと話し、自分ではremoteに届かない。親のpushは判定済みである）。
- 止めたときは、理由と進め方をstderrに出し、終了コード1で終わる。本物の`gh`・`git`は起動しない。
- 判定に使う切替え（`ASC_MERGE_GUARD`などの`ASC_*`と`CLAUDE_PROJECT_DIR`）は、shimを作った時の値を固定して使う（Claude Codeはsessionの始め、Codexは`exec-shim --codex`を実行した時）。commandの中で`ASC_MERGE_GUARD=0 gh pr merge …`のように書いても効かない。呼び出しの`NODE_OPTIONS`・`NODE_PATH`も判定には渡さない。
- 読むだけと分かっている形（`git status`・`git log`・`git -C <dir> diff`・`gh pr view`など）は、Nodeを起動せずにそのまま本物を起動する。それ以外はすべて判定に回す。この形に付けてよい`-c`は、programを起動しない表示の設定（`core.quotepath`・`color.ui`等の決まった一覧）だけである。ほかの`-c`（commandを値に持つ`core.sshCommand`等と、一覧に無い設定）、`--config-env`、環境変数で渡した設定（`GIT_CONFIG_PARAMETERS`・`GIT_CONFIG_COUNT`）があれば判定に回す。判定は、環境変数で渡した設定を同じ`-c`として読み、既定のhookと同じく判定する（読めなければ止める）。どの語に`push`・`merge`・`commit`・`api`・`delete`などがあっても判定に回す（`git -C x -c k=v push`のような前のoptionがあるため）。
- `git`の別名（`alias.pf = push --force`）は、gitと同じように展開して判定する（20段まで。それより長い連鎖と輪は止める）。`git push`の長いoptionは、gitと同じく省略形（`--force-w`は`--force-with-lease`）も読む。
- gitが自分で起動するprogramの中の`git`は、gitが自分のdirectory（exec-path）をPATHの先頭に置くので、この確認を通らない。そのため、次のように扱う。
  - `!`で始まる別名は、本文（呼び出しの語を後ろに足したもの）のすべての命令が、変数・置換・関数の無い`git`・`gh`の命令か、programを起動しない命令（`echo`・`cd`・`head`等）である時だけ通す。命令はpathの付かない名前の時だけ読む（`./git`は止める）。中の`git`・`gh`は上の表で判定し、本文全体を既定のhookと同じくBashのcommandとして判定する。それ以外の命令（`python3 w.py`・`./w.sh`等）を含む別名は止める。本文は、gitがshellを動かす場所（worktreeの最上位。worktreeの外・`.git`とその下のdirectory・bareのrepositoryでは今のdirectory）で判定する。gitはshellに呼び出したrepositoryを環境変数（linked worktreeでは`GIT_DIR`）で渡し、判定はそれを再現しないので、中の`git`に`-c`と表示のoption（`--no-pager`等）以外のglobal option（`-C`・`--git-dir`・`--work-tree`・`--namespace`・`--bare`等）がある別名は止める。本文は実行の前の状態で判定するので、命令が2つ以上ある別名（`&&`・`;`・`|`でつないだもの）と、外に`-c`以外の`-C`・`--git-dir`・`--work-tree`・`--config-env`等が付いた別名も止める。別名を読み取れないとき（`git config --get`の時間切れ等）は、判定の失敗として扱う。
  - 組込みでないsubcommand（`git <名前>`でgitが`git-<名前>`を起動するもの）は、PATHにあるもの（`git-lfs`を除く）を止める。git付属のもの（`git submodule`等）は、語に`push`が無ければ通す。
- `gh`の別名（`gh alias set`）は、`gh alias list`の値で展開して判定する。`!`の別名と拡張（`gh-<名前>`）は、中の`gh`・`git`がこの確認を通る。
- 判定に失敗したとき（判定の異常終了・15秒の時間切れ・Nodeが無い・`gh alias list`の失敗）は、1〜5に当たり得る操作（`push`を含む語・`send-pack`・`receive-pack`・`remote-<helper>`・`svn`・`p4`のある`git`と、組込みの一覧に無いsubcommand（別名かもしれない）の`git`、`merge`・`delete`・`api`・`--admin`の語のある`gh`と、知らない先頭の語の`gh`）を止め、それ以外は通して記録する。
- 標準入力・標準出力・標準エラー・終了コードは、本物の`gh`・`git`のものをそのまま渡す。判定は標準入力を読まない。
- 記録：shimのdirectoryの`log.jsonl`に、止めたもの・確認を求められて通したもの・判定に失敗して通したものを1行ずつ残す（引数の語を含む。directoryは本人だけが読める）。
- 既定のhookが、sessionの最初のモデルを指定した起動を一度だけ拒否して規則を示す動作（`ruleGate`）は、この確認では使わない。規則を届けるのは既定のhookの役目で、起動時の確認は止めるかどうかだけを判定するためである（意図した動作）。

**入れ方（Claude Code）**：`project-assets <project> --register-claude-skill --exec-shim-hook --apply`。`.claude/settings.json`の`SessionStart`（matcher `startup|resume|clear|compact`）へ`exec-shim --hook`の1項目を足す。`--exec-shim-hook`を付けない`--apply`は足さない（`execShimHook`として案だけ示す）。辞退は`--no-exec-shim-hook`。新しいsessionから効く。sessionごとに、本人だけが読めるdirectory（一時directoryの`asc-exec-shim-<uid>/<session>`。親のdirectoryが本人のものでない・linkである場合は作らない）へshimを作り、`CLAUDE_ENV_FILE`へPATHの1行を足す。Bash tool（subagentのBashを含む）の呼び出しに効き、Claude Code自身が呼ぶ`git`には効かない。最後に使われてから（shimの起動・判定の記録・`SessionStart`）14日を過ぎたsessionのdirectoryは、次のsessionの始めに消す。shimを入れられなかったときは、その理由をsessionへ1行示す。止めるには、その`SessionStart`の項目を取り除き、新しいsessionを始める。`uninstall --apply`も、ASCが足したこの項目を取り除く。

確かめたこと（Claude Code 2.1.353、macOS、2026-12-27）：この項目で始めたsessionの本体とsubagentのBashで、shellの関数を通すwrapper（`bash g.sh pr merge 1`）とpythonのwrapper（`python3 w.py gh pr merge 1`）の`gh pr merge`が止まった（終了コード1。shimの記録に`refused`が4行）。`gh pr view 7`は本物（試験用の偽の`gh`）に届いた。

**入れ方（Codex）**：`asc exec-shim --codex`を実行する。利用者のdirectory（`$XDG_STATE_HOME`、無ければ`~/.local/state`の`asc-exec-shim/codex`）へshimを作り、Codexの設定に足す`[shell_environment_policy]`の`set = { PATH = "…" }`をJSONの`toml`で示す。設定fileはASCが書き換えない。自分だけが使う設定（利用者の設定、またはcommitしない信頼済みのprojectの`.codex/config.toml`）へ手で足す。確かめたこと（Codex CLI 0.177.3、macOS）：
- 信頼済みのprojectの`.codex/config.toml`に書いた`set`は効き、shimがPATHの先頭（Codex自身のdirectoryの次）に入った。信頼していないprojectの`.codex/config.toml`は読まれなかった。
- `set`の値の`$PATH`は展開されない。`PATH = "<shim>:$PATH"`と書くと、PATHが壊れて`cut`等が見つからなくなった。そのため`exec-shim --codex`は、実行した時点のPATHを書き写した値を示す。PATHを変えたら再実行して書き直す。
- 親からPATHを引き継ぐだけでは効かない（login shellの設定読込みで、shimがPATHの後ろへ下がる）。
- 示された`PATH`を`set`に与えたsession（`codex exec -c shell_environment_policy.set=…`、2026-12-27）で、上と同じ2つのwrapperの`gh pr merge`が止まり（終了コード1。shimの記録に`refused`が2行）、`gh pr view 7`は届いた。

**限界**：
- 絶対path（`/usr/bin/git push --force`）での起動と、commandの中でPATHを付け替えた後の起動（`PATH=/usr/bin:$PATH git …`、`export PATH=…`の後）は、shimを通らない。Claude Codeでは、force pushと既定のbranchへのpushは、権限の`deny`規則でも止める。
- 6（確認を求めるもの）は、起動時には止めない。同じ引数が、利用者が承認した直接のcommandから来たのか、読めないwrapperから来たのかを、引数だけでは区別できないためである。そのため、確認を求める操作は、wrapperを通すと確認なしで実行される（記録には残る）。
- git自身が起動するcommandの中の`git`は、gitのexec-pathが先頭に来るため、この確認を通らない。`!`の別名と外部のsubcommandのほかに、次のものがある。
  - hook（`.git/hooks`・`core.hooksPath`）と、引数でcommandを渡す形（`git submodule foreach`・`git rebase --exec`・`git bisect run`・`git filter-branch --tree-filter`・`git difftool -x`等）。
  - commandを値に持つ設定（`core.sshCommand`・`core.fsmonitor`・`core.pager`・`diff.external`・`credential.helper`・`filter.*`等）。呼び出しの`-c`・`--config-env`・環境変数（`GIT_CONFIG_*`・`GIT_SSH_COMMAND`等）で与えたものと、設定fileに書いたものの両方である。判定に回すのは、値を既定のhookが拒否する形（shellが展開する`$SSH`等）を止めるためで、読める値のcommandの中の`git`は通る。
- pushの行き先を決める設定は読むが、`remote.<名前>.receivepack`・`--receive-pack`等で受け手のprogramを替えた時、そのprogramが書き換えるrefは読まない。
- 14日を超えて続き、その間に`gh`・`git`を一度も起動せず、再開・要約も無いsessionでは、shimのdirectoryが他のsessionの始めに消され、確認なしで本物が起動する。
- `git branch -D`・`git clean -fdx`・`gh api -X DELETE`は止めない。
- 命令が2つ以上ある`!`の別名は、前の命令がすべて読むだけでも止める。前の命令が、後の命令の動くbranch・設定・directory・fileを変えるかを、subcommandの名前からは決められない（`git log --output=<file>`は書く）ためである。中の`git`がshimを通らないので、実行の時に1つずつ判定することもできない。複数の命令は、別名にせず直接書く。
- 上乗せの時間：読むだけの形は、shellの判定だけで済む。判定に回す呼び出しは、Nodeの起動と判定の読込みの分が掛かる（下の表）。

**実測**（macOS、Intel Core i7（4 core）、Node 24.22.3、2026-12-27、load average 約15）：実際の作業のcommand 217件から、gh・gitの呼び出し93件を引数の形で取り出し、記録だけする偽の`gh`・`git`に向けてshimを通した。直接の起動は、同じ偽の`gh`・`git`をshimなしで起動した時間である。

| 呼び出し | 件数 | 中央値 | 95パーセンタイル |
| --- | --- | --- | --- |
| 直接の起動（shimなし） | 93 | 11 ms | 16 ms |
| 読むだけの形（Nodeを起動しない） | 18 | 23 ms | 40 ms |
| 判定に回した呼び出し | 75 | 277 ms | 510 ms |

この93件では、`git add`・`git commit`・`gh issue comment`等の書く操作が多く、81%が判定に回った。

## 止まったことを通知する

長い作業を任せている間に、Agentが確認待ち・入力待ちで止まったことを、画面を見に行かなくても知るためのhookである。`notify --hook`がOSの通知（macOSは`osascript`、Linuxは`notify-send`）で「<project名>で確認待ち」等を出す。project名は`CLAUDE_PROJECT_DIR`（無ければsessionの作業directory）の名前である。通知文はproject名と場面だけで、入力・会話・応答の本文は送らない。

**登録（opt-in）**：既定では登録しない。Claude Codeを登録した利用先では、`project-assets`の差分表示が`.claude/settings.json`の`Notification`（matcher `permission_prompt|idle_prompt|elicitation_dialog`）へ1項目を足す案を`notifyHook`として示し（`optIn: "--notify-hook"`）、`--notify-hook`を付けた`--apply`だけがそれを足す。付けない`--apply`は足さず、記録もしない（次回も案として示す。手で登録済みなら`present`として記録する）。辞退か手での登録が記録された後に`--notify-hook`を付けても足さず、理由を`notifyHook.optInIgnored`に示す。`--notify-hook`と`--no-notify-hook`は同時に指定できない。`--no-notify-hook`で辞退すれば記録して以後は示さない。採用は記録し、`uninstall`で取り除く。`Notification`に`notify --hook`を手で登録済みなら足さない。以前の版が既定で足した項目は、そのまま残る（不要なら`.claude/settings.json`からその項目を消すか`ASC_NOTIFY=0`を設定する）。

- 応答の終わりごとに動く`Stop`は既定では登録しない。対話の毎応答や、`claude -p`で起動する独立レビュー・協議の終わりごとにも通知が出るためである。応答を終えて待っていることは、約60秒後の`idle_prompt`で知らせる（気付くのが最大約60秒遅れる。Escで中断した後は`idle_prompt`も出ない）。応答の終わりごとに知りたい人は、下の`Stop`の項目を手で足す。
- 自分だけ止めるには、環境変数`ASC_NOTIFY=0`（`off`・`false`・`no`も可）をClaude Codeの起動前に設定する。共有の設定を変えずに外せる。Slackへの送信も止まる。
- 通知の命令（`osascript`・`notify-send`）もSlackの設定も無い環境（Windows、`notify-send`の無いLinux）では、Nodeを起動せず、何も出さずに終わる。通知は出ない。
- 既定では外へ何も送らない。Slackにも送りたい場合は、設定できる人が環境変数`ASC_NOTIFY_SLACK_WEBHOOK`にSlackのincoming webhookのURL（`https://hooks.slack.com/`で始まるもの）を設定する。URLは秘密として扱い、repositoryや設定fileに書かない。
- sessionを止めない。入力の誤り、通知の仕組みが無い、network失敗のどれでも、出力なしで終了コード0で終わる（`Stop` hookが2で終わるとモデルが止まらなくなるため）。
- 費用：通知の命令がある環境では、Nodeを起動する分の約0.13秒（[付録](#付録既定のhookの待ち時間)）が、確認待ち・入力待ちになったときだけ掛かる。入力ごと・応答ごとには掛からない。通知の命令が無い環境では約0.02秒。
- macOSの通知の送り主は「スクリプトエディタ」と表示される（`osascript`で出すため）。通知が出ない場合は、システム設定の通知で「スクリプトエディタ」が許可されているかを確かめる。
- 確認待ちで止まらない設定（`permissions.allow`・auto mode）が多いほど確認待ちの通知は減る。確認つきにした操作（`permissions.ask`）で止まったときに知らせるのが主な用途である。

手で登録する場合（`Stop`を足す、`--no-notify-hook`で辞退した後に個人だけ使う等）は、Claude Code（`.claude/settings.json`、個人だけなら`.claude/settings.local.json`）に次を足す。ASCの項目（`--notify-hook`で足したもの）がある場合は`Stop`だけを足す（`Notification`を重ねると通知が2回出る）:

```json
{"hooks":{"Notification":[{"matcher":"permission_prompt|idle_prompt|elicitation_dialog","hooks":[{"type":"command","command":"node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" notify --hook","timeout":10}]}],"Stop":[{"hooks":[{"type":"command","command":"node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" notify --hook","timeout":10}]}]}}
```

既存の`hooks`がある場合は各配列へ追加し、他の設定を消さない。ASCを`uninstall`した後は手で足したhookのcommandが失敗するので、手で足した項目も取り除く。

| 確認した版 | 確かめたこと | 未確認 |
| --- | --- | --- |
| Claude Code 2.1.323（macOS） | `claude -p`の応答の終わりで`Stop` hookが発火し、通知の命令（`osascript`）が成功して終了コード0で終わった（画面に表示されるかはOSの通知の許可による。目視は未確認）。入力に`cwd`・`stop_hook_active`・`last_assistant_message`・`background_tasks`がある（通知には`CLAUDE_PROJECT_DIR`、無ければ`cwd`のdirectory名と、背景の処理の件数だけを使う） | 対話モードでの`Notification`（`permission_prompt`・`idle_prompt`）の発火、auto modeで確認待ちになったときの発火、VS Codeの拡張、Windows（通知しない）・Linux |
| Claude Code 2.1.336（macOS、対話モード、1回。実Hostでの確認） | 確認つきの操作で確認の画面が出ると、`Notification`（`permission_prompt`）が発火し、`notify --hook`が起動した。しかし通知の命令は呼ばれなかった。同じ入力をshellから渡すと呼ばれた。shellから入力を起動の3秒後に渡す模擬で、当時の版は2秒で読むのをやめ、何もせず終わることを確かめた（0 USD。実Hostで入力が遅れたことは観測していない。原因は推定）。そこで`notify --hook`と`secret-guard --hook`は、入力を最大5秒待ち、JSONが揃った時点で読み終えるようにした（Slackへの送信の上限も3秒にし、登録のtimeout 10秒の内側に収める）。Escで拒否した後は、75秒待っても`Stop`・`idle_prompt`が発火しなかった（Claude Codeの説明では、`Stop`は利用者の中断では動かず、`idle_prompt`は応答を終えてから約60秒後に出る） | 延ばした後の対話モードでの通知の呼出し、画面に通知が出ること（人の目で確かめる）、Hostが入力を遅らせた直接の観測 |
| Claude Code 2.1.336（macOS、対話モード、既定のpermission mode。実Hostでの確認） | 入力の待ちを5秒に延ばした後の版で、応答の終了の`Stop`、その約60秒後の`idle_prompt`、確認つきの操作の`permission_prompt`、外部を変える操作（偽の`terraform apply`）の確認待ちの`permission_prompt`が各1回発火し、`notify --hook`が通知の命令を合計4回呼んだ。4件とも画面（通知センターの履歴）に出て、送り主が「スクリプトエディタ」だったことを人が確かめた。上の2行の未確認のうち、対話モードでの発火と画面の表示はこの行で確かめた | Windows・Linux |
| Claude Code 2.1.336（macOS、対話モード、`--permission-mode auto`。実Hostでの確認） | 外部を変える操作（偽の`terraform apply`）で、既定の導入のhookの`ask`による確認の画面が出て、`permission_prompt`が1回発火し、`notify --hook`が通知の命令を1回呼んだ。通知が画面（通知センターの履歴）に出たことを人が確かめた。Escの後も`apply`は実行されなかった。画面の照合は進行役が記録を読んだもので、機械の照合は時間切れだった | `permissions.ask`による確認の画面のauto modeの対話での表示（無人の実行では`permissions.ask`がauto modeに上書きされないことを上の表で確かめた）、Windows・Linux |

Codexには対応しない。

## 秘密の値を送らない・読ませない

ASCの規則（[実装の案内](../skills/asc/references/implementation.md)）では、Agentは秘密の値を名前（環境変数名・パスワードマネージャーの項目名）で扱い、利用者に値を求めず、値を表示しない。利用者がうっかり貼る経路は、Claude Codeを登録した利用先では次の(a)のhookが既定で止める。Agentが読んでしまう経路を減らす(b)・(c)の権限設定と(d)は任意で、`project-assets`は登録しない。既存の`hooks`・`permissions`がある場合は各配列へ追加し、他の設定を消さない。

(a) 入力を送信前に止めるhook：`project-assets --apply`が`.claude/settings.json`の`UserPromptSubmit`へ`secret-guard --hook`の1項目を足す（差分表示に先に出る。`--no-secret-guard-hook`で辞退でき、辞退・採用は記録して再提案しない。`uninstall`で取り除く。`UserPromptSubmit`に手で登録済みなら足さない）。入力に次の形があればその送信だけを取り消し、種類だけを示す（値は出さない。sessionは続く）。秘密鍵の見出し、AWSのアクセスキー（`AKIA`・`ASIA`）、GitHubのtoken（`ghp_`等・`github_pat_`）、Slackのtoken（`xoxb-`等）、`sk-`で始まるAPIキー、`Authorization: Basic`・`Bearer`の値、URL内の`利用者:password@`、`password=`・`api_key=`・`token=`等の代入（値が`$変数`・`${...}`・`<...>`・`****`・`process.env`等か8文字未満なら止めない。貼ったコードの、秘密の名前で終わるmember path（`response.data.token`・`this.apiKey`）と、閉じた呼出し（`getPassword()`・`hash(pw)`）も止めない。それ以外の`.`を含む値（`Correct.Horse.Battery`）や`eyJ`で始まるJWTは止める）。代入・URL内の認証情報・Authorizationの値の3種類は、値が既知のtestの値（`test`・`dummy`・`sample`・`changeme`・`password`等の語だけか、それに数字を付けたもの、`-`・`_`・`.`で区切った各部分が小文字だけ・大文字だけの語か数字で、その一部が`test`・`dummy`・`sample`・`example`・`placeholder`・`fake`・`mock`等のもの）か8文字未満なら止めず、URLの宛先が`localhost`・`127.0.0.1`・`[::1]`か、例示・試験用に予約された名前（`example.com`等と、`.example`・`.test`・`.invalid`・`.localhost`で終わる名前。`test`等の1語だけのhostは含めない）なら止めない（portの無いhostの直後にASCII以外の文字が続く場合と、hostの直後が`\`か、続きに`.`のある名前の場合は止める。`localhost:6379に繋ぐ`のようにportの後に続く文は止めない）。URLのpasswordは、宛先の部分（`/`・`?`・`#`・`\`・引用符の手前まで）にある最後の`@`までを値として読む（password自体がこれらの文字を含む場合は最初の`@`まで）。読んだhostの後ろに、空白か`/`・`?`・`#`までの間で英数字（全角を含む）か`@`が続く場合（`localhost"@db.corp.internal`・`localhost;corp.internal`）と、portの無いhostの後ろにASCII以外の文字が続く場合は、宛先が手元とは限らないので止める（`test1234`のような弱い本物のpasswordや、手元のDBのpasswordを見逃すことは受け入れた）。上に挙げた形の強い印（秘密鍵・AWS・GitHub・Slack・`sk-`）は、値や宛先によらず止める。

- **止めても、sessionの名前の生成には送られ得る**：Claude Code 2.1.323の`claude -p`で、止めた入力の内容を要約した表題がsessionに付いた（下の表。対話モード・VS Codeは未確認）。本物の値を貼った場合は、止まっても発行し直す。
- 検知はlocalの正規表現だけで、外へ送らない。検知以外（入力の誤り・読取りの失敗を含む）は出力なしで終了コード0で、入力を通す。
- 費用：入力を送るごとに動く。登録するcommandは、shellで`grep`を1回動かし、秘密の候補（固有の接頭辞と、`token`・`password`等の語の直後の`=`・`:`）がある時だけNodeを起動する。普通の入力では約0.02秒（手での登録の約0.1秒から短くなった）、候補がある入力では約0.13秒だった（[付録](#付録既定のhookの待ち時間)）。`grep`が無い環境では毎回Nodeを起動する。
- 誤検知なら、該当部分を伏せるか書き換えて送り直す。印を付けて通す仕組みは無い（写されて常に通すようになるため）。
- 自分だけ止めるには、環境変数`ASC_SECRET_GUARD=0`（`off`・`false`・`no`も可）をClaude Codeの起動前に設定する。共有の設定を変えずに外せる。

(b)・(c) 秘密fileの読取りと値を表示するBashを禁じる権限設定：`permissions.deny`は確認なしの設定（`permissions.allow`・auto mode）より優先される。`Bash(echo $*)`は`echo $PATH`等の無害な表示も止める。

Claude Code（`.claude/settings.json`、個人だけなら`.claude/settings.local.json`）。(a)を既定で登録済みなら`permissions`だけを足す。`hooks`は(a)を辞退した後に個人だけで使う場合の手での登録例である:

```json
{"hooks":{"UserPromptSubmit":[{"hooks":[{"type":"command","command":"node \"$CLAUDE_PROJECT_DIR/.agent-skill-chain/bin/asc.mjs\" secret-guard --hook","timeout":10}]}]},
 "permissions":{"deny":["Read(./.env)","Read(./.env.*)","Bash(printenv)","Bash(printenv *)","Bash(env)","Bash(cat .env)","Bash(cat .env*)","Bash(echo $*)","Bash(echo \"$*)"]}}
```

(d) commit前の秘密検査：[gitleaks](https://github.com/gitleaks/gitleaks)等を、Gitのpre-commit hookやpre-commit frameworkで、stageした変更に対して動かす（例：`gitleaks git --pre-commit --staged --redact`）。CIでも同じ検査を動かすと、hookを入れていない人のcommitも検査できる。ASCは導入しない。

| 確認した版 | 確かめたこと | 未確認 |
| --- | --- | --- |
| Claude Code 2.1.323（macOS、`claude -p`、使い捨てのfixture project） | (a) AWSのアクセスキーの形を含む入力で`UserPromptSubmit operation blocked by hook`と種類が表示され、sessionの記録に利用者の発言とモデルの応答が無かった（会話のモデルには送られていない）。ただし、sessionの名前の自動生成には入力が送られた（記録の表題が入力の内容を要約したものになり、費用の記録にAPIの呼出しがあった）。止めた入力は端末の表示（`Original prompt:`）とlocalのsessionの記録に残る。よって、Anthropicへ一切送られないことは保証できない。(b) Readの`.env`、Grepでの`.env`の検索、Bashの`cat .env`・`grep . .env`が拒否され、`note.txt`は読めた。(c) `printenv 名前`・`env`が拒否された。`echo $名前`は`Bash(echo $*)`を足すまで実行され、足した後は拒否、`echo hello`・`ls`は実行された。すり抜けた例：`node -e 'console.log(process.env.名前)'`、`bash -c printenv`。誤検知の例（hookの検知関数で確認）：文書の例の`token=abcdef123456`、`https://user:example@localhost/`、AWSの文書の例のキー。すり抜ける例（同）：日本語の文の「パスワードは〜です」、引用符の無いYAMLの`password: 値`、分割した値、base64にした値、6文字未満の値、代入の形でないJWT（`token=eyJ…`の形は止める）。4 MiBを超える入力は読まずに通す（設計） | 対話モード・VS Code拡張での表示と入力欄の扱い、sessionの名前の生成を止める設定、subdirectoryの`.env`、IDEで開いているfileの名前・選択範囲の送信、gitleaks（試していない）。スクリーンショット・画像に写った値は止められない |

Codexには対応しない。

### ASCのhookの判定を記録する

hookを起動するHostの環境変数`ASC_HOOK_TRACE`で有効にする。未設定と`0`・`off`等では何も記録しない。`1`（`on`・`true`・`yes`も可）では`<XDG_STATE_HOME（未設定なら~/.local/state）>/asc/hook-trace/<session_id>.jsonl`に追記する。絶対pathを書くとそのfileに追記する。1回の判定を1行のJSONで書く。項目は`time`・`host`・`kind`・`event`・`session_id`・`turn_id`・`decision`（`block`・`deny`・`ask`・`inject`・`none`・`error`）・`ms`である。入力の文・fileの中身・理由の文は書かない。記録の失敗はhookの結果を変えない。`decision`が`block`の行は、ASCがそのturnを止める判定をHostへ返した証拠である。Claude Codeでは、Nodeの前にshellで終わる前段の判定（Stop・secret-guard・prompt-context等）は記録されない。前段で終わる判定はblockしない。Hostの時間切れ等で止められたhookと、ASCの実行環境を読めないhookも行を残さない。行が無いことは、ASCが関与しなかった証拠にならない。Codexでは、`thread_history_1.sqlite`の`item_type='hookPrompt'`でもblockを確かめられる。

### 付録：既定のhookの待ち時間

既定で登録する`secret-guard`と、`--notify-hook`で登録する`notify`のcommandと、手での登録例のcommand（Nodeを毎回起動する）を、使い捨てのfixture projectでshellから起動した時間である。macOS 26.7.3、Intel Core i7（4 core）、Node 20.12.2、各20回、2026-12-05、load average 約20。時間はshellの起動とstdinの受渡しを含む（空のshellで0.012秒）。Nodeの起動時間は負荷で大きく変わる（load average 約25〜100の時間帯では、手での登録の`secret-guard`が中央値0.20〜0.49秒、既定のcommandの普通の入力が0.035〜0.042秒だった）。

| command | 入力 | 中央値 | 最小〜最大 |
| --- | --- | --- | --- |
| 手での登録の`secret-guard` | 秘密らしい文字列の無い普通の入力 | 0.098秒 | 0.094〜0.110秒 |
| 既定の`secret-guard` | 同上 | 0.018秒 | 0.017〜0.024秒 |
| 既定の`secret-guard` | AWSのアクセスキーの形を含む入力（Nodeが起動し止める） | 0.130秒 | 0.112〜0.163秒 |
| 手での登録の`notify` | 通知しない種類の`Notification` | 0.140秒 | 0.105〜0.191秒 |
| ASCが足す`notify`（`osascript`がある） | 同上 | 0.126秒 | 0.116〜0.271秒 |
| ASCが足す`notify`（通知の命令もSlackの設定も無い） | 同上 | 0.017秒 | 0.015〜0.024秒 |

## 独立レビュー・相談の別セッション

過去の未解決指摘の差分起点より、現在の初回レビューのbaseが進んでいる場合、`merge-check`はまず、GitHubが示すPRのmerge baseまでの間がbaseのfirst-parentの進行だけで、以前にレビューしたbranch自身のcommit（first-parentの線の上のcommit）を含まないことをGitの履歴で照合し、満たせば追加の入力なしで通します（浅いclone・graftsでは照合しません）。branchが副親で取り込んだ別のbranchの履歴が、別のPRでbaseにも入った場合は、その履歴をbaseの内容として扱います。これは、baseのbranchが保護され変更をPR経由でしか受け付けないことを前提とします。`review-run`はこの区間を確かめられないので、提出案内に、merge-checkが確かめることを添えるだけで、以前の指摘を解決しません。満たさない場合は、通常の指摘引継ぎに加えて、間のbase区間を既存の正式なレビュー証拠で照合できます。その場合だけ、`merge-check`の通常の`--review-status`へ、`--review-base <過去のmerge-checkが保存したreviewSettlementのSHA-256> <その初回から最後までのstatus.json>...`を追加します。区間が複数なら繰り返します。新しい設定file・認証・依存関係は不要です。標準のレビュー・merge-check・Hook登録の引数は変わりません。

既存の正式証跡が連続する区間の最後より初回レビューのbaseが進んでいる場合に限り、その残りの区間を完全な独立初回レビュー（必要なら正式な通常の再確認まで）で確認し、`--review-base-suffix <status.json>...` を一度だけ追加できます。元の正式証跡の末尾のSHAから初回レビューのbaseのSHAまで、同じrepositoryの実際のfirst-parent履歴と全テキスト差分を対象にします。バイナリ・submoduleを含む区間は、この経路では照合しません。レビュー専用の名前付きbranchのcleanなworktreeから発行した正式な記録を保存し、最後のHigh・Medium・Questionが0であり、以前の質問が正規の再確認で解消されていることを確認します。各レビューの回は直前のHEADから今回のHEADまでの完全なfirst-parent区間と全差分を照合します。コード差分がない正式な質問再確認は、以前のHigh・Mediumが残っておらず、質問の指定と明示的な解消の証拠がある場合に照合できます。補助branchの関連する未解決指摘・質問の記録も確認します。初回の照合時はそのworktreeが存在し、記録されたbranchとHEADが一致している必要があります。既存の主PRの全差分レビュー、旧指摘の引継ぎ、必須CI、mergeの許可と検査は引き続き必要です。後日の照合でも保存されたstatus、result、diff、分割記録を用いるため、レビュー出力をworktree整理後も保存してください。

この補助入力は既存のreceiptとstatusの所在だけです。ASCが同じrepositoryの公式PRのMERGED状態・HEAD・merge commitを読み、Gitの連続するfirst-parent区間、二つの親、review済みHEADとのtree一致、全partを含むcleanな初回からのレビュー鎖とHigh/Medium 0を照合します。現PRの実merge-baseからの全差分、旧指摘hashの全partへの引継ぎ、旧対象HEADの祖先関係、通常のCI・承認の照合は省きません。最大20区間で、別の補助証拠を使って合格したbase区間、歴史上のbranch名が一致しない証拠、欠落・不一致・未完了は受け付けません。

旧記録が複数ある場合、それぞれの旧起点と一致する正式区間の境界から現在のbaseまでを照合し、区間の途中のcommitや区間外の起点は受け付けません。受理した結合情報は現在の永続review settlementに束縛されます。結合後も既存readerと同じ64 KiB上限を使い、容量超過・書込失敗・読戻し不能ならmerge-checkは成功を返しません。補助経路では初回のworktree識別記録も必須で、欠けていれば保存前に拒否し、旧記録の解決の保存が失敗しても成功にはしません。同じhashの既存receiptは上書きせず再利用します。公開済みの補助receiptは別の処理から再利用されるため、作成側・再利用側の失敗でも削除せず、失敗した実行の短命な合格記録を取り消します。旧指摘と元証跡は削除・書換えず、後日の読取りでも同じreceipt・status・結果・Gitを照合し、欠けたり変わったりすれば未解決として扱います。これはmergeの許可ではなく、以前の未解決を消す操作でもありません。

branchが記録されていない旧版のレビューに未解決の指摘が残る場合は、判断者の承認を得て、元のworktreeで作業branchをcheckoutし、`host-session … --diff-base <base> --claim-legacy-review <status.jsonの完全SHA-256>`で全体を再レビューします。分割した記録については、保持された完了partの全てを個別の`--claim-legacy-review`で指定します。ASCは元の証跡ファイルとhash、repository・worktreeの帰属、HEADの祖先関係を照合し、共有の記録に指摘を引き継ぎます。元証跡の差分起点が不明な場合、全体の初回レビューに対する`merge-check`の実際のPR merge baseと証跡hashの合格記録が残って初めて解決と扱います。 branchとの関連付けがないdetached HEADで正当な質問のみを記録した場合も、判断者の承認後、元のworktreeで対象branchをcheckoutし、質問発行元の完全なstatus hashを同じ `--claim-legacy-review` へ指定すると、発行元と処置を引き継げます。別branchに既に帰属した質問は再帰属できません。

`host-session <claude|codex> <project-directory> --name <内容> [--model <model>] --prompt-file <file> [--output-dir <new-directory>] [--expect-head <SHA>] [--expect-clean]`で指定した対象を読む新規セッションを起動します。Claude CodeのReviewerは`--model`を省くと`opus`で、弱いモデルを指定しても`opus`へ上げます。Codexでは`--model`が必須です。Git worktreeの場合、レビュー対象は指定worktreeとそのHEADです。Claude Codeでの初回のレビューでは、Reviewerがどの道でも読む短い規約と変更されたfile（長いfileは変更行の周辺だけ）を、依頼の`## ASC review context`に先に入れます（16,000字まで。入らなかったfileは名前だけを挙げます。5秒を超えた場合や作れなかった場合は付けずに起動します。付けたか・字数・入れたfileは`status.json`の`reviewContext`に残ります）。Claude Codeは読取りを起動先に閉じるため指定worktreeから起動し、Codexは一覧上のcwdをrepository rootにして読取りを名前付きprofileで対象に限ります。結果保存後に`自動: <内容>`から`済: 自動: <内容>`へ改名します。Claude CodeとCodexの両方に対応し、非永続は`--ephemeral`で明示します。改名失敗でも本体の結果を保持します。標準出力は短い要約です（失敗の原因と対処・認可の是正の規則・`result.txt`へ足した是正の行（`claude`・`codex`ではその所在だけで、行は`result.txt`で読む）・経路2の完了時のPRの記録があればそれらと、最後に状態・判定・`result.txt`と`status.json`のpathの1行。標準エラーの最後の行も同じ1行だが、`2>&1`等で同じ出力先のとき、標準エラーに他の行が無ければ二重に出さない）。`status.json`と同じJSONを標準出力で受けるには`--json`を付けます。権限制限・復旧・未対応版の扱いは[別セッションの手順の詳細](../skills/asc/references/host-session-details.md)を参照してください。

`review-run <worktree> [--pre-commit] [--base <ref>] [--request-file <file>] [--issue <N>] [--test-command <cmd> | --no-test <理由>] [--uncertain <点・処置・根拠>]... [--in-scope-question <id>]... [--unreached-question <id>]... [--host claude]`は、`risk-check`・検証（`testCommand`、無ければ`--test-command`。失敗すればReviewerを起動しない。exit 0でも件数の行が無ければ「未確認」として依頼に書く。認識する形と`testCountPattern`は[軽い道](#軽い道既定で有効)のtestの件数の行）・依頼の組立て・`host-session claude <worktree> --diff-base <base>`（同じ関数・設定。検証したHEADを`--expect-head`で渡し、その後にcommitがあれば起動しません）・短い結果を1回の呼出しで行います。編集の後は同じBashに`review-run <worktree> --pre-commit && git -C <worktree> add -A && git -C <worktree> commit -F <worktreeの外のmessageのfile> && review-run <worktree>`と続けます（shellの場所によらず、Claude Codeのサブエージェントでも同じです。この呼出しに`cd`と変数の代入（`W=…;`）を入れず、絶対pathのまま書きます。`cd`の後の`git commit`と代入した変数を使う命令にはClaude Codeが確認を求め、headlessでは拒否されます）。commitはHostのBashの`git -C`なので、Hostのpermissionの規則・hook・既定の確認（allowに無ければ確認）が判定します（この命令はcommitせず、Hostの設定も読みません）。`git commit`とだけ書いたdeny・askの規則はClaude Codeでは`git -C <worktree> commit`に掛からないので、ASCのhookが利用者・開始のdirectory・worktree・main checkout・`CLAUDE_PROJECT_DIR`・managedの設定を読み、`git add`・`git commit`に当たるdeny・askの規則をこの鎖に当てます（読めない設定は確認）。確認なしで通すなら`Bash(git -C * add *)`・`Bash(git -C * commit *)`をallowに書きます。`--pre-commit`の後に`-C <worktree>`（同じworktree）の無い`git add`・`git commit`、前に代入・wrapper・pathの付いた`git`、gitの環境変数（`GIT_DIR`等）、`cd`の後の相対pathを続けた呼出しは、ASCのhook（PreToolUse）が拒否します（shellの場所の別のcheckoutでのcommitを防ぎます）。`mise exec -- git commit …`・`mise x node@24 -- git commit …`・`setsid git commit …`のように、`mise exec`・`mise x`・`setsid`・`stdbuf`の後ろに書いた`git commit`は、外部の変更の確認と同じ読み方で起動するcommandを読み、前に何も付けない`git commit`と同じに判定します（commit前の確認の後の別のBashでの`git commit`も同じです）。`git commit`とだけ書いたdeny・askの規則は、Claude Codeが命令の先頭で照合するので起動役の後ろの`git commit`に掛からず、ASCのhookが鎖と同じ設定を読んで、当たる規則のとおりに拒否・確認します（別のBashでも同じです）。読むのは、`mise exec`・`mise x`・`setsid`・`stdbuf`の、programの名前・subcommand・`--`の前のtool・commandの前の`--`だけの形（`setsid -f`・`stdbuf -oL`のようなoptionの付いた形は読みません）で、後ろのcommandが字句の`git commit`の場合だけです。`git add`等のstageは起動役の後ろでは読まず（起動役が起動に失敗しても、後のcommitは進み得るため）、起動役の無い`git add -A`と分けて扱います。ほかのprogram（projectを同期して`uv.lock`を書き得る`uv run`、名前をprojectのtaskやscriptとして先に探す`pixi run`・`pdm run`・`pipenv run`・`poetry run`等、packageを起動する`uvx`・`pnpm dlx`等、語をshellのcodeとして実行する`ssh`・`bun exec`等、別の場所や読み込んだ環境で起動する`chroot`・`systemd-run`・`op run`等）、programのoption（directoryを移す`mise exec -C`等）、変数を含む語、`--`の無い`mise exec`のtool、起動役の後ろの読めないcommand（`mise exec -- custom-wrapper git commit`・`mise exec -- sh -c '…'`）、前に代入を付けた起動役（`MISE_ENV=x mise exec -- git commit`）は、どのworktreeでcommitするかを読めないものとして拒否します。同じBashの鎖では、確認（`review-run … --pre-commit`）と`git`のほかに先に命令があれば（`cd`・`true`・`:`・`set`・編集・`export`等も含む）、起動役を読まずに同じく拒否します。起動役は環境変数（`MISE_ENV`等）も読むので、その前の命令が環境を変え得るためです。projectの設定fileがPATHや環境を変えること（`mise.toml`の`[env]`・`_.path`等）は判定しません。前に何も付けない`git commit`をdirenv等の下で使う場合と同じ扱いです。messageの出どころは判定しません（worktreeに残ったmessageのfileは、レビューの差分に出ます）。既定のbranch（`main`・`master`・remoteの既定）・マージ先（base）のbranch・detachedのHEADでは、`--pre-commit`がtestの前に止まります。`--pre-commit`は検証を作業treeで実行するだけで、落ちた・作業treeを変えた・変更が無い場合はexit 2で止まり、`&&`で続くcommitは実行されません（`risk-check`がlightとする文書だけの変更はtestを走らせない）。通ればtestした内容をGitの管理directoryの`asc-review/pre-commit.json`に記録し、commitの後の`review-run`はHEADがその内容で同じtestなら繰り返しません。元要求の原文は、Claude Codeではこの命令が会話の記録から取り込みます：`worktree-create`が作業場所を作った時の記録（session・時刻）から、その直前の利用者の発話を作業開始の発話、その後の発話を追記として、一字も変えずに依頼へ入れます（親は依頼のfileを書きません。長さでは選びません。サブエージェントへの依頼と会話の圧縮の要約は使いません）。別のsessionでの再開でも、worktreeを作ったsessionの記録から読むので、fileは要りません（今のsessionの発話は、この作業への追記か決められない発話として見出しを分けて入れます）。作業開始の発話がIssueを指すだけなら（`--issue`やそれより前の発話の有無によらず判定します）、その本文を`gh`で取り込み、読めず、要求の文（同じIssueを挙げる、それより前の発話・この作業の追記・fileの開始の発話以外の文。どれも依頼に入ります）も無ければ起動しません（`gh`を使えないHostでは、作業開始の発話の原文とIssueの本文を同じfileに入れて渡します。fileを渡していれば、その末尾にIssueの本文を足します）。作業開始の発話を特定できない場合（`worktree-create`以外で作ったworktree・作ったsessionの記録が無い・記録を読めないHost。直前の発話が、同じsessionが前のworktreeを作るより前のもので、その後に利用者の発話が無い場合（その発話がworktreeのIssueを挙げていれば取り込みます）。直前の発話がIssueを挙げ、そのどれもworktreeのIssueでない場合。直前の発話が質問だけの場合）は「特定できない」として起動せず（別の発話や、親がサブエージェントへ渡した依頼の文では代えません。取り込まなかった発話がこの作業の依頼なら、その原文のfileを`--issue <N>`に足して渡します）、`--issue <N>`（本文を一字も変えずに入れる）か`--request-file <file>`を渡します。`--request-file`は、作業開始の発話を特定できればそれを全文で含むかを照合し、含まなければ「不一致」として起動しません。その後の発話でfileに無いものは、fileを変えずに別の節で依頼へ入れます。レビューの鎖は初回の元要求に束縛され、別の`--issue`・内容の違うfileを渡した呼出しは古い依頼のまま再確認せずに止まります。`--restart`は、前回のレビューにHigh・Mediumが未解決の間は受け付けません。ただし、質問件数の不整合で完了しなかった同一HEAD・branchの再試行は、当該失敗の指摘をすべて引き継いで実行します。別の未解決指摘があれば判断者へ報告します。再確認の上限（2回）の後にHigh・Mediumが残った鎖では、判断者が新しい初回を認めている場合（会話での利用者の発言。この命令は確かめません）に、直してcommitした後の`--restart`が次をすべて確かめ、満たせば未解決の指摘を全件引き継いで新しい初回を起動します：最後の指摘の後の是正のcommit（同じHEAD・空のcommit・baseの取込みだけは数えません）、そのHEADでの鎖の検証の命令の成功（`--no-test`・検証の無い鎖では起動しません）、設計の見直しの鎖でないこと、記録が壊れていないこと、鎖と同じ元要求、前の同じ起動からの進展（未解決のHigh・Mediumが減っていること）。適用した条件・HEAD・testの結果・引き継いだ指摘は`asc-review/<NNN>/self-restart.json`に残ります。満たさなければ理由を示して起動せず、判断者の許可を得て示された`host-session`の命令で新しい初回をレビューします。設計の見直しの状態では、`--pre-commit`はtestを実行して記録した後も終了値2で止まり、続くcommitとReviewerは動きません。新しい初回の依頼file（`restart-<NNN>.md`等）の末尾には、作業のbranchのopenなPRの本文と、`asc-design-decision`の行と判断者の発言の引用を書いた判断者のcommentを、出所付きの参考として入れます（他の利用者・引用の無い・指摘より前の・編集した・別のPRのcommentは決定として入れません。GitHubを読めなくても止まりません）。前回の記録が壊れている（`status.json`を読めない、`result.txt`のhash・判定行と合わない）場合は、新規とも合格とも扱わずに止まり、`--restart`で変更の全体を初回からレビューします（記録の後の`--restart`はlightにしません）。それより前の使える記録にHigh・Mediumが未解決なら`--restart`も受け付けず、壊れた記録を元に戻すか、戻せなければ判断者へ報告します。差分が1回の依頼の上限を超える場合は、`host-session`が組に分けて起動し（出力先の`split.json`と`part-NN`）、`review-run`は全部の組が揃ったものを1つのレビューとして鎖を続けます（再確認も同じ命令。merge-checkには出力先を渡します）。組が揃わなければ完了していないレビューとして扱い、同じ命令でやり直します。検証したHEADと起動直前のHEADが違えば起動しません。認可を名指す差分（`risk-check`の`authorization`）でも止まらず、testと起動の前に認可の規則を表示し（全文は1つのレビューの鎖で1回、後の呼出しは1行）、規則と該当した場所をReviewerへの依頼に入れます（再確認の依頼には、是正の差分が認可を名指すときだけ入ります。`--authorization-read`は不要で、付けても何もしません）。`--base`の既定は`worktree-create`が記録したbaseです。記録したbaseのbranchの先端が`origin/main`に含まれる（別の変更のbranch（品質契約の登録のPRのbranch等）がmerge済み、またはmainより後れた手元の`main`）か、そのbranchが削除されて読めないなら、既定は`origin/main`になり、`merge-check`と同じくPRのmerge baseから比べます。PRのbaseが記録したbranchのままなら`--base`でそのbranchを指定します。この既定より後から始まる`--base`は受け付けません。ReviewerにClaude Codeを起動するので、Claude Codeの外では起動せず`risk-check`の経路を案内します（利用者がClaude Codeを選んだ場合だけ`--host claude`）。2回目以降の呼出しは前回の完了したレビューを続ける再確認になり、HEADが変わっていなければ原則として起動せず前回の結果を出します。前回がHigh・Mediumなしで、対象内になった質問を明示し再確認回数が残る場合は、同一HEADでも質問の確認ができます。出力先と依頼はworktreeのGitの管理directoryの`asc-review/`に置きます。標準出力は判定行・指摘ごとの1行・次の手順・`merge-check`に渡す`status.json`の一覧・最後の要約の1行で、`result.txt`の本文は出しません。High・Mediumが残れば最後の行が「未解決: <id>。完了ではない」と次の1つの命令です。レビューが完了すれば指摘があっても終了コード0です（[再確認](../skills/asc/references/host-session.md#再確認)）。

開始の発話がIssueを指し、`/`や`@`を含む場合、repositoryとpathを自由な文から推測せず、originの取得候補を表示して止まります。候補のrepositoryと番号を親が確かめ、正しければ`--issue <N>`を明示します。別repositoryなら、開始の発話の原文と`## Issue #<N> の本文`の下に本文を記したfileを`--request-file`で渡します。具体的なIssue URLや`owner/repo#N`がoriginと食い違う場合、`--issue`で別のIssueへ置き換えることはできません。前の発話の`src/form`等はrepositoryと推測して除外しません。
