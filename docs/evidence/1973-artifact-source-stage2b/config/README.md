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

- 固定のcommit：`51fcb1c4c08c63b4c2a525b783c0283264ec9b56`（`results/fixation.json`の`fixedAtCommit`。設定の5file（`cases.json`は段2のもの）と`fixedExtra`の3file（`followup/followup.mjs`・`score/measure.mjs`・`score/decide.mjs`）、段2・#1932の設定の固定file、共通の仕組みのmodule、計37件のsha256）。台帳の`ledgerId` `e9c026f9-2879-45ea-9e19-81b5eb273556`、台帳は`/private/var/tmp/asc-1973-s2b/ledger/ledger-1973b.jsonl`（公開しない）。`run-trial.mjs`が照合する。
- 2026-12-03、`fixation.mjs init`の直前に`gh release list`でAの`v0.5.227`がLatestであることを確かめた。直後の`fixation.mjs check`はok（`differs`なし）。
- 段2の採点・follow-up（`score/decide.mjs`・`measure.mjs`・`choice.mjs`・`sandbox.mjs`・`followup/followup.mjs`）は、このdirectoryの`score/`・`followup/`がsha256で固定し、違えば止まる。
