# ASCの全体の手順の時間・token・品質の評価（#1932）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

## 状態（2026-11-30）

- **固定した**（`83de303d`、[config/README.md](config/README.md)）。固定の前の独立レビュー（High 3・Medium 7・Low 5）と是正の差分レビュー（High 2・Medium 5・Low 7）の指摘を直した（[EVAL_PLAN.md](EVAL_PLAN.md)の「固定の前のレビューの是正」「是正の差分レビュー」）。
- 固定の時のdry run（モデル無し）は22項目すべて合格（`config/results/dry-run.json`、sha256付き）。共通の仕組みの試験は251件（最後の全件の実行で250件合格・1件不合格。不合格は試験の期待の文言の更新漏れで、試験fileだけを直し、そのfileの24件を再実行して合格）。
- **測定の結果は無い（未実行）。** probe（N・L・O各1回）は、目印のfileを置くことへのownerの承認の記録（`config/results/probe-approval.json`）が無いため実行していない。18試行も未実行。モデルの呼出し・有料の実行は、独立レビュー2回（host-session）以外していない。
- 条件の名前：N＝固定の時点の最新release（`v0.5.177`）、L＝v0.5.59（`9420af6e`）、O＝ASCなし。

## 固定点（2026-11-30）

| 項目 | 値 |
| --- | --- |
| origin/main | `a1971043affb8f1874750a1b4ffc8570c1bb79aa`（2026-11-30、固定の時点） |
| 最新のrelease（条件N） | `v0.5.177`（target `a1971043`、asset `agent-skill-chain-0.5.177.tgz`、`sha256:ecdd4ad6f95abb36914e556b8376bed4e2035b59080b17fa03e5d382468a13a8`） |
| 2026-11-16の版（条件L） | `9420af6ebae6510818d17c2ceaa964322b49faaf` = release `v0.5.59`（asset `agent-skill-chain-0.5.59.tgz`、`sha256:4d2b006404287f1cd1893738375c923746eae8bac4c47bd71a9a2daed2aad8dc`） |
| 共通の仕組み | `docs/evidence/shared-harness/`（固定の記録で各moduleのsha256を取る） |

条件Nは固定の時点の最新（下書きの`v0.5.173`から差し替えた）。固定の後は変えない。

## 手順（固定の後）

```text
node docs/evidence/shared-harness/dry-run.mjs <new-scratch> --tarball-N <tgz> --tarball-L <tgz> --runs-root /var/tmp/r1932 --config docs/evidence/1932-asc-overhead/config
```

その後は共通の仕組みの手順（`fixation.mjs init`、probe、`run-all.mjs`、`collect.mjs`、`judge.mjs`）に従う。

## 費用の見込み（未測定、外挿）

計画の見積り1.3 USD/試行（18試行と probe 3回で24.6 USD）、見込み0.9 USD/試行。上限30 USD、停止の線29 USD、最初の3試行の平均が1.3 USDを超えたら停止（`budget.earlyStop`）。
