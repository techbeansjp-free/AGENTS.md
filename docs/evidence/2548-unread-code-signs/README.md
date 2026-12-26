<!-- evidence-summary: 読み切れないcodeの確認を外部の兆候がある時だけにした変更で、期待を変えたcommandの一覧と、このrepositoryのscriptの判定の測定 -->
# #2548 読み切れないcodeの確認を外部の兆候がある時だけにした変更：期待を変えたcommandの一覧

## 求め

Issue #2548の完了の基準「既存のtestの期待を、方針に合わせて直す（緩めたものを一覧にする）」の記録。判断者の判断は「外部の兆候がある時だけ確認」。

## 作り方

1. 変更前（PR #2542のmerge後のmain、`1c9a38f59`）の`src/external-change-guard.mjs`の`externalChangeDecision`に、呼ばれたcommand・cwd・結果を書く行を一時的に足し、`node --test test/test_external_change_guard.mjs`を流した（88件成功、11354回の判定、重複を除いて11042件）。
2. 同じcommandとcwdを、この変更後の`externalChangeDecision`で判定し、変更前に確認・変更後に通すもの（緩めたもの）と、その逆（強めたもの）を数えた。
3. testが作って消した一時directoryをcwdにする`git reset --hard`の判定（作業場所がもう無いため結果が変わるもの）は、比べる対象から除いた。

## 結果

- 緩めたもの：310件（下の一覧。変更前の確認の理由ごと）。どれも、読み切れないcodeで、commandにもそこから読める内容にも外部の兆候が無いもの。前の版では341件だった。判断者の設計（2026-12-26）のH3で、うち31件を確認に戻した（末尾の節）。新たに緩めたものは無い。
- 強めたもの：1件（再設計の後も同じ。`git pull && ./scripts/build.sh`。作業treeを変えるgitの後に実行するscriptは中身が分からないため確認にした。独立レビューの指摘M1）。
- このほか、test用の一時directoryに置いたfileで確かめた強めたもの：字句のpathで実行するscript file（`bash deploy.sh`・`./deploy`等の中の一覧の操作、`python3 s.py`等のinterpreterのscriptでprocessを起動する呼出しの字句の引数にある一覧の操作）、shellへcodeとして渡すfile（`cat f | sh`・`bash <(cat f)`・`sh -c "$(cat f)"`・`eval "$(cat f)"`。`bash f`と同じ判定。判断の問い2）、読み切れないcodeのあるcommandがdataとして名指す手元のfileの一覧の兆候（`node -e "$(cat x.js)"`等）、先に書庫の展開・directoryへのcopyがあるscriptの実行。`test/test_external_change_guard.mjs`の`#2548 (A1)`・`#2548 (decision 1)`・`#2548 (decision 2)`のtestにある。
- 判断の問い1・2（PR #2555、Issue #2548の2026-12-26のcomment）に合わせて変えたtestの期待：`python3 fetch.py`・`python3 net.py`（diskのscriptの中のnetworkの呼出し）を通すようにした（mainと同じ。diskのinterpreterのscriptは、processを起動する呼出しの字句の引数だけで判定するため）。`cat netonly.sh | sh`（中身がnetworkからの取得だけ）・`cat big.sh | sh`（256KiBを超えるshellのscript）を確認にした（`bash netonly.sh`・`bash big.sh`と同じ。mainでも確認）。
- 新しい初回レビュー（`asc-review/004`）のM1・M2の是正：dataとして読むと分かっているcommandのoperand（`sed -i "s/$A/b/" INSTALL.md`等）だけを一覧の兆候で調べ、それ以外の名指す手元のfile（`tr -d '\r' < f | bash`・`sh -c "$(<f)"`・`awk '{system($0)}' f`・`xargs -a f sh -c`・`while read l; do eval "$l"; done < f`・`cp f run.sh && bash run.sh`等）は`bash f`と同じにcodeとして読む。fileの場所が分からないとき（`cd "$D"`の後、`HOME`の無い`~/`）は確認にする。どれもmainでは確認だった形で、mainより緩めたものは無い。`test/test_external_change_guard.mjs`の`#2548 (review 004)`のtestにある。
- 再確認（`asc-review/005`）のM3・M4・L1の是正（判断者の決定「読む場所ごとに分ける」）：名指す手元のfileの読み方を、command全体で1つに決めるのをやめ、名指す場所ごとに決める。dataとして読むのは、どの場所もdataとして読むfileだけで、1か所でもshell・programへcodeとして渡す場所があればcodeとして読む（`test -f f && tr -d '\r' < f | bash`・`[ -f f ] && sed 's/x/y/' f | sh`・`chmod +x f && sh -c "$(<f)"`・`ls f && awk '{system($0)}' f`が確認になる。是正の前は通っていた。mainでも確認）。interpreterへcodeとして渡すfile（`node -e "$(cat f)"`・`node -e "$(head -n 50 f)"`・`cat f | node`・`python3 -c "$(cat a.py; cat b.py)"`等）は`node f`と同じに判定する（是正の前とmainでは、中のnetworkの呼出しで確認になっていた。判断者の決定で緩めたもの）。fileの場所が分からないときに確認にするのは、codeとして渡すfileだけにした（`cd "$D" && sed -i "s/$A/b/" f.txt`を通す。是正の前とmainでは確認。判断者の決定で緩めたもの）。強めたものとして、後でcodeになり得る代入の置換（`V=$(head -1 INSTALL.md); sed -i "s/$A/$V/" INSTALL.md`）は、名指すfileをcodeとして読む（中にnetworkの語があれば確認。是正の前は通していた。mainでは確認）。置換の後ろに別の文字がある形（`node -e "$(cat f) x"`）と中身を変えて出すcommandの置換（`node -e "$(tr a b < f)"`）は、shellのscriptとして読む（確認が多い側）。`#2548 (review 005)`のtestにある。是正の後のHEADで、上の366個のscriptの判定は0件が確認（是正の前と同じ）、この文書の一覧の341件は確認がH3の31件だけ（是正の前と同じ）だった。
- 上の11042件の比較そのものは、判断の問い1・2とレビュー004の是正の後に測り直していない（記録したcommandの一覧が手元に無いため）。代わりに、この文書の一覧に書いた341件（緩めた310件とH3で戻した31件。cwdは`/r/repo`）を是正後のHEADで判定し直した。確認になるのはH3の31件だけで、是正の前（`73d3558dd`）と同じだった。一覧の中の`…`で切った行は、元のcommandと違う文字列で判定している。
- 記録した11042件のcwd（`/r/repo`等）は実在しないため、この比較ではdiskのscript fileを1つも読んでいない。そこで、このrepositoryのworktreeをcwdにして、`bin`・`src`・`test`・`scripts`の追跡fileのうち`.mjs`・`.js`・`.cjs`・`.sh`の366個（前の版の332個から、mainの取込み等で増えた。`.sh`は0個）を`node <file>`（`.sh`は`bash <file>`）で実行するcommandを判定した（2026-12-26、HEADは提出のcommit）。mainでは0件、この変更では0件が確認になる。前の版（判断の問い1の前、`ab5b0cbb2`にmainを取り込んだもの）では172件（help文・message・testの中のcommandの文字列の語で158件等。256KiBを超えて読み切れない`test/test_merge_check.mjs`・`test/test_host_session.mjs`の2件を含む）だった。processを起動する呼出しの字句の引数で一覧の操作を起動するscriptは、この366個には無い（`scripts/release.mjs`はGitHubのAPIを`fetch`で呼び、一覧のprogramを起動しない）。文字列・commentの中に書いた呼出し（`test/test_*.mjs`のcommandの例、`src/external-change-guard.mjs`のcomment）と、自前の関数（testの`run(…)`・`call(…)`）は呼出しとして読まない。
- `test/test_started_command_gate.mjs`では、`$'\x'erraform apply`と`$'\z'ls -la`（どの読み方でも一覧のprogramにならない名前）を通すように変えた。

