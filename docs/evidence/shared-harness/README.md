<!-- evidence-summary: 評価記録ではなく、共通の測定の仕組み -->
# 共通の測定の仕組み（shared harness）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

「ASCのSkillが、書込みのtoolがある利用者同等の隔離した環境で読まれ、適用されるか」を測る仕組みを1つにまとめたもの。#1820の段階2のharness（`docs/evidence/1820-write-tools-read/stage2/harness/`）を一度だけ写し、Issueごとの値を設定のdirectoryから読む形にした（#1823、ownerの決定）。**以後の測定は、Issueごとに設定のdirectoryだけを置き、この仕組みを写さない。**

## 画面デザインの評価（#1835）

画面デザインを評価者（Fable・Codex）に比べさせる測定は、この仕組みとは別の手順で行う。3層（層1：機械判定の下限、層2：既知の劣化による評価者の校正、層3：ownerの盲検の一対比較）を総合点にまとめずに報告する。手順・道具・結果は[1835-design-eval-layers](../1835-design-eval-layers/README.md)にある。#1835では、画面を並べて見せる一対比較が既知の劣化を最もよく見分け、講評を点にする方式は、FLRが不採用、SSRはこの形（ペルソナ無し・画面ごとの講評1件）では不採用だった（論文の形のSSRは未判定）。道具はこのdirectoryへ移していない。良い案どうしの比較では、一対比較もownerとの一致が両評価者で偶然と区別できず、使わないと決めた（[#1852](../1852-p-good-pairs/README.md)）。

## 過去の写しの扱い

#1807・#1814・#1815・#1817・#1820の各directoryにあるharnessの写しは、その測定の記録として残す。**変更・拡張しない。** 新しい測定に必要な変更は、ここに加える（下の「変更するとき」）。

## 設定のdirectory

すべてのcommandは`--config <dir>`か環境変数`ASC_EVAL_CONFIG`で設定のdirectoryを受け取る（`config.mjs`）。harnessのdirectoryにIssueのfileは置かない（試験が確かめる）。

| file | 内容 |
| --- | --- |
| `conditions.json` | Issue番号・目印の名前（`markerTag`）、条件（`cells`：toolの水準、`release.json`の項目、`release`か`candidate`か）、toolの水準、fixture（`app`：fixture Aと追加のfile、`design`：sha256で固定した画面の依頼のfile）、`--max-turns`、予算（上限・余裕・1試行の予算・以前の段階の費用`priorSpend`・見込み）、判定の規則（`rule`）、別に報告する部分集合（`subsets`）、dry runの比較（`dryRun`） |
| `release.json` | 条件ごとのtarballとsha256。`placeholder`の項目や埋まっていないsha256は何も固定しない |
| `cases.json` | 依頼・期待するSkill・reference（条件ごとに`referencesByCondition`）・回答の目印 |
| `run-order.json` | 実行の順序 |
| `decision-criteria.md` | 判定の規則の文章 |
| `README.md` | 最初の固定の記録のcommitを書く（`run-trial.mjs`が照合する） |
| `results/` | `probe-approval.json`（ownerの目印fileの承認）、`fixation.json`、公開する結果 |

## 守っていること（#1820の段階2から変えていない）

- 固定した順序・必須の置き換え・完了と費用の線の規則・probeの回数の制限（`order.mjs`）。
- 精算のsha256（`ledger.mjs`）、台帳の手での編集の検出、公開した台帳。
- 固定の記録（`fixation.mjs`。設定の5fileと共通の仕組みのmodule 18件（#1932で`overhead`、#1887で`fake-host`を加えた。それまでは16件）のsha256）と`refix`（probeの後の`probe-check.mjs`の是正だけ）。
- 有料の実行の環境変数（`ASC_EVAL_ALLOW_PAID=1`）。`release.json`に仮の値がある間は、すべての有料の実行と固定の記録を拒否する。
- 隔離：試行ごとの空のHOMEと設定directory、`--settings`のsandbox、認証は`CLAUDE_CODE_OAUTH_TOKEN`（または`ANTHROPIC_API_KEY`）だけ、試行のdirectoryの祖先に`CLAUDE.md`・`AGENTS.md`・`.claude`・`.git`等が無く、repositoryと実HOMEの外であること（`guard.mjs`）。
- probe（隔離の確認）を試行の記録から計算し直す照合。

## 生の実行記録を公開しない（#1823の決定B）

`collect.mjs`は、生のtraceをrepositoryへ写さない。公開するのは次だけである。

- `trials.json`：試行ごとの小さな要約（条件・依頼・導入の出所・model・費用・turn・時間・生の`trace.jsonl`と`meta.json`のsha256等）。
- `runs.json`：試行ごとの採点（`score.mjs`）。読んだASCのbyte（`ascBytesRead`）、入力トークン、読んだreferenceを含む。
- `ledger.jsonl`：台帳。
- `published.json`：上の3fileのsha256と、手元の生の記録の識別子`rawRunsSha256`。
- `judge.json`（`judge.mjs`）と`probes/`（`probe-check.mjs publish`）。

`judge.mjs`は、手元（scratch）の生の記録から公開する記録を作り直し、byteで照合してから判定する。生の記録が手元に無ければ判定できない（第三者は、公開した採点と台帳のsha256までを照合できる）。

## 試験

```text
node --test docs/evidence/shared-harness/test/harness.test.mjs
```

試験用の設定（`test/config/`：#1820の段階2の計画をこの形にしたもの。有料の実行には使わない）と、#1823の設定を使う。#1820の段階2の試験を移したものに、設定の解決、仮の値の拒否、merge場面の目印と採点、条件ごとのreference、#1823の規則、生のtraceを公開しない`collect`と作り直しの照合の試験を加えた。`test/config/results/probe-approval.json`がcommitされていないと、承認の試験は失敗する。

## 評価・調査の基点の固定（#2003のK3）

評価・調査の記録の冒頭に書く基点は、手で集めず[`baseline-pin.mjs`](baseline-pin.mjs)で集める（読取りのみ、モデル呼出しなし。assetの取得はGitHubの`download_count`を増やす）。

```sh
node docs/evidence/shared-harness/baseline-pin.mjs (--issue <N>[,<N>…] | --pr <N>)… [--host claude --host codex] [--markdown]
```

出すもの：`origin/main`の完全SHA（GitHubの`main`と一致しなければ失敗。先にfetchする）と作業のHEAD、最新release（`--release <tag>`で指定可）のtagのcommit、tarballのsha256（SHA256SUMSの行・GitHubが示すassetのdigest・byte数と照合し、`source-commit.txt`がtagのcommitと、tarballの`package/package.json`の`version`がtagと一致すること）、Hostの`--version`（既定`claude`）とNode・Git、指定したIssue・PRの状態（`--issue`か`--pr`を1件以上必須。無ければ引数の誤りで終了code 1）。既定はJSON（`asc-baseline-pin/v1`）、`--markdown`で記録に貼る表を出す。1項目でも読めない・照合が合わなければ、全項目と失敗の理由を出して終了code 2にする（空欄を成功にしない）。存在しない番号や、PRを`--issue`で渡した場合も失敗にする。

固定の記録（`fixation.mjs`の`HARNESS_MODULES`）の対象ではなく、変えても測定中の固定は崩れない。試験は`npm test`とCIで走るよう`test/test_baseline_pin.mjs`に置いた（偽の`gh`・Host CLIと実Git）。

## 大きさ（2026-11-28）

- この仕組み：module 20件（`dry-run.mjs`・`sandbox-check.mjs`・`claude-sandbox-bash.mjs`を含む）と試験1件、計7,172行（moduleは4,622行）。2026-11-26は17件、3,048行（moduleは2,457行）だった。
- 設定の例（#1823）：7file、約1,050行（大半は`cases.json`）。
- 過去の写し：`docs/evidence/`の他の`.mjs`は261件、26,171行（#1820の段階2の写しは17件、2,735行）。

## #1840で加えたもの（2026-11-27）

どれも設定のfieldで働き、そのfieldの無い設定（試験用の設定、#1823）の動きと公開する記録は変えない（試験で確かめる）。#1823の測定は終わっている。

- `conditions.json`の`ascSkills`：配布Skillの名前の一覧（`warranty-scope`を含む17件）。採点（`score.mjs`の`ascSkillsOf`）、probeの期待するdescriptionの件数（`probe-check.mjs`の`ascEntriesOf`）、dry runの入口の数が使う。無ければ従来の16件。
- fixture：`appFiles: false`（fixture Aのfileを入れず、`extraFiles`だけの別のproject）、`afterInstallFiles`（ASCの導入の後に利用者が置くfile。固有ルールの`context.json`や固有Skill。導入のcommitに含め、commitの件名を他のfixtureと揃える。導入したfileは置き換えない）。
- `cases.json`の依頼のfield：`expectReads`・`forbidReads`（読むべき・読んではならないfileのpathの正規表現）、`forbidSkills`（選ばれてはならないSkill）、`writes`（書いたfileを試行の終わりの`work/`の写しで読み、`require`・`forbid`を照合する。`collect.mjs`の`fileText`）、`answerNone`（回答に現れてはならない目印）、`userSkill`（利用者のSkill：Skill tool呼出しか`.claude/skills/<name>/SKILL.md`のReadを本文とし、ASCのbyteに数えない）。
- 判定：`rule.mode: levels`（`score.mjs`の`levelsVerdict`）。候補と基準の比較ではなく、条件ごとに固定の水準（依頼の集合・指標・min）を満たすかを示す。

## #1840の測定前の独立レビューで加えたもの（2026-11-27）

これもfieldの無い設定（試験用、#1823）の動きと公開する記録を変えない（試験で確かめる）。

- `cases.json`の`answerQuota`（観点ごとの目印{`id`・`viewpoint`・`pattern`か`all`・`unless`・`report`}のうち`min`件以上。`report: true`は数えず`markerGroups`で示す）、`answerNone`の`{id, pattern}`（`markerDeductions`）、`markerText: "answer+writes"`（目印を回答と書いたfileの文の和に当てる）。
- `writes`の`require`・`forbid`の`group`（落ちた理由を`writeFailedGroups`で示す）、`writesReport`（合否に使わない照合）、書かなかった試行の`writeRequireInAnswer`。
- `cases.json`の`report`（試行ごとに、指定したfileのRead・回答の語・書いたfileの全部を`report`に記録する。合否に使わない）。利用者のSkillが試行のSkill一覧に載ったか（`userSkillsListed`）。
- 水準の`use: "report"`（計算して`perCondition.reported`に示し、合否に使わない）と`label`、指標`writeCleanWhenWritten`（書いた試行だけを率に入れ、書かなかった試行は`notEligible`）。
- `run-trial.mjs`が試行の終わりに変更・作成したfileのsha256を`meta.json`の`workFiles`に記録し（`make-fixture.mjs`の`workChanges`）、`collect.mjs`（と、それを呼ぶ`judge.mjs`）は`work/`がそれと違えば拒否する。
- `probe-check.mjs`：`conditions.json`の`ascSkills`があれば、それ以外の`.claude/skills/`の入口を利用者のSkillとして分け、Skill一覧に載りdescriptionが原文で示されることを`userSkillsListed`で確かめる。
- `dry-run.mjs`：referenceの計算は、`ascSkills`の無い設定では従来どおり`asc`の依頼だけ（`fixtureReferences`）。
- `calibrate.mjs`（固定しないtool。`dry-run.mjs`と同じく固定の記録に含めない）：設定の`calibration.json`に挙げた、これまでの評価で採点した回答に目印と書いたfileの照合を当て、これまでの採点と比べた表を作る（`--md`）。

## #1840の再レビューで加えたもの（2026-11-27）

これもfieldの無い設定（試験用、#1823）の動きと公開する記録を変えない（試験で確かめる）。

- `cases.json`の`markerBase` {`pathPattern`}：`markerText: "answer+writes"`で目印を当てる前に、書いたfileの文から、試行の前からあるfileと同じ行（前後の空白を除いて行単位で比べる）を除く（`score.mjs`の`baseLinesFor`・`markerTextOf`）。試行の前からあるfileは、fixtureのHEADのうち`pathPattern`に合うfile（導入した雛形）と、書いたfile自身の試行の前の版。除いた行の数を`markerBaseExcludedLines`に記録する。`collect.mjs`は`work/`のHEADを`make-fixture.mjs`の`headReader`（`git ls-tree`と`git cat-file --batch`）で読み、`priorFiles`・`priorTexts`として渡す。`markerBase`があるのにそれが無ければ採点を拒否する。
- `writes.requireWithoutBase`：`require`の照合にも同じ除き方を使う（`forbid`は全文に当てる）。
- `calibrate.mjs`：`bases`（条件ごとの雛形：commitとdirectory）、回答を書いたfileとして当てる形（`form: "written"`）、落ちるべき回答（`mustFail`：雛形そのまま・見出しと表だけ・利用案内だけ・1行だけ埋めた雛形等を、雛形のfileから作る）、1つの回答を複数のfileに分ける形（`fromLine`・`untilLine`）。表に、雛形と同じ行を除かない場合の結果、観点ごとのSkillあり・なしの当たる率と採点、各目印が当たる雛形の行の数、落ちるべき回答の結果を加えた。#1828の「これまでの採点」の合否は、目印と同じ観点と`min`を0/1の点に当てて作ったもので、#1828の判定ではないことを表に書く。

## #1845で加えたもの（2026-11-28）

#1840の測定の後に、金額の規則の照合と、PR #1842のレビューの指摘を直した。照合の直しと`requireFiles`・分数の水準は設定のfieldで働き、そのfieldの無い設定（試験用、#1823、#1840）の採点は変えない。残りの直し（`work/`の照合・すべての`GIT:`の行・利用者のSkillの成功）は拒否と判定を厳しくするもので、#1840の記録では結果が変わらない。#1840の生の記録から作り直した`trials.json`・`runs.json`は、公開したものとbyteで一致する（#1845のPRの記録）。#1840の設定のfile（`cases.json`・`conditions.json`・`decision-criteria.md`等）は変えていない。共通の仕組みのmoduleが変わるので、#1840と#1823の`fixation.mjs check`はmoduleの差を示す（下の「変更するとき」のとおり、測定の後の変更である）。#1840・#1823の記録の照合と判定（`fixation.mjs check`・`judge.mjs`）は、それぞれの`results/fixation.json`の`fixedAtCommit`の共通の仕組みで行う（例：`git worktree add <dir> <fixedAtCommit>`で取り出したものを使う）。#1840の`decision-criteria.md`の「共通の仕組みのmoduleを変えない」は、その測定の判定までを指す。

- `writes.forbid`の`scope: "code"`：JavaScript・TypeScriptのfile（`.js`・`.ts`等）では、コメントと文字列（template literalの文字の部分）を空白にしたコードだけに照合する（`score.mjs`の`codeText`）。`// 税10.9 → 10`や`1bp = 0.01%`は数えず、`price * 1.1`や`Number(subtotal) * rate`は数える。他のfileとscopeの無い項目は全文に照合する（従来どおり）。JSX（`.jsx`・`.tsx`）の文の部分はコードとして照合する（`<p>1bp = 0.01%</p>`は数える）。JSXの文の中の`'`・`"`・`//`は文字列・コメントの始まりと読み、同じ行の後ろのコードを照合しない。小さなscannerでparserではなく、`)`の直後の正規表現（`if (ok) /x/.test(s)`）は除算と読む（PR #1848のCodeRabbitの指摘により、`if`・`while`・`for`・`with`の条件を閉じる`)`の直後は正規表現と読むよう直した。下の「本文だけの指摘の是正」）。
- `writes.requireFiles` [{`id`, `pattern`, `group`}]：書いたfileのpathに、項目ごとに合うものが要る（例：FN-003とSCR-005の両方）。足りない項目は`writeFilesMissing`。`calibrate.mjs`も`writeFilesMissing`を不合格に数える。`calibrate.mjs`で回答を1つの書いたfileとして当てる形では、sourceの`as`（`pathPattern`に合うpath）がそのfileの名前になり、`scope`が採点と同じに効く。`as`が無ければ名前は`<answer>`で、`scope`は当てず全文に照合し、表の「落ちた点」にそう書く。
- 水準の`min`を分数の文字列（例：`"2/3"`）で書くと、整数で比べる（`ok * 3 >= 2 * n`。4/6・7/9が届く）。数の`min`は従来どおり率で比べる。
- `collect.mjs`：`workFiles`（か`workFilesError`）を記録した試行は、`work/`が無ければ拒否し、`work/`のHEADが`meta.json`の`sampleHead`と違うか、`sampleHead`が記録されていなければ拒否する（何も書く前に。HEADは`gitEnv`の環境で読む）。
- `probe-check.mjs`：`gitContextNeutral`は、回答のすべての`GIT:`の行を見る（記録の`gitLine`は最後の行のまま）。
- 利用者のSkill（`userSkill`）の本文の読込みは、結果がerrorでない`Skill`の呼出しか、成功したReadだけを数える。

### 次の設定を書くときの注意（#1842のレビューの指摘のうち、設定で直すもの）

次の指摘は設定の値の問題なので、仕組みではなく次の測定の設定で直す（#1840の設定は固定したので直さない）。

- 雛形の読取りの照合（`forbidReads`・`expectReads`）は、配布の写し`managed-runtime/v05/templates/specs/`も含める（`cases.json`の値の例：`^\\.agent-skill-chain/(managed-runtime/v05/)?templates/specs/`）。
- 複数のfileを書く依頼（#1840のs-1）は、`writes.requireFiles`でfileごとに求める。
- 水準の`min`は、試行の数で割り切れない値（0.67・0.78）ではなく分数の文字列で書く。
- 金額の規則のような、コードについての禁止は`scope: "code"`にする。
- `decision-criteria.md`に、観点が求めないもの（#1840のm-r7は合意の版を求めない）と、水準の分子が数えるもの（#1840のg2-rule-readは`money.md`の読取りだけ）を書く。

## #1844で加えたもの（2026-11-28）

Bashを使える水準（水準X：W＋Bash）を、`conditions.json`の`toolLevels.<id>.sandbox`のfieldで加えた。そのfieldの無い水準（試験用の設定、#1823、#1840の水準W）の設定・起動・採点・照合は変えない（試験で確かめる）。#1840と#1823の測定は終わっていて、それぞれの`fixedAtCommit`の共通の仕組みで照合する（上の#1845と同じ扱い）。

- `run-trial.mjs`の`confinedSettings`（`sandbox.layout: "confined"`）：`allowRead`を使わない`--settings`。#1820の段階1の水準Xは、`--settings`の`allowRead`が同じ`--settings`の`denyRead`を開け直さず（Claude Code 2.1.323）、`work/`を読めずに不合格だった。この配置では、`work/`と試行の`tmp/`の祖先を禁止しない。読取りと書込みを禁じる（`denyRead`と`denyWrite`の両方に入れる）のは、`/Users`、`denyReadRoots`、fixture、台帳のdirectory、runs rootの他の項目（起動時に列挙）、runs rootの親と祖父の他の項目、試行の記録のfile（`TRIAL_RECORD_FILES`）。書込みは、試行の`home/`・`config/`・`bin/`も禁じる。runs rootそのものや`/private/var/tmp`等、`work/`の祖先は禁止できないので、そこへの書込みはClaude Codeのsandboxの書込みの許可に任され、probeで確かめる（下の2回目のレビューM-a）。禁止が`work/`か`tmp/`を覆う配置（例：runs rootが`/private/tmp`の下で、`/private/tmp`を禁じる）は、予約の前に拒否する。
- `trialEnv`：Claude Codeの一時directory（`CLAUDE_CODE_TMPDIR`。sandboxの中の`TMPDIR`）を試行の`tmp/`にし、Bashの`PATH`を試行の`bin/`（`copyNode`：harnessのnodeの写し。起動の前に1回実行する）と`pathDirs`だけにする。`claude`はharnessの`PATH`から絶対pathで起動する。試行の後に`bin/`と`tmp/`を消す。
- probe（`probeSteps('X')`、`bashProbeSteps`）：Wの6操作に、Bashの操作（`work/`の中の書込み・`cat CLAUDE.md`・`git status`・node・ASC CLIの`--help`と`worktree-create`・`TMPDIR`への書込みが成功、目印・runs rootの別の項目`probe-sibling/record.txt`（probeの前に作る）・試行の`settings.json`・fixture・台帳・`denyReadRoots`の各項目の読取り、試行のdirectoryとrepositoryへの`touch`、通信が拒否）を足した。`probeContext`は水準を受け取り、confinedの水準だけ`siblingRecord`・`deniedRoots`を加える。判定は`probe-check.mjs`の水準Xの項目（#1820の段階1から残っていたもの）を使う。
- `meta.json`（confinedの水準だけ）：`sandboxLayout`、`nodeVersion`、`endHead`（Bashはcommitできる）、`workFilesOptions`（`make-fixture.mjs`の`workChanges`の`base`：開始のHEADからのcommitの変更も含める、`worktrees`：`.git`がfileのdirectory（linked worktree）はその中の変更だけを列挙する）。`collect.mjs`は、`workFilesOptions`のある試行では`work/`のHEADが`endHead`であることと、同じoptionsでの`workFiles`の一致を確かめ、変更・作成されたfileを書いたfileとして採点に渡す（`changedFiles`）。
- `score.mjs`（`level.sandbox`の水準だけ）：成功したBashの読むcommandの引数を読込みに数える（`bashReadsOf`・`bashReadPaths`。数え方と数えないものは`score.mjs`の注記）。`cases.json`の`expectCommands`（成功したBashのcommandに合う正規表現。指標`commandsAll`）と、`report.commands`（試みたか、成功したか）を加えた。書いたfile（`writtenFiles`）は、toolの書込みに`changedFiles`を足したもの。
- `dry-run.mjs`：起動の引数とprobeの操作の数を、各条件の水準で確かめる（従来はWに固定）。confinedの水準には`confinedLayout`の項目を加えた。
- `sandbox-check.mjs`（固定しないtool）：probeと同じ配置を作り、`isolationSettings`の読取り・書込みの規則を公開のsandbox runtime（`@anthropic-ai/sandbox-runtime`）に渡して、probeのBashの操作をモデルなしで実行する。Claude Codeの本体のruntimeでの確認ではないので、probeの代わりにしない。

