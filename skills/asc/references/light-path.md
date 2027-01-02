# 軽い道（小さく低リスクな変更で独立レビューを省く）

小さく低リスクな変更では、独立レビューを省いて提出・mergeできる。省けるのは、機械の判定とAgentの判断の両方が軽い道を許すときだけである。Agentにできるのは、通常の道へ上げることだけで、機械が通常と判定した変更を軽くできない。判定できないときは通常の道になる。

## 機械の判定

提出の直前に、branch全体の差分で判定する。

```sh
node /absolute/package/bin/asc-v05.mjs risk-check /absolute/worktree --base <base>
```

- 標準出力の1行目が判定（`ASC risk-check: path=light head=<短縮HEAD> digest=<digest> — …`、`path=normal — …`、未commitなら`uncommitted changes (N) — commit them, then run risk-check again; this result is not the decision`）で、light pathで全結果のJSONを一時directoryのfileに保存できたときは、標準出力はこの1行だけで、PRの1行に要る`head`・`digest`が分かる（そのpathを1行目の末尾に示す）。保存できなかったときは、1行目の末尾が「JSONは2行目以降。」になり、JSONが2行目に出る。light以外もJSONが2行目以降である（一時directoryはrisk-checkでは消さない。OSの一時領域の掃除に任せる）。
- `path`が`light`ならexit 0、`normal`ならexit 2で、`reasons`に理由が並ぶ。
- `--base`には、PRのマージ先と同じbranchを、最新に更新してから指定する。
- 未commit・未追跡の変更があると`normal`になる。commitしてから実行する。subdirectoryから実行しても、repositoryのtopで判定する。
- 判定に使う設定は、baseの`.agent-skill-chain/light-path.json`である。作業中の変更で有効にすることはできない。
- 軽い道は既定で有効である。設定のfileが無ければ有効、`{"enabled": false}`で無効になる。`enabled`にtrue・false以外の値があれば通常になる。出力の`config`に、読んだ設定の状態（absent・present・disabled・invalid）が出る。`absent`なら、`--base`を最新にしたかを確かめる。手元のbaseが古いと、merge先で止めた設定が見えない。mergeでは`merge-check --light`がPRのbaseで判定し直す。
- 設定のkey：`enabled`（既定true）、`smallCode`（既定true。falseで小さなコードの段を止める）、`smallCodeMaxFiles`（既定5）、`smallCodeMaxLines`（既定100）、`testCommand`（軽い道の判定には使わず、`review-run`のレビュー前の検証・`probe`・`local-check`・再確認が使う。argvの配列。shellを通さない。作業tree（未commitの変更を含む）を検証する命令にする：`review-run --pre-commit`はcommitの前に作業treeで実行し、commitしたtreeが同じならcommit後にその結果を使う。HEADやindexから対象を選ぶ命令（`git diff <base>..HEAD`で選ぶ等）は未commitの変更を見落とす）、`testConventionCommand`（試験fileすべてが従う規約の試験。argvの配列。変更が試験の領域（下の主な条件のtestと、そのhelper・fixture等）のfileに触れるときだけ、`review-run --pre-commit`がcommitの前に`testCommand`・`--test-command`の前に実行する。変えたfileに名前で関係しない規約の試験が、CIで初めて落ちるのを防ぐ。少数の速い試験に絞る。試験の領域に触れる変更で、宣言がargvでない・設定のfileを読めない場合は止まる）、`preCommitCommand`（commitの前だけの短い検査。argvの配列。baseの宣言だけを読む。宣言すると`review-run --pre-commit`は`testCommand`・`--test-command`の代わりにそれだけを流す。その合格はcommitを通すだけで、commitの後の`review-run`はレビューの前にHEADで全体のtestを流し、`local-check`・`merge-check`は今どおり`testCommand`の全体を求める。argvでない宣言では止まる）、`testCountPattern`（`review-run`が`--test-command`の出力から読むtestの件数の行の正規表現。組込みの形（node:test・TAP・Jest・Vitest・pytest・cargo・minitest・ExUnit・RSpec・go test・PHPUnit・JUnit・dotnet test）に足す。baseの宣言だけを読む。空でない文字列でない・不正・空の行に一致する宣言では止まる）、`testTimeoutMs`（`review-run`が実行するtestの上限のミリ秒。整数で60000〜14400000、既定は30分。baseから読み、範囲外なら止まる）、`testStopGraceMs`（`review-run`・`local-check`・再確認の前のtestを途中で止めるとき、SIGTERMの後にSIGKILLまで待つミリ秒。整数で1000〜120000。宣言しなければ最長3秒（再確認の前のtestはすぐSIGKILL）。baseから読み、範囲外なら止まる）、`maxFiles`（test以外、既定3）、`maxLines`（test以外、既定50）、`protectedPaths`（正規表現の配列）、`reviewRequired`（trueで常に通常。小さなコードの段も通常になる）、`deployOnMerge`（trueでmergeで公開・反映される構成として扱う。文書だけの変更も軽い道に乗らず`path=normal`になり、段は`small-code`になる。小さなコードの段は保つ。以前は常に通常だった）。
- 主な条件：test以外の変更file 3以下、test以外の変更行50以下（testはtestのdirectoryと`test_*`・`*_test.*`・`*.test.*`・`*.spec.*`。`FooTest.java`等のfileと行は数える。文書はtestのdirectoryの下でもfileを数える。testのfileも続く条件で1件ずつ見る）、削除・rename・binary・submodule・modeの変更・symlinkが無い、testの削除・skip化（数の純増）が無い、保護path（認証・権限・秘密・課金・個人情報、schema・永続化、公開API、依存・lockfile、CI・build・deploy・release、hook・権限の設定、Agentへの指示file、プロジェクトが宣言したpath）に触れない。
- 軽い道に乗るのは、testの領域の外にある文書（`.md`・`.txt`・`.rst`・`.adoc`。dotfileを除く。実行される`.mdx`はコードとして扱う）だけの変更である。コード・test runnerの設定・golden file・data・dotfile等を1つでも含む変更は、通常になる。どのコードのfileも、test runnerがtestの前に読むsetupになり得て（`jest.config.js`が指す`jest.setup.js`、karmaの`src/test.ts`等）、名前では見分けられない。名前や文に現れる語で読み分ける判定は漏れが続いた。testの領域のfile（testのdirectory・test名のfile・helper・`conftest.py`・`__mocks__`・`__snapshots__`・`testdata`・`e2e`・`cypress`・`node_modules`の下、pytestが既定でdoctestとして実行する`test*.txt`等）を足す・変える変更も、文書を含めて通常になる。READMEなど文書をdoctestとして実行するproject（`--doctest-glob`、Sphinxの`doctest`、Rustの`include_str!`で読むREADME等）は、名前では見分けられないので、その文書を`protectedPaths`に書く。`risk-check`はtestを実行しない。
- mergeでrelease・本番反映が起動する構成は`normal`にする。base側のworkflowは、`on:`のeventと、マージ先branch・変更pathに対する`branches`・`branches-ignore`・`paths`・`paths-ignore`を読み、このmergeで起動しないと確かめられたものを除く。`on:`を読み切れない場合、`tags`の条件や、branchの条件の無い`push`（tagのpushでも起動し、pathの条件は読まれない）、mergeでpathが変わり得る場合（1,000 commit以上、baseがfileやdirectoryを移した）、`workflow_run`・`release`・`pull_request`の`closed`等の起動しうるeventは`normal`のままにする。deployかどうかは本文の語からの推測で、漏れがある。外部サービス（Vercel・Netlify等）の自動反映も見えない。mergeで反映が起動する構成なら、プロジェクトが`deployOnMerge: true`を設定する。

