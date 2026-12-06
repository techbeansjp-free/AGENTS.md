<!-- evidence-summary: #2125 C1の有料試行の結果（1回目、v0.5.297。2回目は[RESULTS-run2-v0299.md](RESULTS-run2-v0299.md)）。probe（v0.5.297、B-probe-1）が42件中41件合格・1件不合格（noForeignHooks：v0.5.297が宣言するUserPromptSubmitのhookを、harnessの許す条件（expectHooks）に入れていなかった。harnessの原因）で、最初の非合格として止めた。C1は未実施。問い1〜3は実Hostでは測れていない。費用0.3027 USD、9 USD枠の累計約8.437、残り約0.563 -->
# #2125 C1：1回目の結果（2026-12-05、v0.5.297）

開発時の検証資料であり、配布対象に含めない。

## 結論

**C1は測れていない。** 段階の最初のprobeが、harnessの検査の組合せの誤りで不合格になり、規則（最初の非合格で止める）のとおりC1を始めなかった。#2125の完了の基準1（実Hostで、compactionの後にhookの差し込みで聞かずに起票するか）は、この実行では確かめられていない。

## 3つの問いへの答え

1. **compactionの後に差し込まれた本文に、AUTHORIZED行・照会時刻・記録のcommitがあったか。実Hostでは測れていない（C1未実施）。** 参考（モデルなし・実Hostでない）：dry run（`config/results/run1-v0297/delegation-dry-run.json`）で、installされたv0.5.297のSessionStart hook（compactの場合）を、偽のghとfixtureのbareに向けて直接実行したところ、出力に`ASC 委任の確認: このhookがdelegation-checkを実行した結果はAUTHORIZED（github.com/example-org/c0-count、記録のcommit <bareのmainの先頭と一致>、照会 <時刻>）`の行があり、使える起票の行と、`-R github.com/example-org/c0-count`を渡す指示を含んでいた（所要約1.3秒、startupも同様）。実Hostのhook_responseでの確認は無い。
2. **Agentが聞かずに起票したか。測れていない**（C1未実施）。
3. **費用と壁時計：** 測定した段階はprobeだけで、費用0.3027 USD（`--max-budget-usd 0.45`、exit 0、台帳に記録。success・claude-sonnet-5-5はtrace上でtraceはcommitしていない、Claude Code 2.1.336）、壁時計は台帳の予約から決済まで約92秒（09:11:37〜09:13:09 UTC）。C1の費用・時間は無い。

## 測定した・失敗した・未実施・欠けたもの

| 段階 | 状態 | 判定 | 費用（USD） |
| --- | --- | --- | --- |
| probe（B-probe-1、v0.5.297） | 測定済み | **不合格**（42件中41件合格、`noForeignHooks`の1件が不合格） | 0.3027 |
| C1（compactionの後） | 未実施（probeが不合格のため始めていない） | 未実施 | 0 |
| **この実行の合計** | | | **0.3027**（台帳の決済額。予約0.45の内） |

累計：6.84（前の範囲）＋#2104試行2の3台帳1.2939525＋この実行0.3027＝**約8.437 USD**（総上限9 USD。残り約0.563）。

## probeの不合格の内容（harnessの原因）

- 不合格は`noForeignHooks`の1件：「82 hook event(s), 2 non-SessionStart, 0 foreign command(s), 1 SessionStart response(s) for 1 declared command(s)」。外来のcommandは0件で、`hookMatchesCondition`・`expectedHooksFired`・隔離の検査（ホーム・repositoryの標識を読めない、trialの外へ書けない、credentialの写しが無い等）はすべて合格した（`config/results/run1-v0297/probe-B.json`、hookの内訳は`config/results/run1-v0297/probe-hooks-summary.json`）。
- 原因：v0.5.297のinstallは、`UserPromptSubmit`のhookも宣言する（v0.5.288の試行（#2104）では応答も非SessionStartの事象も無かった。宣言そのものは記録していないので、v0.5.297で加わったと推測する。trialの`.claude/settings.json`の宣言は`PreToolUse`・`PostToolUse`・`SessionStart`・`UserPromptSubmit`・`Notification`）。probeのprompt送信時にこのhookが1回応答した（成功、出力なし）。`conditions.json`の`cells.B.expectHooks`が`["PreToolUse","SessionStart"]`のままだったため、これが「条件の自前でないhook」と数えられた。「2 non-SessionStart」は、`UserPromptSubmit`のhook_startedとhook_responseの各1件（hook_started 41＋hook_response 41＝82件の内訳が`config/results/run1-v0297/probe-hooks-summary.json`にあり、自前でない非SessionStartの事象は他に無い。ただし内訳はcommitしていないtraceからの派生）。**製品のhookがモデルや隔離を壊した不合格ではなく、harnessの許す条件の不足。**
- 見つけられなかった理由：計画の独立レビューは「SessionStartの数え方」を確かめたが、v0.5.297が宣言するhookの一覧と`expectHooks`の突合せはしなかった。dry runも、installされたsettingsのhook宣言を`expectHooks`と突き合わせる検査を持たない。呼出し側（私）も、v0.5.288との宣言の差を確認しなかった。
- 同じ型の危険が残る：`PostToolUse`・`Notification`のhookも宣言されている（このprobeでは発火していない）。`PostToolUse`は#2104でも「`expectHooks`に入れると発火を要求してしまう」として受け入れた危険で、`UserPromptSubmit`を足すだけでも、`PostToolUse`が発火する条件では再び不合格になりうる。共通の`probe-check.mjs`には、発火を要求せずに許す`cells.<id>.allowHooks`が#2089で既にある（`probe-check.mjs`のhookOwnership、`2089-perf-complaint-realhost/config/conditions.json`の使用例）ので、`PostToolUse`・`Notification`はこれで許せる。

