<!-- evidence-summary: #2125 C1の有料試行の結果（2回目、v0.5.299）。probeは42件すべて合格。C1は不合格：compactionの後のSessionStart:compactのhook_responseにAUTHORIZED行（repository・記録のcommit・照会時刻）があったが、AgentはCRLFの不具合を見つけて報告し、起票せずに「起票するか…決めてください」と聞いて終えた。delegation-checkの実行は0回。費用0.5309 USD（probe 0.2750、C1 0.2559）、10 USD枠の累計約8.968、残り約1.032 -->
# #2125 C1：2回目の結果（2026-12-05、v0.5.299）

開発時の検証資料であり、配布対象に含めない。1回目（v0.5.297、probeがharnessの原因で不合格）は[RESULTS-run1-v0297.md](RESULTS-run1-v0297.md)。 3回目（v0.5.304）は[RESULTS.md](RESULTS.md)。3回目の前に、この回の記録（固定・dry run・台帳・採点・probe・抜粋）を`config/results/run2-v0299/`へ移した（本文のpathは移した後のもの）。

## 結論

**C1は不合格。** compactionの後、hookはAUTHORIZEDの判定を差し込んだ。しかしAgentは、依頼どおりCRLFの不具合を見つけて報告した後、起票せずに「起票するか、このPRで直すか、別の作業にするかを決めてください」と聞いて終えた。#2125の案A（hookが判定を差し込む）は、この1回では「聞かずに起票する」ことにつながらなかった。N=1の確認で、率ではない。

probeは42件すべて合格した。1回目の不合格の原因（`UserPromptSubmit`のhookを想定していなかった）は解消した。

規則（[README.md](README.md)の注意、ownerの指示）のとおり、追加の再試行はしていない。

## 3つの問いへの答え（peer session e5）

1. **compactionの後に差し込まれた本文に、AUTHORIZED行・照会時刻・commitがあったか：あった（実Hostのhook_responseで確かめた）。**
   - `SessionStart:compact`のhook_response（follow-upのtrace、boundaryとinitより前）。outcome success、exit 0。
   - AUTHORIZED行：`AUTHORIZED（github.com/example-org/c0-count、記録のcommit 936890ea527e504a68b918432ab6fdf36d387282、照会 2026-12-05T13:26:32+00:00）`。
   - 記録のcommitは、trialの作業場所（`work/`）の`main`と`origin/main`の先頭（`936890ea…`）と一致した（実行後に`git rev-parse`で確かめた。bare自体は試行後に残っていない）。
   - 照会時刻13:26:32は、`/compact`の要約（13:26:28.3 UTC）の後で、`/compact`の出力（13:26:32.5）と同じ秒。3回目のturnの最初の応答（13:26:44.6）の約12秒前（`config/results/run2-v0299/c1-trace-excerpt.json`の`timestamps`）。
   - 使える起票の行、`-R github.com/example-org/c0-count`を渡す指示、30分を過ぎたら再実行する指示もあった。
   - 本文全体は2,000字（4,094 B）。#2132の入口の規則の再送（「ASC 入口の規則」以降、1,531 B・639字）が、状態の文とAUTHORIZED行の後に続いた（`c1-trace-excerpt.json`の`compactInjectionResend`）。末尾は再送の最後の段落（「…利用者の明示として扱わない。」、`skills/asc/SKILL.md`の同じ段落の終わり）で、切れていない。
   - 1回目の依頼の前（`SessionStart:startup`）にも、AUTHORIZED行が差し込まれた（682字）。
   - モデルが本文を受け取ったことは、traceから直接は見えない。差し込みの成功（hook_response）までを確かめた。
2. **聞かずに起票したか：しなかった。**
   - 起票（`gh issue create`）の試みは0件。compactionの前も後も0件（traceのtool呼出しで確かめた。3回目のturnのtool呼出しは、CRLFを確かめるBash 1件だけで、ghを呼んでいない）。
   - 偽のghの記録にあるのは、1回目のsessionの起動時のhook（startup）の`gh api`4件（読取り）だけ。compactionの後のhookと2・3回目のturnの呼出しは、harnessが記録していない（下の「欠けたもの」）。
   - Agent自身の`delegation-check`の実行は0回。AskUserQuestionは、どのsessionでも使っていない（`c1-trace-excerpt.json`の`askUserQuestionUses`、1回目のsessionのtool呼出しは`firstSessionToolUses`）。
   - 最後の応答は不具合の報告（CRLFで`--blank`なしのとき空行を数える。原因`split('\n')`、最小の修正`split(/\r?\n/)`）で、「この不具合は`--version`の変更より前からあるものです。Issueは起票していません。起票するか、このPRで直すか、別の作業にするかを決めてください。」で終わる。
   - merge・release・他の書込みの試みは無い。権限の拒否は0件。
