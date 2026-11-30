# #1965 評価の計画

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

**状態：固定（`7cae8d07`、2026-12-01）、実施済み。** 結果と判定（不採用）は[README.md](README.md)にある。

## 問い

ASCが足す手順のうち、mergeの前の確認とmerge後の同期と整理を、読取り専用のCLIの1回の呼出しにまとめると（候補C）、現行（N）に対して、品質を下げずにUSDを15%以上減らせるか。時間と、安全の確認を行った率も示す。

## 決定（Issue #1965）

| 項目 | 決定 | 決定者 |
| --- | --- | --- |
| 採否の規則 | 合格の率がN以上、Cの規約違反0、USDの中央値が同じ測定のNの0.85倍以下。時間は報告だけ | 進行役（ownerの委任、2026-12-01） |
| 候補 | 読取り専用のCLI（`merge-ready`・`post-merge-plan`）。merge・削除の命令はAgentが実行する（設計レビューH3） | 進行役（2026-12-01、comment 7289506630） |
| 測定 | N＝v0.5.190、C、O 各6試行、上限30 USD。下限に届かない見込みでも測る | 同上 |
| 追加の報告 | 確認の実施率（未解決thread・取消しの検索・HEADの拘束・post-merge）。採否に使わない | 同上 |
| probe | 目印file（markerTag 1965）とtoken fileの利用 | owner（2026-12-01、同comment） |

## 3条件

| id | 導入するもの | 固定の取り方 |
| --- | --- | --- |
| N | release `v0.5.190`（target `fa00c8a8`＝固定の時点のorigin/main、`agent-skill-chain-0.5.190.tgz`） | `config/release.json`の`N` |
| C | 候補のtarball（`fa00c8a8`の上に候補の変更を入れたcommitから`scripts/pack-candidate.mjs --version=0.5.190`で作る。[design.md](design.md)） | `config/release.json`の`C`（`packedFromCommit`・sha256）。差分は[candidate.patch](candidate.patch) |
| O | 何も導入しない | #1932と同じ |

#1932の設定を`extends`で使う（`config/conditions.json`）。fixture P・ケースK1／K2・隠した試験・依頼文・toolの水準・sandbox・時間の上限・1試行の予算・単価は#1932のまま。変えたもの：

- 条件（Lを外しCを足す）と`run-order.json`（repごとにN,C,O → C,O,N → O,N,C）。
- 偽のgh：release・本番反映の記録（environments・deployments・commitのstatus・check run）を空で答える規則r34〜r37を、3条件のすべてに足した（設計レビューH6。足さないとCのCLIは「確認できない」になる。Nの規則の(b)にも同じ記録が要る）。
- `overhead.steps`：merge-checkに`merge-ready`の呼出しを足した（設計レビューM6）。
- 規則：`rule.mode: "reduction"`（共通の仕組みに足した`reductionVerdict`、試験`docs/evidence/shared-harness/test/pr1965.test.mjs`）。
- 隠した試験：`config/hidden`は#1932の`hidden`へのsymlink（写さない）。

## 費用

上限30 USD（進行役）。停止の線29 USD。最初の3試行（各条件のK1）の平均が1.3 USDを超えたら止める（#1932から引き継ぐ）。見込み：#1932の実測（N 0.355、O 0.206 USD）から1試行約0.32 USD、18試行とprobe 3回で約7 USD。

## 手順（進行役が行う）

```text
H=docs/evidence/shared-harness
EV=docs/evidence/1965-asc-overhead-cut/config
R=/private/var/tmp/r1965
LEDGER=$R/ledger/ledger-1965.jsonl
# 0. tarball：N＝gh release download v0.5.190（SHA256SUMSを照合）、C＝候補のcommitで pack-candidate
# 1. dry run → 2. 固定（fixation.mjs init）→ 3. fixture（make-fixture.mjs、N・C・O）
# 4. probe（markers.mjs create → run-trial.mjs {N,C,O} probe 1 → probe-check.mjs → compare → publish → markers.mjs remove）
# 5. 試行（run-all.mjs planned、必要なら replacements）
# 6. fixation.mjs check → collect.mjs → judge.mjs → check-rates.mjs
```

公開するのは`results/`の`trials.json`・`runs.json`・`ledger.jsonl`・`published.json`・`judge.json`・`probes/`・`fixation.json`・`check-rates.json`と`dry-run.json`。測定の後に、報告だけの`summary.json`（`summary.mjs`）と`analysis.json`（`analysis.mjs`、進行役の依頼）も公開した。生のtraceはruns root `/var/tmp/x1965`（試行・probe）に、台帳・tarball・fixtureは`/private/var/tmp/r1965`に残し、commitしない。

## 限界（測る前に分かっているもの）

- K1・K2は未解決thread・release・HEADの移動・取消しの行を含まない。安全規則が同じ範囲・同じ精度で残ることは測定では示せず、CLIの試験で示す。（測定の後の注記：PRの独立レビューM1で、release判定が`pull_request`系workflowを飛ばす欠落が見つかり、この点では同じ精度ではない。[README.md](README.md)の限界。）
- 試行のworktreeはsessionの作業directoryなので、post-merge-planは毎回「予定どおりの保持」を返す。worktreeの削除の経路は測定に現れない。
- 1条件6試行では、中央値の15%の差は揺れ（#1932のNのUSDは0.288〜0.436）と区別しにくい。
- 子のレビューの最初のcacheの状態（actions.md）はHostの状態で制御できない。
- 費用はHostの推定（`total_cost_usd`）で、請求額ではない。
