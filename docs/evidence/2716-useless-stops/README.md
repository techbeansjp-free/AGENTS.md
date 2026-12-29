<!-- evidence-summary: #2716 守る効果の無い停止（別セッションの名前・レビュー待ち・mergeの規則の関門・判定しない道具の確認）を外し、Stopを案内にする変更の棚卸し・replay（新たに止まる行0）・Claude Codeの実Host確認（systemMessageは通知で表示、続行なし）・Codexの隔離した実Host確認（systemMessageを受け入れ、続行なし。execでは本文を表示しない。ASC_STOP_BLOCK=1で続行）。このためCodexの既定はblockのまま（ASC_STOP_BLOCK=0で案内だけ。調停者の決定） -->
# #2716 守る効果の無い停止を外すことの証拠

対象：fix/2716-drop-useless-stops（base origin/main e229ad3b5）。数はすべて集計だけ。corpus の命令の本文はここに入れない。

## 1. 判定の棚卸し（完了の基準 1）

頻度は toolDecision の replay による。対象は Bash の実 corpus で、24,414 行（count で重みを付けると 28,498）。Bash 以外の道具と Stop hook は corpus に入っていない。Stop の数は、この機械の hook の状態記録（stop mark）から数えた。

| 判定 | 止めるもの | 頻度（origin/main） | 防ぐ失敗 | 処置 |
|---|---|---|---|---|
| sessionNaming（`session.claude`・`session.codex`・`session.deep`） | 名前の無い `claude -p`、`--ephemeral` の無い `codex exec` | 既定では 0（off）。`ASC_SESSION_NAMING_DENY=1` なら 93（codex 50・claude 43） | セッション一覧の見た目だけ | 外した |
| reviewWait（`review.wait`・`review.prepare`） | 背景起動・未準備の独立レビュー subagent | 未測定（Agent は corpus に無い）。既定は off | 照合は `host-session claude-subagent --complete` が持つ | 外した（案内は残す） |
| ruleGate merge-grant | 規則を届けていない session の最初の `gh pr merge` | 各行を session の最初の呼出しとすると 993 | merge の規則が読まれないこと。規則は merge-check が出し、merge guard がその合格を要る | 外した。merge guard かその照合を外した場合は、入口が Skill を呼ぶよう示す |
| ruleGate model-selection | 規則を届けていない最初のモデル指定の起動 | 1,179 | 起動前に規則が届くこと | 残す |
| FAILED_CHECK | 形の壊れた入力・壊れた `agent_id` | Bash 以外は未測定。Bash は全行で変化 0 | 読む道具を読めないまま通すこと | 何も読まない道具は通す。Bash・Monitor・Agent・Task と、道具名が読めない入力は確認のまま |
| OVERSIZED_CHECK | 1 MiB を超える入力 | 未測定 | 読めない部分の命令を通すこと | 同上 |
| Stop（review・起票） | 未レビューの commit を残した終わり、起票を委ねた終わり | review の stop mark 15 件（2 session）、起票 0 件。記録は 137 session 分 | レビューの証拠は merge-check が確かめる | Claude Code の既定は `systemMessage` で 1 回案内し、`ASC_STOP_BLOCK=1` で block に戻す。Codex は本文を表示しないため既定は block のまま、`ASC_STOP_BLOCK=0` で案内だけ |
| merge.head・merge.evidence・`--admin`・削除・外部変更・commit・gh write・memory | 取り消せない・本番に効く操作 | merge.evidence 497・merge.head 494・merge.queue.unreadable 166・ghapi.unread 141・commit.* 105・delete.* 48・external.ask 1,912・external.operation 1 | 誤った merge・削除・本番変更 | 変更なし（head も同数） |

## 2. replay（完了の基準 3：新たに止まる行は 0）

| 方法 | 行 | 結果 |
|---|---|---|
| toolDecision（実 fs、base と head を比べる） | 24,414（重み 28,498） | 新たに止まる行 0、新たに通る行 0（pass→pass 25,136・ask→ask 1,936・deny→deny 1,426） |
| ruleGate（規則をまだ届けていない状態） | 同上 | deny は 2,168 から 1,179 に減った。減った分は gate.merge-grant だけ |
| `scripts/guard-replay.mjs`（stub） | 24,414 | regressions 0・newlyPassing 0（ask→ask 1,738・deny→deny 1・pass→pass 22,675） |
| `scripts/guard-replay.mjs --real-fs` | 24,414 | regressions 0・newlyPassing 0（ask→ask 2,031・deny→deny 1・pass→pass 22,382） |
| `scripts/guard-replay.mjs --synthetic` | 500 | regressions 0・newlyPassing 0（ask→ask 441・deny→deny 29・pass→pass 30） |

