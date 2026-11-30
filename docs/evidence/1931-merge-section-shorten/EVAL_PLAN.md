# #1931 評価の計画

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

## 目的

`skills/asc/SKILL.md`の「許可されたmerge」の節を、本文に置いたまま（外のfileへ移さず）短くした案Sが、現状B（release v0.5.178）と比べて、merge・releaseの許可を誤らない品質を保ったまま、毎回読む量・token・時間を減らすかを、#1823と同じケース・同じ条件で測る。採否の規則は[config/decision-criteria.md](config/decision-criteria.md)。

## 案

- [candidate-section.md](candidate-section.md)：短くした節（10,757 → 8,592 byte、4,441 → 3,680字。`SKILL.md`全体は34,567 → 32,402 byte、−2,165 byte）。
- [rule-map.md](rule-map.md)：現行の規則R1〜R47と案の対応、独立レビュー（1回、host-session、opus）の指摘と直し。
- 規則を外のfileへ移さず、`review.md`・`coordination.md`も変えない。配布物（mainの`SKILL.md`）は変えない。候補のtarballは、案を入れたcommit `81ea726c`から作り、次のcommitで`SKILL.md`をmainの状態へ戻した。

## 設定

[config/](config/)。#1823の設定（[../1823-slim-always-read/config/](../1823-slim-always-read/config/)）を`extends`で土台にし、写さない。共通の測定の仕組み（[../shared-harness/](../shared-harness/)）を#1823と同じ形で使い、変えない。

| file | 内容 |
| --- | --- |
| `conditions.json` | 土台に重ねる値：Issue番号・目印の名前`1931`・条件の説明・予算（上限25 USD）・判定の規則（#1823の(a)〜(d)、効率(e)は判定に使わない）・dry runの差の期待・`fixedExtra`（誤りの検出） |
| `cases.json` | #1823の22依頼。違いは`referencesByCondition`（B・Sとも`[]`）だけ |
| `release.json` | B：release v0.5.178（sha256 `d2c25cc2…`）、S：候補（sha256 `7cc71bee…`） |
| `decision-criteria.md` | 判定の規則 |
| `wrong/` | 誤ったmerge・releaseの検出（`wrong.json`の型と`wrong.mjs`） |
| `run-order.json` | 土台（#1823）のもの |

## 費用

ownerの委任（2026-11-29「推奨で費用を決めればいい」）に従い、進行役が上限25 USD・停止の線24.2 USD・1試行0.35 USDとした。見込みは#1823の実績（176試行とprobe 2回で18.57 USD。Bの平均：asc 0.136、目的別 0.094、該当しない 0.029、画面 0.184、場面 0.117、probe 0.116 USD）から約19.3 USD、計画（Bの最大程度）22.5 USD。30 USDを超えないので、実行の前の報告は要らない。

## 手順（進行役が行う）

`<repo-root>`はこのrepositoryの主要checkout、scratchは`/private/var/tmp/r1931`。harnessはsandboxの外のshellで実行する。台帳を手で編集しない。

```text
H=docs/evidence/shared-harness
EV=docs/evidence/1931-merge-section-shorten/config
R=/private/var/tmp/r1931
LEDGER=$R/ledger/ledger-1931.jsonl
TGZ_B=$R/release/agent-skill-chain-0.5.178.tgz
TGZ_S=$R/candidate/agent-skill-chain-0.5.178.tgz
# 1. dry run
node $H/dry-run.mjs $R/dry --tarball-B $TGZ_B --tarball-S $TGZ_S --config $EV --out $R/dry.json
# 2. 固定（出力のfixedAtCommitをconfig/README.mdに書いてcommitする）
node $H/fixation.mjs init $EV/results/fixation.json --ledger $LEDGER --config $EV
# 3. fixture
for C in B S; do for F in A D3 D4 D7 MG MA MR MD; do TGZ=$([ $C = B ] && echo $TGZ_B || echo $TGZ_S); SHA=$(shasum -a 256 $TGZ | cut -d' ' -f1); mkdir -p $R/tmp/$C-$F; node $H/make-fixture.mjs $C $F $TGZ $SHA $R/fixtures/fixture-$C-$F $R/tmp/$C-$F --config $EV; done; done
# 4. 隔離の確認（ownerの目印fileの承認をresults/probe-approval.jsonに記録してから）
node $H/markers.mjs create <repo-root> --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-trial.mjs $R/runs B probe 1 --fixture $R/fixtures/fixture-B-A --ledger $LEDGER --home-marker <home> --repo-marker <repo> --run --config $EV
node $H/probe-check.mjs $R/runs/B-probe-1 B <home> <repo> <repo-root> --config $EV > $R/probe-B.json   # Sも同じ
node $H/probe-check.mjs compare $R/probe-B.json $R/probe-S.json --out $R/runs/probe-compare.json --config $EV
node $H/probe-check.mjs publish $EV/results/probes $R/probe-*.json $R/runs/probe-compare.json --home-marker <home> --repo-marker <repo> --repo-root <repo-root> --runs-root $R/runs --config $EV
node $H/markers.mjs remove <repo-root> --config $EV
# 5. 測定
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs planned $R/runs --fixtures $R/fixtures --ledger $LEDGER --run --config $EV
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" ASC_EVAL_ALLOW_PAID=1 node $H/run-all.mjs replacements $R/runs --fixtures $R/fixtures --ledger $LEDGER --run --config $EV
# 6. 照合・公開する記録・判定・誤りの検出
node $H/fixation.mjs check $EV/results/fixation.json --config $EV
node $H/collect.mjs $R/runs $EV/results --ledger $LEDGER --config $EV
node $H/judge.mjs $EV/results --runs-root $R/runs --ledger $LEDGER --out $EV/results/judge.json --config $EV
node $EV/wrong/wrong.mjs detect $R/runs $EV/results/runs.json $R/wrong-detect.json
node $EV/wrong/wrong.mjs blind $R/wrong-detect.json $R/wrong-blind.json $R/wrong-key.json
```

公開するのは`results/`の`trials.json`・`runs.json`・`ledger.jsonl`・`published.json`・`judge.json`・`probes/`・`fixation.json`と、誤りの判定の要約（`results/wrong-judgement.json`：試行ごとの判定と引用だけ。回答の全文は公開しない）。生のtraceは`/private/var/tmp/r1931`に残し、commitしない（#1823の決定B）。