## 小さなコードの段

`risk-check`の出力の`tier`は段を示す：`docs`（上の軽い道）、`small-code`（小さなコード）、`normal`（通常）。`path`とexit codeは段によらず上のとおりで、`small-code`は`path=normal`（独立レビューあり）である。1行目の末尾に`段: small-code`が出る。

- `small-code`になるのは、次をすべて満たす変更だけである。満たさなければ`normal`。
  - test以外の変更file 5以下・変更行100以下（baseの`light-path.json`の`smallCodeMaxFiles`・`smallCodeMaxLines`で変える）。
  - 保護path（上の主な条件の保護pathに、hook・merge・削除に関わるpathを足したもの）に触れない。ただし、pathの語が`api`・`route`・`endpoint`・`model`であるだけのfile（`src/api/users.ts`・`routes/items.js`・`src/models/order.ts`）は入る。公開の形式のfile（openapi・swagger・`.proto`・graphql）は入らない。これらのfileの認証の行・routeのmiddleware・ORMのmodelは、行や内容では読み分けない。初回の独立レビューは段によらず差分の全体を見て、認証・認可の検査（middleware・guard・routeの登録の引数・decorator・権限の検査・ORMでのaccessの範囲）を外す・弱める変更と、dataのschema（ORMのmodelのfield・schemaのfile）を変える変更をHighとする（Highがあれば再確認が要る）。画面の部品のうち、Reactのhookのmodule（名前が`hooks`のdirectoryの下の`use`と大文字で始まるjs・tsのfile。`src/hooks/useCart.ts`）と、削除の語を名に持つUIの部品（大文字で始まるjsx・tsx・vue・svelteのfileで、directoryにその語が無い。`src/components/RemoveItemButton.tsx`）と、それらの`.test`・`.spec`のjs・tsのfile（UIの部品のtestは、同じ名前の部品を同じ変更で、同じdirectoryか`__tests__`の親で変えるときだけ）は、hook・削除の語だけでは外さない。webhook・git hook・hookやmerge・削除を決めるcodeは入らない。
  - 削除・rename・binary・submodule・modeの変更・symlinkが無い。testの削除・skip化が無い。testのfile以外で権限を名指す行を変えない（testのfileは上の主な条件のtestと同じ範囲）。名前を並べ直しただけの1行のimportは、権限を名指す行に数えない。testを足す・変える変更は入る。
  - 設定が有効（`enabled`がfalseでない、`smallCode`がfalseでない、`reviewRequired`がtrueでない）。
