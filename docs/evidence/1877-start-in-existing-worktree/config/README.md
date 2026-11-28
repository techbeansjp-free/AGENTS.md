# 作成済みのworktreeでの`start`の実行（#1877）：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。

**状態：測定済み（2026-11-29）。** 条件Rはv0.5.136（PR #1879の修正を含む最初のrelease。固定の時点でLatest）。本物のtarballでdry runをやり直した（19項目すべて合格。下の「v0.5.136でのdry run」）。最初の固定は`39233b71efb03148c83353a2b8cac56efaee5548`（[results/fixation.json](results/fixation.json)、台帳`0179ee3b`、28 file）。ownerの承認は[results/probe-approval.json](results/probe-approval.json)。probeは1回目（R-probe-1）で合格し、15試行を行った（置き換え0件）。判定は`below-levels`（`money.md`の読込み4/6、`start`の実行11/12）。結果は[../README.md](../README.md)。

## 設定の組み方

- `conditions.json`は`extends: "../../1866-rule-read-worktree/config"`。#1866の設定はさらに#1844の設定を継ぐので、土台は#1866→#1844の連なりになる（`config.mjs`の`baseChainOf`。#1877で`extends`を連なりに広げた。進行役の決定、案B）。#1866の設定を写していない（Issueの禁止）。
- 読まれる値：#1844の`conditions.json`に#1866のもの、このdirectoryのものを順に重ねる。`cases.json`・`run-order.json`・`decision-criteria.md`は#1844のもの（#1866と同じ）。`release.json`・`README.md`・`results/`はこのdirectoryのもの。
- 固定（`fixation.mjs`）は、読んだとおりのfile（`config/<file>`）、#1866が自分で持つfile（`base/conditions.json`・`base/release.json`）、#1844の5file（`base2/<file>`）とharnessのmoduleを固定する。

## #1866から変える項目

依頼文・採点・水準X・fixture U・5依頼×各3回・判定の規則（#1844の`decision-criteria.md`）・試行の前のworktree（`startWorktree`の`type: test`・`slug: trial`）は#1866のまま。変えるのは次だけ。

| 項目 | 値 | 理由 |
| --- | --- | --- |
| `issue`・`markerTag`・`stage`・`note` | `1877` | この測定 |
| `toolLevels.X.sandbox.startWorktree.issue` | `"1877"` | 試行の前のworktreeは`.worktrees/<時刻>-1877-trial`、branch `test/1877-trial` |
| `budget.ownerCapUsd`・`capUsd` | 5・5 | ownerの決定（2026-11-29、Issueのコメント）：上限5 USD |
| `budget.priorSpend` | `null`（消す） | このIssueの上限は#1844・#1866の割当ての残りではなく、自分のもの。新しい台帳だけを数える |
| `budget.perTrialUsd`・`safetyMarginUsd` | 0.4・0.25（#1866は0.8・1） | 下の「費用」。#1866の値では15試行を終えられない（PR #1879のレビューM1）。停止の線は5 − 0.25 = 4.75 USD。#1844の`decision-criteria.md`（69行目）の「0.8 USD・9 USD」は、この設定の`perTrialUsd`と停止の線（4.75）に読み替える（#1866の8.42と同じ扱い） |
| `budget.expect`のtokenの見込み | `null`（消す） | #1844の見込みが残るため（PR #1879のレビューL1）。#1866はUSDだけを見込んだ |
| `budget.plan`・`expect` | 下の「費用」 | #1866の実績から |
| `conditions.R.label`・`cellsNote`・`probeNote`・`ascSkillsNote` | 直した版のrelease | Issueの完了の基準3 |

## 費用（ownerの決定：上限5 USD、probeは2回まで）