- 利用者の要望（Issue #2560）と判断者の決定（2026-12-26「拒否して案内する」）により、兆候の無い読み切れないcommandは、通すのではなく拒否（`deny`）し、読み切れなかった箇所・外部を変えると判定したのではないこと・通る書き方をAgentへ返すようにした。下の一覧の341件を同じ方法（cwdは`/r/repo`）で判定し直すと、拒否306件・確認31件（H3で戻したもの。変わらない）・通す4件だった。通す4件のうち3件は、一覧の書き方でbackquoteを`ˋ`に置き換えたもの（`eval "ˋcat xˋ"`等）で、実際のbackquoteで書いた同じ3件は拒否になる（`$(cat x)`で書いた形と同じ）。残る1件の`perl -e 'system("git push origin x")'`は、codeを読み切れて一覧の操作が無い（`git push`は一覧に無い）ので通す。つまり、一覧の緩めたもののうち読み切れないものは、すべて確認か拒否になり、黙って通るものは無い。手元のfileの中身をそのまま渡すだけの形（`cat ok.sh | sh`等）は、そのfileを読み切れれば`bash ok.sh`と同じに判定して通す。このrepositoryのscript 366個を`bash`・`node`で実行するcommandは、変更後も確認・拒否とも0件だった。

## #2565 場所の決まらないscriptと、読む上限を超えたfile

PR #2555に既知として残した2点を直した（依頼者の言葉「問題は全て直したほうがいいのでは？対象外としないほうがいいように思うが？」）。

- 場所の決まらないscript（字句でない`cd "$D"`・`cd -`・無いdirectoryへの`cd`の後の相対path、hookへの入力に`cwd`が無いときの相対path、hookの環境に`HOME`が無いときの`~/`）を実行する形は、PR #2555の後のmain（`ef25c6deb`）では読まずに通していた。`bash`・`sh ./`・`./x`・`source`・`.`・`python3`・`node`のどれで実行しても、読み切れないcodeとして扱う。兆候が無ければ拒否し（理由は「実行するscript fileの場所が決まらない」と、字句のpathで書く案内）、兆候があれば確認にする（`cd "$D" && bash ok.sh && gh release create v1`）。前に読める形（`bash d/bad.sh; cd "$D" && bash ok.sh`）の兆候は、今までどおり先に調べる。
- CodeRabbitの指摘で、`env -C`・`sudo -D`の後ろで実行するscriptを、wrapperの移動先で解くようにした。前はshellの場所で解いていたので、`env -C /w bash deploy.sh`は`/w/deploy.sh`ではなくcwdの`deploy.sh`を読み、そこに無ければ通していた（mainでも同じ）。今は`/w/deploy.sh`の一覧の操作で確認になる。`bash < f`のredirectと、`cat f`で渡すfileは、shellが開くので、shellの場所で解く（今までどおり）。
- `find … -exec`・`xargs -I{}`・`fd -x`が実行するscriptは、引数を入力が埋めても、shellの場所で読む（`find . -exec bash ok.sh {} \;`は通す。中に一覧の操作があれば確認）。場所が決まらないのは、`-execdir`・`-okdir`、`fd --base-directory`、入力が埋めるwrapperのdirectory（`xargs -I% env -C % bash ok.sh`）だけである（レビュー002のM1）。
- 名指すfileの読む上限（file 256個・合計64MiB、codeとして読むfileはscriptと合わせて8個、語1024個、directory 8個）：mainでも、上限を超えた後のfileを読まずに通す形は見つからなかった。読み切れないcodeのあるcommandで上限を超えると、`名指す手元のfileを読み切れない`として拒否していた（次の形で確かめた：`eval "$X"; cat f1 … f300`・`cat ok.sh | sh; wc -c huge.txt`（70MB）・`node -e "$(cat ok.js)" f1 … f300`・`cat s1.sh … s9.sh | sh`・9個の字句の`cd`の後の`eval "$X"`等）。読み切れるcode（`bash ok.sh f1 … f300`）は、名指すfileを引数として通す（mainと同じ）。直したのは理由の文で、上限を超えたときは「名指すfileが読む上限（256個・合わせて64MiB・codeとして読むfile 8個・語1024個・directory 8個）を超え、その後のfileを読まない」と書き、案内に「上限を超えるなら命令を分けて別のBashで実行する」を足した。上限の後のfileの兆候は読めないので、そのfileに一覧の操作があっても確認ではなく拒否になる（command自身に兆候があれば確認）。
- `v05/USAGE.md`の「`npm --prefix publish install`は確認になる」は、実装（mainも）では通す（npmの`--prefix`は値を取ると分かっているoptionで、次の語を値として読む）。文書を実装に合わせ、確認になる例を`pnpm --filter publish build`・`yarn --cwd publish build`（どちらも実装で確認になることを確かめた）にした。

測定（2026-12-26、HEADは提出のcommit。mise Node 24）：

