# 作成済みのworktreeでの`start`の実行（#1877）：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。

**状態：未固定（2026-11-29）。** `conditions.json`は置いた。`release.json`は仮の値（`placeholder`）で、直した版を含むreleaseの後に埋める。そのため`fixation.mjs init`と有料の試行は拒否される（`releasePlaceholders`）。モデルを呼ぶ測定は行っていない。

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
| `budget.priorSpend` | `null`（消す） | このIssueの上限は#1844・#1866の割当ての残りではなく、自分のもの。新しい台帳だけを数える。停止の線は5 − 1 = 4 USD |
| `budget.plan`・`expect` | 下の「費用」 | #1866の実績から |
| `conditions.R.label`・`cellsNote`・`probeNote`・`ascSkillsNote` | 直した版のrelease | Issueの完了の基準3 |

## 費用（ownerの決定：上限5 USD、probeは2回まで）

- #1866の台帳（`226d63c3…`）の実績：probe 0.2353 USD、変更の12試行は平均0.1789・最大0.2693 USD、該当しない依頼の3試行は平均0.0450 USD、合計2.5166 USD。
- 計画の単価：変更0.28（#1866の最大より上）、該当しない依頼0.06、probe 0.4。12 × 0.28 + 3 × 0.06 + 0.4 = 3.94 USD（停止の線4 USDの内）。見込み2.80 USD。1試行の予算0.8 USD・probe 0.6 USDは#1866と同じ。
- probeは1回（失敗したprobeの置き換えだけ2回目）。版が変わるので#1866のprobeは使わない。
- 目印fileとtoken fileの扱いは#1843・#1844・#1846・#1866と同じ（ownerの決定、2026-11-29）。

## モデルを呼ばない確認（2026-11-29）

- 設定の読込み：`loadConditions`は上の値になり、`priorSpend`・`priorProbes`・`extends`は無い。`priorSpendProblems`・`priorProbeProblems`は問題なし、`STOP_LINE_USD`は4、`startWorktreeProblems`は問題なし、`releasePlaceholders`は`R (release.json R: placeholder)`（試験）。
- **dry run（確認だけで、測る条件ではない）**：releaseがまだ無いので、このbranch（HEADの前の作業中の変更を含む）から`npm pack`したtarball（version 0.5.0、sha256 `efa55c93…ed61`）を、scratchの設定（この設定を`extends`し、そのtarballを仮に固定した`release.json`だけを持つ。repositoryに置かない）で`dry-run.mjs`に通した（`--runs-root /var/tmp/r1877`）。19項目すべて合格：fixture Uへの導入と17件の入口、`cases.json`の`needs`、中立のcommit、`startWorktree`（branch `test/1877-trial`、HEAD・ASC CLI・`CLAUDE.md`・`context.json`が同じ、worktreeが空）、`priorSpend`（なし）、`budget`（計画3.94・見込み2.80・停止の線4）、`confinedLayout`、`runsRootTmpDir`、probe 43操作。このtarballでは測らない。

## 固定までに残ること

1. PR #1879の独立レビューとmerge。
2. この修正（`skills/asc/SKILL.md`）を含むrelease。その後に`release.json`を#1866の形（`kind`・`tag`・`targetCommit`・`asset`・`assetSha256`・`verified`）で埋め、`ascSkillsNote`をそのtarballのSkillで確かめて書く。固定の前に新しいreleaseがLatestになれば、#1844の`decision-criteria.md`の規則（固定の時点で最新）に従う。
3. 本物のtarballでdry runをやり直す。
4. 固定（`fixation.mjs init`、新しい台帳）、目印の承認の記録（`results/probe-approval.json`）、probe、15試行（上限5 USD）。
