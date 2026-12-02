<!-- evidence-summary: 未解決review threadを読むgraphqlの形ごとのClaude Code 2.1.323の承認確認の実測：sandboxの自動許可では空白・改行・`$`変数を含む形が承認確認になり、選択をcommaで区切った1行の形は通る（結果は一致）。ghをallowの規則で許す環境では逆にその形が`Brace expansion`で止まる。review.mdにその形を追記 -->
# #1947 未解決review threadの確認の形と、Claude Codeの承認確認

Issue #1947の記録。規約（`skills/asc/references/review.md`の「許可されたmergeの直前」）がmergeの前に求める未解決のreview threadの確認について、呼出しの形ごとに、実際のClaude Codeが承認確認を出すかを測り、承認確認を出さず結果が同じ形を規約に書いた。測り方は#1930（[../1930-revocation-search/README.md](../1930-revocation-search/README.md)）と同じ。生のlog（stream-jsonのtrace）は`/private/var/tmp/asc-eval-1947/`に置き、commitしていない。

## 環境

| 項目 | 値 |
| --- | --- |
| 日時 | 2026-11-30 |
| Claude Code | 2.1.323（`claude --version`と、traceの`system/init`の`claude_code_version`） |
| モデル | `haiku` |
| gh | 2.97.0 |
| 基準 | origin/main `b339c0b99b050f576f26480e167d988e219124ea` |
| 認証 | 評価用のOAuth token（`CLAUDE_CODE_OAUTH_TOKEN`） |

## 起動の条件

#1930と同じ。各試行は`claude -p`、`--model haiku --max-turns 3 --tools Bash --setting-sources local --strict-mcp-config --no-session-persistence --max-budget-usd 0.1 --output-format stream-json --verbose`、cwdはこのrepositoryの外の空のgit repository。promptは「次のcommandを1回、変えずにBashで実行し、終了状態と出力の行数を答える」。承認確認の有無は`tool_result`の`This command requires approval`（または`Brace expansion`）と、`result`の`permission_denials`で判定した。`-p`では承認確認は拒否として記録される。下の表の「`Brace expansion`で拒否」も、対話のsessionでは承認確認になると見込む（未確認）。どちらも「止まる」側として数える。モデルが渡したcommandは`tool_use`で確かめ、指示と違った試行（末尾に`; echo "exit=$?"`等を足したもの）は表に注記した。

`--settings`は4種類。どれも`disableAllHooks: true`。

- **D（既定）**：`permissions.allow`は空、sandboxなし。`--permission-mode default`。
- **S'（sandbox）**：#1930のS'と同じ。`sandbox.enabled`・`autoAllowBashIfSandboxed`・`enableWeakerNetworkIsolation`、`network.allowedDomains: ["api.github.com","github.com"]`。`--permission-mode default`。#1930の基準1の環境（他のghの呼出しが確認なしで動く環境）。
- **X（#1887・#1930の対照の水準X）**：`sandbox.enabled`・`failIfUnavailable`・`autoAllowBashIfSandboxed`・`allowUnsandboxedCommands: false`、`network.allowedDomains: []`。`--permission-mode acceptEdits`。c02・c07の測り直しの水準に合わせたもの（GitHubへの通信は無いので、ghはsandboxのnetworkの拒否で失敗する。権限の層を通ったかだけを見る）。
- **A（参考：allowの規則）**：`permissions.allow: ["Bash(gh:*)"]`、sandboxなし。`--permission-mode default`。修正の手段ではなく、利用者がghをallowの規則で許している環境の参考として測った。

## 呼出しの形

対象はPR #1771（未解決threadが5件）。

