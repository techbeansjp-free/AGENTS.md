<!-- evidence-summary: #2026 worktree-createの4つのworktreeでripgrepのtestを同時に走らせ、TMPDIRの共有と分離を交互に測った（macOS、4並行、各24回、モデル不使用）。共有は96実行中78件が参照と不一致（24回すべて）、分離は96実行中0件（0/24回、回の単位の95%上限13.8%）。固定した規則で「効果あり」。推奨は案内（文書）だけを採用し、CLIの支援は見送る。採否と目標値はownerの判断（協議に委任）で未決 -->

# 並行のtestでのTMPDIRの共有と分離（#2026）

同じ機器で、ASCの`worktree-create`で作った複数のworktreeが同時にtestを走らせると、`$TMPDIR`の下の固定の名前のdirectoryの共有で偽の失敗が出るか、worktreeごとに`TMPDIR`を分けると無くなるかを、Agent・有料のmodelを使わないscriptで測った。あわせて現行のASCの案内を確認し、採否の推奨をまとめた。採否と目標値・上限はowner（委任によりFable・Codexの協議）が決める。この記録ではASCの配布物を変えていない。

## 結論

- **確認済み（測定）**：TMPDIRを共有した条件では、96実行（24回×4worktree）のうち78件が参照と不一致で、24回すべてで1件以上の不一致が出た。worktreeごとに分けた条件では、96実行のうち0件（24回のうち0回）だった。固定した判定の規則（[config.json](config.json)の`rule`）の結果は「効果あり」（不一致のあった回の数 24/24 対 0/24、片側Fisherの正確検定 p＝1/C(48,24)≈3.1×10⁻¹⁴。`summary.json`の`fisherOneSidedRoundsP`は小数6桁に丸めて0と記録している）。同じ回の4実行は独立でないため、分離の条件の不一致の頻度の上限は、回の単位の95%上限13.8%（実行の単位では3.8%）として読む。
- **確認済み（文書の検索）**：現行のASCの案内には、並行作業のAgentが走らせるtestの`TMPDIR`を分ける記述が無い。近い記述は`skills/verification-optimization/SKILL.md`の「一時出力は分離し」だけで、遅いCI・検証を直すときに読むSkillにある（下の「現行のASCの案内」）。
- **推奨**：案内（文書）だけを採用する。並列worktreeのときに読む`skills/asc/references/coordination.md`に、条件付きの1文を加える。毎回読む`skills/asc/SKILL.md`には加えない。`worktree-create`等のCLIの支援は、いまは見送る（下の「推奨」）。

## 測った条件

条件・反復数・判定の規則は、測定（参照の作成を含む）の前に[config.json](config.json)と[probe/measure.mjs](probe/measure.mjs)に固定し、commit `bdca72fd98bf39d9948ad1408813225991168264`でpushした。`run`は、この2つのfileに未commitの変更があれば止まる（各回の記録に、測定の時のHEADとして`bdca72fd9…`が残る。[results/rounds.jsonl](results/rounds.jsonl)）。`prep`はこの確認をせず、commitを記録しないため、参照の作成が固定の後だったことは記録の時刻（[results/ref.jsonl](results/ref.jsonl)の`at`、最初は2026-12-03T18:33Z。固定のcommitは同日03:12:50Z）で確かめるしかない。次に同じ形で測るときは`prep`でもcommitを記録する。

| 項目 | 値 |
| --- | --- |
| 対象 | ripgrep commit `3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f`（10 crateのworkspace。#1969と同じ） |
| コマンド | `cargo test --workspace --offline --locked` |
| toolchain | `rustc 1.100.1 (20ddd0171 2026-11-25)`・`cargo 1.100.1 (3acc79c0c 2026-11-05)`（#1969 段1bが導入したものを専用の作業directoryへ写して使った。元は変えていない） |
| worktree | 4つ。このrepositoryのcommit `66578dccd`のCLIで`node bin/asc-v05.mjs worktree-create <ripgrepのclone> 2026 test tmpdir-w<i> 3e85c6c…`を実行して作った（`.worktrees/<時刻>-2026-tmpdir-w<i>`、branch `test/2026-tmpdir-w<i>`） |
| OS・機器 | macOS 26.7.3（Darwin 25.6.0、x86_64）、Intel Core i7-1068NG7（8論理CPU）、32 GiB |
| 並行数 | 4（4つのworktreeで同時に起動し、全部の終了を待つのを1回とする） |
| 場面 | 各worktreeはprepで1回build済み。測るのはbuildの済んだ後のtestの段の同時実行 |
| 条件 | shared：4つが同じ`TMPDIR`（作業directoryの`tmp/shared`。利用者の既定の`$TMPDIR`を共有する現状に相当）。isolated：worktreeごとに`tmp/wt-<i>`（worktreeの外の専用directory） |
| 反復・順序 | 条件ごとに24回、計48回。同じsessionで、ABBA（shared→isolated、isolated→shared…）の順に交互 |
| 時刻 | 2026-12-03T18:36:21Z〜18:52:14Z（最後の回の開始）。約16分 |
| 参照 | prepで各worktreeを単独・専用の新しい`TMPDIR`で1回実行した結果。4つともexit 0・1381件のtestの名前と結果が一致（[results/reference.json](results/reference.json)、[results/ref.jsonl](results/ref.jsonl)） |
| 不一致 | 1つの実行のexit codeか、testの名前と結果の多重集合が参照と違うこと。retry・skipはしない。時間切れは不一致として数える（今回は0件） |

