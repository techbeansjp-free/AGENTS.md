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

依頼ファイルに元要求・対象・契約・レビュー手順を含める。`--output-dir`は省く。ASCが実行ごとに新しいdirectoryを一時領域に作る。指定する場合は実行ごとに未作成のpathにする（無い親directoryは作る。既存のdirectoryは空でも使わず`EEXIST`で止まるので、固定の`/tmp/...`を使い回さない）。出力の最後の行（stderr）に状態と`status.json`のpathが出て、完了なら`result=`（`result.txt`）、用意（`claude-subagent`）なら`request=`（`request.md`）、失敗なら`cause=`も付く。起動前に止まった場合（終了コード1）は、最後の行がその理由で、この実行の`status.json`は作られない。共有の一時領域を探して別の実行の結果を読まない。待機の上限は`--timeout-ms`で指定し、`timeout`コマンドで包まない（macOSには無い）。`--executable /absolute/host-binary`で導入済みのHostを選べる。依存の自動導入やHost設定の書換えはしない。

CLIは、Hostごとに読取りツールと読取り範囲の制限を起動設定で付ける。Claude Codeは対象worktreeを起動先にして`--restricted --tools Read,Glob,Grep`等で限り、Codexは実行ごとに生成したpermissions profileで限る。起動先・制限の仕組み、対象HEADの検査、起動前に止まる条件は[Hostごとの起動](host-session-details.md#hostごとの起動)にある。managed設定・managed hookのある環境、Bashが必要なレビュー、対象が主要checkoutそのもの、認証を設定fileに頼る環境では、起動の前にそこを読む。未commit差分もレビュー対象に含める場合は、その内容と検証対象の一致を依頼側で維持する。

Reviewerへの指示には、最初に読む規約のpathを並べる。並べるのは、レビューする差分のpath（再確認ではbase側の差分だけに出るpathも含む。対象がrepositoryの下位directoryなら、その下のpathを対象からの相対にしたもの）について`start --path`と同じproject contextが選んだ規約で、対象worktreeの中のfileだけである（Reviewerは対象worktreeの外を読めない）。project contextが読めない場合や並べるfileが無い場合は、従来どおり該当する規約を自分で探すよう指示する。

ASCのレビュー規則は、Reviewerに`review.md`を読ませず、Reviewerが使う部分だけを依頼に入れる。Gitの対象の初回のレビューでは、依頼文の直後に`## ASC review rules`として、配布パッケージの`review.md`の「[Reviewerが確かめること](review.md#reviewerが確かめること)」の箇条書きと、`implementation.md`の「テストを足すとき」の問いを入れる（対象worktreeに導入の写しが無くても届く）。その節は、Reviewerが読まない`review-and-remediation`の手順と`review-method.md`のうち、検出に効く規則（振る舞いの観点、設計の観点、根拠、指摘と報告）も持つ。指示には、規則が依頼にあり`review.md`を読まないことを書く。再確認（`--previous-review`）は新しいsessionで初回の規則を持たないため、再確認が使う項目（実体・観点・設計・根拠・指摘と報告・テストと、その問い）を同じ見出しで入れ、完了の基準とrepositoryの外での観測の項目は入れない（前回の指摘・是正の差分・範囲の指示、認可の節、結果の書式は、これまでどおり付く）。配布パッケージにその節が無い場合と、Gitで管理されていない対象では、従来どおり対象worktreeの中の`review.md`（commitした導入の`.agent-skill-chain/skills/asc/references/review.md`等。節の名前を添える）を読む規約に並べる。

Hostの版・rootと対象worktree双方のhookや外部ツール設定は起動前に確認する。必須制限を満たせない場合は未完了。表示名のためにsandboxや承認を解除しない。セッションのjsonl・index・DBを直接編集しない。Claudeのworktree別の保存場所を探したり、Codexの最新セッションを推測して改名したりせず、この実行のIDだけを使う（サブエージェントの完了処理は、Agentツールが返したIDの記録だけを読む）。

## 差分を付ける

Gitで管理された対象では、`claude`と`claude-subagent`に`--diff-base <base>`が必須である（無ければ起動前に止まる）。読取りツールだけのReviewerは`git`を実行できず、Claude Codeの`--restricted`では共有のGit metadataも読めないため、付けないと何が変わったかを確かめられない。`codex`はsandboxの中で`git`を実行できるため任意とし（ただし`merge-check --review-status`の初回のレビューには必須。差分の記録が無いと照合できず、再確認もmergeの後に止まる）、付けない場合は依頼にbase・HEADを書いてReviewerに差分を取らせる（差分の全文で依頼が大きくならない）。変更の無い協議・確認（決める前の設計相談等）では`--diff-base HEAD`を付ける。commit済みの差分は空になり、未commit・未追跡の変更があればそれだけが付く。ASCが対象worktreeで差分を作り、依頼の末尾に付ける。内容は、baseとの合流点から対象HEADまでのcommit済みの変更、未commitの変更、Gitが無視しない未追跡fileである。差分は出力先の`diff.patch`に保存し、`status.json`の`diff`にbase・合流点・HEAD・byte数・sha256、変更path全体の数とhash（`changedPaths`・`changedPathsSha256`）、この実行が含むpath（`coveredPathList`）を残す。Reviewerは結果にsha256を書き、進行役はPRの記録と照合する。

- 未追跡fileはGitが無視しなければ中身ごと依頼・`diff.patch`に入る。ASCのGitは利用者のglobal ignore（`core.excludesFile`、既定の`~/.config/git/ignore`）を使わず、対象repositoryの`.gitignore`と`.git/info/exclude`だけで判定する。`.env.local`等の秘密fileが無視されていないことは、ASCと同じ条件の`git -c core.excludesFile=/dev/null status --short --untracked-files=all`で実行前に確かめる（通常の`git status`はglobal ignoreで隠したfileを表示しない）。対象外を指すsymlinkは指す先のpathだけが入る。入れ子のrepositoryは名前だけを示す。
- ASCの`git`は、user・systemの設定とattributes、外部diff・textconvを使わない。対象repository自身の設定と`.gitattributes`は効くため、`filter`の`clean`が設定されていれば作業treeとの比較で実行されうる。信頼できないrepositoryでは、実行前に`.git/config`と`.gitattributes`を確かめる。
- binaryのfileや`-diff`属性のfileは中身が表示されない。そのpathを`diff.binary`に残し、依頼にもReviewerが直接読むよう書く。

差分が256KiBを超えると、何も付けずに起動前に止まる（一部だけの差分でレビューが通るのを防ぐ）。止まるときは全変更pathの一覧とそのhashを出力する。`--diff-path <path>`（リポジトリのtop level相対。繰り返し可）で範囲を分け、範囲ごとにレビューする。すべての範囲のレビューが揃うまで独立レビューは未完了とする。揃ったことは、各範囲の`changedPathsSha256`が同じで、`coveredPathList`を合わせると全変更pathになることで確かめ、PRに各範囲の結果とあわせて記録する。

## 再確認

指摘を是正した後の再確認は、`--diff-base`の代わりに`--previous-review <前回の出力先>`を付けて起動する（手順の順序は[重要度別の是正と再レビュー](review.md#重要度別の是正と再レビュー)）。前回を`--diff-path`で分けた場合は、各範囲の出力先を繰り返して渡す。到達が分かった質問（「対象内」）は、`--in-scope-question <id>`（繰返し可）で渡す。前回か、それより前の鎖のレビュー（`review.previous`を`status.json`のhashで照合してたどる）の質問だけを受け付け、無いid・重複は起動前に止まる。依頼はその質問を前回のMediumの指摘として解消を確かめさせ（前回より前のレビューの結果もデータとして付く）、`status.json`の`review.inScopeQuestions`に、質問を出したレビューの`status.json`のhashと番号で残す。

```sh
node /absolute/package/bin/asc-v05.mjs host-session claude /absolute/worktree \
  --name '<Issue番号> 再確認' --rename-model haiku \
  --previous-review /absolute/first-review-result \
  --prompt-file /absolute/recheck-request.txt
```

- ASCは前回の`status.json`と`result.txt`を読む。前回が完了していること、結果のhashが一致すること、前回のHEADが今のHEADの祖先であることを確かめる。満たさなければ起動前に止まる。branchを書き換えた場合は、`--previous-review`を付けずに初回のレビューをやり直す。
- 依頼には、前回の指摘（`result.txt`の全文）、前回のHEADからの是正差分、範囲の規則が自動で入る。依頼fileには元要求・対象・契約だけを書き、前回の指摘を書き写さない。
- 前回のHEADの後にbaseのmergeがあれば、差分を是正のcommitが変えたpathに絞る（baseのmergeは、競合の解消と、どちらかの側の変更を落としたpathだけを含める）。baseの変更を採らなかったpathと、mergeの後の変更（是正のcommit・未commitの変更）が触れたpathは、baseの変更を落としても前回のHEADからの差分に現れないことがあるため、base側と対象の現在のfileとの差分も依頼に入る。base以外のbranchのmergeは、それが持ち込んだpathも含める。初回に`--diff-base`が無くbaseが分からない場合は止まる。
- 前回のレビューの後に是正のcommitが無い場合（HEADが同じ）、追跡fileに未commitの変更がある場合、前回が最後の再確認でHigh・Mediumが無い場合（`--in-scope-question`を付けた場合を除く）、再確認を2回行った後、前回の結果の`## ASC questions`に挙げた質問が判定行の`question=`より多い場合は、起動せずに止まる。是正はcommitしてから再確認する。
- HEADの`.agent-skill-chain/light-path.json`が`testCommand`を宣言していれば、ASCは起動の前にworktreeの根でそれを1回実行する（初回と`--complete`では実行しない）。失敗した場合と、testが追跡fileを変えた場合は、出力先を作らず起動せずに止まり（終了1）、再確認の回数は消費しない。直してcommitし、同じコマンドで起動する。宣言を読めない・commandを起動できない場合も同じく止まる。10分を超えた場合（仮置き）と、Windowsで起動できない場合（`npm`等の`.cmd`はshellなしで起動できない）は、標準エラーに警告を出して起動する。
- 再確認の結果は`## ASC findings`の下に、前回の指摘ごとの「resolved」か「unresolved（file:line、理由）」と、新しい指摘だけを書く。判定行は、unresolvedの前回の指摘をその重要度で数え、新しい指摘を足す。
- 完了したレビューがHigh・Mediumを報告すると（初回ではLowだけの場合も。質問があれば質問だけの場合も）、ASCは`result.txt`の判定行の直前に、`ASCの是正`で始まる1行（Reviewerの文ではない）を足す。是正の規則（High・Mediumをすべて直す。同じ種類の箇所のうち到達の根拠が無いものは、認可・security・データ消失・信頼境界を除き、質問と同じに1回確かめ、届かなければ直さず記録する。Lowは既定では直さず記録し、Lowだけを直したら1回だけ再確認する。認可の差分か差分を読めない初回では、過剰な許可をLowでも直す。質問があるときだけ、質問のid、到達を1回だけ確かめること、PR本文に書く2つの記録の行と再確認に付ける`--in-scope-question <id>`、未確認の件数とidを報告の先頭に書くことを先頭に足す。[質問の処置](review.md#質問の処置)）と、次の再確認のコマンド（同じHost・モデル・依頼file・既定と違う起動option、新しい`--output-dir`。High・Mediumが残った再確認では、その回に渡した`--in-scope-question`も）をそのまま書く。初回と1回目の再確認でHigh・Mediumがあり、対象commitに`testCommand`があるときだけ、是正前にtestだけを足してcommitせずに`probe pre`、是正のcommit後に`probe post`を実行する手順も添える（回ごとにその回の出力先へ記録する。初回では、目録の`sameKind`の箇所ごとのtest（`--where`）か要求外の理由（`--not-applicable`）も求める）。`testCommand`が無い初回では、直さない同じ種類の箇所の理由だけを`probe pre <worktreeの根> --review <出力先> --not-applicable …`で記録する手順を書く（理由は次の再確認の依頼に入る）。`--diff-path`で分けた初回の範囲では、他の範囲の出力先も続けて渡すことを書く。2回目の再確認でHigh・Mediumが残れば、判断者への報告を書く。High・Mediumの無い再確認に質問があれば、1回目の後なら届いた質問を直して最後の再確認をするコマンドを、2回目の後なら判断者への報告を書く。結果の`## ASC questions`に挙げた質問が判定行より多い場合は、これらの代わりに、是正やcommitの前に同じレビューをやり直すことだけを書く。次の出力先の候補（`-recheckN`と`-recheckN-2`〜`-99`）がすべて既にある場合は、行を足さず、理由を標準エラーに出す（レビューは完了のまま）。`--prompt-file`・`--output-dir`の改行を含むpathは起動前に止まる。この行も`result.txt`のhashに入り、行のsha256を`status.json`の`review.remediationNoteSha256`に残す。次の再確認の依頼には、判定行（fenceで囲んだ場合はその開始の行）の直前にあり、記録したsha256と一致するこの1行だけを前回の指摘から除いて入れる（記録が無ければ何も除かない）。
- `--diff-base`を併せて渡すと、1行の注記を標準エラーに出して無視する（再確認の差分は前回のHEADからの是正差分）。`--diff-path`とは同時に使えない。是正差分が上限を超える場合は、再確認を分けず、`--previous-review`を付けない初回のレビューを`--diff-path`で分けてやり直す。
- 前回の結果に判定行が無い場合、前回が追跡fileの未commitの変更を含んで起動された（または作業treeの記録が無い）場合、同じ前回を2回渡した場合も、起動せずに止まる。初回のレビューも、変更をcommitしてから起動する（未commitの変更を含めたレビューは、`--previous-review`にも`merge-check --review-status`にも使えない）。

Gitの対象では、初回・再確認とも、依頼の末尾に重要度の基準と判定行の指示が付く。基準では、到達の根拠（要求の文、公開された契約、repo内の呼出し元・保存済みデータのfile:line）を示せる指摘だけがHigh・Medium・Lowになり、その入力で誤った値・例外・誤った終了コードが出る指摘はMedium以上とする。根拠を示せない入力は重要度の無い「質問」（`## ASC questions`の下に、`Q1`・`Q2`…のidで始めて書く。再確認では前回の質問を繰り返さず、新しい質問だけを書いて数える）とし、直さない。認可（表記によらず過剰な許可）、その他のsecurity（秘密の漏れ・injection・権限の昇格・信頼できない値）、破壊・データ消失、信頼境界から入る値（書き手が作れる値。差分が触る境界と、その値が届く変えた関数で。環境変数・外部の応答・他のprocessや利用者が書けるfile・共有の設定やDBを含み、そのコード自身だけが書くデータを人が手で壊した場合を除く）は、根拠なしでも、届くか分からなくても質問にせずMedium以上（確かめた範囲と分からない点を書く）。Reviewerは結果の最後の行に`ASC-REVIEW high=<n> medium=<n> low=<n> question=<n>`を書く（`question=`の無い古い形も読み、0とみなす。質問の数は再確認の起動と`probe`には使わない。`merge-check`は、鎖の各レビューの質問の数とPRの記録を照合する。[質問の処置](review.md#質問の処置)）。初回の結果には、`## ASC findings`の下に、High・Medium・Lowの指摘ごとの目録（`asc-findings`のfenced block。JSONの配列で、id・重要度・根拠・場所・反例の入力と期待・testで表せるか。二値の判定・境界・認可の指摘では両方の向きの入力の区分も。同じ種類の別の箇所とその反例は`sameKind`）を、判定行の直前に書かせる。ASCはこの目録を読まず、記録も照合もしない（使う道具がresult.txtから読む。`probe`は`sameKind`の箇所がすべてtestか理由で覆われないと指摘を閉じない）。再確認の依頼の範囲は、前回の指摘とそれが挙げた同じ種類の箇所の解消で、前回の質問は、`--in-scope-question`で渡したものを除き指摘として扱わない。再確認の依頼には、前回の出力先の`closures.json`にある要求外の理由（その回の`result.txt`のhashと一致する記録だけ）がデータとして入り、Reviewerが妥当かを判断する。`status.json`の`review`には、初回か再確認か（`kind`・`round`）、前回の`status.json`のhash（`previous`）、`result.txt`のhash（`resultSha256`）、判定（`verdict`。最後の行が判定行でなければ`null`）、質問があるときだけその数・id（`--diff-path`で範囲の一部だけを見た初回では、順が後で決まるため形`idForm`）・PRへの記録が要ること（`questions`）、`## ASC questions`に挙げた質問が判定行より多いときはその旨（`questionCount`。標準エラーにも警告）、`--in-scope-question`を渡した再確認ではその記録（`inScopeQuestions`）、起動時の作業treeの清浄さ（`worktreeClean`・`worktree`）が残る。完了時にも差分のhashと作業treeの追跡・未追跡fileの数を起動時と照合し、違えば`failed`にする（出力先を対象worktreeの中に置くと未追跡fileが増えて失敗するため、外に置く）。照合は起動時と完了時の比較だけで、レビュー中に変えて完了前に戻した変更は検出しない。レビュー中は対象worktreeを変えない。merge前に、初回から最後の再確認までの`status.json`を順に`merge-check --review-status`へ渡す（[直前確認](merge-grant.md#許可されたmergeの直前)）。`merge-check`は、各レビューの完了と判定行、`result.txt`と判定のhashの一致、各レビューが追跡fileの未commitの変更を含まないこと、初回がPRのmerge baseからの全変更を見たこと（`--diff-path`で分けた場合は全範囲）、各再確認が前のレビューを名指し、そのHEADから続くこと（再確認は2回まで）、最後のレビューでHigh・Mediumが0件、最後のレビューの後にbaseのclean merge以外のcommitが無いことを照合する。出力先はmergeまで消さない。

## 結果と失敗

`status.json`に処理状態と命名状態が、`result.txt`に応答が保存される。成功コードだけで改名成功やレビュー合格と判定せず、`status.json`の状態と本文を確認する。標準出力は短い要約で、最後の行に状態・判定（`high=<n> medium=<n> low=<n>`）・`result.txt`と`status.json`のpathが出る（標準エラーの最後の行も同じ）。その前に、失敗の原因と対処、認可の是正の規則、ASCが`result.txt`へ足した`ASCの是正`の行、経路2の`--complete`が完了したときのPRの記録（review.mdの「経路2のPRの記録」）が、あるときだけ出る。`status.json`と同じJSONを標準出力に出すには`--json`を付ける。失敗時は`status.json`の`failure`と標準出力・標準エラーに原因（`cause`）と利用者がすること（`action`）が出て、独立レビューが未完了であることと経路の所在の1行が続く（経路2へ進める原因では、その前に「経路2を使わない場合」の行も出る）ので、その対処と[経路の選び方](review.md#独立レビューの経路を選ぶ)に従う。改名だけ失敗した場合（`naming: failed`）は、結果を使い、レビューを再実行しない。結果のfileは依頼や応答を含むことがあるため、公開前に秘密情報を確認する。`--timeout-ms`は本体の待機上限（既定15分）で、`running`が残れば未完了として扱う。保存する項目、完了とみなす条件、終了コード、改名の再試行と復旧は[結果と失敗の詳細](host-session-details.md#結果と失敗の詳細)にある。

`host-session claude`が`unsupported-version`か`authentication`で失敗した場合に限り、[Claude Codeのサブエージェントで行う](host-session-details.md#claude-codeのサブエージェントで行う)を読んで使う。順序は、`host-session claude-subagent`で用意する→Agentツールで起動する→`--complete`で記録する、とし、用意の前に起動しない。再確認（`--previous-review`）が失敗した場合は、用意にも`--diff-base`でなく同じ`--previous-review`（と`--in-scope-question`）を付け、初回として用意し直さない（`failure`の`action`にそのpathが出る）。Hostの記録を残さない起動と、命名機能が使えないHostは[記録を残さないとき](host-session-details.md#記録を残さないとき)にある。
