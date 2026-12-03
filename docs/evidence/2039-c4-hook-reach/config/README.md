# #2039 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画と判定の規則は[../README.md](../README.md)と[decision-criteria.md](decision-criteria.md)にある。

**状態：固定（FIXATION_PENDING）。** 固定の後に計画・規則・設定を変えない。

- 条件：A＝最新のrelease `v0.5.236`、Q＝候補（C2の文＋C4改）。tarballは[release.json](release.json)がsha256で固定する（候補は2回の作成で同じsha256）。
- 事例：G3・G4・C0（当てはまる）とN1〜N3（当てはまらない）。#2028基準4と同じ。各条件3回、計36試行。順序は[run-order.json](run-order.json)。
- `rule.mode`は`report`：共通の仕組みは記録だけを作り、判定は[score/reach.mjs](score/reach.mjs)が行う。
- `adopt`は書かない：基底（#1932）の`adopt: null`を継ぐ。Qだけ`cells.Q.adopt`で`claude-md`を採る。
- runs rootは`/var/tmp/r9`（Claude Codeの一時directoryの44 byteの制限に合わせる）。台帳は`/private/var/tmp/asc-2039/ledger/ledger-2039.jsonl`（公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。担当は書かない。
- 手順（予定）：`fixation.mjs check` → `markers.mjs create <worktree>` → `run-trial.mjs /var/tmp/r9 <A|Q> probe 1 --fixture <dry>/fixture-<条件>-C0 …` → `probe-check.mjs`・`compare`・`publish` → `markers.mjs remove` → `run-all.mjs planned` → `collect.mjs`・`judge.mjs` → `score/reach.mjs /var/tmp/r9 <scorer a6944d35b> results/reach.json results/latency.json`。