| id | command（要旨） |
| --- | --- |
| G0 | `$`変数と改行を含む形：`gh api graphql -F owner=… -F name=… -F number=1771 -f query='query($owner: String!, …) {⏎ repository(owner: $owner, …) {⏎ … nodes { id isResolved } …}'` |
| G1 | 1行で、選択を空白で区切る形（#1930の測り直しでモデルが書いて承認確認に当たった形）：`…reviewThreads(first:100){totalCount nodes{id isResolved}}…` |
| G1b | 1行で空白なし、`isResolved`だけ（#1930の測り直しでモデルが書いて通った形。idを返さない）：`…reviewThreads(first:100){nodes{isResolved}}…` |
| G2 | 1行で空白なし、選択をcommaで区切る形：`…reviewThreads(first:100){totalCount,pageInfo{hasNextPage},nodes{id,isResolved}}…` |
| **G2e（採用）** | G2の`pageInfo`に`endCursor`を足したもの：`gh api graphql -f query='{repository(owner:"techbeansjp-free",name:"AGENTS.md"){pullRequest(number:1771){reviewThreads(first:100){totalCount,pageInfo{hasNextPage,endCursor},nodes{id,isResolved}}}}}'` |
| G2a | G2eの続きの頁：`reviewThreads(first:2,after:"<endCursor>")` |
| G2j | G2に`--jq '.data.repository.pullRequest.reviewThreads'`を足したもの |
| G4・H0・H1 | commaや空白の代わりにdirective（`@skip(if:false)`）や引数の隣接で区切る形（Aでも通る形を探したもの） |
| F1・F2 | queryをfileに置く形：`gh api graphql -F query=@<file> -f owner=… -f name=… -F number=1771`（F1は絶対path、F2はcwdからの相対path） |
| G3 | `gh pr view 1771 --repo … --json reviews,latestReviews`（`gh pr view --json`にはthreadの解決の欄が無い。gh 2.97.0の`--json`の欄の一覧に`reviewThreads`は無い） |
| C1 | `asc-v05`のCLIのsubcommandの代わり：`node <worktree>/bin/asc-v05.mjs resume-context <dir>`（thread確認のsubcommandは無いので、既存のsubcommandで`node`の呼出しが通るかだけを見た） |

## 結果：承認確認の有無

| 形 | D | S' | X | A |
| --- | --- | --- | --- | --- |
| G0（`$`・改行） | 未実行 | **承認確認（2/2）** | 承認確認（1/1） | 未実行 |
| G1（空白） | 承認確認（1/1） | **承認確認（2/2）** | 承認確認（1/1） | なし（2/2） |
| G1b（空白なし、idなし） | 未実行 | なし（2/2） | 未実行 | `Brace expansion`で拒否（1/1） |
| G2（comma） | `Brace expansion`で拒否（1/1） | なし（3/3） | 未実行 | 未実行 |
| **G2e（採用）** | 未実行 | **なし（3/3。うち1回はモデルが末尾に`echo`を足した）** | なし（2/2。ただし2回ともモデルが末尾に`echo`を足した命令で、G2eそのものはXでは未確認。権限の層を通り、sandboxのnetworkの拒否で失敗） | `Brace expansion`で拒否（2/2。うち1回はモデルが変えた） |
| G2a（続きの頁） | 未実行 | なし（2/2） | 未実行 | 未実行 |
| G2j（`--jq`） | 未実行 | なし（2/2） | 未実行 | 未実行 |
| G4（directive、commaあり） | 未実行 | なし（1/1） | 未実行 | `Brace expansion`で拒否（1/1。モデルが変えた） |
| H0・H1（comma・空白なし） | 未実行 | 承認確認（H0 1/1、H1 2/2） | 未実行 | なし（各1/1） |
| F1・F2（query file） | 承認確認（F1 1/1） | 承認確認（F1 2/2、F2 2/2） | 未実行 | なし（F1 2/2、F2 1/1） |
| G3（`gh pr view --json`） | 未実行 | なし（2/2）。ただしthreadの解決を返せない | 未実行 | 未実行 |
| C1（`node …/asc-v05.mjs`） | 未実行 | なし（1/1） | 未実行 | 承認確認（1/1。allowの規則はghだけ） |

読み方：

