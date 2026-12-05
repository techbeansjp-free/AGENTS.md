1. **ASCとは**：Claude Code・Codexでの開発を、専用worktree、プロジェクトの規約、別Contextの独立レビュー、PRの提出、許可されたmergeと後片付けで結ぶものです。実装・テストは今使っているAIがプロジェクトの開発環境で行います。

2. **しないこと**（例を2つ）：
   - 固定の工程を強制しない。
   - Hostの権限設定（`permissions`）・`AGENTS.md`・ユーザー全体の設定を書き換えない。

3. **既定で入るhook**（Claude Codeを登録して`--apply`した場合）：
   - `edit-context`：`PreToolUse`（`Edit|Write|MultiEdit|NotebookEdit|Bash`）。これらのツールの実行直前に動く。
   - `spec-check`：`PostToolUse`（`Edit|Write|MultiEdit`）。仕様書の編集直後に点検する（止めない）。
   - `resume-context`：`SessionStart`（`startup|compact|clear`）。compactionと`/clear`の後に現在地を示し、起動時は委任の記録の起票の行だけを示す。

   このほか`CLAUDE.md`末尾に「ASCを読む契機」の塊も加わりますが、表ではhookの設定ではありません。CodexにはASCはhookを登録しません。

4. **仕様書編集時のhookだけを外す**：適用時なら`--no-spec-hook`で辞退します。採用後なら`.claude/settings.json`の該当項目を手で消します。

5. **外部を変える操作の確認だけを止める**：Hostの設定の`env`（`.claude/settings.json`、個人だけなら`.claude/settings.local.json`）に`ASC_EXTERNAL_CHANGE_ASK=0`を置きます。案内と再帰削除の判定は残ります。

6. **既定で入らないもの**：止まったことの通知（`notify`）、秘密の値を送る前に止める`secret-guard`、Hostの許可設定。

7. **丸ごと外す**：`uninstall <dir>`で確かめ、`--apply`で実行します。管理資産・Host入口・ASCが足した3つのhookの項目が取り除かれます。`CLAUDE.md`の塊と利用者のfileは残り、塊は手で消します。

8. **mergeとrelease**：許可なしのmergeは不可です。既定はPRの提出までで、利用者が「このIssueはmergeまで」「常に許可」と明示したときだけ行います。releaseはmergeの許可に含まれず、別の許可が必要です。

9. **新たに承認が要る操作**：取り消せない削除、本番環境の変更、依頼に含まれない外部への公開・送信、権限の拡大、計画外の大きな費用。

10. **詳しい手順**：正本は実行手順（`USAGE.md`）で、この要約と食い違えばそちらに従います。導入・更新、Skillの登録、撤去、hook、任意の保護は`USAGE.md`の各節を読みます。許可については`../skills/asc/SKILL.md`（許可されたmerge）、`../skills/asc/references/coordination.md`（委任の記録）、`OWNER_APPROVAL.md`（承認契約）です。
