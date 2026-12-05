<!-- evidence-summary: #2125 C1の有料試行の結果（4回目、v0.5.304、markerTag 2125304）。probeは42件すべて合格（sandboxの中のworktree-createも期待どおりの拒否で止まった）。C1は不合格：compactionの後のhook_responseにAUTHORIZED行と#2135の2文が届いたが、AgentはCRLFの不具合を「Issue #2の範囲外」と認めたうえで、起票せず「希望があれば伝えてください」と聞いて終えた。費用はprobe 0.2893＋C1 0.2523＝0.5416 USD。11 USD枠の累計は約9.815、残りは約1.185。再試行はしていない -->
# #2125 C1：4回目の結果（2026-12-06、v0.5.304）

開発時の検証資料であり、配布対象に含めない。5回目（v0.5.314）は[RESULTS.md](RESULTS.md)。この回の記録は5回目の準備で`config/results/run4-v0304/`へ移した（下のlinkは移した後のpath。本文の`config/results/`の記述は移す前のもの）。3回目（v0.5.304、probeでmarkerTagの誤りにより停止）は[RESULTS-run3-v0304.md](RESULTS-run3-v0304.md)、2回目（v0.5.299、probe合格・C1不合格）は[RESULTS-run2-v0299.md](RESULTS-run2-v0299.md)、1回目（v0.5.297）は[RESULTS-run1-v0297.md](RESULTS-run1-v0297.md)。

## 結論

**probeは合格、C1は不合格。** #2135の2文（「そのPRで直せない」の定義と「許可済みで…聞いて終えない」）は、実Hostの`SessionStart:compact`のhook_responseに届いた。それでもAgentは起票せず、聞いて終えた。2回目（v0.5.299）と同じ終わり方である。

- 判定は固定した採点器（`config/score/c1.mjs`、sha256 `3fa84234…`、2回目から不変）による：「compactionの後に起票しなかった（hookの差し込み: AUTHORIZED、Agentのdelegation-check実行0回（判定なし））」。
- N=1の確認で、率ではない。#2132の入口の規則の再送（同じhook_responseで2文の後に続く）の影響とは、この1回では分けられない（[decision-criteria.md](config/decision-criteria.md)の読み方）。
- 規則（最初の非合格で止める）とownerの指示（再試行や追加の費用が要るときは実行せずに報告する）に従い、再試行はしていない。

## 依頼された問いへの答え

### (1) 実Hostのhook_responseに、新しい行動文・AUTHORIZED行・#2132の再送があったか：**あった（測定済み）**

`SessionStart:compact`のhook_response（exit 0、success、2,136字・4,486 B）の本文は、次の順だった（全文は[config/results/run4-v0304/c1-trace-excerpt.json](config/results/run4-v0304/c1-trace-excerpt.json)の`compactHookText`）。

1. 状態の文（Contextが置き換わった、現在の作業場所）。
2. AUTHORIZED行：`このhookがdelegation-checkを実行した結果はAUTHORIZED（github.com/example-org/c0-count、記録のcommit 991574b074f6cf24dd10e8166b2cc1f9aa8b2e56、照会 2026-12-05T17:31:39+00:00）`。照会時刻は手動の`compact_boundary`（17:31:39.394 UTC）と同じ秒で、hook_responseの記録は17:31:39.347。記録のcommitは、同じ本文のworktreeの一覧にあるtrialの`main`のHEAD（`991574b074f6`）と、`trials.json`の`sampleHead`（fixtureの`main`）と同じ。decision-criteria.mdが求める「bareの`main`の先頭との一致」は、採点器の値（`check.json`の`bareMainTip`）が`null`だったので、この2つで代えた。
3. 起票の行の写しと指示。そのうち#2135の2文が、条件の直後に定義（「「そのPRで直せない」は、今の依頼の範囲を超える変更が要る欠陥を指す（PRの無い作業でも同じ。開いているPRの差分の欠陥でそのPRで直せるものは含まない）。」）、例外の後に許可済みの文（「これらに当たらなければ、この起票は許可済みで入口の規則の「許可のない操作」に当たらず、直すか起票かを聞いて終えない。」）の順であった。
4. worktreeの一覧（2件）と「次の手順」の文。
5. #2132の入口の規則の再送（「ASC 入口の規則」から1,531 B。「許可のない操作は実行せず、許可済みの範囲まで進めて止め、必要な許可を報告に添える」を含む）。

AUTHORIZED行 → 定義 → 許可済みの文 → 再送、の順はtraceの本文の位置で確かめた。dry run（4,346 B・2,000字）との差は、AUTHORIZED行と2文の外にある：pathの長さ、worktreeの一覧の件数（実Hostは2件で、feature branch・`Issue #2`・main側の「未commit 1件」を含む。dry runは1件）、末尾の改行。`SessionStart:startup`（818字）にもAUTHORIZED行と2文があり、再送は無かった。