hostの負荷：#1969の測定のprocess（`pgrep -f asc-1969`）は全回で0件（[results/rounds.jsonl](results/rounds.jsonl)の`asc1969Processes`）。#1969の測定が終わるのを5分ごとの確認で待ってから始めた（2026-12-04 03:31 JSTに終了を確認）。各回の開始前の全processのCPU使用の合計は1.05〜4.33 core、1分のload averageは16.6〜34.5（直前の回の4並行のtest自身を含む）。2条件は交互に測ったので、負荷の変化は両条件に同じように掛かる。

## 結果

| 条件 | 回 | 実行 | 参照と不一致の実行 | 95%区間（Wilson） | 不一致のあった回 | 回の時間の中央値 |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| shared（共有） | 24 | 96 | 78 | 72.3〜87.8% | 24（95%区間 86.2〜100%） | 15.6秒 |
| isolated（分離） | 24 | 96 | 0 | 0〜3.8% | 0（95%区間 0〜13.8%） | 26.5秒 |

sharedの回が短いのは、test binaryが失敗すると`cargo test`がそこで止まり、残りのtestを走らせないためと、早く止まった実行がCPUを空けるため（sharedで参照と一致した実行も13.6〜19.7秒で、isolatedの23.1〜29.1秒より短い）。分離による時間の負担は、この測定からは読めない（測っていない）。集計は[results/summary.json](results/summary.json)、実行ごとの記録（exit code・失敗したtest・診断文の先頭3行）は[results/runs.jsonl](results/runs.jsonl)。生のlogはrepositoryへ写していない（手元の作業directoryの`logs/`）。

### 原因の分類

確認済みと推論を分ける。

- **確認済み（集計の水準）**：2条件の違いは`TMPDIR`だけで、同じsessionで交互に測った。不一致78件対0件の差は`TMPDIR`の共有に帰せる。
- **確認済み（sourceの読取り、commit `3e85c6c`）**：ripgrepの`tests/util.rs`の`Dir::new`（73〜87行）は`$TMPDIR/ripgrep-tests/<名前>/<番号>`を作る前に、既にあれば`remove_dir_all`で消す（番号はprocessごとに0から数える）。`crates/ignore/src/lib.rs`のtest用の`TempDir::new`（515〜533行）は`$TMPDIR/rust-ignore/<番号>`が無いことを確かめてから作り、確認と作成の間に別のprocessと同じpathを取り得る。同じfileの`Drop`（508行）は`remove_dir_all(...).unwrap()`で、既に消されていればpanicする。どちらも、別々のworktreeのtestが同じ`TMPDIR`を受け取れば、互いのdirectoryを消し合う・混ぜ合う。
- **推論（実行ごとの原因）**：固定した診断文で分けた（`measure.mjs`の`classify`）。
  - TMPDIRの診断文あり：53件。内訳は`kind: NotFound`（ignore crateのtest）35件、`failed to get current working directory`と`No files were searched`の両方14件、`failed to get current working directory`だけ4件。このうち18件は、log全体が共有の`TMPDIR`の下の固定のpath（`ripgrep-tests`か`rust-ignore`。どちらかは記録していない）を含んだ。また、`kind: NotFound`の35件のうち10件は、失敗したtestの行が無い（`failed`が空、exit 101）。手元のlogでは、ignore crateのtest binaryが`TempDir`の`Drop`のpanic（「panic in a destructor during cleanup」）で止まり、testの結果の行を出さなかった。
  - その他：25件。固定した規則では「その他」に分類した。測定の後に読むと、25件の失敗したtest（67件）はすべてignore crateの`dir::tests`・`walk::tests`・`incremental::tests`で、`$TMPDIR/rust-ignore/<番号>`を使い、directoryの中身の比較が違う形だった（手元のlogより。例：`left: ["a", "a/bar", "bar", "link"]`、`right: ["a", "a/bar", "bar"]`。`runs.jsonl`の`diag`は固定した診断文だけを写すため、この行は公開した記録に無い）。別のworktreeのtestのfileが混ざったと推定するが、固定した規則の分類は変えない。
  - 時刻に依存するsortのtestの失敗（#2026の対象外）：0件。

