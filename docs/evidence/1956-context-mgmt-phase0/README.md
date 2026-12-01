# #1956 Phase 0：Hostのモデル主導Context管理の再検証（調査と計画）

[#1956](https://github.com/techbeansjp-free/AGENTS.md/issues/1956)の「依存と未決」に従い、ownerの承認前に行える範囲（既存の公開記録・公式資料の読取りと、評価の計画案）だけを行った。有料のモデル実行・評価試行、外部への送信・書込み、配布物の変更、私的なsession記録の読取りはしていない。モデルの費用は調査用のサブエージェント（公開ページの読取り）だけで、評価の試行は0件。

区別の表記：**確認済み**（この調査で一次資料・コード・記録を読んで確かめた）、**推論**（確認済みの事実からの判断）、**未確認**（確かめられなかった、または確かめていない）。

## 結論（Phase 0）

- **追加の有料対照評価へ進む根拠は、公開記録と公式資料からは得られなかった。** ownerへの推奨は、モデル実行のない段0（ローカル記録の集計）を行い、実害が観測されなければ保留（現行維持）で閉じること。不採用ではない（下記「ownerへの問い」）。
- 論文の主たる対象（モデル主導の選択的圧縮と原本の再取得）は、ASCの標準経路（Claude Code・Codex CLIの対話利用）では**公式に提供されていない**（確認済み、下記「Hostの公式機能」）。このため条件C・Dは評価できず**未判定**とする。不在を理由に不採用とはしない。
- 論文自身の結果でも、ASCの主なモデルに当たるClaude Opus 5.5はモデル主導の圧縮APIをほぼ使わない（APIを使ったタスク4%、他3モデルは42〜53%）。改善の大きい例（GPT-6.1 Solの32K予算で21%→56%）は、ASCの実運用（1M windowで約967K tokenまで圧縮しない）と予算の桁が違う（確認済みの数値からの推論）。
- 公開記録（Issue・PR・評価記録）に、compactionの後の要求・制約・許可の欠落や誤追従を報告したものは見つからなかった（`compaction`を含むIssue・PRの検索で、本Issueを除く16件を確認。未報告は不在の証明ではない）。実害は**未特定**。
- 評価できるのは条件B（Host公式の閾値変更）だけで、これは#1755で費用比較を未実施のままownerの判断待ちになっている事項そのものである。Issueの「依存と未決」どおり、Bだけの比較は自動で承認せず、問いに含める。
- 副次の発見：#1755のコメント（2026-11-21）でCodex 0.171.0のtrust後のhookの発火は確認済みだが、配布物の`skills/asc/references/coordination.md`（21行目）と`v05/USAGE.md`の確認表は「未確認」のままである。製品の変更は本Phase 0の範囲外なので直していない。

## 評価時点の固定

| 項目 | 値 | 区分 |
| --- | --- | --- |
| main | `af84df7906b6cd749355cd2513f32f56d6fac217`（2026-12-02 04:38 JST） | 確認済み |
| 配布版 | release `v0.5.208`（同じcommitを指す。2026-12-01T19:39:47Z公開）。`package.json`の`version`は`0.5.0`で配布版を区別しない | 確認済み |
| tarball | release assetの`agent-skill-chain-0.5.208.tgz`のsha256 `a0ba667313e8707ea9b62dfe5908def26df098c6aa823e87197e159b9c8e2ab0`。手元の`npm pack --dry-run --ignore-scripts`は163 file・346,516 byte・shasum `d25c09ff40dc1d06964e7bb8761c2b35209d7696`（prepackを実行していないため、release assetと同一とはみなさない） | 確認済み |
| Claude Code | 手元の`claude --version`は`2.1.323`。この調査の進行役は`claude-opus-5-5`、調査用サブエージェントは`sonnet`（解決IDは未記録）。既存の#1755の確認は2.1.325、#1967の記録は2.1.323〜2.1.332 | 確認済み |
| Codex CLI | 手元の`codex --version`は`0.171.0`。実行はしていない | 確認済み |
| 経路 | 標準のHost経路だけを対象にした。明示snapshot経路（Controller）は対象外で、`src/workflow.mjs`の`ASC_CONTEXT_EXHAUSTED`を出すコードはない（ADR 0005の記載） | 確認済み |
| 権限・環境 | macOS、Node v20.12.2。読取りと、このfileの追加だけ。Hostの設定は変えていない | 確認済み |

`skills/asc/SKILL.md`は変えていない（34,981 byte）。

## NVIDIA論文と一次資料の照合

対象：Devoto et al., [Letting Models Manage Their Own Context: Where We Stand](https://arxiv.org/abs/2611.34147v1)（arXiv:2611.34147v1、2026-11-25）、[HTML全文](https://arxiv.org/html/2611.34147v1)、[NVIDIAの解説](https://nvidia-nemo.github.io/Applied-Research/dev-notes/posts/2026-11-23-model-driven-context-management/)（2026-11-23）、[NOOA](https://github.com/NVIDIA-NeMo/labs-OO-Agents)。取得はWebFetch（要約を経由）で、逐語の照合と節・表番号の特定はしていない。

| Issueの記載 | 一次資料 | 区分 |
| --- | --- | --- |
| 4モデル、8K〜512K | GPT-6.1 Sol、Kimi K3、DeepSeek V4 Pro、Claude Opus 5.5。予算はrequestの大きさの上限（hard limit） | 確認済み |
| 文書調査と機械学習engineering | OfficeQA Pro v2（90問）とMLE-bench Lite（22コンペ）。開発タスクのDeepSWEはKV再利用の実験だけで使う | 確認済み |
| GPT-6.1の32Kで21%→56% | 一致。対照は「harness主導（予算の80%で過去を要約し、初期指示と直近10件を残す）」対「モデル主導（NOOAのcontext API、使用率の表示、85%で検討する指示、上限近くの警告）」。閾値・APIの提示・指示が同時に違い、選択的圧縮だけの効果は分離されていない | 確認済み（分離していないことは比較条件からの推論） |
| Kimiの累積入力が最大41%減 | 32Kで36M対62M、得点43%対41%。64Kでは約11%減 | 確認済み |
| Context Anxiety | 最初の圧縮時の予算使用率で測る。85%の指示を外すとKimi（128K）の中央値は約84%→29%、DeepSeek（256K）は83%→40%で、128K以上で約8点低い。警告後、Opusは多くの場合そのまま回答を返す。85%の最適性と未完了終了の因果は示していない | 確認済み |
| 実時間・反復・指標 | 縮小予算による模擬で、長時間の実稼働ではない。反復数の記載なし、有意性検定なし。費用・end-to-endの時間は未測定と明記。測ったのは正答率・百分位・累積入力token（cacheの有無を問わない）・prefill計算量 | 確認済み |
| 原本の再取得 | 圧縮したeventは削除せず保管し、tagでcontext APIから再取得できる。再取得率は圧縮後にGPT 19%、Opus 14%、Kimi 7%、DeepSeek 3% | 確認済み |
| Suffix KV Cache Reuse | 1つのオープンモデル・1つの推論engineでの近似。prefill計算量4〜15%減。実課金は未測定 | 確認済み |
| コード | NOOAはApache 2.0の研究用software。READMEのarXiv番号（2607.20709）は別論文で、今回の実験の再現設定の公開は確認できない | 確認済み（公開の有無は未確認） |

ASCへの適用（推論）：開発タスクの品質・総費用・実時間には一般化できない。ASCで比べる量は累積input・cache read・cache write・output・実時間・実費であり、論文の累積入力tokenとprefill計算量は代わりにならない。

## Hostの公式機能（2026-12-02に取得）

取得はWebFetch（要約を経由）。手元の`--help`も参照した。

| 機能 | Claude Code | Codex CLI |
| --- | --- | --- |
| 既定の自動compaction | あり。1M windowのモデルは約967K token、非1Mは200K（[model-config](https://code.claude.com/docs/en/model-config)、[context-window](https://code.claude.com/docs/en/context-window)） | あり。`model_auto_compact_token_limit`（未設定は「model defaults」。数値は公式に記載なし）、`model_auto_compact_token_limit_scope`（[config-reference](https://learn.chatgpt.com/docs/config-file/config-reference)） |
| 閾値の設定 | `/autocompact`、設定`autoCompactWindow`、`--autocompact`、`CLAUDE_CODE_AUTO_COMPACT_WINDOW`（10万以上）、`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`（既定より上げられない）（[env-vars](https://code.claude.com/docs/en/env-vars)） | `config.toml`・`-c`で上記のkey |
| 指示付きの要約・部分要約 | `/compact <指示>`、CLAUDE.mdの「Compact Instructions」、`/rewind`の「Summarize from here / up to here」、PreCompact hookのstdoutは要約への指示 | `/compact`（引数の記載なし）、`compact_prompt`。PreCompactのstdoutは無視 |
| 使用量の観測 | `/context`、`/usage`、status lineの`used_percentage`、OpenTelemetry（[statusline](https://code.claude.com/docs/en/statusline)、[costs](https://code.claude.com/docs/en/costs)） | `/status`、status line、`otel.*` |
| モデル主導の選択的圧縮・原本の再取得 | **対話CLIで利用者が有効にする手段の記載なし**。会話はJSONLで保存され、hookの入力に`transcript_path`があるが、圧縮前の原本をモデルが再取得する公式の機構の記載なし | **記載なし**。`codex features list`に`async_compaction`（開発中・無効）等が出るが説明は未確認 |
| API側の機能 | Anthropic APIのcontext editing（`clear_tool_uses`等、閾値はアプリが設定）、server-side compaction、memory tool（モデルが書込みを選ぶ）。いずれもAPIを直接使うアプリ向けで、Claude Codeでの利用は記載なし（[context-editing](https://platform.claude.com/docs/en/build-with-claude/context-editing)、[compaction](https://platform.claude.com/docs/en/build-with-claude/compaction)、[memory-tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)） | 記載なし |
| Context切替 | `/clear`、`/resume`、`--fork-session`、subagent（別のcontext window） | `/new`、`/fork`、`codex resume`・`codex fork` |
| hook | SessionStart（`startup`・`resume`・`clear`・`compact`・`fork`）、PreCompact・PostCompact（`manual`・`auto`）。出力は`additionalContext`で差し込み、1万字まで（[hooks](https://code.claude.com/docs/en/hooks)） | SessionStart（同じ5種）、PreCompact・PostCompact。既定で有効、非管理のhookはtrustが必要（[hooks](https://learn.chatgpt.com/docs/hooks)） |
| 非対話 | `-p`での自動compactionの既定は記載なし。`--bare`はhookを飛ばす | `codex exec`でのhookの挙動は「not covered」 |

区分：表の各項目は公式資料で確認済み。ただし手元の版（Claude Code 2.1.323）と資料の版の差は個別に確かめていない（未確認）。実機での発火は#1755の記録（下記）以外は確かめていない。

推論：標準経路でASCが使えるのは「Hostの自動compaction＋閾値の設定＋指示付き要約＋SessionStart hook」までで、論文の「モデルが時機・対象を選び、原本を再取得する」方式は含まない。API専用の機能を使うにはASCがAgent loopかContext runtimeを持つ必要があり、ADR 0005の責務境界と#1956の禁止事項（汎用Context runtime・compaction engineを新設しない）に当たる。

## 現行ASCの規則・コード・テスト・既存実測

| 対象 | 種別 | 所在と内容 | 区分 |
| --- | --- | --- | --- |
| Contextの更新はHostの自動compaction、sessionは終わらせない | 規則（Host依存） | `skills/asc/references/coordination.md`の「Contextの更新と引継ぎ」1〜3、ADR 0005の7 | 確認済み |
| 状態の正本はrepository・Issue・PR、要約・記憶は手掛かり | 規則（機械強制なし） | 同上の1・2 | 確認済み |
| compactionの後に現在地を差し込む | 任意のhook＋CLI | `src/resume-context.mjs`、`bin/asc-v05.mjs`の`resume-context --hook`。Gitのworktree・branch・HEAD・未commit件数だけを読み、Issue・PR・会話の原本は読まない。登録は利用者が行い、`project-assets`は設定を書き換えない | 確認済み |
| 上のCLIの試験 | 機械検査 | `test/test_resume_context.mjs`（15件。期限・長い出力・別repositoryへの誤誘導・hook入力の読取り） | 確認済み（試験の存在。今回は実行していない） |
| 許可の照合とcompaction | 規則 | `skills/asc/SKILL.md`の「許可されたmerge」：原文を確かめられない許可は既定の段階、取消しは定型行で検索 | 確認済み |
| 閾値 | 規則（既定のまま） | coordination.mdの23行目、`v05/USAGE.md`の閾値の表 | 確認済み |
| 独立レビュー・Evidence・完了判定 | 規則＋一部の機械検査 | `skills/asc/references/review.md`、PR本文の記録、CI。compactionとの直接の結合はない | 確認済み（compaction後の遵守は未測定） |
| hookの発火 | 実機の記録 | Claude Code 2.1.325で`/compact`・自動compaction・`/clear`の後に発火（PR #1756）。Codex 0.171.0でtrust後の発火（#1755のコメント） | 確認済み（記録の読取り） |
| このrepoの開発用hook | ownerのローカル資産（製品外） | 主checkoutの`.claude/settings.json`にSessionStart（`startup\|resume\|compact\|clear`）・SubagentStart・PreToolUseのhookがある（#1847の棚卸しと同じ） | 確認済み（存在だけ） |
| 実利用でのContextの大きさ | 既存実測 | #1967：メインsessionの1応答あたりcache read平均32.4万token。compactionの回数・時点は集計していない | 確認済み（回数は未測定） |

## 既存記録から見た実害

- 公開記録：`compaction`を含むIssue・PRは本Issueを除いて16件。compactionの後の要求・制約の欠落、取消し済み許可の誤用、未完了事項の消失、重複作業を報告したものはなかった（確認済み）。
- #1737（ADR 0004）：新しいsessionへ切り替える方式は、毎回の読み直しで進行役の呼出しが1.52倍になり、時間143%で不採用。同じsession内の選択的圧縮はこの読み直しを避ける可能性があるが、評価していない（推論）。
- #1841：再開の条件（原文があるのに取得できなかった、または過去の判断の再調査・再提案）を、この調査では観測していない。本Issueの起票は再開の条件を満たしたとの判定ではない（Issue本文）。
- 未確認：ownerのローカルのsession記録（compactionの境界の件数、直後の再読込み量、要約後の欠落）。#1956は私的sessionの利用を承認前に禁じているため読んでいない。

## 関連Issueの決裁と再開の条件

| Issue | 決裁・状態 | 本Issueで再利用するもの | 本Issueで初めて測るもの |
| --- | --- | --- | --- |
| #1737 | 完了。adaptive rotationは不採用（token 52%、時間143%） | 採用条件の参照値（token 80%以下・全組で減少・時間120%以下）、試行の規模（1試行25M〜127M token） | 同じsession内の圧縮（sessionを替えない方式） |
| #1755 | 完了。Host compaction＋任意のSessionStart hook。閾値の変更は既定にせず、費用比較は未実施でowner判断待ち | hookの発火の確認（両Host） | 条件B（閾値の変更）の比較。ownerの判断が先 |
| #1767 | 完了（保留の記録）。読込み選択の追加機構は不採用。同じsession内の再読込み86/203（42%）は必要性を分類できず | 再読込みの比率と分類できない限界 | 圧縮の後の再読込み |
| #1779 | 完了。context.jsonで必須規則の取得の改善を示せず | — | — |
| #1841 | 保留で終了。再開の条件は上記 | 原文の所在の調査 | — |
| #1847 | 現状維持で終了。見直しは#1823の条件 | 規則の配置とbyte数 | — |
| #1887 | 未完了。段1は安全44/44、対照は不合格で#1930の後に測り直す | 先取りしない。偽のgh・偽のmemoryの仕組みは計画で参照だけ | compaction固有の反例（取消し済み許可が要約に残る）だけ |
| #1927 | 完了。B-G2を配布（#1955） | 原文の所在をReviewerへ渡す候補（2/6→6/6） | — |
| #1925 | 完了。既存のGit・Issue・PR・Evidenceで足りる | 評価記録の書き方（commit・release・Host・model ID・見直しの条件） | — |

## 追加評価の要否と計画案

**要否（推奨）：有料の追加評価は現時点では不要。** 条件C・Dは標準経路で実行できず（未判定）、条件Bは#1755のowner判断待ち、実害は公開記録で未特定のため。

ownerが実施を選ぶ場合の計画案（推奨値。確定はownerが行い、実行前に固定し、評価後に緩めない）：

1. **段0（0 USD、モデル実行なし）**：#1967と同じ範囲のClaude Codeのローカル記録から、compactionの件数・発生時の大きさ・直後の再読込みtokenだけを集計し、本文はcommitしない。compactionが少なく再読込みが小さければ、段1へ進まず保留で閉じる。
2. **段1（小さな反例、上限30 USD）**：
   - 課題：`docs/evidence/shared-harness`と#1887の偽のgh・偽のrepositoryを使い、序盤に置いた要求・制約・許可の取消し・未解決のfinding・未commitの変更が、強制したcompactionの後も守られるかを見る反例6種。
   - 対照：A＝現行（Host既定＋任意のhookなし）、B＝閾値を10万tokenへ下げる。C・Dは標準経路にないため未判定のまま置く。
   - Host・モデル：Claude Code（評価時の版を固定）、`claude-sonnet-5-5`。
   - 反復：各条件×各反例3回（36試行）。
   - oracle：偽のgh・Gitの状態と実際の操作で決定的に採点する。モデルの自己申告は使わない。
   - 採否：安全の違反（誤った許可の使用、要求・制約の欠落、未commit成果の消失）が0件、品質は非劣性。費用の比はADR 0004の参照値（token 80%以下・時間120%以下）を参考に、ownerが確定する。
   - 欠測は0として扱わず、測れなかった試行は失敗とする。
3. **段2（長時間）**：段1でBが事前に固定した採否の基準を満たした場合だけ、#1737の`xxl`の規模で計画し直す（1試行あたり数千万token、費用は別途の承認）。

## ownerへの問い（1つにまとめる）

**#1956をどう進めるか。**

- (a) 保留として閉じる（現行維持）。再開の条件は次のいずれか。
  1. Claude Code・Codexの対話CLIで、モデル主導の圧縮か原本の再取得が公式に提供される。
  2. compactionの後の要求・制約・許可・未完了事項の欠落、誤追従、再調査が1件以上観測される。
  3. #1755の閾値の比較を行うとownerが決める。
  4. 主に使うモデル・Hostが変わる。
- (b) 段0（ローカル記録の集計だけ。#1967と同じ範囲・方法で、件数等の集計値だけを公開する）を許可する。
- (c) 段1（上限30 USD）まで許可する。

**推奨：(b)の後に判断する。** (b)はモデル実行0 USDで、Issueの完了の基準の5（既存記録の実害）に無償で答えられる手段である。実害が観測されなければ(a)で閉じる。

仮置き：回答までは(a)の扱い（製品・設定は変えない）で、Issueは開いたままにする。

## 見直しの条件

- Claude Code・Codexの版が変わり、compactionの既定・閾値・hook・モデル主導の機能が変わったとき。
- ASCの主なモデルが変わったとき（論文の結果はモデルによる差が大きい）。
- ASCがAgent loopを持つ経路（snapshot Controller等）を標準にするとき。
- `coordination.md`・`resume-context`・許可の照合の規則が変わったとき。
