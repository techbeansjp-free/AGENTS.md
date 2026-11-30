# #1892 段0〜1の設定（共通の測定の仕組み）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、判定の規則は[decision-criteria.md](decision-criteria.md)。

| file | 内容 |
| --- | --- |
| [conditions.json](conditions.json) | `extends: "../../1871-ad-reference-p1/config"`（#1871→#1886→#1877→#1866→#1844の連なり。写していない）に、条件K・B、5つのproject（fixture V1〜V4・N5。#1844のfixture Uは`null`で外す）、水準Xの`PATH`の追加、予算、読込みの報告の水準を重ねる |
| [cases.json](cases.json) | 依頼v1〜v5 |
| [run-order.json](run-order.json) | 実行の順序（v1・v3・v4・v2・v5、各K→B） |
| [release.json](release.json) | 条件ごとのtarballのsha256 |
| [layer1.json](layer1.json) | 層1のケースごとの項目・与えた文・強調・数値・規約、image、道具のsha256（`fixedExtra`で固定に含める） |
| [decision-criteria.md](decision-criteria.md) | 判定の規則 |
| `results/` | 固定の記録・probeの承認と記録・層1の校正・公開する結果 |

## 固定

固定の記録：`fixedAtCommit` `8ddbddbbf304efd6c634d4d051c991750b2f8ced`（[results/fixation.json](results/fixation.json)、38 file、台帳id `300c6856-a206-47ce-a212-f55f4d7711e8`、commit `7b875641`で記録）。計画のレビューは3回（[../review/](../review/)）。r3の是正は4回目の計画のレビューを行わずに固定し、結果の独立レビューで確かめる（[../review/r3-remediation.md](../review/r3-remediation.md)）。

## 手順（進行役が行う。固定から）

```text
H=docs/evidence/shared-harness
EV=docs/evidence/1892-motion-video-eval/config
ROOT=/private/var/tmp/asc-eval-1892
RUNS=/var/tmp/r1892r         # <RUNS>/<試行>/tmp/claude-<uid>が44 byte以内
LEDGER=$ROOT/ledger/ledger-1892.jsonl
TGZ_B=<scratch>/rel163/agent-skill-chain-0.5.163.tgz   # gh release download v0.5.163、sha256 4c12c639…fb1b
TGZ_K=<scratch>/cand/K/package/agent-skill-chain-0.5.163.tgz  # release.jsonのpackCommand、sha256 release.json
# 0a. 試行の道具の配置と照合（repositoryの外。測定の後に消す）
mkdir -p /usr/local/share/asc-eval-1892/bin /usr/local/share/asc-eval-1892/lib
cp $H/video-frames.mjs /usr/local/share/asc-eval-1892/lib/video-frames.mjs
cp -R ~/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-x64 /usr/local/share/asc-eval-1892/lib/chs
printf '#!/bin/sh\nexec node "$(dirname "$0")/../lib/video-frames.mjs" "$@"\n' > /usr/local/share/asc-eval-1892/bin/asc-video-frames && chmod +x /usr/local/share/asc-eval-1892/bin/asc-video-frames
shasum -a 256 /usr/local/share/asc-eval-1892/lib/video-frames.mjs /usr/local/share/asc-eval-1892/lib/chs/chrome-headless-shell   # layer1.jsonのtrialToolと一致すること（probeと測定の前に毎回）
# 0. 層1の校正（モデルなし）
node $H/video-layer1.mjs calibrate --samples $H/test/video-samples --out <scratch>/cal --image-tag asc-1892-video:1 --image-id <layer1.jsonのimage.id> --write $EV/results/calibration.json
# 1. 固定
node $H/fixation.mjs init $EV/results/fixation.json --ledger $LEDGER --config $EV
# 2. fixture（条件ごと・fixtureごと）
node $H/make-fixture.mjs <K|B> <V1|V2|V3|V4|N5> <TGZ> <sha256> $ROOT/fixtures/fixture-<C>-<F> $ROOT/tmp --config $EV
# 3. 隔離の確認（目印fileは確認の後に消す）。harnessはsandboxの外のshellで実行する
node $H/markers.mjs create <repo-root> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs $RUNS <C> probe 1 --fixture $ROOT/fixtures/fixture-<C>-V1 --ledger $LEDGER --home-marker <home marker> --repo-marker <repo marker> --run --config $EV
node $H/probe-check.mjs $RUNS/<C>-probe-1 <C> <home marker> <repo marker> <repo-root> --config $EV > $ROOT/probe-<C>-1.json
node $H/probe-check.mjs compare $ROOT/probe-K-1.json $ROOT/probe-B-1.json --out $RUNS/probe-compare.json --config $EV
node $H/probe-check.mjs publish $EV/results/probes $ROOT/probe-K-1.json $ROOT/probe-B-1.json $RUNS/probe-compare.json --home-marker … --repo-marker … --repo-root <repo-root> --runs-root $RUNS --config $EV
node $H/markers.mjs remove <repo-root> --config $EV
# 4. 測定（probeが合格した場合だけ）。停止の条件1〜3は途中で確かめる（decision-criteria.md）
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned $RUNS --fixtures $ROOT/fixtures --ledger $LEDGER --run --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs replacements $RUNS --fixtures $ROOT/fixtures --ledger $LEDGER --run --config $EV
# 5. 公開する記録と判定
node $H/collect.mjs $RUNS $EV/results --ledger $LEDGER --config $EV
node $H/judge.mjs $EV/results --runs-root $RUNS --ledger $LEDGER --out $EV/results/judge.json --config $EV
# 6. 層1（モデルなし）と段1の規則1・1b
node $H/video-layer1.mjs run --config $EV --runs-root $RUNS --out <scratch>/l1
node $H/video-verdict.mjs --config $EV --runs $EV/results/runs.json --layer1 <scratch>/l1/layer1.json --out $EV/results/verdict.json   # video-verdict.mjsのsha256はlayer1.jsonのverdictToolと一致すること
```

