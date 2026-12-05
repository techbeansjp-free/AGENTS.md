# ASCの概要（人向けの1枚）

ASCを使う人・使うか決める人向けの要約。正本は[実行手順](USAGE.md)で、食い違えばそちらに従う。

## ASCがすること・しないこと

ASCは、Claude Code・Codexでの開発を、専用worktree（作業ごとの場所）、プロジェクトの規約、別Contextの独立レビュー、PRの提出、許可されたmergeと後片付けで結ぶ。実装・テストは今使っているAIが行う。`start`は作業場所と読む規約を示すだけで、Agentを起動しない。

ASCは固定の工程を強制しない。利用者のビルドは不要（Nodeは必要）。`project-assets`はHostの権限設定・`AGENTS.md`・ユーザー全体の設定を書き換えない。

## 既定で入るものと外し方

`project-assets <dir>`は差分の表示だけで、`--apply`で`.agent-skill-chain/`に実行本体・Skill本文・資料を置く。Hostの入口は選んだときだけ置く（`--register-claude-skill`で`.claude/skills/`と独立レビュー用の`.claude/agents/`、`--register-skill`でCodex用の`.agents/skills/`）。

Claude Codeを登録すると、`--apply`は次も既定で加える（hookは`.claude/settings.json`へ）。どれも差分に表示され、辞退は記録されて再提案されない。

| 加えるもの | 置き場所・契機 | 働き | 辞退 |
| --- | --- | --- | --- |
| `edit-context` | `PreToolUse`（`Edit\|Write\|MultiEdit\|NotebookEdit\|Bash`） | 変更の直前に案内を示す。取り消せない再帰削除を拒否・確認し、外部変更（`terraform apply`・`npm publish`等）を確認にし、名前の無い別セッションの起動を拒否する | `--no-edit-hook` |
| `spec-check` | `PostToolUse`（`Edit\|Write\|MultiEdit`） | 仕様書の編集の直後に点検する。止めない | `--no-spec-hook` |
| `resume-context` | `SessionStart`（`startup\|compact\|clear`） | compactionと`/clear`の後に現在地を、起動時は委任の記録の起票の行だけを示す | `--no-resume-hook` |
| `secret-guard` | `UserPromptSubmit` | 秘密らしい文字列を含む入力を会話のモデルへ送る前に止める。完全ではなく、すり抜けやsession名の生成への送信はあり得る。本物の値は貼ったら発行し直す | `--no-secret-guard-hook` |
| `notify` | `Notification`（`permission_prompt\|idle_prompt\|elicitation_dialog`） | 確認待ち・入力待ちをOSで通知する（macOS・Linuxの`notify-send`） | `--no-notify-hook` |
| ASCを読む契機 | `CLAUDE.md`の末尾の区切り付きの塊 | 該当する依頼でSkill本文を読ませる | `--no-read-trigger` |

一部を止めるには`env`（共有の`.claude/settings.json`か、個人だけなら`.claude/settings.local.json`）に置く。`ASC_EXTERNAL_CHANGE_ASK=0`は外部変更の確認を、`ASC_SESSION_NAMING_DENY=0`は別セッションの起動の拒否を、`ASC_SECRET_GUARD=0`は秘密の検査を、`ASC_NOTIFY=0`は通知を外す。案内と再帰削除の判定は残る。

採用後に外すには、`.claude/settings.json`の項目か`CLAUDE.md`の塊を手で消す（再提案されない）。全体は`uninstall <dir>`で確かめ、`--apply`で管理資産・Host入口と、ASCが足した5つのhookを取り除く。足した形と違えばどれも取り除かず一覧に示す。利用者のfile、`CLAUDE.md`の塊、`.claude/settings.local.json`に手で書いた項目は残す。

既定で入らないもの：Slackへの送信、Hostの許可設定（`permissions`。利用者が書く）。
Slackへは、秘密のURLを個人の環境変数`ASC_NOTIFY_SLACK_WEBHOOK`に置けば`notify`が送る（repositoryや設定fileに書かない）。CodexにはASCはhookを登録しない。

## 利用者が決めること

- merge：既定は専用branchへのpush・PR・CI・レビュー対応まで。mergeは利用者が「このIssueはmergeまで」「常に許可」と明示したときだけで、PR・CI・レビューの結果から推定しない。「常に許可」はHostの永続指示（memory等）に記録される（しないよう指示できる）。mergeがrelease・本番反映を自動で起動する（不明を含む）構成では、それを含めた許可でだけ行う。
- release：mergeの許可に含まれない。別に許可する。
- 承認を求める操作：取り消せない削除、本番環境の変更、依頼に含まれない外部への公開・送信（委任の記録で「（聞かずに行う）」とした起票を除く）、権限の拡大、計画外の大きな費用。
- 委任の記録：会話をまたぐ委任は、既定branchの`.agent-skill-chain/project/delegation.md`に範囲・条件・付与者・日時を書く。`delegation-check`が判定するのは「（聞かずに行う）」の起票の行だけで、merge等の委任は操作の直前に規則と照合する。

## 詳しい手順

- 導入：[導入・更新](USAGE.md#プロジェクト内の配布資産を導入更新する)、[Skill登録](USAGE.md#hostから配布skillを選べるようにする)、[撤去](USAGE.md#配布資産を撤去する)
- hook：[直前の案内](USAGE.md#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)、[外部変更](USAGE.md#外部を変える操作を確認つきにする)、[現在地](USAGE.md#compaction後に現在地を差し込む)、[通知](USAGE.md#止まったことを通知する)、[秘密の値](USAGE.md#秘密の値を送らない読ませない)、[読む契機](USAGE.md#ascを読む契機claude-codeでは導入時に既定で追記)、任意の[確認つきの権限](USAGE.md#取り消せない操作を確認つきにする)
- 許可：[merge](../skills/asc/SKILL.md#許可されたmerge)、[委任の記録](../skills/asc/references/coordination.md#委任の記録)、[承認契約](OWNER_APPROVAL.md)
