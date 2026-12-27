<!-- evidence-summary: ASC の配るコード 98 file に層と領域を 1 つずつ付け、許す依存の表で検査した。最初の違反は 27 件、merge-guard を責務から業務の処理の層に置き直して 13 件（10 個の例外）。規則の層を module と名前の単位で禁じる検査に変えて数え直し 16 件（11 個の例外）、残る違反 0。候補 22、未確認 7（ほかに書き先を読めない書き込み 146）。main 70858bac の取込みで増えた 4 file にもラベルを付け、102 file で違反 0・候補 23 -->
# #2604 層と領域の依存：この repo での実行結果

## 求め

Issue #2604 の「今ある違反は、数と file・行を記録してから、直すか、理由つきの例外にする」の記録である。この記録は下の作業木に対するもので、今の状態を示さない。今の状態は、repo の直下で `node scripts/layer-check.mjs` を流して作り直す。

## 作り方

main `a22d4e3c2`（#2598 の merge）から分けた作業木にこの PR の変更を載せ、main `d081a8956` を merge した後の作業木で、mise の Node 24 で repo の直下から次を流した。終了値は 0 だった。標準出力の全文は [report.md](report.md) にある。report.md は、規則の層の検査を module と名前の単位の禁止に変えた後、main `70858bac7` を merge した作業木で流し直したものである（終了値 0）。下の「main の取込み」を除き、この記録の数は main `d081a8956` の時点のものである。

```sh
node scripts/layer-check.mjs
```

層の意味と向きの正本は [docs/development.md「層と領域」](../../development.md) である。ラベルは `file-layers.json` の glob から決め、file の中には書かない。

## 結果

### ラベル

配るコード（file-roles.json の source・entry・vendor のコード）98 file に、層と領域が 1 つずつ付いた。ラベルの無い file と、2 つに当たる file は 0 件。

| 層 | file | 領域 | file |
| --- | ---: | --- | ---: |
| rule（規則の判定） | 11 | review | 14 |
| vendor | 2 | merge | 6 |
| io（外部の操作） | 22 | guard | 14 |
| process（業務の処理） | 34 | guidance | 6 |
| hook（hook の受け口） | 8 | host | 16 |
| command（命令の処理） | 18 | goal | 21 |
| entry（入口） | 3 | graph | 5 |
|  |  | project | 8 |
|  |  | shared | 3 |
|  |  | cli | 3 |
|  |  | vendor | 2 |

### 違反：最初の検査と、その扱い

層は責務で先に決め（docs/development.md の表）、例外を空にして流した。最初の検査では `src/merge-guard.mjs` も規則の層に置いていて、違反は 27 件だった。そのうち 14 件は merge-guard のものである（業務の処理の層の module を 4 つ、外部の操作の層の module を 1 つ読み込む。node:fs を使う。process.env を 8 か所で読む）。

merge-guard は、merge を拒む判定のほかに、提出・レビューの案内を組み立てる。案内の本文は規約の文書から読み（guidance-section・rule-delivery・action-rules・authz-guidance）、一度だけ出す印を file に残し（notice-delivery）、レビューの status.json を読む。これは「規則と外部の操作を組み合わせて案内を作る」業務の処理の責務である。そこで merge-guard を業務の処理の層に置き直した。merge を拒む判定の部分は、規則の層へ分ける候補として残る（行数でも候補に出る）。

delete-guard と external-change-guard は、命令の文字列から削除や外部の変更かを判定することが責務である。file を読むのは対象の実体（symlink・.git・realpath）を確かめるためで、判定の一部である。そのため規則の層に残し、file と環境変数を使う所を例外にした。どちらも分ける候補である。

規則の層に置かなかった判定の module と、その理由：

- `risk-check`：`risk-check` 命令の本体で、Git から差分を読んで出力する。命令の処理の層に置いた。
- `secret-guard`：UserPromptSubmit の hook の受け口として、入力を読んで止める。hook の受け口の層に置いた。
- `base-merge`：判定は 1 つだが、Git の一覧を自分で読む（child_process）。判定と外部の操作を組み合わせるので、業務の処理の層に置いた。

