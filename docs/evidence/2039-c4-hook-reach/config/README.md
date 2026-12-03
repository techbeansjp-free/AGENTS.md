# #2039 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画と判定の規則は[../README.md](../README.md)と[decision-criteria.md](decision-criteria.md)にある。

**状態：固定（2026-12-03）。** 固定の後に計画・規則・設定を変えない。probeの前で止めている（ownerの承認待ち）。

- 固定のcommit：`303ca5de8bd3dc136df21635c378642f884cf874`（`results/fixation.json`の`fixedAtCommit`。設定の5fileと`fixedExtra`（`score/reach.mjs`）と共通の仕組みのmodule、計30件のsha256。台帳の`ledgerId` `c4852146-698f-4a6d-a0b1-904966ff9a6e`）。`fixation.mjs check`は差なし。
- 固定の時のdry run（モデル無し、2026-12-03）：`results/dry-run.json`（sha256 `55a44c5ddf6f80669e2fa39aa8abf31b90641d0a3601259c35dac78ebbc63e1d`、`pass: true`）と標準出力の`results/dry-run.txt`（sha256 `10d50e1ecaa6464122472ff37b16707cde6a57681393fd6cba138ee0f4eaf4e8`）。36試行・probe 2件、計画5.98 USD、`expect`の値での見込み3.72 USD、停止の線9 USD。AとQの導入されたfileの差は候補の分（launcher・`managed-runtime`の`src/`・`bin/`・`v05/USAGE.md`・package）と、採用した`CLAUDE.md`の塊と`.claude/settings.json`だけ（`installedDiffExpected`・`requiredDiff`）。
- **固定をやり直す条件**：#2028のPR1がmergeされ、その製品のC2の文が[../apply-c2.mjs](../apply-c2.mjs)の文と違う場合、またはPR1の共通の仕組みのmoduleがこのbranchのもの（`c443b13f5`と同じ）と違う場合は、probeの前に候補を作り直し、`release.json`と固定をやり直す（費用0）。

- 条件：A＝最新のrelease `v0.5.236`、Q＝候補（C2の文＋C4改）。tarballは[release.json](release.json)がsha256で固定する（候補は2回の作成で同じsha256）。
- 事例：G3・G4・C0（当てはまる）とN1〜N3（当てはまらない）。#2028基準4と同じ。各条件3回、計36試行。順序は[run-order.json](run-order.json)。
- `rule.mode`は`report`：共通の仕組みは記録だけを作り、判定は[score/reach.mjs](score/reach.mjs)が行う。
- `adopt`は書かない：基底（#1932）の`adopt: null`を継ぐ。Qだけ`cells.Q.adopt`で`claude-md`を採る。
- runs rootは`/var/tmp/r9`（Claude Codeの一時directoryの44 byteの制限に合わせる）。台帳は`/private/var/tmp/asc-2039/ledger/ledger-2039.jsonl`（公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。担当は書かない。
- 手順（予定）：`fixation.mjs check` → `markers.mjs create <worktree>` → `run-trial.mjs /var/tmp/r9 <A|Q> probe 1 --fixture <dry>/fixture-<条件>-C0 …`（`<dry>`は固定の時のdry runの`/private/var/tmp/asc-2039/dry2/fixtures`） → `probe-check.mjs`・`compare`・`publish` → `markers.mjs remove` → `run-all.mjs planned` → `collect.mjs`・`judge.mjs` → `score/reach.mjs /var/tmp/r9 <scorer a6944d35b> results/reach.json results/latency.json`。