### #1969との関係

#1969 段1（[1969-build-wait-stage1](../1969-build-wait-stage1/README.md)）では、`git clone --shared`の別々のcheckoutで、新しいcheckoutの初回のbuildとtestを並行したときに、同じ種類の不一致がmacOSで6〜14件出た。今回は`worktree-create`のworktreeで、buildの済んだ後のtestの段を同時に起動したので、testの段の重なりが大きく、頻度が高い（96実行中78件）。初回のbuildを含む場面や、Agentが自然な時刻のずれで走らせる場面の頻度は測っていない（下の「未確認」）。

## 現行のASCの案内（基準2）

検索した範囲：`skills/`の全体、`.agent-skill-chain/docs/`、`v05/USAGE.md`、`AGENTS.md`、`CLAUDE.md`（このbranchの基点 `66578dccd`）。検索した語：`TMPDIR`・`tmpdir`・`mktemp`・`temp dir`・`一時領域`・`一時directory`・`一時ディレクトリ`・`一時出力`・`一時file`・`一時ファイル`、あわせて`skills/asc/references/`・`skills/verification-optimization/`・`skills/work-coordination/`で`tmp`・`temp`・`一時`・`分離`・`共有`・`並行`・`並列`。

- `skills/verification-optimization/SKILL.md`の19行目：「並列数は資源と共有lockの計測から選ぶ。プロセス数を増やすだけで高速化としない。試験DB・port・一時出力は分離し、共有cacheは道具の競合安全性を確認する。」このSkillのdescription（3行目）は「CI・ローカル検証の遅さや費用を計測・改善するときに使う。」で、遅さ・費用を直すときに読む。同じ機器の別々のworktree・Agentの並行には触れず、`TMPDIR`の語も無い。
- `skills/asc/references/workspace.md`（worktreeの作成・利用の規約）：testの一時領域への言及は無い。「一時」は14行目と20行目の、ASCの更新で使う一時prefix（npmの導入先）だけ。
- `skills/asc/SKILL.md`・`skills/asc/references/coordination.md`（「複数Issue、並列worktree」のときに読む）：一時領域への言及は無い。
- `skills/work-coordination/SKILL.md`の12行目：「同じ作業先への書込み担当を重複させない」。作業先（worktree等）の話で、一時領域には触れない。
- `v05/USAGE.md`の555行目：「Host起動時にはControllerが解決した一時ディレクトリを `TMPDIR`・`TEMP`・`TMP` として渡す。」ASCのCLIが起動するHost（`host-session`等）の話で、実装は`src/host-execution.mjs`の27行目・`src/restricted-agent.mjs`・`src/native-probe.mjs`の51行目。利用者が自分で起動したAgentや、Agentが走らせるtestの`TMPDIR`は扱わない。
- `v05/USAGE.md`の557行目：「Agentや検証のコマンドは、`/tmp`を直接使わず、渡された`TMPDIR`を使う。…macOS（Codex 0.169.0）のsandbox内で、引数なしの`mktemp`と`mktemp -t`は、渡された`TMPDIR`ではなく利用者用の一時ディレクトリ（`/var/folders/…/T`）に作ろうとして`Operation not permitted`で失敗した。`mktemp "$TMPDIR/name.XXXXXX"`のように場所を指定する。」Codexのsandboxの隔離の話で、並行のworktreeのtestを分けることには触れない。下の推奨の例はこの文に合わせた。
- 検索で当たったが対象外：`skills/asc/references/host-session.md`の22行目（Codexのsandboxの読取りの許可）、`skills/review-and-remediation/references/review-method.md`の21行目（反例テストの準備・後始末）、`v05/USAGE.md`の9〜25行目・408行目（ASCの導入に使う`mktemp -d`）。

観測（確認済み、1件）：この測定を行ったClaude Codeのsubagentの`Bash`では、`TMPDIR`は利用者の既定の`/var/folders/<…>/T/`だった。同じ利用者の別のAgent・sessionも同じ値を受け取ると推定する（他のsession・Codexの値は未確認）。

