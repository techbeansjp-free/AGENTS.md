# 付録：`/claude-api harness-audit` の生の出力（#2059）

実行条件と分類は[README](README.md)にある。以下は `--output-format json` の `result` をそのまま写したもの（手元のpathは含まれていなかった）。提案diffは適用していない。

---

# ハーネス監査レポート（`/claude-api harness-audit`）

## 前提

- **プロジェクトの範囲**：作業ディレクトリ（`.worktrees/20261204_222613-2059-harness-audit`）全体です。依頼で範囲の指定はありませんでした。
- **対象モデル**：Claude Opus 5.5 です。独立レビューの起動手順（`skills/asc/references/host-session.md:11`）が `--model opus` を渡しており、この別名は現行のOpus、つまりOpus 5.5に解決されます。改名呼出しの既定は `--rename-model haiku`（Haiku 5.5）です。
- **他社モデルの経路**：Codex経路（`gpt-5.6-sol`。`scripts/*-complex-context.mjs`、`src/host-session.mjs` のCodex分岐、`goal-propose` など）は他社モデルなので監査していません。移行も提案しません。
- **Claude経路**：監査したのは次の4つです。
  - `src/host-session.mjs` の `claude -p` 独立レビューと、その改名呼出し
  - `claude-subagent` 経路
  - PreToolUseフック `src/edit-context.mjs`
  - 評価用ランナー `scripts/run-claude-delivery.mjs` / `run-claude-continuation.mjs`
- **シェルが使えなかったこと**：このセッションではBashが無効でした。そのため、シンボリックリンクの一覧確認とgit履歴（blame/log）は実行していません。加えて、`.git` がファイル（`git worktree` のcheckout）なので、履歴を見るには本体のcheckoutで監査し直す必要があります。由来（provenance）は全部品で「unknown - lookup skipped」です。ソースのコメントにあるIssue番号（#1800、#2029など）だけは由来として使いました。
- **ログの件数**：`jq`・`awk` が使えないので集計はしていません。usageは課金区分別に記録されています（`scripts/claude-usage.mjs:3` が input / output / cache_read / cache_creation を区別）。
- **評価記録**：`docs/reviews/consumer-acceptance/claude-*.json` は130件あります。記録されたモデルは `sonnet` 別名か `claude-sonnet-5` が大半で、残りは `opus` 別名です。`claude-opus-5-5` と明記された測定はありません。生のtranscriptは `~/.cache/asc-native-evaluation` と `~/.claude/projects` にあり、リポジトリ内のファイルには絶対パスとして書かれています。規則に従いパスの報告だけにとどめ、読んでいません。依頼でそのパスを名指しすれば、再実行で読めます。
- **検索の制約**：検索はGrepツール（ripgrep）で行ったため、`.gitignore` に載ったファイルは検索から外れている可能性があります。
- **プロンプト本文**：プロンプトの文面そのものは `/claude-api prompt-audit` の担当です。
- Env, credential and key files, coding agents' settings files and MCP server entries were not audited, and any search match in them was discarded, so check any setting or model ID kept only there.

## 影響の大きい所見

1. **独立レビューが effort を指定していない**（`src/host-session.mjs:192`）。Opus 5.5 のAPI既定は `medium` で、Opus 5 の `high` より1段低くなっています。対象モデルの節は「effort を明示し、測り直す」ことを求めていますが、現状は `--model opus` だけです。どのeffortでレビューしたかも記録されないので、スイープもできません。
2. **レビュー全体を15分で強制終了している**（`src/host-session.mjs:22`、既定 `900000`）。この時間制限が対象モデルで測られた記録はありません。
3. **改名のためだけにモデルを切り替えて再開している**（`src/host-session.mjs:268`、`:468`）。レビュー会話全体（差分は最大256KB）をHaikuで再読込みするため、キャッシュが使われません。

**グループ別の件数**：H1 0件、H2 1件、H3 2件、H4 3件、「追加する価値があるもの」1件。

## 部品の一覧（Step 1）

- **ループ／上限**：レビューは `-p` の1セッションで、全体に時間制限（既定15分、`--timeout-ms`）があります。改名は `--max-turns 1`、60秒です。評価ランナーにはプロセスの時間制限がありません。ブラウザ検証ツールには60秒の予算があり、モデルにも提示されています。
- **ツール**：レビューは `--tools Read,Glob,Grep`、`--restricted`、`dontAsk`、`--strict-mcp-config` です。サブエージェント定義も Read/Glob/Grep に限っています（`src/project-assets.mjs:27`）。評価は Bash/Agent/TaskOutput/TaskStop/SendMessage と、ブラウザ用のMCPです。
- **コンテキスト**：差分はリクエストに付けます。256KBを超えたら途中で切らずに停止し、分割方法を示します（`:110`）。コンパクションは Claude Code 側が行います。
- **サブエージェント／レビュー**：独立レビューは変更ごとに1回で、完成した結果に対して行います。ほかに、`claude-subagent` 経路の記録照合（`:353-377`）と、SKILL.md にある協議の促し（`skills/asc/SKILL.md:23`）があります。
- **注入テキスト**：PreToolUseフックが `additionalContext` としてASCの案内を各節につき1セッション1回出します（`src/edit-context.mjs:113-114`）。
- **リクエスト設定**：レビューでは `--model` のみ指定で、effort は未指定です。評価では effort を `low` / `medium` / `high` に制限しています（`scripts/run-claude-delivery.mjs:18`）。
- **開始・再開時のコード**：SessionStart フックはありません。

