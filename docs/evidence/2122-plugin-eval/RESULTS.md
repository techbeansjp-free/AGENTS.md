# #2122 `claude plugin eval`の有償実行の結果（「あり」armのみ）

開発時の検証資料であり、配布対象に含めない。計画・case・指標の定義は[README.md](README.md)。N＝各case 3回で、率は主張しない。

## 結論

- (a) 選択：正例`perf-b2`で`user-journey-acceptance`が3/3回呼ばれ、負例2件（対象外・簡単な依頼）では6回とも呼ばれなかった。
- (b) 本文・referenceへの到達：未測定。
- (c) 遵守：`perf-b2`のllm grader（haiku）で2/3回合格。
- 費用0.370 USD（上限2 USD）、壁時計102秒、tokenは未計測。寄与（Δ）は測っていない。
- 推奨は**併用**。Skill選択の回帰はplugin evalへ移し、配布形・hook・権限・fixtureを含む確認は自前のharnessに残す（[推奨](#推奨併用)）。採否はownerが決める。

## ownerの承認と実行条件

- ownerの承認（2026-12-05、coordinatorの会話での明示回答）：#2122の有償実行は「ありの側だけ、上限2 USD（推奨）」。承認は1回分で、上限到達・途中失敗で再実行や追加費用が要る場合は実行せずに報告する。
- 実行：2026-12-05 22:05:56〜22:07:40 +0900（`results.json`の`startedAt`は2026-12-05T13:05:58Z、`durationSeconds` 102）。実行条件は実行前に固定した（13:05:37Z）。
- Claude Code 2.1.336。対象commit 517cbd6d9（`skills/`のtree `5d919a05117d1c753b6b37251a157902777dab8c`）。`build-plugin.mjs`で17個のSkillを`plugin/skills/`へコピーした版。
- コマンド（`plugin/`で実行。出力はrepoの外へ書き、パスを伏せてから`results.json`だけをここへ置いた）：

```sh
CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" \
env -u CLAUDECODE -u CLAUDE_CODE_SESSION_ID -u CLAUDE_CODE_CHILD_SESSION \
  -u CLAUDE_CODE_MESSAGING_SOCKET -u CLAUDE_CODE_MESSAGING_TOKEN \
  -u CLAUDE_CODE_SESSION_ATTENDED -u CLAUDE_CODE_CHILD_NOTES_DIR \
claude plugin eval . --trust-plugin --no-publish --ablation none --max-cost-usd 2 \
  --runs 3 --model sonnet --judge-model haiku \
  --output-dir <外> --json <外>/results.json --report <外>/report.html
```

- 認証：評価用のOAuth token（`claude-oauth-token-alt`）を環境変数で渡した。公式docs（plugin-evals「prompt.md fields」の`env`）では、子のrunはmodel providerの認証変数と大半の`CLAUDE_CODE_*`を親のshellから受け継ぐ。`env -u`で外したのは、このrunを起動したClaude Codeのsession固有の変数（session ID・messaging等）で、認証の変数ではない。tokenの中身は読まず、記録していない。
- 実行前に確かめたこと（`claude plugin eval --help`と公式docs）：`--ablation none`は「あり」の1armだけを走らせる正しい書式で、`none`では`tool_used: Skill`も採点から除かれない。`--max-cost-usd`は実行全体の定価換算の推定費用に対する上限で、各runの開始前に確かめる（始まったrunは終わるので、concurrency 1ではrun 1回分まで超えうる）。subscriptionの利用枠への上限ではない。
- 終了コード1：`--threshold`既定1.0を下回ったcase（`perf-b2` 0.83）があったため。`partial: false`（上限・認証・中断による打切りなし）。再実行はしていない。

## 結果（指標ごと）

| 指標 | case | 結果 | 状態 |
| --- | --- | --- | --- |
| (a) 選択：正例で呼ばれる | `perf-b2` | `Skill`で`user-journey-acceptance`が3/3回呼ばれた（`input_match`は`"skill":"…user-journey-acceptance"`の形で一致した） | 測定 |
| (a) 選択：対象外の依頼で呼ばれない | `desktop-n6-not-used` | `user-journey-acceptance`の呼出し0/3回（3回とも合格） | 測定 |
| (a) 選択：簡単な依頼でどのSkillも呼ばれない | `simple-n7-not-used` | `Skill`の呼出し0/3回（3回とも合格、各1 turn） | 測定。ただし呼出しが一度も無かったので、`input_match`を省いた`tool_used`が任意のSkillに一致するかは未検証のまま |
| (b) SKILL.md本文・referenceへの到達 | — | 測っていない。`results.json`にtool呼出しの列は無く、traceは`--keep-temp`無しでは実行後に消える（`tracePath`の先は残っていない）。`perf-b2`の回答に「スキルの手順では、測る前に…確認する」とあり本文が届いた形跡はあるが、referenceの`Read`は確かめていない | 未測定 |
| (c) 遵守（`perf-b2`のllm grader） | `perf-b2` | 2/3回合格（judge 3票：PASS PASS PASS／FAIL FAIL PASS／PASS PASS PASS）。不合格の回も、回答の末尾で目標値と「誰が・どの端末・回線・データ量・時間帯で」を尋ね、仮定も示していた。judgeの判定と手読みが食い違う境界例として記録するが、採点は書き換えない | 測定（judge判定） |
| (c) 遵守（他のcase） | — | 対象外 | 未実施 |

- 寄与（Δ）は測っていない（`--ablation none`）。「あり」での(a)の合格は、Skillが無いときとの差を示さない。(c)の2/3も同じで、Skillの寄与ではない。
- 3caseともBash無し・空のworkspaceなので、`perf-b2`は測定そのものはしていない（回答は「測れない」と述べてBashかコードの場所を求めた）。#2089ではfixture Pを実際に測らせており、条件は同じではない。

## 費用・token・時間

| 項目 | 値 |
| --- | --- |
| 実費（定価換算の推定、`costUsd`） | **0.370 USD**（上限2 USD）。run 9回の`costUsd`の合計と一致 |
| うちjudge（`judgeCostUsd`の合計） | 0.0011 USD（`perf-b2`の3回×3票、haiku）。公式の説明では全体の`costUsd`はjudgeを含み、全体はrun単位の`costUsd`の合計と一致するので、run単位の値もjudgeを含むと読める。agentは約0.369 USD |
| case別（run 3回の合計） | `perf-b2` 0.176、`desktop-n6-not-used` 0.116、`simple-n7-not-used` 0.079 USD |
| token | **未計測**（`results.json`・reportにtokenの列が無く、traceは消えた） |
| 壁時計 | 実行全体102秒（runの合計101秒。`perf-b2` 各18〜19秒、`desktop-n6` 10〜12秒、`simple-n7` 4〜5秒） |
| turn | `perf-b2` 7・7・6、`desktop-n6` 5・4・4、`simple-n7` 1・1・1 |

見積り（README、「あり」のみで約$0.6〜1.8）より低い。1runは0.026〜0.060 USDで、公式例の約$0.07/runを下回った。

## 秘密情報の確認

`results.json`・`report.html`に、token（`sk-ant`・`oat01`・40字以上の英数字列等）と`CLAUDE_CODE_OAUTH_TOKEN`の文字列が無いことを確かめた。`results.json`は手元の絶対パス（worktreeの位置）を`<worktree>`に置き換えて置いた（置換前sha256 `900465d3220933c8379390c9b3e5563c14065ae93ff063fac467fa4bdfd57aa6`）。`report.html`（30,418 bytes、sha256 `3dec7dc71ba376117e58c0fa81967740ad9bf54513bdf693b1a7311f18581d1a`）は同じ内容の表示なのでcommitしない。traceは残っていない。

## 自前のharness（#2089・PR #2114、`docs/evidence/2089-perf-complaint-realhost/`）との比較

#2089の数値は、mainの`docs/evidence/2089-perf-complaint-realhost/RESULTS.md`（commit ba0d90566）から引いた（このbranchのbaseより後にmainへ入ったため、branchの中には無い）。条件が違う（本実行はBash無し・空のworkspace・最大8 turn、#2089はfixtureを実際に測らせた）ので、費用と時間の行は同じ物差しではない。

| 観点 | `claude plugin eval`（本実行） | 自前の実Hostハーネス（#2089） |
| --- | --- | --- |
| 費用（条件が違う） | 0.370 USD／run 9回（1回0.026〜0.060） | 1.735 USD／試行10回＋probe 2本（試行1回0.073〜0.139、probe計0.639） |
| 所要時間（実行。条件が違う） | 102秒 | 試行の合計386秒（A 197＋B 189）＋probe |
| 準備 | wrapper・3case・READMEで、最初のcommitから実行可能まで約2時間（commit時刻16:20〜18:09。レビューの往復を含む概算） | 計画の固定・fixture・採点器・dry run・probe・台帳。#2116の背景のとおり時間の大半を占めた（同じ尺度の計測は無い） |
| (a) 選択の判定 | `tool_used`で機械的に判定。手読み不要 | traceを手で読んで判定（`decision-criteria.md`） |
| (b) 本文・referenceの到達 | 既定では測れない（traceが残らない。`--keep-temp`か別graderが要る） | SKILL.md・referenceの`Read`まで数えた |
| (c) 遵守 | llm judge（haiku 3票）。境界例でjudgeと手読みが食い違った | 手読み |
| 隔離 | run毎の一時HOME・workspace・設定が標準 | 自作（install・guard・sandbox確認） |
| ASCの配布形（AGENTS.md・`.claude/skills`の入口・SessionStart hook） | 再現できない（project設定は読まれない）。pluginのSkillを直接載せた | tarballを導入して再現 |
| hook・委任記録・偽gh・実Hostの権限 | 再現できない（hookはpluginが持つものだけ） | probe・偽gh・台帳・guarded-runで再現 |
| fixture（遅い開発サーバー） | 本実行では無し（Bash無し）。scaffold＋Bash許可で可能かは未確認 | 実際に起動して測らせた |
| 寄与（あり／なし） | `with-without`で標準（本実行は未実施） | v0.5.288とv0.5.289の比較で実施 |

結果の比較（同じB2の依頼）：plugin evalでは`user-journey-acceptance`の呼出しが3/3、質問・仮定の判定がjudgeで2/3。#2089のB（v0.5.289）はSkillの読込みが2/2、基準を満たしたのは1/2。条件（配布形・Bash・fixture）が違うので、率を並べて優劣は言わない。

## 推奨：併用

- **plugin evalへ移す**：descriptionの変更によるSkillの選択（トリガー）の回帰。正例・負例とも`tool_used`で機械的に判定でき、本実行では1回0.03〜0.06 USD、全体で2分以内だった。手読みと計画の固定が要らない。ただし、`input_match`を省いた`simple-n7`型のgraderは、呼出しを拾う陽性の確認がまだ無い。またpluginに載せた形での選択が、配布形（入口・名前空間）での選択の代わりになるかは未検証である。
- **自前のharnessに残す**：ASCの配布形（AGENTS.md・入口・hook）での選択、hook・委任・偽gh・実Hostの権限（#1919 S4のような安全性の反例）、fixtureを使う実測、(b)の到達の確認。plugin evalではこれらの環境を与えられないか、本実行で確かめていない。
- **plugin evalだけにしない理由**：配布形とhookを含む確認が抜ける。
- 残る未確認：`with-without`でのΔ（「なし」armで組込みSkillが呼ばれるか）、tokenの記録、`--keep-temp`でのtrace（(b)）、scaffold＋Bashでのfixture。どれも追加の有償実行が要るので、本承認の範囲では実行していない。

採否（今後のSkill選択の確認をplugin evalへ移すか）はownerが決める。ここに書いたのは推奨である。
