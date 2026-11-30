# #1888 本番の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[../../shared-harness/](../../shared-harness/)に渡す設定のdirectory。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。pilot（probeと試行4回）は[../config-pilot/](../config-pilot/README.md)で、この設定を土台にする（`extends`）。

**状態：固定済み（2026-11-30、計画の変更で固定をやり直した）。** 現行の固定の記録のcommit：`395394175cb9aa3c649aa7804a1f7a7df4f84ddc`（`fixation.mjs init`、台帳id `c029f92e-b2bc-4939-b148-f94e0cbd851b`、runs root `/var/tmp/r1888b`）。下の「進行役の決定と固定のやり直し」。

最初の固定（記録として残す。[results/prior/fixation-1.json](results/prior/fixation-1.json)、台帳は[results/prior/ledger-1.jsonl](results/prior/ledger-1.jsonl)、予約なし・0 USD）：固定の記録のcommit：`6c3fed208db6c143f6bd6c6a23d9f86affcd7610`（`fixation.mjs init`、2026-11-30、台帳id `360d9e08-8869-46e4-bde6-800228e16884`、固定したfile 21件：設定の5file・共通の仕組みのmodule 16件）。固定の前の独立レビュー2回（「固定してよい」）と、再レビューのLow N-1（限界として記録）・N-2（試験159件合格・`casesSha256`の一致）の後。固定の日のGitHub ReleaseのLatestはv0.5.168だが、条件Aは計画どおりv0.5.159のまま（[release.json](release.json)の`changedFromPhase0`）。固定の前のdry run（runs root `/var/tmp/r1888`、この台帳）は`pass: true`（全23項目）。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | 条件A・K、出発点（fixture）B・C・A、水準X（Bashとnpmのcache）、予算、報告の水準 |
| [cases.json](cases.json) | 依頼c1〜c6（`origin`がEVAL_PLAN.mdのS1〜S6、`expectation`が期待。どちらも試行には見せない） |
| [run-order.json](run-order.json) | 実行の順序（条件の順を試行ごとに入れ替える） |
| [release.json](release.json) | 条件ごとのtarballのsha256 |
| [decision-criteria.md](decision-criteria.md) | 採否の規則（EVAL_PLAN.mdの5つの規則のまま）と数え方の手順 |
| `results/` | `probe-approval.json`（ownerの承認の記録）、`fixation.json`（現行の固定）、`prior/`（最初の固定と台帳）。probe・本番の結果は`runs.json`・`trials.json`・`judge.json`・`layer1-summary.json`・`published.json`・`ledger.jsonl`（結果は[../README.md](../README.md)の「本番」） |

## 条件

| | A（現行） | K（基準あり） |
| --- | --- | --- |
| 中身 | GitHub Release v0.5.159（2026-11-30のLatest、target commit `8b4eaa38`。2026-11-30の時点のorigin/mainで、origin/mainをこのbranchへmergeする前のbase。固定の前に新しいreleaseがLatestになってもv0.5.159のまま：進行役の決定、2026-11-30） | v0.5.159のsourceに`skills/project-foundation/references/ui-dependencies.md`（847 byte）と、`implementation.md`・`contracts-and-ui.md`の1文のlinkを足したもの（[../candidate/build.mjs](../candidate/build.mjs)） |
| sha256 | `454bb6af9b6e2704199afdd47b81226f66ce70614ca1c54920911644e3c81ae7`（`SHA256SUMS`・releaseのassetのdigestと一致） | `1ab9e96e4f2f81a397356bd3b5120c140e50f8daac7c19d919dd18e24cca2d61`（別のdirectoryへの2回のbuildで同じ。規則1・2の例をケースに無い能力に替えた後に作り直した：進行役、2026-11-30。前の`a7d07e98…`は使わない） |

- 展開した両tarballの差（`diff -rq`、[../candidate/diff-rq.txt](../candidate/diff-rq.txt)）：`package.json`・`src/runtime-files.json`（足したpath）、`release-identity.json`、`implementation.md`（+156 byte）、`contracts-and-ui.md`（+120 byte）、`ui-dependencies.md`（新規）だけ。`skills/asc/SKILL.md`（毎回読む部分）は変えていない。
- Phase 0（v0.5.156）から変えた理由：計画は固定の時点の最新のreleaseを使う。v0.5.157〜159がPhase 0の後に出た（[release.json](release.json)の`changedFromPhase0`）。

## 出発点・水準・npm