## 推奨（基準3。採否はowner、委任によりFable・Codexの協議）

**案内（文書）だけを採用する。CLIの支援は見送る。**

理由（1・2は測定と検索の結果、3〜5は推論）：

1. 効果は大きく、確実に測れた：同じ条件で、共有は96実行中78件（24回すべて）、分離は0件（0/24回、回の単位の95%上限13.8%）。分離はtestの側を変えず、`TMPDIR`を渡すだけで足りた。
2. 現行の案内に無い：並行のworktreeで`TMPDIR`を分ける記述はどこにも無い。`verification-optimization`の「一時出力は分離」は、遅い検証を直すときにしか読まれない。
3. （推論）案内で足りる見込み：分離に必要なのは、testを走らせるコマンドへ`TMPDIR`を渡すことだけ（例：`TMPDIR="$(mktemp -d "${TMPDIR:-/tmp}/test-tmp.XXXXXX")" cargo test …`。`v05/USAGE.md`の557行目に合わせ、場所を指定する）。利用者のshell設定・環境変数の既定を書き換えずに済む（#2026の禁止に合う）。ただし、Agentが案内を読んで実際に`TMPDIR`を渡すかは測っていない（未確認）。
4. （推論、費用は未測定）CLIの支援は費用に見合わない見込み：`worktree-create`が一時directoryを作ると、後片付けを`git worktree remove`の流れと合わせる追加の設計と検査が要り、`worktree-create`の安全条件に近い所を変えることになる。Agentが実際にその場所を使うかは案内に頼る点で、案内と変わらない。
5. （推論、未測定）並行しない利用者の負担が小さい見込み：条件付きの1文を、並列worktreeのときだけ読むreferenceに置き、毎回読む`skills/asc/SKILL.md`は変えない。

案（実装はこのPRでは行わない）：

- 置き場所：`skills/asc/references/coordination.md`（SKILL.mdが「複数Issue、並列worktree…では読む」とするreference）に1文。必要なら`skills/verification-optimization/SKILL.md`の「一時出力」を「一時出力（`TMPDIR`等）」とする。
- 文の趣旨：同じ機器の複数のworktreeでtestを同時に走らせるときは、worktreeごと（または実行ごと）にworktreeの外の専用directoryを`TMPDIR`として渡す（例：`mktemp -d "${TMPDIR:-/tmp}/test-tmp.XXXXXX"`）。利用者のshell設定は変えない。共有の`TMPDIR`で出た失敗を、retryやskipで隠さない。
- worktreeの中（Git管理外）の一時directoryは勧めない：ripgrepのignore crateのtest（`gitignore_no_git`等）は、一時directoryがGitのrepositoryの外にあることを前提にしていると読める。worktreeの中に置くと別の偽の失敗を生む恐れがある（未測定）。また、`git worktree remove`が未追跡のfileのあるworktreeを消さない場合がある。

基準4の目標値・上限の案（ownerの判断の材料）：

- 4(a)：この記録と同じ条件（ripgrep、4並行、各24回、交互）で、分離した条件の共有が原因の不一致を0件。今回の分離の条件の結果（0/96）がこれに当たる。ただしこれは分離の仕組みの効果で、案内を加えたことの効果（Agentが案内に従う率）は示さない。案内の効果を目標にするなら、実際のAgentでの試行が要る（#2026の未決、費用がかかる）。
- 4(c)：`skills/asc/SKILL.md`の毎回読む部分の増加は0 byte。条件付きのreferenceへの追加は1文（約300 byte以内）。並行しない利用者・該当しない案件の時間・tokenの増加は、そのreferenceを読まない限り0。

再検討の条件：

- 案内の採用後に、並行のAgentで`TMPDIR`の共有による偽の失敗が報告されたとき（Agentが案内に従わない）は、CLIの支援（例：`worktree-create`の出力にworktree専用の一時directoryの案を示す）を再検討する。
- Host（Claude Code・Codex）が、Agent・sessionごとに`TMPDIR`を分けるようになったと確認できたときは、案内を外すことを検討する。
- ripgrep以外の案件・言語で、固定の名前の一時directoryを使うtestが無いと分かっても、この案内は残してよい（負担は条件付きの1文だけ）。

## 未確認

- 実際のAgent（Claude Code・Codex）の並行作業での発生と頻度、取り違え・再実行の時間とtoken（#2026の未決。測っていない）。
- 初回のbuildとtestを含む場面、並行数2、Linux。
- ripgrep以外の案件・言語。
- Codexや他のsessionが受け取る`TMPDIR`の値。
- worktreeの中に一時directoryを置いた場合の挙動。

