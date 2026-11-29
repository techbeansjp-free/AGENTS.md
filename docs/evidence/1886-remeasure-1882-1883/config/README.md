# #1882・#1883の直しの後の測り直し（#1886）：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。

**状態：固定の前に停止（2026-11-29）。** モデルを呼ばないdry runで、`budget`だけが不合格になった（19項目のうち18項目は合格）。上限2.5 USDの内では、15試行を最後まで始められない。Issueの完了の基準2のとおり、モデルを呼ばずに止めて値をownerへ示した。固定（`fixation.mjs init`）・probe・試行は行っていない。費用は0。

## 設定の組み方

- `conditions.json`は`extends: "../../1877-start-in-existing-worktree/config"`。土台は#1877→#1866→#1844の連なり（`config.mjs`の`baseChainOf`）。#1877の設定を写していない（Issueの禁止）。
- `cases.json`・`run-order.json`・`decision-criteria.md`は#1844のもの（#1866・#1877と同じ）。`release.json`・`README.md`・`results/`はこのdirectoryのもの。

## #1877から変える項目

| 項目 | 値 | 理由 |
| --- | --- | --- |
| `issue`・`markerTag`・`stage`・`note` | `1886` | この測定 |
| `toolLevels.X.sandbox.startWorktree.issue` | `"1886"` | 試行の前のworktreeは`.worktrees/<時刻>-1886-trial`、branch `test/1886-trial` |
| `budget` | 下の「費用」 | ownerの決定：上限2.5 USD（#1877の割当て5 USDの残り2.5271 USDの内） |
| `conditions.R.label`・`ascSkillsNote`・`cellsNote`・`probeNote`・`startWorktreeNote` | v0.5.139 | 条件Rの版 |
| `release.json` | v0.5.139 | 下の「条件R」 |

## 条件R

- v0.5.139（`gh release list`でLatest、2026-11-29）。tarball `agent-skill-chain-0.5.139.tgz`のsha256 `38087c9a…e22b`は、`SHA256SUMS`の行、releaseのassetのdigest、release notesのPackage SHA256と一致した（Source `853aa8ea`、Verified PR #1884、Tested HEAD `4e09320c`、`source-commit.txt`も`853aa8ea`）。`853aa8ea`は`ec8fcfb4`（PR #1885、#1882）を含む。
- 展開して比べると、v0.5.136（#1877のR）とは165 fileのうち`package.json`・`release-identity.json`・`src/project-context.mjs`（#1882の`changedPath`）だけが違う。v0.5.138（PR #1885を含む最初のrelease）とは`package.json`・`release-identity.json`だけが違う。配布されるSkillは#1877と同じ17件。
- dry runで作った試行の前のworktreeで、導入したCLIの`start . --path src/billing/`・`--path src/billing`・`--path docs/`はどれも成功し、`src/billing/`と`src/billing`は`money.md`を選んだ。

## 費用

- `ownerCapUsd` 5（#1877の割当て）、`priorSpend`は#1877の公開した台帳（`results/ledger.jsonl`、sha256 `697dd59c…3ed7`、2.4729166 USD）、`capUsd` 2.5（ownerの上限。残り2.5271以下）。
- `perTrialUsd` 0.3（#1877の最大0.2537 USD、R-u-bill-1-1の約1.18倍）、`safetyMarginUsd` 0.05（停止の線2.45 USD）、probeの予算0.6（#1877のまま）。
- 計画：変更0.26（#1877の最大より上）、該当しない依頼0.05、probe 0.25（#1877の0.2229より上）。合計3.52 USD。見込み（#1877の平均ほど）：2.52 USD。

## dry run（2026-11-29、v0.5.139の本物のtarball、`--runs-root /var/tmp/r1886`）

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

## ownerが決めること（案。固定の前）

1. **上限を上げて同じ条件で15試行を行う（推奨）**：計画0.22・0.05・0.25、1試行の予算0.3、余裕0.05、probe 2回まで含めると、上限3.6 USD（停止の線3.55）で最後の試行を始められる（余り0.01。probe 1回なら3.35 USDで足りる）。#1877の割当て5 USDを約1.1 USD超える。#1877と比べられる値（5依頼×各3回）が得られる。
2. **2.5 USDのまま試行を減らす**：u-bill-1・u-bill-2の各3回（6試行）だけにすると、計画1.81 USD、probe 2回でも余り0.35 USD。`money.md`の読込みと`--path`の末尾の`/`は#1877と比べられるが、`start`の実行（12→6）・rule-not-readは比べられない。`run-order.json`等の設定と判定の扱いを変える。
3. 1試行の予算を#1877の最大より下げる案は、試行が打ち切られうるので勧めない。

## 生の記録

dry runの写しは`/private/var/tmp/asc-eval-1886-dry`にある（commitしない）。