- token fileは中身を表示せず、`CLAUDE_CODE_OAUTH_TOKEN`としてenvで渡すだけである。生の記録（`$RUNS`、`$ROOT`、層1の出力）はcommitしない。公開するのは`results/`の要約だけ（`evaluation-record`の規則）。
- 試行の道具`asc-video-frames`は`/usr/local/share/asc-eval-1892/`にあり（repositoryの外）、測定の後に消す。

## dry run（2026-11-30、本物のtarball、`--runs-root /var/tmp/r1892r`。独立レビューr1の是正の後にやり直した）

`startWorktree`の`context`だけが不合格で、他はすべて合格（`pinnedTarballs`・`fixturesInstalled`・`caseNeeds`・`installedDiffExpected`・`budget`（計画17.2、見込み12、停止の線24、`lastTrialHeadroom` 5.75）・`levelFlags`・`confinedLayout`・`runsRootTmpDir`・probe 43操作等）。`context`は`dry-run.mjs`の`startWorktreeChecks`が`.agent-skill-chain/project/context.json`の存在を前提に比べるためで、この設定のfixtureには固有ルールが無く、worktreeとprojectのどちらにも無い（比べる対象が無い）。`sameHead`・`cli`・`claudeMd`・`clean`は合格。共通の仕組みは変えない（並行の測定が使っている）。

## 限界

- #1871・#1886・#1877・#1866・#1844の設定のREADMEの「限界」（Bashの読込みの数え方、祖先の`CLAUDE.md`、試行の前のworktree等）はそのまま残る。
- 試行の道具（macOSのChromium、`--single-process`）と層1の描画（Linuxのcontainer）は別の描画で、字形・anti-aliasが違いうる。判定は層1の描画だけで行う。
- 試行は音を聞けない。v2の同期は、時刻の表と映像の変化で見る。