置き直した後の違反は 13 件で、10 個の例外にした。その後、規則の層の検査を、副作用に届く書き方を数え上げる形から、module と名前の単位で禁じる形に変えた（読み込んでよい module と参照してよい大域の名前の一覧の外と、`process`・`globalThis`・`fetch` 等の名前の参照を、形を問わず違反にする）。数え直すと、`process.env` だけでなく `process.cwd()`・`process.getuid()` と `node:os` も違反に入り、16 件・11 個の例外になった（例外には件数を書く。同じ file で件数を超えた違反と、件数より減った例外は失敗になる）。どれも直さなかった。直すには関数を別の module へ移すことになり、並行する作業（関数の単位の試験のグラフ等）が触る src の file が変わるためである。

| file:行 | 使うもの | 種類 | 直し方（例外の解消の条件） |
| --- | --- | --- | --- |
| src/codex-hook.mjs:154 | src/spec-check.mjs | hook → command | spec-check の hook 用の出力を別の module へ移す |
| src/delegation-stop.mjs:28 | src/review-run.mjs | hook → command | 残った指摘の読み取り（openChain 等）を業務の処理の層へ移す |
| src/edit-context.mjs:30 | src/risk-check.mjs | hook → command | light-path.json の読み取り（localConfig・hasTestCommand）を移す |
| src/git-commit-guard.mjs:6 | src/post-merge-check.mjs | hook → command | parseWorktreeList（副作用の無い解析）を規則の層へ移す |
| src/worktree-execution.mjs:12 | src/risk-check.mjs | process → command | 上の light-path.json の読み取りと同じ |
| src/delete-guard.mjs:9 | node:fs | 規則の層の効果 | file の事実を読む部分を外部の操作の層へ分ける |
| src/delete-guard.mjs:10 | node:os | 規則の層の効果 | 呼び出し側が home・一時の directory を必ず渡す |
| src/delete-guard.mjs:82、84、85 | process | 規則の層の効果 | 呼び出し側が cwd・環境を必ず渡す |
| src/external-change-guard.mjs:21 | node:fs | 規則の層の効果 | file の事実を読む部分を外部の操作の層へ分ける |
| src/external-change-guard.mjs:953、4016、4018、4143 | process | 規則の層の効果 | 呼び出し側が環境と uid を必ず渡す |
| src/wait-loop.mjs:215 | process | 規則の層の効果 | 呼び出し側が環境を必ず渡す |

新しい違反が落ちることは、`test/test_layer_check.mjs` で確かめた。一時の Git repo で、child_process を使う規則の層の file を足すと終了値 2、ラベルの無い file を足すと 2、表の行が欠けた設定は 1。この repo の表で、規則の層の file が child_process と process を使うと違反になる。規則の層の禁止は、禁じた module の綴り（node: の有無・subpath・package）と取り込み方（import の各形・export … from・import()・require()）の表と、禁じた名前の参照の形の表で確かめた。例外のある file で同じ使い方を 1 か所増やすと、例外では隠れずに違反になる。

### main の取込み（`70858bac7`）

main が増やした配るコードの 4 file に、責務からラベルを付けた。どれも新しい違反・例外を足さない。

| file | 層 | 領域 | 理由 |
| --- | --- | --- | --- |
| src/clean-checkout.mjs | io | shared | Git と file で一時の checkout を作る部品。local-check と code-graph-diff が使う |
| src/code-graph-diff.mjs | command | graph | review-run の依頼の節を作る。命令の処理の層の code-graph-check を読み込む |
| src/code-graph-gaps.mjs | command | graph | `code-graph gaps` 命令の本体 |
| src/memory-write.mjs | process | guard | 記録への書き込みの案内と判定を作り、file の場所を読む。hook（edit-context）と project-assets が使う |

取込み後は 102 file で、違反 0・問題 0・例外で許した違反 16・候補 23（大きい・依存が多い file に `src/delegation-check.mjs` の fan-in 7 が加わり 22 件）・未確認 7（書き先を読めない書き込み 147）。

### 候補（落とさない）