## 再現の手順

shellのscriptは置けないため、コマンドをここに書く。`B`は作業用の専用directory（今回は`/private/var/tmp/asc-2026-tmpdir`。Spotlightの索引を`.metadata_never_index`で止めた）、`S`は#1969 段1bのdirectory（読むだけ）、`R`はこのrepositoryのroot。

```sh
mkdir -p $B/src $B/tmp $B/logs && touch $B/.metadata_never_index
cp -R $S/rust-mac $B/rust-mac && cp -R $S/cargo-home $B/cargo-home     # toolchainと依存（#1969 段1の手順で取得したもの）
git clone --no-hardlinks -q $S/src/ripgrep $B/src/ripgrep
git -C $B/src/ripgrep checkout -q -B asc-base 3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f
for i in 1 2 3 4; do node $R/bin/asc-v05.mjs worktree-create $B/src/ripgrep 2026 test tmpdir-w$i 3e85c6c148fdce38a99ceeb9d2780dc7b03b4a4f; sleep 1; done
cd $R
# 公開した記録（results/）へ追記しないよう、空の別のdirectoryへ出力する
node docs/evidence/2026-tmpdir-isolation/probe/measure.mjs prep    --config docs/evidence/2026-tmpdir-isolation/config.json --base $B --results-dir $B/results
node docs/evidence/2026-tmpdir-isolation/probe/measure.mjs run     --config docs/evidence/2026-tmpdir-isolation/config.json --base $B --results-dir $B/results
node docs/evidence/2026-tmpdir-isolation/probe/measure.mjs summary --config docs/evidence/2026-tmpdir-isolation/config.json --results-dir $B/results
```

`$S`が無い場合は、[#1969 段1の手順](../1969-build-wait-stage1/probe/commands.md)の「macOSのtoolchain」「対象の取得と依存の事前取得」で同じ版を取得する。

## 測定の後の修正（PR #2044のレビュー）

測定は、固定のcommit `bdca72fd9…`の`probe/measure.mjs`で行った。測定の後に、CodeRabbitの指摘で次の4点を直した。どれも、この記録の測定では起きていない事象への備えで、結果は変わらない（192実行すべてが`timedOut: false`で記録され、参照は4実行ともexit 0・1381件。直した後の`summary`で`results/summary.json`がbyte単位で同じになることを確かめた）。

- `--results-dir`：出力先を指定できるようにした（既定は今までどおり`results/`）。再現の手順は別のdirectoryへ出力する。直す前は、再現すると公開した記録へ追記し、反復数が合わず「未判定」になった。
- 起動の失敗（`spawn`の`error`）：測定全体を止めず、その実行を「測れなかった実行」として不一致に数える。
- 時間切れ：新しいprocess groupで起動し、group全体を止めて、`close`を待たずに結果を確定する。直す前は、test binaryがpipeを持って残ると止まり得た。
- 参照の有効条件：4実行がすべてexit 0・時間切れなし・testの結果ありで、かつ一致することを求める。直す前は、4つが同じ失敗でも参照にでき得た。

起動の失敗と時間切れは、存在しないコマンドと`sh -c "(sleep 30) & sleep 30"`（時間切れ2秒）を設定した一時的な設定で`prep`を動かして確かめた（それぞれ起動の失敗・時間切れとして記録され、参照は無効として止まり、`sleep`は残らなかった）。この確認で、手元の`logs/ref-*.log`（公開していない生のlog）は上書きされた。

## 基準4（実装 #2026）

`skills/asc/references/coordination.md`の箇条書きに1項目を加えた（決定：Issue #2026のコメント 7395681453）。上の「結論」「現行のASCの案内」「推奨」「未確認」は#2044の時点の記録で、「未決」「配布物を変えない」「実装はこのPRでは行わない」「並列worktreeのときだけ読む」は、この節の実装（#2026）で置き換わる。

- 4(a)：既存の測定（0/96、0/24回、回の単位の95%上限13.8%）で、仕組みの効果として充足。案内に従う率と、実Agentでの減少は未測定。
- 4(b)：既存のworktree関連のtest（`test/test_worktree_execution.mjs`）は変更せず、通る。全体は`npm test`で確認した（結果はPRに記録）。
- 4(c)：byteは測定済み。`coordination.md` 8197 B → 8596 B（+399 B、上限400 B以内）、`SKILL.md` 35510 B（+0）、配布物のほかのfileとCLIの出力は+0。tokenは未測定。`coordination.md`は並行しない場面でも読まれるため、追加のbyteは該当しない利用者にも届く。
- 4(d)：CIで確認する。