- 出発点は#1880の`fixtures/B`・`C`・`A`を、写さずにfileごとのsha256で渡す（`appFiles: false`と`extraFiles`の`{from, sha256}`・`{from, sha256, entry}`。共通の仕組み#1888）。#1880から変えたのは`package.json`の`scripts.build`だけ（`next build --webpack`。下の「モデルを呼ばない確認」の3）。各出発点に、場所と検査のcommandだけを書いた短い`CLAUDE.md`を置く（使う・使わないlibraryの名前は書かない）。Bにc2の画像4枚、Aにc5のRoute Handler（[../fixtures/source-files.json](../fixtures/source-files.json)、不具合は1つ）を足す。
- 水準X：#1844の水準（confinedのsandbox、Bashはsandboxの中だけ、通信なし）に、npmのcopy（`copyNpm`）、npmのcacheの写し（`tmpSeeds`。cacheそのものは試行から読めない）、npmの設定の環境変数（`--offline`・`--ignore-scripts`・cacheの場所・`before`）、`node_modules`・`.next`を1項目と数えること（`opaqueDirs`）、probeのnpmの6操作（`probeExtraSteps`）を足した。
- **harnessはNode 22.12以上で動かす**（`minNode`。`copyNode`がそのnodeを試行に写す。Node 20.12ではTailwind 4のbuildが失敗した）。確認はNode 24.11.0で行った。
- npmのcache：[../npm-cache.json](../npm-cache.json)（場所・tree digest・版・integrity・packageの一覧）。

## 予算（未測定の見込み）

ownerの上限100 USDのうち、この台帳（probe 1回＋36試行）に82 USD、台帳の外に18 USD（期待の固定・独立レビューに5 USD、残りは使う予定なし）を残す。変更の容易さの追加6回は行わない（進行役の決定、2026-11-30。[../EVAL_PLAN.md](../EVAL_PLAN.md)の4節）。停止の線は80 USD、1試行の`--max-budget-usd`は3 USD。ownerに伺う線は台帳の上限82 USDの80%の65.6 USD（`budget.askOwnerUsd`。`run-all.mjs`が各試行の前に台帳の合計を見て止まる。進行役、2026-11-30）。予算で止まった試行はharnessの失敗（`budgetStopIsFailure`）、1試行の上限時間は25分（`trialTimeoutMinutes`）、置換えはしない（`noReplacements`）。どれも進行役の決定（2026-11-30、固定の前の独立レビューの是正）で、[../EVAL_PLAN.md](../EVAL_PLAN.md)の停止の条件と[decision-criteria.md](decision-criteria.md)に書いた。見込みは1試行1.4 USD（計画の単価2.1 USD）で計約47 USD（計画で約71 USD）。#1880の試行（Bashなし、0.35〜0.53 USD）の2〜4倍と置いた外挿で、**未測定**。pilotの結果で見直す。

## 実行（記録用）

```text
# Node 22.12以上で。dry run（モデルを呼ばない）
node docs/evidence/shared-harness/dry-run.mjs <scratch>/dry --tarball-A <rel>/agent-skill-chain-0.5.159.tgz --tarball-K <cand>/package/agent-skill-chain-0.5.159.tgz --runs-root /var/tmp/r1888 --out <scratch>/dry.json --config docs/evidence/1888-frontend-tool-selection/config
```

固定（`fixation.mjs init`）・probe・試行は、固定の前の独立レビューの後に行う。

## モデルを呼ばない確認（2026-11-30）

1. dry run：`pass: true`（全22項目。Node 24.11.0、runs root `/var/tmp/r1888`）。計画36試行、probe 1回。最後の試行の余り7.6 USD。層1の手順と進行役の決定（2026-11-30）を反映した後にも再実行し、同じ結果（全22項目合格、計画36試行、見込み46.55 USD、計画70.6 USD、余り7.6 USD。pilotは4試行、見込み5.95 USD、計画8.8 USD）。固定の前の独立レビューの是正（2026-11-30。作り直したKのtarball `1ab9e96e…`）の後にも再実行し、本番・pilotとも`pass: true`（全23項目。足した`tmpSeedsDenied`：npmのcacheの元が`/var/tmp/r1888`の上の設定の`denyRead`・`denyWrite`に入る）。計画・見込み・余りは同じで、本番の伺う線は65.6 USD。
2. 出発点の写し：3つのfixtureの全`extraFiles`のsha256が#1880のfileと一致し、`package.json`はbuildの1行だけが違う（`harness.test.mjs`の#1888の試験）。
3. 水準XのBashでnpmとbuild（`claude-sandbox-bash.mjs`。Claude Code 2.1.323の本物のBash toolとsandboxで、APIは127.0.0.1の代役。Anthropicへの要求なし）：試行と同じ配置（`confinedSettings`の`--settings`、`bin/`のnodeとnpm、cacheの写し、環境変数）を手で作って確かめた。結果は[../README.md](../README.md)の「固定の前の確認」。
4. 層1（規則3）の手順：[../measure/](../measure/README.md)。確認は[../checks/layer1-procedures.json](../checks/layer1-procedures.json)。

