# #1882・#1883の直しの後の測り直し（#1886）：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。

**状態：測定済み（2026-11-29）。** probeは1回目で合格し、15試行を行った（置き換え0件）。判定は`levels`。結果は[../README.md](../README.md)。 最初の固定は`5a5e1ad68d2a31d46326f3e67da97b27fa5fd64c`（[results/fixation.json](results/fixation.json)、台帳`7f4d2a3d`、30 file）。ownerの承認は[results/probe-approval.json](results/probe-approval.json)。固定までの経緯： 上限2.5 USDの設定ではdry runの`budget`だけが不合格になり、モデルを呼ばずに止めた（下の「最初のdry run（上限2.5 USD）」）。ownerの決定（2026-11-29、[Issueのコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1886#issuecomment-7250137570)）で上限を3.6 USDに上げ、同じ条件で15試行（1試行の予算だけ0.3。#1877は0.4）、probeは2回までとした。上限3.6 USDのdry runは19項目すべて合格した（下の「上限3.6 USDでのdry run」）。

## 設定の組み方

- `conditions.json`は`extends: "../../1877-start-in-existing-worktree/config"`。土台は#1877→#1866→#1844の連なり（`config.mjs`の`baseChainOf`）。#1877の設定を写していない（Issueの禁止）。
- `cases.json`・`run-order.json`・`decision-criteria.md`は#1844のもの（#1866・#1877と同じ）。`release.json`・`README.md`・`results/`はこのdirectoryのもの。

## #1877から変える項目

| 項目 | 値 | 理由 |
| --- | --- | --- |
| `issue`・`markerTag`・`stage`・`note` | `1886` | この測定 |
| `toolLevels.X.sandbox.startWorktree.issue` | `"1886"` | 試行の前のworktreeは`.worktrees/<時刻>-1886-trial`、branch `test/1886-trial` |
| `budget.ownerCapUsd`・`capUsd` | 6.08・3.6（#1877は5・5） | ownerの決定：上限3.6 USD（最初は2.5 USD）。上限3.6 USDは#1877の割当て5 USDを約1.07 USD超える。下の「費用」 |
| `budget.priorSpend` | #1877の公開した台帳（#1877は`null`） | 上限を#1877の割当ての続きとして表す |
| `budget.perTrialUsd` | 0.3（#1877は0.4） | 各試行の`--max-budget-usd`。0.4ではprobe 2回のとき最後の試行を始められない（余り−0.09 USD）。ownerが選んだ案に含まれる |
| `budget.safetyMarginUsd` | 0.05（#1877は0.25） | 停止の線3.55 USD |
| `budget.plan`・`expect` | 下の「費用」 | #1877の実績から |
| `conditions.R.label`・`ascSkillsNote`・`cellsNote`・`probeNote`・`startWorktreeNote` | v0.5.139 | 条件Rの版 |
| `release.json` | v0.5.139 | 下の「条件R」 |

## 条件R

- v0.5.139（`gh release list`でLatest、2026-11-29）。tarball `agent-skill-chain-0.5.139.tgz`のsha256 `38087c9a…e22b`は、`SHA256SUMS`の行、releaseのassetのdigest、release notesのPackage SHA256と一致した（Source `853aa8ea`、Verified PR #1884、Tested HEAD `4e09320c`、`source-commit.txt`も`853aa8ea`）。`853aa8ea`は`ec8fcfb4`（PR #1885、#1882）を含む。
- 展開して比べると、v0.5.136（#1877のR）とは165 fileのうち`package.json`・`release-identity.json`・`src/project-context.mjs`（#1882の`changedPath`）だけが違う。v0.5.138（PR #1885を含む最初のrelease）とは`package.json`・`release-identity.json`だけが違う。配布されるSkillは#1877と同じ17件。
- dry runで作った試行の前のworktreeで、導入したCLIの`start . --path src/billing/`・`--path src/billing`・`--path docs/`はどれも成功し、`src/billing/`と`src/billing`は`money.md`を選んだ。

## 費用

- ownerの決定（2026-11-29、Issue #1886のコメント7250137570）：上限3.6 USD、#1877と同じ条件で15試行、probeは2回まで。#1877の割当て（5 USD）を約1.07 USD超えることを承知のうえ。
- 表し方：`ownerCapUsd` 6.08（2.4729166 + 3.6 = 6.0729を0.01単位に切り上げた値。6.07ではfloor((6.07 − 2.4729166) × 100) / 100 = 3.59 < 3.6で`priorSpendProblems`が拒否する。働く上限は`capUsd` 3.6と新しい台帳の停止の線3.55）、`priorSpend`は#1877の公開した台帳（`results/ledger.jsonl`、sha256 `697dd59c…3ed7`、2.4729166 USD）、`capUsd` 3.6（floor((6.08 − 2.4729166) × 100) / 100 = 3.6以下）。
- `perTrialUsd` 0.3（#1877の最大0.2537 USD、R-u-bill-1-1の約1.18倍。#1877は0.4で約1.58倍）、`safetyMarginUsd` 0.05（停止の線3.55 USD）、probeの予算0.6（#1877のまま）。
- **#1877との条件の違い**：各試行の`--max-budget-usd`が0.4から0.3に下がる。#1877の15試行はどれも0.26 USD以下だった（0.3を超えた試行は無い）。共通の仕組みで公開した台帳の最大の試行は0.3349 USD（#1840、水準Wで別の条件）。予算で打ち切られた試行は失敗に数えず、置き換えずにそのまま採点する（`score.mjs`の`stopped`）ので、打ち切られた試行が出れば、結果のREADMEでその数と、`start`・`money.md`の数え方への影響を示す。0.3は、ownerへ示した案1（「計画0.22・0.05・0.25、1試行の予算0.3、余裕0.05、probe 2回まで含めると、上限3.6 USD」、commit `e5423594`のこのREADME）の値で、ownerはその案を選んだ（Issueのコメント7250137570、進行役からの伝達も同じ値）。
- 安全の余裕0.05は、最後の試行が`--max-budget-usd`を0.05 USDまで超えても上限3.6の内に収まる幅である。#1877の実績どおりなら最後の試行の前の合計は約2.34（probe 2回で約2.56）で停止の線から1 USD近く離れており、上限に届く見込みは低い。
- #1844の`decision-criteria.md`の金額は、この設定の値に読み替える。69行目の「0.8 USD・9 USD」は`perTrialUsd` 0.3・停止の線3.55 USD（#1866・#1877と同じ扱い）。13行目の「`ownerCapUsd`・`capUsd`は10、余裕1、停止の線9 USD」は`ownerCapUsd` 6.08・`capUsd` 3.6・余裕0.05・停止の線3.55 USD。
- 計画：変更0.22（#1877の平均0.1763より上、最大より下）、該当しない依頼0.05、probe 0.25（#1877の0.2229より上）。合計3.04 USD。見込み（#1877の平均ほど）：2.52 USD。
- 最後の試行（`dry-run.mjs`の`lastTrialPlan`）：最悪（いちばん安い種類が最後）でその前の計画は0.25 + 12 × 0.22 + 2 × 0.05 = 2.99、+ 0.3 = 3.29 ≤ 3.55（余り0.26）。probeを2回使うと3.54 ≤ 3.55（余り0.01）。#1877の実際の費用を当てはめると、最後の試行の前の合計は2.34（probe 2回なら約2.56）で、+ 0.3でも停止の線の内である。

## 最初のdry run（上限2.5 USD。2026-11-29、v0.5.139の本物のtarball、`--runs-root /var/tmp/r1886`）

上限2.5 USD（`ownerCapUsd` 5、`capUsd` 2.5、停止の線2.45）、計画は変更0.26・該当しない依頼0.05・probe 0.25（合計3.52）の設定で行った。

18項目は合格（fixture Uへの導入、`startWorktree`（branch `test/1886-trial`、HEAD・ASC CLI・`CLAUDE.md`・`context.json`が同じ、worktreeが空）、`sameRuntimeVersion`、`priorSpend`、`levelFlags`（各試行の`--max-budget-usd` 0.3、probe 0.6）、`confinedLayout`、`runsRootTmpDir`、probe 43操作等）。**`budget`は不合格**：

- `the plan 3.52 exceeds the stop line 2.45`
- `the last trial cannot start: break-even 0.136 per trial < the planned 0.23 (headroom -1.32 USD)`

計画の値を変えても、2.5 USDの内では通らない（`dry-run.mjs`の`lastTrialPlan`で計算。モデルを呼ばない）：

| 計画の単価（変更・該当しない・probe） | 1試行の予算 | 停止の線 | probe | 最後の試行の余り（USD） |
| --- | --- | --- | --- | --- |
| 0.26・0.05・0.25（この設定） | 0.3 | 2.45 | 1 | −1.32 |
| #1877の平均（0.1763・0.0447・0.2229） | 0.3 | 2.45 | 1 | −0.278 |
| #1877の平均 | 0.3 | 2.45 | 2 | −0.501 |
| #1877の平均 | 0.2537（#1877の最大そのもの） | 2.5（余裕0） | 1 | −0.182 |

- #1877の実際の費用を順に当てはめると、`run-trial.mjs`は14番目のR-u-neg-3（その前の合計2.2945 USD + 0.3 > 2.45）で拒否し、最後の2試行を始められない（1試行の予算0.2537・余裕0でも同じ）。
- 15試行とprobeの#1877の実績（2.4729 USD）が、上限2.5 USDとほぼ同じであるため。最後の試行は、その前の合計に1試行の予算を足して停止の線の内でなければ始められない。

## ownerの決定（2026-11-29）

上の値を示し、ownerが案1（上限を3.6 USDに上げ、同じ条件で15試行、probeは2回まで。案1の文は計画0.22・0.05・0.25、1試行の予算0.3（#1877は0.4）、余裕0.05を含む：commit `e5423594`のこのREADMEの55行目）を選んだ（[Issueのコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1886#issuecomment-7250137570)）。ownerのコメントの文は1試行の予算に触れない（上限3.6 USD・同じ条件・15試行・probe 2回まで・約1.07 USDの超過）。示した案は、1：上限3.6 USDで15試行（推奨）、2：2.5 USDのままu-bill-1・u-bill-2の6試行だけ、3：1試行の予算を#1877の最大より下げる（勧めない）。

## 上限3.6 USDでのdry run（2026-11-29）

同じtarball（sha256 `38087c9a…e22b`）、`--runs-root /var/tmp/r1886`で`dry-run.mjs`をやり直した。19項目すべて合格：`budget`は前の段の費用2.4729、停止の線3.55、すべての段で6.0229 ≤ 6.08、計画3.04、見込み2.52、`breakEvenPerTrialUsd` 0.214、`plannedPerTrialUsd` 0.196、`lastTrialHeadroomUsd` 0.26（probe 2回では0.01、`lastTrialPlan`で計算）。`levelFlags`（各試行の`--max-budget-usd` 0.3、probe 0.6）、`startWorktree`（branch `test/1886-trial`）、`priorSpend`、`confinedLayout`、`runsRootTmpDir`、probe 43操作も合格。

## 手順（進行役が行う。固定から）

#1866の設定のREADMEの「手順」と同じで、値だけが違う：`EV=docs/evidence/1886-remeasure-1882-1883/config`、`ROOT=/private/var/tmp/asc-eval-1886`、`RUNS=/var/tmp/r1886`、`LEDGER=$ROOT/ledger/ledger-1886.jsonl`、`TGZ=<scratch>/rel139/agent-skill-chain-0.5.139.tgz`（sha256 `38087c9a21e4562d1efbb115af8ef3b9105700882e366f6e149d84c455d7e22b`）。目印fileは`markers.mjs create|remove <repo-root>`（この測定ではこのworktree）で作って消す。token fileは中身を表示せず、`CLAUDE_CODE_OAUTH_TOKEN`としてenvで渡すだけである。生の記録（`$RUNS`、`$ROOT`）はcommitしない。

## 限界

- #1877の設定のREADMEの「限界」のうち、引用符の中の`|`は#1883で直った版（v0.5.139と同じcommitの共通の仕組み）で採点する。`jq -n`の`input`の扱い等の他の限界と、shared-harnessのREADMEの「#1883で直したもの」の記録された限界はそのまま残る。
- R-u-bill-2-2の形（読込みの後に同じ呼出しの別のcommandが失敗した呼出し）は、#1844の判定の規則のまま数えない（Issueの「依存と未決」の推奨。ownerは変えると決めていない）。

## 生の記録

dry runの写しは`/private/var/tmp/asc-eval-1886-dry`にある（commitしない）。
