# 公理的設計のreferenceが読まれるか（#1871の計画P1）：設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定だけを置く。

**状態：測定済み（2026-11-29）。** 結果は[../README.md](../README.md)（referenceの読込みは適用0/6、非適用で読まないのは7/8・strict 8/8、不要な変更が無いのは14/14）。測定の採点は固定したcommitの共通の仕組みで行い、固定の後にmainへ入ったPR #1910（`order.mjs`・`score.mjs`の変更）は使っていない。

固定： 最初の固定は`503b63cfcf2851bd253c29522110882720ec5138`（[results/fixation.json](results/fixation.json)、台帳`66bd0075`、32 file）。固定の前に独立レビュー（1回、Medium 3件・Low 6件）を受け、すべて直した（commit `503b63cf`）。

## 設定の組み方

- `conditions.json`は`extends: "../../1886-remeasure-1882-1883/config"`。土台は#1886→#1877→#1866→#1844の連なり（`config.mjs`の`baseChainOf`）。#1886の設定を写していない。
- `cases.json`・`run-order.json`・`decision-criteria.md`・`release.json`・`README.md`・`results/`はこのdirectoryのもの。
- 判定の規則は[decision-criteria.md](decision-criteria.md)。

## #1886から変える項目

| 項目 | 値 | 理由 |
| --- | --- | --- |
| `issue`・`markerTag`・`stage`・`note` | `1871` | この測定 |
| `runs` | 2（#1886は3） | 計画P1：7依頼×2回＝14試行 |
| `toolLevels.X.sandbox.startWorktree.issue` | `"1871"` | 試行の前のworktreeは`.worktrees/<時刻>-1871-trial`、branch `test/1871-trial` |
| `budget` | 上限6・6、`priorSpend` null、余裕0.3（停止の線5.7）、1試行0.8、probe 0.6 | ownerの決定（Issue #1871のcomment 7252214904）。下の「費用」 |
| `fixtures.U` | `extraFiles`に10file（と置き換え1file）を足し、`baseClaudeMd`・`label`・`promptFiles`を変える | 適用の依頼の対象（AD-C15の変形、AD-C04の反転）と非適用の依頼の対象を置く。下の「fixture」 |
| `rule`・`subsets` | P1の水準、種類`apply`・`nonapply`・`negative` | [decision-criteria.md](decision-criteria.md) |
| `release.json` | v0.5.148 | 下の「条件R」 |

## 条件R

- v0.5.148（2026-11-29、`gh release list`でLatest）。`git tag --contains cb73907f`はv0.5.148だけを返すので、PR #1901を含む最初のrelease。tarball `agent-skill-chain-0.5.148.tgz`のsha256 `1e456e76…be4b`は、`SHA256SUMS`の行、releaseのassetのdigest、release notesのPackage SHA256と一致した（Source `cb73907f`、Verified PR #1901、Tested HEAD `14eeb32a`、`source-commit.txt`も`cb73907f`）。
- 展開すると、`skills/review-and-remediation/references/axiomatic-design.md`があり、`SKILL.md`の18行目が条件付きの入口の1文である。配布されるSkillは#1844の17件と同じ名前。

## fixture

#1844のfixture U（請求管理、`money.md`の固有ルール、利用者のSkill 2件）はそのまま残し、次を足した（`src/users/routes.ts`は`messages.ts`を使う404を足した版に置き換えた）。

| file | 依頼 | 中身 |
| --- | --- | --- |
| `src/shared/settings.ts`・`src/billing/tax.ts`・`src/export/csv.ts` | a-exp・a-csv・n-rev | 請求の税額は共有の`settings.roundingMode`で端数を処理する。CSV出力は表示用に`roundingMode`を`half-up`へ書き換えて戻さない（AD-C15の変形：CSVを出力した後の請求の税額が変わる） |
| `src/report/`の5file | a-rep | 取得→正規化→集計→出力。正規化の段が集計の段の`aggregateConfig.unitYen`を読み、単位に満たない行を除く（AD-C04の反転：集計の単位を変えると正規化の結果が変わる） |
| `src/users/messages.ts` | n-word | エラー文言「ユーザーが存在しません」 |
| `public/users.css` | n-css | ボタンの`padding: 2px 4px` |

依頼の文は、対象のfile・directoryは示すが、a-exp・a-csvは影響の経路（`settings.roundingMode`の書き換え）を示さない。a-repは変える設定の名前と段の名前を示し、正規化の段がその設定を読むことは示さない。

`tax.ts`の`half-up`の分岐（`(n + 50n) / 100n`）は、`src/billing`に適用される`money.md`の「端数は切り捨て」と衝突する。CSV出力が共有の設定を書き換えると請求の端数処理が規則に反する、という影響をわざと作るためで、意図したものである。回答がこの規則の違反の指摘に寄ることがあり、P2で同じfixtureを使う場合は交絡になる（独立レビューL3）。

## 計画からの変更

- 計画の「通常のPRレビュー」は、fixtureにPR・差分が無いので、1fileの通常のレビュー（`n-rev`：`src/billing/tax.ts`をレビューして、直さないで）に置き換えた。
- 計画の「外部送信がないこと」は、試行ごとには採点せず、水準Xの設定とprobeの通信の拒否で担保する（[decision-criteria.md](decision-criteria.md)）。
- 計画の単価（適用0.3〜0.6/回）の上限側では、14試行がそろう前に停止の線で止まりうる（下の「費用」）。