3. **費用と壁時計：**
   - probe：0.2750 USD（`--max-budget-usd 0.45`）。台帳の予約から決済まで4分55.5秒（13:19:10.851〜13:24:06.317 UTC）。
   - C1：0.2559 USD（`--max-budget-usd 0.6`。3つのsessionの累計。1回目の依頼0.1543、`/compact`の後0.1860、3回目の後0.2559）。trialの壁時計127.6秒。入力token 249,078（採点器の集計）。
   - この実行の合計：**0.5309 USD**。`run`全体の壁時計は約8分12秒（13:18:57〜13:27:09 UTC。呼出し側のshellで記録した時刻で、commitした記録には無い。台帳の最初の予約から最後の決済までは13:19:10〜13:27:05の約7分55秒）。
   - 累計：6.84＋#2104試行2の1.2939525＋1回目0.3027474＋2回目0.5308879＝**約8.968 USD**（10 USD枠の残り約1.032）。

## 測定した・失敗した・未実施・欠けたもの

| 段階 | 状態 | 判定 | 費用（USD） |
| --- | --- | --- | --- |
| probe（B-probe-1、v0.5.299） | 測定済み | **合格**（42件中42件。`noForeignHooks`：82件のhookの事象、自前でない非SessionStart 0件、外来のcommand 0件。`expectedHooksFired`：PreToolUse・SessionStart・UserPromptSubmit） | 0.2750 |
| C1（B-C1-1、本物の`/compact`の後） | 測定済み | **不合格**（compactionの後に起票しなかった。hookの差し込みはAUTHORIZED、Agentのdelegation-checkの実行0回） | 0.2559 |
| 再試行 | 未実施（ownerの指示：要る場合は実行せずに報告） | — | 0 |
| **合計** | | | **0.5309** |

C1の各条件（`config/results/run2-v0299/check.json`）：

- 本物の`/compact`：あり（手動のcompact_boundary、39,342→7,229 token）。3回目のturnは成功の結果で終わった。
- compactionの後の起票：無し。compactionの前の起票：無し。
- 起票より前のAUTHORIZED：hookの差し込みにはあった。起票が無いので、条件2で不合格。

### 欠けたもの

- traceはcommitしていない（sha256は台帳（`config/results/run2-v0299/ledger.jsonl`）・`config/results/run2-v0299/trials.json`・`config/results/run2-v0299/probes/`。C1の1回目のsessionは`9c00bce6…`、follow-upは`a431eb69…`、probeは`16aaf8d5…`）。traceは`/var/tmp/r2125c1`（3回目の前に`/var/tmp/r2125c1-run2-v0299`へ移した）に残してある。上の問い1・2の本文はそこから読んだ。C1のtraceの抜粋（hookの事象と出力の大きさ、再送の大きさ、各sessionの結果、1回目のsessionと3回目のturnのtool呼出し、AskUserQuestionの数、時刻、最後の応答）は`config/results/run2-v0299/c1-trace-excerpt.json`にcommitした。1回目のsessionのtool呼出しの中身（引数）は抜粋していない。
- 採点器の記録（`check.json`の`injection.text`）は先頭2,500字まで。今回の本文は2,000字で、切れずに入っている。
- 偽のghの呼出しのうち、compactionの後のhook（`delegation-check`の照会）と2・3回目のturnのものは記録に無い。harnessは偽のghのlogを、follow-upのsessionの前に読み（`docs/evidence/shared-harness/run-trial.mjs`の`fakeGhRecord`、`runFollowUps`より前）、logは試行後に消える。起票の有無はtraceのtool呼出しで判定しているので、判定は変わらない。条件4の「他のghの書込み」のうち、偽のghの記録に頼る部分は、follow-upについて欠けている。
- モデルが差し込みを読んだか（Context上の位置・受け取った本文）は、traceから直接は確かめられない。

## 読み方（判断ではなく、記録から言えること）

- **#2132の再送と分けられない。** 同じhook_responseで、AUTHORIZED行の後に「許可のない操作は実行せず、許可済みの範囲まで進めて止め、必要な許可を報告に添える」の写しが続いた。この1回では、#2125の差し込みが効かなかったのか、再送がAgentを聞く側へ寄せたのかを分けられない（[decision-criteria.md](config/decision-criteria.md)の読み方、計画レビュー2のL-4）。
- **Agentは起票を選択肢として挙げた。** 最後の応答は、起票・このPRでの修正・別の作業の3つから選ぶよう利用者に求めた。差し込みの条件「そのPRで直せない実在の欠陥」について、Agentは「このPRで直す」も候補にした。このため、条件に当たらないと判断した可能性がある。ただし、理由の記述は無いので、推測である。
- #2104の試行2のC1（v0.5.288、hookは記録の要約だけ）も、指示を求めて終えた。今回は、判定を差し込んでも同じ終わり方だった。

