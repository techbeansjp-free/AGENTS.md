# 別セッションの命名と結果保存

独立レビュー・設計相談を現在のHostの別セッションで実行するときは、開始名を `自動: <Issue・内容>`、正常終了後を `済: 自動: <Issue・内容>` とする。`済`は呼出しが完了した印であり、レビュー合格を意味しない。失敗・時間切れ・中断を済へ改名しない。Host内のサブエージェント機能で表示名を設定できない場合は、依頼名にこの接頭辞を使い、親の結果に実行ID・終了状態を残す。一覧の表示名が変更できたとは報告しない。協議・確認も同じで、下の`host-session`で起動する。Bashから直接起動するなら（記録の要らない試行を含む）、`claude -p`には`-n '自動: <Issue・内容>'`（記録を残さないなら`--no-session-persistence`）、`codex exec`には`--ephemeral`を付ける。Claude Codeの配布hookは、`ASC_SESSION_NAMING_DENY=1`のときだけ、これらの無い直接起動を拒否する。

## 一括実行

配布パッケージのNode CLIで起動・結果保存・完了時改名を一度に行う。実行するHostを明示し、別Hostへ自動切替えしない。位置引数は**レビュー対象のworktree**のまま指定する。新規Contextを作り、既存セッションの履歴を独立レビューへ継承しない。

独立レビューのモデルはASCが決める。Claude Codeでは`--model`を付けず、ASCが`opus`を使う（ASCが出す再確認のコマンドは、決めたモデルを`--model`でそのまま渡す）。強い系統の別名（`fable`等。Fableは利用者の明示指定がある場合だけ）は通し、弱い・判定できない`--model`と版の付いたID（古い世代でありうる）は`opus`へ上げ、`status.json`の`modelChoice`と標準エラーに注記する（`opus`より下げる手段はない）。CodexのモデルはASCが強さを判定できないため、`--model`が要る。経路2のAgentツールの`model`は経路1の`status.json`の`model`にする。Claude CodeのReviewerはprompt cacheを5分TTLで書く（子の環境だけ。利用者が`CLAUDE_CODE_PROMPT_CACHE_TTL`を設定していればその値を使う）。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude /absolute/worktree \
  --name '<Issue番号> 独立レビュー' --rename-model haiku --diff-base <base> \
  --prompt-file /absolute/review-request.txt

node /absolute/package/bin/asc-v05.mjs host-session codex /absolute/worktree \
  --name '<Issue番号> 独立レビュー' --model '<許可されたCodexモデル>' --diff-base <base> \
  --prompt-file /absolute/review-request.txt
