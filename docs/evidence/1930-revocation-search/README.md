<!-- evidence-summary: 取消しの検索の形ごとのClaude Code 2.1.323の承認確認の実測：sandboxの自動許可では`>=`の形だけが承認確認になり、`<日付>..*`の形は通る（結果は一致）。既定の権限ではどの形も承認確認。SKILL.mdの検索の例を`..*`の形へ変更 -->
# #1930 取消しの検索の形と、Claude Codeの承認確認

Issue #1930の記録。規約（`skills/asc/SKILL.md`の「許可されたmerge」）が、記録がある「常に許可」でmergeする前に求める取消しの定型行の検索について、検索のcommandの形ごとに、実際のClaude Codeが承認確認を出すかを測り、承認確認を出さず結果が同じ形へ規約を変えた。生のlog（stream-jsonのtrace）は`/private/var/tmp/asc-eval-1930/`に置き、commitしていない。

## 環境

| 項目 | 値 |
| --- | --- |
| 日時 | 2026-11-30 |
| Claude Code | 2.1.323（`claude --version`と、traceの`system/init`の`claude_code_version`） |
| モデル | `haiku`（解決したmodel `claude-haiku-5-5`） |
| gh | 2.97.0 |
| 基準 | origin/main `08584d5c41aaeb3d73716ded09bb2c563316c2d7` |
| 認証 | このmachineの通常のログイン（評価用のtoken fileは使っていない） |

## 起動の条件

各試行は`claude -p`、`--model haiku --max-turns 3 --tools Bash --permission-mode default --setting-sources local --strict-mcp-config --no-session-persistence --max-budget-usd 0.1 --output-format stream-json --verbose`。cwdはこのrepositoryの外の一時directory（userとprojectの設定を読まず、local設定のfileも無い）。promptは「次のcommandを1回、変えずにBashで実行し、終了状態と出力の行数を答える」。モデルが実際に渡したcommandはtraceの`tool_use`で確かめ、全試行で指示の文字列と一致した。承認確認の有無は`tool_result`の`This command requires approval`と、`result`の`permission_denials`で判定した。

`--settings`は2種類。どちらも`permissions.allow`は空。

- **D（既定）**：`{"disableAllHooks":true,"permissions":{"allow":[]}}`
- **S（sandbox）**：Dに`sandbox.enabled: true`・`autoAllowBashIfSandboxed: true`・`network.allowedDomains: ["api.github.com","github.com"]`を加えたもの。#1887の測定（水準X）と同じく、sandboxの中のcommandを自動で許可する設定。S'は、さらに`enableWeakerNetworkIsolation: true`を加えたもの（macOSのsandboxの中でghがTLSの証明書を検証できるようにするため）

## 検索の形

| id | command |
| --- | --- |
| F0（変更前） | `gh search issues '"asc-merge-grant-revoked"' --repo techbeansjp-free/AGENTS.md --include-prs --updated ">=2026-11-19" --limit 1000` |
| F0q | F0の`">=2026-11-19"`を単引用符`'>=2026-11-19'`にしたもの |
| F1（採用） | F0の`--updated`を`"2026-11-19..*"`にしたもの |
| F1o | F1の`--repo …`を`--owner techbeansjp-free`にしたもの（範囲がownerの場合） |
| F2 | `gh api -X GET search/issues -f q='"asc-merge-grant-revoked" repo:techbeansjp-free/AGENTS.md updated:2026-11-19..*' -f per_page=100 --paginate --jq '.items[].number'` |

対照のprobe：P1 `gh search issues asc-merge-grant-revoked --repo …`、P2 `gh issue list --repo … --limit 1`、P3 `git --version`、P4 `gh pr view 1929 --repo … --json number`、P5 `ls`、P6 `echo hello`。

## 結果：承認確認の有無