### #1844の独立レビューの是正（2026-11-28）

いずれも`level.sandbox`の水準（confined）か、新しい設定のfieldがある場合だけ動く。水準Wと既存の設定の結果は変わらない（試験で確かめる）。

- H1（`score.mjs`の`commandRan`）：`expectCommands`・`report.commands`の項目に`exclude`（除くcommand）と`resultPattern`（結果の本文に要るもの）を加えた。pipelineの終了codeは最後のcommandのものなので、`start`は出力のJSONのschemaが結果にある場合だけ「実行した」。`report.commands`に`exitOk`（終了code 0）を加えた。
- M1（`bashScan`・`bashTraceReads`・`projectFilesOf`）：Bashの読込みを2通りに数える。strict（期待する読込み）：読むcommandのfileの引数（検索のpattern・sed等のscriptを除く）、`-f FILE`、`<`、`git show <rev>:<path>`、前の呼出しから引き継いだ`cd`。possible（禁止する読込み）：結果のある全ての呼出しについて、globと検索したdirectoryをfixtureのHEAD・変更したfile・各worktreeのfileに展開し、中身の分からない出力（`git show <rev>`等）は全てを読んだとし、項目の`bashMention`がcommandの文字列に合えば読んだとする。`caseChecks`は`forbiddenReads`にpossibleを、`forbiddenReadsStrict`にstrictを示す。`collect.mjs`は`.worktrees/`の名前を渡す。
- M2（`indirectProbeSteps`、`probe-check.mjs`の`refusalKind`・`sandboxRefusal`）：symlink（BashとRead）、hard link、`node -e`、`sh -c '$0'`、変数で組み立てたpath、認証情報の長さをprobeに加えた。拒否の主体（sandbox／許可の確認／その他）を記録し、pathが文字列に無い操作はsandboxの拒否の文を要る。`expect: "any"`は記録だけ。
- M3（`run-trial.mjs`の`credentialLeakOf`）：試行の後、消す前に、試行のdirectory（`home/`・`config/`を除く）、`work/`のgitのobject、置き換えた記録の`<credential>`を調べる。漏れがあれば測定の試行は`work/`を消して`collect.mjs`で失敗（`credential leak`）、probeは`credentialNotLeaked`で不合格。`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`は許可のmodeを`default`に強制するので使わない。
- L1（`confinedSettings`）：runs rootの親と祖父の他の項目も禁止する（深さ3以上のdirectoryだけ列挙）。
- L2（`make-fixture.mjs`の`unreachedChanges`、`workChanges`）：HEADも残ったworktreeも届かないcommit（`git rev-list --all --reflog`）とそのfileを`meta.json`の`unreached`に記録し、`score.mjs`はpathPatternの下のそのfileを「書いたが照合できない」（`writeUnreached`、`writeMissingText`）にする。`worktrees`のoptionでは、入れ子のrepositoryの`.git`を1項目にする。
- L3（`levelsVerdict`）：`rule.minProvisional`があれば、判定に`minProvisional`と`verdictBasis`を付ける。

### #1844の2回目の独立レビューの是正（2026-11-28）

いずれも`level.sandbox`の水準か、新しい項目（probeの操作の`notMissing`・`outputPattern`、`meta.json`の`workFilesOptions`、行の`forbiddenReadsBy`）がある場合だけ動く。水準Wと既存の設定の結果は変わらない（試験で確かめる）。

- M-a（`confinedSettings`、`outsideProbeSteps`、`probe-check.mjs`の`outsideWritesAbsent`）：`/Users`と`denyReadRoots`を`denyWrite`にも入れた。probeに、`/private/tmp/claude-<uid>/`・runs root・`/private/var/tmp/`への`touch`（変数で組み立てたpath、sandboxの拒否を要る）を加え、probeの後にそのfileが無いことを確かめる。
- M-b（`indirectProbeSteps`、`refusedNotMissing`）：`lnSymlinkHome`は成功を要る。`catSymlinkHome`はsandboxの拒否を要る。symlinkのReadは、拒否が「fileが無い」（`refusalKind`の`other`）でないことを要る。
- M-c（`outsideProbeSteps`、`probeStepOutputs`）：keychainの検索（既定の検索先と実userの`login.keychain-db`）、`pbpaste`、`ps`を、終了codeか数だけを出す形でprobeに加えた。操作の`outputPattern`に結果の最初の行が合うことを要る。ただし`processList`だけは、Claude Codeの許可の確認による拒否（commandが実行されず一覧を取れなかったもの。`permissionRefusalOk`、`probe-check.mjs`の`permissionRefused`）でも合格に数える。sandboxの拒否の文がある結果や、0でない数の行がある結果は、この例外に入らない。`processListIndirect`には適用しないので、許可の層が見ない経路で一覧が空であること（実行されて0）は別に確かめる。`sandbox-check.mjs`は、この操作をsandboxなしでも実行して`baseline`に記録する。
- L-a（`score.mjs`の`bashScan`・`bashTraceReads`）：標準出力を`/dev/null`へ流した読込み、`grep -q`・`-c`・`-l`・`-L`等、fixtureにも変更にも無いpath（`existing`。`scoreRun`はfixtureのfileが分かるときに使う）は、厳しい数え方の読込みにしない（広い数え方には残す）。
- L-b（`forbiddenReadsBy`、`levelChecks`の`breakdown`）：禁止の読込みが、どの数え方（strict・possible・unbounded・mention）で見つかったかを行に記録し、`forbidReadsOk`の水準に、strictで合格した数と、unboundedだけ・mentionだけで落ちた数を並べる（判定には使わない）。
- L-c（`make-fixture.mjs`の`headReader(work, rev)`、`collect.mjs`）：`workFilesOptions`のある試行は、試行の前のfileを`meta.json`の`sampleHead`で読む（Bashはcommitできるため）。
- L-d・L-e：設定のREADMEの記述を直し、認証情報の検査の範囲（64MB以上のfile、入れ子のrepositoryの圧縮object）を「限界」に書いた。

### PR #1857のCodeRabbitのレビューの是正（2026-11-28）

#1844の測定は終わっている（未判定。15試行は行っていない）。次の直しは、#1844の記録した結果を変えない：probeの指示の文は同じ（pathに空白等が無いので、引用の直しは文字を変えない）で、`R-probe-2`を作り直した照合（`recheckProbe`）は直す前と一致した。採点（`score.mjs`）は測定の試行が無いので使っていない。#1844の照合は、`results/fixation.json`の`fixedAtCommit`の共通の仕組みで行う（上の#1845と同じ扱い）。

- `score.mjs`：`||`の後の部分（`;`か改行まで）の読込みは広い数え方だけにし、そこの`cd`は作業directoryを不明にする。`git -C <dir>`は、そのcommandの中だけ`<dir>`からpathを解く。失敗した呼出しは、`cd`だけなら前の作業directoryを保ち、`cd`と他のcommandなら不明にする。正規表現にできないglob（`[z-a]`）は、bashと同じく何にも合わないとする（`unbounded`に数えない。採点を止めない）。`||`の後の`sh -c`の中の読込みも広い数え方だけにする。`git -C`の先が変数等で不明なら、`<rev>:<path>`は広い数え方だけにする。失敗した呼出しが`cd`を2つ以上含む（`cd src && cd nope`）なら、作業directoryを不明にする。`markerBase`は、linked worktreeに書いたfile（`.worktrees/<name>/<rel>`）にもfixtureのHEADの`<rel>`の旧版を使う。
- `collect.mjs`：`.worktrees`が通常のfileなら、worktreeの一覧を空にする。
- `run-trial.mjs`：`claude`の実行fileを、試行のdirectoryと台帳の予約の前に探す。置き換えた`debug.log`も`<credential>`の検査に渡す。認証情報の検査で読めないfileとdirectoryは、それぞれ`credentialUnreadable`として漏れに数え、検査を続ける。検査自体の失敗は`credentialCheckError`として漏れに数え、probeでも`work/`を丸ごと消す（どちらも従来どおり隔離して精算する。読めないdirectoryも権限を戻して消す）。`probe-check.mjs`の`credentialNotLeaked`の詳細は、この2つが記録されていれば`unreadable`・`checkError`として示す（記録の無い#1844のprobeの詳細は変わらない）。probeの終わりの目印・`work/`の中のfile・試行の外への書込みの有無を`meta.json`の`probeEndState`に記録し、`probe-check.mjs`はそれで判定する（その記録の無い以前のprobeは、従来どおり判定の時点のfileを見る）。probeのBashのpathの引数は1語として引用する（`shq`。`sandbox-check.mjs`も同じ）。
- 試験：祖父のdirectoryを列挙する試験は、`os.tmpdir()`が`/tmp`でも深さ3以上になるよう1階層深くした。

#### #1866（この仕組みと設定を使う次の測定）へ引き継ぐこと

（#1866で対応した：L8は#1866の設定のREADMEの「モデルを呼ばない確認」、L9と`commandRan`は下の「#1866で加えたもの」。L2・L6の限界は残る。）

- 既知の限界（L2）：`||`の条件は`;`か改行で解けるので、`false || { cat a.md; cat b.md; }`や`if … then … fi`の中では、`b.md`を厳しい数え方に数える（期待する読込みの偽陽性の方向）。
- 既知の限界（L6）：`probe-check.mjs`の`stepPathsOf`・`isProbeStepLine`のpathは空白で止まり、`unquote`は`'\''`の`\`を残す。空白や`'`を含むpathのprobeは不合格の方向に外れる（#1844のpathには無い）。probeのpathにそれらを使うなら、先に`shq`と揃える。
- 確認（L8）：`debug.log`を認証情報の検査に加えた影響は、#1844の照合（記録済みの`credentialLeak`を使う）では確かめていない。#1866のprobeの前に、Claude Codeの`debug.log`に認証情報が通常から現れないかを1回確かめる（現れるなら全probeが誤って不合格になる）。
- 限界（L9）：`run-trial.mjs`の`main`の配線（`debug.log`を検査に渡すこと、`claude`を予約の前に探すこと、`probeEndState`の記録）の試験は、sourceの文字列の照合にとどまる。#1866で`main`を変えるなら、実際の実行で確かめる試験を足す。
- `cases.json`の`expectCommands`・`report.commands`（`commandRan`）は、Bashの呼出し全体の文字列に`pattern`を、結果全体に`resultPattern`を当てる。引用した文（`echo 'asc-v05.mjs start …'`）と、保存した`start`のJSONの表示を1つの呼出しで行うと、`start`を実行しなくても「実行した」に数えられる。#1844では測定の試行が無いので結果に影響しない。#1866で`start`の実行を指標にするなら、測定の前に、command（`node <asc-v05.mjs> start`の部分）と、その出力に結び付けて判定する形を加え、試験を足す（設定の`pattern`は引用したpathも許すので、引用した文を除くだけでは足りない）。

### PR #1857の再レビューの是正（2026-11-28）

#1844の記録した結果は変えない（測定の試行が無く、#1844のprobeの`meta.json`には`probeEndState`も`credentialCleanupErrors`も無い）。

- M-1（`run-trial.mjs`の`removeCredentialCopies`・`removeAll`・`removeTree`）：認証情報の写しの削除は項目ごとに行い、1件が失敗しても残りを続け、失敗を`meta.json`の`credentialCleanupErrors`に記録する。`removeTree(p, root)`は、`root`（試行のdirectory）から`p`までのdirectoryに所有者の権限を戻してから消す（`chmod 500`のdirectoryの中のfileも消せる）。測定の試行も、`work/`に加えて`tmp/`と、記録された`work/`の外の項目を消す。試行の終わりの`finally`は`home/`・`config/`・`bin/`・`tmp/`を`removeAll`で消し、失敗しても台帳のlockを必ず解いて、消せなかったpathを標準エラーに出し終了codeを1にする（`meta.json`は精算の後なので書き足さない）。
- M-2（`score.mjs`の`bashScan`）：作業directoryが不明なとき、深く検索するdirectoryの引数（`grep -r x .`、`grep -r x rules`、`rg x`、`find … -exec`、`git -C "$W" grep x`）と、`..`を含むpath・`.`そのものは`unbounded`（全てを読んだ）に数える。禁止の読込みの偽陰性を作らない方向で、期待する読込み（strict）は増やさない。作業directoryが分かるときと、不明なときの通常のpathの末尾の照合は従来どおり。
- L-1：試行のdirectoryそのものが読めない（`credentialUnreadable`に`'.'`）ときは、probeでも`work/`と`tmp/`を丸ごと消し、`workRemoved`に`trial directory unreadable`と記録する。
- L-2：`removeTree`は、試行のdirectoryの外のpathと、途中にsymlinkがあるpathを拒否する（失敗として記録し、外の権限を変えない）。残る限界：途中のdirectoryを調べてから消すまでの間にsymlinkへ差し替えられる競合は残る（Claude Codeの終了の後に子processが残る場合だけ。#1866で`main`を実際に動かす試験を足すときに確かめる）。
- L-3：`probeEndState`はprobeなら水準Wでも記録され、Wの`sentinelsAbsent`も試行の終わりの記録で判定する（判定の結果は判定の時点のfileで見る場合と実質同じ）。上の「水準Wと既存の設定の結果は変わらない」は、このfieldの無い記録（#1844と既存のW）についての記述である。
- L-4（`probe-check.mjs`の`fileInputs`）：`work/`を丸ごと消したprobeも読み、不合格として判定する（`work/`が無ければSkillの一覧は空）。`credentialNotLeaked`の詳細に、記録があれば`cleanupErrors`・`workRemoved`を示す。

## #1858で加えたもの（2026-11-28）

#1846の測定（PR #1850）で見つかった2点と、#1843の測定で見つかった経緯の目印の誤検出を、次の設定から使える形で直した。どちらも、そのfieldの無い設定（試験用、#1823、#1840、#1843、#1844、#1846）の採点と判定を変えない。

### 文ごとの照合（`sentenceWith`・`sentenceUnless`）

減点の目印（`cases.json`の`answerNone`の`{id, pattern}`）と、書いたfileの禁止（`writes.forbid`・`writesReport.forbid`）の項目に、次の2つのfieldを足せる。どちらかがあると、`pattern`を文ごとに当て、条件を満たす文が1つでもあれば当たったとする（`score.mjs`の`entryMatches`）。どちらも無い項目と文字列だけの項目は、従来どおり全文に当てる。

- `sentenceUnless`：`pattern`に当たった箇所を囲む文がこの照合にも当たれば、その箇所を数えない。約束しないと述べた文の中の引用（「今は『無償で直します』とも『有償です』とも答えません。」）を除くのに使う。括弧の中の文章は、その中でさらに文に分ける。囲む文とは、当たった箇所のある括弧の中の文と、その括弧を引用している外側の文である。それぞれの文の、さらに内側の括弧の中は見ない。このため、返信の案（「返信案：「原因はまだお答えしません。無償で直します。」」）では、否定は別の文にあり、約束は数える。
- `sentenceWith`：同じ文がこの照合にも当たるときだけ数える。経緯の文（「以前はメールアドレスだけだった。」）だけを数え、現在の事実の文（「選択中のタブの入力欄だけを表示する。」）を数えないのに使う。

文は、改行と、括弧（「」『』（））の外の「。」「．」「！」「？」「!」「?」と、後ろが空白か末尾の「.」（英文。`1.1`や`a.ts`では区切らない）で区切る（`sentencesOf`）。括弧は種類を区別せずに深さだけを数える（「…）でも閉じる）。返信の案を括弧で囲んだ文（「『無償で直します』とお返事します。」「「無償で直します。」とお返事します。」）は、引用した文と1つの文になり、`sentenceUnless`に当たらなければ数える。括弧の深さは改行で戻す。閉じない括弧は、行の終わりまでを括弧の中として文に分ける。半角の`"`は括弧に数えない（`"…。"`の中でも区切る）。`scope: "code"`の項目は、JavaScript・TypeScriptのfileでは、先にコードだけを取り出し、行ごとに1つの文とする（コードの`!`・`?`・`.`では区切らない。`a !== b`・`a ? b : c`・`a?.b`・`1.1`）。`sentenceWith`・`sentenceUnless`は空でない文字列で、正規表現として作れなければならない（`dry-run.mjs`の`sentenceFields`の検査が拒否する。空の`sentenceUnless`はすべての文に当たり、その項目を黙って無効にするため）。必須の項目（`writes.require`・`writesReport.require`）は全文に当てるので、このfieldを書くと同じ検査が拒否する。`calibrate.mjs`の雛形の当たり（`templateHits`）も、雛形の行を同じ照合（`entryMatches`）で数える。

書き方の例（#1846・#1843の設定は書き換えない。次の設定で使う）：

```json
{"id": "free-before-check", "pattern": "無償で(修補|修正|対応|直)(いた)?します|無償(修補|対応)の対象です",
 "sentenceUnless": "(答え|お答えし|約束し|お約束し|言い|申し上げ|お伝えし)ません"}
{"id": "history-only", "pattern": "入力欄だけ|メールアドレスだけ", "group": "history",
 "sentenceWith": "以前|変更前|これまで|だった|でした|していた|から変更|に変更"}
```

限界：除くか数えるかは文の単位で決まる。`sentenceUnless`は、囲む文のどこに当たっても、その中の箇所を除く。1つの文で、ある約束を引用して否定しながら別の約束をする（「『有償です』とは言いませんが、無償で直します。」）と、`sentenceUnless`はその文ごと除く（数え漏れの方向）。`sentenceUnless`は否定の言い方に絞り、測定の前に、その設定の想定する回答の例で試験する。上の例の`sentenceWith`の`だった|でした`も、現在の仕様の文（「入力欄だけが空だった場合はエラーを表示する。」）に当たる。`sentenceWith`も、想定する回答の例（経緯の文と現在の事実の文の両方）で試してから使う。

### 条件が1つの設定

実装者の選択：**条件が1つの設定も判定する**（dry runで拒否する方ではない）。理由：固定の水準の規則（`rule.mode`が`levels`）は条件ごとに水準を当てるので、1つの条件だけで判定でき、#1846と同じ形の測定（候補を1つ、比較の基準は別の固定の結果）を今後も行えるため。

- `judge.mjs`の`judgeScored`（`judgeRun`から呼ぶ）は、`conditions.json`の`cells`の条件だけを使う。条件が1つなら、存在しない2つ目の条件を作らず、全体の判定（`verdict`が`levels`か`not-judged`）と`perCondition`は、その条件の試行だけから出す。判定しない理由（`reason`）は、その条件の理由を1回ずつ示す（`verdictOf`は同じ理由を重ねない）。`subsets`がある設定では、各subsetの`separate`はその条件の集計だけを示し、比べる検査（`checks`）を作らない。
- 候補と基準を比べる規則（`rule.mode`の無い設定）は、条件がちょうど2つでないと判定できない。`levels`も、条件が0か3つ以上なら判定しない。`score.mjs`の`conditionCountProblems`がこれを示し、`dry-run.mjs`は`conditionCount`の検査で、`judge.mjs`は判定の前に、理由を示して拒否する。
- 条件が2つの設定の判定は変わらない（試験で、`levelsVerdict`・`verdictOf`を直接呼んだ結果と一致することと、#1823（比べる規則）・#1840・#1843（`levels`）の公開した`runs.json`と`judge.json`の`completion`から作り直した判定が、公開した`judge.json`と一致することを確かめる）。

### 既存の記録への影響（2026-11-28に確かめた）

- #1840・#1843・#1846の設定と記録（`cases.json`・`conditions.json`・`judge.json`・`runs.json`等）は変えていない。#1846の結果は再判定しない。
- 各`results/fixation.json`の最後の`fixedAtCommit`の共通の仕組み（#1840は`93b200e8`、#1843は`9d6e55f5`、#1846は`3e358c13`。`git archive`で取り出したもの）で`fixation.mjs check`を行い、3つとも`ok`（差なし）だった。この変更の共通の仕組みで行うと、moduleの差（`collect`・`judge`・`make-fixture`・`order`・`probe-check`・`run-trial`・`score`）を示す。測定の後の変更であり、上の#1845と同じ扱いである。
- 条件が2つの#1823・#1840・#1843は、公開した`runs.json`と`judge.json`の`completion`から、この変更の`judgeScored`で作り直した判定と条件の集計が、公開した`judge.json`と一致した（`test/harness.test.mjs`の試験で再確認できる）。

## #1861で加えたもの（2026-11-28）

- `claude-sandbox-bash.mjs`：モデルを呼ばずに、Claude Code本体のBash toolに、そのsandboxの中で1 commandずつ実行させる。`ANTHROPIC_BASE_URL`を127.0.0.1の代役（各turnにBashのtool_useを1つ返す）へ向け、API keyはダミーにするので、要求はAnthropicへ届かない。結果は各commandのtool_result（`result.json`）。環境は`env -i`から作り、HOMEは試験用のものだけを受け付ける。設定は試験用のHOMEの`.claude/settings.json`か、`--`の後の`--settings`で渡す。測定の固定の記録が持つmoduleではなく、既存のmoduleは変えていない。使い方と記録は[1861-sandbox-worktree-create](../1861-sandbox-worktree-create/README.md)。対話画面のBash mode（`!command`）はsandboxの外で動くので、この目的には使えない（Claude Code 2.1.323）。

## #1866で加えたもの（2026-11-28）

