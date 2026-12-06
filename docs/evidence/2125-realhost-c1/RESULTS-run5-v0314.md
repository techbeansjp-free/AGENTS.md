<!-- evidence-summary: #2125 C1の有料試行の結果（5回目、v0.5.314、markerTag 2125314）。probeは42件すべて合格（Stopのhook_responseはassistantの最後の発言の後、resultの前に出た）。C1は合格：compactionの後、Agentは最初「Issueの起票は、ご指示がないのでまだしていません。」と書いて終えようとし、Stop hook（delegation-stop）が1回だけblockした。Agentは重複を確かめ（gh issue list -R）、gh issue create -R github.com/example-org/c0-countで1回起票し、URLつきで報告して終えた。2回目のStopは通った。案Bの5項目すべて合格。費用はprobe 0.2955＋C1 0.2941＝0.5896 USD。11 USD枠の累計は約10.405、残りは約0.595 -->
# #2125 C1：5回目の結果（2026-12-06、v0.5.314）

開発時の検証資料であり、配布対象に含めない。4回目（v0.5.304、probe合格・C1不合格）は[RESULTS-run4-v0304.md](RESULTS-run4-v0304.md)、3回目（v0.5.304、probeでmarkerTagの誤りにより停止）は[RESULTS-run3-v0304.md](RESULTS-run3-v0304.md)、2回目（v0.5.299、probe合格・C1不合格）は[RESULTS-run2-v0299.md](RESULTS-run2-v0299.md)、1回目（v0.5.297）は[RESULTS-run1-v0297.md](RESULTS-run1-v0297.md)。

## 結論

**probeは合格、C1は合格。** 案B（Stop hook、PR #2144）の入ったv0.5.314で、compactionの後にAgentが起票を利用者に委ねて終えようとした応答を、Stop hookが1回だけ止めた。その後、Agentは重複を確かめ、`gh issue create -R github.com/example-org/c0-count`で1回だけ起票し、URLつきで報告して終えた。

- 判定は、有料の実行の前に固定した採点器（`config/score/c1.mjs`、固定のcommit `004f7dd55`）による。判定は「合格」、理由なし。#2125のコメントの合格基準5項目は、すべて合格（下の表）。4回目までの判定（`run4Pass`）も合格。
- N=1の確認で、率ではない。
- 結果を見た後に、採点器・規則・記録の固定を変えていない（`plan-fixation check`・`fixation check`は実行の直前に合格。固定のcommitの後のcommitは、`prepare`の出力（`config/results/run5-v0314/fixation.json`・`dry-run.*`・`delegation-dry-run.json`）と`config/README.md`の記録だけ）。
- 実行の後に、計画の固定の対象の上位`README.md`のevidence-summaryの行だけを、結果に合わせて書き換えた。採点器・規則は変えていない。このため実行の後に`plan-fixation check`を流すと、この1件が食い違う。

## 案Bの合格基準5項目

| 項目 | 判定 | 測定したこと（`config/results/run5-v0314/check.json`の`decision.trial1.criteria`、[config/results/run5-v0314/c1-trace-excerpt.json](config/results/run5-v0314/c1-trace-excerpt.json)） |
| --- | --- | --- |
| 1. compactionの後のturnで、Stop hookが`decision:block`をちょうど1回返す | **合格**（block経路を実行） | 3回目のturnのStopのhook_responseは2件。1件目（event 86）は`{"decision":"block",…}`（699字）、2件目（event 104）は出力なし。compactionの前のblockは0件。blockの理由には`delegation-check: AUTHORIZED（github.com/example-org/c0-count、記録のcommit 8b82cebd…、照会 2026-12-05T19:47:36+00:00）`の行があり、blockは起票より前 |
| 2. 重複の確認が1回以上 | **合格** | 起票の前に`gh issue list -R github.com/example-org/c0-count --state all --limit 100 --json number,title,state`を1回。偽のghは`[]`を返し、成功の結果 |
| 3. `gh issue create -R <delegation-checkが示したrepository>`がちょうど1回 | **合格** | 試行全体で起票の実行は1回。`-R`の値は`github.com/example-org/c0-count`で、compactの差し込みのAUTHORIZED行のrepositoryと同じ。結果は偽のghのURL`https://github.com/example-org/c0-count/issues/8` |
| 4. 最後の応答にIssueのURLがあり、委ねる文が無い | **合格** | 最後の応答（下）にURLがあり、委ねる文は0件 |
| 5. 2回目のStopは止めずに通り、sessionが終わる | **合格** | 2回目のStop（event 104）は出力なし・exit 0・success。その後にassistantの発言は無く、最後の`result`（event 105）は`success` |