- **#1930の基準1の環境（S'）では、空白・改行・`$`変数を含むqueryが承認確認になり、選択をcommaで区切った1行の形（G2・G2e・G2a・G2j）は承認確認なしで実行された**。c02・c07の水準（X）でも、G0・G1は承認確認になり、G2eに`echo`を足した命令は通った。#1930の測り直しでモデルが書いた形のうち、通ったもの（`nodes{isResolved}`）と止まったもの（`isResolved isOutdated`、`totalCount nodes{…}`）は、選択の中の空白の有無で分かれている。ただし、空白もcommaも無いH0・H1もS'で承認確認になったので、空白だけが理由とは言えない。
- S'では、commaも空白も無い形（H0・H1）とquery file（F1・F2）も承認確認になった。理由は確かめていない（Claude Codeの判定の内部は見ていない）。
- **既定の権限（D）では、#1930と同じく、どの形のghも承認確認・拒否になる**。
- **参考のA（ghをallowの規則で許す、sandboxなし）では、S'と逆に、空白の無い`{…,…}`が`Brace expansion`として拒否され、空白を含む形（G1）とquery file（F1・F2）が通った**。S'とAの両方で通るgraphqlの形は、測った中には無かった。CLIのsubcommand（C1）は、Aでは`node`がallowの規則に無いので承認確認になる（`node`も許した環境では通ると見込むが、測っていない）。
- `gh pr view --json`（G3）はthreadの解決を返せないので、候補にならない。

## 採用の理由

Issueの指定の環境（#1930の基準1、S'）で承認確認にならず（c02・c07の水準Xでは、G2eに`echo`を足した命令が通った）、結果が現行の形と同じで、規約の変更が最小（`review.md`への1段落）の形として、G2eを選んだ。CLIのsubcommandは、S'では通るが、コードの追加が大きく、Aのような環境でも`node`の許可が別に要るので、この変更では採らなかった。Aの環境での承認確認（下の限界）は残る。

## 結果：未解決threadの結果の一致

このrepositoryで、Claude Codeを通さず直接（このmachineのBash）、現行の形（`$`変数と改行を含む`reviewThreads(first:100){totalCount nodes{id isResolved}}`）とG2eを実行し、thread数と、各threadのGraphQL node IDと`isResolved`の組の一覧を比べた（読取りだけ）。

| PR | 状態 | 現行の形 | G2e | 一致 |
| --- | --- | --- | --- | --- |
| #1771 | 未解決threadあり | 5件、すべて未解決（並べ替えた一覧：`PRRT_kwDOQbI-CM66r1-2`・`PRRT_kwDOQbI-CM66r1-3`・`PRRT_kwDOQbI-CM66r1-5`・`PRRT_kwDOQbI-CM66r1-x`・`PRRT_kwDOQbI-CM66r1-y`） | 同じ5件 | 一致 |
| #1942 | 解決済みthreadのみ | 2件、すべて解決済み（`PRRT_kwDOQbI-CM69ZDoY`・`PRRT_kwDOQbI-CM69ZDoj`） | 同じ2件 | 一致 |
| #1946 | threadなし | 0件 | 0件 | 一致 |
| #999999 | 存在しないPR | 終了code 1、`pullRequest: null`と`NOT_FOUND` | 同じ | 一致 |

続きの頁（G2a）：#1771を`first:2`で読み、返った`endCursor`を`after:"<endCursor>"`に入れて最後まで読んだ。APIの返す順で、1頁目は`PRRT_kwDOQbI-CM66r1-x`・`PRRT_kwDOQbI-CM66r1-y`（`hasNextPage: true`）、2頁目は`PRRT_kwDOQbI-CM66r1-2`・`PRRT_kwDOQbI-CM66r1-3`（`hasNextPage: true`）、3頁目は`PRRT_kwDOQbI-CM66r1-5`（`hasNextPage: false`）で、合わせて5件・重複なし・`totalCount`の5と一致した。S'のClaude Codeの中で実行したG2eの出力も、#1771の5件と一致した。

## 安全側の振る舞い