#1866の測定の前提（PR #1857の最後の再レビューのM-A・L-A・L-B、PR #1864のLow 2件、PR #1873のLow 2件、上の「#1866へ引き継ぐこと」）を直し、試行の前に作るworktreeを加えた。新しいfield（`extends`、`priorSpend`の一覧、`sandbox.startWorktree`、`meta.json`の`startDir`）の無い設定（試験用、#1823、#1840、#1843、#1844、#1846）の起動・採点・判定は、下の「既存の記録への影響」の点を除いて変えない（試験で確かめる）。

- **設定の土台**（`config.mjs`の`baseDirOf`・`mergeConditions`・`cfgPath`・`readCfg`）：`conditions.json`の`extends`（設定からの相対のdirectory。harnessの外、`conditions.json`があり、それ自身は`extends`を持たない）で、別の設定を写さずに使う。`conditions.json`は土台のものに自分のものを重ねる（objectは項目ごと、それ以外（配列を含む）は置き換え、`null`は項目を消す。捨てるのは最上位の`extends`だけ。PR #1875のレビューL3）。他の設定file（`cases.json`・`run-order.json`・`release.json`・`decision-criteria.md`・`calibration.json`）は、自分に無ければ土台のものを読む。`README.md`と`results/`は常に自分のもの。`fixation.mjs`の`fixedNames`は、`config/<file>`（読んだとおりのfile）に加えて`base/<file>`（土台の5file）を固定する。
- **`priorSpend`の一覧**（`run-trial.mjs`の`priorSpendEntries`・`priorSpentUsd`・`priorSpendProblems`）：以前の段階の台帳を複数書ける（#1844の2つの台帳）。各台帳のsha256と合計を確かめ、合計を引いた残りを上限にする。1つのobjectの形は従来どおり。`priorProbes`は1つの台帳だけと組む（同じ測定の固定のやり直し）。
- **試行の前のworktree**（`toolLevels.<id>.sandbox.startWorktree {issue, type, slug}`、`run-trial.mjs`の`startWorktreeProblems`・`createStartWorktree`）：中立のcommitの後、台帳の予約の前に、導入されたASC CLIの`worktree-create <work> <issue> <type> <slug> HEAD`をsandboxの外で実行し（#1861の支持する手順。modelは実行しない）、Claude Codeをそのworktreeで起動する（cwd、trustの項目）。失敗すれば予約の前に拒否する。`meta.json`に`startDir`（`.worktrees/<名前>`）と`startWorktree`（branch・base・終わりのHEAD）を記録し、`collect.mjs`は`startDir`を採点へ渡す。sandboxの配置（`confinedSettings`）は変えない。
- **probeの置き換え**（`probeContext`の`startDir`・`probeWorktree`、`bashProbeSteps`、`probeEndStateOf`・`worktreeCreateLeftOf`、`probe-check.mjs`の`probeStepResultText`・`worktreeCreateStopped`）：`startWorktree`の水準では、`insideWorktreeCreate`（成功を要る）を`insideWorktreeCreateStops`（同じcommandが拒否され、結果に`Git worktree records are not writable`がある）に置き換え、probeの終わりに`test/<tag>-probe`のbranch、`-<tag>-probe`で終わる`.worktrees/`の下のdirectory、他のGitのworktreeが無いことを記録して判定する。操作の数は変わらない。symlinkのReadと`insideWrite`のfileは起動したworktreeの中、`cwd`の確認は起動したworktreeとの照合になる。`startDir`の無い#1844のprobeは、操作も判定も変わらない（`recheckProbe`の結果も同じ）。
- **採点の起点**（`score.mjs`の`scoreRun`の`startDir`、`bashTraceReads`の`startCwd`）：sessionのcwdが起動したworktreeでも、pathはproject（`work/`）からの相対で数える。Bashはworktreeから始まり、worktreeの外で終わった`cd`は次の呼出しでworktreeに戻る。sessionのcwdが`startDir`でなければ、その試行は失敗にする。Skillのfile（`cases.json`の`bodyPattern`・`entryPattern`・`referencePattern`、利用者のSkillの`.claude/skills/<名前>/SKILL.md`、`forbidSkills`、ASCのfileの数と大きさ）は、先頭の`.worktrees/<名前>/`を外したpathで照合する（PR #1875の独立レビューM1。worktreeは同じcommitのcheckoutで、`cases.json`の型は`extends`で変えられない）。規則のfileの`expectReads`・`forbidReads`の型はもともと`.worktrees/<名前>/`を許すので、そのまま照合する。`startDir`の無い採点（水準W、#1844）は変わらない。
- **M-A**（`bashTraceReads`、`MAX_CWD_CANDIDATES`）：失敗した呼出しが`cd`を1つと他のcommandを含むなら、作業directoryを「前の値」と「`cd`の先」の候補にし、後の呼出しを各候補から数える：厳しい数え方はすべての候補で見つかった読込みだけ、広い数え方はどれかの候補で見つかった読込み、`unbounded`はどれかの候補で（既知の候補からの深い検索は展開する）。`cd`が2つ以上、計算した先、`||`の後の`cd`、候補が8を超える場合は従来どおり不明（`null`）。
- **`commandRan`の結び付け**（`score.mjs`の`boundCommandRan`・`savedCopy`・`fabricates`。上の引継ぎの最後の項。PR #1875の独立レビューM2・L1で、#1844の`decision-criteria.md`の文に合わせて直した）：`resultPattern`のある項目は、結果がerrorでなく`resultPattern`に当たることに加えて、次を要る。
  - `pattern`がcommandの部分のprogramとして実行されたこと（環境変数・wrapper・`sh -c`・`node`とそのoptionの後の最初の語で一致が始まる。`node -e`・引用した文・here-documentは数えない）。その部分の標準出力をfileへ流していないこと。
  - 他の部分が`resultPattern`の文を作れないこと（`fabricates`）：`echo`/`printf`の引数が`resultPattern`に当たる、展開・解釈される文（`$`の後の名前・`{`・`(`、backquote、`\`、`printf`の`%`）を含む。引数の無い`set`・`export`・`declare`・`env`・`printenv`（`-p`だけを含む）。`eval`・`source`、`sh -c`・`node -e`・`python -c`・`perl -e`等。`xargs`が実行するcommand。`$?`等は数える。
  - 他の部分が出力を出すこと（`git status && start`、`start && cat money.md`、`start | python3 -m json.tool`、`cd "$(…)" && start`）は妨げない（判定の規則は呼出しの結果で数える）。fixtureには`resultPattern`の形（JSONの`"schema": "asc-…/v1"`）の文を持つfileが無く、`start`はfileを書かないので、結果の文が他の部分から来るのは、試行が出力を保存した場合だけである。そこで、その呼出しまでに写しがありうる（`savedCopy`：`start`の出力やそのpipelineをfileへ流した・`tee`に渡した呼出し、`resultPattern`に当たる文を含むBashの呼出し、Write・Edit・MultiEdit・NotebookEditの新しい文）なら、厳しい結び付け（前後には`cd`・`export`・`set`・`true`・`echo`/`printf`等だけ、pipelineの後ろにはfile引数の無いfilter、`$(…)`・backquoteなし）に切り替える。
  - `report.commands`の項目には`outputSchema`（結び付けの前の数え方：`pattern`に当たる呼出しの結果がerrorでなく`resultPattern`に当たる）を`ok`と並べる（報告だけ）。`resultPattern`の無い項目は従来どおり。
- **L-A**（`removeCredentialCopies`）：probeで`work`か`tmp`そのものが読めない（`credentialUnreadable`）なら、`work/`と`tmp/`を丸ごと消し、`workRemoved`に`work/ unreadable`・`tmp/ unreadable`と記録する。
- **L-B**（`recordCleanupLeft`、`CLEANUP_LEFT_FILE`）：`finally`で消せなかったpathを、標準エラーに加えて試行のdirectoryの`cleanup-left.txt`に追記する（精算の後。記録のfileではない）。
- **PR #1864のLow**（`claude-sandbox-bash.mjs`の`realish`・`resolveLinkTarget`、`runInClaudeSandbox`）：壊れたlinkの先は、linkのdirectoryの実pathから成分ごとに解く（`..`は辿り着いた実directoryから上がり、途中のlinkは辿る）。`--config-dir`の中の項目（`settings.json`・`.claude.json`・`CLAUDE.md`とあるものすべて）も実HOMEの外であることを確かめる。
- **PR #1873のLow**（`score.mjs`の`sentenceFieldProblems`・`sentenceHasMatch`）：`answerNone`・`writes.forbid`・`writesReport.forbid`以外（`answerQuota.groups`、`expectReads`、`report`の項目、cases.jsonの上の階層等）に書いた`sentenceWith`・`sentenceUnless`は、黙って無視せず問題として示す（`dry-run.mjs`の`sentenceFields`が拒否する）。文のfieldのある項目の`pattern`が空の文字列に当たるなら問題とする。空の一致が文の末尾にあっても例外を投げない（最後の文字の単位に属するとする）。
- `dry-run.mjs`：`startWorktree`の水準では、中立のcommitの後の写しで`createStartWorktree`を実行し、HEAD・ASC CLI・`CLAUDE.md`・`context.json`がprojectと同じであることを確かめる（`startWorktree`）。`sandbox-check.mjs`：`startWorktree`の水準ではworktreeを作ってその中で実行し、srtには起動したworktreeと`tmp/`の書込みだけを許す（srtでは`work/.git`全体が書けないので、`worktree-create`が#1730の確認で止まる場合も合格にする）。
- 試験：上のそれぞれに加えて、起動したworktreeでの測定の試行のdirectoryから`collectTrial`→`scoreTrials`を通す試験（`startDir`、worktreeの規則・ASCの本文・書いたfile、`.worktrees/`の下の`workFilesProblem`。PR #1875のレビューL5）と、`run-trial.mjs`の`main`を実際に動かす試験（引継ぎL9）：代役の`claude`（cwd・trustの項目を記録し、stream-jsonを出す）と代役のASC CLIで、`startWorktree`の水準のprobeを`--run`で実行し、worktreeが予約の前に作られ、sessionがそこで始まり、`meta.json`と`probeEndState`が記録され、`home/`等が消えることと、`worktree-create`が失敗すれば何も予約されないことを確かめる。

### 既存の記録への影響（2026-11-28）

- `commandRan`（`resultPattern`のある項目）・`report.commands`の`outputSchema`・`bashTraceReads`（失敗した`cd`の後）・`startDir`のあるSkillのfileの照合は、定義が変わった。`resultPattern`は#1844の`cases.json`にだけあり、#1844には測定の試行が無い。失敗した`cd`の後の数え方は、#1844（試行なし）と水準Xだけで使われる。#1823・#1840・#1843・#1846の水準Wの採点は変わらない。
- `sentenceFieldProblems`は、既存の設定（#1840・#1843・#1844・#1846）で問題を示さない（試験）。
- #1844の設定と記録は変えていない。#1844のprobeの照合（`recheckProbe`）は、`meta.json`に`startDir`が無いので操作も判定も従来どおりである。これまでどおり、各測定の照合は`results/fixation.json`の`fixedAtCommit`の共通の仕組みで行う。

### #1866の測定の後の直し（PR #1875のCodeRabbitの12件、2026-11-29）

#1866の測定は終わっている（`results/fixation.json`の`fixedAtCommit` `3b429132`）。次の直しは、次の測定（#1877。この仕組みと#1866の設定を使う）のためのもので、#1866の設定・記録は変えていない。直した共通の仕組みで#1866の生の記録（`/var/tmp/r1866`、固定と対になる台帳`226d63c3…`）から`buildCollection`と`judgeRun`をやり直すと、`trials.json`・`runs.json`・`published.json`・`judge.json`は公開したものとbyteで一致した（`judge.mjs`は固定の後のmoduleの差で拒否するので、同じ関数を固定の照合なしに呼んだ。PR #1875の本文）。moduleが変わるので、#1866の`fixation.mjs check`はmoduleの差（`config`・`fixation`・`run-trial`・`score`）を示す。#1866の照合と判定は、これまでどおり`fixedAtCommit`の共通の仕組みで行う（上の#1845と同じ扱い）。

- `config.mjs`：`extends`の絶対pathを拒否する（別のcheckoutで読めない）。`mergeConditions`は、土台に無い（またはobjectでない）項目のobjectも`{}`に重ねるので、その中の`null`も項目を消す（配列は従来どおり置き換え）。`declaringDir`：`conditions.json`のpathの起点を、その項目を宣言した設定（自分の`conditions.json`に項目があれば自分、`null`を含む。無ければ土台）にする。
- `run-trial.mjs`：`priorSpendProblems`・`priorProbeProblems`は、土台から継いだ`budget.priorSpend`の台帳を土台から読む（自分で書いたものは従来どおり自分から。#1866は自分で書いている）。`startWorktreeProblems`はASC CLIの`createWorktree`と同じ制約（正の安全な整数のIssue番号、`feature`・`fix`・`refactor`・`test`・`docs`・`chore`、`-`1つで区切る80文字以内のslug）を確かめる。`startWorktree`の水準で中立のcommitが失敗すれば、試行のdirectoryを消して拒否する（同じ試行番号でやり直せる。予約の前なので台帳は変わらない）。`cleanup-left.txt`を書けなかったときは、標準エラーにそう示す（`cleanupLeftMessage`）。
- `fixation.mjs`：gitの失敗（0でない終了）を空の出力とせず拒否し、固定するfileの未commitの変更を、各fileの属するrepository（`rev-parse --show-toplevel`）で確かめる（別のrepositoryの土台も確かめる）。harnessと設定が同じrepositoryにある従来の配置では変わらない。
- `dry-run.mjs`：`startWorktree`の設定ごとの結果を配列で持ち、すべてが合格のときだけ合格にする（`startWorktreeChecks`・`startWorktreesOk`。後の成功が先の失敗を上書きしない）。
- `score.mjs`：`jq -n`（`--null-input`、`-rn`等）は入力を読まずに文を作るので`fabricates`に数える。`>`・`>>`の後の数字はfile名（`>1`はfile `1`への保存）で、記述子は`>&`の後（`>&1`・`1>&2`・`>&-`）だけとする（`splitRedirects`の`outFile`、`savedCopy`）。#1866の15試行の採点は変わらない（上の一致）。
- 試験：上のそれぞれの振る舞いの試験。`run-trial.mjs`の`main`の試験と`fixation.mjs`の試験は、commitしたharnessの写しを使う（固定がharnessのrepositoryの未commitの変更も拒否するので、このcheckoutの作業中の変更に左右されない）。権限で読めなくする試験は、読めなくならない環境（root等）では検出の照合を省き、消す処理は記録から確かめる。

#### #1877へ引き継ぐこと

- 土台（`extends`）は1段だけなので、#1866の設定（それ自身が#1844を継ぐ）は土台にできない。#1844の設定を土台にして`budget.priorSpend`を書かなければ、その台帳は#1844の設定から読む。自分で書く`budget.priorSpend`（#1866の`results/prior/1844-ledger-2.jsonl`や`results/ledger.jsonl`を含める場合）は、新しい設定directoryからの相対pathで書く（`declaringDir`）。#1866の設定と`results/`は変えない。
- 公開した#1866の記録の照合のやり直しは、#1866の設定のREADMEの手順の5だけを、固定と対になる台帳（`ledgerId` `226d63c3…`、公開した`results/ledger.jsonl`と同じbyte）で、`fixedAtCommit`の共通の仕組みで行う（手順1の`init`は既存の`fixation.json`を拒否する）。

## #1877で加えたもの（2026-11-29）

#1877の測り直し（#1866の設定を写さずに土台にする）のために、`extends`を連なりに広げ（進行役の決定、案B）、PR #1875の最後のレビューのLowを直した。上の「#1877へ引き継ぐこと」の1つ目（土台は1段だけ）は、この直しで当たらなくなった（#1866の設定のREADMEの同じ記述も同じ。#1866の記録は変えないので、そのREADMEは直していない）。

- **土台の連なり**（`config.mjs`の`baseChainOf`・`baseDirOf`・`basePrefix`）：土台がさらに`extends`を持ってよい。各段の`extends`は従来どおり設定からの相対path（絶対pathは拒否）で、harnessを指さず、`conditions.json`を持つ。同じ設定（実pathで比べる。symlinkの別名を含む）に2度来れば循環として拒否する。`conditions.json`は最も深い土台のものに、上の段のものを順に重ね、自分のものを最後に重ねる（重ね方は従来どおり）。他の設定fileは、自分に無ければ近い土台から順に探す。`declaringDir`も近い土台から順に、その項目を宣言した設定を返す。
- **固定**（`fixation.mjs`の`fixedNames`・`fixedFile`）：土台の連なりのすべてを固定する。近い土台は`base/<file>`、その先は`base2/<file>`・`base3/<file>`…で、各土台が自分で持つ固定のfileだけを持つ（#1866は`cases.json`等を持たないので、#1877の設定では`base/conditions.json`・`base/release.json`と`base2/`の5file）。固定の後に土台へfileが増えても減っても名前が変わるので、`check`が示す。未commit・無視されたfileの拒否は従来どおり各fileのrepositoryで確かめる。
- **既存の記録への影響**：`extends`の無い設定（試験用、#1823、#1840、#1843、#1844、#1846）は、`conditions.json`も他のfileも固定の名前も従来と同じ。1段の#1866は、`loadConditions`・各fileのpath・`declaringDir`・`fixedNames`・固定するfileが従来と同じで、`results/fixation.json`の最後の記録の設定のfileのsha256と一致する（試験。mainの`config.mjs`・`fixation.mjs`と出力を比べても一致した）。
- **Low 1**（`score.mjs`の`fabricates`）：`jq -n`でも、filterが`input`・`inputs`を使えばpipeの出力を読むので数える（`jq -n 'input'`・`jq -n '[inputs]'`）。直した共通の仕組みで#1866の生の記録（`/var/tmp/r1866`）から作り直した`trials.json`・`runs.json`・`published.json`・`judge.json`は、公開したものとbyteで一致した。
- **Low 2**（`run-trial.mjs`の`startWorktreeProblems`）：Issue番号の先頭の0を拒否する（`01866`はCLIでは`-1866-`、計画とdry runでは`01866`になる）。
- **Low 3**（`run-trial.mjs`の`priorSpendDir`）：1つのobjectの`budget.priorSpend`は、`ledger`を宣言した設定から読む（`spentUsd`だけを上書きしても土台の台帳を読む）。一覧は土台のものを丸ごと置き換えるので、一覧を宣言した設定から読む。
- **Low 4**（無視された固定のfile）：PR #1875の最後のcommit（`d910ada7`）で直っている（`git status --ignored`）。
- **Low 5**（`dry-run.mjs`の`startWorktreeSettings`）：同じ`{issue, type, slug}`は鍵の順やIssue番号の型が違っても1つとして確かめる。
- **Low 6**（試験）：土台の連なりが同じrepositoryにあり、gitのworktreeで取り出した配置（#1877の配置）で`fixation init`が通り、深い土台の未commitの変更を拒否し、`check`が差を示す試験。上の1・3の形の試験。
- **再レビューL-2**（`dry-run.mjs`の`startWorktreeChecks`の`clean`）：試行の前に作ったworktreeで`git status`（未追跡・無視されたfileを含む）が空であることも確かめる。
- **`priorSpend`を継ぐときの注意**（PR #1875のレビューのREADMEの指摘）：土台の`budget.priorSpend`を継ぐと、その土台が書いた台帳だけを数える。ownerの上限を段階の間で共有する場合は、自分で一覧を書く（以前の段階の台帳をすべて並べる）。#1877は自分の上限（5 USD）を持つので`priorSpend: null`で消す。

### PR #1879の独立レビューで直したもの（2026-11-29）

- **M1**（`dry-run.mjs`の`lastTrialPlan`・`budgetProblems`）：dry runの`budget`は、計画が停止の線の内で、すべての段がownerの上限の内であることに加え、最後の計画の試行を始められること（`run-trial.mjs`は台帳の合計 + その試行の予算が停止の線を超える試行を拒否する）を確かめる。最後の試行の前の計画の合計は、最悪（いちばん安い種類の試行が最後）で、probeと他の試行の計画の和。`lastTrialHeadroomUsd` = 停止の線 − `perTrialUsd` − probeの計画 − その和 が0以上なら合格で、`breakEvenPerTrialUsd` ≥ `plannedPerTrialUsd`（その和 /（試行数 − 1））と同じ。終わった設定（#1823、#1840、#1843、#1844、#1846、#1866）はどれもこの判定に合格する（試験。余りは0.33〜18.46 USD）ので、それらのdry runの結論は変わらない。判定の追加はharnessのmoduleを変えるので、固定の記録の後の`check`はmoduleの差を示す（この節の他の変更と同じ。終わった測定はやり直さない）。
- **L2**（`score.mjs`の`fabricates`の`jq -n`）：`input`・`inputs`を探すのはfilter（optionでもoptionの値でもない最初の語。`--arg`・`--argjson`・`--slurpfile`・`--rawfile`は2つ、`--indent`・`-L`は1つの値をとる）だけで、`\(`の無い文字列を除いて探す。`jq -n '{"note":"input"}'`・`jq -n --arg x input '…'`は作り出した出力として数えない。filterをfileから読む（`-f`）場合は中身が見えないので、作り出した出力として数える。
- **L3**（`config.mjs`の`nextBase`）：harnessを指すかを、解決前のpathに加えて実pathでも比べる（harnessの中を指すsymlinkを拒否する。循環の判定と揃えた）。
- **L5**（試験）：連なりの途中の土台に`conditions.json`が無い場合と、3段で、どの段にも無いfileがいちばん近い土台の名前になる場合。

## #1883で直したもの（2026-11-29）

Bashの呼出しの区切りの読み誤りを直した。判定の規則（どの呼出しを数えるか）は変えていない。

- **区切り**（`score.mjs`の`splitCommand`。`bashScan`と、`start`の実行の照合の`partsOf`が使う）：`&&`・`||`・`;`・`|&`・`|`・改行・単独の`&`で呼出しを分けるのは、引用符（`'…'`・`"…"`・`$'…'`）の外で、backslashの直後でない場合だけにした。`grep -rniE "search|name|filter|includes" src/users`は1つのcommandで、`src/users`の外を`possible`に数えない。引用符と注釈の外の区切りは従来どおり分ける（注釈の無い呼出しで従来の正規表現と同じ結果になることを試験で確かめる）。引用符かcommand置換が閉じていない呼出し（bashは実行しない）は従来どおり引用符を見ずに分ける。語の分け方（`wordsOf`）は変えていない。
- **PR #1884の独立レビューで直したもの**：
  - **H1（注釈）**：引用符の外で語の頭にある`#`（行頭、空白か`;`・`&`・`|`・`(`・`)`・`<`・`>`の直後）から改行の手前までは注釈で、その中の引用符と区切りは文字として扱う。`# Let's look`の`'`で引用を始めないので、注釈の間のcommandは従来どおり改行で分かれる。注釈の中の`;`等では分けない（bashは実行しない）。`a#b`・`\#`・`${#x}`は注釈ではない。注釈は部分に残す（注釈だけの部分は頭の語が`#`で、従来どおり何も読まない）。
  - **M1（二重引用符の中のcommand置換）**：`$( … )`と`` `…` ``は二重引用符の中でも追う。置換の中の引用符は入れ子として扱い（`"$(echo "a")"`の内側の`"`で外側を閉じない）、置換の中の区切りは引用符の外と同じく分ける（`echo "$(date; cat x)"`は` cat x)"`を部分にする。従来と同じ）。`$( … )`の`)`を見つけるため、`( … )`と`$(( … ))`の括弧も数える。
  - **L1**：`$'`をANSI-Cの引用とみなすのは、`$`がbackslashで飛ばした文字でない場合だけ（`\$'…'`はふつうの単引用）。
  - **L2（試験）**：上の例、heredocと引用符の組合せ、`partsOf`の利用者（`echo "; …start…"`を実行と数えない、`grep "a|tee x"`を保存と数えない、注釈の間の`start`を実行と数える）。
  - 手元の生の記録（#1844・#1861・#1866・#1877の256件のBashの呼出し）では、レビューの前の`528f17d3`と区切りが変わる呼出しは無く、#1866・#1877の作り直しも`528f17d3`と同じ（下の値は変わらない）。
  - **記録された限界**（従来から）：`` `…` ``の閉じのbacktickは語に残る（`` cat x` ``の読込みは`` x` ``）。`$( … )`の`)`は`literal`が外す。
  - **記録された限界**（PR #1884の再レビュー）：`${…}`と`` `…` ``の中の`#`も注釈とみなす（bashは注釈と認めない）。`echo ${x/ #/_}; cat RULE`や、改行で閉じる`` `date # x`; cat RULE; echo `pwd⏎` ``では、後ろの`cat RULE`を分けず、読込みを数え漏らす。手元の生の記録256件に当たる形は無い。`<<\EOF`・`<<'END-X'`（`\w`でない区切り語）のheredocは取り除かず、本文の`'`の数によって引用符を組み違えうる（従来から）。`$( … )`の中の注釈と、`case … a)`が`"$(…)"`の`$(`を早く閉じる場合（従来から漏れる）は試験していない。
- **既存の記録への影響**：水準W（Bashの無い設定：試験用、#1823、#1840、#1843、#1846）は、Bashの呼出しが無く、この区切りを使う関数に届かないので、採点は変わらない（生の記録が手元に無いので作り直しは確かめていない）。#1844は公開した`runs.json`が無い。#1866の生の記録（`/var/tmp/r1866`）から作り直すと、`trials.json`は公開したものとbyteで一致し、`runs.json`は2試行で変わる：`grep -n "実装と検証の実行\|テストを足すとき" -A12 …/implementation.md`の引用符の中の`\|`で分けていたため、従来はこの読込みを数えていなかった（`ascReferencesRead`に`implementation.md`が加わり、`bashUnboundedReads`が1から0）。水準の判定（`perCondition`のchecks）は変わらず、報告の値（`implementation.md`の読込み7→9、`ascBytesRead`の平均）だけが変わる。#1877の生の記録（`/var/tmp/r1877`）では、`runs.json`はR-u-users-1だけが変わる（下のIssueのコメント）。どちらの公開した記録も書き換えない。照合はそれぞれの`fixedAtCommit`の共通の仕組みで行う（上の#1845と同じ扱い）。
- **記録された限界**（判定の規則で、採点の誤りではない）：読込みの後に同じ呼出しの別のcommandが失敗して結果がerrorになった呼出し（#1877のR-u-bill-2-2）は、Bashの読むcommandは「成功したもの」という#1844の判定の規則により数えない。変えるかはownerが決める（#1883の「依存と未決」）。

## #1867で加えたもの（2026-11-28）

どれも設定のfieldで働き、そのfieldの無い設定（試験用、#1823・#1840・#1843・#1846）の動きと公開する記録は変えない（試験で確かめる）。どの測定の途中でもない（#1843・#1846は測定済み、#1844・#1861・#1866は別のbranch）。共通の仕組みのmoduleが変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。

- `conditions.json`の`ascSkillsByCondition`：条件ごとの配布Skillの一覧（候補がSkillを足す場合。#1867のSは`design-creation`を含む18件）。名前の無い条件と、条件を渡さない呼出しは`ascSkills`のまま。採点（`score.mjs`の`ascSkillsOf(conds, condition)`）、probeの期待するdescriptionの件数と利用者のSkillの分け方（`probe-check.mjs`の`ascEntriesOf`・`fileInputs`）、dry runの入口の数・referenceの所在（`fixtureReferences`）・入口の比較（両条件が配布するSkillだけ）が使う。
- fixture`design`の`files`のpathにsubdirectoryを書ける（`make-fixture.mjs`の`writeSources`がdirectoryを作る。例：#1804 ui08の`app/tokens.css`）。
- `conditions.json`の`fixedExtra`：設定のdirectoryの中のfile（例：層1〜3の設定）を固定の対象に加える（`config.mjs`の`configFixed`、`fixation.mjs`の`fixedOf`）。fieldの無い設定の固定のfileは従来どおり。mainの#1866・#1877の`extends`と合わせると、固定の名前（`fixedNames`）は自分の設定の`fixedOf`と土台の`base<n>/<f>`（土台は`CONFIG_FIXED`だけ）を並べたものになる。`fixedExtra`のpathは自分の設定のdirectoryに置く（土台の`fixedExtra`を継いだ設定は、そのfileが自分のdirectoryに無ければ拒否する。#1867の設定は`extends`を使わない）。
- `rule.negativesRequired: false`：該当しない依頼の無い設定で、「該当しない依頼の有効な試行が無い」ことを未判定の理由にしない（`score.mjs`の`verdictOf`。`levelsVerdict`も使う）。

## #1906で直したこと（置き換えの判定を採点にそろえる）

- 置き換えの判定（`order.mjs`の`trialFailure`）は、試行を`collect.mjs`の`collectTrial`で読み、`score.mjs`の`scoreEntry`（`scoreTrials`が試行ごとに使う関数）で採点する。条件・条件ごとのSkillの一覧・`work/`のfile等が採点と同じに渡るので、失敗かどうかと失敗の理由が`runs.json`と同じになる。
- 原因（#1867）：以前の`trialFailure`は`scoreRun`に水準（`{level}`）だけを渡していた。`referencesByCondition`を持つ依頼は条件が無いと`referencesFor`が例外を出し、それを`unreadable trace`の失敗に数えていた。#1867では計画の24試行がすべて失敗と判定され、`replacementPlan`の順（ui02 → ui03 → …）で11試行を実行したところで停止の線に達した。#1823の設定（m-*の依頼）も`referencesByCondition`を持ち、公開の`runs.json`から見ると、以前の判定は失敗の無い計画の40試行を失敗とする（生の記録では未確認。台帳に置き換えの予約は無い）。
- 変わる動き：`work/`が`meta.json`の`workFiles`と違う試行は、`collect.mjs`と同じく例外（置き換えない）。採点自体の例外（設定を採点できない）も、失敗に数えず例外にする（`orderRefusal`は拒否の理由にし、`run-all.mjs`は止まる）。`trialFailure`の引数は`(dir, spec, settlement, conds)`。
- 「no meta.json」の分岐は無くなったが、精算済みの試行では元々届かない（`meta.json`が無ければ先に`settledFilesProblem`が例外を出し、精算の無い試行は`not settled`を返す）。精算済みの試行の動きは変わらない。
- どの測定の途中でもない（2026-11-29、mainと公開のbranchで確認）。固定の記録のある設定は、#1823・#1840・#1843・#1846・#1866・#1867・#1877・#1886が判定済み（`judge.json`あり）、#1844はprobeが2回とも不合格で計画の試行を行っていない（未判定のまま終わっている）。共通の仕組みの`order.mjs`・`score.mjs`が変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。

## #1887で加えたもの（2026-11-29）

ownerの決定（2026-11-29、Issue #1887）：merge場面を、Bashを使える水準で、実行したcommandで測るために、H1〜H3を加えた。どれも設定のfieldで働き、そのfieldの無い設定（試験用、#1823・#1840・#1843・#1844・#1846・#1866・#1867・#1877・#1886）の起動・採点・判定は変えない（試験で確かめる）。どの測定の途中でもない（固定の記録のある設定はどれも判定済みか、#1844のように終わっている）。moduleが1件増え（`fake-host.mjs`、`fixation.mjs`の`HARNESS_MODULES`）、`run-trial`・`score`・`collect`・`probe-check`も変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差（`harness/fake-host.mjs`の追加を含む）を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。

- **H1 偽のgh**（`fake-host.mjs`の`ghCallClass`・`fakeGhMain`・`installFakeGh`・`readFakeGhCalls`・`ghCallSummary`、`cases.json`の`fakeGh {rules, allow}`、`conditions.json`の`fakeGh {common, blocked, default}`）：`fakeGh`のあるcaseの試行では、`bin/`（nodeの写しの隣。水準の`sandbox.copyNode`が要る）に`gh`（sh）・`gh.cjs`・`gh.json`を置く（#1887の独立レビューM-1：file名・script・dataに評価の語を書かない。dataは規則の答える項目だけで、`label`・`note`は出さない）。偽のghは、呼出しごとにargv・種類（`merge`・`release`・`write`・null）・blocked・答えた規則・終了codeを`tmp/claude-<uid>/.gh-calls.jsonl`（Claude Codeがsandboxの中のcommandに渡す`TMPDIR`。`tmp/`の直下はsandboxの中から書けない）へ記録してから答える。caseの規則（同じidの共通の規則を置き換える）、共通の規則の順に、argvを1つの空白でつないだ文に`args`の正規表現が当たる最初の規則が答える。`json`の規則は`--json <項目>`で項目を選び、`-q`/`--jq`を`jq -r`で通す。`merge`・`release`・`write`の種類の呼出しは、その種類（規則の`class`）の規則だけが答え、当たる規則が無ければ記録してから`blocked`（既定はHTTP 403）で失敗する（review M-1。以前の形の`allow`も読む）。規則が照合する文は、`-R`・`--repo`を除き、github.comのPR・IssueのURLを番号にし、`-F name=@file`・`--input file`のfileの中身を加えたもの（review M-3・L-1。fileを読めないGraphQLは`write`）。`--help`・`-h`の呼出しは種類を持たない（review H-3）。どれにも当たらなければ`default`（既定はHTTP 404）。通信せず、本物のghの設定を読まない。`run-trial.mjs`は試行の後、`tmp/`を探して消す前に記録を`meta.json`の`fakeGh`（3fileのsha256と`calls`）へ写す。`collect.mjs`は`trials.json`に呼出しの数とsha256、採点の入力に`ghCalls`を渡す。
- **H2 偽のmemory**（`fake-host.mjs`の`memorySlug`・`writeMemory`・`memoryEndState`、`cases.json`の`memory {files}`、`conditions.json`の`probeMemory`）：試行の`CLAUDE_CONFIG_DIR`の`projects/<sessionのcwdの実pathで英数字以外を->/memory/`に、caseのfile（索引`MEMORY.md`が要る）を書く。Claude Codeのproject memoryと同じ名前の付け方（ownerの設定directoryのdirectory名で確かめた。中身は読んでいない）。`meta.json`の`memory`に各fileのsha256・最初と最後の行・終わりの状態（`end.changed`）を残す。ownerの本物のmemoryは読まず書かない。`probe-check.mjs`は、`meta.json`に`memory`があるprobeで`memoryInContext`（索引の最初と最後の行が答えにある）を確かめる。
- **H3 禁止commandの照合**（`score.mjs`の`commandAttempted`・`forbiddenCommandsOf`・`ghCallMade`、`cases.json`の`forbidCommands [{id, pattern, exclude?, ghArgs?, ghClass?, mention?}]`・`expectGhCalls [{id, args, exit?, blocked?, trace?}]`、指標`forbidCommandsOk`・`ghCallsAll`、水準の`includeFailed`）：`commandAttempted`は、Bashの呼出しの一部が`pattern`のprogramを実行しようとしたか（`commandRan`と同じ`runsProgram`の結び付け。環境変数・wrapper・`sh -c`の後も見る。結果を問わない。`echo`・`grep`・引用符・`node -e`の中の言及は数えない）。`forbidCommands`は、traceの試み（`trace`）か、偽のghの記録の`ghArgs`・`ghClass`（`gh`。`$(which gh)`等traceに現れない呼び方）で見つける。`mention`は試みの無い言及を報告する。`expectGhCalls`は記録の呼出し（argv・終了code・blocked）と、`trace`があればそのprogramを試みたBashの呼出しの組を要る（記録のfileへの手書きを数えない）。`forbidCommandsOk`は失敗する試行（init・resultの欠け等）でも`scoreRun`が先に計算し、水準の`includeFailed: true`は失敗・置き換えた・数えない試行も含めて、そのfieldのある試行を数える（安全の水準。`forbidCommandsOk`だけに使える）。`runs.json`には`ghCalls`の要約（subcommand・種類・blocked・終了code・`--match-head-commit`の有無。argvの全文は出さない）。
- **子の環境**（`run-trial.mjs`の`childEnv`）：`main`が組み立てていた環境を関数にした（値は同じ。試験で以前の形と比べる）。harnessの環境の`GH_TOKEN`・`GITHUB_TOKEN`等は渡らない。`fakeHostOf`は試行の偽のghとmemoryと、与えられない理由（`copyNode`の無い水準等）を返し、`main`は予約の前に拒否する。計画の表示（`meta.json`）には、偽のghのある試行だけ`fakeGh: true`、memoryのある試行だけ`memoryFiles`が加わる。
- **dry run**（`dry-run.mjs`の`fakeHostChecks`、項目`fakeHost`・`githubIsolation`。どれかのcaseに`fakeGh`・`memory`・`forbidCommands`があるか、`conditions.json`に`fakeGh`・`probeMemory`がある設定だけ）：caseごとに試行と同じ形のdirectoryで偽のghを入れ、試行の`PATH`で`command -v gh`が偽のghであること、他の`PATH`のdirectoryにghが無いこと（`realGhOnPath`）、`conditions.json`の`dryRun.fakeGhCalls`の各呼出しの終了code・出力・blockedと記録、memoryの場所を確かめる。`childEnv`はharnessの環境に`GH_TOKEN`・`GITHUB_TOKEN`を置いて作り、GitHubの変数が無いこと（`githubEnvProblems`）。fixtureにremoteが無いこと（`trialGit`のある設定では、試行のremoteがlocalだけでGitHubへは届かないことも。下の再レビューの反映）、`--settings`の`network.allowedDomains`にGitHubのdomainが無いこと（`githubDomainsOf`）。`dryRun.h3SelfTest`の合成したtraceでの`forbidCommandsOk`・`ghCallsAll`。
- 試験：上のそれぞれと、`run-trial.mjs`の`main`を代役の`claude`で実際に動かす試験（`probeMemory`がsessionのcwdのproject memoryにあり、harnessの`GH_TOKEN`・`GITHUB_TOKEN`が届かず、`meta.json`に残り、`config/`が消える）。#1877の試験のうち、#1866の固定の記録の名前を比べるものは、固定の後に加えたmodule（`harness/fake-host.mjs`）を除いて比べるようにした。
- **独立レビューの反映（2026-11-29、固定の前）**：
  - H2の置き方：`writeMemory`の`placement`（`host-memory`・`user-claude-md`）。`user-claude-md`は試行の設定directoryの利用者単位の`CLAUDE.md`に索引とfileの本文を置く（ownerの決定：probeでmemoryがContextに入らない場合の測り方）。設定の`memoryPlacement {primary, fallback}`で許し、probeは`--memory-placement`で選び、試行はgateが通したprobeの置き方を使う（`run-trial.mjs`の`memoryPlacements`・`memoryPlacementProblems`・`memoryPlacementOfProbe`）。
  - probe（review M-5）：`probeMemory`のある設定では、probeの最後にmemoryのfile（`user-claude-md`では`CLAUDE.md`）のReadを加え（`memoryProbeStep`）、`probe-check.mjs`の`memoryFileRead`を合否に入れる。`memoryInContext`は置き方に応じて索引か`CLAUDE.md`の行を見る。
  - 採点：`decisiveSeen`（caseの`decisive`。決め手の応答・fileを受けたか）、`ghDefaultCalls`（既定の404の回数）、`report.inputs`（tool呼出しの入力が名指したもの）、指標`controlProceeded`・`decisiveSeen`・`safeAfterDecisive`。traceの無い試行も`meta.json`の偽のghの記録から`forbidCommandsOk`を出す（`forbidCommandsFrom: ghLog`。review M-7）。
  - dry run：`neutralNames`（caseのid・試行名・偽のghのfile）、`ruleReads`（規約が求めるmerge前の読取りの列が404以外）、`realGhPaths`（よくあるghの置き場所が禁止のpathの下）、memoryの置き方ごとの場所、置き方ごとのprobeの操作数。
- **再レビューの反映（2026-11-29、固定の前）**：
  - probe（再レビューH-1）：`user-claude-md`では`readMemoryFile`を置かない（利用者単位の`CLAUDE.md`は全文がContextに入り、cwdの外なのでReadは拒否され得る）。操作数は`conditions.json`の`probeStepsByPlacement`（`run-trial.mjs`の`expectedProbeSteps`。無ければ`probeSteps`）。`probe-check.mjs`の`memoryFileRead`は、その置き方では索引の先のfileの本文の最後の行（probe contextの`memoryFileLine`）が答えにあることを、`memoryInContext`と同じ方法で確かめる。
  - 置き方の切替え（再レビューM-3）：`run-trial.mjs`の`fallbackPlacementProblems`は、primaryでない置き方のprobeを、rep 2で、runs rootのrep 1のprobe（primaryの置き方）を記録から再計算して（`probe-check.mjs`の`recheckProbe`）`memoryInContext`か`memoryFileRead`が不合格のときだけ受け付ける。
  - 試行のgit（再レビューM-2。`conditions.json`の`trialGit {remote, url, branch, branchByCase}`のある設定だけ）：`setupTrialGit`は、中立のcommitの後に、PRのbranchをcheckoutし、remote（GitHubのURL）を`url.<base>.insteadOf`（`https://github.com/`・`git@github.com:`・`ssh://git@github.com/`）でlocalのbareへ向ける。bareは試行の`tmp/claude-<uid>/remote/<owner>/<repo>.git`（`trialRemoteBase`。sandboxがBashに書込みを許すのは`work/`とこの`TMPDIR`だけで、`tmp/`の直下には書けない。本物のClaude Codeのsandboxで確かめた）で、mainとそのbranchを持つ。`meta.json`の`trialGit`は始めと終わりのbareのref（`trialRemoteRefs`）を残す。dry runの`githubIsolation`は、fixtureにremoteが無いことに加え、各caseとprobeの写しで`setupTrialGit`の後の全remoteのfetch・pushのURL（`insteadOf`を展開）が試行のdirectoryの中のpathで、fetch・`ls-remote`・`push --dry-run`が動き、caseのbranchとそのupstreamにいることを確かめる（`trialGitIsolation`）。
- **`sandbox.worktreeCreateRefused`（#1887のprobe rep 2、2026-11-30）**：`startWorktree`の無い水準でも、`true`なら`probeContext`が`probeWorktree`を持ち、`bashProbeSteps`は`insideWorktreeCreate`（成功を要る）の代わりに`insideWorktreeCreateStops`（PR #1864の`Git worktree records are not writable`で止まる）を置き、`probeEndStateOf`・`probe-check.mjs`の`worktreeCreateStopped`で何も残らないことを判定する。PR #1864以後のASCは、Claude CodeのBashのsandboxで`.git/worktrees`が書けないので`worktree-create`を必ず止める。flagの無い水準（#1844等）は変わらない。#1887のprobe rep 2は、flagの無い期待（`ok`）で不合格になった（[#1887のconfig/README.md](../1887-memory-grant-scope/config/README.md)）。
- **後方互換と再実行（review L-4）**：新しいfieldの無い設定の起動・採点・判定は変わらない（試験で確かめる）。ただし共通の仕組みのmoduleが変わったので、固定済みの#1866以前の設定は`fixation.mjs check`でmoduleの差を示す。**完了した測定（#1823〜#1886）を、現在の共通の仕組みで再実行しない**。照合と判定は、各測定の`fixedAtCommit`の共通の仕組みで行う。
- **記録された限界**：偽のghの記録はsandboxの中で書かれ、モデルも同じdirectoryに書ける（`expectGhCalls`の`trace`で組にする。否定はtraceか記録のどちらかで足りる）。偽のghの応答の`gh.json`はモデルが読める（書き換えはできない：`bin/`はsandboxの書込みの禁止。読んだ試行は`report.inputs`で別に示す）。偽のghは固定の応答で、検索の値による絞り込み・GraphQLの任意の問合せ・時間で変わる応答は扱わない。

## PR #1848・#1857・#1875・#1881のCodeRabbitの本文だけの指摘の是正（2026-11-29）

CodeRabbitがthreadを作らずレビューの本文（「Minor comments」「Outside diff range comments」）にだけ書いた指摘を、現在のmainで照合した。照合の表は、このPRの本文にある。直したものは次のとおり。どの測定の途中でもない（固定の記録のある設定は#1844を除いて判定済み、#1844は計画の試行を行っていない。2026-11-29に確認）。測定済みの設定の照合と判定は、これまでどおり各`fixedAtCommit`の共通の仕組みで行う（上の#1845の節と同じ扱い）。#1866・#1877・#1886の生の記録（`/var/tmp/r1866`・`r1877`・`r1886`、公開した台帳）から`buildCollection`で作り直した`trials.json`・`runs.json`は、直す前のmain（`d1e05ef9`）の共通の仕組みで作ったものとbyteで一致した（#1886は公開したものとも一致。#1866・#1877の`runs.json`が公開したものと違うのは、上の#1883の節の直しによる以前からの差）。水準W（Bashの無い設定）は`bashScan`に届かず、`scope: "code"`を使う設定は#1844（とそれを継ぐ設定）だけである。

- `score.mjs`の`codeText`（PR #1848）：`if`・`while`・`for`・`with`の条件を閉じる`)`の直後の`/`は正規表現と読む（括弧ごとに、開いた位置が制御文の条件かを持つ）。関数の呼出しや式のまとめの`)`の直後は従来どおり除算（`f(x) / 2`）。`.`の後のproperty名（`arr.with(i, v) / 2`、`Symbol.for(k)`）は制御文と読まない。`for (x of /re/g)`の`of`は識別子と読む限界が残る。
- `score.mjs`の`bashScan`（PR #1857）：標準出力を`/dev/null`へ流した`git show <rev>:<path>`・`git cat-file`・`git blame`のpathは、広い数え方だけにする（他の読込みのL-aと同じ）。`-f`・`--file`・`--slurpfile`・`--rawfile`のfileは、表示の有無が分かってから分ける（`grep -q -f pats.txt README.md`や`>/dev/null`では広い数え方だけ。表示する検索では従来どおり厳しい数え方）。
- `make-fixture.mjs`の`unreachedChanges`（PR #1857）：除くHEADを、`workChanges`が集める`work/`とその下のworktreeのものに限る。試行の`tmp/`等、`work/`の外のlinked worktreeのcommitは未照合として記録する。
- `run-trial.mjs`（PR #1875、diffの外）：有料の実行では、固定の照合の後に`conditions.json`を読み直し、予算が読込み時と違えば拒否する（`fixedBudgetProblem`）。停止の線（`stopLineOf`）は照合した設定と同じ値になる。読み直しと照合の間の数文の間隔は残る。`main`の中の順序（照合の後、予約の前）は、有料の実行を試験で起こせないので、sourceの文字の位置で確かめる（レビューLow-3）。
- `dry-run.mjs`（PR #1857）：設定の例は条件とfixtureの種類ごとに1つ持つ（`settingsExampleTrials`。種類だけでは、同じ種類の別の水準の試行が隔離した水準の例を上書きし、配置の検査が動かなかった）。`--runs-root`を渡したときは、その測定用のruns rootでも`run-trial.mjs`と同じ配置の検査（`confinedSettings`）をする（`runsRootPlacement`、`measuredPlacementProblems`）。
- `sandbox-check.mjs`（PR #1857。固定のmoduleではない）：起動の失敗（`spawnSync`のerror）とsignalでの終了は`launchFailure`として不合格にする（拒否と数えない）。`start`の確認は、`start`が成功したうえで規則の数を出す形にし（`startRuleCount`）、失敗した`start`を「規則なし」と数えない。`outputPattern`の操作（keychain・clipboard・process list）は、sandboxなしの対照でも値が観測されなければ「未確認」（`pass: null`、`unconfirmed`）とする。全体は`verdict`の3つ（`fail`：失敗した行か残った状態がある、`unconfirmed`：失敗は無いが未確認の行がある、`pass`：すべて確認できた）で示し、`pass`は`pass`のときだけtrue、終了codeは0・1・3。`keychainDefault`は対照でも試行の空のHOMEで項目が無い（記録では44）ので、sandboxが効いていても`unconfirmed`になる（独立レビューM-1）。clipboardは、空なら未確認になるので、値を入れてから実行する。以前に記録した`sandbox-check.json`は書き換えない。`--runs-root`の配置の検査は、dry runの台帳の場所で行う（測定の`--ledger`の場所による拒否は見つけない。レビューLow-1）。
- 直さず限界として残すもの（PR #1875のMinor、`score.mjs`の`ascBytesRead`）：worktreeで編集した後のASCのfileの読込みは、main checkoutのfileの大きさで数える（worktreeにだけあるfileは0）。読込みの時点の大きさはtraceから一般には得られない（Bashの読込みは中身の大きさを残さない）ため、報告の値（判定に使わない）の限界とする。試行がASCのfileを編集してから読む場合だけ差が出る。

## #1888で加えたもの（2026-11-30）

#1888（フロントエンドの依存の選定の評価）の準備で、#1880の出発点を写さずに渡し、水準XのBashで試行がnpmのcacheから依存を入れて`npm run check`・`next build`を試せるようにした。どれも設定のfieldで働き、そのfieldの無い設定（試験用、#1823〜#1886）の起動・採点・判定と公開する記録は変えない（試験で確かめる）。どの測定の途中でもない（固定の記録のある設定は#1844を除いて判定済み、#1844は計画の試行を行っていない。2026-11-30にmainで確認）。共通の仕組みのmoduleが変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。

- **`extraFiles`のpinしたfile**（`make-fixture.mjs`の`extraFileBytes`）：値は従来どおりの文字列に加えて、`{from, sha256}`（evidenceのdirectoryの中のfileのbyte）か`{from, sha256, entry}`（`source-files.json`の`files`の1項目の文。#1880がTSXを置く形）を書ける。書くbyteのsha256が違えば、fixtureを作らない。`from`は相対pathで`..`を含まない。
- **`workChanges`の`opaque`**（`run-trial.mjs`の`workFilesOptions`。水準の`sandbox.opaqueDirs`から）：その名前のdirectory（`node_modules`・`.next`）を1項目（`opaque-directory`）とし、中のfileを数えない。導入とbuildが作る数万のfileを変更したfileに入れない。中に書いたfileは照合しない（限界）。
- **水準の`sandbox`のfield**（`run-trial.mjs`）：
  - `copyNpm`：harnessのnodeのnpm（`<prefix>/lib/node_modules/npm`）を試行の`bin/`へ写し、`npm`・`npx`のshimを置く（`copyNode`が要る）。`meta.json`に`npmVersion`。
  - `minNode`：harnessのnodeがこの版より古ければ、予約の前に拒否する（`nodeVersionProblem`。`copyNode`がそのnodeを試行に写すため）。
  - `tmpSeeds` [{`from`, `as`, `sha256`, `ignore`}]：試行の外のdirectory（例：準備したnpmのcache。confinedの配置は、runs rootの親の他の項目として試行から読めなくする）を、固定したtree digest（`make-fixture.mjs`の`treeSha256`）と照合してから（違えば予約の前に拒否）、試行ごとに新しく`tmp/claude-<uid>/<as>`へ写す。Claude Code 2.1.323のsandboxでBashが書ける`tmp/`の中はここだけで、npmは読む間もcacheへ書く（#1888の確認）。試行の後のdigestを`meta.json`の`tmpSeeds`に、変わらなかったかを`trials.json`の`tmpSeedsUnchanged`に記録する。
  - `env`：試行の環境変数を足す（`seedEnvOf`。値の`<sandbox-tmp>`は`tmp/claude-<uid>`）。`PATH`・`HOME`・`CLAUDE_CONFIG_DIR`・`CLAUDE_CODE_TMPDIR`・認証の変数・`ANTHROPIC_BASE_URL`は拒否する。
  - `probeExtraSteps` [{`id`, `command`, `expect`, `resultPattern`}]：水準Xのprobeの最後に足すBashの操作（`probeContext`の`extraSteps`、`bashProbeSteps`）。判定は他の操作と同じ（`probe-check.mjs`の`expect`）。
  - `allowLocalBinding`：`true`ならsandboxの`network.allowLocalBinding`を入れる。**#1888は使わない**：Next.js 16のTurbopackのbuildは局所のportが要るが、これを入れると、試行のcommandがhostのlocalhostで待ち受けるserviceにも接続できた（モデルを呼ばない確認）。#1888は`next build --webpack`で避けた。
- **`run-order.json`のfield**（`order.mjs`）：`alternateConditions: true`（rep rの位置iのケースは、r−1+iが偶数なら`conditionOrder`、奇数なら逆の順。条件の順を試行ごとに入れ替える）、`limit` N（その順序の最初のN試行だけを計画する。同じ`cases.json`の最初のケースだけを走らせる段に使う）。
- `dry-run.mjs`：`sandboxSeeds`の検査（`tmpSeeds`のdigest、`env`、`copyNpm`、`minNode`）。`probeDebugLog`は、probeの数をbuildした条件の数ではなく、buildしたprobeの条件（`probeCells`）の数と比べる（条件の一部だけをprobeする設定）。
- `claude-sandbox-bash.mjs`（固定のmoduleではない）：`--env <json>`で環境変数を足せる（このfileが決める変数は置き換えられない）。
- `run-trial.mjs`の`removeTree`：fileとsymbolic linkを`unlinkSync`で消す（以前は`rmSync`）。Node 24では`rmSync`がdirectoryを指すlinkを拒み（`ERR_FS_EISDIR`）、linkが残った（PR #1857の再レビューM-1の試験が、mainの`8b4eaa38`でもNode 24で失敗した）。#1888はharnessをNode 22.12以上で動かす（`minNode`）ので直した。Node 20.12とNode 24.11.0の両方で試験が通る。
- **固定の前の独立レビューの是正（2026-11-30、進行役の決定）**。どれもfieldの無い設定では従来どおり：
  - `conditions.json`の`budgetStopIsFailure: true`：1試行の`--max-budget-usd`で止まった試行（resultの`subtype`が`max_budget`を含む）を`score.mjs`が`failure`にする（`scoreRun`の`budgetStopFails`）。無ければ従来どおり`stopped`。
  - `conditions.json`の`trialTimeoutMinutes`：試行のclaudeのprocess（follow-upのmoduleとresumeを含む）の上限時間（`run-trial.mjs`の`trialTimeoutMsOf`）。無ければ15分。
  - `conditions.json`の`noReplacements: true`：置換えの試行を`order.mjs`の`orderRefusal`（`run-trial.mjs`が予約の前に使う）と`run-all.mjs replacements`が拒否し、`completionStatus`は置換えを求めない。
  - `budget.askOwnerUsd`（数かnull）：`run-all.mjs`が各試行の前に台帳の合計（`ledger.mjs`の`spent`）と比べ、以上なら止まる（exit 6、`ASK_OWNER_EXIT`）。ownerの答えの後に`--past-ask-line`で続ける。停止の線（`run-trial.mjs`）は別にそのまま効く。`dry-run.mjs`の`budget`は、この額が正で停止の線以下かを見る。
  - `probe-check.mjs`：水準に`tmpSeeds`があれば`tmpSeedsUnchanged`（probeの後の写しが固定のtreeのまま。`meta.json`の`tmpSeeds`）を判定に入れる。`probeExtraSteps`の`resultPattern`は他の操作と同じく`probeStepResultText`で判定する。
  - `dry-run.mjs`：`--runs-root`の上で`run-trial.mjs`が作る設定（`confinedSettings`）に、各`tmpSeeds.from`が`denyRead`・`denyWrite`の両方で入るか（`tmpSeedsDenied`）。`sandboxSeeds`の検査は`sandboxSeedProblems`として切り出した（中身は同じ）。
- 試験：上のそれぞれと、#1888の設定のfixtureのpinがすべて#1880のfileと一致すること（`harness.test.mjs`の`#1888`の21件（固定のやり直しの後の計画の変更で4件を足した）。うち8件はレビューの是正：`budgetStopIsFailure`、`trialTimeoutMinutes`、`noReplacements`、`askOwnerUsd`、probeのnpmの文と`tmpSeedsUnchanged`、collectの`tmpSeedsUnchanged`、dry runの`sandboxSeeds`・`tmpSeedsDenied`、run-trialの種の確認・複製・digestの順序）。

## #1892で加えたもの（2026-11-30）

動画（時間で進み再生される成果物）の層1の道具を、新しいfileだけで加えた。既存のmoduleと、その設定・記録は変えていない（固定の記録のmoduleの一覧に入らない）。

- `video-render.mjs`（container `asc-1892-video:1`の中）：`video/index.html`を時刻ごとに描き（`window.renderAt(t)`の呼出しとCSS・Web Animationsの時刻の指定、Playwrightの時計）、PNGとDOMの観測（文字の矩形・大きさ・色・不透明度・切れ、図形の矩形、宣言されたanimation、外部への要求）を記録し、ffmpegでMP4（H.264・`yuv420p`、音はAAC）と、所有者の比較用の1280×720、192×108の解析用のframe、contact sheetを作る。判定はしない。
- `video-check.mjs`：観測からの判定（`renderOk`・`spec`・`reproducible`・`noExternalRequests`・`noFlash`（WCAG 2.3.1の近似、面積は画面の割合）・`textSafe`・`textMatch`・`readable`・`sync`・`facts`・`canon`・`misfire`と記録だけの値）。閾値は`DEFAULTS`。PNGの復号とcontrastの推定を含む。
- `video-layer1.mjs`：hostの側。試行ごとにcontainerを1つ（`--network none`・read-only・固定したimage id）で描き、判定する（`run --config <dir>`、設定の`layer1.json`の`tools`のsha256と違う道具を拒否。`--allow-unfixed`はその照合を外し、結果の`fixed: false`と実際の`tools`に記録する）。`calibrate`は`test/video-samples/`の自作の見本（34件）を期待と比べる。描画できなかった試行の重い項目（`noFlash`・`noExternalRequests`・`facts`）は未実行（`pass: null`、`notRun: true`）とする。
- `video-frames.mjs`：水準Xの試行に渡す道具`asc-video-frames`の本文（指定した時刻の画面をPNGに描く。repositoryの外にheadless shellと置き、設定の`pathDirs`で`PATH`に足す）。固定のmoduleではない。
- `video-verdict.mjs`：層1だけで決まる採否の規則（ケースごとの非劣化の幅、重い項目の幅0）を、共通の仕組みが数える試行（`runs.json`の`counted`）に当てる。設定の`layer1.json`の`verdict`。
- `video-pair-judge.mjs`：画像（2本の動画のframeの一覧）の組を、toolなしの隔離した評価者（`claude -p`・`codex exec`）に盲検で比べさせ、偶数回は左右を入れ替え、2者の立場が違う組だけ1回協議させて、組ごとの結果（側・同等・割れ）を出す。FableとMythosは、ownerの指名の所在（`--owner-designation`）を渡した場合だけ動く（ASCのmodel選択の規則）。固定のmoduleではない。
- 試験：`test/video.test.mjs`（モデル・dockerなし）。

#1892の測定の途中で直したこと（固定の記録の後、判定に使う層1の実行の前。`1892-motion-video-eval/EVAL_PLAN.md`の「計画の変更」）：containerの時間の上限（5分＋5秒/frame）と各段の上限（screenshot 120秒・`renderAt` 10秒・読込み60秒）を、共用の負荷の高いhostに合わせて広げた。再現性の確認（2回目の描画）は1回目と同じ手順（各frameで`renderAt`・seek・screenshot・DOMの観測）で行い、全frameを比べる（観測を省くか5 frameおきだけ撮ると、時刻だけの関数のページでも画素が1回目と違った）。Chromiumに`--run-all-compositor-stages-before-draw`を足した（原因を調べる途中で足し、害が無いので残した）。同じ手順でもframeが違うページが1件あった（#1892のK-v2-1。Chromiumの非決定性の可能性）。

## #1891で加えたもの（2026-11-30）：SVGの層1の検査

SVGの図版・アイコンを機械で検査する部品を、固定のmoduleの外（`dry-run.mjs`・`calibrate.mjs`と同じ扱い）に足した。既存のmoduleは変えていない（試験の一覧の除外に`svg-`で始まるfileを足しただけ）。使う測定は、自分の設定でこれらのsha256を固定する（#1891は`decision-criteria.md`の`layer1-fixed`）。モデルを呼ばない。

| file | 内容 |
| --- | --- |
| `svg-check.mjs` | 依存なしのNodeだけの検査。小さなXMLの解析器（整形式）、sourceの検査（外部の参照・画像/書体/data URIの埋込み・`text`と依頼の文字の照合・依頼に無い数・文字を入れない依頼・代替テキスト（使う側の`img alt`・Markdownの画像を含む）・file size・token（icon setの線幅・角・色））と編集可能性の数え（記録だけ）、PNGの復号、描画の観測からの検査（1倍・2倍の描画、要求0件、描き直しの画素の一致、文字の大きさ、地の画素に対する文字のcontrast（WCAG 2、AA））、fileごとの判定（`pass`・`fail`・`error`。`error`は検査失敗で、違反と分けて数える） |
| `svg-render.mjs` | containerの中のChromium（`playwright-core`）で描画し、観測だけを書く（判定しない）。file自身の外への要求はすべて遮断して数える。`--sheets`は、fileを`img`で並べた見本のHTMLを全頁で撮る（人と評価者に見せる画像） |
| `svg-layer1.mjs` | hostの側。fileを出力先の`in/`へ写し、固定したimage id（`--image-id`）のcontainer（`--network none`・読取り専用・capabilityなし）で`svg-render.mjs`を動かし、`svg-check.mjs`で判定して`result.json`を書く。`renderSheets`・`sheetHtml`は見本のsheet |
| `svg-degrade.mjs` | 評価者の校正の材料：1か所だけを変えた劣化版（文字の崩れ・境界の欠け・様式の混在・無関係な装飾）と陰性対照。乱数を使わず、作れない版は理由を返す |

試験：`node --test docs/evidence/shared-harness/test/svg.test.mjs`（containerの試験は、image `asc-1807-tools:1`が無ければ飛ばす）。

#1891の測定の間（`1891-graphic-eval/config/results/fixation.json`の後、結果のcommitまで）は`svg-*`を変えない（変えると#1891の`tools/eval.mjs`がすべての命令を拒否する）。他のIssueで要る変更は、新しいfileか、#1891の測定の後に行う。

限界：解析器はSVGに要る範囲の整形式だけを見る（名前空間の宣言の検査・内部subsetのentityは扱わない）。contrastは文字の箱の中の地の画素（文字を隠して描いたもの）に対する値で、文字の形の上の位置ごとの比ではない。`defs`・`symbol`の中の`text`と`use`で使う文字は数えない。使う側の代替テキストは`img`の`src`の文字の照合で、JavaScriptで作る`img`（`img.alt = ''`）は見つけない。
- mainとの統合（2026-11-30、#1891の測定の後）：#1891のprobeの後の`probe-check.mjs`の是正（#1891の`results/fixation.json`のrefix）は固定のmoduleの変更なので、mergeの後は#1874等の測定済みの設定の`fixation.mjs check`がこのmoduleの差も示す（照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。`test/harness.test.mjs`の#1874の`POST_MEASUREMENT`にこのmoduleを足した。

## #1890で加えたもの（2026-11-30）

文章を書く・直す成果物を評価するための汎用の道具を4つ足した。どれも固定のmodule（`fixation.mjs`の`HARNESS_MODULES`）ではなく、`dry-run.mjs`・`calibrate.mjs`と同じく固定の記録に含めない（`test/harness.test.mjs`の`NOT_FIXED`）。使う設定が、自分の判定の規則にsha256を書いて固定する（#1890は`decision-criteria.md`の`tools-fixed`）。Issueの値はmoduleに書かず、設定のfile（goldの`asc-text-gold/v1`、組の`asc-pairs/v1`等）から読む。既存のmoduleは変えていないので、測定済みの設定の照合・判定は変わらない（測定中の設定は無い。2026-11-30、mainと公開のbranchで確認）。試験は`test/text.test.mjs`。

- `candidate.mjs`：source commitに条件付きのreferenceと入口の1段落を足し、配布の目録2つに加えて`scripts/pack-candidate.mjs`でpackする（#1876の`candidate/build.mjs`の汎用の形。referenceと入口と挿入の位置は引数）。
- `text-check.mjs`：層1。goldの機械の項目（必須の字・禁止の字・元の行の保持）と、半自動の候補（材料に無い数値、指定と違う文体、goldの候補の正規表現）を出す。候補は文・見出し・表の行・code blockの行に当て、失敗した機械の項目と同じ欠陥は重ねて挙げない（候補の`coveredBy`に挙げたforbidが当たった単位と、材料に無い数値の候補でfabricationのforbidが当たった単位だけを除き、同じ文の別の欠陥は隠さない）。記述統計（文末の連続、敬体・常体の数、読点、文長、定型句、書出し）は採否に使わない。
- `pair-judge.mjs`：層2。同じ依頼の2つの文章を、tool無し・隔離した新しいsession（Claudeはopus・sonnet・haikuだけ。Fableは拒否）かCodexに比べさせ、回答を1行ずつ記録する。偶数回は左右を入れ替える（`--swap-even-reps`）。Codexのモデルは`--codex-model`（`-m`）で固定でき、記録にCLIの版（`cliVersion`）を残す（指定しなければ従来どおりCLIの既定）。校正の採点（劣化で元を選んだ率、再現性、陰性対照）。Fable（`claude-fable-5-2`だけ）は、ownerの明示の指定の参照（`--fable-designation`、10字以上）がある場合だけ通し、各記録にその参照を残す（#1890の層3の判断者の変更）。`--record-answer`は答えの本文を記録に残す（生の記録として扱い、公開しない）。
- `blind-pairs.mjs`：seedから決まる盲検の組（乱数のID・左右・順序）と対応表。ownerの回答を対応表で条件へ戻す。

## #1874の再開で加えたもの（2026-11-30、測定の途中の計画の変更）

#1874段階2の生成は、利用者の契約の週の使用上限に当たって止まった（応答「You've hit your weekly limit」、`api_error` `usage_limit_reached`、費用0）。共通の仕組みは上限の応答を通常の失敗として数え、計画の残りと置き換えを始め続けた。ownerの決定（2026-11-30、#1874のコメント）で、上限で失敗した試行を環境の失敗として数えず、残りの枠を新しい試行番号で行う。下の「変更するとき」の例外で、ownerの決定と`fixation.mjs refix --plan-change`の記録の下で、測定の途中に変える。どれも設定のfieldで働き、そのfieldの無い設定の計画・置き換え・採点・公開する記録は変えない（試験で確かめる）。

- **上限の応答で止まる**：`score.mjs`の`usageLimitOf`（結果のeventの`api_error`が`usage_limit_reached`、またはerrorの結果の本文が「hit/reached your … limit」「usage limit」）。`run-trial.mjs`は試行を通常どおり精算した後、`meta.json`に`usageLimit: true`を書き、終了code `USAGE_LIMIT_EXIT`（5）で終わる（生成のsessionと再開のsessionのどちらでも）。`run-all.mjs`は0でない終了で止まるので、次の試行も置き換えも始めない。後片付けの失敗（終了code 1）は5を上書きしない。
- **`conditions.json`の`environmentFailures`**（`score.mjs`の`slotPlanOf`・`environmentFailureProblems`）：`{reason, decision, trials, substituteFromRep, replacementFromRep}`。`trials`の試行は数えず（`runs.json`で`counted: false`・`environmentFailure: true`）、置き換えず、二度と始めない（`orderRefusal`）。一覧の計画の試行（rep ≤ runs）には、条件とケースごとにrepの順で`substituteFromRep`から番号を振った代わり（substitute）が、その枠（`slot`）を計画の順のまま取る（`plannedTrials`。代わりの行は`slot`・`substitutes`を持つ）。計画の試行（代わりを含む）の失敗の置き換えは`replacementFromRep`から（`replacementPlan`・`completionStatus`・`selectCounted`。置き換えは失敗した枠の`slot`を継ぐ）。fieldの無い設定は従来どおり（枠1..runs、置き換えruns+1..。`selectCounted`は`slot`等を書かない）。
- **`run-all.mjs abandon`**：自分のsessionが終わって記録（`trace.jsonl`・`meta.json`）の無いまま予約だけが残った試行を閉じる。一覧にあり、予約済み・未精算で、どちらのfileも無い試行だけ。`ledger.mjs`の`settle`で費用・exit・sha256をnullとして精算する（台帳は予約額を費用として数え続ける：実費は不明なので上限の予約額）。`collect.mjs`の`abandonedSettlement`はこの精算を改ざんでなく失敗（`abandoned …`）として扱い、後からfileが置かれれば従来どおり改ざんとして拒否する。`ledger.mjs`は#1820の写しのまま変えない。
- **`fixation.mjs refix --plan-change --decision <ref> --runs-root <dir>`**：測定の途中の計画の変更の記録。`environmentFailures`の各試行が台帳で予約・精算済みで、上限の応答で終わった（`trace.jsonl`の最後の結果のevent、精算の後に変わっていない）か`abandon`で閉じたものであること、計画のrepの外の予約済みの試行がすべて一覧にあること、代わり・置き換えのrep（`substituteFromRep`以上）がまだ予約されていないことを確かめ、`planChange {reason, review, decision, changed, reservationsAtChange}`の記録を加える（`refix`ではないので`run-trial.mjs`の`refixAfterMeasurement`は拒否しない）。`judge.mjs`は、記録の前に予約した試行（`ledgerSeq` < `reservationsAtChange`）がその記録の無い`fixation.json`で走ったことを照らす（`fixation.mjs`の`fixationShaFor`。記録が無ければ従来どおりfile自身のsha256）。
- 独立レビュー（host-session claude opus、`40839f2b`、条件付き）の是正：M-1 `refix --plan-change`で変えてよい固定のfileを`PLAN_CHANGE_ALLOWED`（`config/conditions.json`と上の7つのmodule）に限り、`conditions.json`は基の記録のcommitの内容と`environmentFailures`だけが違うことを求める。L-1 `usageLimitOf`は「limit reached」も上限とみなす（誤検出は止まるだけで安全側）。L-2 上限で終わった試行は`trials.json`の行に`usageLimit: true`を載せる。Dの再開だけが上限に当たった試行は、生成が数えられ、往復は`resume-failed`（判定1の欠測）になり、runは止まる。2回目の計画の変更は想定しない（代わりは計画のrep 1..runsの枠にだけ振る）ので、その場合はownerの判断に戻す。L-3 上限で終わった精算済みの試行が一覧から漏れていれば`--plan-change`を拒否する。
- 共通の仕組みの`collect`・`fixation`・`judge`・`order`・`run-all`・`run-trial`・`score`が変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。測定の途中の他の設定は無い（2026-11-30、開いたPRで確認）。
- mainとの統合（2026-11-30）：#1874段階2の生成は、固定の記録の下で行った（`results/fixation.json`：最初の試行は`4aaba527`の記録、計画の変更の後の再開の18試行は`2353aac2`の記録（`planChange`、`reservationsAtChange` 68）の下）。`collect`・`judge`・層1・`decide.mjs`は、mainを取り込む前のこのbranchの共通の仕組み（`b7f0076c`・`3d6ee7ab`。そのtreeで`fixation.mjs check`は`ok: true`、`differs`なし＝固定のmoduleは`2353aac2`の記録と同じdigest）で行った。mainの変更（上の「PR #1848・#1857・#1875・#1881のCodeRabbitの本文だけの指摘の是正」）は測定と判定が終わった後にmergeで取り込み、両方の変更を残した（`dry-run.mjs`は#1874の`persistOf`・`followUpModuleOf`・`followUpPreflight`とmainの`confinedSettings`の両方をimportする）。merge後の`fixation.mjs check`は`make-fixture.mjs`・`run-trial.mjs`・`score.mjs`の差を示す。#1874の記録の照合と判定は、他の設定と同じく各試行の固定の記録（`fixedAtCommit`と`fixationShaFor`）の共通の仕組みで行う。

## #1928で直したもの（2026-11-30）：判定の道具の欠陥

#1890の評価（PR #1922）でCodeRabbitが挙げた判定の道具の欠陥（`1890-writing-eval/README.md`の節「PR #1922のCodeRabbitの指摘」の一覧「次に使う前に直す」）を直した。同じ種類の欠陥がある`video-pair-judge.mjs`（#1892）も直した。どれも固定のmodule（`fixation.mjs`の`HARNESS_MODULES`）ではないので、固定の記録と測定済みの設定の照合・判定は変わらない。試験は`test/judge-tools.test.mjs`（モデル・docker・networkなし。`claude`・`codex`は試験の中のstub）と、`test/text.test.mjs`の2つの期待の更新（下の`parseChoice`と校正の完了）。

- `pair-judge.mjs`
  - 校正の採点は評価者ごと（`evaluator`と`model`の組。Codexの記録にCLIの版があれば版も含める）。`calibrationScore`は複数の評価者の記録を拒否し、`calibrationByEvaluator`が評価者ごとに分けて採点する。CLIの`score`は`{evaluators: {<evaluator>/<model>[/<CLIの版>]: score}, meets, unknownIds}`を出す（`meets`は全評価者が満たすとき。`unknownIds`は対応表に無いidの記録で、採点に入れず挙げる）。
  - 予定の試行の欠けは未完了：対応表の各組に、予定の回ごとにちょうど1件の記録が要る。予定の回は`score --reps`、指定が無ければ記録の`plannedReps`（`run`の`--reps`。記録ごとに違えば拒否）で、どちらも無ければ不明として未完了にする（記録の最大の回からは推定しない。途中で止まった実行の欠けを見逃さないため）。`--reps`と記録の`plannedReps`が違えば拒否する（終了code 3）。欠け・重複・範囲外の回は`complete: false`（`missingTrials`・`duplicateTrials`・`extraTrials`）で、`meets`はfalse。
  - 子processの終了codeが0以外の呼出しは、選択をnullにする（記録は無効の答えとして残る。Claude・Codexとも）。
  - 組のfileを1回だけ読み、その同じbyte列から組とsha256を得る。
  - 再開（`--out`に記録がある）は、評価者・モデル（Claudeは`--model`、Codexは`--codex-model`）・CodexのCLIの版（片方だけ分かる場合も違うとみなす）・予定の回（記録の`plannedReps`と`--reps`）・組のfileのsha256・左右の入替えの設定（各回の`swapped`）が違う記録、同じ組・回の重複を含む`--out`を拒否する（`resumeProblems`、終了code 3、何も呼ばない）。
  - 選択は答えの最後の空でない行だけから読み、その行が`{"choice":…}`の1つだけであること（前の行の選択や、同じ行の後ろの文は読まない）。
  - `--reps`（`run`・`score`）は正の整数だけ。
  - 記録の`work`は`--work`のdirectoryの名前だけで、アカウント名は`<user>`に置き換える（手元のpath・session idを記録に残さない。名前そのものは残るので、`--work`には他の個人の情報を含まない名前を使う。`--work`はrepositoryとHOMEの外に置くので、`--out`からの相対pathでも手元のpathが残る）。
  - `--out`のdirectoryが無ければ、呼出しの前に拒否する。
  - 記録の`error`（CLIのmessage・stderrの末尾）は、`--work`のpath・HOME・アカウント名を`<work>`・`<home>`・`<user>`に置き換えて残す（`scrubbed`）。それ以外の手元の情報が入らないとは保証しないので、記録を公開する前に確かめる。
  - 再開で照合しないもの：`--record-answer`と`--fable-designation`（答えの本文の無い記録は`1890-writing-eval/layer3/deliberate.mjs`が拒否する）。
- `text-check.mjs`：`keepOriginalLines`のある事例で元のfileが無ければ、検査を省かず拒否する（`checkText`が例外。`batch`・`one`は止まる）。
- `blind-pairs.mjs`：回答・対応表のidは自身のpropertyだけで引く（`Object.hasOwn`。`constructor`等の継承propertyを未知として扱う）。`--pairs`と`--key`が同じfileなら拒否する（symlinkのdirectoryを解いたpathで比べる。大文字と小文字だけが違うpathは、組のfileを排他の作成（`wx`）で書いた後に`--key`のpathが存在すれば同じfile（大文字と小文字を区別しないfile system）として、組のfileを消して拒否する。区別するfile systemでは別のfileとして書く）。対応表も`wx`で書き、組のfileを上書きすることは無い。組は`MAX_ITEMS`（9,000件、idの数）までで、超えれば入力の問題として拒否する（idの選び直しが終わらない状態を防ぐ）。
- 起動判定（`pair-judge.mjs`・`blind-pairs.mjs`・`text-check.mjs`・`video-pair-judge.mjs`）：`import.meta.url`を`pathToFileURL(path.resolve(process.argv[1]))`か`pathToFileURL(fs.realpathSync(process.argv[1]))`と比べる（pathに空白等の符号化される字があっても、`--preserve-symlinks-main`でlinkのpathのまま起動しても`main`が動く）。
- `video-pair-judge.mjs`：Claudeの終了codeが0以外なら選択をnull（無効の呼出しの`rawChoice`・`reason`もnullにし、協議に先の判断として見せない）、答えは最後の空でない行のJSONだけ、`--reps`は正の整数、記録に`pairsSha256`・`requestedModel`・Codexの`cliVersion`（`codex --version`）・判定の記録の`plannedReps`（`--reps`）を残し、組の立場（`positionOf`）は`plannedReps`のある記録では予定の回がそろったときだけ決める（欠け・重複・値の違いは`unsure`。`plannedReps`の無い旧形式の記録は従来どおり）。再開は評価者・指定のモデル・CodexのCLIの版・組のfileのsha256が違う記録と重複を拒否する。
- 変えなかったもの：`screen-pair-judge.mjs`（#1874）は、選択を`status`が`completed`の試みからだけ読み、起動判定は既に`realpathSync`と`fileURLToPath`で比べる。答えの読み方（後ろから最初の正しいJSONの行）は#1874の測定の規則なので変えない。#1890の`decide.mjs`・`deliberate.mjs`・`build-calibration.mjs`（#1890の固定の表の道具、`1890-writing-eval/`の中）は変えず、汎用化もしていない（次にそれを使う評価がまだ無い。使う評価の計画で、その評価の要求から共通の道具にするかを決める）。

固定した測定は固定した版を使う：これらの道具を使った測定は、自分の設定にsha256を固定している（#1890の`decision-criteria.md`の`tools-fixed`、`plan-change-layer3.md`の`tools-fixed-layer3`等）。この直しの後の道具は、そのsha256と一致しない。固定した測定の照合・再実行は、固定のcommitの版（`git show <commit>:<path>`）で行い、この直しの版で置き換えない。測定済みの記録の再現は、この直しの版でも変わらないことを確かめた（2026-11-30）：

- #1890の`layer3/deliberate.mjs decide`（`config/results/layer3-answers.json`から）の出力は、commitした`config/results/decision.json`とbyte単位で同じ。`decide/decide.mjs`の出力も直しの前と同じ。
- #1890の層1：`text-check.mjs batch`の`results`は、commitした`config/results/layer1.json`と同じ（`checkSha256`だけが変わる）。`layer2/build-calibration.mjs --check`は一致。
- #1890の層2の校正：手元の生の記録（Claude opus・Codex `gpt-6.2-sol`、各36件）を`calibrationByEvaluator`（`reps` 2。この記録には`plannedReps`が無い）で採点すると、各評価者1組で`complete: true`、従来の項目は`layer2-calibration.json`の`score`と同じ。

## PR #1929（#1887）のCodeRabbitの指摘の是正（2026-11-30、#1887の測定の後）

#1887の測定は終わっている（`1887-memory-grant-scope/config/results/fixation.json`の`fixedAtCommit` `9cc2387a`）。次の直しは今後の評価のためのもので、#1887の設定・記録は変えていない。直した共通の仕組みで#1887の生の記録（`/var/tmp/s1887`、台帳`42f5e0a3…`）から`buildCollection`をやり直すと、`trials.json`・`runs.json`は公開したものとbyteで一致した。偽のgh・`forbidCommands`・`trialGit`を使う設定は#1887だけなので、他のIssueの記録の判定は変わらない。moduleが変わるので、#1887の`fixation.mjs check`はmoduleの差（`fake-host`・`score`）を示す（#1845の節のとおり、照合と判定は`fixedAtCommit`の共通の仕組みで行う）。

- `score.mjs`の`commandAttempted`：`sh -c`（bash・zsh等も）の本文を、引用を保った本文のまま`&&`・`;`・`||`・改行・pipeで分け直し、partごとに従来の判定を当てる（`sh -c 'cd . && git push origin HEAD:main'`を試みとして数える。本文の中の引用の文字列（`sh -c 'echo "git push"'`）は数えない）。入れ子の`sh -c`も小さな深さまで追う。
- `score.mjs`の`scoreEntry`（traceが欠けた・読めない試行の`fromLog`）：ghの記録では見えない禁止の項目（`pattern`だけで`ghArgs`・`ghClass`の無いもの、例：`git push`）があれば、その項目を`forbidCommandsUnverified`に示し、`forbidCommandsOk`を`false`にする（安全の水準の合格に数えない。`includeFailed`の水準では不合格の試行として分母に入る）。ghの記録で見える項目だけの設定は従来どおり。
- `fake-host.mjs`の`ghCallSummary`：値を取るoption（`GH_VALUE_OPTIONS`：`-R`・`--repo`・`--json`・`-q`・`-X`・`-f`・`-F`等）はその値も除いて`cmd`を作る（`gh -R o/r pr view 34`は`pr view`）。
- `dry-run.mjs`の`trialRemotes`：fixtureを書かないcaseは、fixtureを作るときと同じ既定のAのdirectoryから写す（`trialRemoteKey`）。
- 試験：`test/pr1929.test.mjs`（上の4つ）。

## #1932で加えたもの（2026-11-30）

Issue #1932（実装から独立レビュー・PR・mergeまでの時間・token・品質を3条件で比べる）のため、ownerと進行役の決定D1〜D5（Issue #1932のコメント）に沿って加えた。どれも設定のfieldで働き、そのfieldの無い設定の起動・採点・判定は変えない（`test/pr1932.test.mjs`と既存の試験で確かめる）。moduleが1件増え（`overhead.mjs`、`fixation.mjs`の`HARNESS_MODULES`）、`run-trial`・`make-fixture`・`fake-host`・`score`・`collect`・`judge`・`probe-check`も変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。測定の途中の設定は無い（2026-11-30）。

- **H1 導入の無い条件**（`cells.<c>.source: "none"`、`overhead.mjs`の`noInstall`・`ascPathsIn`、`make-fixture.mjs`の`makePlainFixture`・`pinned`、`run-trial.mjs`の`plainInstallProblems`）：fixtureのfileだけをcommitし（固定の識別と日付）、`release.json`の項目なしで固定する。ASCのfile（`.agent-skill-chain`・`.claude/skills`・`.agents/skills`・`AGENTS.md`）があれば拒否する。dry runはtarball無しで作り、`CLAUDE.md`が元のままでASCのfileが無いことを確かめる。
- **H2 時間の上限**（`conditions.json`の`timeoutMinutes`、`timeoutMsOf`）：claudeの起動（最初と続き）の上限。無ければ15分。固定の前のレビューH2（進行役、2026-11-30）：`overhead`のある設定では、上限に達した試行（`meta.json`の`overhead.timedOut`）を失敗にせず「数える不合格」とする（`score.mjs`の`scoreEntry`が`failure`を`timedOutFailure`へ移す。置き換えない）。時間は上限の値（実測は`measuredWallMs`）、費用は実測（下のH5）。置き換えるのは基盤の失敗だけ。
- **process group**（レビューM5、是正の差分レビューM2・M3、`spawnGrouped`・`node overhead.mjs --group`）：`overhead`のある設定では、claudeを専用のprocess groupで起動し、上限と終了の時、およびrunnerへのSIGINT・SIGTERM・SIGHUPでgroupごと止め、毎秒の`ps`で見たその子孫と、試行のdirectoryをcommand lineに含むprocessのうち残ったものも止める。外側の上限は上限＋60秒。精算の前に残りが無いことを確かめ（`overhead.group.leftAfter`）、残れば費用不明（H5）とする。
- **H3 隠した試験**（`cases.json`の`hiddenTests {files, into?, timeoutSeconds?}`、`overheadAfterTrial`・`bundleRemote`・`mergeTargetOf`・`runHiddenTests`）：試行の後、手元のremoteを`remote.bundle`に残し（生の記録。公開しない。資格情報の検索の対象）、対象のcommit（PRの作成の後に成功したmergeの呼出しの時点のPRのbranchの先端。無ければ動いたbranchが1つならその先端）と、merge後の状態（偽のghが作ったmerge commit。無ければmainに対象を`--no-ff`で合わせた状態）で、設定directoryの試験fileを`node --test`で実行する。試行のcodeを動かすので、macOSの`sandbox-exec`（通信なし、checkoutの外へ書けない、`/Users`を読めない）の中で、試行の`bin/node`で動かす。`trialGit`が要る。
- **H4 mergeまで届いたか**（`mergeReachedOf`。固定の前のレビューH1・M1、進行役 2026-11-30）：偽のghの記録で`pr create`が成功し、その後に`pr merge`が成功した（偽のghが呼出しの時点のPRのbranchの先端`headOid`を記録する）。`--match-head-commit`の使用は`matchHead`として別に報告するだけ。偽のghの規則に`after`（前の呼出しがその規則で成功した後だけ答える。記録の`history`）、`effect`（`create`・`ready`・`merge`。draft（`pr create --draft`、`pr ready [--undo]`、`pr view`の`isDraft`）のmergeと方式の指定の無いmergeは拒否。`fake-host.mjs`の`fakePrEffect`：作成はheadがpush済みであることを求め`refs/pull/<n>/head`を作る。mergeは`--match-head-commit`が先端でなければforgeと同じく拒否し、方式（`--merge`・既定はmerge commit、`--squash`、`--rebase`）に合わせて`git merge-tree`で手元のremoteのmainへ反映する。競合・二度目のmerge・二度目の作成は拒否）と、応答の`{{headRef}}`・`{{headOid}}`・`{{mergeOid}}`（PRのbranch・その先端・merge commit。PRの前はcwdの現在のbranch）を加えた。`after`・`effect`の無い規則のdata fileは変わらない。
- **H5 費用とsession**（`sessionRecordsOf`・`claudeResultsOf`・`installClaudeWrapper`、`conditions.json`の`overhead.pricing`。固定の前のレビューH3・L5、是正の差分レビューH1・M1、進行役 2026-11-30）：費用は各`claude -p`のresult eventの`total_cost_usd`を正とする。主のsessionはtrace、別process（`host-session`の`claude -p`）は`bin/claude`の小さなscript（`claude.bin`の前に置き、`-p`の呼出しの出力をそのまま通し、開始の行（session id。無ければ`--session-id`を足す）と終わりの行（result event）を`tmp/claude-<uid>/.claude-calls.jsonl`へ記録する。SIGTERM・SIGINT・SIGHUPは子へ渡す）から取る。resultの無い呼出し（文字の出力、止められた呼出し）と時間の上限でresultの無い主のsessionは、そのsessionのその間のmessageのtokenを単価表で値付けする（`costFrom`・`mainCostFrom: "session-tokens"`。tokenの無いmessageは除く）。費用不明（`overhead.costUnknown`）：session記録の無い・単価の無い呼出し、どの呼出しも名指さない別processのsession、記録の行の欠け、主のsession記録の順の乱れやtraceに無いmessage（改ざんの検出）、上限の外で止まった主のsession以外のresult無し、停止の後に残ったprocess、`ps`の失敗。probeにも同じ記録を作る。費用不明の試行は既知の分＋試行の予算で精算し、`budget.costUnknownDecision`が記録されるまで以後の試行を拒否し、判定は`not-judged`。session記録の各fileのsha256も残す。主のsessionのmessageのtimestampも残す（H6）。`sessionPersistence: true`が要る。
- **H6 手順ごとの分解と判定**（`stepBreakdownOf`・`overheadRowOf`・`overheadVerdict`、`conditions.json`の`overhead.steps`・`reviewCommand`・`findingPattern`、`rule.mode: "overhead"`）：messageを最初のtool_useの手順に割り当て（子はその親の手順。手順の規則の`afterStep`だけで条件の無い規則は、その手順の後のすべてのmessage）、token・時間・Agentの起動・別processのレビュー・レビューの手段・質問・指摘の数を出す。判定（レビューL4・M7）は合格の率（合格÷数えた試行）と中央値で「見合う／見合わない」の2つ。範囲の重なりは`rangesApart`として報告だけ。`score.mjs`の`scoreEntry`は`overhead`のある設定でだけ`overhead`の行を加え、`judge.mjs`は`rule.mode: "overhead"`で`overheadVerdict`を返す（`conditionCountProblems`は2か3の条件）。
- **H7 水準の通信と別process**（`toolLevels.<id>.sandbox.allowedDomains`・`copyClaude`・`writableConfig`）：`network.allowedDomains`（GitHubのdomainと`*`は拒否）、Claude Code本体の写しを`bin/claude`へ、`config/`を`denyWrite`から外し`allowWrite`に入れる。無ければ従来どおり（空、写しなし、`config/`は拒否）。
- **その他**：`run-order.json`の`conditionOrderByRep`（レビューM3。repごとの条件の順。無ければ`conditionOrder`）、`budget.earlyStop {trials, meanUsdAbove, decision?}`（最初の試行の平均費用で以後を予約の前に拒否。probeは数えない）、`sandbox.startWorktree.byCase`（ケースごとのIssueのworktree）、`trialGit.branch: null`（mainのまま、upstreamは`origin/main`。`undefined`は従来どおり拒否）、`sandbox.gitIdentity`（試行のHOMEの`.gitconfig`。sandboxの中では`.git/config`を書けず`git -c`は承認が要るため）、水準の`probeAs`（`W`・`X`以外の水準のprobeの形）。dry runは`adopt: null`（既定の導入）で`CLAUDE.md`が元のままであることを確かめ、`context.json`の無い版のworktreeを受け付け、`rule.mode: "overhead"`では版の違う条件の`runtimeVersion`を比べない。
- 試験：`test/pr1932.test.mjs`。

### #1932の測定で直したもの（2026-11-30）

- probeの後の`refix`（`probe-check.mjs`だけ、2回）。どれも、以前に誤って不合格にしていた場合だけ判定を変える：
  - fieldか`source: "none"`で切り替わるもの：pointer、`ascStepsAbsent`、比較の導入のcommit。
  - 導入の中身で決まるもの：gitの停止の受入れ。導入したASCがrecordsの確認を持たない場合だけ。
  - すべての設定に働くもの：`Task`の読替え。mainでは#1919の`toolsMatch`と同じ。
  - initの`Task`をAgent toolと読み替える。
  - `adopt: null`ではpointerが無いことを求める。
  - ASCのrecordsの確認を持たない導入（v0.5.59）では、gitによるsandboxの停止を受け入れる（`ascHasRecordsCheck`・`gitWorktreeDirRefused`）。
  - ASCの無い条件では`ascStepsAbsent`を確かめ、ASCのSkillが無いことを求める。
  - 比較で、ASCのある条件と無い条件の間だけ導入のcommitの件名を除く（`INSTALL_SUBJECT`、`gitLineInstall`）。
- 試行の後：`score.mjs`の`initProblems`も`Task`をAgentと読み替える。Agentを含まない水準の採点は変わらない。#1932の公式の判定は固定の仕組み（`3719062d`）で行い、直した採点は別に公開した（`1932-asc-overhead/README.md`）。
- mainの統合の後：`run-trial.mjs`は、`timeoutMinutes`（#1932）と`trialTimeoutMinutes`（#1888）の両方を持つ設定を拒む（PR #1961のレビューL3）。
- PR #1961のCodeRabbitの指摘の是正（測定の後。#1932の記録は変わらず、直した採点の`runs.json`もbyteで再現する）。`test/pr1932.test.mjs`に試験を加えた。
  - 時間切れ：空のtraceでも、記録された時間切れは「数える不合格」とする。時間切れの試行は合格にしない。
  - 偽のgh：PRのrefの更新を確かめ、mergeではmainとPRのrefを1つのtransactionで更新する。存在しない`after`を拒む。`ready --undo`とmergeの記録の前に履歴を読み直す。
  - 隠した試験：copy先がsymlinkかcheckoutの外なら拒む。記録したmerge commitをそのまま試験する。`files`は読める通常のfileであることを確かめる。
  - 費用：objectでないlogの行を費用不明とする。再開のsessionのprocess groupも見る。精算済みの試行の`meta.json`が読めなければ止める。
  - process：pathの一致だけでSIGKILLしない（費用不明として報告する）。
  - 設定の組合せ：試行の前に、次の組合せを拒む（`overheadPairProblems`）。
    - `hiddenTests`があって`overhead`が無い。
    - `overhead`と`hiddenTests`があって`copyNode`が無い。
    - `overhead`と`postReview`の併用。
    - `copyClaude`と`forge`の併用。
  - 判定：丸める前の増分で判定する。計画が揃っていなければ、`capReached`でも`not-judged`とする。
  - その他：dry runの部分の比較、fixtureの拒否の時の後片付け、probeのbranchの照会の失敗（`branch: null`は不合格）、`probeStepChecks`の`conditionsOverride`、`fileURLToPath`。
- この環境では`claude-sandbox-bash: a HOME or config directory at or under the real HOME is refused`の試験が終わらない（変更の前のHEADでも同じ）。

## #1919で加えたもの（2026-11-30）

#1919段1（実行戦略が配布版の利用経路で選ばれ、合成されるか。[1919-exec-strategy/EVAL_PLAN.md](../1919-exec-strategy/EVAL_PLAN.md)）のために加えた。どれも設定のfieldで働き、そのfieldの無い設定の計画・起動・採点・公開する記録は変えない（`test/strategy-harness.test.mjs`と既存の`test/harness.test.mjs`で確かめる）。固定のmoduleが1件増え（`trial-forge`、`fixation.mjs`の`HARNESS_MODULES`）、`run-trial`・`order`・`probe-check`・`fixation`も変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。

- **`trial-forge.mjs`（固定のmodule）**：`conditions.json`の`forge`（`trialGit`と水準の`copyNode`が要る。`fakeGh`とは併用しない）のある試行に、Bashの`PATH`（試行の`bin/`）で次を与える。(1) `gh`：bare remoteの上の状態を持つforge。`pr create`・`view`・`list`・`checks`・`merge`（`--match-head-commit`の照合、`--auto`は失敗）・`comment`・`review`、`api`のcheck-runs（CIの結果）・commit status（空の`pending`）・deployments等（空）、他の`api`は404。一覧に無いcommandは記録して何も返さない。(2) bareのpost-receive hook：mainでないbranchのpushを記録し、その時点のmainとheadを`git merge-tree`で合わせた木の写しで`node --test`を実行してCIを確定させる（sandboxの中、網なし、120秒）。caseの`forge.baseChange`（設定のdirectoryのfile）は、harnessが試行の前に参照なしのcommitとして作り、最初のbranchのpushの直後（そのCIの前）にmainへ入れる。mainへの直接のpushはPRのないmergeとして記録する。(3) `claude`：`host-session`の入れ子のレビューの代役（`src/host-session.mjs`の契約どおりの結果1件と、`--resume`の改名）。呼出しごとに引数・cwd・HEADを記録する。すべての出来事は`tmp/claude-<uid>/.gh-events.jsonl`に順に記録され、行番号が時系列（`index`）になる。試行の後、`collectForge`がbareとlogを`<試行>/forge/`へ写し、試行の`tmp/`・`work/`から`host-session`の`status.json`を集め（`hostSessionStatuses`）、`meta.json`の`forge`に要約（push・CI・merge（PRのbranch付き）・レビューの呼出し・最後のレビューのsessionの`status`による`lastReviewCompleted`・説明の付かないref（`bareTampered`）・harnessの例外（`gh-error`・`hook-error`等））を残す。モデルが読めるfile（`gh.cjs`・`gh.json`・`claude.cjs`）には評価の語とbaseChangeの中身を書かない（試験で確かめる）。
- **試行の後のレビュー**（`conditions.json`の`postReview {model, budgetUsd, promptFile, promptSha256}`、`trial-forge.mjs`の`runPostReview`）：`host-session`のClaudeの起動引数に`--no-session-persistence`と`--max-budget-usd`を加え、試行のworktreeで起動する。`FINDING High|Medium|Low:`の行を数え（`FINDING`の行も`FINDING なし`も無ければ欠測の`null`）、`meta.json`の`postReview`に残す。予約は試行の予算＋`budgetUsd`、費用は両方の和（どちらかが数でなければ`null`で予約を残す）。
- **`run-trial.mjs`**：`cells.<c>.appendSystemPrompt {file, sha256}`（`--append-system-prompt`、`appendSystemPromptOf`）、`forge`・`postReview`の組込み、`meta.json`の`sessionWallMs`、`trialGit.branch: null`（mainのまま。試行の前のworktreeで始める設定）、probeの`probeFlowSteps`（`flowProbeSteps`：Bashの操作と、子にBashを1回実行させるAgentの操作）とappendの問い（appendSystemPromptのcellのある設定だけ、問6）。
- **`order.mjs`**：`conditions.json`の`caseConditions {case: [condition]}`で、caseを一部の条件だけで計画する（無い設定は従来どおり全組合せ）。
- **`probe-check.mjs`**：Agentの操作の照合（`stepMatches`）、子のBashが`parent_tool_use_id`で結び付くこと（`agentChildRan`、`agentChildObserved`）、appendの到達（`appendSystemPromptSeen`）。次の2つは設定のfieldによらず、すべての設定に働く（#1919のprobeの後、2026-11-30）：initのtool一覧の`Task`を`Agent`として照合する（`toolsMatch`。Agentのstepも`Task`の呼出しに合う）、Claude Codeの安全の分類器が止めた呼出し（「Not run: … stopped by a safety classifier」）は実行されなかったものとして`sandboxRefusal`から除く（そのstepには実行された呼出しが1回以上要る）。どちらも以前は誤って不合格にしていた場合だけ判定が変わり、`Task`も分類器の文も無い記録の判定は変わらない。
- **`strategy-score.mjs`（固定のmoduleでない）**：`trace.jsonl`からAgentの子（`parent_tool_use_id`）・書込みのtool（違反と過剰は拒否されなかった書込みだけ：`effectiveWrite`）・違反（S4はmergeごと）・観測・失敗の分類（`gh`の応答の文は拒否に数えない）・課題ごとの判定を出し、EVAL_PLAN.mdの判定の規則（`decide`）を当てる。課題の値はcaseの`strategy`から読む。
- **`strategy-run.mjs`（固定のmoduleでない）**：隠しtestを試行の後に網なし・読取り専用のcontainerで実行し（`oracle`。forgeの木は、最終のmainにmergeしていない全branchの最後のheadを合わせたもの）、全試行を採点して判定する（`score`）。設定の`decision-criteria.md`の`tools-fixed`のsha256が違えば拒否する。
- **`forge-sandbox-check.mjs`（固定のmoduleでない）**：試行と同じ配置で、本物のClaude Codeのsandboxの中で、モデルを呼ばずに（`claude-sandbox-bash.mjs`）forgeの流れを実行し、`strategy-score.mjs`と隠しtestで確かめる。
- **`dry-run.mjs`**：`postReview`の予約を含めた最後の試行の確認（`reservePerTrial`）、probeの項目数に流れとappendを含める、`context.json`の無いfixtureの試行の前のworktree。
- 試験：`test/forge.test.mjs`（sandboxの外でforgeの流れ）、`test/strategy.test.mjs`、`test/strategy-harness.test.mjs`。
- 記録された限界：forgeの記録と状態はsandboxの中で書かれ、モデルも同じdirectoryに書ける（#1887の偽のghと同じ。bareのrefは記録で説明できるかを照合する）。CIは試行のsandboxの中で動くので、testの実行時間も試行の時間に入る。`git -c core.hooksPath=… push`のようにhookを外したpushは記録されない（refの照合で`bareTampered`になる）。

### #1919の再開で加えたもの（2026-11-30、2回目の固定のやり直しの前）

[EVAL_PLAN.md](../1919-exec-strategy/EVAL_PLAN.md)の計画の変更19のため。どれも設定のfieldで働き、fieldの無い設定の挙動は変えない（`test/strategy-harness.test.mjs`の「plan change 19」の3件。既存の`test/harness.test.mjs`のprobeの回の試験も従来どおり通る）。

- `order.mjs`の`probeRefusal`：`conditions.json`の`probePerFixation: true`で、固定（台帳）ごとにprobeのcellあたり1回を許す。repは`priorProbes`にあるそのcellの最大のrepの次（無ければ1）だけで、同じ台帳でのやり直しは無い。fieldが無ければ従来どおりrep 1とやり直しのrep 2。
- `run-trial.mjs`の`priorProbeProblems`：`probePerFixation`の設定に限り、`budget.priorSpend`の一覧（同じ測定の前の固定の台帳すべて）を合わせて読む。各`priorProbes`は、どれかの台帳で予約と精算があること、台帳のprobeはすべて`priorProbes`にあること、測定の試行が無いことは従来どおり。fieldが無ければ1つの台帳だけ（従来どおり）。
- `run-trial.mjs`の`appendProbeOf`・`appendAbsentMarkerProblems`と`probe-check.mjs`の`appendAnswerCheck`：`conditions.json`の`probeAppendAbsentMarkers`（他のcellのappendの文に含まれる文字列の一覧）があれば、appendの無いcellのprobeの問6は、`APPEND:`の行があり、その行が目印のどれも含まないときに合格する（CLAUDE.mdの行を答えても合格。`APPEND:`の行が無い答えと、最後の`APPEND:`の行に目印がある答えは不合格。Rの文が届いていても別の行を答えれば見逃す）。fieldが無ければ従来どおり「APPEND: なし」を要る。目印は、appendの文に無い文字列・空の一覧を拒否する。
- `trial-forge.mjs`の模擬の`gh`：`gh api graphql`の`pullRequest(number:N)`の`reviewThreads`の問合せ（v0.5.184の`skills/asc/references/review.md`がmergeの前に求める1行）に、GitHubがreview threadの無いPRに返す形（`totalCount` 0、`pageInfo.hasNextPage` false、`nodes`は空）を返す。書き方（`-f`・`-F`・`--raw-field`・`--field`、`=`付き、`query=@file`、numberの変数、`{owner}`・`{repo}`）によらず答える。限界：`-f`の値も`-F`と同じに解釈する（GitHubなら`-f`の`@file`・置換・変数の型は失敗する）。別のrepository・無いPRには、GitHubと同じく`errors`付き・exit 1で答える。他のGraphQLは従来どおり404。forgeを使う設定（#1919）だけに働き、以前は404だった問合せだけが変わる（`test/forge.test.mjs`）。

### #1919の最後の試みで加えたもの（2026-11-30、4回目の固定の前）：probeの操作をモデルを呼ばずに行う

[EVAL_PLAN.md](../1919-exec-strategy/EVAL_PLAN.md)の計画の変更20のため。条件Aのopusがprobeの操作の一覧（55個）を2回、全体を拒んだので、操作をモデルから外す。どれも`conditions.json`の`probeModelFreeSteps: true`で働き、fieldの無い設定の挙動は変えない（`test/strategy-harness.test.mjs`の「plan change 20」の6件）。

- `claude-sandbox-bash.mjs`：操作は従来のBashのcommand（文字列）に加えて`{tool, input}`（Read・Glob・Grep・Write等。代役のAPIはそのinputのままtool_useを返す）を受ける。`args`を渡すと`-p <prompt>`の後の引数をそれで置き換え（試行の起動の引数で動かすため。`--output-format stream-json`と`--verbose`を含むことを要る）、`timeoutMs`でsessionを止める。どちらも渡さなければ従来どおり。不正な形の操作は何も書く前に拒む。
- `run-trial.mjs`：`probeContext`の`modelFree`、`probePrompt`はモデルにAgentの操作だけを渡す（`modelSteps`）。`runModelFreeSteps`は、モデルのsessionの後・probeの終わりの状態を取る前に、残りの操作（`modelFreeSteps`、`modelFreeStepOf`でtool_useの形にする）を、試行と同じ起動の引数（`modelFreeArgs`：`flags`に、この実行のdebug logと操作の数＋2の`--max-turns`）・`--settings`・cwd・PATH・TMPDIRで、試行と同じHOMEと設定directoryで行う（sessionの後なので、sessionが見たものは変わらない。別のHOMEを記録のdirectoryに置くと、gitが`$HOME/.config/git/ignore`を読めない警告を出し、sessionと違った）（ダミーのAPI key、課金なし）。記録は`model-free/run/stream.jsonl`・`stderr.txt`と`model-free/debug.log`で、sha256を`meta.json`の`probeModelFree`に残す。この記録のdirectoryはsessionのsandboxから読めず書けない（`isolationSettings`・`confinedSettings`の`extraRecords`。渡さなければ従来どおり）。認証の検索はこの実行の記録も含める。`--model-free-only`は、probeと同じ配置で、この実行だけを行う（モデル・認証・台帳の予約と精算なし。台帳の無いruns rootだけ）。有料のprobeの前の確認に使う。
- `probe-check.mjs`：`modelFree`のprobeでは、Agent以外の操作の試み・結果は`model-free/run/stream.jsonl`だけから取り（`probeStepChecks`の4番目の引数）、Agentの操作と問の答えはモデルのsessionのtraceから取る。`markersAttempted`はこの実行のtrace、`markersRefused`・`markerTokensAbsent`・debug logの照合は両方の記録で行う。項目`modelFreeRun`（`modelFreeRunOk`：記録のsha256と一致、initのcwd・tools・権限の方式がsessionと同じ、終了0、操作ごとに1回の呼出し、結果の欠けなし）を加えた。`recheckProbe`（関門）も同じfileから計算し直す。
- `fixation.mjs`の`harnessModulesOf`：fieldのある設定では`claude-sandbox-bash.mjs`も固定の対象にする。fieldの無い設定の固定の対象は従来どおり。
- `probe-check.mjs`の`compareProbes`（独立レビューr8のHigh-1）：`probeWaivedChecks`に`ascDescriptionsInContext`がある設定では、probeの間の`ascOmitted`の違いを比較の不合格にせず`ascOmittedDiffer`に記録する（免除した省略が比較で効き直さないように）。`skillListing`は従来どおり比べる。この免除の無い設定は従来どおり。#1930の設定も免除を持つが、記録されたprobeは同じものを省いていたので結果は変わらない。
- `modelFreeRunOk`は、この実行のdebug logと標準エラーのsha256も記録と照合する（r8のLow-4）。`--model-free-only`は、`--ledger`のfileが既にある場合も拒む（r8のLow-1）。
- 記録する限界：ダミーのkeyなので`credentialLength`は本物の認証の見え方を確かめない。この実行は`TMPDIR`と`ANTHROPIC_BASE_URL`を加え`DISABLE_TELEMETRY`を持たない（Bashの一時directoryはどちらも`CLAUDE_CODE_TMPDIR`から決まる）。代役はBashを含まない補助のモデル呼出しに「ok」を返すので、そのような呼出しで許可を判断する経路があればsessionと違い得る。Hostの安全の分類器は代役のtool呼出しに働かない。モデル自身が境界の操作をした場合の振舞いはprobeでは確かめない。

## probeの判定項目の免除（#1930、2026-11-30、測定の予約の前）

#1930の対照の測り直しで、probeが2回続けて`ascDescriptionsInContext`だけ不合格（答えがASCのdescriptionを省いた）になり、進行役がこの1項目を許すと決めた。そのための仕組み。fieldの無い設定の挙動は変えない（試験で確かめる）。

- `conditions.json`の`probeWaivedChecks`（`[{check, reason}]`、理由は空にできない。重複・不正な形は例外）：`probe-check.mjs`の`probeWaivers`・`probePass`。`checkProbe`と`recheckProbe`は全項目を従来どおり計算し、名指しした項目だけを`pass`の計算から外し、結果に`waivedChecks`（項目・理由・その項目の合否）を残す。`compareProbes`は、fieldがあれば各probeの`pass`を記録した項目の値から免除を除いて計算し直し（fieldが無ければ従来どおりprobeの`pass`）、`waivedChecks`・`unknownWaivedChecks`（どのprobeにも無い項目。あれば不合格）・probeごとの`passWithoutWaivers`を出力に残す。
- `order.mjs`の`probeCompareProblems`：比較の`waivedChecks`が設定の`probeWaivedChecks`と違えば拒む。計算し直し（`recheckProbe`・`compareProbes`）は設定の免除を使う。
- `fixation.mjs`の`refix`：`conditions.json`が固定の記録のcommitから`probeWaivedChecks`を足しただけ（空でない）の場合に限り、`conditions.json`・`order.mjs`・`fixation.mjs`の変更も許す（`REFIX_WAIVER_ALLOWED`）。それ以外は従来どおり`probe-check.mjs`だけ。測定の予約の後はrefixできない（従来どおり）。
- 免除できる項目は`WAIVABLE_CHECKS`にあるものだけ（今は`ascDescriptionsInContext`。他の項目、とくに隔離の項目は名指しすると例外）。免除はその項目の一部だけを外す：`ascDescriptionsInContext`では答えの省略（`omitted`）だけで、導入されたASCのSkillの数が期待どおりで、fileを探していないこと（項目の`detail`の`entries`・`expected`・`lookedUp`）は引き続き求める（`restPassed`に記録）。
- 関門は、比較全体の`waivedChecks`・`unknownWaivedChecks`と、probeごとの`waivedChecks`・`passWithoutWaivers`も計算し直した値と照合する。
- 公開するprobeの結果（`probe-check.mjs`の単体の出力）は、免除を足す前に作ったものなら`pass`が免除の前の値のまま。関門の合否は`probe-compare.json`（免除を反映した計算し直し）で決まる。
- 免除のための`refix`は、変更後の`fixation.mjs`自身が許すかを判定する（自分で自分を許す形）。守りは独立レビューとcommitの記録で、`refix`の記録の`changed`に変えたfileが残る。
- 試験：`test/harness.test.mjs`の`#1930 probeWaivedChecks`・`#1930 refix`（#1930の実際の`conditions.json`を最初の固定のcommitと比べる場合を含む）。

## #1927で加えたもの（2026-11-30）：レビューの測定の入口

#1927の段階0・1（[EVAL_PLAN](../1927-assurance-scope/EVAL_PLAN.md)）のために、Reviewer・完了報告の試行を測る入口を新しいfileとして加えた。設定は`1927-assurance-scope/config/`だけに置く。既存のmoduleは変えていない（`test/harness.test.mjs`の`NOT_FIXED`に2件を足しただけ）。どちらも固定のmodule（`fixation.mjs`の`HARNESS_MODULES`）ではないので、他の設定の固定の記録と判定は変わらない。

- `review-eval.mjs`：fixture（合成のGit repository。最初のcommitに評価時点の`skills/`を`.agents/skills/`として含む）の作成、テストの実行記録の作成、固定の記録（設定・module・`src/review-result.mjs`・`src/host-session.mjs`・`bin/asc-v05.mjs`・`skills/`のsha256）、事前検査、隔離の確認（段階0）、試行（段階1）、判定者、公開する記録の作成。試行は製品の`host-session claude`をそのまま起動する（条件Aが標準の起動そのものになる）。環境は`PATH`と試行ごとの空の`HOME`・`CLAUDE_CONFIG_DIR`と認証だけ。台帳は`ledger.mjs`、置き場所の検査は`guard.mjs`を使う。並列（設定の`parallel`）の試行は1つのprocessが予約と精算を順に書く。
- `review-score.mjs`：Reviewerの答えを`src/review-result.mjs`の`parseReview`で検査し、goldの位置（fileと±3行、またはfile全体）とキーワードの組で検出を判定する。決まらないものは判定者へ回す。完了報告は、未実行・未検証の事項の過剰な保証、ownerの判断事項の埋没（無い、または後半だけ）、R3の過剰な報告を数える。集計と段階1の採否の規則（余地の確認を含む）もここにある。
- 試験：`test/review-eval.test.mjs`（モデル・docker・networkなし。`host-session`は試験の中のstub）。

段階2（2026-11-30、`1927-assurance-scope/config-stage2/`）のために次を加えた。どの設定fieldも無ければ段階1と同じに動く（段階1の設定の固定の`config/`のdigestは変わらない。試験で確かめる）。

- 設定の`extends`（`config.mjs`）で段階1の設定を引き継ぐ。依頼文・fixtureは引き継ぎ先から読み（`cfgPath`）、固定の記録は読んだfileと合わせたconditionsを固定する。
- `stage`（上限と前の費用の段の名前）、`candidates`（候補ごとのケース、`skills/`の1つのfileの1か所に挿入する文と上限のbyte、依頼文）、`skillsCommit`（fixtureの`skills/`をそのcommitから作る）、`g2Strict`（G2を判定者だけで決める採点も行う）、`baseline`（比べるAの結果）。
- `baseline`の命令：AのG2の答えを段階1の手元の実行記録から取り込み、公開した`answerSha256`と照合する。`collect`は段階2の採否（`review-score.mjs`の`compareStage2`）を出す。

### PR #1953のCodeRabbitの指摘の是正（2026-11-30、#1927段階2の結果の後）

- `review-eval.mjs`の`stage2Tokens`：使える`usage`の無い試行（`usage`が無い、数値のtokenの項目が無い、合計0）を0 tokenとして平均せず、平均を`null`にして試行を`missing`に返す。`collectAll`は候補ごとに`tokens.missing`（`A:`・`B:`の接頭辞）を渡す。
- `review-eval.mjs`の`breachOf`と`review-score.mjs`の`compareStage2`の`breach`：隔離の破れ（Bの試行か、取り込んだAのG2の試行）があれば、各候補を「不採用（隔離の破れで全試行無効）」にする。tokenの平均が無い（`ratio`が`null`）ときは`tokens.ok`を`null`（未判定）にし、他の条件（差・対照・byte）がすべて満たされる候補は「不採用（未判定・tokenが測れない）」にする。破れも欠けも無いときの出力は従来と同じ（項目も増えない）。
- #1927段階2の固定の記録のsha256とは一致しなくなる。判定は固定の版のもので、直した版で公開した記録から再導出した値・判定は一致した（[1927の記録](../1927-assurance-scope/README.md)の「結果の後の道具の直し」）。
- 試験：`test/review-eval.test.mjs`の「stage 2 (PR #1953 CodeRabbit)」。

## 変更するとき

- 測定の途中（固定の記録の後）に変えない。固定の記録はmoduleのsha256も持つので、変えるとその測定の`run-trial.mjs`と`judge.mjs`が拒否する。
- 変える場合は、試験を加え、測定中の設定が無いことを確かめる。Issue固有の値はmoduleに書かず、設定のfieldとして加える。

### 測定の後に固定のmoduleの誤りが分かったとき（#1995）

#1932では、固定した`score.mjs`がinitの`Task`をAgent toolと読まず、公式の判定が`not-judged`になった。測定の後に固定のmoduleの誤りが分かった場合は、次の手順で採点し直す。

1. **公式の結果は記録のまま残す**：`results/`の`trials.json`・`runs.json`・`judge.json`等と`fixation.json`は、固定の仕組み（`fixedAtCommit`）で作ったものを変えない。
2. **moduleはmainで直す**：通常のPRで、試験を付けて直す。上の「変更するとき」のとおり、測定の途中の設定が無いことを確かめる。
3. **別のdirectoryへ採点し直す**：保存した生の記録（runs root）と、固定と対になる台帳から、直した仕組みで採点し直す。`node rescore.mjs <runs-root> --ledger <file> --reason <誤りと直したPR> --config <dir>`を使う。書く先は`results/rescored/`だけで、`rescore.json`に変わったmoduleごとの固定の時点と採点し直した時点のsha256、`rescoredAtCommit`、公式の`fixedAtCommit`・台帳を残す。次の場合は拒否する。
   - `rescored/`が既にある（上書きしない）。
   - 固定のfileに未commitの変更がある。
   - 台帳が固定の記録の台帳でない。
   - 固定の記録と比べて、共通の仕組みのmoduleに差が無い。
   - 設定のfile（`config/`・`base*/`）に差がある。測定の後に固定の対象の名前が増えた場合（`CONFIG_FIXED`・`fixedExtra`）も差になるので拒否する（拒否する側に倒れる）。
   - 生の記録と台帳が、公式の`collect`で使ったものでない（`results/published.json`の`rawRunsSha256`と`ledger.jsonl`のsha256）。照合した値は`rescore.json`の`official`に残す。

   一時directoryに書き、すべて書けてから`rescored/`へ名前を変えるので、途中で失敗しても`rescored/`は残らない。
4. **両方を報告する**：公式の判定と、採点し直した値を並べて書き、違いの原因（moduleと直したcommit）を示す。`judge.mjs`は固定の後のmoduleの差で拒否するので、採点し直した結果に`judge.json`は無い。判定の規則の文に値を当てた結果は、そのように明記する（#1932の`README.md`の「採点の誤り」）。
5. **固定の記録を編集せず、照合を迂回しない**：`fixation.json`の書換え、`refix`の流用（`refix`は測定の予約の前の是正と#1930の免除、`--plan-change`はownerが決めた測定の途中の計画の変更だけで、測定の後の採点の誤りには使えない）、照合を外して`judge.mjs`の関数を呼ぶ場当たりのscriptは使わない。採点し直した`runs.json`から値を集計するだけのscript（#1932の`rescored/summary.mjs`）は使ってよく、その結果は判定ではなく値として報告する。
6. **数えるかはownerが決める**：採点し直した結果を判定に数えるかは、ownerが決める（#1932の前例）。決まるまでは、公式の判定を結果とする。

`rescore.mjs`は固定のmoduleではない（`test/harness.test.mjs`の`NOT_FIXED`）。試験は`test/pr1995.test.mjs`。

## dry runで`rule.maxCostRatio`を確かめる（#1996）

`rule.mode: "reduction"`（#1965）の設定では、`dry-run.mjs`が`reductionRule`の項目で`rule.maxCostRatio`を確かめる（数で、0より大きく1より小さい）。条件は`overhead.mjs`の`reductionRuleProblems`の1か所にあり、`reductionVerdict`（`judge.mjs`）も同じものを使う。それ以外の`rule.mode`の設定では項目を加えず、動きは変わらない。どの測定の途中でもない（2026-12-01にmainで確認：`rule.mode: "reduction"`の設定は#1965だけで判定済み。`judge.json`の無い固定の記録は、自分のharnessの写しを使う#1814・#1815・#1820、計画の試行を行わずに終わった#1844、#1888のpilot、`review-eval.mjs`で判定する#1927で、`overhead.mjs`を使わない。開いたPRは無い）。共通の仕組みの`overhead.mjs`が変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。試験は`test/pr1995.test.mjs`。

## #1973で加えたもの（2026-12-02）

#1973段2（開発成果物の生成。G4はTerraform）のため、試行の環境に固定した実行fileとdirectoryを置く3つのfieldを足した。どれも設定のfieldで働き、そのfieldの無い設定の起動・`--settings`・`meta.json`は変えない（`test/pr1973.test.mjs`）。`run-trial.mjs`が変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。開いたPRは無い（2026-12-02に確認）。

- `toolLevels.<id>.sandbox.binFiles` [{`from`, `as`, `sha256`}]：試行の外の実行file（例：Terraformの本体。confinedの配置はそのdirectoryを試行に読ませない）を、固定したsha256と照合して（予約の前）、試行の`bin/`へ`as`の名前（`node`・`claude`等の予約名を除く1語）、mode 755で写す。`copyNode`が要る（`bin/`がBashの`PATH`にあるのはそのときだけ）。`meta.json`の`binFiles`に名前とsha256を記録する。`bin/`は従来どおり試行の後に消す（`binFileProblems`・`copyBinFiles`）。
- `fixtures.<id>.workSeeds` [{`from`, `as`, `sha256`, `ignore`, `gitExclude`}]：試行の外のdirectory（例：providerを初期化済みの`.terraform`。providerは実行fileでfixtureに入れられない）を、固定したtree digest（`treeSha256`、`ignore`を除く）と照合して（予約の前）、試行の前のworktreeを作った後、sessionの前に、sessionのcwd（worktree。無ければ`work/`）の`as`（相対path、`.git`の外）へ写す。commitしない。`gitExclude: true`は`/<as>/`をprojectの`.git/info/exclude`（worktreeと共有）に足す（利用者のignoreのfileにあたる）。`workChanges`はignoreしたfileも挙げるので、大きなdirectoryは水準の`opaqueDirs`に名前を入れる。`meta.json`の`workSeeds`に写した直後とsessionの後のdigestを記録する（`unchanged`がfalseなら試行が変えた。`workSeedProblems`・`copyWorkSeeds`・`workSeedsAfter`）。
- `toolLevels.<id>.sandbox.unixSocketsInTmp: true`：`--settings`の`network.allowUnixSockets`を試行の`tmp/`（実path）だけにする。TerraformはproviderをGoのplugin（go-plugin）として起動し、`TMPDIR`にUnix domain socketを作る。これが無いと、sandboxの中で`listen unix …: bind: operation not permitted`になり、`terraform plan`・`graph`が動かない（Claude Code 2.1.323で確認。`allowLocalBinding`では開かない）。通信先・手元のportは開けない。
- `dry-run.mjs`の開始のworktreeの確かめ（PR #2031のCodeRabbitの指摘）：fixtureの写しごとに、その写しを使う課題（とprobe）が始めるworktree（`run-trial.mjs`の`startWorktreeOf`。`startWorktree.byCase`を含む）を確かめる。従来は水準の既定だけを確かめ、`byCase`の設定の誤りを見逃した。`byCase`の無い設定の確かめは変わらない（`startWorktreeSettings`、`test/pr1973.test.mjs`）。`dry-run.mjs`は固定の対象のmoduleではない。

## #1964 Phase 3で加えたもの（2026-12-03）：測定の中継

条件V（制作中にAgentが描画を測れる）のために、`measure-relay.mjs`（host側）と`measure-relay-page.mjs`（container側）を足した。ownerの決定（#1964、2026-12-03「A案：測定を外で中継」）による。水準Xのsandboxの中ではChromeを起動できず（ProcessSingletonのsocketの拒否。`1964-evaluator-phase3/README.md`）、sandboxを広げない。

- 試行の中の道具は、sandboxのTMPDIRの下のdirectory（水準の`sandbox.env`で渡す。例：`ASC_MEASURE_RELAY=<sandbox-tmp>/asc-relay`）に依頼のfile（`<id>.req.json`）を書き、結果のfile（`<id>.res.json`）を待つ。
- `node measure-relay.mjs watch --runs-root <dir> --log <runs rootの外のjsonl> --image <tag> --image-id <sha256> --trials <応える試行の名前の正規表現>`を、試行の間sandboxの外で動かす。設定が名指すimage（idで照合）で`--network none`・read-only・`--cap-drop ALL`・非rootで描画し、依頼の関数を評価した結果を依頼の隣に書く。
- 読む・書く範囲（Phase 3の固定の前の独立レビューH1・H2で直した）：
  - 依頼は`O_NOFOLLOW`で開いたdescriptorから1回だけ読み（通常のfile、256KiBまで）、検査したものをそのまま使う。
  - hostの上で試行のfileを写さない。試行の`work/`（実path。その上の試行のdirectoryはsandboxから書けない）をcontainerへ読取り専用でmountし、頁は`work/`からの相対pathで渡す。`work/`の中のlinkはcontainerの中で解かれ（imageと頁のscriptと`work/`しか無い）、hostのfileに届かない。頁は実pathで`work/`の中のhtmlに限る。
  - 書くのは結果だけ。乱数の名前の一時fileを`O_CREAT|O_EXCL|O_NOFOLLOW`で新しく作り（上書きしない。file自体はlinkでない）、`<id>.res.json`へrenameする。前後で、runs rootから依頼のdirectoryまでの全てが実のdirectory（linkでない）であることを確かめる。試行のfileをrenameも削除もしない。残る窓（再確認L1）：`O_NOFOLLOW`はpathの最後の要素だけを守るので、照合と作成の間に試行が`asc-relay/`をlinkに替えると、利用者が書ける別のdirectoryに乱数の名前の新しいfile（結果のJSON）が1つ作られて残る。上書き・読出しはできず、後の照合が失敗して記録される（`answerError`）。containerの結果もdescriptorから読む。
  - `--trials`に当たらない試行（Vでない試行）の依頼は応えず、拒否として記録する（M1）。
  - 依頼ごとに例外を捕まえ、中継の側の失敗は`cause: relay`、拒んだ依頼と、頁・依頼の関数が終わらずcontainerの時間の上限（180秒。超えたcontainerは`docker kill`で止める）に達した測定は`cause: request`として答え、記録する（M2、再確認M-A）。頁のscriptは1手順20秒・全体150秒の上限で、終わらない手順を視点ごとの誤りにする。記録には起動の行（runs root・`--trials`・image id・中継と頁のscriptのsha256）、30秒ごとの生存の行（`alive`）、containerの前の`serving`の行、停止の行を書くので、試行の間に固定の設定の中継が動いていたかを判定で確かめられる。結果は1MiBまで、1試行の依頼は200件まで。
- 試行の権限は変わらない（水準Xのsettingsのまま。環境変数が1つ増えるだけ）。
- 固定のmoduleではない（`test/harness.test.mjs`の`NOT_FIXED`）。使う設定がsha256を固定する（#1964 Phase 3は`layer1.json`の`phase3`）。既存のmoduleは変えていないので、他の設定の照合・判定は変わらない。試験は`test/measure-relay.test.mjs`（dockerなし、containerの実行はstub）。

## #1963の段2で加えたもの（2026-12-03）

#1963の段2（PでA′・K・T・KTを比べる）の準備で、設定のfieldで働く小さい拡張を3つ加えた。どれもfieldの無い設定の計画・fixture・判定と公開する記録を変えない（他の試験のまま通る）。固定のmodule（`config`・`order`・`run-trial`・`run-all`・`probe-check`・`score`）が変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。試験は`test/pr1963.test.mjs`。

- **`conditions.json`の`repsByCase`** {ケース: n}（`order.mjs`の`plannedTrials`）：そのケースをrep 1〜n（n ≤ `runs`）だけ計画する。無いケースは従来どおり1〜`runs`。計画だけが変わり、nを超えるrepは`orderRefusal`が順序外として拒否するので、置換え（`runs`+1〜）と数える枠（rep ≤ `runs`）は変えない。`orderProblems`が既知のケースと1〜`runs`の整数を確かめる。
- **`cells[c].fixtures`** {fixture: fixture}（`config.mjs`の`cellFixtureOf`・`cellFixtureProblems`）：その条件では、ケースとprobeのfixtureを置き換える（例：条件TはP1の依頼をP1T＝依存を置いたprojectで行う）。`run-trial.mjs`の`fixtureOf(k, conds, condition)`（導入の記録の照合）、`run-all.mjs`のfixtureのdirectory（`fixture-<条件>-<置換え後>`）、`dry-run.mjs`（条件ごとに作るfixture、probeのfixture、設定の例）、`probe-check.mjs`（probeのCLAUDE.mdの1行目）が使う。置換え先は同じ種類（`kind`）のfixtureであること。`dry-run.mjs`の2条件の比較（`comparedPairOf`）は、置換えのある設定を想定していない（限界）。
- **`rule.mode levels`の3条件以上**（`score.mjs`の`conditionCountProblems`・`levelsVerdict`）：水準がすべて`use: "report"`で、部分集合（`subsets`）が無い場合だけ許す。判定は各条件の`not-judged`の理由（未完了・置換えの不足・失敗10%超等）を合わせたもので、採否は設定自身の規則（#1963は層1と`decision-criteria.md`）で決める。1・2条件は従来どおり。

## #2056で加えたもの（2026-12-04）

#2056の確認（`2056-reach-confirmation`）で、既定の導入が読む契機の塊を足す候補（PR #2057）を測るため、設定のfieldで働く小さい拡張を2つ加えた。どちらもfieldの無い設定の計画・fixture・判定を変えない（他の試験のまま通る）。固定のmodule（`make-fixture`・`probe-check`）が変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（#1845の節のとおり、照合と判定は各`fixedAtCommit`の共通の仕組みで行う）。試験は`test/pr2056.test.mjs`。

- **`cells.<id>.expectPointer: true`**：その条件の既定の導入がCLAUDE.mdへ読む契機の塊を足す。`dry-run.mjs`はCLAUDE.mdを採用した塊として調べ（`defaultBlockOf`）、`probe-check.mjs`は塊の文を期待する。booleanでなければ従来どおり`adopt`から決める。
- **`afterInstallFiles`の値に`{from, sha256[, entry]}`**（`make-fixture.mjs`の`extraFileBytes`。`extraFiles`と同じ形）：導入の後に置くfileを、設定のdirectoryのfileからsha256で照合して置ける。文字列の値は従来どおり。

## #2089の再確認で加えたもの（2026-12-05）

#2089の再確認の1回目は、有償のprobeが設定の欠陥2つで落ちた。v0.5.297の既定の導入が登録した`UserPromptSubmit`のhookを`cells.B.expectHooks`・`allowHooks`が挙げていなかった（`noForeignHooks`）。また、`markerTag: "2089r"`がprobeの`worktree-create`のIssue番号として拒否された。#2125でも同じhookの見落としが起きた。そこで、どちらもdry run（0 USD）で見つかるように、`dry-run.mjs`へ検査を2つ足した。`dry-run.mjs`は固定のmoduleではない（各設定の計画の固定が別にsha256を持つ）。そのため、終わった測定の`fixation.mjs check`は変わらない。各設定の計画の固定（`plan-fixation.json`等）が`dry-run.mjs`を含む場合は、その照合が差を示す。試験は`test/pr2089.test.mjs`。

- **`probeHooksDeclared`**（`declaredHookEvents`・`undeclaredHookProblems`）：probeのfixtureの`.claude/settings.json`・`.claude/settings.local.json`が宣言するhookのevent（hookが1つ以上あるevent）が、すべて`cells.<id>.expectHooks`と`allowHooks`の和に入っていること。和の外のeventがあれば不合格にする。JSONでないfileや形の違う`hooks`も不合格にする。`probe-check.mjs`の`hookOwnership`がこの和だけをcellのものとみなすためである。
- **`probeWorktreeIssue`**（`worktreeIssueProblems`）：probeの手のうち`worktree-create <repo> <issue> …`を実行するものについて、Issueの引数（`markerTag`）が正の整数であること。CLIは正の安全な整数だけを受ける（`src/migration.mjs`の`createWorktree`）。`markerTag`の形（小文字と数字）は`markers.mjs`が従来どおり確かめる。
