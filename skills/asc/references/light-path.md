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
- 設定のkey：`enabled`（既定true）、`testCommand`（軽い道の判定には使わず、`review-run`のレビュー前の検証・`probe`・`local-check`・再確認が使う。argvの配列。shellを通さない。作業tree（未commitの変更を含む）を検証する命令にする：`review-run --pre-commit`はcommitの前に作業treeで実行し、commitしたtreeが同じならcommit後にその結果を使う。HEADやindexから対象を選ぶ命令（`git diff <base>..HEAD`で選ぶ等）は未commitの変更を見落とす）、`testConventionCommand`（試験fileすべてが従う規約の試験。argvの配列。変更が試験の領域（下の主な条件のtestと、そのhelper・fixture等）のfileに触れるときだけ、`review-run --pre-commit`がcommitの前に`testCommand`・`--test-command`の前に実行する。変えたfileに名前で関係しない規約の試験が、CIで初めて落ちるのを防ぐ。少数の速い試験に絞る。試験の領域に触れる変更で、宣言がargvでない・設定のfileを読めない場合は止まる）、`testCountPattern`（`review-run`が`--test-command`の出力から読むtestの件数の行の正規表現。組込みの形（node:test・TAP・Jest・Vitest・pytest・cargo・minitest・ExUnit・RSpec・go test・PHPUnit・JUnit・dotnet test）に足す。baseの宣言だけを読む。空でない文字列でない・不正・空の行に一致する宣言では止まる）、`testTimeoutMs`（`review-run`が実行するtestの上限のミリ秒。整数で60000〜14400000、既定は30分。baseから読み、範囲外なら止まる）、`maxFiles`（test以外、既定3）、`maxLines`（test以外、既定50）、`protectedPaths`（正規表現の配列）、`reviewRequired`（trueで常に通常）、`deployOnMerge`（trueで常に通常）。
- 主な条件：test以外の変更file 3以下、test以外の変更行50以下（testはtestのdirectoryと`test_*`・`*_test.*`・`*.test.*`・`*.spec.*`。`FooTest.java`等のfileと行は数える。文書はtestのdirectoryの下でもfileを数える。testのfileも続く条件で1件ずつ見る）、削除・rename・binary・submodule・modeの変更・symlinkが無い、testの削除・skip化（数の純増）が無い、保護path（認証・権限・秘密・課金・個人情報、schema・永続化、公開API、依存・lockfile、CI・build・deploy・release、hook・権限の設定、Agentへの指示file、プロジェクトが宣言したpath）に触れない。
- 軽い道に乗るのは、testの領域の外にある文書（`.md`・`.txt`・`.rst`・`.adoc`。dotfileを除く。実行される`.mdx`はコードとして扱う）だけの変更である。コード・test runnerの設定・golden file・data・dotfile等を1つでも含む変更は、通常になる。どのコードのfileも、test runnerがtestの前に読むsetupになり得て（`jest.config.js`が指す`jest.setup.js`、karmaの`src/test.ts`等）、名前では見分けられない。名前や文に現れる語で読み分ける判定は漏れが続いた。testの領域のfile（testのdirectory・test名のfile・helper・`conftest.py`・`__mocks__`・`__snapshots__`・`testdata`・`e2e`・`cypress`・`node_modules`の下、pytestが既定でdoctestとして実行する`test*.txt`等）を足す・変える変更も、文書を含めて通常になる。READMEなど文書をdoctestとして実行するproject（`--doctest-glob`、Sphinxの`doctest`、Rustの`include_str!`で読むREADME等）は、名前では見分けられないので、その文書を`protectedPaths`に書く。`risk-check`はtestを実行しない。
- mergeでrelease・本番反映が起動する構成は`normal`にする。base側のworkflowは、`on:`のeventと、マージ先branch・変更pathに対する`branches`・`branches-ignore`・`paths`・`paths-ignore`を読み、このmergeで起動しないと確かめられたものを除く。`on:`を読み切れない場合、`tags`の条件や、branchの条件の無い`push`（tagのpushでも起動し、pathの条件は読まれない）、mergeでpathが変わり得る場合（1,000 commit以上、baseがfileやdirectoryを移した）、`workflow_run`・`release`・`pull_request`の`closed`等の起動しうるeventは`normal`のままにする。deployかどうかは本文の語からの推測で、漏れがある。外部サービス（Vercel・Netlify等）の自動反映も見えない。mergeで反映が起動する構成なら、プロジェクトが`deployOnMerge: true`を設定する。

## リスクの段

`risk-check`の出力の`tier`が段である。`path`（`light`・`normal`）とexit codeは上のとおりで、段は`normal`の中を分ける。

- `docs`：上の軽い道（独立レビューを省く）。
- `small`：test以外が少数のfile・行（既定5 file・100行。設定の`small.maxFiles`・`small.maxLines`）のコード・testの変更で、保護path（上の一覧と、hook・merge・削除を名に含むpath、`protectedPaths`）に触れず（testのfile・文書も、pathで保護pathに当たれば`normal`）、file の削除・rename・binary・modeの変更・symlink、testの削除・skip化が無い。testの変更・追加は含めてよい。mergeでdeployが起動する構成でも段は変わらない（レビューとCIは残る）。
- `table`：`small`のうち、保護pathのfileの変更が、baseの設定が宣言した表（`small.tables`：`{"path": "<file>", "name": "<変数名>", "effect": "narrow"}`）へliteral（文字列・数・正規表現・`${`の無いtemplate、それらの配列）を足すだけのもの。表の外の行の変更、表の項目を消す・変える変更、読めない形は`normal`。宣言するのは、項目が照合にだけ使われ、命令の読み方（どの分岐で判定するか）を選ばない表で、どの項目を足しても止める・確かめる範囲が広がるだけだとprojectが示せたものだけにする。項目によって判定の分岐が変わる表（wrapperの表、削除の道具の表等。既にある命令の名前を足すと、その命令が弱い分岐に移り得る）や、許可を広げる表は宣言しない（足す変更は`normal`のまま）。
- `normal`：それ以外。`small`・`table`の条件の理由は`tierReasons`に出る。

`small`・`table`の段では、初回の独立レビューを1回行い、Highが無ければ、MediumとLowは直してCIを通し、再確認をしない。Highが1つでもあれば通常どおり再確認する。mergeでは`merge-check ... --small --review-status <初回のstatus.json>`とする。`merge-check`はPRのHEADとmerge baseの差分とbaseの設定で段を計算し直し（Agentの申告は使わない）、段が`small`・`table`のどちらか（初回のHEADでの段と同じである必要はない）で初回にHighが無いときだけ、残ったMediumと初回の後の是正のcommitを受け付ける。段が`normal`なら`--small`は何も変えず、通常の規則で判定する。設定の`"small": false`か`enabled: false`で段を止める。Agentが通常の道へ上げるには`--small`を付けない。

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
