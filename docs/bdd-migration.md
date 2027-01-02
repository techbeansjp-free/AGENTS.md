# node:test から Gherkin（cucumber-js）への移行手順

この文書はASCのリポジトリ自身の試験を移す人向けです。配布物には含まれません。`.agent-skill-chain/project/choices/development.json`が宣言する`testRunner: cucumber-js`・`gherkinDialect: en`・`testLayers: unit/integration/e2e`・一意なSCN IDに、試験の実態を合わせます。

## 置き場所

| もの | 場所 |
|---|---|
| シナリオ | `test/features/<unit\|integration\|e2e>/<元のfile名の語幹>.feature`（先頭に`@<層>`の印） |
| stepの定義 | `test/steps/<層>/<語幹>.steps.mjs`（featureと1対1）。複数のfeatureで共有するstepは`test/steps/common/*.steps.mjs` |
| node:testの書き方を受ける薄い包み | `test/support/node-test.mjs`（`t.after`・`t.mock`・`t.skip`・`t.test`・`t.plan`等） |
| 実行 | `node scripts/bdd-run.mjs [feature…]`（featureごとに1 process、並列。scenarioの数が並列の1枠の分（流すscenarioの数÷並列数）を超えるfeatureは、scenarioを順にk個（scenarioの数÷1枠の分の切上げ）のprocessへ振り分けて流す。Background・Rule・Scenario Outlineのあるfeatureは分けない（#2908）） |
| 静的な検査 | `node scripts/bdd-check.mjs` |
| 変換 | `node scripts/bdd-codemod.mjs convert <test/test_x.mjs>` |
| 変換と、減っていないことの証明 | `node scripts/bdd-proof.mjs <test/test_x.mjs…> --report <file>` |
| まだ移していないnode:testのfile | `test/bdd-migration/<組>.json`（組ごとに1つ。減る一方で、足さない。並行するPRが同じfileを変えないよう組で分ける）。どの組にも無いfileの扱いは`later.json`の`unlistedNodeTest`で決まる（[一覧に無いnode:testのfile](#一覧に無いnodetestのfile)） |

`npm test`（`node --test test/test_*.mjs`）は`test/test_bdd_suite.mjs`を通してGherkinの全シナリオも流します。シナリオが0件なら落ちます。

featureごとに別のprocessで動かすのは、node:testがfileごとに別のprocessで動かすのと同じ隔離（moduleの状態・`process.env`・cwd）を保つためです。

## 新しい試験の書き方

**新しい振舞いの試験は、Gherkinのシナリオとして書きます。** `test/features/<層>/<語幹>.feature`にシナリオを、`test/steps/<層>/<語幹>.steps.mjs`にstepを置きます（[置き場所](#置き場所)）。既にあるnode:testのfileに試験を足すのは、そのfileがまだ移っていない間だけにします。新しいnode:testのfileは作りません。

移行の間は、これを失敗では強制しません（次の節）。並行して進むPRの多くがnode:testのfileを足しており、失敗で強制すると、mainに入った順に他のPRがmerge queueで落ちるためです。

## 一覧に無いnode:testのfile

`bdd-check.mjs`は、`test/test_*.mjs`のうちどの組の一覧にも無いfileを、`test/bdd-migration/later.json`の`unlistedNodeTest`に従って扱います。

| `unlistedNodeTest` | 一覧に無いfile |
|---|---|
| `"later"`（移行の間） | `later`の組に数え、file名を並べた警告（`⚠`）を出す。失敗にはしない。警告は`node scripts/bdd-check.mjs`・`node scripts/bdd-run.mjs`の標準エラーと、`npm test`の`test_bdd_suite.mjs`の診断に出る |
| `"fail"`（移行の最後） | fileごとに問題として落とす |
| 欄が無い・それ以外の値 | `"fail"`と同じに落とし、値の誤りも問題として出す |

`later.json`以外の組に`unlistedNodeTest`を書くと、置き場所の誤りとして落ちます（一覧に無いfileの扱いは、`later.json`の値で決まります）。全ての組の一覧が空なのに`"later"`のままなら、移行が終わったのに切り替えていないとして落ちます。

`"later"`でも、次の検査は今までどおり落とします。一覧にあるのに存在しないfile、2つの組に載ったfile、featureに移ったのにnode:testのfileが残っているもの、その他のSCN ID・層・stepの検査です。

この扱いは、既にある検査を緩めるものではありません。一覧の検査そのものが、この移行の土台と同時に新しく入ったものです（土台を入れる前のmainには`scripts/bdd-check.mjs`も`test/bdd-migration/`も無く、`git show origin/main:scripts/bdd-check.mjs`は「not in 'origin/main'」で失敗しました）。移行の間を警告にするのは、node:testのfileを足すPRが並行して進んでおり、失敗にすると、mainに入った順に他のPRがmerge queueで落ちるためです。警告のまま移行が終わることは無く、全ての組の一覧が空になると`"later"`は問題になり、`"fail"`へ切り替えるまで落ちます。これは`SCN-UNIT-BDD-FOUNDATION-014`で機械で確かめています。

警告に出たfileは、`later`の組のfileと同じく、いずれ移す対象です。警告を見たら一覧に足すのではなく、移すか、新しい試験ならシナリオで書き直します。全ての組を移し終えたら、最後のPRで`unlistedNodeTest`を`"fail"`に替えます（替えないと、全ての組の一覧が空なのに`"later"`のままという検査で落ちます）（[移行が終わった後](#移行が終わった後)）。

## 移し方（機械的に1対1）

1. **統合も削除もしない。** 層をまたいで似た試験があっても消しません。単体の試験だけでは、つなぎ目の漏れを見落とすことがあるためです。node:testの試験1件を、シナリオ1件に移します。
2. **変換はscriptで行う。** `bdd-proof.mjs`が、移す前の実行、`bdd-codemod.mjs convert`、移した後の実行、突合せを順に行います。成功すると、node:testのfileは消え、featureとstepのfileができます。
3. **変換の規則**（scriptがこのとおりに行います）
   - `test(name, [opts], fn)`は`Then(...nodeTest(name, opts, fn, {mayskip}))`に変わります。本体`fn`は1字も変えずに移ります。cucumberが記録するstepの定義の場所は、この`Then`の行です。
   - シナリオの題は`SCN-<層>-<領域>-<連番> <試験の名前>`、stepは`Then <試験の名前>`です。同じfileで同じ名前が繰り返されると、2件目から` [2]`・` [3]`…を付けます。loopで作る試験と名前に式を含む試験は、stepのfileを実際に読み込んで、展開した後の名前を順に集めます（`BDD_COLLECT=1`）。
   - 相対のimport、`import.meta.url`・`dirname`・`filename`・`resolve`は、元のfileの場所を基準にした値に置き換わります。fixtureのpathは元のまま解決されます。
   - `{skip: …}`・`t.skip()`を持ち得る試験には`@conditional-skip`の印を付けます。この印が無いシナリオがskipになると、検査が落ちます。
   - 関数の外の`if`・`?:`・`&&`・`||`・`switch`の下で登録される試験（例：`if(process.platform!=='win32')test(...)`）は、変換を断らず、警告`test registered under a condition (line N)`を出します。`bdd-codemod.mjs convert`の出力の`warnings`、`bdd-proof.mjs`の報告の`warnings`と`⚠`の行に出ます。featureは変換した機械で登録された試験だけから作るので、他のOSでは登録されない試験のstepが未定義になり、登録される試験のシナリオが無いことがあります。警告が出たら、条件を試験の`{skip: …}`（または本体の`t.skip()`）に移して全てのOSで登録されるようにしてから変換するか、変換の後にCIの各OSでそのfeatureが全て成功することを確かめ、結果をPRに書きます。試験の本体の中の条件は警告しません。
4. **scriptが変換を断るもの**（終了値2、理由を表示）は、手で直してから再び変換します。`describe`・`it`・`before`等のhook、`test.only`・`test.skip`・`test.todo`、`only`・`todo`の指定、引数の数が違う`test()`、計算したpathの`import()`、`process.argv[1]`を読む試験です。直すときも、確かめる内容（assert）は減らしません。
5. **Gherkinとして読みやすくする作業と、stepを共通にする作業は、この移行に含めません。** 1対1の移行が終わってから、別の工程で行います。

## SCN IDの割り当て

- 形は`SCN-<UNIT|INT|E2E>-<領域>-<NNN>`です（v0.4の形）。`<領域>`は元のfile名から`test_`を除き、大文字にして`_`を`-`にしたもの（`test_merge_check.mjs`→`MERGE-CHECK`）です。
- 領域はfile名から決まり、file名はrepository内で一意なので、並行するPRどうしでIDがぶつかりません。各組は担当するfileの領域だけを使います。
- 一度付けたIDは、行番号が変わっても変えません。シナリオを足すときは、そのfeatureの最大の番号の次を使います。
- 一意であることと、層とIDの接頭辞が合うことは、`bdd-check.mjs`が検査します。

## 減っていないことの証明（PRごと）

`bdd-proof.mjs`の報告（`--report`のJSON）をPRに添えます。3つを組にします。

1. **runnerの報告の突合せ。** node:testが報告した試験の名前（順番どおり）と、cucumberが報告したシナリオの名前が一致し、成功・skip・失敗の件数が同じであること。grepでは数えません。
2. **assertの数。** 構文木で数えた`assert`の呼出しの数が、元のfileとstepのfileで同じであること。
3. **V8の関数の集合。** `NODE_V8_COVERAGE`で、`src/`・`bin/`・`scripts/`・`v05/`の実行された関数（起動した子processの分を含む）が、移す前の集合を含むこと。

関数の単位で試験とソースのつながりを比べる仕組みが別に整ったら、3はその比較と突き合わせ、両者の食い違いを調べます。

これに加えて、組ごとに数件、`src/`にわざと誤りを入れ、元のnode:testと移した後のシナリオが、同じ試験で、同じ理由で落ちることを確かめます。coverageが同じでも、assertが消えていれば通ってしまうためです。誤りは確かめた後に必ず戻します。

## 名前で選ばれている試験

次の場所は、試験をfile名や`--test-name-pattern`で選んでいます。これらのfileは保護されたfileの変更（品質契約の登録のPR→適用のPR）と同時に移します。先に移すと、選ぶ対象が0件のまま通ります。

- `.github/workflows/ci.yml`（`test_host_execution.mjs`・`test_native_probe.mjs`・`test_host_process.mjs`・`test_stdin_file.mjs`、`test_controller.mjs`の`--test-name-pattern`、`test_risk_check.mjs`の`--test-name-pattern`）
- `.github/workflows/native-verification.yml`（上の4本と`test_controller.mjs`、`test_worktree_execution.mjs`）
- `.github/workflows/worktree-execution.yml`（`test_worktree_execution.mjs`）、`.github/workflows/rerun-not-acquired.yml`（`test_ci_rerun_not_acquired.mjs`）
- `package.json`の`package:check`（`test_package.mjs`）
- `.agent-skill-chain/light-path.json`の`testConventionCommand`（`test_temp_dir.mjs`）

`rules/asc-rule-graph.json`が試験のfileを名前で指す試験（`test_external_change_guard`・`test_merge_check`・`test_merge_evidence`・`test_merge_guard`・`test_merge_queue_hook`・`test_question_decisions`・`test_review_evidence`・`test_review_evidence_design`・`test_review_run`・`test_review_run_02_recheck`・`test_rule_graph`）は、移すPRで指す先をstepのfileに替え、`node scripts/rule-graph-check.mjs`が通ることを確かめます。`rule-graph-check.mjs`は、stepのfileでは`nodeTest('…'`の名前を試験の名前として読みます（試験の名前は変換で1字も変わりません）。

## 全体を数える仕組み

`scripts/test-shard.mjs`は`test/test_*.mjs`だけを数えます。移した試験は`test/test_bdd_suite.mjs`の1 fileに入るので、CIはこのscriptで`npm test`をshardに分けて流します（#2568）。移すほどこの1 fileが重くなり、それを含むshardが遅くなるので、shardの重みは移行の最後に見直します。`test/test_temp_dir.mjs`は`test/`の下を再帰で見るので、stepのfileも検査されます。`.agent-skill-chain/file-roles.json`は、`test/features/**`・`test/steps/**`を試験、`test/support/**`を試験の補助、`test/bdd-migration/*.json`を設定とします。stepのfileを試験の役割にするのは、file graphで試験からsrcへのつながりを、移す前と同じようにたどるためです。

## 移行が終わった後

`test/bdd-migration/`のすべての一覧が空になり、node:testのfileが`test/test_bdd_suite.mjs`だけになったら、`later.json`の`unlistedNodeTest`を`"fail"`に替え（一覧に無いnode:testのfileを落とす）、`package.json`の`test`をGherkinの実行に替えます（保護されたfileなので、登録のPR→適用のPR）。そのとき、`review-run`がcucumberの件数の行を読めるか、`src/probe.mjs`が扱うrunnerの種類も合わせて確かめます。v0.4から残る`.agent-skill-chain/project-policy.json`の`verification.targetedRunner`は、存在しない`cucumber.targeted.mjs`を指しています。v0.5では実行されませんが、同じ時にこの宣言も実態に合わせます。
