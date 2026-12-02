# #2028 基準4 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。Codexは[`codex/run-codex.mjs`](codex/run-codex.mjs)が同じ事例・条件・順序で動かす。計画と判定の規則は[../README.md](../README.md)「基準4」と[decision-criteria.md](decision-criteria.md)にある。

**状態：固定の前（2026-12-03）。** 固定の記録（`results/fixation.json`）の後に計画・規則・設定を変えない。

- 条件：A＝最新のrelease `v0.5.227`、G＝候補K3（C3）、T・H・P＝候補K0（T：C2の読む契機を採用、H：C5のUserPromptSubmit hook、P：C4のPreToolUse hook）。tarballは[release.json](release.json)がsha256で固定する（候補は2回の作成で同じsha256）。
- 事例：G3・G4・C0（当てはまる、#1973 stage 2の依頼。追いの依頼は無い）とN1〜N3（当てはまらない、#1820の否定例）。各条件3回、計90試行（Host毎）。順序は[run-order.json](run-order.json)。
- `rule.mode`は`report`（#2028で共通の仕組みに追加）：共通の仕組みは記録だけを作り、判定は[score/reach.mjs](score/reach.mjs)が行う。
- `adopt`は書かない：基底（#1932）の`adopt: null`を継ぐ（継ぐ設定の`null`はkeyを消すため）。Tだけ`cells.T.adopt`で`claude-md`を採る。
- 固定の前のdry run（モデル無し、2026-12-03）：`pass: true`（21項目すべて合格）。runs rootは`/var/tmp/r8`（Claude Codeの一時directoryの44 byteの制限に合わせた）。
- `start`の出力（dry runのfixtureで測った）：Aは1,218〜1,228 B、Gは4,181〜4,191 B（増加2,963 B、上限3 KB以内）。
- Codexの準備（`prepare`だけ、2026-12-03）：5試行で、Codex用の登録をworktreeでcommitしてmainへ進め、開始のworktreeを作れた。TはAGENTS.mdに読む契機の塊を置く（`agents-md`）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。担当は書かない。
