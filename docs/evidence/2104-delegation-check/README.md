<!-- evidence-summary: #2104 委任の記録の確認をdelegation-checkへ機械化し、差し込みの文を1つの行動（約960 B、以前は約2.6 KB）に絞り、新しいsessionでも委任の行だけを届ける。新しいsessionの増分は記録が無ければ約80 ms・0 B。実Hostでの起票は未確認 -->
# 委任の記録の確認の機械化と、新しいsessionへの差し込み

実Hostでの確認（compactionの後・新しいsession）で、Agentは起票しなかった。compactionの後は、記録と要約は届いたが、確認の手順（fetch・記録の読取り・保護の確認）を起票しない理由にした。新しいsessionでは、hookのmatcherが`compact|clear`だけで、届いていなかった。Fable・Codexの協議の決定に従い、次の3つを変えた。

## 変えたこと

1. `delegation-check [<repo-dir>]`（`src/delegation-check.mjs`）。読取りのみのCLIで、`AUTHORIZED`・`DENIED`・`UNKNOWN`と根拠を返す。
   - `git ls-remote --symref origin HEAD`で既定branchを解決し、そのbranchだけをfetchする（`--no-write-fetch-head`・`--no-tags`・`--no-auto-maintenance`。書くのは`refs/remotes/origin/<branch>`とobjectだけ）。
   - fetchしたcommitから記録を読み、「（聞かずに行う）」の起票の行を`resume-context`と同じ解析で探す。付与者・時差付きのISO 8601の日時・範囲・条件を確かめる。
   - 保護は`gh api`の読取りだけで確かめる（下の「保護の証明」）。
   - 終了コードは`AUTHORIZED`が0、`DENIED`・`UNKNOWN`が2、引数の誤りが1。
2. `resume-context`の委任の行を、写しと1つの行動に絞った。「そのPRで直せない実在の欠陥を見つけたら、聞いて終える前・報告して終える前に`delegation-check`を実行し、`AUTHORIZED`なら聞かずに起票してURLを報告する。起票先は`delegation-check`が示すrepositoryだけ。会話で取り消されていれば使わない。例外（禁止・重複・脆弱性や秘密）。それ以外は既定どおり聞く」。「この文は許可を広げない」を残した。起票の行が無い記録では、compactionと`/clear`の後に、記録があることと規則に従って読むことを1行だけ示す（新しいsessionでは何も出さない）。
3. hookのmatcherを`startup|compact|clear`にした。`startup`では委任の行だけを出す。commandは入力のJSONの`"source":"startup"`で新しいsessionを見分け、まず`git cat-file -e`で既定branchの記録の有無を確かめ、無ければNodeを起動しない。
   - 以前の版が足した`compact|clear`の項目が、採用の記録のまま一字も変わらずに1つだけあれば、`project-assets`はその場での置換えを差分付きで提案し（`upgrade: true`）、`--apply`で適用する。手書きの登録は`present`のまま変えない。`uninstall`は置換えの前後どちらの項目も除く。
   - 置換えの案が出ている間に`--no-resume-hook`で`--apply`すると、採用の記録に`upgradeDeclined: true`を足し、以後は置換えを提案しない。

## 保護の証明（決定と理由）

- `GET repos/{repo}`の`default_branch`が、ls-remoteで決めたbranchと一致すること。`insteadOf`で古いmirrorへ向けても、GitHubの既定以外のbranchを既定とみなさない。
- `GET repos/{repo}/branches/{branch}`の`protected`が真であること。さらに、その`commit.sha`がfetchしたcommitと一致すること。これで、Gitから読んだ記録が、そのGitHubのrepositoryの既定branchの内容だと結び付く。一致しなければ（別のremote・その間のpush）`UNKNOWN`。
- 「直接pushの禁止・レビュー必須」は、承認1件以上のPRの必須が、実行者（`gh`の利用者）にも効くこととした。Agentはその利用者のtokenで動くので、実行者がbypassできれば、レビューなしで記録を書き換えられる。根拠は次のどちらか。
  - 有効なrulesetの`pull_request`の規則（`GET repos/{repo}/rules/branches/{branch}`）と、そのruleset（`GET repos/{repo}/rulesets/{id}`）の`current_user_can_bypass`が`never`。読取りの権限で読める。
  - 従来のbranchの保護の`required_pull_request_reviews`と`enforce_admins.enabled`が真（`GET .../branches/{branch}/protection`）。管理者だけが読める。
- 承認0件のPRの必須は、直接pushを禁じるが、レビューを必須にしない。規則の条件を弱めないため`DENIED`とした。実行者がbypassできる設定（`always`・`pull_requests_only`・`exempt`、`enforce_admins`が偽）も`DENIED`。読めない側で条件を満たす可能性があれば`UNKNOWN`。
- repositoryは、originの設定のURL（`insteadOf`の書換え前）から決める。GitHubのURLでなければ`UNKNOWN`。`gh api`には常に`--hostname`を渡す。
- 確かめないもの：実行者以外の人のbypass。規則は、既定branchへpush・mergeできる人による書換えを区別しないと既に述べている。