- 複数の領域が書く状態の file：1 件。`result.json` を goal の 7 か所と review の 1 か所（src/test-process-group.mjs:95）が書く。読んで確かめると、review 側は `fs.mkdtempSync` で作った一時の directory の中の file で、goal の実行の記録の `result.json` とは別の file である。名前だけで照らすための誤りの候補で、直すものは無い。
- 大きい・依存が多い file：21 件（基準は fan-in 6・fan-out 8・行 750 を超える）。分布は、vendor を除く 96 file で fan-in の中央値 2・90 百分位 6・最大 34、fan-out は 2・8・40、行は 124・751・4,147。基準は 90 百分位から決めた（行は 50 の倍数に丸めた）。それぞれの基準では上位およそ 1 割だが、3 つのどれかを超える file は 21 個（22%）になる。3 つすべてを超えるのは `src/edit-context.mjs`（1,165 行、fan-in 9、fan-out 13）だけ。Issue が挙げた `src/external-change-guard.mjs`（4,147 行、fan-in 9）も候補に出た。

### 未確認（落とさない）

- たどれない依存：7 か所。すべて `src/project-launcher.mjs:44`〜`51` の `import()` で、引数が組み立てた URL である。規則の層では、たどれない依存は未確認でなく違反になる（規則の file にそうする理由が無いため）。この repo の規則の層の file には無かった。
- 書き先の file 名を読めない書き込み：146 か所（31 file）。書き先が関数の引数などで名前の文字列が式に残らないものと、fs や書き込みの関数を値として渡すもの。複数の領域が書く状態の file の候補は、この 146 か所を見ていない。状態の file の名前は basename だけで照らし、変数は file の中の同じ名前の宣言から読む（scope を区別しない）。

### 時間

検査 1 回の時間（`/usr/bin/time -p`）：最後の回は user 4.82 秒・sys 0.31 秒、壁時計 4.4 秒。ほかの回では user 4.85〜5.52 秒・壁時計 10.9〜45.5 秒だった。Mac の load average は 800〜880（8 core）の時間が長く、壁時計の差の大半は CPU の待ちである。`npm test` の中の `test/test_layer_check.mjs`（試験 11 個）は壁時計 54.8 秒だった。

### src を層ごとの directory に分ける案との比較

今は分けない。分けると、ラベルの glob は `src/rule/**` 等の数個になる。しかし検査の強さは変わらない。今の案（平らな src と path の一覧）でも、ラベルの無い file と 2 つに当たる file は失敗になる。

| 項目 | 今の案 | 分ける案 |
| --- | --- | --- |
| ラベルの付け方 | file ごとに path を並べる（約 95 行）。新しい file は一覧に足すまで失敗する | glob 数個 |
| import の path | 変わらない | src の 92 file の相対 import と、試験・`bin/` の import が変わる |
| `src/runtime-files.json` | 変わらない | src の行がすべて変わり、それを読む試験も変わる |
| 配布物 | 変わらない | 利用者の project に入った hook の command（`src/...` の path）が変わり、更新の前後で path が合わなくなる恐れがある。移す手順が要る |
| 並行する作業 | 衝突しない | src を触る open の PR・worktree（この時点で 10 個ほど）がすべて衝突する |

分けるのは、例外を解消する関数の移動が進み、層ごとの file が安定してからがよいと考える。

## 見直しの条件

モデルは使っていない（構文木と glob による機械の検査だけ）。結論が変わるのは、配るコードの file・import・`.agent-skill-chain/file-layers.json`・`.agent-skill-chain/file-roles.json`・docs/development.md「層と領域」が変わったときである。

## 対象

| 項目 | 値 |
| --- | --- |
| 収集日時 | 2026-12-27T01:54Z（JST 2026-12-27 10:54） |
| repository | techbeansjp-free/AGENTS.md |
| main（完全SHA） | `d081a895648902381d215201475125cf5e3c0308` を merge 済み（分岐は `a22d4e3c207acc359644e7760d494dca0a73d3c4`） |
| 作業の base | 上の main。変更はこの PR の commit |
| 最新release | `v0.5.566`（2026-12-26T23:32:36Z）。main の #2598 の merge を含まない |
| Host | claude 2.1.353 |
| Node・Git | Node v24.22.3、Git 2.50.1 |

| 種類 | 番号 | 状態 | 詳細 |
| --- | --- | --- | --- |
| Issue | #2604 | OPEN |  |