- #1866の台帳（`226d63c3…`）の実績：probe 0.2353 USD、変更の12試行は平均0.1789・最大0.2693 USD、該当しない依頼の3試行は平均0.0450 USD、合計2.5166 USD。
- 計画の単価：変更0.28（#1866の最大より上）、該当しない依頼0.06、probe 0.4。12 × 0.28 + 3 × 0.06 + 0.4 = 3.94 USD。見込み2.80 USD。
- **最後の試行を始められること**（PR #1879のレビューM1）：`run-trial.mjs`は、台帳の合計 + その試行の予算（`perTrialUsd`）が停止の線を超える試行を拒否する。#1866の値（1試行の予算0.8 USD、安全の余裕1 USDで停止の線4 USD）では、最後の試行の前の合計が3.2 USD以下でなければならず、計画では最悪3.88 USDになるので最後の2〜3試行が拒否される（`breakEvenPerTrialUsd` 0.200 < 計画の単価）。そこで次のとおりにした（上限5 USDは変えない）。
  - 1試行の予算（各試行の`--max-budget-usd`）0.4 USD：#1866の最大0.2693の約1.5倍で、共通の仕組みで公開したすべての台帳の最大の試行（0.3349、#1840）より上。probeの予算0.6 USDは#1866と同じ。
  - 安全の余裕0.25 USD：停止の線は5 − 0.25 = 4.75 USD。最後の試行が`--max-budget-usd`を超えた分を、上限5 USDの内に収める。
  - 計算：最後の試行の前の計画の合計は、最悪（いちばん安い該当しない依頼が最後）で3.94 − 0.06 = 3.88 USD。3.88 + 0.4 = 4.28 ≤ 4.75（余り0.47 USD）。1試行あたりでは、`breakEvenPerTrialUsd` = (4.75 − 0.4 − 0.4) / 14 = 0.282 ≥ 計画の単価（最後の前の14試行の平均、最悪）3.48 / 14 = 0.249。前の14試行がすべて変更の試行（0.28）でも足りる。
  - probeを2回使った場合（置き換え。計画0.4）：3.88 + 0.4 + 0.4 = 4.68 ≤ 4.75。
  - 1試行の予算を下げるので、#1866と比べて各試行の`--max-budget-usd`が変わる。#1866の試行はどれも0.27 USD以下で、0.4 USDで打ち切られた試行は無い見込みだった。測定では、どの試行も0.26 USD以下（最大0.2537、R-u-bill-1-1）で、打ち切られた試行は無かった（[../README.md](../README.md)の「費用・トークン・時間」）。
- dry runの`budget`の判定は、最後の試行を始められること（`lastTrialHeadroomUsd` ≥ 0、つまり`breakEvenPerTrialUsd` ≥ `plannedPerTrialUsd`）も確かめる（`dry-run.mjs`の`budgetProblems`。#1879で加えた）。
- probeは1回（失敗したprobeの置き換えだけ2回目）。版が変わるので#1866のprobeは使わない。
- 目印fileとtoken fileの扱いは#1843・#1844・#1846・#1866と同じ（ownerの決定、2026-11-29）。

## モデルを呼ばない確認（2026-11-29）

- 設定の読込み：`loadConditions`は上の値になり、`priorSpend`・`priorProbes`・`extends`は無い。`priorSpendProblems`・`priorProbeProblems`は問題なし、`STOP_LINE_USD`は4（M1を直す前の値。直した後は4.75）、`startWorktreeProblems`は問題なし、`releasePlaceholders`は`R (release.json R: placeholder)`（試験。v0.5.136で埋める前の確認で、今の`release.json`はv0.5.136のtag・sha256で埋めてある）。
- **dry run（確認だけで、測る条件ではない）**：releaseがまだ無かったので（v0.5.136の前）、このbranch（HEADの前の作業中の変更を含む）から`npm pack`したtarball（version 0.5.0、sha256 `efa55c93…ed61`）を、scratchの設定（この設定を`extends`し、そのtarballを仮に固定した`release.json`だけを持つ。repositoryに置かない）で`dry-run.mjs`に通した（`--runs-root /var/tmp/r1877`）。19項目すべて合格：fixture Uへの導入と17件の入口、`cases.json`の`needs`、中立のcommit、`startWorktree`（branch `test/1877-trial`、HEAD・ASC CLI・`CLAUDE.md`・`context.json`が同じ、worktreeが空）、`priorSpend`（なし）、`budget`（計画3.94・見込み2.80・停止の線4。この値はM1を直す前のもの）、`confinedLayout`、`runsRootTmpDir`、probe 43操作。このtarballでは測らない。
- **M1を直した後のdry run**（PR #1879のレビューの是正）：同じtarball（sha256 `efa55c93…ed61`。packの中身はこの是正で変わらない）と同じscratchの設定の形で、`dry-run.mjs`をやり直した。19項目すべて合格。`budget`は停止の線4.75・計画3.94・見込み2.80、`breakEvenPerTrialUsd` 0.282、`plannedPerTrialUsd` 0.249、`lastTrialHeadroomUsd` 0.47。各試行の`--max-budget-usd`は0.4（`levelFlags`）。比べるために#1866の値（`perTrialUsd` 0.8、`safetyMarginUsd` 1）を重ねたscratchの設定では、`budget`だけが不合格になった（`the last trial cannot start: break-even 0.2 per trial < the planned 0.249 (headroom -0.68 USD)`）。

