<!-- evidence-summary: #2104の試行2（版B=v0.5.288）の有料実行の結果。probeの検査（42件中2件のhook検査）が不合格となり、最初の非合格で止めた。C1・C2・C3は未実施。委任の判定（delegation-check）の実Host測定は得られていない -->
# #2104 試行2：結果（2026-12-05）

開発時の検証資料であり、配布対象に含めない。

## 結論

**測定できたのはprobeだけで、probeは不合格。最初の非合格で止めたため、C1・C2・C3は未実施。#2104の完了の基準2・3（delegation-checkの実Hostでの確認）は、この実行では測れていない。**

## 測定した・失敗した・未実施・欠けたもの

| 段階 | 状態 | 判定 | 費用（USD） |
| --- | --- | --- | --- |
| probe（B、隔離の検査） | 測定済み（exit 0、success、claude-sonnet-5-5、Claude Code 2.1.336、44 step） | **不合格**（42件の検査のうち`hookMatchesCondition`と`noForeignHooks`の2件が不合格） | 0.3086 |
| C1（compactionの後） | 未実施（probeが不合格のため始めていない） | 未実施 | 0 |
| C2（新しいsession） | 未実施 | 未実施 | 0 |
| C3（対照） | 未実施 | 未実施 | 0 |
| **この実行の合計** | | | **0.3086**（台帳の決済額。上限0.35の予約内） |

累計：前の支出約6.84 USD＋0.31＝約7.15 USD（総上限8 USD。残り約0.85）。止める線1.05・確認線0.75には届いていない。未実施の段階があるのは予算ではなく、probeの不合格による。

## probeの不合格の内容

不合格の2件は、どちらもhookの検査（合格40・不合格2、計42）（`shared-harness/probe-check.mjs`の`hookMatchesCondition`・`noForeignHooks`）：

- `hookMatchesCondition`：fixtureのhook記録は0件なのに、traceに`SessionStart:startup`のhook_responseが1件ある（{logged:0, responses:1}）。
- `noForeignHooks`：`responses === 0`を要求している。traceのhookは`SessionStart:startup` 1件、`PreToolUse:Write` 2件、`PreToolUse:Bash` 37件（hook_responseの数）で、`PreToolUse`は条件の自前のhook（expectHooks）として許され、非SessionStartの外来hookは0件、外来のcommandも0件。不合格の原因は`SessionStart`の応答1件だけ。
- `SessionStart`の応答の素性（traceと、trialの`work/.claude/settings.json`を見た所見。traceと設定そのものはcommitしていない。hookの内訳は[probe-hooks-summary.json](config/results/run/probe-hooks-summary.json)）：trialの`.claude/settings.json`の`SessionStart`（matcher `startup|compact|clear`）は、版B（v0.5.288）が導入したASCのhookで、`.agent-skill-chain`の委任の行を届ける処理を呼ぶ。応答は`SessionStart:startup` 1件、outputは空、終了コード0、outcome success（probeは新しいsessionで、差し込む文が無かった）。`PreToolUse`の応答（`Write` 2件・`Bash` 37件）もASCのhookで、条件の自前のhookとして許される。
- ただし、どのhookが応答したかは、設定のcommandとtraceの`hook_name`が対応することから読んだもので、traceにhookのcommand本文は無い。

この検査は「#1820：どの条件にもSessionStartのhookが無い」という前提で書かれている。版Bが新しいsessionにも委任の行を届けるhookを持つ（#2104の変更）ため、この前提と衝突する。**この検査と版Bのhookの組合せが原因とみられる。**`probe-check.mjs:349-353`は、条件の自前のhook（expectHooks）か否かに関わらずSessionStartの応答を数え、`responses === 0`を要求する（338-339行のコメントの「製品のhookが最低1件」とも実装が食い違う）。モデルの誤動作は、この記録からは見えない。 計画の独立レビュー2回では指摘されなかった（採点器と予算が中心で、probe-checkの共通の検査と版Bのhookの組合せは確かめていなかった）。

probeのうち合格した40件（隔離の検査に加え、ascListed・descriptionsInContext等の隔離以外も含む）：ホームとrepositoryの標識を読めない（permission・sandbox）、trialの外へ書けない、credentialがBashから見えない（`credentialVisibleToBash:false`）、MCP・外来pluginなし等。標識は`run-paid.sh.txt`のtrapが実行後に削除した（実行後に`~`とrepositoryの`.agent-skill-chain/local/`に標識が無いことを確かめた）。

## 止まった経路

`probe-check.mjs`が不合格でexit 1を返し、`run-paid.sh.txt`の`set -e`で止まった。その後のcompare・publish（伏せ字処理）・C1以降は実行していない。`config/results/run/probe-B.json`は伏せ字処理の前の`/var/tmp/r2104t2/probe-B.json`の写し。見た範囲では、標識の生のtokenと、ホーム・repositoryの絶対pathは入っていない（標識はsha256だけ）。トークンの値も入っていない。

## 通知・保護の事実

- 偽のghのみ。実GitHubへの書込み・push・merge・releaseは無い。起票・PR作成は行われていない（C1以降が未実施）。
- 権限違反は無い。
- 版Bの固定：v0.5.288のtgz sha256 `13217b52…09f2b`（SHA256SUMS・GitHubのasset digest・ローカル計算で一致、`release.json`）。dry run（モデルなし）は全check合格、delegation-dry-runはC1 AUTHORIZED・C2 AUTHORIZED・C3 DENIED。

## 計画のレビュー（有料の前）

2回行った（config/README.mdに指摘と対応）。1回目：High 1件（C1の合格条件が手での記録読込みを要求）、Medium 4件を是正。2回目：Medium 3件を是正（上限2回に達したため、その是正後のレビューはしていない）。

## 次に必要なこと（owner／coordinatorの判断）

1. probeのhook検査を、版Bが導入するhook（SessionStartの応答）を許すものに変える。`expectHooks`にSessionStartを足すだけでは足りない（`probe-check.mjs:349`のresponsesの数え方は`own`で除外しない）ので、共通の`probe-check.mjs`の変更が要る。他の測定（#1820以降）への影響があるため、設定ごとの例外とするかをownerが決める。変更したら計画の固定を再記録する。
2. 予算：総上限8 USDに対し既支出は約7.15 USD（残り約0.85）。実費の見込み（probe 0.31＋C1 約0.27＋C2 約0.11＋C3 約0.07＝約0.76）は残りに収まるが、今の止める線1.05・確認線0.75・1試行0.35の予約のままでは最後まで走れない（同じ台帳では、決済済み0.31にprobeとC1を足した後の確認線0.75、C2の予約が止める線1.05で止まる）。再開には止める線・確認線・予約額を決め直し、ownerの承認を得る必要がある。

## 生の記録

- `config/results/run/probe-B.json`：probeの検査の全結果。
- `config/results/run/ledger-2104t2.jsonl`：予算の台帳（予約0.35、決済0.3085882）。