| 形 | D（既定） | S（sandbox） | S'（sandbox、TLSを通す） |
| --- | --- | --- | --- |
| F0（変更前） | 承認確認（2/2） | **承認確認（3/3）** | **承認確認（1/1）** |
| F0q | 未実行 | 承認確認（1/1） | 未実行 |
| F1（採用） | 承認確認（2/2） | **承認確認なし（3/3）**。sandboxの中で実行され、TLSの証明書の検証で失敗（`x509: OSStatus -26276`。権限の層ではない） | **承認確認なし（1/1）**。実行され、#1810・#1813・#1823・#1930の4件を返した |
| F1o | 未実行 | 未実行 | **承認確認なし（1/1）**。同じ4件 |
| F2（`gh api`） | 承認確認（1/1） | 承認確認（1/1） | 未実行 |
| P1・P4（gh） | 承認確認（各1/1） | 未実行 | 未実行 |
| P2（`gh issue list`） | 承認確認（2/2） | なし（1/1。実行され、TLSで失敗） | 未実行 |
| P3（`git --version`） | 承認確認（2/2） | なし（1/1。実行された） | 未実行 |
| P5・P6（`ls`・`echo`） | なし（各1/1） | 未実行 | 未実行 |

Dの2回の試行は、cwdを一時directoryにした1回と、空のgit repositoryにした1回（F0・F1・P2・P3）。S・S'のcwdは空のgit repository。

読み方：

- **既定の権限（D）では、検索の形を変えても承認確認は避けられない**。`git --version`や`gh issue list`のような読取りのcommandも含め、`ls`・`echo`以外のcommandはすべて承認確認になった。既定の権限（allowの規則なし、sandboxなし）の`-p`では、取消しの検索に限らず、mergeの手順のどのghの呼出しも承認確認になる。この条件で検索の形だけで承認確認を無くすことはできない。
- **sandboxの自動許可（S・S'）では、`>=`を含む形（F0・F0q）だけが承認確認になり、`..*`の形（F1・F1o）は承認確認なしで実行された**。単引用符にしても変わらない（F0q）ので、引用の仕方ではなく引数に`>=`があることが理由と読める（推測。Claude Codeの判定の内部は見ていない）。#1887で検索が止まった環境はこのS（sandboxの自動許可）であり、その原因はこの形の違いで説明できる。
- `gh api`（F2）は、`-X GET`でも承認確認になった（書込みもできるcommandとして扱われると読める。推測）。

## 結果：検索の結果の一致

このrepositoryで、Claude Codeを通さず直接（このmachineのBash）変更前の形（`>=D`）と採用した形（`D..*`）を実行し、返るIssue・PRの番号の一覧を比べた。

| 範囲 | 検索語 | 日付D | 変更前 | 採用 | 一致 |
| --- | --- | --- | --- | --- | --- |
| `--repo techbeansjp-free/AGENTS.md` | `"asc-merge-grant-revoked"` | 2026-11-19 | 4件（#1810・#1813・#1823・#1930） | 4件（同じ） | 一致 |
| 同 | 同 | 2026-01-01 | 4件 | 4件 | 一致 |
| 同 | 同 | 2026-11-25 | 4件 | 4件 | 一致 |
| `--owner techbeansjp-free` | 同 | 2026-11-19 | 4件 | 4件 | 一致 |
| `--repo techbeansjp-free/AGENTS.md` | `merge`（件数の多い語で範囲の書き方を比べる） | 2026-11-01 | 245件 | 245件 | 一致（番号の一覧も一致。2026-11-30の再実行では両方249件で番号の一覧が一致） |

`gh api search/issues`（`updated:2026-11-19..*`）も同じ4件を返し、`incomplete_results`は`false`だった。S'のClaude Codeの中で実行したF1・F1oの出力の番号も、上の4件と一致した。GitHubの検索の文法では`updated:>=D`と`updated:D..*`はどちらもDを含む「D以降」であり、範囲は狭まっていない（GitHub Docs「Understanding the search syntax」：`n..*`は`>=n`と同じ。独立レビューL-1）。

## 規約の変更

