# #1932 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す。

**状態：固定（2026-11-30）。** 固定の後に計画・規則・設定を変えない。

- 固定のcommit：`83de303dcffde335586f9c059e6133407f91f269`（`results/fixation.json`の`fixedAtCommit`。設定の5fileと隠した試験と共通の仕組みのmodule、計32件のsha256。台帳の`ledgerId` `10ef1d1a-bbaf-4ca9-b43f-11c0f9b4cb2b`、台帳は`/private/var/tmp/asc-eval-1932/ledger/ledger-1932.jsonl`、runs rootは`/var/tmp/r1932`。どちらも公開しない）。`run-trial.mjs`が照合する。
- 固定の時のdry run（モデル無し、2026-11-30）：`results/dry-run.json`（sha256 `0ffca87f37494f6bc64e12d65ddc06428b7652846db2b9cd041f2fdefde9e784`、22項目すべて合格、`pass: true`）と標準出力の`results/dry-run.txt`（sha256 `678bedc4b5e74d81db64d2cab6947cfe4b839efb25505f41fac4a855b20ce33d`、試行の起動の一覧）。tarballはN＝`v0.5.177`（`ecdd4ad6…a13a8`）、L＝`v0.5.59`（`4d2b0064…a8dc`）。`fixation.mjs check`は`ok: true`。
- `results/probe-approval.json`：ownerの承認（2026-11-30、Issue #1932のcomment 7276312573）を記録した。probeの後に目印のfileを消した。
- probeの後の`refix`（`probe-check.mjs`だけ）を2回記録した（`results/fixation.json`のrecords 3、最後の`fixedAtCommit` `3719062d`）。試行はこの記録の下で行った。試行の後に`docs/evidence/shared-harness/score.mjs`を直した（[../README.md](../README.md)の「採点の誤り」）。その後mainも統合したので、現在のbranchの`fixation.mjs check`は共通の仕組みのmoduleの差を示す。照合は`3719062d`の仕組みで行う。
- 結果：`results/{trials,runs,published,judge}.json`と台帳`results/ledger.jsonl`（固定の仕組み、`not-judged`）、`results/rescored/`（直した採点）、`results/probes/`。
- `conditions.json`の`note`にある「Not fixed (draft, 2026-11-30)」は、固定の前に書いた注記である。固定の後に固定したfileを変えないので、そのまま残した。
- fixture P（`conditions.json`の`fixtures.P`）：依存なしのNode project。K1（Issue #12、境界の不具合）とK2（Issue #13、CSVの書出し）の両方に使う。
- 隠した試験：`hidden/k1/`・`hidden/k2/`（`conditions.json`の`fixedExtra`で固定する）。試行のsandboxからは読めない。
