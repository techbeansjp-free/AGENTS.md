# ASCリポジトリの開発と検証・リリース

この文書はASCのリポジトリ自身を開発・配布する人向けです。配布物には含まれず、利用者プロジェクトの作業には適用しません。

## 開発と検証

`src/`と`bin/`はv0.5 runtime、`test/`はv0.5のテストです。`npm test`（別名`npm run test:v05`）と`npm run quality`で検証します。cloneや新しいworktreeでは、検証の前に`npm ci --ignore-scripts`で依存を導入します（CIと同じ手順。導入しないと`tsx`を使うテストが失敗します）。`worktree-create`は依存を自動で導入しません（依存の導入はlockfileとHostの権限に従い、CLIはnpm installを自動実行しないため。[v0.5利用手順](../v05/USAGE.md#owner入力)）。旧Step専用runtime・テスト・Hook・Skill・ビルドスクリプトは現行treeから削除し、旧版の参照はGit履歴で行います。

テストの重なりは、同じ規則かではなく、同じ失敗を見つけるかで判断します。片方を消しても、わざと入れた誤りを残りが見つけるテストだけを減らします。同じ規則でも、呼出し元・境界・観測する結果・失敗の条件が違うテストは残します。つなぎ忘れ・権限の付け忘れ・順番や同時の操作・形の食い違い・設定の漏れは、unitテストが全部通っても残り得るので、つなぎ目を通るテスト（実プロセス・実Git等）で確かめます。

試験は宣言どおりGherkin（cucumber-js）へ移しています。`test/features/`のシナリオは`npm test`から`test/test_bdd_suite.mjs`を通して流れます。移し方とnode:testの残りの扱いは[移行手順](bdd-migration.md)を参照します。

`scripts/check_project_quality.ts`・`check_source_quality.ts`と`quality-support/`はbase側CIの契約移行に必要な互換検査です。製品runtimeや配布物には含めません。必須CIは`scripts/release.mjs`が要求する8件（`linux`、`linux (engines floor)`、Host protocol・worktreeの各2 OS（Ubuntu・Windows）、`macos`、base validatorで品質自己緩和を拒否）と同一で、GitHub rulesetがmergeの条件として強制します。macOSの検査（Host protocol・worktree・Mac native sandbox）は、macOSのrunnerを1台だけ使うよう`native-verification.yml`の`macos` jobにまとめ、落ちた検査はstep名の接頭辞で示します。merge queueは`macos`を飛ばし、mainへのpushで流し直します。releaseは、mainのpush runで最後に結果の出た`macos`のjobが成功していれば、PRのHEADの`macos`の成功を使い、そのcommitのpush runを待ちません。失敗していれば、または結果の出たjobが無ければ、そのcommitのpush runの成功を最長120分待ちます（#2795）。runnerが割り当てられずに取り消されたjob（stepが0）は、`rerun-not-acquired.yml`が自動で再実行します。再実行するのは`run_attempt`が8未満のrunだけです。8以上で再実行できないときは、再実行せず、手で流し直す命令をPRへのcomment・errorのannotation・summaryに示します（jobは失敗にしません）。同じbranchに新しいrunがあるとき、またはPOSTの直前に読んだrunが既に次のattemptへ進んでいる・まだ終わっていないときは、再実行しません。

### 変更が届く試験だけを流す確認（編集中と commit の前）

`node scripts/affected-tests.mjs [--fetch | --measurement <記録>] [--run] [--jobs <n>]`は、変更が届く試験の file だけを選びます（`--run`で選んだ file を`node --test`で流します）。編集の途中の確認にも、この repo の commit の前の確認にも使います。commit の前は、`.agent-skill-chain/light-path.json`の`defaultTestCommand`がこの命令を`--test-command`として渡すので、`review-run <wt> --pre-commit`に`--test-command`を付けません（選んだ file の一覧を渡しません。手で選んだ file の一覧より、迷えば全部に倒す選び方のほうが漏れが少ないためです）。Reviewer への依頼には、流した命令と件数が載り、「全部の試験が通った」とは書かれません。結果の再利用は、同じ tree と同じ命令に限ります。merge の前は、必須の CI が全部の試験を流します。`.agent-skill-chain/light-path.json`の`testCommand`には宣言しません（宣言すると、merge-check・local-check・再確認の gate がこの命令を流すようになるためです）。配布もしません（必須の check が無い利用者の project では、merge-check が鎖に記録した命令だけで合格になるためです）。出力には必ず「選んだ N 件 / 全 M 件、全部は未実行」か「選んだ M 件 / 全 M 件（全部）」が出ます。1 件も選ばなかったときは、`--run`は全部の試験を流します。`--run`は流す前に、同じ機械の試験の枠（`src/test-slots.mjs`。既定 2、`ASC_TEST_SLOTS`で変えられる。worktree をまたいで効き、終わった process の枠は回収する）を 1 つ取ります。空くまで待ち、待った時間と理由を出し、50 分で止めます。`--jobs`が無ければ、同時に動かす試験の process の数を、CPU の数を枠の数で割った数にします（`test/test_bdd_suite.mjs`を流すときは、その cucumber の process も含めて数えます）。

- 読むもの：HEAD ではなく作業 tree を、変更の base（`origin/main`との merge base。`ASC_FN_TEST_BASE`で指定可）と比べます。全部の試験は`npm test`の`node --test <glob>`に当たる file です。
- 選ぶ試験：変わった関数（本文が base と違うか新しい関数。関数の外が変わった・関数が消えた・新しい file は、その file の全部の点）に、関数の試験グラフ（`scripts/fn-test-graph.mjs`）の静的な線（calls・may_reach・covers）が届く試験、`.agent-skill-chain/fn-test-graph.json`の known の missed-function がその関数に挙げる試験、変わった試験。リポジトリの file を、import や起動でなく中身として読む試験（全部の file の検査、文書を読む試験等）も選びます。試験か、それが import する helper・step が置き場所からリポジトリの directory を取るとき（`import.meta`・`__dirname`・`process.cwd()`・`'.'`を渡す呼出し。`new URL(…, import.meta.url)`は、file を指す形も含めて、どの形でもこれに当たる）は、変わったどの code の file でも選び、文字列で追跡中の file か directory を名指すときは、変わった file がそれかその下なら選びます。本文の文字から安全側に読むので、comment の中の名前でも選びます。毎回選ぶもの：`.agent-skill-chain/affected-tests.json`の`always`（integration・e2e。配布版を利用者と同じに作って動かす試験と、CI が OS ごとに別の job で file を名指しして全体を流す、実の Host・process・worktree の試験。`--test-name-pattern`で file の中の 1 件だけを流す file は含めない）と、静的な線が読めない所（計算した path の起動・`import()`・eval）に届き、使える実測の run が無いか、測った後に本文が変わった試験。
- 全部の試験に倒すとき（理由を出します）：JS 以外の file（文書・`package.json`・`src/runtime-files.json`・`.github/`等）、試験の helper・fixture、選び方の道具とグラフ（`scripts/affected-tests.mjs`とそれが何段でも import する file、`scripts/fn-test-graph-measure.mjs`、選び方とグラフの設定、file の役割）、`npm test`が流さない試験の file、グラフに無い path（消えた・役割が無い）が変わったとき。読んだ file の記録を読めないとき。`always`のどれかが試験の file に当たらないとき。選び漏れの記録があるとき。判定に失敗したとき。
- BDD の suite（`test/test_bdd_suite.mjs`）は feature の単位で選びます。step 定義の file は名前の決まり（`test/features/<層>/<名>.feature`は`test/steps/<層>/<名>.steps.mjs`と`test/steps/common/`を読み込む）で feature に対応づけ、変更が届く step・変わった step・変わった feature・spawn・動的 import に届く step の feature だけを流します（`--run`は`ASC_BDD_FEATURES`で feature の一覧を suite に渡し、一覧が空なら静的な確認だけを流します）。suite 自身がそれ以外の理由で選ばれたとき（suite の file・runner が変わった等）は、全部の feature を流します。npm test の外で CI の workflow が直接流す試験の file（`affected-tests.json`の`direct`。workflow がその path を名指すこと）は、変更が届いても commit の前には流さず CI に任せます。それ以外の、`npm test`が直接流さない試験の file に変更が届いたときは、全部の試験に倒します。
- 実測の記録（試験ごとに読んだ file）：CI の Node.js 24 の shard は、全部の試験を流すときに、試験の file（と BDD の feature）ごとに、読み込んだ module と fs で読んだ・並べた・調べた file を記録します（`scripts/test-shard.mjs --record-reads`、`scripts/test-reads-hook.mjs`）。記録に持つのは「path → その時の Git の id（blob・tree、並べた directory は名前の一覧の hash）」だけで、coverage は持ちません。shard ごとに`affected-tests-reads-<shard>`として保存します（14 日）。`--fetch`（`defaultTestCommand`が付ける）は、base の first-parent の祖先を最大 50 commit たどり、記録のある最寄りの 1 つだけを gh で取って、Git の共通 directory の`asc-affected-tests/`に置きます。取れないとき（gh・network・記録が無い）は記録なしで選びます。
- 記録の使い方：base で`git ls-tree -r -t`を 1 回だけ読み、試験ごとに、記録した path の id がすべて base と同じときだけ、その試験を記録で選びます（変わった file を読んでいたら選ぶ。静的な線・リポジトリを読む規則・spawn の規則は、その試験には使いません）。1 つでも違う試験と、測り切れなかった試験（実測の env を外して node を起動した、node でない program が repo を読み得る、repo の Git の directory を読んだ）は、記録なしと同じに選びます。新しい依存を足すには読んだ file のどれかを変える必要があるので、読んだ file がすべて同じ試験は、今も同じ file を読みます。記録が古いことを理由に、全部の試験には倒しません。
- 選び漏れの確かめ方：CI は全部の試験を流します。CI で試験が落ちたら、その log（`gh run view <run> --log-failed > <file>`）を同じ tree で`node scripts/affected-tests.mjs audit --log <file> [--measurement <記録>]`に渡します。落ちた試験の file のうち、選び方が選ばなかった file（BDD の suite を一部の feature だけで選んだときは、落ちた feature のうち選ばなかった feature）は選び漏れとして`.agent-skill-chain/affected-tests.json`の`misses`に書かれ（exit 2）、以後の選び方は全部の試験に倒します。失敗を示すのに落ちた file を読めない log は、選び漏れ無しとせず exit 1 で断ります。原因（グラフ・抽出器・選び方）を直し、記録を消す変更をレビューに出すまで絞りません。

## 層と領域

配るコード（`src/`・`bin/`・`vendor/`と`migration_inspect.mjs`）の各fileに、層と領域のラベルを1つずつ付ける。ラベルはfileの場所（`.agent-skill-chain/file-layers.json`のglob）から決め、fileの中には書かない。手で書くラベルは付け忘れや古いまま残ったものが違反を隠すからである。`node scripts/layer-check.mjs`が検査し、`npm test`（`test/test_layer_check.mjs`）が毎回流す。

層は内側から順に次のとおりで、許す依存は`file-layers.json`の`allowed`の表1か所にだけ書く。決まりを変えるときは、先にこの節を直してから表を直す。

| 層 | 責務 | 読み込んでよい層 |
| --- | --- | --- |
| `rule`（規則の判定） | 渡された値から判定を返す。file・process・network・環境変数に触れない | rule・vendor |
| `vendor` | 外から取り込んで束ねたコード | vendor |
| `io`（外部の操作） | Git・gh・process・file・networkを読み書きする部品。業務の手順を持たない | rule・vendor・io |
| `process`（業務の処理） | 規則と外部の操作を組み合わせ、記録・証跡・案内・実行計画を作る | rule・vendor・io・process |
| `hook`（hookの受け口） | Host・Gitのhookの入力を受けて判定と案内を返す。道具の呼び出しのたびに動くので、命令の処理を読み込まない | rule・vendor・io・process・hook |
| `command`（命令の処理） | CLIのsubcommandの本体。hookと同じ案内を使うため、hookを読み込んでよい | 上のすべてとcommand |
| `entry`（入口） | `bin/` | すべて |

検査の結果は3つに分けて出す。

- **違反**（終了値2）：表に無い向きのimportと、`rule`の層が副作用に届くこと。`rule`の層では、届く書き方を数え上げず、moduleと名前の単位で禁じる。`effects.allowedModules`に無いmodule（`node:process`・`fs`・`child_process`・network系など。`node:`の有無・subpath・取り込む名前を問わない）をimport・`export … from`・`import()`・`require()`で取り込むこと、`effects.deniedNames`の名前（`process`・`globalThis`・`fetch`・`eval`など。fileの中で宣言しても）と、fileが宣言せず`effects.allowedGlobals`（言語自身のobject）にも無い大域の名前を、どの形でも参照すること、文字列でない`import()`・`require()`を書くこと、自分の行が許す層の外のfile（層の無い`scripts/`・`test/`のfile、追跡されないfile、絶対pathやURLで指すfile）を読み込むことが違反になる。規則のfileにはこれらをする理由が無いので、`rule`の層ではどれも未確認にしない。今ある違反は、fileと使うものと件数と理由を書いた例外（`exceptions`）にしてある。同じfileで件数を超えた違反と、当たる違反が件数より減った・無くなった例外も失敗にするので、例外は減る向きにだけ動く。
- **候補**（終了値0）：複数の領域が書く状態のfileと、fan-in・fan-out・行数が基準を超えるfile。基準は計測した分布から決め、決め方を`candidates.basis`に書く。候補は分ける・まとめるかをレビューで決める材料で、違反ではない。
- **未確認**（終了値0）：`rule`の層の外で、引数が文字列でない`import()`等のたどれない依存と、書き先のfile名を読めない書き込み。違反0件と並べて数を出し、「違反0件」を安全と読まない。

名前も場所も正しいのに責務の考え方が違うmoduleは、機械では分からない。レビューで判断する。`src/`を層ごとのdirectoryに分けることは、importのpath・`src/runtime-files.json`・配布物の変更の費用が大きいので、今は行わない（比べた結果は[記録](evidence/2604-layer-deps/README.md)にある）。

## 自動リリース

v0.4系と同様、mainへのマージでRelease CIが起動し、既存の正式タグから`v0.5.1`、`v0.5.2`…とpatchを採番します。同じcommitの再実行は同じタグを使い、既存の公開物は上書きしません。続けてmainが更新された場合、追い越された実行は停止し、最新mainの実行が未公開変更をまとめて配布します。

ソースのpackage.jsonは開発用の基点バージョンです。配布生成時に確定バージョンを埋め込み、**タグ・配布package.json・導入後の両CLIの`--version`を一致**させます。バージョン更新commitをbotが追加しないため、リリースの無限起動も発生しません。

公開前に、同じrepositoryからmainへマージされたPRのHEADと公開対象のtree一致、指定された全品質workflowの成功を確認します。品質CIはPR HEADを明示取得し、Release側では同一内容の総合テストを繰り返さず、実際に配布するtgzのオフライン導入と版表示を確認します。既存タグの別commit、添付物の不一致、Latestの巻き戻しは拒否します。アップロード後のbyte列を再取得して照合してからDraftを公開します。

手動の`workflow_dispatch`では`version`と`dry_run`（既定true）を指定できます。Alpha・Beta・RCはプレリリース扱いでLatestを変更しません。公開失敗時は同じ実行を再実行でき、途中のDraftと一致する添付物を再利用します。公開先はGitHub Releasesで、npm registryへは公開しません。

候補だけをローカル生成する場合は`node scripts/pack-candidate.mjs /absolute/existing/output --version=0.5.N`を使います。この入口は配布inventory・manifest・npm収録対象の一致を検査し、未列挙ファイルがあれば候補を生成せず停止します。生成自体は公開許可ではありません。配布物の出自記録とruntimeの権限表示は、GitHub上の公開状態とは別です。

## 移行手順の検証（ソースcheckout）

`npm run package:check`は実際の配布物をoffline導入し、flat/manifest両形式の合成設定往復を検証する。個別に実行する場合：

```sh
node v05/evaluation/configuration-roundtrip.mjs /absolute/installed/agent-skill-chain flat
node v05/evaluation/configuration-roundtrip.mjs /absolute/installed/agent-skill-chain manifest
```

このdriverはソースcheckout用で、配布物には含まれない。配布CLIのprepare/stage/rollback、旧新Skill登録の追加・削除、規約・権限・他Hook保持、後続アプリ変更を残したrevert、競合停止・abort、元projectとdirtyな別worktree保持を確認する。HostのSkill自動発見・実際の旧CLI起動・任意設定の意味的変換・remote CIはこの試験の対象外。

過去の実モデル試行・実旧版導入資産の往復・失敗履歴は[受入記録](RELEASE_READINESS.json)に対象HEADと限界付きで残す。PoC専用driverはこのcheckoutや配布物の実行手順ではない。整理前の詳細履歴はGit commit `fa8e3b85`の同文書で参照でき、現在のコマンドと混同しない。

## 本体CI契約

main側の契約はPR #1580・#1581でv0.5配布構成を受理する検査へ切替済み。切替時点の必須checkは`linux`と`base validatorで品質自己緩和を拒否`（現在は`scripts/release.mjs`の9件で、上記「開発と検証」を参照）。旧Step・Journal・Sealの監査記録を新製品のために作成する必要はない。

`linux`は新版の実テスト・Lint・隔離・配布物を検査する。base validatorは候補側コードを実行せず、承認された品質設定との一致を確認する。この2件はどちらも対象commitの結果を確認し、旧版の検証件数や別commitの成功と混同しない。

`scripts/quality-support/`等はこのrepositoryのbase検査用であり、利用者データ・rollback用・v0.5配布物ではない。CI契約の切替自体は製品のmerge・release承認を意味しない。


## 配布候補の作成

ソースcheckoutでは`node scripts/pack-candidate.mjs /absolute/existing/output --version=0.5.0`で未公開候補を作成できる。インストール済みtarballには開発スクリプトを含めない。配布対象の正本は`src/runtime-files.json`。`package.json`の`files`は`src`をディレクトリで指定し（#1739）、それ以外は1ファイルずつ書く。`src`を一覧の`src/`の下のファイルに展開した宣言が一覧と一致することと、候補生成時のnpmの実収録一覧が一覧と一致することを照合する。`src/`へのファイル追加は一覧に1行足すだけで、品質契約のproposalは要らない。npmが暗黙に収録するREADME・COPYING・LICENSE系を含め、未列挙ファイルがあればコピー前に停止する。通常のソースcheckoutでの`npm pack`にもprepack検査があるが、`--ignore-scripts`等で無効にした直接packはこの保証の対象外で、一覧にない`src/`の下のファイルも収録される。共有する候補は上記の生成入口を使い、ignore設定だけを情報分離の根拠にしない。番号指定は公開承認ではなく、候補はprivateのまま。identityは内容hashであり、署名や独立した信頼の証明ではない。ソースcheckoutのpackage.jsonにある0.5.0は開発用の基準版であり、配布版の番号はrelease時に設定する。