- `test/test_external_change_guard.mjs`を、mainの判定と変更後の判定を同じ呼出しで両方行う一時のwrapperで流し、全11882回（重複を除く前）の判定を比べた（レビュー002の是正の後）。違ったのは重複を除いて27件で、どれも場所の決まらないscriptの実行か、wrapperの移動先で解いたscriptである。通す→拒否25件（`cd "$D" && bash ok.sh`・`cd - && ./deploy`・`cd missing && ./install.sh`・`source ~/.zshrc`（`HOME`の無い環境）・`cwd`の無い入力の`bash ok.sh`・`find . -execdir bash ok.sh {} \;`・`ls | xargs -I% env -C % bash ok.sh`等）、通す→確認2件（`cd "$D" && bash ok.sh; terraform plan`は一覧のprogramの名前が兆候になる。`cd "$D" && env -C <dir> bash deploy.sh`は移動先の`deploy.sh`の一覧の操作）。確認・拒否→通すは0件。ただし、wrapperの移動先で解くようにしたので、`env -C /w bash deploy.sh`は、cwdの`deploy.sh`ではなく`/w/deploy.sh`で判定する（cwdの`deploy.sh`にだけ一覧の操作があるとき、mainは確認、変更後は`/w/deploy.sh`の中身で決まる。正しい場所のfileで判定するための変更）。上限の試験のcommandは、mainでも変更後でも拒否か確認で、判定は変わらない（理由の文だけが変わる）。
- 変えたtestの期待（通す→拒否）：`source ~/.zshrc`（`HOME`の無い環境。`HOME`があれば通す試験を足した）、`cd download && ./install.sh`（試験のcwdに`download`が無い）、`cd "$D" && bash deploy.sh`、`cd "$D" && bash evil.sh`（2か所）、`bash ~/evil.sh`・`bash ~/deploy.sh`（`HOME`の無い環境）、`cd "$d" && echo x | node ./a.mjs`。
- このrepositoryの`bin`・`src`・`test`・`scripts`の追跡fileのうち`.mjs`・`.js`・`.cjs`・`.sh`の366個（`.sh`は0個）を、worktreeをcwdにして`node <file>`（`.sh`は`bash <file>`）で実行するcommandは、mainでも変更後でも確認0件・拒否0件。
- 実際の作業で増える拒否（mainで通す→変更後に拒否。手元で確かめた）：変数・置換で決まるdirectoryの後の相対path（`cd "$(git rev-parse --show-toplevel)" && node scripts/x.mjs`・`cd $PWD && bash ok.sh`）、`cd ~/x && bash ok.sh`（`cd`の`~`は読まない）、`mkdir -p out && cd out && bash ../ok.sh`（hookの時点で`out`が無い）、`source .venv/bin/activate && python3 ok.py`（`source`したfileの中で`cd`し得る）、`cd d; cd -; bash ok.sh`。拒否の理由の案内どおり、絶対pathで書けば読んで判定する（`node /abs/wt/scripts/x.mjs`）。`cd d || exit 1; bash ok.sh`・`pushd d && bash ok.sh`は、変更後も通す。関数・`trap`を定義したcommandは、その本体を読まず、command全体にshellを動かし得る語（`cd`・`source`・`eval`・`trap`・`.`・`<!-- evidence-summary: 読み切れないcodeの確認を外部の兆候がある時だけにした変更で、期待を変えたcommandの一覧と、このrepositoryのscriptの判定の測定 -->
# #2548 読み切れないcodeの確認を外部の兆候がある時だけにした変更：期待を変えたcommandの一覧

## 求め

Issue #2548の完了の基準「既存のtestの期待を、方針に合わせて直す（緩めたものを一覧にする）」の記録。判断者の判断は「外部の兆候がある時だけ確認」。

## 作り方

1. 変更前（PR #2542のmerge後のmain、`1c9a38f59`）の`src/external-change-guard.mjs`の`externalChangeDecision`に、呼ばれたcommand・cwd・結果を書く行を一時的に足し、`node --test test/test_external_change_guard.mjs`を流した（88件成功、11354回の判定、重複を除いて11042件）。
2. 同じcommandとcwdを、この変更後の`externalChangeDecision`で判定し、変更前に確認・変更後に通すもの（緩めたもの）と、その逆（強めたもの）を数えた。
3. testが作って消した一時directoryをcwdにする`git reset --hard`の判定（作業場所がもう無いため結果が変わるもの）は、比べる対象から除いた。

## 結果

- 緩めたもの：310件（下の一覧。変更前の確認の理由ごと）。どれも、読み切れないcodeで、commandにもそこから読める内容にも外部の兆候が無いもの。前の版では341件だった。判断者の設計（2026-12-26）のH3で、うち31件を確認に戻した（末尾の節）。新たに緩めたものは無い。
- 強めたもの：1件（再設計の後も同じ。`git pull && ./scripts/build.sh`。作業treeを変えるgitの後に実行するscriptは中身が分からないため確認にした。独立レビューの指摘M1）。
- このほか、test用の一時directoryに置いたfileで確かめた強めたもの：字句のpathで実行するscript file（`bash deploy.sh`・`./deploy`等の中の一覧の操作、`python3 s.py`等のinterpreterのscriptでprocessを起動する呼出しの字句の引数にある一覧の操作）、shellへcodeとして渡すfile（`cat f | sh`・`bash <(cat f)`・`sh -c "$(cat f)"`・`eval "$(cat f)"`。`bash f`と同じ判定。判断の問い2）、読み切れないcodeのあるcommandがdataとして名指す手元のfileの一覧の兆候（`node -e "$(cat x.js)"`等）、先に書庫の展開・directoryへのcopyがあるscriptの実行。`test/test_external_change_guard.mjs`の`#2548 (A1)`・`#2548 (decision 1)`・`#2548 (decision 2)`のtestにある。
- 判断の問い1・2（PR #2555、Issue #2548の2026-12-26のcomment）に合わせて変えたtestの期待：`python3 fetch.py`・`python3 net.py`（diskのscriptの中のnetworkの呼出し）を通すようにした（mainと同じ。diskのinterpreterのscriptは、processを起動する呼出しの字句の引数だけで判定するため）。`cat netonly.sh | sh`（中身がnetworkからの取得だけ）・`cat big.sh | sh`（256KiBを超えるshellのscript）を確認にした（`bash netonly.sh`・`bash big.sh`と同じ。mainでも確認）。
- 新しい初回レビュー（`asc-review/004`）のM1・M2の是正：dataとして読むと分かっているcommandのoperand（`sed -i "s/$A/b/" INSTALL.md`等）だけを一覧の兆候で調べ、それ以外の名指す手元のfile（`tr -d '\r' < f | bash`・`sh -c "$(<f)"`・`awk '{system($0)}' f`・`xargs -a f sh -c`・`while read l; do eval "$l"; done < f`・`cp f run.sh && bash run.sh`等）は`bash f`と同じにcodeとして読む。fileの場所が分からないとき（`cd "$D"`の後、`HOME`の無い`~/`）は確認にする。どれもmainでは確認だった形で、mainより緩めたものは無い。`test/test_external_change_guard.mjs`の`#2548 (review 004)`のtestにある。
- 再確認（`asc-review/005`）のM3・M4・L1の是正（判断者の決定「読む場所ごとに分ける」）：名指す手元のfileの読み方を、command全体で1つに決めるのをやめ、名指す場所ごとに決める。dataとして読むのは、どの場所もdataとして読むfileだけで、1か所でもshell・programへcodeとして渡す場所があればcodeとして読む（`test -f f && tr -d '\r' < f | bash`・`[ -f f ] && sed 's/x/y/' f | sh`・`chmod +x f && sh -c "$(<f)"`・`ls f && awk '{system($0)}' f`が確認になる。是正の前は通っていた。mainでも確認）。interpreterへcodeとして渡すfile（`node -e "$(cat f)"`・`node -e "$(head -n 50 f)"`・`cat f | node`・`python3 -c "$(cat a.py; cat b.py)"`等）は`node f`と同じに判定する（是正の前とmainでは、中のnetworkの呼出しで確認になっていた。判断者の決定で緩めたもの）。fileの場所が分からないときに確認にするのは、codeとして渡すfileだけにした（`cd "$D" && sed -i "s/$A/b/" f.txt`を通す。是正の前とmainでは確認。判断者の決定で緩めたもの）。強めたものとして、後でcodeになり得る代入の置換（`V=$(head -1 INSTALL.md); sed -i "s/$A/$V/" INSTALL.md`）は、名指すfileをcodeとして読む（中にnetworkの語があれば確認。是正の前は通していた。mainでは確認）。置換の後ろに別の文字がある形（`node -e "$(cat f) x"`）と中身を変えて出すcommandの置換（`node -e "$(tr a b < f)"`）は、shellのscriptとして読む（確認が多い側）。`#2548 (review 005)`のtestにある。是正の後のHEADで、上の366個のscriptの判定は0件が確認（是正の前と同じ）、この文書の一覧の341件は確認がH3の31件だけ（是正の前と同じ）だった。
- 上の11042件の比較そのものは、判断の問い1・2とレビュー004の是正の後に測り直していない（記録したcommandの一覧が手元に無いため）。代わりに、この文書の一覧に書いた341件（緩めた310件とH3で戻した31件。cwdは`/r/repo`）を是正後のHEADで判定し直した。確認になるのはH3の31件だけで、是正の前（`73d3558dd`）と同じだった。一覧の中の`…`で切った行は、元のcommandと違う文字列で判定している。
- 記録した11042件のcwd（`/r/repo`等）は実在しないため、この比較ではdiskのscript fileを1つも読んでいない。そこで、このrepositoryのworktreeをcwdにして、`bin`・`src`・`test`・`scripts`の追跡fileのうち`.mjs`・`.js`・`.cjs`・`.sh`の366個（前の版の332個から、mainの取込み等で増えた。`.sh`は0個）を`node <file>`（`.sh`は`bash <file>`）で実行するcommandを判定した（2026-12-26、HEADは提出のcommit）。mainでは0件、この変更では0件が確認になる。前の版（判断の問い1の前、`ab5b0cbb2`にmainを取り込んだもの）では172件（help文・message・testの中のcommandの文字列の語で158件等。256KiBを超えて読み切れない`test/test_merge_check.mjs`・`test/test_host_session.mjs`の2件を含む）だった。processを起動する呼出しの字句の引数で一覧の操作を起動するscriptは、この366個には無い（`scripts/release.mjs`はGitHubのAPIを`fetch`で呼び、一覧のprogramを起動しない）。文字列・commentの中に書いた呼出し（`test/test_*.mjs`のcommandの例、`src/external-change-guard.mjs`のcomment）と、自前の関数（testの`run(…)`・`call(…)`）は呼出しとして読まない。
- `test/test_started_command_gate.mjs`では、`$'\x'erraform apply`と`$'\z'ls -la`（どの読み方でも一覧のprogramにならない名前）を通すように変えた。

