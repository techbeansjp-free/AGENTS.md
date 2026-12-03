# #1964 Phase 2の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[../../shared-harness/](../../shared-harness/)に渡す設定のdirectory。計画と経過は[../README.md](../README.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。

**状態：固定済み・測定済み（2026-12-03。probe合格、12試行すべて有効、全体の判定「次の段へ進む」、1.91 USD。結果は[../README.md](../README.md)の「Phase 2の試行の結果」。試行は計画の評価用アカウントでなく、ownerが用意した別のサブスクリプションのtokenで行った）。** 固定の記録のcommit：`21ba74c93e25fce68ca2e983ca5b8f75bd3be27c`（`fixation.mjs init`、台帳id `7cf30f9f-46dc-4cd8-8aff-bbe2be545435`、41 file。`fixation.mjs check`は`ok`）。ownerの決定（2026-12-02）を反映し、3回の独立レビュー（最後は合格）の後。`decision-criteria.md`の冒頭の「固定の前（案）」は固定の時点の文のまま（固定したfileなので直さない）。試行は当初、評価用アカウントの上限が戻る2026-12-06 11:00 JST以降の予定だったが、ownerの決定（2026-12-03）で別のサブスクリプションのtokenにより前倒しした。

## 設定の組み方

- `conditions.json`は`extends: "../../1871-ad-reference-p1/config"`（条件が1つの設定）。土台は#1871→#1886→#1877→#1866→#1844の連なりで、写していない。
- `cases.json`・`run-order.json`・`release.json`・`decision-criteria.md`・`layer1.json`・`README.md`・`results/`はこのdirectoryのもの。`layer1.json`は`fixedExtra`で固定の対象に入る。

## #1871から変える項目

| 項目 | 値 | 理由 |
| --- | --- | --- |
| `issue`・`markerTag`・`stage`・`note` | `1964` | この測定 |
| `runs` | 3 | 計画：4依頼×3回＝12試行 |
| `conditions`・`cells`・`probeCells` | `R`を消し`A`（release）を足す | A基線だけ |
| `toolLevels.X.sandbox.startWorktree` | issue `1964`、type `test`、slug `trial` | 試行の前のworktreeは`.worktrees/<時刻>-1964-trial` |
| `budget` | 上限12・12、余裕2（停止の線10）、1試行1.2、probe 0.6、`askOwnerUsd` null | ownerの決定。下の「費用」 |
| `fixtures` | `U`を消し、`P1`〜`P4`（`../fixtures/`のfileをsha256で固定） | r1〜r4の頁 |
| `probeFixture` | `P1` | probeはfixture P1で1回 |
| `rule`・`subsets` | 書いたpathの報告だけの水準、種類`design`・`nondesign` | 判定は[decision-criteria.md](decision-criteria.md)と`../phase2.mjs` |
| `fixedExtra` | `layer1.json` | 評価器・道具・imageのsha256と規則を固定する |
| `release.json` | v0.5.227 | 固定の時点のLatest |

## 費用

- 計画：design 0.6・nondesign 0.4・probe 0.35 USDで、9×0.6＋3×0.4＋0.35 = 6.95 USD。見込み：0.45・0.3・0.3で5.25 USD。
- 最後の試行の余裕（dry runの`lastTrialHeadroomUsd`）：2.25 USD。台帳が8.8 USDを超えると、次の試行は予約されない（1.2の予約で停止の線10を超えるため）。

## 置き場所（測定の時）

- runs root：`/var/tmp/r1964`。台帳：`/private/var/tmp/asc-eval-1964/ledger/ledger-1964.jsonl`（固定の後に`results/ledger.jsonl`へ写す）。tarball：`/private/var/tmp/asc-eval-1964/release/agent-skill-chain-0.5.227.tgz`。
- probeの目印fileの承認（`results/probe-approval.json`）：ownerが承認し（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1964#issuecomment-7341094845)）、進行役が記録した（commit `f2360d1e8`）。担当は書いていない。

## 測定の手順（固定・承認の後）

```sh
H=docs/evidence/shared-harness C=docs/evidence/1964-evaluator-phase2/config L=/private/var/tmp/asc-eval-1964/ledger/ledger-1964.jsonl
# probe（1回）→ probe-check.mjs → 12試行。手順と引数は共通の仕組みのREADME（run-trial.mjs probe・probe-check.mjs）のとおり
ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned /var/tmp/r1964 --fixtures <fixtures> --ledger $L --run --config $C
ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs replacements /var/tmp/r1964 --fixtures <fixtures> --ledger $L --run --config $C   # 無効の試行の置き換えだけ
node $H/collect.mjs /var/tmp/r1964 $C/results --ledger $L --config $C
node $H/judge.mjs $C/results --runs-root /var/tmp/r1964 --ledger $L --config $C          # 読込み・書込みの報告と数える試行
node docs/evidence/1964-evaluator-phase2/phase2.mjs jobs --config $C --runs-root /var/tmp/r1964 --out <scratch>/jobs.json
node docs/evidence/1964-evaluator-phase2/phase2.mjs measure --config $C --jobs <scratch>/jobs.json --out <scratch>/m1
node docs/evidence/1964-evaluator-phase2/phase2.mjs judge <scratch>/m1 --config $C --write $C/results/phase2-verdict.json   # 2回実行してsha256を照合
# 測定の原因の無効（integrity・fixtureも測れない等）があれば、全体を1回だけ測り直し、2回目で置き換える
node docs/evidence/1964-evaluator-phase2/phase2.mjs measure --config $C --jobs <scratch>/jobs.json --out <scratch>/m2
node docs/evidence/1964-evaluator-phase2/phase2.mjs judge <scratch>/m1 --remeasure <scratch>/m2 --config $C --write $C/results/phase2-verdict.json
```
