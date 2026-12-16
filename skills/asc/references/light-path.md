# 軽い道（小さく低リスクな変更で独立レビューを省く）

小さく低リスクな変更では、独立レビューを省いて提出・mergeできる。省けるのは、機械の判定とAgentの判断の両方が軽い道を許すときだけである。Agentにできるのは、通常の道へ上げることだけで、機械が通常と判定した変更を軽くできない。判定できないときは通常の道になる。

## 機械の判定

提出の直前に、branch全体の差分で判定する。

```sh
node /absolute/package/bin/asc-v05.mjs risk-check /absolute/worktree --base <base>
```

- 標準出力の1行目が判定（`ASC risk-check: path=light head=<短縮HEAD> digest=<digest> — …`、`path=normal — …`、未commitなら`uncommitted changes (N) — commit them, then run risk-check again; this result is not the decision`）で、light pathで全結果のJSONを一時directoryのfileに保存できたときは、標準出力はこの1行だけで、PRの1行に要る`head`・`digest`が分かる（そのpathを1行目の末尾に示す。`testLog`もそこにある）。保存できなかったときは、1行目の末尾が「JSONは2行目以降。」になり、JSONが2行目に出る。light以外もJSONが2行目以降である。`testCommand`のlogは端末へ出さず、一時directoryのfileに書き、そのpathを`testLog`に示す（一時directoryはrisk-checkでは消さない。OSの一時領域の掃除に任せる。worktreeの中を指す`TMPDIR`は使えない。未追跡fileとして`normal`になる）。
- `path`が`light`ならexit 0、`normal`ならexit 2で、`reasons`に理由が並ぶ。
- `--base`には、PRのマージ先と同じbranchを、最新に更新してから指定する。
- 未commit・未追跡の変更があると`normal`になる。commitしてから実行する。subdirectoryから実行しても、repositoryのtopで判定する。
- 判定に使う設定は、baseの`.agent-skill-chain/light-path.json`である。作業中の変更で有効にすることはできない。
- 軽い道は既定で有効である。設定のfileが無ければ有効、`{"enabled": false}`で無効になる。`enabled`にtrue・false以外の値があれば通常になる。`testCommand`が無ければ、文書だけの変更（`.md`・`.txt`・`.rst`・`.adoc`。実行される`.mdx`はコードとして扱う）だけが軽い道になる。出力の`config`に、読んだ設定の状態（absent・present・disabled・invalid）が出る。`absent`なら、`--base`を最新にしたかを確かめる。手元のbaseが古いと、merge先で止めた設定が見えない。mergeでは`merge-check --light`がPRのbaseで判定し直す。
- 設定のkey：`enabled`（既定true）、`testCommand`（argvの配列。shellを通さない。作業tree（未commitの変更を含む）を検証する命令にする：`review-run --pre-commit`はcommitの前に作業treeで実行し、commitしたtreeが同じならcommit後にその結果を使う。HEADやindexから対象を選ぶ命令（`git diff <base>..HEAD`で選ぶ等）は未commitの変更を見落とす）、`maxFiles`（test以外、既定3）、`maxLines`（test以外、既定50）、`protectedPaths`（正規表現の配列）、`reviewRequired`（trueで常に通常）、`deployOnMerge`（trueで常に通常）。
- 主な条件：test以外の変更file 3以下、test以外の変更行50以下（testはtestのdirectoryと`test_*`・`*_test.*`・`*.test.*`・`*.spec.*`。`FooTest.java`等のfileと行は数える。文書はtestのdirectoryの下でもfileを数える。testのfileも続く条件で1件ずつ見る）、削除・rename・binary・submodule・modeの変更・symlinkが無い、testの削除・skip化（数の純増）が無い、保護path（認証・権限・秘密・課金・個人情報、schema・永続化、公開API、依存・lockfile、CI・build・deploy・release、hook・権限の設定、Agentへの指示file、プロジェクトが宣言したpath。コードでは`store`・`db`等の永続化の名前も含む）に触れない。権限の判断を書いた行（role・owner・permission・access・editors・user・account等の語を含む行）を変えない。
- コードは、安全だと示せたときだけ軽い道になる。変更したfileごとに、変更前と変更後の全文（コメント・文字列を含む生の文）とpathを読み、認可（`canEdit`・`isAuthor`・visibility等）、サインイン・session・token・401・403、金額（税・価格・合計・丸めの対象等）、保存するデータ（schema・移行・直列化・SQL、`save`・`create`・`bulkCreate`・`insert`等の保存の名前。引数の形は見ない）を表す名前が1つでもあれば通常になる。変更した行から離れた箇所の名前でも同じである。識別子は`_`・camelCase・数字で分けて語として見る（`canvas`は`can`ではない）。日本語の名前（税・注文・費用・管理者・利用者・ログイン・保存・挿入等。英語の語の一覧に対応する語）は文のどこにあっても数える。名前の一覧は配布パッケージの`src/risk-check.mjs`の`LIGHT_NAMES`にある。読むのは変更したfileだけである。別のfileにある呼出し側（`canDelete`が呼ぶ比較の関数を変えた場合の`canDelete`等）や、一覧に無い語・他の言語の語は読まないので、それだけでは通常にならない。
- 読めないfile、全文が1 MiBを超えるfile、全文を得られない判定は通常になる。testの領域のfile（testのdirectory・test名のfile・helper・`conftest.py`・`__mocks__`・`__snapshots__`・`testdata`・`e2e`・`cypress`・`node_modules`の下等）を足す・変える変更は、形・状態によらず通常になる。軽い道が読むfileは、testの領域の外の文書（md・txt・rst・adoc）と、拡張子でわかるsource codeだけで、それ以外（test runnerの設定・golden file・data・dotfile等）は通常になる。軽い道は既存のtestの成功を根拠にするが、testのfileはそれを`testCommand`の成功のまま変えられるためである（期待値の変更・名前の結び直し・test double、testの横に置いたstubのmodule、自動で読まれる`conftest.py`・`TestMain`、新しいtestのfileの先頭での差し替え）。安全な形を読み分ける判定は漏れが続いた。testを足す変更は独立レビューを受ける。
- 文書だけの変更でなければ、設定の`testCommand`を`risk-check`が実行し、終了コード0を求める。実行の後にHEADや作業状態（未追跡を含む）が変わったら`normal`になる。`.gitignore`に無い成果物を出すtestCommandは使えない。
- mergeでrelease・本番反映が起動する構成は`normal`にする。workflowからの検出は推測で、漏れがある。外部サービス（Vercel・Netlify等）の自動反映も見えない。mergeで反映が起動する構成なら、プロジェクトが`deployOnMerge: true`を設定する。