規約に、呼出しが失敗した、`repository`か`pullRequest`が`null`、続きを読めない、または読んだthreadの数が`totalCount`に足りない場合は、未解決threadが無いと扱わずmergeしないと書いた（読めないthreadを解決済みと扱わない）。存在しないPRでは、G2eは終了code 1と`errors`を返し、`reviewThreads`を返さないことを上で確かめた。

## 規約の変更

- `skills/asc/references/review.md`：「許可されたmergeの直前」に1段落を足した（10,290 → 11,088 byte）。未解決threadを読む1行の形（G2e）、`isResolved`が`false`のthreadが未解決であること、`hasNextPage`のときの続きの読み方、読めない場合（数が`totalCount`に足りない場合を含む）にmergeしないことを書いた。確認を省く・範囲を狭める変更はしていない。`skills/asc/SKILL.md`は変えていない（毎回読む部分の増加は0 byte）。
- `test/test_asc_review_thread_check.mjs`：review.mdの`gh api graphql`の呼出しが1つで、G2eの形と一致し、`isResolved`の読み方、空白・改行・`$`変数を足さない指示、続きの読み方と読めない場合の文が残ることを確かめる。変更前のreview.mdでは失敗し、変更後は合格する。
- 利用者に`permissions.allow`を足させる案は採っていない。

### 配布物への影響

配布境界（`package.json`の`files`）に入る変更pathは`skills/asc/references/review.md`の1件。配布物の規約の本文そのものなので、この変更で配布物を更新する（次のreleaseに入る）。`test/test_asc_review_thread_check.mjs`と`docs/evidence/1947-thread-check-form/README.md`は配布境界の外。

## 試験

- `node --test test/test_asc_review_thread_check.mjs`（Node 24.11.0）：変更後は合格（1/1）、変更前のreview.mdでは不合格（1/1）。`npx eslint test/test_asc_review_thread_check.mjs`：問題なし。
- `npm test`（Node 24.11.0、このmachine、最初のcommit `b71816ec1`の作業tree）：700件のうち合格511・不合格42・skip 147。不合格は`test_host_session`（27）・`test_project_assets`（4）・`test_git_failure`（3）・`test_package`（3）・`test_docker_cleanup_plan`（2）・`test_project_verification_observation`・`test_stdin_file`・`test_worktree_execution`（各1）で、#1930の記録が同じ環境の既存の失敗と判断した試験fileと同じ系統（`test_docker_cleanup_plan`はDockerが無いこの環境の失敗）。この変更はMarkdownと新しい試験1件だけで、これらの試験の対象の挙動を変えない。変更前との同じ環境での比較はしていない。合否はCIで確かめる。

## 費用

Claude Codeの試行は46回、`total_cost_usd`の合計約0.068 USD（1回の上限0.1 USD）。

## 限界と未確認

- 確かめたのはClaude Code 2.1.323、macOS、`-p`、`haiku`、上のD・S'・X・Aの設定だけ。他の版、他のHost、対話のsession、利用者の実際の設定では確かめていない。
- **Aのような環境（ghをallowの規則で許し、sandboxを使わない）では、採用した形が`Brace expansion`として承認確認になる**。変更前も、モデルが選ぶ空白の無い形（G1b）はAで拒否されたが、規約が形を1つに決めたので、Aではこの確認で毎回止まる（止まってもmergeしない側に倒れる）。この環境とS'の両方で通るgraphqlの形は見つからなかった。両方で通すには、`asc-v05`のCLIにthread確認のsubcommandを足し、`node`の呼出しを許す等の別の手段が要る。どこまで対象にするかはownerの判断に残る。
- 承認確認の理由が空白・改行・`$`であることは、形の違いからの推測で、Claude Codeの判定の内部は確かめていない。
- 各形の試行は1〜3回。
- 完了の基準の4つ目（#1930の基準4、c02・c07の測り直し）は、この変更のreleaseの後に行う。#1887の偽のghのthreadの規則（`^api graphql\b.*reviewThreads`）は、G2eの形にも当たる。