## 所見

**[High] H3 — レビュー経路で effort が未設定**
- 場所：`src/host-session.mjs:192`（`claudeReviewArguments`）
- 前提としている限界：effort を決めなくてもモデルの既定で足りる、という前提です。
- 調整されたモデル：不明（lookup skipped）
- 根拠：Opus 5.5 の節は既定が `medium` に変わったので明示を求めています。コードレビューでは `medium` でも Opus 5 の `high` を上回ると書かれていますが、このプロジェクトでの測定は記録されていません。
- 対応：`measure`。`--effort` を素通しするオプションを加え、使ったeffortと解決後のモデルIDを `status.json` に記録します。オプションを渡さなければ挙動は今と同じです（下のhunk）。スイープは `medium` から始め、`low` と `high` を比べます。指標は、完了したレビュー1件あたりのコストと指摘の再現率です。

**[Low] H3 — レビュー全体の時間制限 900000ms**
- 場所：`src/host-session.mjs:22`（`skills/asc/references/host-session.md:77` に「既定15分」と記載）
- 調整されたモデル：不明
- 対応：`measure`。対象モデルでのレビュー所要時間の分布を測ります。確認した層はCLIプロセスの時間制限の1層だけで、APIリクエスト単位の制御は Claude Code 内部にあるため確認していません。時間切れは既に cause `timeout` として記録されています（`:311`）。値は変更しません。

**[Low] H4 — 改名時にモデルを切り替えてセッションを再開**
- 場所：`src/host-session.mjs:268`、`:468`
- 根拠：Opus の会話を Haiku で `--resume` すると、キャッシュ済みの前半部分が使えず、全文が再課金されます。Haiku 5.5 の単価は低いので金額への影響は小さいと見込まれますが、測っていません。
- 対応：`flag`。各レビューのusageから改名呼出しのトークン数を確認してください。完了状態は `status.json` だけで足りるか、モデルを呼ばない改名方法があるかは所有者の判断です。

**[Low] H4 — Claude経路でのrefusalの扱いが不明**
- 場所：`src/host-session.mjs:463`
- 根拠：`is_error` が偽で `result` が空でなければ成功として扱います。Opus 5.5 の分類器による拒否（`cyber` / `bio`）を CLI がどう返すかはコードから判断できません。拒否文がレビュー結果として `completed` 扱いになる可能性があります。サブエージェント経路は `stop_reason!=='end_turn'` で失敗にするので、こちらは安全側に倒れています。
- 対応：`flag`

**[Low] H4 — コンパクション後に案内が再提示されない**
- 場所：`src/edit-context.mjs:79`、`:110`
- 根拠：マーカーは session_id 単位で一時ディレクトリに残ります。そのため、コンパクションで案内の本文が要約から落ちても、二度と出ません。
- 対応：`flag`。フックの入力でコンパクションを判別できるかを確認してください。

**[Low] H2 — 協議の促し**
- 場所：`skills/asc/SKILL.md:23`（「迷ったら…サブエージェントと協議し」）
- 根拠：Opus 5.5 の節には委譲がどちらの方向に変わったかの記述がありません。Opus 5 の節には「委譲しやすくなった」とあります。
- 対応：`measure`。対象モデルでの1タスクあたりの起動数と協議回数を測ります。文面は prompt-audit の担当です。

**[Medium] 追加する価値があるもの — 壊れたタスクや環境を報告する手段**
- 場所：`scripts/run-claude-delivery.mjs:82`（ツールを定義している箇所）
- 調整されたモデル：none - a missing piece
- 根拠：無人の評価実行に、報告用の道筋がありません。
- 対応：`add`。ただしhunkは付けていません。追加すると固定してある評価条件（`runnerSha256`）と、過去のbaselineとの比較可能性が変わります。そのため、新しいプロトコル版として導入するかどうかを先に決める必要があります。

**変更しないもの（keep list）**：`--restricted` とツール制限、HEADと差分の再照合、サブエージェント記録の照合（項目2）。差分が大きすぎるときに切らずに停止する仕組みは、H4の切り詰めの基準を満たしています。変更ごとに1回の独立レビュー（項目5）。Fable の自動fallbackを禁じる規則（所有者の方針）。

