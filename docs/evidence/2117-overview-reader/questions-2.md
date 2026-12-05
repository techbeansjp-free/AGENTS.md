次の文書だけを読んで、下の問いに日本語で短く答えてください。文書に書かれていないことは「書かれていない」と答えてください。推測で補わないでください。

<document>
# ASCの概要（人向けの1枚）

ASCを使う人・使うか決める人のための要約である。手順と条件の正本は[実行手順](USAGE.md)で、この1枚と食い違えば実行手順に従う。

## ASCがすること・しないこと

ASCは、Claude Code・Codexでの開発を、専用worktree（作業ごとの作業場所）、プロジェクトの規約、別Contextの独立レビュー、PRの提出、許可されたmergeと後片付けで結ぶ。実装・テストは今使っているAIがプロジェクトの開発環境で行う。`start`は作業場所と読む規約を示すだけで、Agentを起動しない。

ASCは固定の工程を強制しない。利用者のビルドは不要（Nodeは必要）。許可のないmerge・releaseはしない。`project-assets`はHostの権限設定（`permissions`）・`AGENTS.md`・ユーザー全体の設定を書き換えない。

## 既定で入るものと外し方

`project-assets <dir>`は差分を表示するだけで、`--apply`で適用する。適用すると`.agent-skill-chain/`に実行本体・Skill本文・資料を置く。Hostの入口は登録を選んだときだけ置く（`--register-claude-skill`で`.claude/skills/`と独立レビュー用の`.claude/agents/`、`--register-skill`でCodex用の`.agents/skills/`）。

Claude Codeを登録すると、`--apply`は次も既定で加える。どれも差分に表示され、適用時の辞退は記録されて再提案されない。

| 加えるもの | 置き場所と契機 | 働き | 辞退 |
| --- | --- | --- | --- |
| `edit-context` | `.claude/settings.json`の`PreToolUse`（`Edit\|Write\|MultiEdit\|NotebookEdit\|Bash`） | 変更の直前に当てはまる案内を示す。取り消せない再帰削除を拒否・確認し、外部を変える操作（`terraform apply`・`npm publish`等）を確認にし、名前の無い別セッションの起動を拒否する | `--no-edit-hook` |
| `spec-check` | 同じfileの`PostToolUse`（`Edit\|Write\|MultiEdit`） | 仕様書の編集の直後に点検する。止めない | `--no-spec-hook` |
| `resume-context` | 同じfileの`SessionStart`（`startup\|compact\|clear`） | compactionと`/clear`の後に現在地を示す。起動時は委任の記録の起票の行だけを示す | `--no-resume-hook` |
| ASCを読む契機 | `CLAUDE.md`の末尾の区切り付きの塊 | 該当する依頼でSkill本文を読ませる | `--no-read-trigger` |

一部だけ止めるには、Hostの設定の`env`（`.claude/settings.json`、個人だけなら`.claude/settings.local.json`）に置く。`ASC_EXTERNAL_CHANGE_ASK=0`は外部を変える操作の確認を、`ASC_SESSION_NAMING_DENY=0`は別セッションの拒否を外す。案内と再帰削除の判定は残る。

採用した後に外すには、`.claude/settings.json`の項目か`CLAUDE.md`の塊を手で消す（再提案されない）。全体の撤去は`uninstall <dir>`で確かめ、`--apply`で行う。管理資産・Host入口と、ASCが足した3つのhookの項目を取り除く。fileの形が変わっていれば取り除かず一覧に示す。利用者のfile、`CLAUDE.md`の塊、`.claude/settings.local.json`に手で書いた項目は残す。

既定で入らないもの：止まったことの通知（`notify`）、秘密の値を送る前に止める`secret-guard`、Hostの許可設定。使うなら利用者が登録する。CodexにはASCはhookを登録しない。

## 利用者が決めること

- merge：既定はPRの提出まで（専用branchへのpush、PR、CI・レビュー対応）。mergeは利用者が「このIssueはmergeまで」「常に許可」と明示したときだけ行う。PRの作成・CIの成功・レビューの合格から推定しない。「常に許可」はHostの永続指示（userの指示ファイル・memory等）に記録される（しないよう指示できる）。mergeがrelease・本番反映を自動で起動する構成では、mergeを本番の変更として扱い、それを含めた許可でだけ行う。
- release：mergeの許可に含まれない。別に許可する。
- 新たに承認を求める操作：取り消せない削除、本番環境の変更、依頼に含まれない外部への公開・送信（委任の記録で「（聞かずに行う）」とした起票を除く）、権限の拡大、計画外の大きな費用。
- 委任の記録：会話をまたいで任せる操作は、既定branchの`.agent-skill-chain/project/delegation.md`に範囲・条件・付与者・日時とともに書く。`delegation-check`が判定するのは「（聞かずに行う）」の起票の行だけで、merge等の委任は操作の直前に規則と照合する。許可設定への写し方は実行手順にある。

## 詳しい手順

- 導入・更新：[配布資産の導入・更新](USAGE.md#プロジェクト内の配布資産を導入更新する)、[Skillの登録](USAGE.md#hostから配布skillを選べるようにする)
- 撤去：[配布資産を撤去する](USAGE.md#配布資産を撤去する)
- hook：[変更の直前の案内](USAGE.md#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)、[外部を変える操作の確認](USAGE.md#外部を変える操作を確認つきにする)、[現在地の差込み](USAGE.md#compaction後に現在地を差し込む)、[読む契機](USAGE.md#ascを読む契機claude-codeでは導入時に既定で追記)
- 任意の保護：[通知](USAGE.md#止まったことを通知する)、[秘密の値](USAGE.md#秘密の値を送らない読ませない)、[確認つきの権限](USAGE.md#取り消せない操作を確認つきにする)
- 許可：[許可されたmerge](../skills/asc/SKILL.md#許可されたmerge)、[委任の記録](../skills/asc/references/coordination.md#委任の記録)、[承認契約](OWNER_APPROVAL.md)
</document>
問い:
1. ASCは何をするものか。1〜2文で。
2. ASCがしないことを2つ挙げよ。
3. 既定で入るhookをすべて挙げ、それぞれいつ動くかを書け。
4. 仕様書を編集したときに動くhookだけを外すには、どうするか。
5. 外部を変える操作の確認だけを止めるには、どうするか。
6. 既定では入らないものを挙げよ。
7. ASCを丸ごと外すには、どうするか。外しても残るものは何か。
8. Agentは利用者の許可なしにPRをmergeしてよいか。releaseはどうか。
9. 新たに利用者の承認が要る操作を挙げよ。
10. 詳しい手順はどこを読めばよいか。
11. 委任の記録にmergeの委任だけを書いた。delegation-checkで確かめられるか。
12. ASCを外したとき、hookの項目が取り除かれない場合はあるか。