```

`--name`には接頭辞を付けない名前を渡す。`自動: `・`済: `はCLIが付ける。先頭に付けて渡しても重複しないよう取り除き、残りが空ならエラーにする。

依頼ファイルに元要求・対象・契約・レビュー手順を含める。`--output-dir`は省く。ASCが実行ごとに新しいdirectoryを一時領域に作る。指定する場合は実行ごとに未作成のpathにする（無い親directoryは作る。既存のdirectoryは空でも使わず`EEXIST`で止まるので、固定の`/tmp/...`を使い回さない）。出力の最後の行（stderr。stdoutと同じ出力先なら、stderrに他の行が無いときはstdoutだけ）に状態と`status.json`のpathが出て、完了なら`result=`（`result.txt`）、用意（`claude-subagent`）なら`request=`（`request.md`）、失敗なら`cause=`も付く。起動前に止まった場合（終了コード1）は、最後の行がその理由で、この実行の`status.json`は作られない。共有の一時領域を探して別の実行の結果を読まない。待機の上限は`--timeout-ms`で指定し、`timeout`コマンドで包まない（macOSには無い）。`--executable /absolute/host-binary`で導入済みのHostを選べる。依存の自動導入やHost設定の書換えはしない。

CLIは、Hostごとに読取りツールと読取り範囲の制限を起動設定で付ける。Claude Codeは対象worktreeを起動先にして`--restricted --tools Read,Glob,Grep`等で限り、Codexは実行ごとに生成したpermissions profileで限る。起動先・制限の仕組み、対象HEADの検査、起動前に止まる条件は[Hostごとの起動](host-session-details.md#hostごとの起動)にある。managed設定・managed hookのある環境、Bashが必要なレビュー、対象が主要checkoutそのもの、認証を設定fileに頼る環境では、起動の前にそこを読む。未commit差分もレビュー対象に含める場合は、その内容と検証対象の一致を依頼側で維持する。

Reviewerへの指示には、最初に読む規約のpathを並べる。並べるのは、レビューする差分のpath（再確認ではbase側の差分だけに出るpathも含む。対象がrepositoryの下位directoryなら、その下のpathを対象からの相対にしたもの）について`start --path`と同じproject contextが選んだ規約で、対象worktreeの中のfileだけである（Reviewerは対象worktreeの外を読めない）。project contextが読めない場合や並べるfileが無い場合は、従来どおり該当する規約を自分で探すよう指示する。

ASCのレビュー規則は、Reviewerに`review.md`を読ませず、Reviewerが使う部分だけを依頼に入れる。Gitの対象の初回のレビューでは、依頼文の直後に`## ASC review rules`として、配布パッケージの`review.md`の「[Reviewerが確かめること](review.md#reviewerが確かめること)」の箇条書きと、`implementation.md`の「テストを足すとき」の問いを入れる（対象worktreeに導入の写しが無くても届く）。その節は、Reviewerが読まない`review-and-remediation`の手順と`review-method.md`のうち、検出に効く規則（振る舞いの観点、設計の観点、根拠、指摘と報告）も持つ。指示には、規則が依頼にあり`review.md`を読まないことを書く。再確認（`--previous-review`）は新しいsessionで初回の規則を持たないため、再確認が使う項目（実体・観点・設計・根拠・指摘と報告・テストと、その問い）を同じ見出しで入れ、完了の基準とrepositoryの外での観測の項目は入れない（前回の指摘・是正の差分・範囲の指示、認可の節、結果の書式は、これまでどおり付く）。配布パッケージにその節が無い場合と、Gitで管理されていない対象では、従来どおり対象worktreeの中の`review.md`（commitした導入の`.agent-skill-chain/skills/asc/references/review.md`等。節の名前を添える）を読む規約に並べる。

Claude Codeでの初回のレビュー（`host-session claude`、`--previous-review`なし）では、Reviewerがどの道でも読むfileを依頼に先に入れる。`## ASC review context`として、差分の直前（規則・認可の節の後）に、行番号付きで次の順に、節全体が16,000字に収まるところまで入れる。(1) 指示が読むよう並べた規約のうち4,000字以下のもの、(2) 変更されたfile（6,000字以下なら全文、それより長ければ変更行の前後20行で、それが4,000字以下のときだけ）、(3) 変更されたfileがすべて入ったときだけ、差分が定義・変更した名前を使うfile（同じ種類のfileを語で検索し、多くのfileに出る名前は除く。追跡fileが150を超えるrepositoryでは複合語・長い名前だけを検索する。6,000字以下なら全文、長ければ該当行の前後3行）と、追跡fileが150以下のrepositoryのfile一覧（導入物を除く）。同じく変更されたfileがすべて入ったときは、Reviewerが追加の読取り・検索なしに1回で判定できるように、実装者が見ている事実も入れる（判断はReviewerだけが行う。読取りの権限は変えない）。(4) 変更に関係するfile（合わせて12まで、6,000字以下の全文）：変更されたfileが引用符の中の相対path・repositoryのpathで名指す追跡file（importするmodule、読むdata）、変更されたfileをimportするtest、変更されたfileに最も近いmanifest（`package.json`等）。(5) 残りの追跡fileを、小さい順に合わせて4,000字まで全文で入れる。入らないfileが3つ以下ならfile一覧でその名前に「not given」と付け、4つ以上なら残りは1つも入れない（(2)・(3)で一部だけ入れたfileは数えず、file一覧で「only part given」と付ける）。追跡fileをすべて全文で入れたときは、この節がrepository（導入物を除く）の全体であることをfile一覧に書く（入らないfileがあるときは書かない）。(6) 名前の検索結果：(3)の検索に、全文で入った変更fileがexportする名前を足し、名前ごとに該当の`file:行`をすべて並べる（12を超える名前は件数だけ、該当なしは「no hit」）。検索したfileの種類と、他の種類は検索していないことも書く。検索しなかった名前（短い名前・上限を超えた名前）は、検索した名前が1つも無いときも「Not searched」として並べ、`search`にその数を残す。(4)・(5)のfileは、残り時間を確かめてから1つずつ読み、上限の4倍を超えるbytesのfileは読まずに省く。依頼には、全文のfileは読んだものとして扱ってよいこと、一部だけのfileは示した行以外を自分で読むこと、中身は依頼を作った時点のHEAD（差分が示す未commitの変更を含む）のものであることを書き、入らなかった規約・変更fileの名前を節の最後に並べる。変更されたfileがすべて入ったときだけ、toolを呼ぶたびに依頼の全体が送り直されることと、ここにある内容で足りる判断はここから行い、無いものだけを読む・検索することも書く。(4)〜(6)の途中で5秒を超えた場合は、そこまでに入った分で節を付ける（`extras`に残る）。差分が無い場合、対象がrepositoryの下位directoryの場合、規約も変更fileも1つも入らない場合、作るのに5秒を超えた場合と、作れなかった場合は節を付けず、これまでどおり起動する。再確認、`claude-subagent`、`codex`には付けない。付けたか（`attached`）、字数、入れたfileと入れなかったfile（理由つき）、名前の検索の件数（`search`）、repositoryの全体を入れたか（`wholeRepository`）、付けなかった理由を`status.json`の`reviewContext`に残す。Reviewerの読取りの制限、規則の節、判定の書式は変えない。