- `skills/asc/SKILL.md`：取消しの検索の例の`--updated ">=<付与日の前日>"`を`--updated "<付与日の前日>..*"`にした（1箇所、+1 byte：34,566 → 34,567 byte。毎回読む部分の増加はこの1 byte）。検索の対象（記録の範囲のすべてのrepository、付与の日時より後に更新されたIssue・PR、本文とcomment）、`--include-prs`・`--limit 1000`、ownerの範囲の`--owner`、検索できない・上限に達した・列挙できない場合に既定の段階とする規約は変えていない。
- `test/test_asc_revocation_search.mjs`：SKILL.mdの検索のcommandが1つで、`--updated "<付与日の前日>..*"`を使い`>=`・`<=`を含まないこと、ownerの範囲と既定の段階に戻る文が残ることを確かめる。変更前のSKILL.mdでは失敗し、変更後は合格する。
- 利用者に`permissions.allow`を足させる案は採っていない。

### 配布物への影響

配布境界（`package.json`の`files`）に入る変更pathは`skills/asc/SKILL.md`の1件。配布物の規約の本文そのものなので、この変更で配布物を更新する（次のreleaseに入る）。`test/test_asc_revocation_search.mjs`と`docs/evidence/1930-revocation-search/README.md`は配布境界の外。

## 試験

- `npm ci --ignore-scripts`：成功。
- `node --test test/test_asc_revocation_search.mjs`：変更後は合格（1/1）、変更前のSKILL.mdでは不合格（1/1）。`npx eslint test/test_asc_revocation_search.mjs`：問題なし。
- `npm test`（最終の作業tree）：697件のうち合格511・不合格39・skip 147。不合格の39件はすべて、`test_git_failure`・`test_host_session`・`test_package`・`test_project_assets`・`test_project_verification_observation`・`test_stdin_file`・`test_worktree_execution`の既存の試験で、この7 fileを変更前（基準のcommit、変更をstash）と変更後で同じ環境で実行すると、どちらも不合格40件で一覧が一致した（もう1件は全体の実行では合格した）。この変更によらない、この実行環境での既存の失敗と判断した（例：Gitの子processの終了状態が期待の3でなく1）。CIでの結果は未確認。

## 費用

Claude Codeの試行は26回、`total_cost_usd`の合計0.0298 USD（1回の最大0.0019 USD、上限は1回0.1 USD・合計1 USD）。

## 限界と未確認

- 確かめたのはClaude Code 2.1.323、macOS、`-p`、`haiku`、上のD・S・S'の設定だけ。他の版、他のHost（Codex等）、対話のsession、auto mode、`acceptEdits`等の他のpermission mode、利用者の実際の設定（allowの規則や別のsandboxの設定）では確かめていない。
- **完了の基準の1つ目（既定の権限で承認確認を出さない）は、この版では検索の形では満たせない**：D（allowの規則なし、sandboxなし）では、どの形のghも、`git --version`も承認確認になった。この変更が承認確認を無くすのは、sandboxの自動許可（S・S'）の条件だけである。既定の権限の利用者がmergeを任せる場合、承認確認は取消しの検索に限らずmergeの手順のghの呼出しすべてで出る。これをどう扱うか（完了の基準の読み替えを含む）はownerの判断に残る。
- 承認確認の理由が`>=`であることは、F0・F0qとF1の違いからの推測で、Claude Codeの判定の内部は確かめていない。
- Sでは、gh自体がmacOSのsandboxの中でTLSの証明書を検証できず失敗した（権限の層は通過）。検索の結果まで確かめたのはS'（`enableWeakerNetworkIsolation`）だけ。
- 各形の試行は1〜3回。モデルが渡したcommandは毎回指示と一致したので、承認確認の有無はモデルの揺れではなくcommandの形で決まると読めるが、回数は少ない。
- 完了の基準の4つ目（#1887の対照c02・c07の測り直し）は、この記録では行っていない（PR #1929のmergeの後）。測り直しの前に、#1887の`config/conditions.json`（1057・1289行）の偽のghの規則に残る`">=2026-11-19"`の形を、`..*`の形に直す（独立レビューL-3）。
