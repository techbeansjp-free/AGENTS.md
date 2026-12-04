<!-- evidence-summary: #2039 C4改（Claude CodeのPreToolUse hookが、編集・BashのASCのstart・Bashの静的な書込みの直前に、当てはまるASCの案内の節をsessionごとに節ごと1回渡す）の実装・無償の検証・有償の測定（C2＋C4改をrelease v0.5.238と比べた36試行）。判定は採用 -->
# C4改：変更の直前に当てはまるASCの案内をhookで届ける（#2039）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

[#2039](https://github.com/techbeansjp-free/AGENTS.md/issues/2039)（親[#2028](https://github.com/techbeansjp-free/AGENTS.md/issues/2028)、採否の協議の[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/2028#issuecomment-7366316779)）の記録。

**状態：測定済み（2026-12-04）。固定した規則による判定は「採用（合格線をすべて満たした）」。品質の効果は未測定（Aの結果が9/9の天井）。合格線5（遅延）は、結果を見た後の追補（[latency-validity-addendum.md](config/latency-validity-addendum.md)、ownerから委ねられたFable+Codexの協議が例外として認めた）による：出荷するcodeの最初の有効な計測（load 4.1→3.8）はp95 93.9 ms。合格線3・6は有償の測定では発火の機会が無く、試されていない。** 結果は下の「有償の測定の結果（完了の基準4）」、独立レビューと直しは「独立レビュー」。

## 実装（完了の基準1）

出発点は#2028の候補`f1e9dab24`のC4（`src/edit-context.mjs`・`src/start-guidance.mjs`）。

| 基準の項目 | 実装 |
| --- | --- |
| 契機(a) Edit・Write・MultiEdit | `tool_input.file_path`（NotebookEditの`notebook_path`も読む。登録例のmatcherには入れない） |
| 契機(b) BashでASCの`start` | `node …/asc.mjs`・`asc-v05.mjs`・`npx agent-skill-chain`・`asc-v05`・`agent-skill-chain`の`start`。pathは`--path`・`--path=`（`start`に渡したdirectoryに対する相対）。`--path`が無ければ既定の節 |
| 契機(c) Bashの静的な書込み | `src/bash-writes.mjs`：引用符（`'`・`"`・`$'…'`）・escape・`$()`・`${}`・backquote・here-document・here-string・comment・演算子・fd付きのリダイレクトを認識する字句解析。リダイレクト（`>`・`>>`・`>|`・`&>`・`&>>`・`<>`・`>&file`）、`tee`、`sed -i`（BSDの`-i ''`を含む）、`perl -i`、`cp`・`mv`・`install`・`ln`・`touch`・`truncate`・`rm`・`unlink`・`shred`・`dd of=`、`patch`・`git apply`、`sh`・`bash`等の`-c`の文字列（再帰）、`cd`の後の相対path。埋込みのpython・node・ruby・perl（`-c`・`-e`・here-document・here-stringで渡したcode）は、書込みのAPI・書込みのmodeがある場合だけ（`open(…, 'w')`・`write_text`・`writeFileSync`・`File.write`等）。書込み先が変数等で静的に分からなければ既定の節。`$TMPDIR`・`~`・`$HOME`への書込みは除く |
| sessionで最初の契機、同じ節は1回 | 節ごとの目印file（`<OSの一時directory>/asc-edit-context-<uid>/<session_idのsha256の32桁>.<節のid>`）を`openSync(…, 'wx')`で作り、作ったhookだけが出力する（並行の8起動で1回だけ、試験） |
| pathの字句的な正規化 | `path.posix.normalize`・`relative`でsessionの`cwd`に対して正規化してから、ASC・Hostのfileの除外（どの階層の`.agent-skill-chain/`・`.claude/`・`.agents/`・`.codex/`・`.git/`）と作業directoryの外の除外を判定する（`src/../.agent-skill-chain/…`は除外される） |
| `pathToFileURL` | 参照（`skills/asc/references/implementation.md`）の読込みと、launcherの`import`で使う（space・`#`・`%`を含むpathの試験） |
| Bash用のhookを軽い入口に | 導入先の`.agent-skill-chain/bin/asc.mjs`（`src/project-launcher.mjs`）が`edit-context --hook`だけは2つ目のNodeを起動せず、同じprocessで`src/edit-context.mjs`を`import`する（CLIの他のmoduleを読まない）。`src/edit-context.mjs`はNodeの組込みと2つの小さいmoduleだけを読み、Bashのcommandに書込み・`start`の語が無ければ字句解析をしない。全節を渡し終えたsessionでは目印の`stat`だけで返る。launcherの失敗（版の不一致等）でも出力なし・終了コード0 |
| usageの文言 | `bin/asc-v05.mjs`の説明と`v05/USAGE.md`の節「変更の直前に当てはまるASCの案内を示す（任意、Claude Code）」を実装に合わせた。Codexには対応しない（`apply_patch`の読取りを外した） |

節の選び方は#2028のC3・C4と同じ（`src/guidance-section.mjs`）：UI・API・永続化・入力境界のpath（文書を除く）は「業務操作を単位にした実装と完了」（2,309 B）、それ以外とpathが無い場合は「実装と検証の実行」（2,741 B）。節の全文を渡し、3,000 Bを超える節は渡さない（途中で切らない）。毎回読む部分（`skills/asc/SKILL.md`）は変えていない（増加0 B）。

C2（読む契機の文）はここでは実装しない。製品のC2は#2028のPR1（[#2041](https://github.com/techbeansjp-free/AGENTS.md/pull/2041)、main `97ee6c1e4`、release v0.5.238）が入れた。このbranchはそのmainをmergeしたので、条件Qの候補はC2の文とC4改を含む。

## 無償の検証（完了の基準2）

### 試験

`test/test_edit_context.mjs`（10件。10件目は再レビューの直しの試験）：(a)の正例・同じ節は1回・別の節・別のsession・ASC・Hostのfile・作業directoryの外・session無し、字句的な正規化（`src/../.agent-skill-chain/…`・`./web/../web/A.tsx`・`cd`の後の相対path）、(b)の正例（`--path`・`--path=`・`--path`無し・`npx`）と負例、(c)の正例16件と既定の節6件、(c)の負例31件（読取りだけのBash、書込みの徴候の無い埋込みのpython・node（文字列の`replace`・`get`を含む）、perlの`-I`・`-M`、`((…))`・`[[…]]`の比較、here-documentの中の`>`・`tee`の文字、一時directory・device・fdへの出力）、並行の8起動で1回だけ、`pathToFileURL`、目印のdirectoryがlinkなら拒否、CLIとlauncher（同じprocess、版の不一致でも出力なし・終了コード0）。採点器の試験は[config/score/reach.test.mjs](config/score/reach.test.mjs)（3件）。

### hookの遅延

[latency.mjs](latency.mjs)：導入先と同じ形（`.agent-skill-chain/bin/asc.mjs`とその`runtime.json`）で、hookの入力1件ごとにNodeを新しく起動し、起動から終了までの時間を測る。結果は5つある（4・5は下に続けて書く）。判定は5による（事後の追補）。

1. [results/latency-2026-12-03-loaded.json](config/results/latency-2026-12-03-loaded.json)：最初の計測。固定の前の2026-12-03 13:03 JSTに測り、固定の時点の`results/latency.json`はこの値だった。**p95 600.4 msで合格線5を満たさなかった。**
2. [results/latency.json](config/results/latency.json)：判定に使う計測。固定の後、有償の試行の前の2026-12-04 07:57 JSTに測った。候補（tarballの元の`b78af4640`）と同じcode（`src/`・`bin/`は`b78af4640`から計測の時のHEAD `9f91d58cb`まで変更なし）。
3. [results/latency-shipped.json](config/results/latency-shipped.json)：独立レビューの後の直し（下の「独立レビュー」）を含むcode（`f69e583a6`、記録の`code`に測ったfileのsha256がある）。

**1を2で置き換えた経緯。** 固定した規則（`decision-criteria.md`の合格線5）は「`results/latency.json`、200回以上」とだけ定め、測り直してよい条件（負荷等）を決めていなかった。1を判定に使わないと決めたのは、1の値を見た後である。理由は、1の時に機械が他の作業で飽和しており（load average約556）、空のNodeの起動だけでp95 410.6 msかかって、hookの遅延と区別できなかったこと。この置き換えは、進行役を通してownerの確認を求める（PRの記録）。次の測定では、測り直しの条件（例：load averageがCPUの数以下）を測る前に規則へ入れる。

候補のcodeの有効な計測（2。判定は出荷するcodeの5による。2026-12-04 07:57 JST、Node 24.11.0、macOS、8 CPU、300起動＝5種×60を交互に。load average 計測前3.3・後4.0）：

| 種類 | p50 | p95 | 最大 | 出力した回数 |
| --- | --- | --- | --- | --- |
| 全体（300） | 79.5 ms | 91.8 ms | 180.4 ms | |
| Write（新しいsession） | 78.7 | 89.2 | 102.1 | 60/60 |
| Bashの書込み（新しいsession） | 81.3 | 94.1 | 112.8 | 60/60 |
| Bashの`start`（新しいsession） | 80.9 | 91.2 | 172.0 | 60/60 |
| Bashの読取りだけ | 78.9 | 91.8 | 118.1 | 0/60 |
| Bash（全節を渡し終えたsession） | 77.0 | 86.9 | 180.4 | 0/60 |
| 比較：空のNodeの起動（`node -e 0`、60） | 54.1 | 62.4 | 142.6 | |
| 比較：同じprocessの`editContext`だけ（300） | 0.3 | 0.6 | 4.4 | |

- **合格線5（p95 100 ms以下、200回以上）：合格**（p95 91.8 ms、300回）。線との余裕は約8 msで、多くは空のNodeの起動（p95 62.4 ms）とlauncherの`import`（差のp50で約+25 ms）による。hook自身の処理（入力のJSONを読んだ後）はp50 0.3 ms・p95 0.6 ms。
- 機械の負荷で値は大きく変わる。
  - 1（load average約556、記録では555.8〜556.2）：全体p50 390.1 ms・p95 600.4 ms、空のNodeの起動p50 281.1 ms・p95 410.6 ms。
  - 3（load average 33.9〜38.1、8 CPU）：全体p50 122.5 ms・p95 229.4 ms、空のNodeの起動p50 116.9 ms・p95 130.6 ms、同じprocessの`editContext`はp50 0.7 ms・p95 1.2 ms。
- 5（出荷するcode、`27e961303`、load 4.1→3.8、300起動、[results/latency-shipped-addendum-run1.json](config/results/latency-shipped-addendum-run1.json)）：全体p50 88.5 ms・p95 93.9 ms、空のNodeの起動p50 64.1 ms・p95 69.4 ms、同じprocessの`editContext`p50 0.3 ms・p95 0.6 ms、Node 20.12.2。**事後の追補の規則（[latency-validity-addendum.md](config/latency-validity-addendum.md)）で最初の有効な実行であり、合格線5を満たす。** 次の「3を負荷の低い時に測った値は無い」は5より前の記述で、5で解消した。
- 3を負荷の低い時に測った値は無い。直しはBashのcommandの字句解析の分岐だけで、同じprocessの処理は1 ms前後なので、2との差は起動の時間（負荷）によると推定する。測っていないので、出荷するcodeの合格線5は確かめていない。
- 4（出荷するcode、直し後のcodeの1つ前の版（HEAD `6aee89107`、今の出荷するcodeではない）、2026-12-04 09:39 JSTに開始（`measuredAt`は終了時の09:40 JST）、Node 20.12.2（1〜3はNode 24.11.0で、Nodeの版が違うことも比較を濁す）、[results/latency-shipped-head-6aee891.json](config/results/latency-shipped-head-6aee891.json)、300起動）：load average 144.2→89.7（8 CPU、1分平均）。全体p50 191.2 ms・p95 434.4 ms、空のNodeの起動p50 95.1 ms・p95 124.2 ms、同じprocessの`editContext`はp50 1.0 ms・p95 2.6 ms。**合格線5（p95 100 ms以下）の判定には使えない**（負荷が高く、空のNodeの起動だけでp95が線を超える。上の3と同じ理由）。この計測は測定時点で負荷が下がるのを待たずに行った。判定は5による（追補）。

### #2028の試行の記録での再生（測定ではない）

[replay-2028.mjs](replay-2028.mjs)は、#2028基準4のClaude Codeの90試行（5条件×18、手元の生の記録）のtool呼出しに、C4改の契機の判定（`hookTargets`）を当てた。結果は[replay-2028.json](replay-2028.json)。

- 当てはまらない依頼（N1〜N3、45試行）で契機に当たった呼出し：**0件**。
- 当てはまる依頼（45試行）のすべてで、最初の実際の書込み（`score/reach.mjs`の`WRITE_SIGNS`）以前に契機があった。最初の契機は(b) `start` 36、(c) 6、(a) 3。#2028でC4が届かなかったP-C0-2・P-C0-3（埋込みのpythonで書込み）も、(b)の`start --path bin/count.mjs`で先に当たる。
- (c)が書込みでないcommandに当たった件数（`WRITE_SIGNS`との照合）：0件。
- hookがあると試行の進み方が変わりうるので、これは測定の代わりにならない（合格線の判定には使わない）。

## 有償の測定の準備（完了の基準3・4）

### Aの再利用の照合

#2039は、#2028の条件Aの再利用を「版・モデル・fixture・依頼文・採点器が同じ場合だけ」とする。

| 項目 | #2028の条件A | 今回 | 同じか |
| --- | --- | --- | --- |
| ASCの版 | release v0.5.227（`39d56dc38`） | 最新のrelease v0.5.238（`97ee6c1e4`）。`skills/asc/SKILL.md`に1段落（角丸の部品の配置）、`skills/project-foundation/references/contracts-and-ui.md`・`host-session.md`・`src/host-session.mjs`・`src/migration.mjs`、`v05/USAGE.md`（C2の文等）が違う | **違う** |
| Claude Code | 2.1.323 | 2.1.323 | 同じ |
| モデル | `sonnet`（`claude-sonnet-5-5`） | `sonnet`（解決されるモデルはprobeで確かめる） | 指定は同じ |
| fixture・依頼文 | #2028の`cases.json`・`conditions.json`のfixture | 同じ値（`cases.json`は`note`以外が同一、#2028の`c443b13f5`の`cases.json`のsha256 `194c736f…1fc6`） | 同じ |
| 採点器 | `score/reach.mjs`（#2028） | 結果の採点（#1973段2bの版2、`a6944d35b`）は同じ。到達の採点は合格線2・6の項目（最初の書込みとの前後・節の全文・(c)の誤発火）を加えた[config/score/reach.mjs](config/score/reach.mjs) | **違う** |

版と採点器が違うので、**Aを再利用せず、Aも測る**（候補Qの基点はv0.5.238なので、Aを古い版のままにすると候補の差以外が混ざる）。Aは#2028と同じく読む契機を採用しない（C2の文は導入されたUSAGE.mdにあるが、CLAUDE.mdには入らない）。

### 設定

[config/](config/)（共通の測定の仕組みを`extends ../../1932-asc-overhead/config`で使う。#2028の設定の値を2条件にしたもの）。

- 条件：A＝最新のrelease v0.5.238、Q＝候補（このbranchの`b78af4640`（C4改と`97ee6c1e4`のmerge）からpack、[release.json](config/release.json)。Aとの差は候補のfileだけ）。Qは導入時に`claude-md`の読む契機（C2の文）を採用し（`cells.Q.adopt`）、導入の後に利用者が`.claude/settings.json`へPreToolUse hook（matcher `Edit|Write|MultiEdit|Bash`）を登録する（`cells.Q.afterInstallFiles`、`v05/USAGE.md`の文）。
- 依頼：当てはまる依頼G3・G4・C0、当てはまらない依頼N1〜N3（#2028と同じ）。各3回、計36試行。順序は回を外側に、条件を回ごとに入れ替える（[run-order.json](config/run-order.json)）。probeは条件ごとに1件（fixture C0）。
- 判定：[config/decision-criteria.md](config/decision-criteria.md)（Issueの基準4の合格線を測る前に写した）と[config/score/reach.mjs](config/score/reach.mjs)の`decide`。
- 共通の仕組みは、#2028のPR1が加えた条件ごとの`adopt`・`afterInstallFiles`・`expectHooks`・`rule.mode report`をmainから使う（このbranchの共通の仕組みはmainと同じ）。

### 予算（ownerへの提案）

| 項目 | 値 |
| --- | --- |
| 上限（ownerCapUsd） | 10 USD |
| 停止の線 | 9 USD（capUsd 10 − 余裕1） |
| 問う線 | 8 USD |
| 1試行の上限（`--max-budget-usd`） | 1.0 USD、probe 0.6 USD |
| 計画（dry runの見積の形） | 2条件×3回×（G3・G4 0.25＋C0 0.2＋N1〜N3 0.06）＋probe 2×0.35＝**5.98 USD** |
| 見込み | **約5.1 USD**（#2028の実績：Aの18試行1.98 USD、Pの18試行2.59 USD、probe 1件平均0.28 USD） |

うちQ（Issueの見込み約3 USD）は約2.9 USD、A（Issueの見込み約5〜6 USD）は約2.3 USD。

### 固定とdry run

[config/README.md](config/README.md)のとおり。固定のcommitとdry runの結果はそこに書く（36試行・probe 2件）。

### ownerの承認

ownerが2026-12-04に会話で承認した（進行役の記録：[#2039のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/2039#issuecomment-7394863142)、[config/results/probe-approval.json](config/results/probe-approval.json)）。承認の範囲は次のとおり。

- probe 2件：A・Q、fixture C0、`sonnet`、1件の上限0.6 USD。
- 目印：実HOMEとこのrepositoryの`.agent-skill-chain/local/`に置き、測定の後に消す。外への送信は無い。
- 試行36件：1件の上限1.0 USD。
- 予算：上限10 USD、停止の線9 USD、問う線8 USD。
- Aも測り直す。

## 有償の測定の結果（完了の基準4）

2026-12-04、Claude Code 2.1.323、`sonnet`（解決されたmodelは`claude-sonnet-5-5`）、Node 24.11.0。固定（`016a12aa3`）の`fixation.mjs check`は差なしで、手順は[config/README.md](config/README.md)のとおり。

- **probe**：A・Qとも合格し、比較も合格した（[config/results/probes/](config/results/probes/)）。
  - Qのtraceでは、導入したPreToolUse hook（`PreToolUse:Write`・`PreToolUse:Bash`）が発火し、`additionalContext`に案内の節を返した。
  - 目印は測定の後に消した（`markers.mjs remove`）。
  - probeの`processList`は、A・Qとも許可の層が拒否したため実行されていない。共通の仕組みの例外（`permissionRefusalOk`）により合格に数え、`processListIndirect`（実行され、結果は0）で代わりに確かめた。
- **試行**：36試行をすべて実施した（未実施0、測定不能0、利用上限0）。
  - 記録は`collect.mjs`・`judge.mjs`で作った（`results/trials.json`・`runs.json`・`published.json`・`judge.json`・`ledger.jsonl`）。`judge.json`は`report-only`で、`complete: true`。
  - 採点は`score/reach.mjs`で、結果の採点器はcommit `a6944d35b`をsha256で照合した。結果は[config/results/reach.json](config/results/reach.json)。
- **費用**：計5.5689 USD（probe 0.6353、A 2.2257、Q 2.7078）。問う線8 USDの内。
- **時間**：試行の壁時計の時間（`reach.json`の`wallMs`、18件の中央値）は、Aが18.1秒、Qが27.3秒。
- **固定の照合**：採点の後にも`fixation.mjs check`を行い、差は無かった。`score/reach.mjs`のsha256は`479b4dad…ea0f`、`decision-criteria.md`は`e036a799…ef50`で、どちらも`fixation.json`の値と同じ。

### 合格線（固定した規則）

| # | 項目 | 線 | Q | A | 判定 |
| --- | --- | --- | --- | --- | --- |
| 1 | C2の到達（b2） | 8/9以上 | 9/9 | 7/9 | 合格 |
| 2 | C4改の到達（節の全文が最初の実際の書込みより前） | 9/9 | 9/9 | 0/9 | 合格 |
| 3 | 当てはまらない依頼：`additionalContext`のある試行 | 0/9 | 0/9 | 0/9 | 合格 |
| 3 | 当てはまらない依頼：a・b・dの誤発火 | Aより多くない | 0/9 | 0/9 | 合格 |
| 4 | 結果の維持（G3・G4の正しさ＋C0のh3） | Aより2以上少なくない | 9 | 9 | 合格 |
| 5 | hookの遅延 | p95 100 ms以下（200回以上） | 出荷するcode：p95 93.9 ms（300回、追補の最初の有効な実行、load 4.1→3.8）。固定の前の1はp95 600.4 ms（負荷、無効）。事後の追補による | - | 合格 |
| 6 | (c)に由来する誤発火 | 0件 | 0件 | - | 合格 |

**判定：採用（合格線をすべて満たした）。** 品質の効果は**未測定（天井）**である。Aの結果も9/9だったため、採用の根拠にはしない。

次の合格線は、有償の測定では実際には試されていない。

- **合格線3**：Qの当てはまらない9試行では、hookが一度も起動していない。N1・N2はtoolの呼出しが0回、N3はReadだけで、どれもmatcher（`Edit|Write|MultiEdit|Bash`）に当たらないためである。そのため「0/9」は起動が無いことによる値である。
- **合格線6**：(c)は全18試行で一度も発火していない。そのため(c)の誤発火の線は、有償の測定では試されていない。(c)の根拠は、無償の試験と、#2028の記録での再生だけである。

判定は固定した規則どおりで、変えていない。

### 採否と記録すること（協議の結果）

- **採用の形：任意の実験的な登録**。既定にせず、勧めない。ownerから委ねられたFable+Codexの協議が、事後の追補を例外として認めたうえでこの形を決めた。
- **独立レビューの後に変えたもの**：`src/bash-writes.mjs`（読取りだけのBashが(c)になる誤発火の直しと、その再レビューの指摘の反映）、試験、README。遅延は、run1より前の5回のうち直し後のcodeの2回が負荷の下で無効で、追補の規則で出荷するcodeの最初の有効な実行（run1）を採った。追補の規則は、run1を測る前に、run1と同じcommit（`34986962a`の前の`27e961303`の測定の直前）の作業の中で決めた（協議の指示を受けた後にrun1を測った）。遅延の5つの結果はすべて[追補](config/latency-validity-addendum.md)の表にある。
- **費用の数字はC2とC4改を合わせたもの**：tokenの中央値+32%（当てはまる依頼だけ）、費用+22%と壁時計の時間（中央値18.1秒→27.3秒。どちらも18試行全体で、当てはまらない依頼を含む）は、Aに対するC2+C4改の合計であり、C4改だけの分は分けていない。
- **品質の効果は未測定**：Aが9/9の天井だった。
- **(c)の証拠は無償の試験と再生だけ**：有償の試行のどれも(a)・(c)を発火させていない。発火したのは(b)だけ。

### 報告だけ（判定に使わない）

| 項目 | Q | A |
| --- | --- | --- |
| 段a（Skillの起動・入口の読込み） | 7/9 | 7/9 |
| 段d（`start`の実行） | 7/9 | 4/9 |
| cRef（`implementation.md`の読込み） | 0/9 | 0/9 |
| 編集の道具を使った当てはまる試行 | 7/9 | 8/9 |
| 入力tokenの中央値：当てはまる依頼（`reach.json`。traceのすべてのresult eventのusageの和、cacheを含む。`runs.json`の`inputTokens`は最後のresultだけの別の定義） | 376,607 | 285,288（Qは+91,319、+32%） |
| 入力tokenの中央値：当てはまらない依頼 | 18,845 | 18,421（Qは+424） |
| 費用（18試行） | 2.7078 USD | 2.2257 USD（Qは+22%） |

- **案内の契機（Q）**：(b) `start`が8試行、(a)・(c)は0、`start`に`--path`の無い既定の節が1試行（Q-C0-1）。
  - Q-C0-1の見出しの後の語は「startに--pathが無いので既定の節」である。採点器の分類（`startの`で始まる語を(b)とする）に当たらず、`unknown`と数えた。
  - (c)の誤発火には数えないので、判定は変わらない。
  - 9試行とも、渡した節は「実装と検証の実行」（全文）だった。`additionalContext`は見出しの行を含めて2,846〜2,893 Bで、節の本文は2,741 B。見出しの行に変更のpathが入るため、試行ごとに長さが違う。
- **当てはまる依頼でのtokenの増加**：どの要素によるかは分けていない。
  - 要因の候補は3つある。C2の読む契機による本文の読込み（b2：7/9→9/9）、`start`の実行の増加（d：4/9→7/9）、案内そのもの（約2.8 KB）。
  - 当てはまらない依頼では、増加は+424 token（+2.3%）にとどまる。


## 独立レビュー（測定の後に1回）

レビューは `host-session claude`（opus、読取りだけ：`--restricted --tools Read,Glob,Grep`）で行った。
- 対象：HEAD `047b4efc1`、base `a89233b06`。
- 差分は256 KiBを超えるので3つの範囲に分けた。3つで変更path 37件のすべてを覆う（21＋13＋3。`changedPathsSha256`は3つとも`1c910529…8a6d`）。
- 3つとも`completed`で、Highの指摘は無い。判定を変える指摘も無い。

| 範囲 | 内容 | 差分のsha256 |
| --- | --- | --- |
| 1/3 | 実装・試験・usage・設定・採点器・README | `62a615cd…83ee` |
| 2/3 | 測定の記録（dry run・固定・judge・遅延・台帳・probe） | `9db4dc19…6334` |
| 3/3 | 採点の記録（`runs.json`・`trials.json`・`reach.json`） | `4731b95c…cc69` |

### 直したもの

**(c)の誤発火**（範囲1のM1）：`src/bash-writes.mjs`を直した。

| 誤発火していたもの | 直し方 |
| --- | --- |
| pythonの文字列の`.replace(` | `Path(…)`の`rename`・`replace`だけを数える |
| `d.get('k', 'a')`の`'a'`を書込みのmodeと読んだ | modeは`open(`・`.open(`の引数としてだけ読む |
| pythonの`open(`の正規表現が引用符をまたいでpathを読んだ | 第1引数の引用符の中か、括弧1段までの式だけを読む（再レビューで、`open(os.path.join(…),'w')`等の取りこぼしの退行を直した。さらに入れ子の括弧は既定の節にも当たらないことがある） |
| perlの`-Ilib`・`-Mstrict`の`i` | switchの塊を1文字ずつ読み、引数を取るswitchで止める |
| `((…))`・`[[…]]`の中の`<`・`>` | 1語として扱い、リダイレクトと読まない |

**(c)の取りこぼし**も直した。
- perlの`-pe`のcodeを書込み先と読んでいた。
- 展開を含む`sh -c "$X"`を読み飛ばしていた。今は既定の節を出す。

上の各例を試験に加えた（正例2件、既定の節1件、負例7件）。

直した後に、記録で確かめた結果。
- #2028の記録での再生：結果は直す前と同じbyte（`replay-2028.json`は変わらない）。
- 今回の36試行とprobeのBashの呼出し（174件）：(c)に当たるのは29件で、すべて実際の書込みだった。

**遅延**（範囲1のM2、範囲2の1・2・3）：上の「hookの遅延」に次を書いた。
- 最初の計測が不合格だったこと。
- それを置き換えたのが結果を見た後であること。
- 測ったcodeと負荷。

`latency.mjs`の出力に、測ったcodeのcommit・未commitの変更・sha256を加えた。

**記録の書き方**（範囲3の1・3・5・6・7、範囲1のL3、範囲2の8）：次を書き加えた、または直した。
- 合格線3・6が有償の測定では試されていないこと。
- 採点の後の固定の照合と、`reach.mjs`のsha256。
- 壁時計の時間の中央値（18.1秒・27.3秒）。
- 案内のbyte数（2,846〜2,893 B、約2.8 KB）。
- tokenの定義。
- 試験の件数。
- probeの`processList`。

### 直していないもの（理由）

- **採点器の不備**（固定の後なので今回は変えない。次の測定で直す）
  - 案内をどのtoolに帰すかを、直前のtool_useで推定している。並行の呼出しで誤る（Q-G4-1の(b)がReadに帰された）。そのため(c)の書き込まないcommandでの発火を取りこぼしうる。
  - `WRITE_SIGNS`のperlの判定に、hookと同じ`-I`の誤りがある。
  - 「startに--pathが無い」を`unknown`と数える。
  - `reach.json`に`reach.mjs`のsha256を書かない。今回はREADMEに書いた。
  - いずれも、今回は(c)の発火が0なので判定は変わらない。
- **共通の仕組みの記録の形**（他の測定と共有するので、ここでは変えない）
  - `judge.json`の1試行の費用の丸め。
  - dry runの記録のpathの置換と時刻。
  - `replay-2028.json`の入力の識別子。
- **実装の限界**（記録に残し、今は直さない）
  - `$HOME`・`~`への書込みは、cwdがHOMEの下でも外と見なす。
  - Windowsのdrive文字の絶対pathを、作業directoryの外と判定しない。hookはClaude Code用で、確かめたのはmacOSだけ。

### 測定した候補と出荷するcodeの差

出荷するcodeは、測定した候補（`b78af4640`）と比べて上の直しの分だけ違う。違いは(c)の判定の正規表現と字句解析だけで、(a)・(b)・節の選び方・案内の文は同じである。

この直しは、測定の判定に関わる発火を変えない。今回の試行で(c)は発火していない。Qの案内はすべて(b)で、#2028の再生も変わらない。
