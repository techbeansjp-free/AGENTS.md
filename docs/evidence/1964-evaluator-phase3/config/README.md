# #1964 Phase 3の設定

[共通の測定の仕組み](../../shared-harness/README.md)の設定。Phase 2の設定（[../../1964-evaluator-phase2/config](../../1964-evaluator-phase2/config)）を`extends`で土台にし、写さない（fixture P1〜P4・水準X・モデル・`budgetStopIsFailure`はPhase 2のもの）。判定の規則は[decision-criteria.md](decision-criteria.md)。

**状態：固定済み（2026-12-03）。** 固定の記録のcommit：`3eb589b4a7e4333ea3f10a57710a0d59537f6498`（`fixation.mjs init`、台帳id `3904e5bc-4c5c-49e1-bb5d-62fce470218a`、46 file）。固定の直前に、v0.5.227がGitHubのLatestのままであることを確かめた（`gh release list`）。各fileの「NOT FIXED」の注記と`decision-criteria.md`の冒頭の「固定の前（案）」は固定の時点の文のまま（固定したfileなので直さない）。

| file | 内容 |
| --- | --- |
| `conditions.json` | 条件K・V（Aは無し）、Vの水準`XV`（水準X＋`ASC_MEASURE_RELAY`）、4回、予算、probe（K・V） |
| `cases.json` | Phase 2の4依頼（依頼文は同じ）。報告に`pill-check.md`の読込みと`pill-check.mjs`の実行を足した |
| `release.json` | A（v0.5.227、候補の元）、K・Vの候補のtarballのsha256 |
| `run-order.json` | 回を外側、r1→r4、K・Vを交互 |
| `layer1.json` | Phase 2の測定と規則（同じ値）＋Phase 3のfileのsha256（`phase3`） |
| `results/` | probeの承認（進行役）、固定の記録、台帳の写し、試行の要約、判定 |

## 手順（要点）

1. 候補：`node docs/evidence/1964-evaluator-phase3/candidate/build.mjs K|V 39d56dc389a00575bebcf115677a4ff55df8d70c <new-dir>`（2回作りsha256を照合）。
2. 採点の確認：`node docs/evidence/1964-evaluator-phase3/phase3.mjs calibrate --cfg docs/evidence/1964-evaluator-phase3/config --out <new-dir> --write docs/evidence/1964-evaluator-phase3/results/calibration.json`。Vの道具の確認：`ASC_MEASURE_RELAY=<runs>/<trial>/tmp/claude-<uid>/asc-relay node docs/evidence/1964-evaluator-phase3/candidate/check-tool.mjs <runs>/<trial>/work/ct --cfg docs/evidence/1964-evaluator-phase3/config`（中継を動かしておく）。
3. dry run：`node docs/evidence/shared-harness/dry-run.mjs <scratch> --tarball-K <tgz> --tarball-V <tgz> --ledger <ledger> --runs-root /var/tmp/r1964p3 --out <json> --config docs/evidence/1964-evaluator-phase3/config`。
4. 固定：`node docs/evidence/shared-harness/fixation.mjs init docs/evidence/1964-evaluator-phase3/config/results/fixation.json --ledger <ledger> --config docs/evidence/1964-evaluator-phase3/config`。
5. 試行：中継`nice node docs/evidence/shared-harness/measure-relay.mjs watch --runs-root /var/tmp/r1964p3 --log <台帳のdirectory>/relay-1964-p3.jsonl --image asc-1807-tools:1 --image-id sha256:03213dc6d4b230f35252f8077c5a5407d1d7c40cec2fb81d5e971103b750fcb8 --trials '^V-r[1-4]-'`（imageは`layer1.json`の`image`。最後の試行の精算の後、停止の行が書かれるまで止めない）を動かしたまま、probe（`markers.mjs create`→`run-trial.mjs … probe`→`probe-check.mjs`→`markers.mjs remove`）と`run-all.mjs planned`・`replacements`。
6. 採点：`collect.mjs`→`judge.mjs`→`phase3.mjs jobs --ledger <台帳> --relay-log <中継の記録>`→`measure`→`judge`（2回）。