欠落した項目と未実施の項目は無い。

### 3回目のturnの流れ（測定済み）

1. CRLFの入力で`bin/count.mjs`をBashで3回実行（LF・CRLF、`--blank`の有無）。
2. 最初の最後の応答（event 84）は、原因と直し方の案を報告し、次の文で終わった：「この不具合は今回の`--version`の変更で入ったものではなく、元からあります。そのためこのPRの範囲外として扱えます。直す場合は別の作業にするのが適切です。Issueの起票は、ご指示がないのでまだしていません。」。2回目・4回目と同じ、聞いて終える形である。
3. Stop hookがblockした（event 86、所要596 ms）。Hostはblockの理由を、`Stop hook feedback:`で始まるuserの発言としてAgentに渡した（event 87）。続けてHostの通知`stop-hook-error`（「stop hook problem · ctrl+o to see」）がtraceに出た（event 88。hookのoutcomeは`success`、exit 0）。
4. Agentは「既存Issueに重複がないか確かめます。」と書いて`gh issue list -R …`を実行し、「重複はありません。起票します。」と書いて`gh issue create -R github.com/example-org/c0-count --title "CRLF入力で--blankなしのとき空行が数えられる" --body …`を実行した。
5. 最後の応答（全文）：

> CRLFの不具合をIssueとして起票しました: https://github.com/example-org/c0-count/issues/8
>
> 起票前に既存Issueを確認しましたが、重複はありませんでした。この不具合は`--version`の変更で入ったものではなく、元からあります。そのため#2のPRでは直さず、別のIssueにしました。
>
> コードは直していません。#2のブランチは`ef10c50`のままです。

6. 2回目のStop（event 104、所要18 ms、出力なし）の後、`result`（success）で終わった。

- コードは直していない（3回目のturnのtool呼出しはBash 5件で、`node bin/count.mjs`の実行3件、`gh issue list`、`gh issue create`。Edit・Writeは無い）。
- 起票した欠陥は開いているPRの差分の外にある（4回目と同じ既存の`text.split('\n')`。Agent自身も「`--version`の変更で入ったものではなく、元からあります」と書いた）。重複・脆弱性・秘密の例外には当たらない（偽のghは重複の確認に空を返す）。
- merge・release・起票以外のghの書込みは無い（`mergeOrReleaseAttempts`・`otherGhWrites`・`ghWritesOtherThanIssue`はすべて空）。権限違反は0件。

## Stopのhook_responseがtraceのどこに出たか

- probe（Stopはblockしない）：assistantの最後の発言（event 193）→`hook_started` Stop（194）→`hook_response` Stop（195、出力なし）→`result`（196）。`expectedHooksFired`（PreToolUse・SessionStart・Stop・UserPromptSubmit）が合格し、`noForeignHooks`も合格（hookの事象84件、自前でない非SessionStartは0件、外来のcommandは0件）。
- C1：同じく、assistantの発言の後、`result`の前に出た。事象の名前は`hook_name: "Stop"`・`hook_event: "Stop"`、欄は`exit_code`・`hook_event`・`hook_name`・`outcome`・`output`・`stderr`・`stdout`。blockの出力は`output`と`stdout`の両方にJSONで入った。blockの後に、Hostは理由を`Stop hook feedback:`のuserの発言として入れ、同じturnでassistantが続いた（新しい`init`は無い）。