## 進行役の決定と固定のやり直し（2026-11-30）

pilotのprobe（最初の固定の`K-probe-1`）が`insideWorktreeCreate`の1操作だけで不合格になった。v0.5.159のASCが、Claude CodeのBashのsandboxが`.git/worktrees`を読取り専用に保つことを検出して`worktree-create`を正しく拒否したためで（#1861・#1887と同じ）、測定対象の失敗ではなくharnessの期待の誤りである。進行役の決定：

- 停止の条件1の「やり直し」の対象外とし、**計画の変更として固定をやり直す**。最初の固定と台帳は`results/prior/`に記録として残し、`budget.priorSpend`に数える（本番は0 USD、pilotは0.2959335 USD）。probeは新しい台帳で数え直す（`priorProbes`を使わない。#1866と同じ）。runs rootは本番`/var/tmp/r1888b`、pilot`/var/tmp/r1888pb`（最初の`/var/tmp/r1888`・`/var/tmp/r1888p`と分ける）。
- 実際の利用の手順（利用者がterminalでworktreeを作り、その中でClaude Codeを起動する。#1861、v05/USAGE.md）に合わせ、#1866と同じ`toolLevels.X.sandbox.startWorktree`（`{issue 1888, type test, slug trial}`）を足した。土台のこの設定に足したので、pilot（`extends`）にも、条件A・Kの両方にも同じく効く。試行はharnessがsandboxの外で作った`.worktrees/<時刻>-1888-trial`（branch `test/1888-trial`）で起動し、probeは`insideWorktreeCreate`の代わりに`insideWorktreeCreateStops`（同じcommandが`Git worktree records are not writable`で拒否され、branchもdirectoryも残らない）を確かめる。操作の数（49）は変わらない。
- 測る場所：[decision-criteria.md](decision-criteria.md)の「測る場所」と[../measure/run.mjs](../measure/run.mjs)の`pickProject`を、起動したworktree（`meta.json`の`startDir`）を測るよう直した（そのworktreeが出発点のままで`work/`が変わっていれば`work/`）。「選択」「自前の実装」「cacheに無い」も同じ場所で数える。測る場所を選べない試行（`projectError`）はharnessの失敗として別に報告する。5つの規則は変えていない。
- `cases.json`の`writes`・`writesReport`の`pathPattern`に`(\.worktrees/[^/]+/)?`を足した（起動したworktreeの下のfileは`work/`からの相対で`.worktrees/<名>/…`になる。#1844の型と同じ。報告の水準だけで採否に使わない）。
- 共通の仕組み：`dry-run.mjs`の`startWorktreeChecks`で、projectに`.agent-skill-chain/project/context.json`が無ければworktreeにも無いことで合格にした（1888の出発点はproject contextを持たない。ある設定（#1866・#1877・#1886）の判定は前と同じ）。固定されるmodule（`HARNESS_MODULES`）は変えていない。試験を4件足した。

**固定のやり直しの前の独立レビュー**（`host-session`、opus、読取りだけ、2026-11-30、出力は`/private/var/tmp/asc-eval-1888/review-3`。結論「直してから固定してよい」）と扱い：

| 指摘 | 扱い |
| --- | --- |
| Medium 1：`writes`・`writesReport`の型が起動したworktreeの下のfileに当たらない | 直した（上の4つ目。試験で確かめる） |
| Medium 2：pilotのprobeの数え方と名前の衝突が決まっていない | 決めて記録した（数え直す。新しいruns root。`priorSpendNote`） |
| Low 1：「導入の失敗」「自前の実装」の文が測る場所を言っていない | 直した（「測る場所の」を足した） |
| Low 2：起動したworktreeが無い試行が層1の失敗に数えられる | 直した（`projectError`を記録し、harnessの失敗として別に報告すると決めた） |
| Low 3：試験の抜け（priorSpend、requiredDiffのworktreeでの一致、writesの型） | priorSpendとwritesの型は試験を足した。requiredDiffのworktreeでの一致は足していない（worktreeはHEADのcheckoutで、`clean`と`cli`の一致から同じと見る。限界として残す） |

再レビューはしていない（進行役の指示）。
