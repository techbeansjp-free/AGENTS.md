# ASCの全体の手順の時間・token・品質の評価（#1932）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

## 状態（2026-11-30）

- **計画の決定（D1〜D5）を反映し、共通の仕組みの追加（H1〜H7）と設定（[config/](config/)）を作った。固定していない。** 固定の前に独立レビューを受ける。
- モデルの呼出し・有料の実行はしていない。測定の結果は無い（未測定）。dry run（モデル無し）は全項目合格。sandboxの中のgitと偽のghの動きは、モデル無しで確かめた（[EVAL_PLAN.md](EVAL_PLAN.md)の「モデル無しの確認」）。
- 条件の名前：N＝固定の時点の最新release、L＝v0.5.59（`9420af6e`）、O＝ASCなし（下書きの名前から変えた。EVAL_PLAN.mdの「決定」）。

## 固定点（2026-11-30の候補。固定の時に確かめ直す）

| 項目 | 値 |
| --- | --- |
| origin/main | `932e25de611619f998fd95a4e6e645e9c70c1ea4`（2026-11-30） |
| 最新のrelease（条件N） | `v0.5.173`（target `932e25de`、asset `agent-skill-chain-0.5.173.tgz`、`sha256:be9d9040776b1353c6e27fcf377e8dbb7c740bd18f00c78372dcbf9ccd0ab341`） |
| 2026-11-16の版（条件L） | `9420af6ebae6510818d17c2ceaa964322b49faaf` = release `v0.5.59`（asset `agent-skill-chain-0.5.59.tgz`、`sha256:4d2b006404287f1cd1893738375c923746eae8bac4c47bd71a9a2daed2aad8dc`） |
| 共通の仕組み | `docs/evidence/shared-harness/`（固定の記録で各moduleのsha256を取る） |

固定の前に新しいreleaseが出ていれば、条件Nはその時点の最新に差し替える（固定の後は変えない）。

## 手順（固定の後）

```text
node docs/evidence/shared-harness/dry-run.mjs <new-scratch> --tarball-N <tgz> --tarball-L <tgz> --runs-root /var/tmp/r1932 --config docs/evidence/1932-asc-overhead/config
```

その後は共通の仕組みの手順（`fixation.mjs init`、probe、`run-all.mjs`、`collect.mjs`、`judge.mjs`）に従う。

## 費用の見込み（未測定、外挿）

計画の見積り1.3 USD/試行（18試行と probe 3回で24.6 USD）、見込み0.9 USD/試行。上限30 USD、停止の線29 USD、最初の3試行の平均が1.3 USDを超えたら停止（`budget.earlyStop`）。