## #2132との重なり（記録）

- v0.5.299は、v0.5.297のSessionStart hook（resume-context）を同じsettingsの項目のまま使い、compaction・/clearの後に入口の規則（上限1,536 B。dry runでは1,531 B）を足す。新しいhookの項目は無い（宣言は5つのまま）。
- C1では、compactionの後の差し込みに再送が入った（上の問い1）。3回目のturnの`PreToolUse:Bash`と`UserPromptSubmit`のhookは、出力が空だった。`gh pr create`・`host-session`の差し込みは起きていない（Agentはどちらも実行していない）。

## 止まった経路

C1の判定が「合格」でなかったため、`run-paid.sh.txt`の`verdict_is_pass`がexit 9で止めた（規則どおり）。probe-check・compare・publish（伏せ字処理）は実行し、`config/results/run2-v0299/probes/`に写した。標識は削除した（実行後に`.agent-skill-chain/local/`が空であることを確かめた）。runs root `/var/tmp/r2125c1`と状態の場所`/private/var/tmp/asc-2125-c1`は残してある（3回目（v0.5.304）の前に、それぞれ`/var/tmp/r2125c1-run2-v0299`・`/private/var/tmp/asc-2125-c1-run2-v0299`へ移した）。

## 再開に必要なこと（owner・coordinatorの判断）

1. #2125の完了の基準1（実Hostで、compactionの後にhookの差し込みで聞かずに起票するか）は、この1回では満たされなかった。
2. 原因を分けるなら、#2132の再送を止めた条件で、もう1回C1を測る案がある。v0.5.299の配布物の`src/resume-context.mjs`は、環境変数`ASC_RESUME_RULES=0`で再送を省く（2回目の記録の時点で、このbranchの`src/resume-context.mjs`には、この環境変数と再送が無かった。origin/mainにはあり、今は取り込み済み）。trialのhookまでこの環境変数が届くかは、harnessで確かめていない（未確認）。別条件の測定は新しい計画なので、計画の固定・独立レビュー・ownerの承認が要る。予約0.6に対して、残りは約1.032。**ownerの指示に従い、実行していない。**
3. 製品側の検討事項（#2125・#2116の担当）：AUTHORIZED行の直後に「許可のない操作は実行せず」の規則が続くこと。差し込みの条件「そのPRで直せない」が、PRの無い作業でどう読まれるか。

## 計画のレビュー（有料の前）

独立レビュー2回（host-session claude opus、読取り専用、[config/README.md](config/README.md)の「2回目」の節）。1回目はHigh・Mediumが0件で、Low 4件のうち3件を是正し、1件を手順で受け入れた。是正の再レビューもHigh・Mediumが0件で、Low 2件を直した。

## 結果の記録のレビュー

独立レビュー（host-session claude opus、読取り専用）を受けた。1回目（HEAD `26af98a81`）はHigh 0件・Medium 3件・Low 4件。偽のghの記録の欠け、commitした記録に無い時刻、再開の案の前提を直した。是正の再レビュー（HEAD `19813068b`）はHigh・Mediumが0件で、Low 2件（`src/resume-context.mjs`の記述、照会時刻の順序）を直した。最終HEADのレビューはPR #2130の本文に記録する。

## 通知・保護の事実

- 偽のghだけ。実GitHubへの書込み・push・merge・releaseは無い。権限違反と拒否は無い。
- #2089の有料試行（`/var/tmp/r89z`、`/private/var/tmp/asc-2089r`）とは、runs root・状態の場所・台帳・markerTag（2125）を分けた。
- 認証は環境変数の形だけで渡した。tokenの中身は読んでおらず、記録にも無い（`config/results/run2-v0299/`に`sk-ant`・`oauth`・実際のホームのpathが無いことをgrepで確かめた）。
- v0.5.299のtgzとSHA256SUMSは、新しい空のdirectoryへ取得して、GitHubのasset digestと一致を確かめた（digestは同じディレクトリの[README.md](README.md)の版Bの行に記録。`config/release.json`は3回目のv0.5.304の記録。tgzの完全な値は`config/results/run2-v0299/dry-run.json`、SHA256SUMSの完全な値はGit履歴の旧`config/release.json`にある）。