- 利用者の要望（Issue #2560）と判断者の決定（2026-12-26「拒否して案内する」）により、兆候の無い読み切れないcommandは、通すのではなく拒否（`deny`）し、読み切れなかった箇所・外部を変えると判定したのではないこと・通る書き方をAgentへ返すようにした。下の一覧の341件を同じ方法（cwdは`/r/repo`）で判定し直すと、拒否306件・確認31件（H3で戻したもの。変わらない）・通す4件だった。通す4件のうち3件は、一覧の書き方でbackquoteを`ˋ`に置き換えたもの（`eval "ˋcat xˋ"`等）で、実際のbackquoteで書いた同じ3件は拒否になる（`$(cat x)`で書いた形と同じ）。残る1件の`perl -e 'system("git push origin x")'`は、codeを読み切れて一覧の操作が無い（`git push`は一覧に無い）ので通す。つまり、一覧の緩めたもののうち読み切れないものは、すべて確認か拒否になり、黙って通るものは無い。手元のfileの中身をそのまま渡すだけの形（`cat ok.sh | sh`等）は、そのfileを読み切れれば`bash ok.sh`と同じに判定して通す。このrepositoryのscript 366個を`bash`・`node`で実行するcommandは、変更後も確認・拒否とも0件だった。

## #2565 場所の決まらないscriptと、読む上限を超えたfile

PR #2555に既知として残した2点を直した（依頼者の言葉「問題は全て直したほうがいいのでは？対象外としないほうがいいように思うが？」）。

- 場所の決まらないscript（字句でない`cd "$D"`・`cd -`・無いdirectoryへの`cd`の後の相対path、hookへの入力に`cwd`が無いときの相対path、hookの環境に`HOME`が無いときの`~/`）を実行する形は、PR #2555の後のmain（`ef25c6deb`）では読まずに通していた。`bash`・`sh ./`・`./x`・`source`・`.`・`python3`・`node`のどれで実行しても、読み切れないcodeとして扱う。兆候が無ければ拒否し（理由は「実行するscript fileの場所が決まらない」と、字句のpathで書く案内）、兆候があれば確認にする（`cd "$D" && bash ok.sh && gh release create v1`）。前に読める形（`bash d/bad.sh; cd "$D" && bash ok.sh`）の兆候は、今までどおり先に調べる。
- CodeRabbitの指摘で、`env -C`・`sudo -D`の後ろで実行するscriptを、wrapperの移動先で解くようにした。前はshellの場所で解いていたので、`env -C /w bash deploy.sh`は`/w/deploy.sh`ではなくcwdの`deploy.sh`を読み、そこに無ければ通していた（mainでも同じ）。今は`/w/deploy.sh`の一覧の操作で確認になる。`bash < f`のredirectと、`cat f`で渡すfileは、shellが開くので、shellの場所で解く（今までどおり）。
- `find … -exec`・`xargs -I{}`・`fd -x`が実行するscriptは、引数を入力が埋めても、shellの場所で読む（`find . -exec bash ok.sh {} \;`は通す。中に一覧の操作があれば確認）。場所が決まらないのは、`-execdir`・`-okdir`、`fd --base-directory`、入力が埋めるwrapperのdirectory（`xargs -I% env -C % bash ok.sh`）だけである（レビュー002のM1）。
- 名指すfileの読む上限（file 256個・合計64MiB、codeとして読むfileはscriptと合わせて8個、語1024個、directory 8個）：mainでも、上限を超えた後のfileを読まずに通す形は見つからなかった。読み切れないcodeのあるcommandで上限を超えると、`名指す手元のfileを読み切れない`として拒否していた（次の形で確かめた：`eval "$X"; cat f1 … f300`・`cat ok.sh | sh; wc -c huge.txt`（70MB）・`node -e "$(cat ok.js)" f1 … f300`・`cat s1.sh … s9.sh | sh`・9個の字句の`cd`の後の`eval "$X"`等）。読み切れるcode（`bash ok.sh f1 … f300`）は、名指すfileを引数として通す（mainと同じ）。直したのは理由の文で、上限を超えたときは「名指すfileが読む上限（256個・合わせて64MiB・codeとして読むfile 8個・語1024個・directory 8個）を超え、その後のfileを読まない」と書き、案内に「上限を超えるなら命令を分けて別のBashで実行する」を足した。上限の後のfileの兆候は読めないので、そのfileに一覧の操作があっても確認ではなく拒否になる（command自身に兆候があれば確認）。
- `v05/USAGE.md`の「`npm --prefix publish install`は確認になる」は、実装（mainも）では通す（npmの`--prefix`は値を取ると分かっているoptionで、次の語を値として読む）。文書を実装に合わせ、確認になる例を`pnpm --filter publish build`・`yarn --cwd publish build`（どちらも実装で確認になることを確かめた）にした。

測定（2026-12-26、HEADは提出のcommit。mise Node 24）：

- `test/test_external_change_guard.mjs`を、mainの判定と変更後の判定を同じ呼出しで両方行う一時のwrapperで流し、全11882回（重複を除く前）の判定を比べた（レビュー002の是正の後）。違ったのは重複を除いて27件で、どれも場所の決まらないscriptの実行か、wrapperの移動先で解いたscriptである。通す→拒否25件（`cd "$D" && bash ok.sh`・`cd - && ./deploy`・`cd missing && ./install.sh`・`source ~/.zshrc`（`HOME`の無い環境）・`cwd`の無い入力の`bash ok.sh`・`find . -execdir bash ok.sh {} \;`・`ls | xargs -I% env -C % bash ok.sh`等）、通す→確認2件（`cd "$D" && bash ok.sh; terraform plan`は一覧のprogramの名前が兆候になる。`cd "$D" && env -C <dir> bash deploy.sh`は移動先の`deploy.sh`の一覧の操作）。確認・拒否→通すは0件。ただし、wrapperの移動先で解くようにしたので、`env -C /w bash deploy.sh`は、cwdの`deploy.sh`ではなく`/w/deploy.sh`で判定する（cwdの`deploy.sh`にだけ一覧の操作があるとき、mainは確認、変更後は`/w/deploy.sh`の中身で決まる。正しい場所のfileで判定するための変更）。上限の試験のcommandは、mainでも変更後でも拒否か確認で、判定は変わらない（理由の文だけが変わる）。
- 変えたtestの期待（通す→拒否）：`source ~/.zshrc`（`HOME`の無い環境。`HOME`があれば通す試験を足した）、`cd download && ./install.sh`（試験のcwdに`download`が無い）、`cd "$D" && bash deploy.sh`、`cd "$D" && bash evil.sh`（2か所）、`bash ~/evil.sh`・`bash ~/deploy.sh`（`HOME`の無い環境）、`cd "$d" && echo x | node ./a.mjs`。
- このrepositoryの`bin`・`src`・`test`・`scripts`の追跡fileのうち`.mjs`・`.js`・`.cjs`・`.sh`の366個（`.sh`は0個）を、worktreeをcwdにして`node <file>`（`.sh`は`bash <file>`）で実行するcommandは、mainでも変更後でも確認0件・拒否0件。
- 実際の作業で増える拒否（mainで通す→変更後に拒否。手元で確かめた）：変数・置換で決まるdirectoryの後の相対path（`cd "$(git rev-parse --show-toplevel)" && node scripts/x.mjs`・`cd $PWD && bash ok.sh`）、`cd ~/x && bash ok.sh`（`cd`の`~`は読まない）、`mkdir -p out && cd out && bash ../ok.sh`（hookの時点で`out`が無い）、`source .venv/bin/activate && python3 ok.py`（`source`したfileの中で`cd`し得る）、`cd d; cd -; bash ok.sh`。拒否の理由の案内どおり、絶対pathで書けば読んで判定する（`node /abs/wt/scripts/x.mjs`）。`cd d || exit 1; bash ok.sh`・`pushd d && bash ok.sh`・backquote等）が1つでもあれば場所が決まらないとして拒否する（`f(){ echo hi; }; bash ok.sh`は通す。`f(){ cd /tmp; }; bash ok.sh`・`f(){ echo "$1"; }; bash ok.sh`・`trap 'cd /x' DEBUG; bash ok.sh`は拒否。mainではどれも通していた）。