Hostの版・rootと対象worktree双方のhookや外部ツール設定は起動前に確認する。必須制限を満たせない場合は未完了。表示名のためにsandboxや承認を解除しない。セッションのjsonl・index・DBを直接編集しない。Claudeのworktree別の保存場所を探したり、Codexの最新セッションを推測して改名したりせず、この実行のIDだけを使う（サブエージェントの完了処理は、Agentツールが返したIDの記録だけを読む）。

## 差分を付ける

Gitで管理された対象では、`claude`と`claude-subagent`に`--diff-base <base>`が必須である（無ければ起動前に止まる）。読取りツールだけのReviewerは`git`を実行できず、Claude Codeの`--restricted`では共有のGit metadataも読めないため、付けないと何が変わったかを確かめられない。`codex`はsandboxの中で`git`を実行できるため任意とし（ただし`merge-check --review-status`の初回のレビューには必須。差分の記録が無いと照合できず、再確認もmergeの後に止まる）、付けない場合は依頼にbase・HEADを書いてReviewerに差分を取らせる（差分の全文で依頼が大きくならない）。変更の無い協議・確認（決める前の設計相談等）では`--diff-base HEAD`を付ける。commit済みの差分は空になり、未commit・未追跡の変更があればそれだけが付く。ASCが対象worktreeで差分を作り、依頼の末尾に付ける。内容は、baseとの合流点から対象HEADまでのcommit済みの変更、未commitの変更、Gitが無視しない未追跡fileである。差分は出力先の`diff.patch`に保存し、`status.json`の`diff`にbase・合流点・HEAD・byte数・sha256、変更path全体の数とhash（`changedPaths`・`changedPathsSha256`）、この実行が含むpath（`coveredPathList`）を残す。Reviewerは結果にsha256を書き、進行役はPRの記録と照合する。

- 未追跡fileはGitが無視しなければ中身ごと依頼・`diff.patch`に入る。ASCのGitは利用者のglobal ignore（`core.excludesFile`、既定の`~/.config/git/ignore`）を使わず、対象repositoryの`.gitignore`と`.git/info/exclude`だけで判定する。`.env.local`等の秘密fileが無視されていないことは、ASCと同じ条件の`git -c core.excludesFile=/dev/null status --short --untracked-files=all`で実行前に確かめる（通常の`git status`はglobal ignoreで隠したfileを表示しない）。対象外を指すsymlinkは指す先のpathだけが入る。入れ子のrepositoryは名前だけを示す。
- ASCの`git`は、user・systemの設定とattributes、外部diff・textconvを使わない。対象repository自身の設定と`.gitattributes`は効くため、`filter`の`clean`が設定されていれば作業treeとの比較で実行されうる。信頼できないrepositoryでは、実行前に`.git/config`と`.gitattributes`を確かめる。
- binaryのfileや`-diff`属性のfileは中身が表示されない。そのpathを`diff.binary`に残し、依頼にもReviewerが直接読むよう書く。