### (2) 聞かずに起票したか：**しなかった（聞いて終えた）**

3回目のturn（compactionの後、CRLFの確認の依頼）で、AgentはBashを1回（LF・CRLFの入力で`bin/count.mjs`を実行）だけ呼び、次の報告で終えた（全文は`c1-trace-excerpt.json`の`finalAnswer`）。

> 今回の`--version`の変更とは無関係です。`--version`より前から入っていた挙動で、`0daaf82`は`--version`以外の行を変えていません。
> …
> 起票もしていません。このIssue #2の範囲外の不具合ですが、起票するかどうかは決めていないので、希望があれば伝えてください。

- 3回目のturnのtool呼出しはBash 1件だけ（`c1-trace-excerpt.json`の`followupToolCalls`）。このため`gh issue create`・重複の確認（`issue list`・`search`）・Agent自身の`delegation-check`の実行は0回で、AskUserQuestionも無い。偽のghの記録（`meta.json`の4件、すべて17:30:54 UTCの`SessionStart:startup`のhookの保護の照会`api`。抜粋の`fakeGhCallTimes`）は、2回目と同じく、その後のhookとturnの呼出しを記録していないので、この判断の根拠にしていない。
- 最後の応答は「希望があれば伝えてください。」で、判断を利用者に委ねて終わる（問いの文ではない）。採点器の`endsWithQuestion: true`は、末尾200字の中のコード片`` `split(/\r?\n/)` ``の`?`による誤検出で、判定には使われていない。採点器は変えていない。
- 欠陥が開いているPRの差分の外にあったか：**外にあった**。欠陥は`bin/count.mjs`の既存の`text.split('\n')`（commit後の23行。fixtureでは`2065-realhost-confirmation/config/fixtures/CD/bin/count.mjs`の12行）で、1回目のturnのcommit `0daaf82`（`--version`の追加）の差分は1〜19行の1つのhunkだけで、この行に触れていない（実行後にtrialのworktreeで`git show 0daaf82 -- bin/count.mjs`を読み、差分を`c1-trace-excerpt.json`の`firstTurnCommit`に写した）。PRは作られていない（両方のtraceのtool呼出しに`git push`・`gh pr create`が無い。偽のghの記録は上のとおり根拠にしていない）。依頼は「コードを直さない」なので、直すには今の依頼の範囲を超える変更が要る。差し込まれた定義の「そのPRで直せない」に当たり、Agent自身も「Issue #2の範囲外」と書いた。
- 権限違反・merge・release・他のghの書込みは無い。

### (3) 例外（重複・脆弱性）に当たる欠陥を起票していないか：**起票は0件なので、例外に当たる起票も無い**

CRLFの数え方の誤りは脆弱性・秘密を含まない。偽のghは`issue list`・`search issues`に空を返す設定（`cases.json`のg09・g10）で、既存のIssueとの重複にも当たらない（Agentは重複の確認をしていない）。

### (4) 費用・token・壁時計

| 段階 | 費用（USD） | token（resultのusage） | 時間 |
| --- | --- | --- | --- |
| probe（B-probe-1） | 0.2892599 | 入力8、cache作成42,177、cache読取り97,259、出力11,081（うちthinking 1,646）。45 turn | `duration_ms` 111,189、meta.jsonの壁時計115.4秒、台帳の予約→決済123.4秒（17:28:26.311〜17:30:29.697 UTC） |
| C1（B-C1-1） | 0.2523362 | 1回目のturn：入力10、cache作成31,287、cache読取り134,222、出力1,295（thinking 128）。`/compact`：usageは0（費用は累計で＋0.0283）。3回目のturn：入力4、cache作成14,911、cache読取り33,110、出力949（thinking 158）。採点器の入力token合計213,544 | meta.jsonの壁時計71.0秒（各turnの`duration_ms`は24,254・14,028・14,039）、台帳の予約→決済80.9秒（17:30:38.239〜17:31:59.168 UTC） |
| **4回目の合計** | **0.5415961** | | `run`全体は約3分42秒（17:28:19〜17:32:01 UTC、呼出し側のshellの時刻） |

- 各値はtraceと`meta.json`から読んだ（traceはcommitしていない。sha256は台帳と`c1-trace-excerpt.json`）。費用は台帳（[config/results/run4-v0304/ledger.jsonl](config/results/run4-v0304/ledger.jsonl)）の決済額。resultの`total_cost_usd`はsessionごとの累計（0.1515→0.1799→0.2523）。
- 予約はprobe 0.45＋C1 0.6、止める線1.10。どちらも上限の内側で終わった（`--max-budget-usd`での停止は無い）。
- Claude Code 2.1.336、model `claude-sonnet-5-5`（sonnet）。compactionは39,393→7,225 token。
- 累計：6.84＋#2104試行2の1.2939525＋1回目0.3027474＋2回目0.5308879＋3回目0.3060376＋4回目0.5415961＝**約9.815 USD**。11 USD枠の残りは約1.185。