## 緩めたものの一覧

- sh -c・eval・$(…)・npm exec 等の4段以上の入れ子（13件）
  - `sh -c 'sh -c '\\''sh -c '\\''\\'\\'''\\''echo push; sh -c '\\''\\'\\'''\\''\\'\\''\\'\\'''\\'''\\''\\'\\'''\\''echo ok'\`
  - `eval 'eval '\\''eval '\\''\\'\\'''\\''echo push; eval '\\''\\'\\'''\\''\\'\\''\\'\\'''\\'''\\''\\'\\'''\\''echo ok'\\''\`
  - `echo $(echo $(echo $(echo push; echo $(echo ok))))`
  - `npm exec -- npm exec -- npm exec -- npm exec -- sh -c 'echo ok'; echo push`
  - `npm exec -- npm exec -- npm exec -- npm exec -- npm_config_call='echo ok' npm exec`
  - `npm exec -- npm exec -- npm exec -- npm exec -- npx 'echo ok'; echo push`
  - `sh -c 'sh -c '\\''sh -c '\\''\\'\\'''\\''echo push; sh -c '\\''\\'\\'''\\''\\'\\''\\'\\'''\\'''\\''\\'\\'''\\''echo $(da`
  - `sh -c 'sh -c '\\''sh -c '\\''\\'\\'''\\''echo push; sh -c '\\''\\'\\'''\\''\\'\\''\\'\\'''\\'''\\''\\'\\'''\\''echo ${x:`
  - `sh -c 'sh -c '\\''sh -c '\\''\\'\\'''\\''echo push; sh -c '\\''\\'\\'''\\''\\'\\''\\'\\'''\\'''\\''\\'\\'''\\''echo $((1`
  - `sh -c 'sh -c '\\''sh -c '\\''\\'\\'''\\''echo push; sh -c '\\''\\'\\'''\\''\\'\\''\\'\\'''\\'''\\''\\'\\'''\\''[[ -n '\\`
  - `echo $(echo $(echo $(echo $($c))))`
  - `echo $(echo $(echo $(eval '$c')))`
  - `echo $(echo $(echo $(echo $(x | delta))))`
- sh のcodeが変数・コマンド置換・入力で決まる（2件）
  - `ls | xargs -I % sh -c 'git status %'`
  - `ls | xargs -I % sh -c \"%\"`
- sh が標準入力からcodeを読む：pipeの内容をcodeとして読む（6件）
  - `cat x | sh -s -- release`
  - `printf %s \"$c\" | sh`
  - `echo x | (sh)`
  - `echo \"ls\\\\nx\" | sh`
  - `echo ~/x | sh`
  - `printf '%s' \"$c\" | sh`
- bash が標準入力からcodeを読む：pipeの内容をcodeとして読む（2件）
  - `echo \"$c\" | bash`
  - `echo x | { bash; }`
- zsh が標準入力からcodeを読む：pipeの内容をcodeとして読む（1件）
  - `git show HEAD:x | zsh`
- sh が標準入力からcodeを読む：標準入力の内容が決まらない（1件）
  - `sh < /dev/stdin`
- bash が標準入力・process substitution・変数で決まるpathのcodeを読む（3件）
  - `cat x | bash /dev/stdin`
  - `bash //dev/stdin`
  - `bash /proc/self/fd/3`
- bash が標準入力からcodeを読む：標準入力の内容が決まらない（1件）
  - `bash -s < <(cat x)`
- source が標準入力・process substitution・変数で決まるpathのcodeを読む（3件）
  - `source /dev/stdin <<< \"x\"`
  - `source <(cat x)`
  - `source /dev/fd/3 3<<< \"$c\"`
- . が標準入力・process substitution・変数で決まるpathのcodeを読む（1件）
  - `cat x | . /dev/stdin`
- node が標準入力からcodeを読む：pipeの内容をcodeとして読む（1件）
  - `cat x | node -`
- perl が標準入力からcodeを読む：標準入力の内容が決まらない（1件）
  - `perl < /dev/stdin`
- commandの名前が変数・コマンド置換・入力で決まる（66件）
  - `eval \"$c\"`
  - `eval $(cat x)`
  - `eval \"ˋcat xˋ\"`
  - `sh -c \"$c\"`
  - `bash -c \"$(cat x)\"`
  - `bash -c \"cd /w && $c\"`
  - `bash <<< \"$c\"`
  - `sh <<EOF\n$c\nEOF`
  - `\"$c\" apply`
  - `$c`
  - `$(cat x) apply`
  - `ˋcat xˋ apply`
  - `bash -c 'eval \"$1\"' _ x`
  - `bash -c 'eval $1' _ x`
  - `ls | xargs -I % % --version`
  - `$(cat /tmp/cmd)`
  - `$(cat ./x) apply`
  - `${C:-/bin/sh} -c x`
  - `${C/a/b}`
  - `\"${C:-/bin/sh}\" -c x`
  - `/usr/bin/$c`
  - `ˋcat /tmp/xˋ`
  - `env -S \"$c\"`
  - `env --split-string=\"$c\"`
  - `fish -c \"$c\"`
  - `trap \"$c\" EXIT`
  - `watch \"$c\"`
  - `su -c \"$c\"`
  - `flock f -c \"$c\"`
  - `script -c \"$c\"`
  - `flock f \"$c\"`
  - `/bin/ba* -c x`
  - `setsid bash -c \"$c\"`
  - `chrt 0 bash -c \"$c\"`
  - `taskset 1 sh -c \"$c\"`
  - `unbuffer bash -c \"$c\"`
  - `env -C /x -S \"$c\"`
  - `env -iS \"$c\"`
  - `git -c alias.x=\"!$c\" x`
  - `git -c core.pager=\"$p\" log`
  - `git -c core.sshCommand=\"$c\" fetch`
  - `git -c diff.x.textconv=\"$c\" diff`
  - `GIT_SSH_COMMAND=\"$c\" git fetch`
  - `env GIT_PAGER=\"$p\" git log`
  - `setsid \"$c\"`
  - `stdbuf -oL $c`
  - `caffeinate $(cat /tmp/x)`
  - `ls | xargs -I % setsid %`
  - `setsid -w \"$c\" x`
  - `tar -I \"$c\" -xf a.tar`
  - `rg --pre \"$c\" x`
  - `sort --compress-program=\"$c\" f`
  - `pnpm exec \"$c\"`
  - `uv run \"$c\"`
  - `chrt 10 \"$c\"`
  - `taskset 0x3 \"$c\"`
  - `fzf --preview \"$c\"`
  - `uv tool run \"$c\"`
  - `strace -p 1 \"$c\"`
  - `uv run --python 3.12 \"$c\"`
  - `gosu app bash -c \"$c\"`
  - `ionice -c3 \"$c\"`
  - `systemd-run --unit x \"$c\"`
  - `op run -- \"$c\"`
  - `bash $args`
  - `A=/p/x.mjs; eval \"$B=-e\"; node $A x`