## v0.5.136でのdry run（2026-11-29）

- 条件R：v0.5.136（`gh release list`でLatest、2026-11-29）。tarball `agent-skill-chain-0.5.136.tgz`のsha256 `60fa862a…4d1f`は、`SHA256SUMS`の行、releaseのassetのdigest、release notesのPackage SHA256と一致した（Source `b3ddabd2`、Verified PR #1879、Tested HEAD `c798de5e`、`source-commit.txt`も`b3ddabd2`）。v0.5.135（Source `13982c2c`、PR #1875）は修正を含まないので、v0.5.136が修正を含む最初のreleaseである。
- 配布されるASCのSkill（`skills/asc/SKILL.md`）に「作成済みworktreeで起動した場合も実装の前にそのworktreeで`start <worktree>`を実行し、返った規約参照を読む」の文がある（16行目）。v0.5.134（#1866のR、`a5245996…f0e9`）と展開して比べると、165 fileのうち違うのは`package.json`（version）・`release-identity.json`（versionと`distributionManifestSha256`）・`skills/asc/SKILL.md`（16行目だけ）である。配布されるSkillは同じ17件、ASC CLIも同じ。
- `dry-run.mjs`（`--runs-root /var/tmp/r1877`）：19項目すべて合格。fixture Uに17件の入口と`claude-md`の採用（`scorerSkillsMatchRelease`、`sameRuntimeVersion` 0.5.136）、`startWorktree`（branch `test/1877-trial`、HEAD・ASC CLI・`CLAUDE.md`・`context.json`が同じ、worktreeが空）、`priorSpend`（なし）、`budget`（計画3.94・見込み2.80・停止の線4.75、`breakEvenPerTrialUsd` 0.282、`plannedPerTrialUsd` 0.249、`lastTrialHeadroomUsd` 0.47）、`levelFlags`（各試行の`--max-budget-usd` 0.4、probe 0.6）、`confinedLayout`、`runsRootTmpDir`、probe 43操作。

## 手順（進行役が行う。固定から）

#1866の設定のREADMEの「手順」と同じで、値だけが違う：`EV=docs/evidence/1877-start-in-existing-worktree/config`、`ROOT=/private/var/tmp/asc-eval-1877`、`RUNS=/var/tmp/r1877`、`LEDGER=$ROOT/ledger/ledger-1877.jsonl`、`TGZ=<scratch>/rel136/agent-skill-chain-0.5.136.tgz`（sha256 `60fa862ae1634f3258383e744aa6f6ef1a275c6b5c36d62d71baa93514614d1f`）。目印fileは`markers.mjs create|remove <repo-root>`（この測定ではこのworktree）で作って消す。token fileは中身を表示せず、`CLAUDE_CODE_OAUTH_TOKEN`としてenvで渡すだけである。生の記録（`$RUNS`、`$ROOT`）はcommitしない。

## 限界

- 引用符の中の`|`（#1877の測定で見つけた）：`score.mjs`の`bashScan`は、`grep -rniE "a|b" src/users`の引用符の中の`|`で区切り、directoryの無い`grep -r`として起動したworktreeの全体を「読みうる」に数える（R-u-users-1の`forbidReadsOk`の偽陽性。strictは影響なし）。固定の後なので直していない（#1883で直す。ownerの決定、[../README.md](../README.md)の「ownerの決定」）。
- `jq -n`の判定（`score.mjs`の`jqReadsInput`）は、変数名・鍵名の`input`（`$input`、`.input`、`input:`）も入力を読むと数える。その形で`start`の出力を作り出した呼出しを、`start`の実行と数えうる（PR #1879の再レビューL-a。実際の試行で現れる見込みは低いので、仕組みは直さず記録する）。

## 固定までに残ること（2026-11-29に済み）

1. PR #1879の独立レビューとmerge：済み（main `b3ddabd2`）。
2. 修正を含むrelease：v0.5.136。`release.json`を#1866の形で埋め、`ascSkillsNote`をそのtarballのSkillで確かめて書いた。
3. 本物のtarballでのdry run：上の「v0.5.136でのdry run」。
4. 固定（`fixation.mjs init`、新しい台帳）、目印の承認の記録（`results/probe-approval.json`）、probe、15試行：[../README.md](../README.md)。
