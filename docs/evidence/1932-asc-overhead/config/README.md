# #1932 設定（固定していない）

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す。

- 固定の記録：まだ無い（`results/fixation.json`無し）。固定の前に独立レビューを受ける。
- fixture P（`conditions.json`の`fixtures.P`）：依存なしのNode project。K1（Issue #12、境界の不具合）とK2（Issue #13、CSVの書出し）の両方に使う。
- 隠した試験：`hidden/k1/`・`hidden/k2/`（`conditions.json`の`fixedExtra`で固定する）。試行のsandboxからは読めない。
