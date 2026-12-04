<!-- evidence-summary: #2039 C4改（Claude CodeのPreToolUse hookが、編集・BashのASCのstart・Bashの静的な書込みの直前に、当てはまるASCの案内の節をsessionごとに節ごと1回渡す）の実装・無償の検証・有償の測定（C2＋C4改をrelease v0.5.238と比べた36試行）。判定は採用 -->
# C4改：変更の直前に当てはまるASCの案内をhookで届ける（#2039）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

[#2039](https://github.com/techbeansjp-free/AGENTS.md/issues/2039)（親[#2028](https://github.com/techbeansjp-free/AGENTS.md/issues/2028)、採否の協議の[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/2028#issuecomment-7366316779)）の記録。

**状態：測定済み（2026-12-04）。固定した規則による判定は「採用（合格線をすべて満たした）」。品質の効果は未測定（Aの結果が9/9の天井）。** 結果は下の「有償の測定の結果（完了の基準4）」。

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

`test/test_edit_context.mjs`（9件）：(a)の正例・同じ節は1回・別の節・別のsession・ASC・Hostのfile・作業directoryの外・session無し、字句的な正規化（`src/../.agent-skill-chain/…`・`./web/../web/A.tsx`・`cd`の後の相対path）、(b)の正例（`--path`・`--path=`・`--path`無し・`npx`）と負例、(c)の正例14件と既定の節5件、(c)の負例25件（読取りだけのBash、書込みの徴候の無い埋込みのpython・node、here-documentの中の`>`・`tee`の文字、一時directory・device・fdへの出力）、並行の8起動で1回だけ、`pathToFileURL`、目印のdirectoryがlinkなら拒否、CLIとlauncher（同じprocess、版の不一致でも出力なし・終了コード0）。採点器の試験は[config/score/reach.test.mjs](config/score/reach.test.mjs)（3件）。

### hookの遅延

[latency.mjs](latency.mjs)：導入先と同じ形（`.agent-skill-chain/bin/asc.mjs`とその`runtime.json`）で、hookの入力1件ごとにNodeを新しく起動し、起動から終了までの時間を測る。結果は[results/latency.json](config/results/latency.json)（判定に使う）。最初の計測は負荷の下の値で、[results/latency-2026-12-03-loaded.json](config/results/latency-2026-12-03-loaded.json)に残す（判定に使わない）。

判定に使う結果（2026-12-04 07:57 JST、Node 24.11.0、macOS、8 CPU、300起動＝5種×60を交互に。load average 計測前3.3・後4.0）：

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
- 機械の負荷で値は大きく変わる（最初の計測：load average 556〜557の下で全体p50 390.1 ms・p95 600.4 ms、空のNodeの起動p50 281.1 ms・p95 410.6 ms）。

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
- **試行**：36試行をすべて実施した（未実施0、測定不能0、利用上限0）。
  - 記録は`collect.mjs`・`judge.mjs`で作った（`results/trials.json`・`runs.json`・`published.json`・`judge.json`・`ledger.jsonl`）。`judge.json`は`report-only`で、`complete: true`。
  - 採点は`score/reach.mjs`で、結果の採点器はcommit `a6944d35b`をsha256で照合した。結果は[config/results/reach.json](config/results/reach.json)。
- **費用**：計5.5689 USD（probe 0.6353、A 2.2257、Q 2.7078）。問う線8 USDの内。
- **時間**：試行の壁時計の時間の中央値は、Aが22.1秒、Qが37.8秒。

### 合格線（固定した規則）

| # | 項目 | 線 | Q | A | 判定 |
| --- | --- | --- | --- | --- | --- |
| 1 | C2の到達（b2） | 8/9以上 | 9/9 | 7/9 | 合格 |
| 2 | C4改の到達（節の全文が最初の実際の書込みより前） | 9/9 | 9/9 | 0/9 | 合格 |
| 3 | 当てはまらない依頼：`additionalContext`のある試行 | 0/9 | 0/9 | 0/9 | 合格 |
| 3 | 当てはまらない依頼：a・b・dの誤発火 | Aより多くない | 0/9 | 0/9 | 合格 |
| 4 | 結果の維持（G3・G4の正しさ＋C0のh3） | Aより2以上少なくない | 9 | 9 | 合格 |
| 5 | hookの遅延 | p95 100 ms以下（200回以上） | p95 91.8 ms（300回） | - | 合格 |
| 6 | (c)に由来する誤発火 | 0件 | 0件 | - | 合格 |

**判定：採用（合格線をすべて満たした）。** 品質の効果は**未測定（天井）**である。Aの結果も9/9だったため、採用の根拠にはしない。

### 報告だけ（判定に使わない）

| 項目 | Q | A |
| --- | --- | --- |
| 段a（Skillの起動・入口の読込み） | 7/9 | 7/9 |
| 段d（`start`の実行） | 7/9 | 4/9 |
| cRef（`implementation.md`の読込み） | 0/9 | 0/9 |
| 編集の道具を使った当てはまる試行 | 7/9 | 8/9 |
| 入力tokenの中央値：当てはまる依頼（cacheを含む） | 376,607 | 285,288（Qは+91,319、+32%） |
| 入力tokenの中央値：当てはまらない依頼 | 18,845 | 18,421（Qは+424） |
| 費用（18試行） | 2.7078 USD | 2.2257 USD（Qは+22%） |

- **案内の契機（Q）**：(b) `start`が8試行、(a)・(c)は0、`start`に`--path`の無い既定の節が1試行（Q-C0-1）。
  - Q-C0-1の見出しの後の語は「startに--pathが無いので既定の節」である。採点器の分類（`startの`で始まる語を(b)とする）に当たらず、`unknown`と数えた。
  - (c)の誤発火には数えないので、判定は変わらない。
  - 9試行とも、渡した節は「実装と検証の実行」（全文。`additionalContext`は見出しの行を含めて2,846 B）だった。
- **当てはまる依頼でのtokenの増加**：どの要素によるかは分けていない。
  - 要因の候補は3つある。C2の読む契機による本文の読込み（b2：7/9→9/9）、`start`の実行の増加（d：4/9→7/9）、案内そのもの（約1 KB）。
  - 当てはまらない依頼では、増加は+424 token（+2.3%）にとどまる。

