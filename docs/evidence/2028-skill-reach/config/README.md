# #2028 基準4 設定

開発時の検証資料であり、配布対象に含めない。共通の仕組み（`docs/evidence/shared-harness/`）にこのdirectoryを`--config`で渡す（Claude Code）。Codexは[`codex/run-codex.mjs`](codex/run-codex.mjs)が同じ事例・条件・順序で動かす。計画と判定の規則は[../README.md](../README.md)「基準4」と[decision-criteria.md](decision-criteria.md)にある。

**状態：固定（2026-12-03）。** 固定の後に計画・規則・設定を変えない。

- 固定のcommit：`028e17c542983ed46aaa49b689e0ede8be39d879`（`results/fixation.json`の`fixedAtCommit`。設定の5fileと`fixedExtra`（`score/reach.mjs`・`codex/run-codex.mjs`・`codex/plan.json`）と共通の仕組みのmodule、計32件のsha256。台帳の`ledgerId` `c5954e94-e860-45e5-9160-d519702068ee`、台帳は`/private/var/tmp/asc-2028/ledger/ledger-2028.jsonl`、runs rootは`/var/tmp/r8`。どちらも公開しない）。
- 固定の時のdry run（モデル無し、2026-12-03）：`results/dry-run.json`（sha256 `37dc43e39db6933025cd56e63d474d760abbc7207593e0782b2055ad06e2c0ee`、`pass: true`）と標準出力の`results/dry-run.txt`（sha256 `9855de9431d40be94194aab6fabf126f0a600b12cff440098c3af69670691f71`）。tarballはA＝`v0.5.227`（`07360623…e198`）、G＝K3（`fa309db8…77bb`）、T・H・P＝K0（`7f139774…49d6`）。
- 独立レビュー（host-session claude、opus、読取りだけ、2026-12-03、差分sha256 `2dea63ec…08ae`）の指摘High 3件・Medium 9件・Low 5件を、固定の前に直した。Codexの隔離（実際のCODEX_HOMEを使う）と並行するhookの重複（同じ節が2回出うる）は、直さずに記録した（../README.md「基準4」）。

- 条件：A＝最新のrelease `v0.5.227`、G＝候補K3（C3）、T・H・P＝候補K0（T：C2の読む契機を採用、H：C5のUserPromptSubmit hook、P：C4のPreToolUse hook）。tarballは[release.json](release.json)がsha256で固定する（候補は2回の作成で同じsha256）。
- 事例：G3・G4・C0（当てはまる、#1973 stage 2の依頼。追いの依頼は無い）とN1〜N3（当てはまらない、#1820の否定例）。各条件3回、計90試行（Host毎）。順序は[run-order.json](run-order.json)。
- `rule.mode`は`report`（#2028で共通の仕組みに追加）：共通の仕組みは記録だけを作り、判定は[score/reach.mjs](score/reach.mjs)が行う。
- `adopt`は書かない：基底（#1932）の`adopt: null`を継ぐ（継ぐ設定の`null`はkeyを消すため）。Tだけ`cells.T.adopt`で`claude-md`を採る。
- runs rootを`/var/tmp/r8`にしたのは、Claude Codeの一時directoryの44 byteの制限に合わせるため。
- `start`の出力（dry runのfixtureで測った）：Aは1,218〜1,228 B、Gは4,181〜4,191 B（増加2,963 B、上限3 KB以内。レビューの是正の前のK3で測った。是正は`start`の出力を変えない）。
- Codexの準備（`prepare`だけ、2026-12-03）：5試行で、Codex用の登録をworktreeでcommitしてmainへ進め、開始のworktreeを作れた。TはAGENTS.mdに読む契機の塊を置く（`agents-md`）。
- Claude Codeの試行は`results/probe-approval.json`（ownerの承認の記録）が要る。担当は書かない。
- **測定済み（2026-12-03）。** Claude Codeはprobe 5件（全部合格）と90試行（13.3439 USD）、Codexは90試行。結果と判定は[../README.md](../README.md)「基準4の結果（Claude Code）」。固定の後の読み（`start`のJSONの部分だけの量・C3の案内の切れ・C4の案内の到達）は[../after-fixation.mjs](../after-fixation.mjs)の`results/after-fixation.json`で、判定には使わない。
- 手順（実際に行ったもの）：`fixation.mjs check` → `markers.mjs create <worktree>` → `run-trial.mjs /var/tmp/r8 <A|G|T|H|P> probe 1 --fixture <dry3>/fixture-<条件>-C0 …` → `probe-check.mjs`・`compare`・`publish` → `markers.mjs remove` → `run-all.mjs planned` → `collect.mjs`・`judge.mjs` → `score/reach.mjs /var/tmp/r8 <codex-runs> <scorer a6944d35b> results/reach.json` → `../after-fixation.mjs`。fixtureはdry runの`/private/var/tmp/asc-2028/dry3/fixtures`。