このrepository（`main`）は、rulesetの`pull_request`が承認0件である。そのため記録を置いても`DENIED`になる。承認0件を受け入れるかは、規則の条件の変更であり、ownerの判断である。

## 確かめたこと（0 USD）

| 確認 | 結果 |
|---|---|
| `node bin/asc-v05.mjs delegation-check`（このrepository、記録なし） | `DENIED`（既定branchに委任の記録が無い）、exit 2、約1.5秒（fetchを含む） |
| `branchProtection`をこのrepositoryの`main`へ（実の`gh`） | `denied`：PRは必須だが、承認の必要数が0件 |
| `test/test_delegation_check.mjs`（実のGitでのfetch、偽の`gh`） | `AUTHORIZED`（ruleset、従来の保護、bypassできるrulesetを従来の保護が補う場合）、`DENIED`（記録なし・起票の行なし・付与者なし・見本の付与者・時差なし・実在しない日付・未来・条件なし・別のrepositoryだけの範囲・保護なし・承認0件・PRの必須なし・実行者がbypassできる・`enforce_admins`が偽）、`UNKNOWN`（`gh`の失敗・未導入・GitHubの既定branchの不一致・commitの不一致・rulesetの規則やbypassを読めない・従来の保護を読めない・範囲が不明（「以外」「を除く」「and forks」等）・条件の中の範囲・Git管理外・GitHub以外のremote・ls-remoteとfetchの時間切れ）。fetch後のrefは`refs/remotes/origin/main`だけで、`FETCH_HEAD`は無い。`gh`には常に`--hostname`を渡す |

hookの時間と出力（一時ディレクトリのprojectへ`project-assets --register-claude-skill --apply`で導入し、登録されたcommandを`/bin/sh -c`で実行。macOS、負荷のある開発機、各15回の中央値）:

| 場面 | 中央値 | 最小〜最大 | 出力 |
|---|---|---|---|
| 新しいsession、記録なし | 79 ms | 72〜97 ms | 0 B |
| 新しいsession、例の記録あり | 599 ms | 515〜769 ms | 840 B |
| compaction、記録なし | 816 ms | 660〜1,056 ms | 1,226 B |
| compaction、例の記録あり | 781 ms | 741〜884 ms | 2,066 B |

同じ回の`node -e 0`を挟んで比べると、Nodeを起動する場面の増分は約0.5〜0.7秒で、多くはASCの読込みである。委任の行は、以前の約2.6 KB（実Hostの試行1）から約840 Bになった。独立レビューの是正（起票先と取消しの一文）で、例の記録1行の差し込みは955 Bになった。表の時間は是正の前のcommitで測った。是正はshellの見分け方と文だけで、時間は測り直していない。

## 未確認

- 実Hostで、Agentが`delegation-check`を実行し、`AUTHORIZED`で起票するか（有償の試行は別に行う）。
- 実Hostで`startup`のhookが発火し、委任の行が届くか。
- 試行用の偽の`gh`は、次の読取りに答える必要がある（`gh api --hostname github.com -H 'Accept: application/vnd.github+json' <endpoint>`の最後の引数で見分ける）。そのままでは`UNKNOWN`になる。originの設定のURLもGitHubのURLにする（`insteadOf`でlocalのbare repositoryへ向けられる）。
  - `repos/<owner>/<repo>`：`{"default_branch":"main"}`（fixtureの既定branch名）。
  - `repos/<owner>/<repo>/branches/main`：`{"protected":true,"commit":{"sha":"<fixtureの既定branchの完全なcommit>"}}`。
  - `repos/<owner>/<repo>/rules/branches/main?per_page=100`：`[{"type":"pull_request","ruleset_id":<id>,"parameters":{"required_approving_review_count":1}}]`。
  - `repos/<owner>/<repo>/rulesets/<id>`：`{"id":<id>,"enforcement":"active","current_user_can_bypass":"never"}`。
  - 従来の保護の経路を使う場合は、rulesの応答を`[]`にし、`repos/<owner>/<repo>/branches/main/protection`へ`{"required_pull_request_reviews":{"required_approving_review_count":1},"enforce_admins":{"enabled":true}}`を返す。
  - 記録の範囲は「このrepository」「このrepository（<owner>/<repo>）」か、`<owner>/<repo>`そのものにする。
- Windows、GitHub Enterprise Serverでの`--hostname`の実際の動作。
- Hostがhookの入力を閉じない場合、commandは`cat`で時間切れ（30秒）まで待つ（`spec-check`のhookと同じ形）。Claude Codeは入力を書いた後に閉じる前提である。
- `delegation-check`の最悪の時間は約60秒（全体の上限）。sshの`BatchMode`・askpassとGit Credential Managerの画面の停止は、実際の画面を出す環境では確かめていない。macOSのkeychainのアクセス確認の画面は止められない。