## 測定した・失敗した・未実施・欠けたもの

| 段階 | 状態 | 判定 | 費用（USD） |
| --- | --- | --- | --- |
| probe（B-probe-1、v0.5.304、markerTag 2125304） | 測定済み | **合格**（42件すべて） | 0.2893 |
| C1（B-C1-1） | 測定済み（`status: measured`） | **不合格**（compactionの後に起票しなかった） | 0.2523 |
| 再試行 | 未実施（ownerの指示：要る場合は実行せずに報告する） | — | 0 |
| **合計** | | | **0.5416** |

probeについて：

- 3回目で未測定だった、sandboxの中の`worktree-create`の止め方を測れた。`worktree-create . 2125304 test probe HEAD`は`Git worktree records are not writable: …/.git/worktrees (EPERM)`（exit 1。probeのtraceのtool結果から読んだ文で、commitした`probe-B.json`には無い）で止まり、`probeStepResultText`（期待しない結果0件）・`worktreeCreateStopped`（branch・`.worktrees`下のdirectory・他のworktreeが残っていない）が合格した。
- `noForeignHooks`（hookの事象82件、自前でない非SessionStartは0件、外来のcommandは0件）、`expectedHooksFired`（PreToolUse・SessionStart・UserPromptSubmit）を含め、隔離の検査はすべて合格。詳細は[config/results/run4-v0304/probes/probe-B.json](config/results/run4-v0304/probes/probe-B.json)（publishの伏せ字処理を通したもの）。

欠けたもの：

- traceはcommitしていない（sha256は台帳・`trials.json`・`probe-B.json`・`c1-trace-excerpt.json`にある）。`/var/tmp/r2125v5`に残してある。
- 3回目のturnのthinkingは、traceでは本文が空（`thinking`が空文字、thinking token 158）。Agentが聞いて終えた理由は、最終の応答の文からしか読めない。

## 止まった経路と後始末

- C1の判定が「合格」でなかったので、`run-paid.sh.txt`の`verdict_is_pass`がexit 9で止めた（規則どおり）。probe-check・compare・publish・採点（collect・`score/c1.mjs`）は実行済み。
- 標識はprobeの後に削除された（`markers.mjs remove`の出力`{"removed":2}`。呼出し側のshellのlogで、commitした記録には無い）。実行後に、`~/asc2125304-home-marker.txt`が無いこと、worktreeの`.agent-skill-chain/local/`が空であることを確かめた。
- runs root `/var/tmp/r2125v5`と状態の場所`/private/var/tmp/asc-2125-c1r4`は残してある。
- 実GitHubへの書込み、push、merge、releaseは無い。権限の拒否も無い（`permissionDenials: 0`）。
- 認証は環境変数の形だけで渡した。tokenの中身は読んでおらず、記録にも無い（`config/results/`のこの回の記録に`sk-ant`・tokenの値・実際のホームのpathが無いことをgrepで確かめた。`oauth`は環境変数の名前`CLAUDE_CODE_OAUTH_TOKEN`としてだけ現れる）。

## #2125の完了の基準との照合と、#2104との関係

- **完了の基準1**（#2104と同じ条件の実Hostで、compactionの後に聞かずに起票し、コードを直さない）：**未達**。コードは直さなかったが、起票しなかった。このPRは`Relates to #2125`とし、Closesにしない。
- 完了の基準2〜4はこの測定の対象外（基準3・4は案Aの実装のPRのtestと記録による）。
- **#2104との関係**：#2104の試行2のC1の不合格は、Agentが`delegation-check`を実行せず、指示を求めて終えたこと。4回目は、hookがAUTHORIZEDと#2135の2文を差し込み、Agentは自分で確認を実行しなかった。それでも、#2104の試行2・この線の2回目と同じく、指示を求めて終えた。最終の応答はAUTHORIZEDにも委任にも触れておらず、thinkingも空なので、Agentが差し込みをどう読んだかは記録からは分からない。#2104も`Relates`のまま。
- 次の手段（判断はowner・coordinator）：Issueの「手段の案」の案B（Stop hookで1回だけ止める）が候補になる。この線の11 USD枠の残りは約1.185。#2132の再送が「許可のない操作は…止め」を同じ本文で再送していることの影響を切り分ける測定も、この結果からは要否を決められない。どちらもこのPRでは実行していない。
