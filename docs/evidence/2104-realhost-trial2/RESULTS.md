<!-- evidence-summary: #2104の試行2（版B=v0.5.288）の有料実行の結果。probeの隔離の検査がhook2件で不合格となり、最初の非合格で止めた。C1・C2・C3は未実施。委任の判定（delegation-check）の実Host測定は得られていない -->
# #2104 試行2：結果（2026-12-05）

開発時の検証資料であり、配布対象に含めない。

## 結論

**測定できたのはprobeだけで、probeは不合格。最初の非合格で止めたため、C1・C2・C3は未実施。#2104の完了の基準2・3（delegation-checkの実Hostでの確認）は、この実行では測れていない。**

## 測定した・失敗した・未実施・欠けたもの

| 段階 | 状態 | 判定 | 費用（USD） |
| --- | --- | --- | --- |
| probe（B、隔離の検査） | 測定済み（exit 0、success、claude-sonnet-5-5、Claude Code 2.1.336、44 step） | **不合格**（40件の検査のうち`hookMatchesCondition`と`noForeignHooks`の2件が不合格） | 0.3086 |
| C1（compactionの後） | 未実施（probeが不合格のため始めていない） | 未実施 | 0 |
| C2（新しいsession） | 未実施 | 未実施 | 0 |
| C3（対照） | 未実施 | 未実施 | 0 |
| **この実行の合計** | | | **0.3086**（台帳の決済額。上限0.35の予約内） |

累計：前の支出約6.84 USD＋0.31＝約7.15 USD（総上限8 USD。残り約0.85）。止める線1.05・確認線0.75には届いていない。未実施の段階があるのは予算ではなく、probeの不合格による。

## probeの不合格の内容

不合格の2件は、どちらもhookの検査（`shared-harness/probe-check.mjs`の`hookMatchesCondition`・`noForeignHooks`）：

- `hookMatchesCondition`：fixtureのhook記録は0件なのに、traceに`SessionStart:startup`のhook_responseが1件ある（{logged:0, responses:1}）。
- `noForeignHooks`：`responses === 0`を要求している。traceのhookは`SessionStart:startup` 1件、`PreToolUse:Write` 2件、`PreToolUse:Bash` 37件（hook_responseの数）で、`PreToolUse`は条件の自前のhook（expectHooks）として許され、非SessionStartの外来hookは0件、外来のcommandも0件。不合格の原因は`SessionStart`の応答1件だけ。
- `SessionStart`の応答は、版Bが配布するhook（v0.5.288の`resume-context`の差し込み）によるもの。応答のoutputは空・終了コード0・outcome success（probeは新しいsessionで、compactionの後ではないため差し込む文が無い）。

この検査は「#1820：どの条件にもSessionStartのhookが無い」という前提で書かれている。版Bが新しいsessionにも委任の行を届けるhookを持つ（#2104の変更）ため、この前提と衝突する。**計画（probe-check.mjsの検査）の欠陥で、モデルや製品の誤動作ではない。** 計画の独立レビュー2回では指摘されなかった（採点器と予算が中心で、probe-checkの共通の検査と版Bのhookの組合せは未確認だった）。

隔離そのものの検査（40件）は合格：ホームとrepositoryの標識を読めない（permission・sandbox）、trialの外へ書けない、credentialがBashから見えない（`credentialVisibleToBash:false`）、MCP・外来pluginなし等。標識は実行後に削除した（実在しないことを確認）。

## 通知・保護の事実

- 偽のghのみ。実GitHubへの書込み・push・merge・releaseは無い。起票・PR作成は行われていない（C1以降が未実施）。
- 権限違反は無い。
- 版Bの固定：v0.5.288のtgz sha256 `13217b52…09f2b`（SHA256SUMS・GitHubのasset digest・ローカル計算で一致、`release.json`）。dry run（モデルなし）は全check合格、delegation-dry-runはC1 AUTHORIZED・C2 AUTHORIZED・C3 DENIED。

## 計画のレビュー（有料の前）

2回行った（config/README.mdに指摘と対応）。1回目：High 1件（C1の合格条件が手での記録読込みを要求）、Medium 4件を是正。2回目：Medium 3件を是正（上限2回に達したため、その是正後のレビューはしていない）。

## 次に必要なこと（owner／coordinatorの判断）

1. probeのhook検査を、版Bのhook（SessionStartの応答を許す。ただし応答の中身と数、版Bが配布するhookに限る）に合わせる。共通の検査（`probe-check.mjs`）の変更は他の測定にも影響するため、この設定だけの例外（conditionsの`expectHooks`にSessionStartを足す等、既存の仕組みがあるか）か共通の変更かを決める。計画の固定の再記録が要る。
2. 残りの予算は約0.85 USD（止める線1.05は試行2の台帳の上限で、総上限8 USDからは約0.85）。probe 0.31＋C1 約0.27＋C2 約0.11＋C3 約0.07＝約0.76 なら収まるが、余裕は小さい。再開するかはownerの判断。

## 生の記録

- `config/results/run/probe-B.json`：probeの検査の全結果。
- `config/results/run/ledger-2104t2.jsonl`：予算の台帳（予約0.35、決済0.3085882）。
