<!-- evidence-summary: #2716 守る効果の無い停止（別セッションの名前・レビュー待ち・mergeの規則の関門・判定しない道具の確認）を外し、Stopを案内にする変更の棚卸し・replay（新たに止まる行0）・Claude Codeの実Host確認（systemMessageは通知で表示、続行なし）。Codexは未確認 -->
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
| Stop（review・起票） | 未レビューの commit を残した終わり、起票を委ねた終わり | review の stop mark 15 件（2 session）、起票 0 件。記録は 137 session 分 | レビューの証拠は merge-check が確かめる | 既定は `systemMessage` で 1 回案内する。`ASC_STOP_BLOCK=1` で block に戻す |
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

Codex 0.177.3：未確認。project の `.codex/hooks.json` は untrusted の project 設定として読まれない（「Untrusted project-local configuration is disabled」）。動かすには `codex exec --trust` が要るが、これは利用者の Codex 設定に trust を永続して書き込むので、実行しなかった。Codex の Stop の経路（`src/codex-hook.mjs`）は子の stdout をそのまま渡し、この変更では触れていない。Codex で `systemMessage` が表示されるかは、trust 済みの環境で確かめる必要がある。