## Agentが通常の道へ上げる条件

機械が`light`と判定しても、次のどれかに当たれば通常の道で独立レビューを行う。

- 公開の契約・保存の形・信頼境界・並行処理・外部送信・入力境界のエラー処理を変える。
- 受入条件をtestで確かめられない。owner判断の未決事項に依存する。影響範囲を説明できない。
- 実装中に範囲が広がった。CIの失敗の原因が自明でない。
- 利用者がレビューを求めた。

## 省いたときの担保

- 実testと、設定された必須CIの成功を確かめる。`merge-check`は`testCommand`を実行しない。必須CIにtestを含める。[必須checkが無い場合](merge-grant.md#必須checkが無い場合)は`--light`にも`--local-check <evidence>`を併用できる。
- 自己確認をする。差分の各行、データの整合、エラー処理、境界条件を見る。testを足したときは[4つの問い](implementation.md#テストを足すとき)に答える。
- 自己確認を独立レビューと呼ばない。
- PR（無ければ完了報告）に1行を残す：`ASC path=light / gate: risk-checkの結果 / tests / CI / diff digest / 自己確認`。digestは`risk-check`の`digest`を使う。HEADが変わったら`risk-check`をやり直し、`head`・`digest`とPRの行を合わせる。
- 軽い道では、独立レビューの依頼の準備（`review.md`・`review-request.md`・`host-session.md`）を読まない。

## merge

`merge-check`には`--review-status`・`--reviewed`の代わりに`--light`を付ける。`merge-check`は、PRのHEADとmerge baseの差分（fileの種類・modeはGitのtree）と、baseの設定で、軽い道を機械で判定し直す。Agentの申告は使わない。判定が`normal`なら、独立レビューを行ってから、初回から最後の再確認までの`status.json`を`--review-status`に渡してやり直す（baseが照合を必須にしていなければ`--reviewed`も使える）。その他のmergeの手順と許可の照合は、[許可されたmerge](merge-grant.md#許可されたmergeの直前)のとおりである。