日付と経過時間の表示は、リポジトリにレイテンシ目標が書かれていないので提案していません。

## 変更案（差分）— mechanical：`--effort` を渡さなければ挙動は変わりません

```diff
--- a/src/host-session.mjs
+++ b/src/host-session.mjs
@@ -22,2 +22,2 @@
  const options={ephemeral:false,timeout:900000,diffPaths:[]},seen=new Set();
- const names={'--name':'name','--model':'model','--rename-model':'renameModel','--executable':'executable','--prompt-file':'promptFile','--output-dir':'outputDir','--timeout-ms':'timeout','--diff-base':'diffBase'};
+ const names={'--name':'name','--model':'model','--effort':'effort','--rename-model':'renameModel','--executable':'executable','--prompt-file':'promptFile','--output-dir':'outputDir','--timeout-ms':'timeout','--diff-base':'diffBase'};
@@ -38,1 +38,3 @@
  if(options.renameModel!==undefined&&(options.host!=='claude'||!options.renameModel.trim()))throw Error('rename-model requires Claude and a model');
+ // No default: without --effort the Host's own default applies. The value is for an effort sweep on the review model to set.
+ if(options.effort!==undefined&&(options.host!=='claude'||!['low','medium','high','xhigh','max'].includes(options.effort)))throw Error('effort requires Claude and one of low, medium, high, xhigh, max');
@@ -191,2 +193,2 @@
-export function claudeReviewArguments({model,sessionId,instruction,ephemeral,name}){
- const args=['-p','--model',model,'--output-format','json',
+export function claudeReviewArguments({model,effort,sessionId,instruction,ephemeral,name}){
+ const args=['-p','--model',model,...(effort?['--effort',effort]:[]),'--output-format','json',
@@ -292,2 +294,2 @@
-export function claudeMissingOptions(helpText,ephemeral){
- const required=['--restricted','--tools','--permission-mode','--strict-mcp-config','--settings','--session-id','--append-system-prompt',ephemeral?'--no-session-persistence':'--name'];
+export function claudeMissingOptions(helpText,ephemeral,effort=false){
+ const required=['--restricted','--tools','--permission-mode','--strict-mcp-config','--settings','--session-id','--append-system-prompt',ephemeral?'--no-session-persistence':'--name',...(effort?['--effort']:[])];
@@ -437 +439 @@
- const state={schema:'asc-host-session/v1',host,cwd,targetDirectory,targetHead,model:model??null,ephemeral,
+ const state={schema:'asc-host-session/v1',host,cwd,targetDirectory,targetHead,model:model??null,effort:options.effort??null,ephemeral,
@@ -455 +457 @@
-   const missing=claudeMissingOptions(fs.readFileSync(helpFile,'utf8'),ephemeral);
+   const missing=claudeMissingOptions(fs.readFileSync(helpFile,'utf8'),ephemeral,options.effort!==undefined);
@@ -458 +460 @@
-   const args=claudeReviewArguments({model,sessionId:state.sessionId,instruction:targetInstruction,ephemeral,name:state.name});
+   const args=claudeReviewArguments({model,effort:options.effort,sessionId:state.sessionId,instruction:targetInstruction,ephemeral,name:state.name});
@@ -464 +466,2 @@
    write('result.txt',response.result+'\n');
+   // The model IDs the alias resolved to, so a measurement names the model it ran on.
+   state.resolvedModels=Object.keys(response.modelUsage??{});
```

`skills/asc/references/host-session.md:77` の後に1行足す案です：「`--effort`（Claudeのみ。low〜max）を省くとHostの既定で動く。使った値と解決後のモデルIDはstatus.jsonに残る。」

`test/test_host_session.mjs` は読んでいません。`claudeReviewArguments` と `claudeMissingOptions` の引数の組合せを確かめるテストの追加が必要です。このhunkは配布されるCLIの変更でもあります。

## 検証計画（Step 7）

This audit did not run your code or prompts, so it has not measured what any change does on your project. Test each change before you rely on it.

- **effortスイープ**：実際のレビュー差分20〜30件（今のレビューで見落としたものを含める）を使います。`low` / `medium` / `high` をそれぞれ2回ずつ、計120〜180回のレビューです。指標は、指摘の再現率と誤検出、レビュー1件あたりのコスト（課金区分別）、所要時間です。
- **費用の目安**：コードから見積もった概算で、測定ではありません。Opus 5.5 で1回あたりおよそ$0.3〜0.8、合計でおよそ$50〜150です。サブスクリプション内のCLIで実行する場合はAPI課金になりません。
- **同時に測るもの**：時間制限については、同じ実行で所要時間の分布を取ります。改名については、usageの中の改名呼出し分を別に集計します。
- 評価セットがなければ `/claude-api build-eval` を使えます。実行は承認があるまで行いません。

---

レポートと差分は、所有者やレビュアーに渡すページとしても公開できます。必要なら言ってください。
