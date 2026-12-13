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
- 軽い道は既定で有効である。設定のfileが無ければ有効、`{"enabled": false}`で無効になる。`enabled`にtrue・false以外の値があれば通常になる。`testCommand`が無ければ、文書だけの変更（`.md`・`.mdx`・`.txt`・`.rst`・`.adoc`）だけが軽い道になる。出力の`config`に、読んだ設定の状態（absent・present・disabled・invalid）が出る。`absent`なら、`--base`を最新にしたかを確かめる。手元のbaseが古いと、merge先で止めた設定が見えない。mergeでは`merge-check --light`がPRのbaseで判定し直す。
- 設定のkey：`enabled`（既定true）、`testCommand`（argvの配列。shellを通さない）、`maxFiles`（test以外、既定3）、`maxLines`（test以外、既定50）、`protectedPaths`（正規表現の配列）、`reviewRequired`（trueで常に通常）、`deployOnMerge`（trueで常に通常）。
- 主な条件：test以外の変更file 3以下、test以外の変更行50以下（testはtestのdirectoryと`test_*`・`*_test.*`・`*.test.*`・`*.spec.*`。`FooTest.java`等のfileと行は数える。文書はtestのdirectoryの下でもfileを数える。testのfileも続く条件で1件ずつ見る）、削除・rename・binary・submodule・modeの変更・symlinkが無い、testの削除・skip化（数の純増）が無い、保護path（認証・権限・秘密・課金・個人情報、schema・永続化、公開API、依存・lockfile、CI・build・deploy・release、hook・権限の設定、Agentへの指示file、プロジェクトが宣言したpath）に触れない。権限の判断を書いた行（role・owner・permission・access・editors・user・account等の語を含む行）を変えない。pathに関係なく見る。識別子は`_`・camelCase・略語で分けて見る（`is_admin`・`userIsAdmin`・`RBACPolicy`）。`canEdit`等の`can`の複合語も含む。コメント行は見ない。保護pathのうちschema・永続化には、`store`・`storage`・`db`・`dao`と、`db`で終わる名前（`mongodb`・`userDb`）を含む。短い語（auth・acl・access・member・api・lock・store）はpathのどこにあっても拾い（`ACLs`・`restapiclient`）、別の語と分かるもの（author・oracle・accessibility・remember・capital・rapid・clock・block・storefront・restore・AppStore等）だけを除く。
- 変更行を囲む宣言・ブロックの行（`function canDelete(user, doc) {`の中の`return true`）も見る。囲む行では、誰についての処理かを表すだけの語（user・account・editor・viewer・staff等）を数えず、visible・visibilityを加える。HTML・JSXの要素を開く行では、表示・宛先の属性の文字列（href・src・alt・title・class・id・placeholder・`aria-*`・`data-*`）と、小文字の要素の`role="…"`を読まない。
- 次のコードの変更も通常になる（testのfileと文書は除く）。
  - サインイン・session・token・拒否：login・session・token・authenticated等の語、`signIn`・`isLoggedIn`のような2語の書き方、`Unauthorized`等の`un`を付けた語、数値の401・403を書いた行と、それを囲む行の中。
  - 金額：tax・price・discount・fee・currency等の語がpath・変更行・囲む行にある変更。amount・total・rate・balance・cart・shipping等の語がある場合は、丸め・乗除算・小数を書いた行の変更と、加減算・数値・大小比較を書いた行の変更（語が同じ行・path・囲む行にあるとき。`total += 1`・`total++`のような1ずつの増減と、0・1だけの数値は除く）。
  - 保存するデータ：schema・migrate・serialize等の語、保存のAPI・SQL文、fileへの書込みと直列化の組、保存の呼出しの引数（名前にsave・insert・update・write・put等を含む呼出しで、引数にobject・配列を書くか直列化するもの。`set`は直列化と組のときだけ）。受け手のある`.create(`・`.add(`・`.set(`・`.values(`で引数がobject・配列・名前付き引数で始まるもの（`prisma.post.create({…})`・`docRef.set({…})`・`Post.objects.create(title=t)`。`createElement`・`Set#add(x)`・`Map#set(k, v)`・`push`は除く）、`createMany`・`bulkCreate`・`setDoc`・`addDoc`等、同じ行で作った記録への保存（`new Post({…}).save()`）。`schema`・`migrate`・`serialize`の宣言や`toJSON`の中、保存の呼出しの引数の中。`save`・`write`・`insert`・`store`・`persist`等の宣言の中は、同じ宣言の変更行・囲む行にobject・配列か保存の書込みがあるとき、またはその宣言の本体がfile・直列化・保存の呼出しで書き込むときだけ（`writeUsage`・`insertBanner`の中の文言は軽い道のまま）。
- 語と書き方の形で見るので、漏れがある（英数字でない識別子、字下げの無いコード、一覧に無い語、文字列の値だけで決まる判断等）。逆に、表示の文言や件数の計算が通常になることもある（`allowedTypes`の検査の中の文言、`Math.ceil(total / size)`）。語と形で決められない変更は通常の道にする。
- 文書だけの変更でなければ、設定の`testCommand`を`risk-check`が実行し、終了コード0を求める。実行の後にHEADや作業状態（未追跡を含む）が変わったら`normal`になる。`.gitignore`に無い成果物を出すtestCommandは使えない。
- mergeでrelease・本番反映が起動する構成は`normal`にする。workflowからの検出は推測で、漏れがある。外部サービス（Vercel・Netlify等）の自動反映も見えない。mergeで反映が起動する構成なら、プロジェクトが`deployOnMerge: true`を設定する。

## Agentが通常の道へ上げる条件

機械が`light`と判定しても、次のどれかに当たれば通常の道で独立レビューを行う。

- 金額の計算（税・値引き・丸め・通貨・請求等）、認可の判断、保存済みデータの形・移行を変える。機械の判定が語で拾えなかった場合も上げる。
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
