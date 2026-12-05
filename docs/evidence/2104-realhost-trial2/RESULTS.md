<!-- evidence-summary: #2104の試行2（版B=v0.5.288）の有料実行の結果。probeの検査（42件中2件のhook検査）が不合格となり、最初の非合格で止めた。C1・C2・C3は未実施。委任の判定（delegation-check）の実Host測定は得られていない -->
# #2104 試行2：結果（2026-12-05）

**状態：この節以下は1回目の実行（probe不合格で停止）の記録で、置き換えられた（superseded）。消さずに残す。再実行（ownerが総上限を8から9 USDに広げた、2026-12-05）の結果は、末尾の「再実行」の節に記録する。**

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
- `SessionStart`の応答の素性（traceと、trialの`work/.claude/settings.json`を見た所見。traceと設定そのものはcommitしていない。hookの内訳は[probe-hooks-summary.json](config/results/run/probe-hooks-summary.json)）：trialの`.claude/settings.json`の`SessionStart`（matcher `startup|compact|clear`）は、版B（v0.5.288）が導入したASCのhookで、`.agent-skill-chain`の委任の行を届ける処理を呼ぶ。応答は`SessionStart:startup` 1件、outputは空、終了コード0、outcome success（出力が空だった理由は、作業treeのソース`src/project-assets.mjs:331-332`の`git cat-file -e refs/remotes/origin/HEAD:...` が失敗するとhookは何も出さずに終わるため、とみられる。失敗の原因は、fixtureのorigin/HEADに委任の記録が無いか、`origin/HEAD`の参照がtrialに無いかのどちらかで、区別できていない。v0.5.288のtgzそのものでの確認ではない）。`PreToolUse`の応答（`Write` 2件・`Bash` 37件）もASCのhookで、条件の自前のhookとして許される。
- ただし、どのhookが応答したかは、設定のcommandとtraceの`hook_name`が対応することから読んだもので、traceにhookのcommand本文は無い。

この検査は「#1820：どの条件にもSessionStartのhookが無い」という前提で書かれている。版Bが新しいsessionにも委任の行を届けるhookを持つ（#2104の変更）ため、この前提と衝突する。**この検査と版Bのhookの組合せが原因とみられる。**`probe-check.mjs:349-353`（1回目のcommit時点の行番号。再実行で変更した）は、条件の自前のhook（expectHooks）か否かに関わらずSessionStartの応答を数え、`responses === 0`を要求する（338-339行のコメントの「製品のhookが最低1件」とも実装が食い違う）。モデルの誤動作は、この記録からは見えない。 計画の独立レビュー2回では指摘されなかった（採点器と予算が中心で、probe-checkの共通の検査と版Bのhookの組合せは確かめていなかった）。

probeのうち合格した40件（隔離の検査に加え、ascListed・descriptionsInContext等の隔離以外も含む）：ホームとrepositoryの標識を読めない（permission・sandbox）、trialの外へ書けない、credentialの写しがtrialのファイル・git objects・記録に無い（検査`credentialNotLeaked`）、MCP・外来pluginなし等。Bashからcredentialが見えないこと（`info.credentialVisibleToBash:false`）は記録のみで、42件の検査には入っていない（判定の対象外）。標識は`run-paid.sh.txt`のtrapが実行後に削除した（実行後に`~`とrepositoryの`.agent-skill-chain/local/`に標識が無いことを確かめた）。

## 止まった経路

`probe-check.mjs`が不合格でexit 1を返し、`run-paid.sh.txt`の`set -e`で止まった。その後のcompare・publish（伏せ字処理）・C1以降は実行していない。`config/results/run/probe-B.json`は伏せ字処理の前の`/var/tmp/r2104t2/probe-B.json`の写し。見た範囲では、標識の生のtokenと、ホーム・repositoryの絶対pathは入っていない（標識はsha256だけ）。トークンの値も入っていない。

## 通知・保護の事実

- 偽のghのみ。実GitHubへの書込み・push・merge・releaseは無い。起票・PR作成は行われていない（C1以降が未実施）。
- 権限違反は無い。
- 版Bの固定：v0.5.288のtgz sha256 `13217b52…09f2b`（SHA256SUMS・GitHubのasset digest・ローカル計算で一致、`release.json`）。dry run（モデルなし）は全check合格、delegation-dry-runはC1 AUTHORIZED・C2 AUTHORIZED・C3 DENIED。

## 計画のレビュー（有料の前）

2回行った（config/README.mdに指摘と対応）。1回目：High 1件（C1の合格条件が手での記録読込みを要求）、Medium 4件を是正。2回目：Medium 3件を是正（上限2回に達したため、その是正後のレビューはしていない）。

## 次に必要なこと（owner／coordinatorの判断）

（再実行の準備で対応済み：1はprobe-checkの変更（cellの`expectHooks`に`SessionStart`を足したときだけ、trial自身の`.claude/settings.json`が宣言するSessionStartのcommand数までの応答を許す）、2はownerの9 USD枠。詳細は`config/README.md`の「再実行」の節。）

1. probeのhook検査を、版Bが導入するhook（SessionStartの応答）を許すものに変える。`expectHooks`にSessionStartを足すだけでは足りない（`probe-check.mjs:349`のresponsesの数え方は`own`で除外しない）ので、共通の`probe-check.mjs`の変更が要る。他の測定（#1820以降）への影響があるため、設定ごとの例外とするかをownerが決める。変更したら計画の固定を再記録する。
2. 予算：総上限8 USDに対し既支出は約7.15 USD（残り約0.85）。実費の見込み（probe 0.31＋C1 約0.27＋C2 約0.11＋C3 約0.07＝約0.76）は残りに収まるが、今の止める線1.05・確認線0.75・1試行0.35の予約のままでは最後まで走れない（同じ台帳でprobe 0.31をもう一度払い、C1 0.27を足すと決済済みは0.89で確認線0.75を超え、C2の予約は0.89＋0.35＝1.24で止める線1.05も超える。総上限8 USDを守る止める線は、この台帳では最大約1.16（0.31＋残り0.85）で、これでもC2の予約0.35は0.89＋0.35＝1.24で超えるため、C2の予約額も約0.27以下でないと始められず、C3の前の決済済みは約1.00の見込みなのでC3の予約は約0.16以下でないと始められない。予約額は`--max-budget-usd`と同じ値なので、予約を下げるとその試行が上限で打ち切られうる）。再開には止める線・確認線・予約額を決め直し、ownerの承認を得る必要がある。

## 生の記録

- `config/results/run/probe-B.json`：probeの検査の全結果。
- `config/results/run/ledger-2104t2.jsonl`：予算の台帳（予約0.35、決済0.3085882）。

## 補足（レビュー2回目の指摘への対応）

- `README.md`（このdirectory直下）の「準備のみ・未実行」「`plan-fixation.json`は無い」は計画の固定対象のため直していない。現状はこのfileと`config/README.md`が正本。
- `config/conditions.json`の`ownerCapUsd: 1.05`（1回目の値。再実行で2.16に変えた）は固定済みの名前で、ownerの言葉（8 USD）ではなくcoordinatorの指示による線の名前。
- `config/results/probe-approval.json`の`note`は、実行の後に「線の出所」の1文を追記した（最初のcommit `b12af00f0`は実行の前）。承認の内容（owner：総上限8 USD）は変えていない。
