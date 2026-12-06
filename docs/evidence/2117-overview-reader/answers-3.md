1. ASCは、Claude Code・Codexでの開発を、専用worktree、プロジェクトの規約、別Contextの独立レビュー、PRの提出、許可されたmergeと後片付けで結ぶ。実装・テストは今使っているAIが行う。

2. しないこと：固定の工程を強制しない。Hostの権限設定・`AGENTS.md`・ユーザー全体の設定を書き換えない（利用者のビルドも不要）。

3. 既定のhook（Claude Code登録時、`.claude/settings.json`）：
   - `edit-context`：`PreToolUse`（Edit/Write/MultiEdit/NotebookEdit/Bash/Agent/Task）で、変更の直前。
   - `spec-check`：`PostToolUse`（Edit/Write/MultiEdit）で、仕様書の編集直後。
   - `resume-context`：`SessionStart`（startup/compact/clear）で、起動時とcompaction・`/clear`の後。
   - `secret-guard`：`UserPromptSubmit`で、入力をモデルへ送る前。
   - `delegation-stop`：`Stop`で、応答の終了時。

4. `--apply`時に`--no-spec-hook`を付ける。採用後なら`.claude/settings.json`の該当項目を手で消す。

5. `env`（個人だけなら`.claude/settings.local.json`）に`ASC_EXTERNAL_CHANGE_ASK=0`を置く。

6. `notify`（OS通知）、Slackへの送信、Hostの許可設定（`permissions`、利用者が書く）。CodexにはASCはhookを登録しない。

7. `uninstall <dir>`で確かめ、`--apply`で管理資産・Host入口と、採用を記録したhookを取り除く。残るもの：利用者のfile、`CLAUDE.md`の塊、手で書いた項目。

8. mergeは、利用者が「このIssueはmergeまで」「常に許可」と明示したときだけ。推定は不可。releaseはmergeの許可に含まれず、別に許可が必要。

9. 取り消せない削除、本番環境の変更、依頼に含まれない外部への公開・送信（「（聞かずに行う）」とした起票を除く）、権限の拡大、計画外の大きな費用。

10. USAGE.md（正本）の各節。許可関連は`../skills/asc/SKILL.md#許可されたmerge`、`../skills/asc/references/coordination.md#委任の記録`、`OWNER_APPROVAL.md`。

11. 確かめられない。`delegation-check`が判定するのは「（聞かずに行う）」の起票の行だけで、merge等の委任は操作の直前に規則と照合する。

12. ある。採用を記録したhookのうち1つでも形が違えば、hookはどれも取り除かれず、手で消す案内が示される。

13. 既定では入らない。`--notify-hook`で加える。

14. `edit-context`が、背景や準備なしの独立レビューの起動を拒否する。止めるには`ASC_REVIEW_WAIT=0`を`env`に置く。
