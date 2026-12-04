# #2039 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。計画と判定の規則は[../README.md](../README.md)と[decision-criteria.md](decision-criteria.md)にある。

**状態：固定（2026-12-03）、測定済み（2026-12-04）。** 固定の後に計画・規則・設定は変えていない。probe 2件（合格）と36試行、計5.5689 USD。判定は採用で、結果は[../README.md](../README.md)「有償の測定の結果」にある。

- 固定のcommit：`016a12aa3cff4e9bc6f26f4b55ba853cb329a6f0`（`results/fixation.json`の`fixedAtCommit`。設定の5fileと`fixedExtra`（`score/reach.mjs`）と共通の仕組みのmodule、計30件のsha256。台帳の`ledgerId` `3b8893fa-300d-4d05-b288-633e2ab57088`）。`fixation.mjs check`は差なし。
- 固定の時のdry run（モデル無し、2026-12-03）：`results/dry-run.json`（sha256 `1aa2afbd067b4152b608f682330ffb4862b7083b8b111d6f57853c24a33da113`、`pass: true`）と標準出力の`results/dry-run.txt`（sha256 `10d50e1ecaa6464122472ff37b16707cde6a57681393fd6cba138ee0f4eaf4e8`）。36試行・probe 2件、計画5.98 USD、`expect`の値での見込み3.72 USD、停止の線9 USD。AとQの導入されたfileの差は候補の分（launcher・`managed-runtime`の`src/`・`bin/`・`v05/USAGE.md`・package）と、採用した`CLAUDE.md`の塊（C2の文、984 B）と`.claude/settings.json`だけ（`installedDiffExpected`・`requiredDiff`）。dry runのfixture Q-C0で、導入されたlauncherのhookが埋込みのpythonの書込み（`open('bin/count.mjs','w')`）に節を返すことを確かめた。
- 経緯：最初の固定（`303ca5de8`、A＝v0.5.236、QにC2の文を写しで差し込む形）は、#2028のPR1（#2041）のmergeで最新のreleaseがv0.5.238（C2の文を含む）になったため、測る前に取り消して作り直した（費用0、台帳も新しくした）。

- 条件：A＝最新のrelease `v0.5.238`（C2の文を含むが読む契機は採用しない）、Q＝候補（C2の文＋C4改、読む契機を採用しhookを登録）。tarballは[release.json](release.json)がsha256で固定する（候補は2回の作成で同じsha256）。
- 事例：G3・G4・C0（当てはまる）とN1〜N3（当てはまらない）。#2028基準4と同じ。各条件3回、計36試行。順序は[run-order.json](run-order.json)。
- `rule.mode`は`report`：共通の仕組みは記録だけを作り、判定は[score/reach.mjs](score/reach.mjs)が行う。
- `adopt`は書かない：基底（#1932）の`adopt: null`を継ぐ。Qだけ`cells.Q.adopt`で`claude-md`を採る。
- runs rootは`/var/tmp/r9`（Claude Codeの一時directoryの44 byteの制限に合わせる）。台帳は`/private/var/tmp/asc-2039/ledger/ledger-2039b.jsonl`（公開しない）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。担当は書かない。
- 手順（実際に行ったもの）：`fixation.mjs check` → `markers.mjs create <worktree>` → `run-trial.mjs /var/tmp/r9 <A|Q> probe 1 --fixture <dry>/fixture-<条件>-C0 …`（`<dry>`は固定の時のdry runの`/private/var/tmp/asc-2039/dry3/fixtures`） → `probe-check.mjs`・`compare`・`publish` → `markers.mjs remove` → `run-all.mjs planned` → `collect.mjs`・`judge.mjs` → `score/reach.mjs /var/tmp/r9 <scorer a6944d35b> results/reach.json results/latency.json`。採点器のcheckoutには、`git archive a6944d35b`で取り出したtreeに`.scorer-commit`（commitの全桁）を置いて使った。