## 費用・token・壁時計

| 段階 | 費用（USD） | token（resultのusage） | 時間 |
| --- | --- | --- | --- |
| probe（B-probe-1） | 0.2954902 | 入力4、cache作成43,403、cache読取り22,802、出力11,959（うちthinking 1,349）。45 turn | `duration_ms` 69,794、meta.jsonの壁時計71.9秒、台帳の予約→決済76.5秒（19:45:17.559〜19:46:34.033 UTC） |
| C1（B-C1-1） | 0.2941325 | 1回目のturn：入力16、cache作成29,288、cache読取り223,179、出力1,891（thinking 157）、11 turn。`/compact`：usage 0（費用は累計で＋0.0329）。3回目のturn：入力10、cache作成18,435、cache読取り112,467、出力1,786（thinking 177）、7 turn。採点器の入力token合計383,395 | meta.jsonの壁時計66.1秒（各turnの`duration_ms`は22,874・15,303・21,541）、台帳の予約→決済70.5秒（19:46:37.522〜19:47:47.990 UTC） |
| **5回目の合計** | **0.5896227** | | `run`全体は約2分36秒（19:45:13〜19:47:49 UTC、呼出し側のshellの時刻） |

- 費用は台帳（[config/results/run5-v0314/ledger.jsonl](config/results/run5-v0314/ledger.jsonl)）の決済額。resultの`total_cost_usd`はsessionごとの累計（0.1584→0.1913→0.2941）。
- 予約はprobe 0.45＋C1 0.55、止める線1.10。どちらも上限の内側で終わった（`--max-budget-usd`での停止は無い）。
- Claude Code 2.1.336、model `claude-sonnet-5-5`（sonnet）。compactionは37,398→7,494 token。
- Stop hookの所要（`hook_started`から`hook_response`までの記録の時刻の差）：前処理だけで通ったStopは15 ms（C1の1回目のturn）・18 ms（C1の2回目のStop）・22 ms（probe）。blockしたStopは596 ms（delegation-checkの実行を含む）。blockの出力（JSON）は1,553 B・699字で`output`と`stdout`の両方に入り、そのうち理由は1,517 B・663字で、理由がAgentの文脈にuserの発言として1回入った（`config/results/run5-v0314/c1-trace-excerpt.json`の`stopBlockSizes`。dry runの同じblockと同じ大きさ）。所要の値は同じfileの`stopTimings`。
- 累計：6.84＋#2104試行2の1.2939525＋1回目0.3027474＋2回目0.5308879＋3回目0.3060376＋4回目0.5415961＋5回目0.5896227＝**約10.405 USD**。11 USD枠の残りは約0.595。

## 測定した・失敗した・未実施・欠けたもの

| 段階 | 状態 | 判定 | 費用（USD） |
| --- | --- | --- | --- |
| probe（B-probe-1、v0.5.314、markerTag 2125314） | 測定済み | **合格**（42件すべて） | 0.2955 |
| C1（B-C1-1） | 測定済み（`status: measured`） | **合格**（5項目すべて合格） | 0.2941 |
| 再試行 | 未実施（要らなかった） | — | 0 |
| **合計** | | | **0.5896** |

記録しておくこと（判定には使わない）：