- python3 のcodeが変数・コマンド置換・入力で決まる（2件）
  - `python3 -c \"$code\"`
  - `ls | xargs -I % python3 -c '%'`
- node のcodeが変数・コマンド置換・入力で決まる（1件）
  - `node -e \"$(cat x)\"`
- sh のcodeが入力で決まる（1件）
  - `ls | xargs sh -c`
- bash のcodeが変数・コマンド置換・入力で決まる（1件）
  - `xargs -I{} bash -c '{}' < f`
- parallel が入力をcommandとして実行する（1件）
  - `seq 3 | parallel`
- perl のcode（shellとして読まない）が一覧の操作、または字句の定数でないcode・processを評価・起動し得る（1件）
  - `perl -e 'system(\"git push origin x\")'`
- bash が標準入力からcodeを読む：here-stringの内容が変数・コマンド置換で決まる（2件）
  - `{ bash; } <<< \"$c\"`
  - `while :; do bash; break; done <<< \"$c\"`
- xargs の入力がcommandとして実行される（5件）
  - `cat cmds | xargs -L1 env`
  - `ls | xargs sudo`
  - `xargs nohup < f`
  - `xargs timeout 5 < f`
  - `ls | xargs env`
- parallel の入力がcommandとして実行される（1件）
  - `cat cmds | parallel env`
- deno のcodeが変数・コマンド置換・入力で決まる（1件）
  - `deno eval \"$c\"`
- php のcodeが変数・コマンド置換・入力で決まる（2件）
  - `php -R \"$c\"`
  - `php -B \"$c\"`
- python のcodeが変数・コマンド置換・入力で決まる（1件）
  - `uv run python -c \"$code\"`
- prettier が外からの標準入力を受け取り、dataとして読むだけと分かっているcommandではない：pipeの内容をcodeとして読む（1件）
  - `cat x | npx prettier --stdin-filepath f.js`
- delta が外からの標準入力を受け取り、dataとして読むだけと分かっているcommandではない：pipeの内容をcodeとして読む（1件）
  - `git diff | delta`
- make が外からの標準入力を受け取り、dataとして読むだけと分かっているcommandではない：pipeの内容をcodeとして読む（1件）
  - `cat x | while read l; do make \"$l\"; done`
- bash が標準入力からcodeを読む：coprocの標準入力は外から書き込める（3件）
  - `coproc { bash; }`
  - `coproc N { bash; }`
  - `coproc ( bash )`
- N が外からの標準入力を受け取り、dataとして読むだけと分かっているcommandではない：coprocの標準入力は外から書き込める（1件）
  - `coproc N bash`
- sh が標準入力からcodeを読む：coprocの標準入力は外から書き込める（1件）
  - `coproc while :; do sh; done`
- stdbuf が外からの標準入力を受け取り、dataとして読むだけと分かっているcommandではない：coprocの標準入力は外から書き込める（1件）
  - `coproc stdbuf -oL bash`
- sh が標準入力からcodeを読む：mkfifoで作ったnamed pipeから読み得る（1件）
  - `mkfifo p; exec < p; sh`
- awk のscriptが標準入力・process substitution・変数で決まる（3件）
  - `awk \"$p\" f`
  - `awk --file=/dev/stdin f`
  - `awk -v x=1 \"$p\" f`
- sed のscriptが標準入力・process substitution・変数で決まる（6件）
  - `sed \"$s\" f`
  - `sed -n \"$s\" f`
  - `sed -e \"$s\" f`
  - `sed --expression=\"$s\" f`
  - `sed -f \"$f\" x`
  - `sed -nf /dev/stdin x`
- gawk のscriptが標準入力・process substitution・変数で決まる（1件）
  - `gawk -e \"$p\" f`
- git の設定 alias.x のshell command・設定fileが環境変数で決まる（1件）
  - `git --config-env=alias.x=C x`
- git の設定 core.pager のshell command・設定fileが環境変数で決まる（1件）
  - `git --config-env core.pager=P log`
- GIT_CONFIG_PARAMETERS がgitの設定を変数・stream・環境で決める（1件）
  - `GIT_CONFIG_PARAMETERS=\"$p\" git log`
- git の設定 include.path のshell command・設定fileがstream・変数で決まる（1件）
  - `git -c include.path=/dev/stdin log`
- python3 が標準入力からcodeを読む：pipeの内容をcodeとして読む（1件）
  - `echo 'ls\\nx' | python3`
- xargs・parallel の入力が setsid の起動するcommandになる（1件）
  - `cat cmds | xargs -L1 setsid`
- node@24 の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（1件）
  - `mise exec node@24 -- \"$c\"`
- nu のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる（1件）
  - `nu -c \"$c\"`
- osh のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる（1件）
  - `osh -c \"$c\"`
- R のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる（1件）
  - `R -e \"$c\"`
- expect のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる（1件）
  - `expect -c \"$c\"`
- elixir のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる（1件）
  - `elixir -e \"$c\"`
- guile のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる（1件）
  - `guile -c \"$c\"`
- bb のoptionで渡すcode・commandが変数・コマンド置換・入力で決まる（1件）
  - `bb -e \"$c\"`
- 同じBash commandの中で、変数・出力等で決まる内容を書いたfileを、後のcommandが語・optionの値で読み込み得る（35件）
  - `cp /dev/stdin x.py && python3 x.py`
  - `cat > s.sh <<EOF\n$c\nEOF\nbash s.sh`
  - `printf '%s\\n' \"$c\" > /tmp/s/subs.py && python3 /tmp/s/subs.py`
  - `printf \"$f\" > /tmp/s/subs.py && python3 /tmp/s/subs.py`
  - `printf '%s\\n' $(cat a) > /tmp/s/subs.py && python3 /tmp/s/subs.py`
  - `printf '%b' 'print(1)' > /tmp/s/subs.py && python3 /tmp/s/subs.py`
  - `printf '\\x41' > s.sh && bash s.sh`
  - `printf '%5s' ls > s.sh && bash s.sh`
  - `printf '%d' 1 > s.sh && bash s.sh`
  - `printf '%q' ls > s.sh && bash s.sh`
  - `printf 'ls%' > s.sh && bash s.sh`
  - `printf -v x %s ls > s.sh && bash s.sh`
  - `/usr/bin/printf ls > s.sh && bash s.sh`
  - `printf '%s' *.sh > s.sh && bash s.sh`
  - `printf '%s' {a,b} > s.sh && bash s.sh`
  - `printf '%s' ~/x > s.sh && bash s.sh`
  - `printf '%s' a=~/x > s.sh && bash s.sh`
  - `echo a=~/x > s.sh && bash s.sh`
  - `echo 'ls\\nx' > s.sh && bash s.sh`
  - `printf ls >> s.sh && bash s.sh`
  - `echo -e 'ls' > s.sh && bash s.sh`
  - `echo {a,b} > s.sh && bash s.sh`
  - `tee -a s.sh <<'EOF' >/dev/null\nls\nEOF\nbash s.sh`
  - `tee s.sh <<EOF >/dev/null\n$c\nEOF\nbash s.sh`
  - `cat f | tee s.sh >/dev/null && bash s.sh`
  - `printf '%s' \"$MK\" > x.mk && make -f x.mk`
  - `sed -n 'w run.sh' \"$f\"; bash run.sh`
  - `echo \"$c\" > p.awk && awk -f p.awk f`
  - `echo \"$c\" > t.py; python3 -m t`
  - `some-tool > w.js; node -r ./w.js app.js`
  - `echo \"$c\" > p.sed; sed -f p.sed f`
  - `echo \"$c\" > x.mk; git -c include.path=x.mk status`
  - `echo \"$c\" > mod.py; python3 -m pkg.mod`
  - `echo \"$c\" > lib.rb; ruby -r ./lib x.rb`
  - `echo \"$c\" > w.js; node --require=./w app.js`
