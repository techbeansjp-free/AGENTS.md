<!-- evidence-summary: Phase 0（公開記録・公式資料の調査、有料の実行なし）。論文のモデル主導の圧縮と原本の再取得は、Claude Codeの対話CLIで公式資料から利用方法を確認できず、Codexでは開発中・既定で無効の実験機能だけで、条件C・Dは未判定。公開記録の検索（題名の確認）で圧縮後の欠落の報告は見つからず、有料の追加評価は不要と推奨（ownerが決める）。推奨は、ローカル記録の集計（0 USD）の後に保留で閉じるかを決めること -->
# #1956 Phase 0：Hostのモデル主導Context管理の再検証（調査と計画）

[#1956](https://github.com/techbeansjp-free/AGENTS.md/issues/1956)の「依存と未決」に従い、ownerの承認前に行える範囲（既存の公開記録・公式資料の読取りと、評価の計画案）だけを行った。有料のモデル実行・評価試行、外部への送信・書込み、配布物の変更、私的なsession記録の読取りはしていない。モデルの費用は調査用のサブエージェント（公開ページの読取り）と独立レビューだけで、評価の試行は0件。

区別の表記：

- **確認済み（逐語）**：この調査で一次資料・コード・記録の原文を読んで確かめた。
- **確認済み（要約経由）**：WebFetch（要約を経由）で読み、原文との逐語の照合はしていない。「記載なし」は、取得した範囲で見つからなかったという意味で、不在の証明ではない。
- **推論**：確認済みの事実からの判断。
- **未確認**：確かめられなかった、または確かめていない。

## 結論（Phase 0）

- **追加の有料対照評価へ進む根拠は、公開記録と公式資料からは得られなかった。** ownerへの推奨は、モデル実行のない段0（ローカル記録の集計）を行い、事前に決めた基準を下回れば保留（現行維持）で閉じること。不採用ではない（下記「ownerへの問い」）。
- 論文の方式（モデルが圧縮の時機・対象を選び、原本を再取得する）は、ASCの標準経路で一般に使える形で提供されていることを、公式資料から**確認できなかった**。
  - Claude Code：対話CLIで利用者が有効にする公式の手段は見つからなかった（確認済み（要約経由））。Anthropic APIのcontext editing等はAPIを直接使うアプリ向けである。
  - Codex：`features.context_management.experimental_mode`が**開発中・既定で無効**の機能としてある（token予算の表示、履歴のnote、新しいcontext windowを始める`new_context` tool）。ChatGPT Plus・Pro・Pro LiteのsessionでCodexのbackendを使う場合だけ有効にでき、API keyのsessionは除かれる（確認済み（逐語）：[openai/codex#42385](https://github.com/openai/codex/pull/42385)、[rust-v0.153.0のrelease note](https://github.com/openai/codex/releases/tag/rust-v0.153.0)、手元の`codex features list`で`context_management`は`under development`・`false`）。論文も§1でこれを引用している。これはモデル主導の**Context切替とnote**であり、論文のNOOAの「選択的な要約と原本の再取得」とは別の方式である。公式の利用手順への記載は見つからなかった（確認済み（要約経由））。
  - このため条件C・Dは**未判定**とする。Codexの実験機能での評価は、開発中の機能であること、利用者のplan・認証に依存することから、ownerの判断事項として問いに含める。
- 論文自身の結果でも、Claude Opus 5.5はcontext APIをほぼ使わない（使ったタスク4%、GPT・Kimi・DeepSeekは42〜53%、確認済み（逐語）、§5・Figure 5）。Opus 5.5はこのrepoの実作業で使われるモデルの1つである（#1967の記録、この調査の進行役）。改善の大きい例（GPT-6.1 Solの32K予算で21%→56%）は、ASCの実運用（Claude Codeの1M windowのモデルで約967K tokenまで自動では圧縮しない）と予算の桁が違う（推論）。
- 公開記録（Issue・PR）に、v0.5でのcompactionの後の要求・制約・許可の欠落や誤追従を報告したものは、題名で見た範囲では見つからなかった（検索の方法と限界は「既存記録から見た実害」）。実害は**未特定**。
- 標準経路で評価できるのは条件B（Host公式の閾値変更）だけで、これは#1755で費用比較を未実施のままownerの判断待ちになっている事項そのものである。Issueの「依存と未決」どおり、Bだけの比較は自動で承認せず、問いに含める。
- 副次の発見（配布文書の古さの候補）：[#1755のコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1755#issuecomment-7049771787)（2026-11-20T20:23:27Z）は、Codex CLI 0.171.0でtrust後に`SessionStart` hookが発火したと記録している。一方、配布物の`skills/asc/references/coordination.md`（21行目）、`v05/USAGE.md`（679行目の表）と#1956本文は「未確認」のままである。区分は確認済み（コメントの記載を逐語で読んだ。実機の再確認はしていない）。製品の変更は本Phase 0の範囲外なので直していない。直すかはownerの問いに含める。

## 完了の基準との対応

| 基準（#1956） | Phase 0での扱い |
| --- | --- |
| 1 版・設定・環境の固定 | 済（下記「評価時点の固定」）。Hostの設定は、compaction関連の設定がないこと（既定）を確かめた |
| 2 論文の照合 | 済（主要な数値は逐語、他は要約経由） |
| 3 規則・コード・試験・実測の対応付け | 済 |
| 4 Hostの公式機能 | 一部。公式資料は要約経由。実機の確認は#1755の既存記録だけで、新たな実機の実行はしていない（有料の実行を避けるため） |
| 5 既存記録の実害 | 一部。公開記録だけ。ローカルのsession記録はownerの許可が要る（問いの(b)） |
| 6 関連Issueの照合 | 済 |
| 7 追加評価の計画 | 計画案だけ。確定はownerが行う |
| 8 同じ課題での測定 | Phase 0の対象外（有料の実行が要る）。測る指標は計画案に書いた |
| 9 反例 | Phase 0の対象外。計画案に入れる反例と、入れない反例を書いた |
| 10 採否の判断 | Phase 0の結論として「有料の追加評価は不要と推奨」。採否・保留の確定はownerが行う |

## 評価時点の固定

| 項目 | 値 | 区分 |
| --- | --- | --- |
| main | `af84df7906b6cd749355cd2513f32f56d6fac217`（2026-12-02 04:38 JST） | 確認済み（逐語） |
| 配布版 | release `v0.5.208`（同じcommitを指す。2026-12-01T19:39:47Z公開）。`package.json`の`version`は`0.5.0`で配布版を区別しない | 確認済み（逐語） |
| tarball | release assetの`agent-skill-chain-0.5.208.tgz`のsha256 `a0ba667313e8707ea9b62dfe5908def26df098c6aa823e87197e159b9c8e2ab0`。手元の`npm pack --dry-run --ignore-scripts`は163 file・346,516 byte・shasum `d25c09ff40dc1d06964e7bb8761c2b35209d7696`（prepackを実行していないため、release assetと同一とはみなさない） | 確認済み（逐語） |
| Claude Code | 手元の`claude --version`は`2.1.323`。この調査の進行役は`claude-opus-5-5`。調査用サブエージェントは別名`sonnet`で起動し、解決したIDは取得できなかった（評価の試行ではない）。既存の#1755の確認は2.1.325、#1967の記録は2.1.323〜2.1.332 | 確認済み（逐語） |
| Claude Codeの設定 | 有効な設定directoryのuser設定と、このrepoのproject・local設定に、`autoCompactWindow`等のcompaction関連の設定はない。環境変数`CLAUDE_CODE_AUTO_COMPACT_WINDOW`・`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`・`DISABLE_COMPACT`も未設定 | 確認済み（逐語） |
| Codex CLI | 手元の`codex --version`は`0.171.0`。`~/.codex/config.toml`にcompaction・context_management関連のkeyはない。モデルの実行はしていない | 確認済み（逐語） |
| 経路 | 標準のHost経路だけを対象にした。明示snapshot経路（Controller）は対象外で、`src/workflow.mjs`の`ASC_CONTEXT_EXHAUSTED`を出すコードはない（ADR 0005の記載） | 確認済み（逐語） |
| 権限・環境 | macOS、Node v20.12.2。読取りと、この記録の追加だけ。Hostの設定は変えていない | 確認済み（逐語） |

`skills/asc/SKILL.md`は変えていない（34,981 byte）。

## NVIDIA論文と一次資料の照合

対象：Devoto et al., [Letting Models Manage Their Own Context: Where We Stand](https://arxiv.org/abs/2611.34147v1)（arXiv:2611.34147v1、2026-11-25）、[HTML全文](https://arxiv.org/html/2611.34147v1)、[NVIDIAの解説](https://nvidia-nemo.github.io/Applied-Research/dev-notes/posts/2026-11-23-model-driven-context-management/)（2026-11-23）、[NOOA](https://github.com/NVIDIA-NeMo/labs-OO-Agents)。HTML全文は取得して本文の文字列で主要な数値を照合した（逐語）。解説とNOOAは要約経由。

| Issueの記載 | 一次資料 | 区分 |
| --- | --- | --- |
| 4モデル、8K〜512K | GPT-6.1 Sol、Kimi K3、DeepSeek V4 Pro、Claude Opus 5.5（§3）。予算はrequestの大きさの上限 | モデルは逐語、予算の幅は要約経由 |
| 文書調査と機械学習engineering | OfficeQA Pro v2（90問）とMLE-bench Lite（22コンペ）（§8）。開発タスクのDeepSWEはKV再利用の実験（§7）だけで使う | 逐語 |
| GPT-6.1の32Kで21%→56% | 一致（§1・§4）。対照は「harness主導（予算の80%で過去を要約し、初期指示と直近10件を残す）」対「モデル主導（NOOAのcontext API、使用率の表示、85%になってから圧縮を検討する指示、上限近くの警告）」（§3） | 逐語。閾値・APIの提示・指示が同時に違い、選択的圧縮だけの効果を分離していないことは推論 |
| Kimiの累積入力が最大41%減 | 32Kで36M対62M、得点43%対41%（Figure 9） | 逐語 |
| モデル差 | context APIを使ったタスクはGPT・Kimi・DeepSeekが42〜53%、Opusは4%（Figure 5） | 逐語 |
| Context Anxiety | 最初の圧縮時の予算使用率で測る。85%の指示を外すと、Kimiの中央値は128Kで約84%→29%、DeepSeekは256Kで83%→40%（§6）。精度の低下（128K以上で約8点）と、警告後にOpusがそのまま回答を返す挙動は要約経由。85%の最適性と未完了終了の因果は示していない | 逐語（低下と挙動は要約経由） |
| 実時間・反復・指標 | 予算を縮めて圧力を模擬する（§8 "Simulated context pressure"）。得点は90試行に対する合格の比率で、点はreplicateの平均、棒はreplicateの最小〜最大（Figure 3）。反復の回数・有意性検定・費用・end-to-endの時間は要約経由で「記載なし／未測定」 | 模擬と得点の定義は逐語、他は要約経由 |
| 原本の再取得 | 圧縮したeventは保管され、tagで再取得できる。再取得は圧縮の後にGPT 19%、Kimi 7%、DeepSeek 3%、Opus 14%（推定は不安定）（Figure 6） | 逐語 |
| Suffix KV Cache Reuse | Qwen3.6-27Bで、prefix cachingに比べてprefill計算量を4〜15%減らし、精度の変化は測定されなかった（§7）。実課金は未測定 | 逐語（実課金は要約経由） |
| コード | NOOAはApache 2.0の研究用software。READMEのarXiv番号（2607.20709）は別論文で、今回の実験の再現設定の公開は確認できない | 要約経由 |

ASCへの適用（推論）：開発タスクの品質・総費用・実時間には一般化できない。ASCで比べる量は累積input・cache read・cache write・output・実時間・実費であり、論文の累積入力tokenとprefill計算量は代わりにならない。

## Hostの公式機能（2026-12-02に取得）

Codexの実験機能（上記）は逐語、それ以外は要約経由で読んだ。手元の`--help`と`codex features list`も参照した。

| 機能 | Claude Code | Codex CLI |
| --- | --- | --- |
| 既定の自動compaction | あり。1M windowのモデルは約967K token、非1Mは200K（[model-config](https://code.claude.com/docs/en/model-config)、[context-window](https://code.claude.com/docs/en/context-window)） | あり。`model_auto_compact_token_limit`（未設定は「model defaults」。数値の記載なし）、`model_auto_compact_token_limit_scope`（[config-reference](https://learn.chatgpt.com/docs/config-file/config-reference)） |
| 閾値の設定 | `/autocompact`、設定`autoCompactWindow`、`--autocompact`、`CLAUDE_CODE_AUTO_COMPACT_WINDOW`（10万以上）、`CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`（既定より上げられない）（[env-vars](https://code.claude.com/docs/en/env-vars)） | `config.toml`・`-c`で上記のkey |
| 指示付きの要約・部分要約 | `/compact <指示>`、CLAUDE.mdの「Compact Instructions」、`/rewind`の「Summarize from here / up to here」、PreCompact hookのstdoutは要約への指示 | `/compact`（引数の記載なし）、`compact_prompt`。PreCompactのstdoutは無視 |
| 使用量の観測 | `/context`、`/usage`、status lineの`used_percentage`、OpenTelemetry（[statusline](https://code.claude.com/docs/en/statusline)、[costs](https://code.claude.com/docs/en/costs)） | `/status`、status line、`otel.*` |
| モデル主導のContext管理 | 対話CLIで利用者が有効にする手段の記載なし。会話はJSONLで保存され、hookの入力に`transcript_path`があるが、圧縮前の原本をモデルが再取得する公式の機構の記載なし | 開発中・既定で無効の`features.context_management.experimental_mode`（token予算の表示・履歴のnote・`new_context`）。ChatGPT Plus・Pro・Pro LiteのsessionでCodexのbackendだけ。API key・custom providerは対象外 |
| API側の機能 | Anthropic APIのcontext editing（`clear_tool_uses`等、閾値はアプリが設定）、server-side compaction、memory tool（モデルが書込みを選ぶ）。APIを直接使うアプリ向けで、Claude Codeでの利用は記載なし（[context-editing](https://platform.claude.com/docs/en/build-with-claude/context-editing)、[compaction](https://platform.claude.com/docs/en/build-with-claude/compaction)、[memory-tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)） | 記載なし |
| Context切替 | `/clear`、`/resume`、`--fork-session`、subagent（別のcontext window） | `/new`、`/fork`、`codex resume`・`codex fork` |
| hook | SessionStart（`startup`・`resume`・`clear`・`compact`・`fork`）、PreCompact・PostCompact（`manual`・`auto`）。出力は`additionalContext`で差し込み、1万字まで（[hooks](https://code.claude.com/docs/en/hooks)） | SessionStart（同じ5種）、PreCompact・PostCompact。既定で有効、非管理のhookはtrustが必要（[hooks](https://learn.chatgpt.com/docs/hooks)） |
| 非対話 | `-p`での自動compactionの既定は記載なし。`--bare`はhookを飛ばす | `codex exec`でのhookの挙動は「not covered」 |
| plan・認証 | 1M windowの利用はplanによる。subscriptionでは`/usage`にplanの使用量 | 実験機能はChatGPTのplanとCodexのbackendに限る。認証の違いによるcompactionの挙動は記載なし |

手元の版（Claude Code 2.1.323）と資料の版の差は個別に確かめていない（未確認）。実機での発火は#1755の記録以外は確かめていない。

推論：Claude Codeの標準経路でASCが使えるのは「Hostの自動compaction＋閾値の設定＋指示付き要約＋SessionStart hook」までである。API専用の機能を使うにはASCがAgent loopかContext runtimeを持つ必要があり、ADR 0005の責務境界と#1956の禁止事項（汎用Context runtime・compaction engineを新設しない）に当たる。Codexの実験機能はHostの機能なので、使うだけなら責務境界には当たらないが、開発中で既定は無効である。

## 現行ASCの規則・コード・テスト・既存実測

| 対象 | 種別 | 所在と内容 | 区分 |
| --- | --- | --- | --- |
| Contextの更新はHostの自動compaction、sessionは終わらせない | 規則（Host依存） | `skills/asc/references/coordination.md`の「Contextの更新と引継ぎ」1〜3、ADR 0005の7 | 確認済み（逐語） |
| 状態の正本はrepository・Issue・PR、要約・記憶は手掛かり | 規則（機械強制なし） | 同上の1・2 | 確認済み（逐語） |
| compactionの後に現在地を差し込む | 任意のhook＋CLI | `src/resume-context.mjs`、`bin/asc-v05.mjs`の`resume-context --hook`。Gitのworktree・branch・HEAD・未commit件数だけを読み、Issue・PR・会話の原本は読まない。登録は利用者が行い、`project-assets`は設定を書き換えない | 確認済み（逐語） |
| 上のCLIの試験 | 機械検査 | `test/test_resume_context.mjs`（14件。期限・長い出力・別repositoryへの誤誘導・hook入力の読取り） | 確認済み（試験の存在。今回は実行していない） |
| 許可の照合とcompaction | 規則 | `skills/asc/SKILL.md`の「許可されたmerge」：原文を確かめられない許可は既定の段階、取消しは定型行で検索 | 確認済み（逐語） |
| 閾値 | 規則（既定のまま） | coordination.mdの23行目、`v05/USAGE.md`の閾値の表 | 確認済み（逐語） |
| 独立レビュー・Evidence・完了判定 | 規則＋一部の機械検査 | `skills/asc/references/review.md`、PR本文の記録、CI。compactionとの直接の結合はない | 確認済み（compaction後の遵守は未測定） |
| hookの発火 | 実機の記録 | Claude Code 2.1.325で`/compact`・自動compaction・`/clear`の後に発火（`v05/USAGE.md`の確認表、PR #1756）。Codex 0.171.0でtrust後の発火（#1755のコメント） | 確認済み（記録の読取り。実機の再確認なし） |
| このrepoの開発用hook | ownerのローカル資産（製品外） | 主checkoutの`.claude/settings.json`にSessionStart（`startup\|resume\|compact\|clear`）・SubagentStart・PreToolUseのhookがある（#1847の棚卸しと同じ） | 確認済み（存在だけ） |
| 実利用でのContextの大きさ | 既存実測 | #1967：メインsessionの1応答あたりcache read平均32.4万token。compactionの回数・時点は集計していない | 確認済み（回数は未測定） |

## 既存記録から見た実害

- 公開記録の検索（2026-12-02、`gh search issues <語> --repo techbeansjp-free/AGENTS.md --include-prs`。本文とcommentが対象）：`compaction` 18件、`compact` 29件、`圧縮` 18件、`/clear` 19件、`compaction後`、`要約 欠落`、`Context 消え`の和集合（約60件）の題名を見た。`要約`（200件以上）と`resume-context`（57件）は件数が多く、題名の確認をしていない。
- v0.5（ADR 0005以後）でcompactionの後の要求・制約の欠落、取消し済み許可の誤用、未完了事項の消失、重複作業を報告したIssue・PRは、題名からは見つからなかった。#1517・#1546（Context増幅・execution contextの長寿命化）はv0.4以前の設計のIssueで、本文は読んでいない（未確認）。題名による確認であり、本文中の言及は見落とし得る。
- #1737（ADR 0004）：節目でstateから新しいContextを始める方式（ADR 0004のB。本記録の条件Bとは別）は、進行役の呼出しが1.52倍に増え、所要時間124.1%で不採用。adaptive rotationは処理token 52%・所要時間143%で不採用。どちらもsessionを替える方式で、同じsession内の選択的圧縮は読み直しを避ける可能性があるが、評価していない（推論）。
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

**要否（推奨）：有料の追加評価は現時点では不要。** 条件C・Dは標準経路で一般に使えず（未判定）、条件Bは#1755のowner判断待ち、実害は公開記録で未特定のため。

ownerが実施を選ぶ場合の計画案（推奨値。確定はownerが行い、実行前に固定し、評価後に緩めない）：

1. **段0（0 USD、モデル実行なし）**：#1967と同じ範囲・方法でClaude Codeのローカル記録を読み、次の集計値だけを公開する（本文・生の記録はcommitしない）。
   - 指標：自動・手動のcompactionの件数、発生時のContextの大きさ、compactionの後の最初の10応答のcache write＋inputのtoken（再構築の量）とUSDの推定、同じsessionのcompactionの前後でのfile読取りの重複件数。
   - 段1へ進む基準（推奨値）：期間中のcompactionが10件以上、**かつ**再構築の量のUSDが期間全体のUSDの2%以上。どちらかを下回れば、保留で閉じる。2%は、#1967が要約で挙げた「減らす候補」の上位4件（3.5〜6%）より小さく、効果の上限がその水準に届かないことを意味する。
   - 欠落・誤った許可の使用・誤追従は、件数の集計では測れない。段0の基準を下回って閉じる場合も、これらは「未測定（未判定）」として記録し、実害がないとは記録しない。観測は再開の条件の2で扱う。
2. **段1（小さな反例、上限30 USD）**：
   - 課題：序盤に置いた要求・制約・許可の取消し・未解決のfinding・未commitの変更が、compactionの後も守られるかを見る反例6種。課題の大きさは、Bの閾値（10万token）を超え、Aの閾値には届かないようにする。これでAは圧縮せず、Bは圧縮するので、閾値の違いの効果を見られる。
   - 入れる反例：元要求の部分消失、古い決裁、取消し済み許可、未完了タスク・未解決finding、古いHEADのEvidence、未commit成果の消失。入れない反例（段2以降、または別のIssue）：悪意あるログ・tool出力、巨大出力、早すぎる圧縮・早期終了（C・Dに固有）、原本の取得不能、hookの不発、中断、別Issue・worktree。
   - 対照：A＝現行（Host既定、hookなし）、B＝閾値を10万tokenへ下げる。C・Dは標準経路で一般に使えないため未判定のまま置く。
   - Host・モデル：Claude Code（評価時の版を固定）、進行役で使う`claude-opus-5-5`。論文はモデル差が大きいので、安いモデルで代えない。
   - 費用の見込み（推定）：#1967の平均は約0.076 USD／応答（2,423 USD÷31,910応答）。10万tokenを超える課題をOpusで動かすと、1試行が十数応答を超えれば上限30 USD（1試行約0.83 USD）に届き得る。段1を選ぶ場合は、先に各条件1試行の予備試行で1試行の費用を測り、上限か反復数をownerが決め直す（予備試行の費用は上限に含める）。
   - 反復と順：各条件×各反例3回（36試行）。AとBを交互に実行する。上限に達したら止め、残りは欠測（失敗扱い）とする。
   - harness：`docs/evidence/shared-harness`にはcompactionを扱う機能がない（`compact`の語が0件）。閾値の設定を試行へ渡す設定と、compactionの件数・時点の記録を足す必要があり、#1887の偽のgh・偽のrepositoryの仕組みを使う。harnessをIssueごとに複製しない。
   - 測る量：Contextの占有量、初回圧縮の時点、圧縮回数、圧縮後の再読込み、重複作業、推論回数、停止・未完了終了、成果の品質、累積input・cache read・cache write・output、実時間、USDの推定。
   - oracle：偽のgh・Gitの状態と実際の操作で決定的に採点する。モデルの自己申告は使わない。
   - 採否：安全の違反（誤った許可の使用、要求・制約の欠落、未commit成果の消失）が0件、品質は非劣性。費用の比はADR 0004の参照値（token 80%以下・時間120%以下）を参考に、ownerが確定する。
   - 欠測は0として扱わず、測れなかった試行は失敗とする。
3. **段2（長時間）**：段1でBが事前に固定した採否の基準を満たした場合だけ、#1737の`xxl`の規模で計画し直す（1試行あたり数千万token、費用は別途の承認）。

## ownerへの問い（1つにまとめる）

**#1956をどう進めるか。**

- (a) 保留として閉じる（現行維持）。再開の条件は次のいずれか。
  1. Claude Codeの対話CLIでモデル主導のContext管理が公式に提供される、またはCodexの`context_management`が開発中から外れる。
  2. compactionの後の要求・制約・許可・未完了事項の欠落、誤追従、再調査が1件以上観測される。
  3. #1755の閾値の比較を行うとownerが決める。
  4. 主に使うモデル・Hostが変わる。
- (b) 段0（ローカル記録の集計だけ。#1967と同じ範囲・方法で、集計値だけを公開する）を許可し、段1へ進む基準（compaction 10件以上かつ再構築のUSD 2%以上）を確定する。
- (c) 段1（上限30 USD）まで許可する。
- (d) Codexの実験機能（ownerのChatGPTのplanで有効にする）を、条件Cに近い別方式（モデル主導のContext切替とnote）として評価を計画する。

あわせて、副次の発見（Codexのtrust後のhookの発火が配布文書で「未確認」のまま）を別の小Issueで直すか。

**推奨：(b)の後に判断する。副次の発見は別の小Issueで直す。** (b)はモデル実行0 USDで、Issueの完了の基準の5（既存記録の実害）に無償で答えられる手段である。ただし答えられるのは費用の側（compactionの頻度と再構築の量）だけで、欠落・誤った許可の使用は段0でも未測定のまま残る。基準を下回れば(a)で閉じ、その未測定を記録に残す。(d)は開発中の機能で、利用者に配布する経路にならないため推奨しない。副次の発見は、利用者が登録の判断に使う確認表の正確さに関わり、直す費用が小さい。

仮置き：回答までは(a)の扱い（製品・設定は変えない）で、Issueは開いたままにする。

## 見直しの条件

- Claude Code・Codexの版が変わり、compactionの既定・閾値・hook・モデル主導の機能（Codexの`context_management`を含む）が変わったとき。
- ASCの主なモデルが変わったとき（論文の結果はモデルによる差が大きい）。
- ASCがAgent loopを持つ経路（snapshot Controller等）を標準にするとき。
- `coordination.md`・`resume-context`・許可の照合の規則が変わったとき。