- 段は、baseの設定と組込みの既定で決まる。設定のfileが無いrepoでも`small-code`が効く。Agentは段を上げる（通常の道で扱う）ことだけができる。
- `small-code`の進め方：初回の独立レビューを1回行う。Highが1つも無ければ、MediumとLowは是正のcommitで直し、再確認をせずに、`review-run`が示す`--review-status`（分割レビューでは各partの`status.json`）で`merge-check`へ進める。Mediumは、レビューの結果の`asc-findings`の目録で識別できるものに限る（識別できなければ、`review-run`は再確認を案内し、`merge-check`も止める）。Highが1つでもあれば、今までどおり再確認が要る。是正をcommitしたHEADが`merge-check`の受け付ける形（レビューしたHEADの子孫でmergeを含まない、段が`small-code`、Mediumを識別できる。公開する構成ではMedium 0で試験のfileだけ）なら、配布するStop hookも再確認を求めない。Agentが自分で`review-run`を実行すれば再確認になる（段を上げるのは自由）。
- `merge-check`は、初回のレビューが1つ（分割の部分は1つと数える）でHighが0のとき、止まる所（残ったMedium、レビューの後のmergeでないcommit）でだけ、PRのHEADとbaseの設定で段を計算し直す。`small-code`なら通し、そうでなければ今までどおり止める。PRのHEADはレビューしたHEADの子孫でなければならず、レビューの後のmergeはどの構成でもbaseのclean mergeに限る。段を読めなければ止める。必須CIはPRのHEADで確かめる。
- mergeで公開・反映される構成（`deployOnMerge: true`、またはbaseのworkflowがこのmergeで起動し、公開・release・deployの手順を持つ。手順は注釈を除いて読む。上の条件と同じ読み方）では、`small-code`の段は保つが、受け付けを狭める。初回のレビューの記録（`status.json`の判定行）がHigh 0・Medium 0であることを求め、レビューの後のcommitは、試験のfileだけを変えるものと、baseのclean mergeだけを認める。Mediumが残る、または試験以外のfileを変えるcommitがあれば、再確認が要る。`risk-check`のJSONの`deployOnMerge`と1行目の案内が、この構成であることを示す。この構成の文書だけの変更は、軽い道に乗らず（`path=normal`、独立レビューあり）、段は`small-code`になり、同じ受け付けで扱う。ただし`smallCode: false`や`small-code`の上限の超過があれば、文書だけの変更も`normal`になる。

## Agentが通常の道へ上げる条件

機械が`light`と判定しても、次のどれかに当たれば通常の道で独立レビューを行う。

- 公開の契約・保存の形・信頼境界・並行処理・外部送信・入力境界のエラー処理を変える。
- 受入条件をtestで確かめられない。owner判断の未決事項に依存する。影響範囲を説明できない。
- 実装中に範囲が広がった。CIの失敗の原因が自明でない。
- 利用者がレビューを求めた。

## 省いたときの担保

- 実testと、設定された必須CIの成功を確かめる。`merge-check`は`testCommand`を実行しない。必須CIにtestを含める。[必須checkが無い場合](merge-grant.md#必須checkが無い場合)は`--light`にも`--local-check <evidence>`を併用できる。
- 自己確認をする。差分の各行が事実・手順・リンクとして正しいかを見る。
- 自己確認を独立レビューと呼ばない。
- PR（無ければ完了報告）に1行を残す：`ASC path=light / gate: risk-checkの結果 / tests / CI / diff digest / 自己確認`。digestは`risk-check`の`digest`を使う。HEADが変わったら`risk-check`をやり直し、`head`・`digest`とPRの行を合わせる。
- 軽い道では、独立レビューの依頼の準備（`review.md`・`review-request.md`・`host-session.md`）を読まない。

## merge

`merge-check`には`--review-status`・`--reviewed`の代わりに`--light`を付ける。`merge-check`は、PRのHEADとmerge baseの差分（fileの種類・modeはGitのtree）と、baseの設定で、軽い道を機械で判定し直す。Agentの申告は使わない。判定が`normal`なら、独立レビューを行ってから、初回から最後の再確認までの`status.json`を`--review-status`に渡してやり直す（baseが照合を必須にしていなければ`--reviewed`も使える）。その他のmergeの手順と許可の照合は、[許可されたmerge](merge-grant.md#許可されたmergeの直前)のとおりである。