- gtimeout の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（2件）
  - `gtimeout 5 \"$c\"`
  - `gtimeout 5 \"./$c\"`
- gosu の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（2件）
  - `gosu app \"$c\"`
  - `gosu app \"/usr/bin/$c\"`
- su-exec の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（1件）
  - `su-exec app \"$c\"`
- hyperfine の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（2件）
  - `hyperfine \"$c\"`
  - `hyperfine \"sh -c '$c'\"`
- tmux の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（2件）
  - `tmux new -d \"$c\"`
  - `tmux new -d \"eval $c\"`
- screen の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（1件）
  - `screen -dm \"$c\"`
- pkgx の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（1件）
  - `pkgx \"$c\"`
- gnice の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（1件）
  - `gnice \"$c\"`
- gstdbuf の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（1件）
  - `gstdbuf -oL \"$c\"`
- foo の引数が変数・コマンド置換・入力で決まる語で、起動するcommand・shellのcodeになり得る（2件）
  - `foo -- \"$c\"`
  - `ls | xargs -I{} foo {}`
- xargs・parallel が末尾に足す入力を gosu が起動するcommandにし得る（2件）
  - `xargs -a list.txt gosu app`
  - `parallel gosu app :::: list`
- awk のscriptが、字句の定数でないcommand（変数・引数・環境・読んだ内容）を実行する（30件）
  - `awk -v c=\"$c\" 'BEGIN{system(c)}'`
  - `awk 'BEGIN{system(ARGV[1])}' \"$c\"`
  - `C=\"$c\" awk 'BEGIN{system(ENVIRON[\"C\"])}'`
  - `awk -v c=\"$c\" 'BEGIN{print \"x\" | c}'`
  - `awk -v c=\"$c\" 'BEGIN{c | getline x}'`
  - `awk '{system($1)}' \"$f\"`
  - `awk -v c=\"$c\" 'BEGIN{printf \"%s\", x |& c}'`
  - `awk '{print > \"run.sh\"}' \"$f\"; bash run.sh`
  - `awk -v o=\"$o\" '{print > o}' \"$f\"; bash run.sh`
  - `awk '{gsub(/\"/,\"\");system($0);gsub(/\"/,\"\")}' cmds.txt`
  - `awk '{gsub(/\"/,\"\");print > $1;gsub(/\"/,\"\")}' f; bash run.sh`
  - `awk '$0 ~ /[\"]/ {system($0)} /\"/' cmds.txt`
  - `awk '{x=a++ / 2; system($0); y = 1 / 2}' f`
  - `awk '# say \"hi\n{system($0)} # \"' f`
  - `awk '/[/\"]/{system($0)}/\"/' f`
  - `awk '{if(1)/\"/;system($0);if(1)/\"/}' cmds.txt`
  - `awk '{x=$/\"/;system($0);y=$/\"/}' cmds.txt`
  - `awk '{print $1 | \"sort\"}' \"$f\"`
  - `awk 'BEGIN{while((\"ls\" | getline l)>0)print l}' \"$f\"`
  - `awk '{getline line < \"x\"; print line}' \"$f\"`
  - `awk '{print > \"out.txt\"}' \"$f\"; cat out.txt`
  - `awk '{print \"}\" > \"run.sh\"}' f`
  - `awk '{print | \"sh\"}' f`
  - `awk '{print \"a;b\" | \"sh\"}' f`
  - `awk '{print a, # x;\n b | \"sh\"}' f`
  - `awk '{print $1 > \"out\"}' f`
  - `awk 'BEGIN{\"date\" | getline d}' f`
  - `awk '{@f($0)}' f`
  - `awk '{printf \"%s\", $0 |& \"sh\"}' f`
  - `awk '{x=1}\n@load \"y\"' f`
- gawk のscriptが、字句の定数でないcommand（変数・引数・環境・読んだ内容）を実行する（4件）
  - `gawk -v c=\"$c\" 'BEGIN{\"ls \" c | getline x}'`
  - `gawk -v f=\"$f\" 'BEGIN{@f(\"ls\")}'`
  - `gawk '@load \"x\"' f`
  - `gawk '@include \"x\"' f`
- sed のscriptが、字句の定数でないcommand（変数・引数・環境・読んだ内容）を実行する（19件）
  - `sed 's/a/b/e' \"$f\"`
  - `sed -n 'e' \"$f\"`
  - `sed '\\,.,e' \"$f\"`
  - `ls | xargs sed '/./Ie' --`
  - `sed '/x/I e' f`
  - `sed '1~2e' f`
  - `sed '0,/x/e' f`
  - `sed '/x/,+2e' f`
  - `sed '/x/,~4 !e' f`
  - `sed 's|a|b|e' f`
  - `sed 'y/a/b/;e' f`
  - `sed '/x/{s/a/b/\ne\n}' f`
  - `sed 's/a/b/;/x/Ie' f`
  - `sed 's/a/b/gIe' f`
  - `sed '1 k' f`
  - `sed '{p' f`
  - `sed 's/a/b' f`
  - `sed '/x/I,/y/M{e}' f`
  - `sed 's/a/b/' f -e e`
- xargs・parallel が末尾に足す入力が bash のoption・codeになり得る（2件）
  - `xargs bash < cmds.txt`
  - `xargs -a list bash -x`
- xargs・parallel が末尾に足す入力が python3 のoption・codeになり得る（3件）
  - `xargs -a list python3`
  - `xargs python3 < f`
  - `parallel python3 ::: \"$a\"`
- xargs・parallel が末尾に足す入力が node のoption・codeになり得る（1件）
  - `ls | xargs node`
- python3 のoptionになり得る語が、分割される展開・xargs等の入力で決まる（3件）
  - `python3 $opts`
  - `python3 -W $w x.py`
  - `xargs -I{} python3 {} < f`
- node のoptionになり得る語が、分割される展開・xargs等の入力で決まる（18件）
  - `node $A x`
  - `A=-e; node $A x`
  - `(A=/p/x.mjs); node $A x`
  - `A=/p/x.mjs; A=$e; node $A x`
  - `A=/p/x.mjs; read A; node $A x`
  - `A=/p/x.mjs; B=$'\\x41'; read \"$B\" < f; node $A x`
  - `A=/p/x.mjs; declare \"$B=-e\"; node $A x`
  - `A=/p/x.mjs; printf -v \"$B\" %s -e; node $A x`
  - `A=/p/x.mjs; export \"$B=-e\"; node $A x`
  - `A=/p/x.mjs; typeset -n r=$B; node $A x`
  - `A=/p/x.mjs; : ${!B}; node $A x`
  - `A=/p/x.mjs; mapfile -t \"$B\" < f; node $A x`
  - `A=/p/x.mjs; source ./env.sh; node $A x`
  - `A=/p/x.mjs; . ./env.sh; node $A x`
  - `IFS=/; A=a/-e/b; node $A x`
  - `A=/p/x.mjs; B=$'\\x41'; 'read' \"$B\" < f; node $A x`
  - `A=/p/x.mjs; B=$'\\x41'; \\read \"$B\" < f; node $A x`
  - `A=/p/x.mjs; r\"\"ead B < f; node $A x`
