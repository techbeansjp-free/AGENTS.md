<!-- evidence-summary: #1973段2bの測定の設定（段2の設定をextends）。A・B'（id B）・B''（id C）、G3・G4・C0×3回。採点の版2（段2のscore/を固定してimport） -->
# #1973段2bの測定の設定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

計画（測る前に固定した規則）・dry run・停止は[段2bの記録](../README.md)、判定の規則は[`decision-criteria.md`](decision-criteria.md)。

## file

| file | 内容 |
| --- | --- |
| `conditions.json` | `extends`で段2の設定（`../../1973-artifact-source-stage2/config`、さらに#1932）を使う。変えるのは条件（A・B'＝`B`・B''＝`C`）、セル`C`、probeの条件、予算（ownerの上限20 USD）、固定するfile（`fixedExtra`）、dry runの差の一覧 |
| `release.json` | Aのtarball（v0.5.227、段2と同じ）とB'・B''のcandidateのsha256 |
| `run-order.json` | 回ごとに条件の順を回す（1回目A・B・C、2回目B・C・A、3回目C・A・B） |
| `decision-criteria.md` | 判定の規則（段2の規則をA対B'・A対B''の2組に当てる） |
| `followup/followup.mjs` | 段2のfollow-upをsha256で固定してimportする（写さない） |
| `score/measure.mjs` | 採点の版2の正しさ：表の行のcode spanのbacktickを除いて、段2の`correctness`で採点する |
| `score/decide.mjs` | 採点の版2の判定：段2の`scoreTrial`・`verdictOf`を固定してimportし、正しさ（版2）とh4の入力token（全ての結果のeventの和）を置き換え、2組の判定と段ごとの到達を出す |
| `results/` | dry runの記録（`dry-run.json`・`dry-run.txt`・`start-check.json`・`tarball-diff.txt`・`stage2-rescore-v2.json`）、固定の記録（`fixation.json`） |

`cases.json`（依頼文）は段2のものを継承する（このdirectoryに置かない）。

## 固定

（`fixation.mjs init`の後に、固定のcommitをここに書く）
