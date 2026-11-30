# #1888 本番の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[../../shared-harness/](../../shared-harness/)に渡す設定のdirectory。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。pilot（probeと試行4回）は[../config-pilot/](../config-pilot/README.md)で、この設定を土台にする（`extends`）。

**状態：固定済み（2026-11-30）。** 固定の記録のcommit：`6c3fed208db6c143f6bd6c6a23d9f86affcd7610`（`fixation.mjs init`、2026-11-30、台帳id `360d9e08-8869-46e4-bde6-800228e16884`、固定したfile 21件：設定の5file・共通の仕組みのmodule 16件）。固定の前の独立レビュー2回（「固定してよい」）と、再レビューのLow N-1（限界として記録）・N-2（試験159件合格・`casesSha256`の一致）の後。固定の日のGitHub ReleaseのLatestはv0.5.168だが、条件Aは計画どおりv0.5.159のまま（[release.json](release.json)の`changedFromPhase0`）。固定の前のdry run（runs root `/var/tmp/r1888`、この台帳）は`pass: true`（全23項目）。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | 条件A・K、出発点（fixture）B・C・A、水準X（Bashとnpmのcache）、予算、報告の水準 |
| [cases.json](cases.json) | 依頼c1〜c6（`origin`がEVAL_PLAN.mdのS1〜S6、`expectation`が期待。どちらも試行には見せない） |
| [run-order.json](run-order.json) | 実行の順序（条件の順を試行ごとに入れ替える） |
| [release.json](release.json) | 条件ごとのtarballのsha256 |
| [decision-criteria.md](decision-criteria.md) | 採否の規則（EVAL_PLAN.mdの5つの規則のまま）と数え方の手順 |
| `results/` | `probe-approval.json`（ownerの承認の記録）。固定の記録・probe・結果は後で置く |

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