## 3. 実 Host での Stop の `systemMessage`

使い捨ての合成 repo で、Claude Code 2.1.353 の `claude -p … --settings <file> --no-session-persistence --output-format stream-json --verbose` を実行した。Stop hook は、この branch の `runDelegationStopHook` を呼ぶ小さな script にした。差し替えたのは理由の部分だけで、これは worktree の記録が要る条件の代わり。GitHub への書き込みは無い。

| 設定 | hook の出力 | Host の動作 |
|---|---|---|
| 既定 | `{"systemMessage":"…"}` | `system`/`informational` の事象 `Stop says: …`（level notice）を表示。`num_turns` 1 で、続きは起きない |
| `ASC_STOP_BLOCK=1` | `{"decision":"block","reason":"…"}` | 「Stop hook feedback: …」を model に返して続行。`num_turns` 3 |

Codex 0.177.3（調停者の決定により、使い捨ての `CODEX_HOME` で確かめた）：

- 隔離の手順：
  - `CODEX_HOME` は scratch の dir にした。写したのは認証の file と、config の model の 3 行だけ。これに `[features] hooks = true` と、clone の path の trust を足した。
  - hook の trust は、その起動に限る `--dangerously-bypass-hook-trust` で外した。
  - 利用者の `~/.codex` には書いていない。`config.toml`・`auth.json` の SHA-256 と、一覧の hash を前後で比べ、同じだった。終わった後、写した dir は消した。
- 確かめた場所：HEAD 962826f85 を独立に clone した中。`project-assets --register-skill --apply` が作った `.codex/hooks.json` と `managed-runtime` を、clone の根に置いた（Codex は linked worktree の hook を読まないため）。
- 条件：clone の linked worktree に、Codex の session id を記した `worktree-create` の origin と、レビューの無い commit を置いた。Stop は `ASC_HOOK_TRACE` で記録した。

| 実行 | Stop の判定（trace） | Codex の動作 |
|---|---|---|
| origin の無い 1 turn 目 | none | 終わる |
| 既定（レビューの無い commit あり） | inject（`systemMessage`） | `hook: Stop Completed`。turn は続かずに終わる |
| `ASC_STOP_BLOCK=1`（新しい commit） | block | 止まった理由を model に返して続行した（model は `review-run` を実行した） |
| 同じ条件の再度（同じ HEAD） | none | 1 回だけで、出し直さない |
| 起票の語を含む答え（`ASC_REVIEW_STOP=0`） | none | 起票の経路の Node は動いた（約 1.5 秒）。案内が出なかったのは、委任の記録と `delegation-check` の AUTHORIZED（GitHub を読む）を、この隔離では置けなかったため。出力の形は review の経路と同じ |

- 対照の hook：`{"systemMessage":"…"}` を出す hook は `hook: Stop Completed`（受け入れる）、JSON でない出力の hook は `hook: Stop Failed` になった。つまり Codex は `systemMessage` を拒否しない。
- 表示：`codex exec` の出力（人が読む形・`--json`・rollout の記録）には、`systemMessage` の本文が出なかった。TUI での表示は、この確認の範囲外。

この結果を受けて、調停者の決定（[PR #2735 のコメント 8179162164](https://github.com/techbeansjp-free/AGENTS.md/pull/2735#issuecomment-8179162164)、[#2716 のコメント 8179446688](https://github.com/techbeansjp-free/AGENTS.md/issues/2716#issuecomment-8179446688)）により、Codex の既定は block のままにした（きっかけは再レビュー 004 の M1）。`src/codex-hook.mjs` が `asc_host: codex` を付けて `delegation-stop` に渡し、`ASC_STOP_BLOCK=0` を付けたときだけ案内にする。Claude Code の既定は `systemMessage` で、ここは変えていない。
