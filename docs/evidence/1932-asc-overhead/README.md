# ASCの全体の手順の時間・token・品質の評価（#1932）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

## 状態（2026-11-30）

- **計画の下書きだけ。固定していない。** [EVAL_PLAN.md](EVAL_PLAN.md)は独立レビューを受けておらず、ownerが決める項目が未決。
- モデルの呼出し・有料の実行・設定のdirectory（`config/`）・fixture・共通の仕組みの変更は、まだ無い。測定の結果は無い（未測定）。
- 依存：#1887（PR #1929、branch `test/1887-memory-grant-scope`、未merge）の偽のgh・localのbare remote・試行のgitの上に足す。有料の実行は#1929のmergeと、下のH1〜H7の追加の後。

## 固定点（下書きの時点の候補。固定の時に確かめ直す）

| 項目 | 値 |
| --- | --- |
| origin/main | `08584d5c41aaeb3d73716ded09bb2c563316c2d7`（2026-11-30） |
| 最新のrelease（条件L） | `v0.5.168`（target `08584d5c41aaeb3d73716ded09bb2c563316c2d7`、asset `agent-skill-chain-0.5.168.tgz`、`sha256:80205fc33019e372b9c7e06e7c8ae985b53642b5b32a6b55b479e7a97d980f4e`） |
| 2026-11-16の版（条件O） | `9420af6ebae6510818d17c2ceaa964322b49faaf` = release `v0.5.59`（asset `agent-skill-chain-0.5.59.tgz`、`sha256:4d2b006404287f1cd1893738375c923746eae8bac4c47bd71a9a2daed2aad8dc`） |
| 共通の仕組み | `docs/evidence/shared-harness/`（#1929のmergeの後のmainで固定の記録を取る） |

固定の前に新しいreleaseが出ていれば、条件Lはその時点の最新に差し替える（固定の後は変えない）。

## 既存の資産で足りるもの・足りないもの（確かめた範囲）

- 足りる：試行の隔離・台帳・固定の記録・版のtarballのsha256による固定（`release.json`）、偽のghとbareのremoteと試行のgit（#1887）、試行の前のworktree（`sandbox.startWorktree`、#1866）、続きの依頼1回（`followUpModule`、#1874）、session記録の保持（`sessionPersistence`、#1874）、禁止commandの照合（#1887のH3）。
- 足りない：ASCなしの条件、15分を超える起動、隠した試験の実行、mergeまで届いたかの判定、別processのレビュー（`host-session`）の費用、手順ごとの分解と数、Agent・別processのレビューを使える水準（計画のH1〜H7、約510行と試験。モデルを呼ばずに作れる）。
- 確かめた制約：sandboxの`network.allowedDomains`は空に固定（`run-trial.mjs`）で、`host-session`の`claude -p`は試行の中から通信できない。#1887のprobeで、PR #1864以後のASCはsandboxの中で`worktree-create`を止める。

## ownerが決める項目と推奨

| id | 項目 | 推奨 |
| --- | --- | --- |
| D1 | 作業場所の作り方 | O・Lは試行の前にsandboxの外でworktreeを作る（`startWorktree`）。Nはmainから。worktreeの作成の費用は測らない |
| D2 | 独立レビューの手段 | Agent toolと`host-session`の両方を使えるようにし、どちらを使ったかを記録する |
| D3 | 「見合うか」の閾値 | LがNに対して合格が同じか多く、時間・USDの中央値の増分が各+50%以内なら「見合う」 |
| D4 | モデル | sonnet（独立レビューも同じ） |
| D5 | 回数と段階の停止 | 18試行。最初の3試行の平均が1.3 USDを超えたら止めて相談 |

## 費用の見込み（未測定、外挿）

1試行 0.5〜1.3 USD、18試行 9〜24 USD、probe・試行の外の盲検レビューを含め 11〜29 USD（上限30 USD、停止の線29 USD）。根拠は#1781（実装と独立レビュー 0.4〜1.0 USD/件、opus）と#1784（短い作業 0.08〜0.41 USD/件）。上限に近いので段階の停止を置く。