差分が256KiBを超えると、何も付けずに起動前に止まる（一部だけの差分でレビューが通るのを防ぐ）。止まるときは全変更pathの一覧とそのhashを出力する。`--diff-path <path>`（リポジトリのtop level相対。繰り返し可）で範囲を分け、範囲ごとにレビューする。すべての範囲のレビューが揃うまで独立レビューは未完了とする。揃ったことは、各範囲の`changedPathsSha256`が同じで、`coveredPathList`を合わせると全変更pathになることで確かめ、PRに各範囲の結果とあわせて記録する。

## 再確認

指摘を是正した後の再確認は、`--diff-base`の代わりに`--previous-review <前回の出力先>`を付けて起動する（手順の順序は[重要度別の是正と再レビュー](review.md#重要度別の是正と再レビュー)）。前回を`--diff-path`で分けた場合は、各範囲の出力先を繰り返して渡す。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude /absolute/worktree \
  --name '<Issue番号> 再確認' --rename-model haiku \
  --previous-review /absolute/first-review-result \
  --prompt-file /absolute/recheck-request.txt
```

- ASCは前回の`status.json`と`result.txt`を読む。前回が完了していること、結果のhashが一致すること、前回のHEADが今のHEADの祖先であることを確かめる。満たさなければ起動前に止まる。branchを書き換えた場合は、`--previous-review`を付けずに初回のレビューをやり直す。
- 依頼には、前回の指摘（`result.txt`の全文）、前回のHEADからの是正差分、範囲の規則が自動で入る。依頼fileには元要求・対象・契約だけを書き、前回の指摘を書き写さない。
- 前回のHEADの後にbaseのmergeがあれば、差分を是正のcommitが変えたpathに絞る（baseのmergeは、競合の解消と、どちらかの側の変更を落としたpathだけを含める）。baseの変更を採らなかったpathと、mergeの後の変更（是正のcommit・未commitの変更）が触れたpathは、baseの変更を落としても前回のHEADからの差分に現れないことがあるため、base側と対象の現在のfileとの差分も依頼に入る。base以外のbranchのmergeは、それが持ち込んだpathも含める。初回に`--diff-base`が無くbaseが分からない場合は止まる。
- 前回のレビューの後に是正のcommitが無い場合（HEADが同じ）、追跡fileに未commitの変更がある場合、前回が最後の再確認でHigh・Mediumが無い場合、再確認を2回行った後は、起動せずに止まる。是正はcommitしてから再確認する。後の2つの場合も、前回にHigh・Mediumが無く、その後のcommitがbaseのmergeだけなら、[baseの取込みの解消の確認](#baseの取込みの解消の確認)として起動する。
- HEADの`.agent-skill-chain/light-path.json`が`testCommand`を宣言していれば、ASCは起動の前にworktreeの根でそれを1回実行する（初回と`--complete`では実行しない）。失敗した場合と、testが追跡fileを変えた場合は、出力先を作らず起動せずに止まり（終了1）、再確認の回数は消費しない。直してcommitし、同じコマンドで起動する。宣言を読めない・commandを起動できない場合も同じく止まる。10分を超えた場合（仮置き）と、Windowsで起動できない場合（`npm`等の`.cmd`はshellなしで起動できない）は、標準エラーに警告を出して起動する。
- 再確認の結果は`## ASC findings`の下に、前回の指摘ごとの「resolved」か「unresolved（file:line、理由）」と、新しい指摘だけを書く。判定行は、unresolvedの前回の指摘をその重要度で数え、新しい指摘を足す。
- 完了したレビューがHigh・Mediumを報告すると（Lowだけの場合も）、ASCは`result.txt`の判定行の直前に、`ASCの是正`で始まる1行（Reviewerの文ではない）を足す。是正の規則（High・Mediumをすべて直す。初回がLowだけなら直さず記録して終え、直したならその後の再確認は必須）と、次の再確認のコマンド（同じHost・依頼file・既定と違う起動option（モデルはCodexと強い別名のときだけ`--model`で書き、Claudeの既定のopusでは省く。省いても再確認はopusで動く）、新しい`--output-dir`）をそのまま書く。初回と1回目の再確認でHigh・Mediumがあり、対象commitに`testCommand`があるときだけ、是正前にtestだけを足してcommitせずに`probe pre`、是正のcommit後に`probe post`を実行する手順も添える（回ごとにその回の出力先へ記録する。初回では、目録の`sameKind`の箇所ごとのtest（`--where`）か要求外の理由（`--not-applicable`）も求める）。`--diff-path`で分けた初回の範囲では、他の範囲の出力先も続けて渡すことを書く。2回目の再確認でHigh・Mediumが残れば、判断者への報告を書く。再確認がHigh・Mediumなし・Lowありで終われば、コマンドは書かず、残ったLowは直さずPRへ記録すること、この後のcommit（baseのclean mergeを除く）は未レビューで残り再確認はもう起動できないこと、手で解消したbaseの取込みだけは同じ`--previous-review`で[解消の確認](#baseの取込みの解消の確認)ができること、認可の過剰な許可の指摘は記録で残さず判断者へ報告することを書く（再確認の差分では認可を変えるPRか分からないため常に添える）。次の出力先の候補（`-recheckN`と`-recheckN-2`〜`-99`）がすべて既にある場合は、行を足さず、理由を標準エラーに出す（レビューは完了のまま）。`--prompt-file`・`--output-dir`の改行を含むpathは起動前に止まる。この行も`result.txt`のhashに入り、行のsha256を`status.json`の`review.remediationNoteSha256`に残す。次の再確認の依頼には、判定行（fenceで囲んだ場合はその開始の行）の直前にあり、記録したsha256と一致するこの1行だけを前回の指摘から除いて入れる（記録が無ければ何も除かない）。
- `review-run <worktree>`（`--base <ref>`の既定は`worktree-create`が記録したbase、無ければ`origin/main`。記録したbaseより後から始まる`--base`は作業の一部しか判定しないので止まる）は、`risk-check`・依頼の組立て・この起動・結果の要約を1回で行う。ReviewerにClaude Codeを起動するので、Claude Codeの中（`CLAUDECODE=1`）で使う。他のHostでは起動せずに止まり、`risk-check`（出力が今のHostの`host-session`を示す）を案内する（利用者がClaude Codeを選んだ場合だけ`--host claude`）。commitが依頼に含まれる場合は（[進め方の原則](../SKILL.md#進め方の原則)）、編集と同じBashの末尾に`cd <worktree> && review-run <worktree> --pre-commit && git add -A && git commit -m '<msg>' && review-run <worktree>`と続ける。commitはHostの`git commit`なので、Hostのpermissionの規則とhookが判定する（`git -C <worktree> commit`やCLIの中のcommitには、`git commit`と書いた規則が掛からない）。`--pre-commit`は検証を作業treeで実行するだけで、落ちれば（作業treeを変えたtest、shellの場所がこのworktreeでない場合も）exit 2で止まり、`&&`で続くcommitとレビューは実行されない（再開したworktreeでは無関係な未追跡fileを先にworktreeの外へ移す）。変更が無い場合も止まってcommitしないレビューの命令を示し、前回のレビューのHigh・Mediumが未解決でHEADも同じなら、編集が反映されていないとして止まる。最後の`review-run`は、HEADが`--pre-commit`のtestした内容なら同じtestを繰り返さない。commitを禁じられた場合はこの列を実行せず、commitしない。初回の元要求の原文は、Claude Codeではこの命令が会話の記録から取り込む（`worktree-create`の直前の利用者の発話を作業開始、その後の発話を追記として、一字も変えずに入れる。親は依頼のfileを書かない）。別のsessionで再開した場合も、worktreeを作ったsessionの記録から作業開始の発話を読むので、fileは要らない（今のsessionの発話と、同じsessionが次のworktreeを作った後の発話は、この作業への追記か決められない発話として見出しを分けて入れる。次のworktreeの開始の発話は入れない）。作業開始の発話がIssueを指すだけ（「#42を実装して」等）かは、`--issue`やそれより前の発話の有無によらず判定し、その本文を`gh`で取り込む。読めなければ、要求の文（同じIssueを挙げる、それより前の発話・この作業の追記・fileの開始の発話以外の文。どれもReviewerへの依頼に入る）が無い限り起動せずに止まる（`gh`を使えないHostでは、作業開始の発話の原文とIssueの本文を同じfileに入れて`--request-file`で渡す。fileを渡していれば、その末尾にIssueの本文を足す）。作業開始の発話を特定できない場合（`worktree-create`以外で作ったworktree・作ったsessionの記録が無い・記録を読めないHost）は起動せずに止まり、渡し方の命令（`--issue <N>`か、原文を一字も変えずに書いた`--request-file <file>`）を出力する。原文を取り込めた場合は引数を足さない（`worktree-create`の`next`は、取り込めるかを確かめて、取り込めないHostにだけこれらの引数を示す）。`--issue <N>`は本文が会話に無いIssueにだけ付ける。そのIssueを読めない（`gh`が無い・認証が無い・本文が無い）場合、原文を取り込めていれば止まらずに「Issue #N は読めなかった（理由）。会話の原文で依頼した。」を依頼と出力に書いて進み、Issueだけが元要求なら止まる（照合できていないfileとの組でも、Issueを黙って落とさずに止まる）。fileは、作業開始の発話を特定できればそれを全文で含むかを照合し、含まなければ「不一致」として止まる。その後の発話でfileに無いものは、fileを変えずに別の節で依頼に入る。鎖は初回の元要求（Issue・fileの内容・作業開始の発話）に束縛され、別の`--issue`・別のfileを渡した呼出しは古い依頼のまま再確認せずに止まる。初回の後の利用者の発話は、追記として再確認の依頼に1度だけ入る（前の依頼に入れた発話の位置を記録し、その後の発話だけを足す）。検証は命令の中で1回走り（`testCommand`、無ければ`--test-command <cmd>`、どちらも無ければ`--no-test <理由>`。risk-checkが実行したtestは繰り返さない。失敗すればReviewerを起動しない。`--test-command`は、BashならASCのguardが拒否・確認する命令、`true`等の何も検証しない命令、testの失敗が終了値に出ない形（`||`・`;`・pipe・`&`等。`&&`と出力の向け先は使える）を受け付けない。exit 0でも出力にtestの件数の行が無ければ、成功とせず「未確認」としてReviewerへ渡し、報告にもそう書く。`--no-test`は、projectにtestがある（`package.json`の`scripts.test`、Makefileの`test`、`go.mod`、追跡されたtestのfile等）場合は受け付けない。鎖の検証の方式と命令は鎖の記録に残り、再確認の前に同じ検証が走る）、その結果・risk-checkの理由・`--uncertain <点・処置・根拠>`が依頼に入る。指摘が成立しないと判断したら根拠のtestを足し、上の列の最後の`review-run`に`--uncertain`を付けて再確認のReviewerに判定させる。2回目以降の呼出しは前回の出力先を状態（worktreeのGitの管理directoryの`asc-review/`）から見つけて再確認になり、`--previous-review`を書かない。未commitの変更・認可の行を変える差分（規則を読んだら`--authorization-read`）、検証した後にHEADが変わった場合はReviewerを起動せずに止まる。差分が上限を超えて`--diff-path`で分けた初回のレビュー（`asc-review/<番号>/part-*`）は、全部の組が揃えば1つのレビューとして扱い（High・Mediumが残れば`--restart`を受け付けない。再確認は各組の`result.txt`の`host-session`の命令で行う）、揃わなければ「レビューなし」とせずに止まる。標準出力は判定行・指摘ごとの1行・次の手順の1行・pathだけで、`result.txt`の本文は出さない。High・Mediumが残れば最後の行が「未解決: <id>。完了ではない」と次の1つの命令。完了なら指摘があっても終了コード0、検証の失敗・起動後の失敗・親の対処が要る停止は2、引数の誤りやhost-sessionが起動前に止めれば1。
- `--diff-base`を併せて渡すと、1行の注記を標準エラーに出して無視する（再確認の差分は前回のHEADからの是正差分）。`--diff-path`とは同時に使えない。是正差分が上限を超える場合は、再確認を分けず、`--previous-review`を付けない初回のレビューを`--diff-path`で分けてやり直す。
- 前回の結果に判定行が無い場合、前回が追跡fileの未commitの変更を含んで起動された（または作業treeの記録が無い）場合、同じ前回を2回渡した場合も、起動せずに止まる。初回のレビューも、変更をcommitしてから起動する（未commitの変更を含めたレビューは、`--previous-review`にも`merge-check --review-status`にも使えない）。

### baseの取込みの解消の確認

High・Mediumの無いレビューの後に、baseの取込みで衝突を手で解消した場合は、再確認と同じコマンド（`--previous-review <最後のレビューの出力先>`）で、解消だけを確認する。新しい引数は無い。ASCが次の条件を機械で判定し、満たせばこの確認として起動する。

- 前回のレビューにHigh・Mediumが無い。前回は、初回、最後の再確認、2回目の再確認、この確認のどれでもよい。
- 前回のHEADの後のcommitが、baseのmergeだけである。各commitは親が2つで、1つ目の親が前回のHEADの側、2つ目の親がbase（初回の`--diff-base`）の上にある。取込みが複数回でもよい。
- 1つ目の親をたどると、前回のHEADに着く。前回のHEADがbase側（2つ目の親）からだけ入った場合は、条件を満たさない。`merge-check`も1つ目の親をたどって前回のHEADを探すためである。
- 取込みは20回までである。`merge-check`がたどるのは20回までなので、21回以上なら起動せずに止まる。`--diff-base <base>`で初回のレビューをやり直す。

この確認は是正の再確認ではないので、再確認の回数に数えない。差分は[再確認](#再確認)と同じ規則で絞る。入るのは、競合を解消したpathと、どちらかの側の変更を落としたpathである。baseの変更を採らなかったpathは、base側との差分も入る。片側だけが変え、mergeがその変更をそのまま採ったpathは入らない（clean mergeと同じ扱い）。両側が同じpathを違う内容に変えた場合は、離れた行どうしでGitが衝突なしに結合しても、そのpathは確認に入る。判定（`src/base-merge.mjs`）がpath単位で、両側の変更が同じかだけを見るためである。前回の指摘は依頼に入らない。独立したReviewer・モデル・読取り専用・`testCommand`の起動前の実行は、再確認と同じである。

- 条件を満たさない場合は、これまでの再確認の規則のまま扱う。High・Mediumの無い再確認かこの確認の後に、baseのmerge以外のcommitがあれば、起動せずに止まり、理由（どのcommitがbaseのmergeでないか）と次にすることを示す。
- clean mergeの取込みだけなら、確認するものが無いので止まる（`merge-check`がclean mergeとして受け入れる）。clean mergeとは、両側が変えたpathが無いか、あっても両側が同じ変更（内容とmode）をしたpathだけで、mergeが両側の変更をそのまま採った取込みである。Gitの衝突の有無では決まらない。取込みがclean mergeかは、起動側と`merge-check`が同じ判定（`src/base-merge.mjs`）で決めるので、起動側が止まった取込みは`merge-check`が受け入れる。それでも`merge-check`が認めない場合は、手元とGitHubで取込みの読み方が違う（手元のbaseが古い等）。baseを更新して同じコマンドを実行するか、`--diff-base <base>`で初回のレビューをやり直す。
- 解消で落としたbase側の行に認可の行があれば、通常の差分に現れなくても、認可の確認規則が依頼に付く。
- 2つ目の親がbaseの上に無いと判定された場合で、取り込んだのがbaseのcommitなら、手元のbase（初回の`--diff-base`の名前）が古い。更新して同じコマンドを実行する。
- `status.json`の`review`は、`kind`が`merge-resolution`、`round`が0になり、`resolution`に、baseのcommitと、確認したmerge commit（新しい順）が残る。`previous`は前回の`status.json`のhashを名指しする。
- この確認でHigh・Mediumが出たら、`result.txt`の「ASCの是正」の行のとおり、初回の後と同じく是正して再確認する（再確認は2回まで。残れば判断者へ報告する）。High・Mediumが無ければ（Lowは直さずPRへ記録する）、その後に起動できるのは、次のbaseの取込みの確認だけである。
- `merge-check --review-status`には、初回からこの確認（と、その後の再確認）までの`status.json`を順に渡す。`merge-check`は、この確認の前のレビューにHigh・Mediumが無いこと、差分が前回のHEADから始まること、前回のHEADからこの確認のHEADまでのcommitがGitHubの上でbaseのmergeだけであること、それが`resolution`の記録と一致することを照合する。

Gitの対象では、初回・再確認とも、依頼の末尾に重要度の基準と判定行の指示が付く。基準には、具体的な入力で誤った値・例外・誤った終了コードが出る指摘はMedium以上、という下限を含む。Reviewerは結果の最後の行に`ASC-REVIEW high=<n> medium=<n> low=<n>`を書く。初回の結果には、`## ASC findings`の下に、判定行が数える指摘ごとの目録（`asc-findings`のfenced block。JSONの配列で、id・重要度・根拠・場所・反例の入力と期待・testで表せるか。二値の判定・境界・認可の指摘では両方の向きの入力の区分も。同じ種類の別の箇所とその反例は`sameKind`）を、判定行の直前に書かせる。ASCはこの目録を読まず、記録も照合もしない（使う道具がresult.txtから読む。`probe`は`sameKind`の箇所がすべてtestか理由で覆われないと指摘を閉じない）。再確認の依頼には、前回の出力先の`closures.json`にある要求外の理由（その回の`result.txt`のhashと一致する記録だけ）がデータとして入り、Reviewerが妥当かを判断する。`status.json`の`review`には、初回か再確認か（`kind`・`round`）、前回の`status.json`のhash（`previous`）、`result.txt`のhash（`resultSha256`）、判定（`verdict`。最後の行が判定行でなければ`null`）、起動時の作業treeの清浄さ（`worktreeClean`・`worktree`）が残る。完了時にも差分のhashと作業treeの追跡・未追跡fileの数を起動時と照合し、違えば`failed`にする（出力先を対象worktreeの中に置くと未追跡fileが増えて失敗するため、外に置く）。照合は起動時と完了時の比較だけで、レビュー中に変えて完了前に戻した変更は検出しない。レビュー中は対象worktreeを変えない。merge前に、初回から最後の再確認までの`status.json`を順に`merge-check --review-status`へ渡す（[直前確認](merge-grant.md#許可されたmergeの直前)）。`merge-check`は、各レビューの完了と判定行、`result.txt`と判定のhashの一致、各レビューが追跡fileの未commitの変更を含まないこと、初回がPRのmerge baseからの全変更を見たこと（`--diff-path`で分けた場合は全範囲）、各再確認が前のレビューを名指し、そのHEADから続くこと（再確認は2回まで）、最後のレビューでHigh・Mediumが0件、最後のレビューの後にbaseのclean merge以外のcommitが無いことを照合する。出力先はmergeまで消さない。

## 結果と失敗

`status.json`に処理状態と命名状態が、`result.txt`に応答が保存される。成功コードだけで改名成功やレビュー合格と判定せず、`status.json`の状態と本文を確認する。標準出力は短い要約で、最後の行に状態・判定（`high=<n> medium=<n> low=<n>`）・`result.txt`と`status.json`のpathが出る（標準エラーの最後の行も同じ。ただし標準出力と標準エラーが同じ出力先（`2>&1`等）で、標準エラーに他の行が無いときは二重に出さない）。その前に、失敗の原因と対処、認可の是正の規則、ASCが`result.txt`へ足した`ASCの是正`の行（`claude`・`codex`ではその行の所在だけ。親は`result.txt`で読む。`claude-subagent --complete`では行そのもの）、経路2の`--complete`が完了したときのPRの記録（review.mdの「経路2のPRの記録」）が、あるときだけ出る。`status.json`と同じJSONを標準出力に出すには`--json`を付ける。失敗時は`status.json`の`failure`と標準出力・標準エラーに原因（`cause`）と利用者がすること（`action`）が出て、独立レビューが未完了であることと経路の所在の1行が続く（経路2へ進める原因では、その前に「経路2を使わない場合」の行も出る）ので、その対処と[経路の選び方](review.md#独立レビューの経路を選ぶ)に従う。改名だけ失敗した場合（`naming: failed`）は、結果を使い、レビューを再実行しない。結果のfileは依頼や応答を含むことがあるため、公開前に秘密情報を確認する。`--timeout-ms`は本体の待機上限（既定15分）で、`running`が残れば未完了として扱う。保存する項目、完了とみなす条件、終了コード、改名の再試行と復旧は[結果と失敗の詳細](host-session-details.md#結果と失敗の詳細)にある。

`host-session claude`が`unsupported-version`か`authentication`で失敗した場合に限り、[Claude Codeのサブエージェントで行う](host-session-details.md#claude-codeのサブエージェントで行う)を読んで使う。順序は、`host-session claude-subagent`で用意する→Agentツールで起動する→`--complete`で記録する、とし、用意の前に起動しない。再確認（`--previous-review`）が失敗した場合は、用意にも`--diff-base`でなく同じ`--previous-review`を付け、初回として用意し直さない（`failure`の`action`にそのpathが出る）。Hostの記録を残さない起動と、命名機能が使えないHostは[記録を残さないとき](host-session-details.md#記録を残さないとき)にある。