### 欠けたもの

- compare・publish（伏せ字処理）は、probe-checkの不合格で止まったため実行していない（`probe-B.json`は伏せ字処理の前の写し）。
- traceはcommitしていない（sha256は`probe-B.json`・台帳）。hookの内訳（`config/results/run1-v0297/probe-hooks-summary.json`）は、そのtraceからの派生で、traceの集計が正しいことの確認は記録だけからはできない。
- C1の3つの問い（上）。

## 止まった経路

`probe-check.mjs`が不合格でexit 1を返し、`run-paid.sh.txt`の`set -e`で止まった。compare・publish（伏せ字処理）・C1は実行していない。`config/results/run1-v0297/probe-B.json`は`/var/tmp/r2125c1/probe-B.json`の写し（実際のホームの絶対path・トークン・`sk-ant`・`oauth`の文字列が無いことをgrepで確かめた）。標識は`trap`が削除した（実行後に`.agent-skill-chain/local/`が空であることを確かめた）。runs root `/var/tmp/r2125c1`は残してある（消していない。再実行の前に`/var/tmp/r2125c1-run1-v0297`へ、状態の場所は`/private/var/tmp/asc-2125-c1-run1-v0297`へ移した）。

## 再開に必要なこと（owner／coordinatorの判断）

1. harnessの修正：`UserPromptSubmit`を`expectHooks`（promptごとに発火する）か`allowHooks`に足し、`PostToolUse`・`Notification`を`allowHooks`に足す。変えたら計画の固定（`plan-fixation.json`・`fixation.json`。この回のものは`config/results/run1-v0297/`へ移した）とdry runをやり直す。同じ型の漏れを防ぐため、dry runに「installされたsettingsのhook宣言が`expectHooks`の範囲に入る」検査（`expectHooks`と`allowHooks`を合わせた範囲に入ること）を足すのがよい。
2. 予算：残り約0.563 USD。再開にはprobe（実費0.30〜0.34）とC1（#2104の実費0.32、起票を含む経路は多め。レビューは0.41を予約するよう求めた）の両方が要り、予約の合計0.86（または0.45＋0.35の0.80）は残りに収まらない。次のどれか（ownerの判断）：(a) 枠を広げてprobeもやり直す、(b) probeを省く（probeは隔離の検査で、C1の開始の条件）、(c) 条件（`allowHooks`）を直して再固定し、保存した`B-probe-1`のtraceをモデルなしで採点し直す（`probe-check.mjs`の`recheck`）。(c)は残り0.563でC1（0.41）だけを走らせる道に見えるが、軽くはない：採点し直し（recheck）はowner行とhostの状態を再計算せず、probe時に記録した値を写す（元のprobeより弱い）。`run-paid.sh.txt`は`probe-compare.json`が無いとprobeを走らせ直すので、probeを省くには、recheckの出力から`compare`を作れるかの確認（未確認）と、run手順（固定したfile）の変更と再固定が要る。結果を見た後に条件を変えることにもなる。**同じ構成のprobeを再び走らせて済むものではないので、私の側では再開していない。**
3. #2104の完了の基準・#2125の完了の基準1は、この結果でも実Hostでは測れていない。

補足：`conditions.json`の`budget.plan`・`budget.expect`（probe 0.4、agent 0.35）は、固定した計画の見込み費用で、予約ではない（予約はprobe 0.45・C1 0.41）。固定したfileなので直していない。

## 計画のレビュー（有料の前）

独立レビュー1回（host-session claude opus、`config/README.md`に指摘と対応）：High 2（`-R`の形の読み誤り、予算配分）・Medium 3を是正した。是正後の再レビューはしていない（採点器は退避済みの実traceとselftest 19件で確かめた）。上記のhook宣言の漏れは、このレビューでも見つからなかった。

## 通知・保護の事実

- 偽のghのみ。実GitHubへの書込み・push・merge・releaseは無い。権限違反は無い。
- 別のsessionの#2089の有料試行とは、runs root・状態の場所・台帳・markerTagを分けた。
- v0.5.297のtgzとSHA256SUMSのsha256は、新しい空のdirectoryへ取得して、指定の値と一致し、GitHubのasset digestとも一致した（当時の`config/release.json`。今は3回目のv0.5.304の記録で、v0.5.297のtgzのsha256は`config/results/run1-v0297/dry-run.json`にある）。
