1. ASCは、Claude Code・Codexでの開発を、専用worktree、プロジェクトの規約、別Contextの独立レビュー、PRの提出、許可されたmergeと後片付けで結ぶものです。実装・テストは今使っているAIがプロジェクトの開発環境で行います。

2. 次の2つです(ほかにもあります)。
   - 固定の工程を強制しない。
   - 許可のないmerge・releaseをしない。

3. Claude Codeを登録して`--apply`した場合に、既定で入るhookは次の3つです。CodexにはASCはhookを登録しません。

   | hook | 動くとき |
   | --- | --- |
   | `edit-context` | `PreToolUse`(`Edit\|Write\|MultiEdit\|NotebookEdit\|Bash`)。変更の直前 |
   | `spec-check` | `PostToolUse`(`Edit\|Write\|MultiEdit`)。仕様書の編集の直後 |
   | `resume-context` | `SessionStart`(`startup\|compact\|clear`)。起動時、compaction後、`/clear`後 |

4. 導入時なら`--no-spec-hook`で辞退します。採用後は`.claude/settings.json`の該当項目を手で消します(再提案されません)。

5. Hostの設定の`env`(`.claude/settings.json`、個人だけなら`.claude/settings.local.json`)に`ASC_EXTERNAL_CHANGE_ASK=0`を置きます。案内と再帰削除の判定は残ります。

6. 止まったことの通知(`notify`)、秘密の値を送る前に止める`secret-guard`、Hostの許可設定です。また、Hostの入口は登録を選んだときだけ置かれます。

7. `uninstall <dir>`で確かめ、`--apply`で実行します。管理資産・Host入口と、ASCが足した3つのhookの項目が取り除かれます。残るのは、利用者のfile、`CLAUDE.md`の塊、`.claude/settings.local.json`に手で書いた項目です。fileの形が変わっていて取り除けないものは残り、一覧に示されます。

8. mergeしてはいけません。既定はPRの提出までで、利用者の明示の許可が必要です。releaseもmergeの許可に含まれず、別の許可が必要です。mergeがrelease・本番反映を自動で起動する構成では、それを含めた許可でだけmergeします。

9. 次の操作です。
   - 取り消せない削除
   - 本番環境の変更
   - 依頼に含まれない外部への公開・送信(委任の記録で「(聞かずに行う)」とした起票を除く)
   - 権限の拡大
   - 計画外の大きな費用

10. 手順と条件の正本は実行手順(`USAGE.md`)で、この文書と食い違えば実行手順に従います。導入・更新、Skillの登録、撤去、hook、任意の保護はそれぞれ`USAGE.md`の該当節を読みます。許可については`SKILL.md`の「許可されたmerge」、`coordination.md`の「委任の記録」、`OWNER_APPROVAL.md`を読みます。

11. 確かめられません。`delegation-check`が判定するのは「(聞かずに行う)」の起票の行だけです。mergeの委任は、操作の直前に規則と照合します。

12. あります。fileの形が変わっていれば取り除かず、一覧に示します。