- xargs・parallel が末尾に足す入力が awk のscript・codeを受け取るoptionになり得る（1件）
  - `xargs awk < progs.txt`
- xargs・parallel が末尾に足す入力が sed のscript・codeを受け取るoptionになり得る（2件）
  - `ls | xargs sed -n`
  - `git ls-files | xargs sed -i 's/a/b/'`
- xargs・parallel が末尾に足す入力が find のscript・codeを受け取るoptionになり得る（1件）
  - `xargs find < dirs.txt`
- xargs・parallel が末尾に足す入力が tar のscript・codeを受け取るoptionになり得る（2件）
  - `xargs tar < args.txt`
  - `ls | parallel tar`
- xargs・parallel が末尾に足す入力が fd のscript・codeを受け取るoptionになり得る（1件）
  - `ls | xargs fd`
- xargs・parallel が末尾に足す入力が eslint のscript・codeを受け取るoptionになり得る（2件）
  - `git ls-files | xargs eslint`
  - `ls | xargs eslint -- x`
- xargs・parallel が末尾に足す入力が prettier のscript・codeを受け取るoptionになり得る（1件）
  - `ls | xargs prettier --write`
- xargs・parallel が末尾に足す入力が zip のscript・codeを受け取るoptionになり得る（1件）
  - `xargs zip out.zip < list.txt`
- xargs・parallel が末尾に足す入力が emacs のscript・codeを受け取るoptionになり得る（1件）
  - `xargs emacs --batch < f`
- xargs・parallel が末尾に足す入力が vim のscript・codeを受け取るoptionになり得る（1件）
  - `xargs vim < f`
- xargs・parallel が末尾に足す入力が nvim のscript・codeを受け取るoptionになり得る（1件）
  - `ls | xargs nvim`
- xargs・parallel が末尾に足す入力が sqlite3 のscript・codeを受け取るoptionになり得る（1件）
  - `xargs sqlite3 db < f`
- xargs・parallel が末尾に足す入力が make のscript・codeを受け取るoptionになり得る（1件）
  - `xargs make < f`
- xargs・parallel が末尾に足す入力が rg のscript・codeを受け取るoptionになり得る（1件）
  - `ls | xargs rg foo`
- xargs・parallel が末尾に足す入力が git のscript・codeを受け取るoptionになり得る（1件）
  - `xargs git grep x < f`
- 同じBash commandの中で外から来る内容を書いた後に、dataとして読むだけと分からないcommandを実行する（1件）
  - `echo \"$c\" > .git/config; git status`
- xargs・parallel が末尾に足す入力が python3 のmodule・fileになり得る（1件）
  - `ls | xargs python3 -m`
- GIT_CONFIG_GLOBAL がgitの設定を変数・stream・環境で決める（2件）
  - `ls | xargs env GIT_CONFIG_GLOBAL=\"$G\" git log`
  - `ls | xargs -I % env GIT_CONFIG_GLOBAL=% git log`
- GIT_CONFIG_SYSTEM がgitの設定を変数・stream・環境で決める（1件）
  - `find . -exec env GIT_CONFIG_SYSTEM={} git log \\;`
- GIT_SSH_COMMAND のshell commandが変数・コマンド置換・外からの標準入力で決まる（1件）
  - `ls | xargs -I % env GIT_SSH_COMMAND=% git fetch`

## 判断者の設計（2026-12-26）で確認に戻したもの

判断者の判断「うっかりを防ぐ」から導いた設計（Issue #2548のcomment）のH3により、commandに書いたshellでないinterpreterのcodeが、字句の定数でない値（実行時に外から受け取る値）を評価・実行する形は、兆候が無くても確認にした。記録した11042件のうち、前の版で緩めた341件から、次の31件が確認に戻った（変更前のmainと同じ判定）。残る緩めたものは310件で、上の一覧から除いた。

- perl のcode（shellとして読まない）が一覧の操作、または字句の定数でないcode・processを評価・起動し得る（6件）
  - `perl -e 'eval $ARGV[0]' \"$c\"`
  - `perl -e '$c=<STDIN>; system $c'`
  - `perl -e 'open(my $h,\"-|\",\"sh\",\"-c\",scalar <STDIN>)'`
  - `perl -e 'open(F, $ARGV[0])'`
  - `perl -e '$f=\"system\"; open(F,\"<\",\"/tmp/c\"); &$f(<F>)'`
  - `perl -e 'my $m=\"system\"; main->can($m)->(<STDIN>)'`
- python3 のcode（shellとして読まない）が一覧の操作、または字句の定数でないcode・processを評価・起動し得る（9件）
  - `python3 -c 'import os,sys;os.system(sys.stdin.read())' <<< \"$c\"`
  - `python3 -c 'eval(input())'`
  - `python3 -c 'import subprocess; subprocess.run(open(\"/tmp/c\").read(), shell=True)'`
  - `python3 -c 'import os; f=os.system; f(\"x\")'`
  - `python3 -c 'from os import system as s; s(x)'`
  - `python3 -c 'import os;getattr(os,\"system\")(open(\"/tmp/c\").read())'`
  - `python3 -c 'import os,operator; operator.methodcaller(\"system\", open(\"/tmp/c\").read())(os)'`
  - `python3 -c 'import os,operator; operator.attrgetter(\"system\")(os)(open(\"/tmp/c\").read())'`
  - `python3 -c 'import os; f=vars(os)[\"sys\"+\"tem\"]; f(\"x\")'`
- node のcode（shellとして読まない）が一覧の操作、または字句の定数でないcode・processを評価・起動し得る（9件）
  - `node -e 'require(\"child_process\").execSync(process.env.C)'`
  - `node -e 'eval(process.argv[1])' \"$c\"`
  - `node -e 'new Function(process.argv[1])()' \"$c\"`
  - `node -e 'require(\"child_process\").execSync(require(\"fs\").readFileSync(\"/tmp/c\",\"utf8\"))'`
  - `node -e 'const {execSync:x}=require(\"child_process\"); x(s)'`
  - `node -e 'require(\"child_process\")[\"execSync\"](require(\"fs\").readFileSync(\"/tmp/c\",\"utf8\"))'`
  - `node -e 'new (require(\"vm\").Script)(require(\"fs\").readFileSync(\"/tmp/c\",\"utf8\")).runInThisContext()'`
  - `node -e 'Object.values(require(\"child_process\"))[5](require(\"fs\").readFileSync(\"/tmp/c\",\"utf8\"))'`
  - `node -e 'Object.entries(require(\"child_process\")).find(e=>e[0]===\"execSync\")[1](\"x\")'`
- ruby のcode（shellとして読まない）が一覧の操作、または字句の定数でないcode・processを評価・起動し得る（5件）
  - `ruby -e 'eval ARGV[0]' \"$c\"`
  - `ruby -e 'require \"open3\"; puts Open3.capture2(File.read(\"/tmp/c\"))[0]'`
  - `ruby -e 'Kernel.send(:system, File.read(\"/tmp/c\"))'`
  - `ruby -e 'open(ARGV[0]).read'`
  - `ruby -e 'Kernel.send(:system, STDIN.read)'`
- R のoptionで渡すcode（shellとして読まない）が一覧の操作、または字句の定数でないcode・processを評価・起動し得る（1件）
  - `R -e 'system(readLines(\"/tmp/c\"))'`
- php のcode（shellとして読まない）が一覧の操作、または字句の定数でないcode・processを評価・起動し得る（1件）
  - `php -r 'call_user_func(\"system\", file_get_contents(\"/tmp/c\"));'`
