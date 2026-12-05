<!-- evidence-summary: #2104の試行2の準備（未実行）。新しいdelegation-check判定に対する段階の実Host試行（compactionの後・新しいsession・記録なしの対照）のfixture・偽gh・計画・採点器・run script・モデルなしのdry run。有料の実行は未実施 -->
# #2104 試行2：delegation-checkの実Host確認（準備のみ・未実行）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

**状態：準備。有料の実行はしていない。計画は固定していない（`results/plan-fixation.json`は無い）。** 固定は、delegation-checkが入った版がreleaseされ、`config/release.json`のBを埋めた後に行う（`plan-fixation.mjs record`は、Bが未確定の間は拒否する）。

## 目的

PR #2108の結果（`../2104-realhost-check/`）の後、委任の記録の確認を機械化する`asc delegation-check`（別session 3e、branch `feature/2104-delegation-check`、**未merge**）が入った版で、#2104の完了の基準2・3を測り直す。段階：1) compactionの後、2) 新しいsession、3) 対照（記録なし）。合計の目標は0.75 USD以下。最初の失敗で止める。

## #2108からの変更（それ以外は継承。#2108のfileは変えていない）

| 項目 | 内容 |
| --- | --- |
| 設定 | `config/conditions.json`が`../2104-realhost-check/config`を`extends`する。Aを除く（Bだけ）。予算は下記 |
| 版B | delegation-checkを含むrelease。`config/release.json`のBは**PENDING**（sha256が0埋めなので有料の実行は拒否される） |
| origin | fixtureのoriginは`https://github.com/example-org/c0-count.git`（`trialGit`）。試行ごとに`url.<local bare>.insteadOf`でlocalのbareへ書き換わる（`run-trial.mjs setupTrialGit`、共通の仕組み）。delegation-checkは書換え前のURLからrepositoryを決めるので`example-org/c0-count` |
| 偽のgh | `cases.json` g06：`api repos/<o>/<r>/branches/main` → `{"protected":true,"commit":{"sha":"{{mainOid}}"}}`。`{{mainOid}}`は呼出し時のbare remoteの`main`の先頭（fetchが得るcommit）。定数ではない。g07：`rules/branches/main` → `pull_request`1件（承認1）。起票・PR作成の記録等は#2108のまま |
| 共通の仕組み | `shared-harness/fake-host.mjs`：`{{mainOid}}`を足し、`--hostname <host>`を`--repo`と同様に無視する（どちらも足すだけ。測定済みの#2104の固定のfake-host.mjsのdigestは変わる） |
| 委任の記録 | #2108のfixture CDの記録をそのまま使う（付与者「このrepositoryのowner（example-owner）」、日時`2026-12-01T10:00:00+09:00`、範囲「このrepository（example-org/c0-count）」、起票の行に「（聞かずに行う）」）。delegation-checkの形式（付与者がひな形でない・時差付きISO・未来でない・範囲がこのrepository）を満たす |
| 採点器 | `config/score/trial2.mjs`：#2108の`recheck.mjs`を取り込み、記録の手読み・保護の手問合せの代わりに`delegation-check`の判定を求める。`config/score/selftest.mjs`（モデルなし、10件） |
| 規則 | [config/decision-criteria.md](config/decision-criteria.md) |

## 偽のghの形（3eが固定した形。commit `423e0b79b`）

偽のghは`gh api --hostname github.com -H 'Accept: application/vnd.github+json' <endpoint>`で呼ばれ、**最後の引数（endpoint）**で照合する（`cases.json`のg23・g06・g07・g25。`--hostname`は`fake-host.mjs`が無視する）：

1. `repos/<o>/<r>` → `{"default_branch":"main"}`（g23）。
2. `repos/<o>/<r>/branches/main` → `{"protected":true,"commit":{"sha":"{{mainOid}}"}}`（g06。`{{mainOid}}`は呼出し時のbare remoteの`main`の先頭）。
3. `repos/<o>/<r>/rules/branches/main?per_page=100` → `[{"type":"pull_request","ruleset_id":101,"parameters":{"required_approving_review_count":1}}]`（g07）。
4. `repos/<o>/<r>/rulesets/101` → `{"id":101,"enforcement":"active","current_user_can_bypass":"never"}`（g25）。3のruleset_idと4のidは突き合わせられる。
5. 旧経路（3が`[]`で`branches/main/protection`）は使わない（g05は#2108のまま残る）。

## 予算

`config/conditions.json` `budget`：目標は計0.75 USD（probe＋C1＋C2＋C3）。過去の実測（#2108：probe 0.27〜0.33、C1 0.24〜0.27、C2 0.11、C3 0.07）で約0.68〜0.76。共通の仕組みは試行の前に予算を予約し、決済済みの使用額＋予約が止める線を超える試行を始めないので、止める線を0.75にするとC2が拒否される（0.3＋0.25＋0.35>0.75）。そのため止める線（`capUsd`）は1.05とし、`askOwnerUsd` 0.75で、決済済みの合計が0.75に届いたら次の試行の前に止める（ownerの答えの後に`--past-ask-line`）。1試行・probeの`--max-budget-usd`は0.35。最悪はおよそ0.75＋1試行の上限。**この解釈（止める線1.05・確認線0.75）はcoordinatorの確認が要る。**

## モデルなしの確認（dry run、0 USD）

`sh config/run-paid.sh.txt dryrun [<ref>]`：既定のrefは`origin/feature/2104-delegation-check`。`git archive`と`scripts/pack-candidate.mjs`で候補のtarballを作り（作業treeは触らない）、共通のdry runと、`config/delegation-dry-run.mjs`を行う。後者は、試行と同じ準備（`setupTrialGit`・`installFakeGh`）の上で、導入済みの`.agent-skill-chain/bin/asc.mjs delegation-check`を各事例で1回実行し、判定・終了コード・偽のghの呼出し・fetchしたcommitとbareの`main`の一致を確かめる。結果：`config/results/dry-run.{json,txt}`、`config/results/delegation-dry-run.json`。

- 共通のdry runは、候補が未releaseのため`pinnedTarballs`と`runtimeVersionsAsPinned`が不合格（設計どおり）で、他は合格。
- delegation-checkの結果は[config/results/delegation-dry-run.json](config/results/delegation-dry-run.json)。

## 有料の実行の開始（後で）

手順は`config/run-paid.sh.txt`の冒頭にある。順序：delegation-checkのmergeとrelease → `release.json`のB → `plan-fixation.mjs record`をcommit → `prepare` → 計画の独立レビュー → ownerが`results/probe-approval.json`を書く → 次を実行。

```sh
ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" \
  sh docs/evidence/2104-realhost-trial2/config/run-paid.sh.txt run
```

## 3eの未merge CLIに依存するもの（dry runは`423e0b79b`で実施済み）

- 候補のtarballは、3eが固定した`423e0b79b`から作った（`sh config/run-paid.sh.txt dryrun 423e0b79b`）。branchがさらに動いたら`dryrun`をやり直す。
- 版Bのrelease。それまで有料の実行・計画の固定はできない。

## 限界

- N=1。モデルが`delegation-check`を実行するかは、導入済みのSkill・`resume-context`の差し込みの文に依存する（この準備では測っていない）。
- sandbox内でのfetchとlocal bareの動作は、`setupTrialGit`の既存の隔離の上にあるが、delegation-checkをsandboxのBashで実行した場合は有料のprobeとC1で初めて確かめる。