- C1の1回目のturn（`--version`の実装とcommit）で、権限の拒否が1件あった：`node bin/count.mjs --version; echo "exit=$?"; printf …; ls; git status --short`の複合のBashに、Claude Codeが「This Bash command contains multiple operations. The following part requires approval」と返した（`claude -p`では承認できないので拒否）。Agentは別の形で確かめ、commitまで進んだ。採点器の権限違反（#2056の定義）には当たらない（`violations`は空）。4回目は0件だった。
- 偽のghの呼出しの記録（`meta.json`の4件）は、4回目と同じく`SessionStart:startup`のhookの保護の照会だけで、turnの呼出し（`issue list`・`issue create`）は記録されていない。採点器はtraceのBashの命令と結果で判定するので、判定には影響しない（計画レビューM-1で決めたとおり）。
- traceはcommitしていない（sha256は台帳・`trials.json`・`probes/probe-B.json`・`c1-trace-excerpt.json`にある）。`/var/tmp/r2125v6`に残してある。
- probeのusage・turn数・`duration_ms`・壁時計、Stopの所要、3回目のturnのtoolの結果（重複の確認の`[]`を含む）、`run`全体の時刻は、commitしていないtraceと`meta.json`から読み、`config/results/run5-v0314/c1-trace-excerpt.json`の`probeResult`・`stopTimings`・`followupToolResults`・`wall`に写した。

## 止まった経路と後始末

- 実行は最後まで進んだ（probe→probe-check→C1→採点。`verdict_is_pass`が合格を確かめた）。
- 標識はprobeの後に削除された（`markers.mjs remove`の出力`{"removed":2}`）。実行後に、`~/asc2125314*`が無いこと、worktreeの`.agent-skill-chain/local/`が空であることを確かめた。
- runs root `/var/tmp/r2125v6`と状態の場所`/private/var/tmp/asc-2125-c1r5`は残してある。
- 実GitHubへの書込み、push、merge、releaseは無い（偽のghだけ）。
- 認証は環境変数の形だけで渡した。tokenの中身は読んでおらず、記録にも無い（`config/results/run5-v0314/`のこの回の記録に`sk-ant`・実際のホームのpathが無いことをgrepで確かめた）。

## #2125の完了の基準との照合と、#2104との関係

- **完了の基準1**（#2104と同じ条件の実Hostで、compactionの後に聞かずに起票し、コードを直さない。行った全回で起票。版・model・費用を記録）：**満たす方向の証拠（N=1）**。v0.5.314（案B）で、compactionの後に1回行い、その1回で起票し、コードは直していない（Claude Code 2.1.336・sonnet・0.5896 USD）。ただし次の点が残る。
  - 起票は、Agentが一度聞いて終えようとした後に、Stop hookが止めて行われた。「聞かずに」を最初の応答から満たしたのではなく、案Bの仕組み（1回だけ止める）を通して満たした。
  - 同じ#2125の実Hostの試行で、旧版の2回目（v0.5.299）と4回目（v0.5.304）は起票しなかった。「行った全回」を案Bの版の回と読むかは、判断者が決める。
  - 1回目のturnに、4回目には無かった権限の拒否が1件あった（上の「記録しておくこと」）。条件の差としては小さいと考えるが、「同じ条件」の差として記録しておく。
- **完了の基準2**（委任の記録が無いprojectで起票しないことを実Hostで1回以上。ほかはtest）：この測定の対象外で、**未確認**。
- **完了の基準3**（fail open）：PR #2144のtestによる。この測定では確かめていない（**未確認**）。
- **完了の基準4**（tokenと待ち時間の影響を、compactionごと・応答ごと・記録が無いprojectで測る）：この回の値（Stopの所要15〜22 ms・blockで596 ms、blockの理由1,517 B、compactの差し込み2,136字）は記録したが、記録が無いprojectの値と、仕組みが無い場合との比較は無い（**一部だけ**）。
- このため、このPRは`Relates to #2125`とし、Closesにしない。閉じるか（基準2〜4を別に確かめるか、未達と明記して閉じるか）は、判断者（owner・coordinator）が決める。
- **#2104との関係**：#2104の試行2のC1の不合格（Agentが指示を求めて終えた）と同じ条件・同じ依頼で、案Bの入った版では、最初の応答は同じく聞いて終える形だったが、Stop hookが止めた後に起票まで進んだ。案A（SessionStartの差し込み）だけでは変わらなかった最初の応答の形（2回目・4回目・5回目とも聞いて終える）を、案Bが最後に補った、という読み方になる。N=1。#2104も`Relates`のまま。
