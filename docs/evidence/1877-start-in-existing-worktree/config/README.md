# 作成済みのworktreeでの`start`の実行（#1877）：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。

**状態：下書き（未固定、`conditions.json`・`release.json`はまだ置いていない）。** モデルを呼ぶ測定は行っていない。

## 固定の前に要ること

1. **PR #1875のmerge**：#1866の設定（`docs/evidence/1866-rule-read-worktree/config/`）と、設定が別の設定を土台にする仕組み（`config.mjs`の`extends`）は、PR #1875にだけある（2026-11-29の時点でOPEN）。mainの`config.mjs`には`extends`が無い。
2. **土台を何にするか**：PR #1875の`extends`は1段だけ（`config.mjs`の`baseDirOf`は、土台がさらに`extends`を持つと拒否する）。#1866の設定は#1844の設定を`extends`するので、このIssueの設定は#1866の設定をそのまま土台にできない。次のどちらかを、PR #1875のmergeの後に選ぶ。
   - 案B（推奨）：`config.mjs`の`extends`を2段以上（循環を拒否）に広げ、`fixation.mjs`が土台の連なりのfileをすべて固定する。この設定は`extends: "../../1866-rule-read-worktree/config"`とし、変える項目だけを書く。#1866の設定を写さない（Issueの禁止）。仕組みの変更なので、`shared-harness/test/`に試験を足す。
   - 案A：`extends: "../../1844-rule-read-bash/config"`とし、#1866が上書きした項目（`toolLevels.X.sandbox.startWorktree`、`priorProbes: null`等）をこの設定にも書く。仕組みは変えないが、#1866の上書きの一部を写すことになり、Issueの禁止（#1866の設定のコピー）に触れうる。
3. **release**：Issueの完了の基準3は「条件は、直した版を含むリリース版とする」。この修正（`skills/asc/SKILL.md`16行目）をmergeし、それを含むreleaseが出た後に、`release.json`をそのtag・assetのsha256で書く。このbranchからpackしたtarballでは測らない。

## 変える項目（案Bの`conditions.json`の下書き）

#1866の設定から変えるのは次の項目だけとする。依頼文・採点・水準X・fixture U・5依頼×各3回・判定の規則（#1844の`decision-criteria.md`）・試行の前のworktree（`startWorktree`の`type`・`slug`）は#1866のまま。

```json
{
 "schema": "asc-eval-conditions/v1",
 "extends": "../../1866-rule-read-worktree/config",
 "issue": "1877",
 "stage": "start in a worktree made before the trial, after the SKILL.md fix",
 "markerTag": "1877",
 "note": "<固定の前に書く：#1866と同じ設定で、条件Rだけを直した版を含むreleaseにする>",
 "budget": {
  "ownerCapUsd": 5,
  "capUsd": 5,
  "priorSpend": null,
  "note": "Owner decision (2026-11-29, Issue #1877 comment): cap 5 USD, probes max 2. A new ledger; stop line 5 - 1 = 4 USD."
 },
 "toolLevels": {"X": {"sandbox": {"startWorktree": {"issue": "1877"}}}},
 "conditions": {"R": {"label": "<固定の前に書く：直した版を含むリリース版を導入し、試行の前にsandboxの外で作ったworktreeで起動する>"}},
 "probeNote": "One isolation probe (a second one only as the replacement of a failed probe: probes max 2, owner decision 2026-11-29). The version changes from #1866, so #1866's probe is not reused."
}
```

- 費用：ownerの決定（2026-11-29）で上限5 USD、probeは2回まで。#1866の実績は15試行とprobe 1回で2.52 USD（PR #1875の`docs/evidence/1866-rule-read-worktree/README.md`）。`priorSpend`を消したときに`run-trial.mjs`・`dry-run.mjs`が受け付けるかは、dry runで確かめる（未確認）。
- 目印fileとtoken fileの扱いは#1843・#1844・#1846・#1866と同じ（ownerの決定、2026-11-29）。
- probe：版が変わるのでprobeを1回行う（Issueの推奨、ownerの決定の2回まで）。

## 固定までの手順（予定）

1. PR #1875のmergeの後に`origin/main`を取り込み、上の2で案を選んで（案Bなら仕組みの変更と試験）、`conditions.json`を置く。
2. この修正を含むreleaseの後に`release.json`を書く（#1866の`release.json`の形：`kind`・`tag`・`targetCommit`・`asset`・`assetSha256`・`verified`）。
3. モデルを呼ばない確認：`dry-run.mjs`（本物のtarball）、必要なら#1861・#1866と同じClaude Code本体のsandboxの代役の確認（`claude-sandbox-bash.mjs`、ダミーのkey）。
4. 固定（`fixation.mjs init`）、probe、15試行（ownerの上限の内）。