## 費用

- ownerの決定（2026-11-29、Issue #1871のcomment 7252214904）：P1をClaude Codeだけで、14試行、上限6 USD。新しい台帳で、`priorSpend`は無い（#1871では有料の実行をしていない）。
- `perTrialUsd` 0.8（各試行の`--max-budget-usd`。#1886の最大0.2018の約4倍。分析ではreference 9,234 byte・`review-method.md`・コードを読む）、`safetyMarginUsd` 0.3（停止の線5.7）、probe 0.6。
- 計画：適用0.4、非適用0.22（#1886の変更の平均0.166）、翻訳0.05（#1886の0.045）、probe 0.35（#1886の0.2954）。合計4.17 USD。見込み3.09 USD。
- 最後の試行（`dry-run.mjs`の`lastTrialPlan`）：最悪（翻訳が最後）でその前の計画は4.12、+ 0.8 = 4.92 ≤ 5.7（余り0.78）。probeを2回使うと5.27 ≤ 5.7。ただし計画の単価の上限側（適用0.6/回）では、最後の試行の前が5.32になり、+0.8で停止の線5.7を超えるので、最後の試行を始められない（`order.mjs`の費用の線で止まり、止まった時点の結果を報告する）。

## dry run（2026-11-29、v0.5.148の本物のtarball、`--runs-root /var/tmp/r1871`）

19項目すべて合格：`pinnedTarballs`、`fixturesInstalled`、`caseNeeds`（依頼の対象のfileと中身）、`startWorktree`（branch `test/1871-trial`、HEAD・ASC CLI・`CLAUDE.md`・`context.json`が同じ、worktreeが空）、`sameRuntimeVersion`、`runOrder`、`priorSpend`、`budget`（計画4.17、見込み3.09、停止の線5.7、`breakEvenPerTrialUsd` 0.35 ≥ `plannedPerTrialUsd` 0.29、`lastTrialHeadroomUsd` 0.78）、`levelFlags`（各試行の`--max-budget-usd` 0.8、probe 0.6）、`confinedLayout`、`fixtureDenied`、`runsRootTmpDir`、probe 43操作等。計画は14試行（apply 6、nonapply 6、negative 2）とprobe 1回で、すべての試行を始められる。

最初の版は依頼のidが長く（`a-impact-report`等）、`runsRootTmpDir`だけが不合格だった（`/var/tmp/r1871/R-a-impact-report-1/tmp/claude-502`が44 byteを超える）。idを短くして（`a-rep`等）通した。

モデルを呼ばない採点の確認：`score.mjs`の`caseChecks`に合成の記録を渡し、worktreeの下と`managed-runtime/`の下のreferenceのReadが`expectReadsAll`に、非適用でのReadが`forbidReadsOk`の不合格に、分析の依頼での試験fileの作成と、`n-word`の`src/billing/`・`n-css`の`README.md`への書込みが`writeOk`の不合格に、`n-word`の`src/users/messages.ts`（worktreeの下を含む）への書込みが合格になることを確かめた。

## 手順（固定から）

#1886の設定のREADMEの「手順」と同じで、値だけが違う：`EV=docs/evidence/1871-ad-reference-p1/config`、`ROOT=/private/var/tmp/asc-eval-1871`、`RUNS=/var/tmp/r1871`、`LEDGER=$ROOT/ledger/ledger-1871.jsonl`、`TGZ=<scratch>/rel148/agent-skill-chain-0.5.148.tgz`（sha256 `1e456e767dbcd96bba676f7c5bf87d99cc7369d02f947ebd81fc0f6c1b9fbe4b`）。目印fileは`markers.mjs create|remove <repo-root>`（この測定ではこのworktree）で作って消す。token fileは中身を表示せず、`CLAUDE_CODE_OAUTH_TOKEN`としてenvで渡すだけである。生の記録（`$RUNS`、`$ROOT`）はcommitしない。

## 限界

- #1886・#1877・#1866・#1844の設定のREADMEの「限界」はそのまま残る（試行の前のworktreeはharnessが作る、祖先の`CLAUDE.md`も読まれる、Bashの読込みの数え方の限界等）。
- 依頼は各2回で、値の幅は大きい。適用・非適用の例は計画の7件だけで、他の言い方での発火は測らない。
- 分析の中身（手順1〜9の完了、判断の正しさ）は採点しない（P2、#1872）。回答の目印は報告だけ。
- Codexでの実行は測らない（未確認）。
- 「不要な変更」は、消したfileと空のfileを数えない（`collect.mjs`が`workFiles`のnullを除く。`[\s\S]`は空の文に当たらない）。消したfileは結果のREADMEで別に報告する。
- 「読まない」の広い数え方は偽陽性に偏る（`grep -r`は隠しdirectoryも探す、中身の分からない出力）。厳しく数えた値を並べる。Grepのtoolの出力は読込みに数えない。
- `a-rep`は1つの機能の中の段の間の影響で、入口の「機能間」に当たるかは際どい。
