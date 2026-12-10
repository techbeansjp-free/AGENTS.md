# ASCの概要（人向けの1枚）

ASCを使う人・使うか決める人向けの要約。正本は[実行手順](USAGE.md)で、食い違えばそちらに従う。

## ASCがすること・しないこと

ASCは、Claude Code・Codexでの開発を、専用worktree（作業ごとの場所）、プロジェクトの規約、別Contextの独立レビュー、PRの提出、許可されたmergeと後片付けで結ぶ。実装・テストは今使っているAIが行う。

ASCは固定の工程を強制しない。利用者のビルドは不要（Nodeは必要）。`project-assets`はHostの権限設定・`AGENTS.md`・ユーザー全体の設定を書き換えない。

## 既定で入るものと外し方

`project-assets <dir>`は差分の表示だけで、`--apply`で`.agent-skill-chain/`に本体・Skill・資料を置く。Hostの入口は選んだときだけ置く（`--register-claude-skill`で`.claude/skills/`と独立レビュー用の`.claude/agents/`、`--register-skill`でCodex用の`.agents/skills/`）。

Claude Codeを登録すると、`--apply`は次も既定で加える（hookは`.claude/settings.json`へ）。どれも差分に表示され、辞退は記録されて再提案されない。

| 加えるもの | 置き場所・契機 | 働き | 辞退 |
| --- | --- | --- | --- |
| `edit-context` | `PreToolUse`（`Edit\|Write\|MultiEdit\|NotebookEdit\|Bash\|Agent\|Task`） | 変更の直前に案内を示す。取り消せない再帰削除を拒否・確認し、外部変更（`terraform apply`等）を確認にする | `--no-edit-hook` |
| `spec-check` | `PostToolUse`（`Edit\|Write\|MultiEdit`） | 仕様書の編集の直後に点検する。止めない | `--no-spec-hook` |
| `resume-context` | `SessionStart`（`startup\|compact\|clear`） | compactionと`/clear`の後に現在地を、起動時は委任の起票の行だけを示す | `--no-resume-hook` |
| `secret-guard` | `UserPromptSubmit` | 秘密らしい文字列を含む入力をモデルへ送る前に止める。完全ではない。本物の値を貼ったら発行し直す | `--no-secret-guard-hook` |
| `delegation-stop` | `Stop` | 委任の記録が許可した起票を利用者に委ねて終える応答を、一度だけ止める | `--no-delegation-stop-hook` |
| `prompt-context` | `UserPromptSubmit` | merge・許可や委譲に触れる入力に、入口から外したASCの規則（許可の段階と範囲・サブエージェントのモデル選択）を全文で1回添える。止めない | `--no-prompt-context-hook` |
| ASCを読む契機 | `CLAUDE.md`の末尾の区切り付きの塊 | 該当する依頼でSkill本文を読ませる | `--no-read-trigger` |

一部を止めるには`env`（個人だけなら`.claude/settings.local.json`）に置く。`ASC_EXTERNAL_CHANGE_ASK=0`（外部変更の確認）、`ASC_SECRET_GUARD=0`（秘密の検査）、`ASC_DELEGATION_STOP=0`（応答の停止）、`ASC_PROMPT_CONTEXT=0`（入力への規則の添付）、`ASC_NOTIFY=0`（通知）で外せる。案内と再帰削除の判定は残る。別セッション・独立レビューの起動の拒否は既定で無効（`ASC_SESSION_NAMING_DENY=1`・`ASC_REVIEW_WAIT=1`で有効）。

採用後に外すには、`.claude/settings.json`の項目か`CLAUDE.md`の塊を手で消す（再提案されない）。全体は`uninstall <dir>`で確かめ、`--apply`で管理資産・Host入口と、採用を記録したhook（既定の6つのhookと通知のうち）を取り除く。1つでも形が違えばhookはどれも取り除かず、手で消す案内を示す。利用者のfile、`CLAUDE.md`の塊、手で書いた項目は残す。

既定で入らないもの：`notify`（確認待ち・入力待ちのOS通知。`--notify-hook`で加える）、Slackへの送信、Hostの許可設定（`permissions`。利用者が書く）。
Slackへは、`notify`を加え、秘密のURLを個人の環境変数`ASC_NOTIFY_SLACK_WEBHOOK`に置けば送る（fileに書かない）。CodexにはASCはhookを登録しない。

## 利用者が決めること

- merge：既定は専用branchへのpush・PR・CI・レビュー対応まで。mergeは利用者が「このIssueはmergeまで」「常に許可」と明示したときだけで、PR・CI・レビューの結果から推定しない。「常に許可」はHostの永続指示（memory等）に記録される（しないよう指示できる）。mergeがrelease・本番反映を自動で起動する（不明を含む）構成では、それを含めた許可でだけ行う。
- release：mergeの許可に含まれない。別に許可する。
- 承認を求める操作：取り消せない削除、本番環境の変更、依頼に含まれない外部への公開・送信（委任の記録で「（聞かずに行う）」とした起票を除く）、権限の拡大、計画外の大きな費用。
- 委任の記録：会話をまたぐ委任は、既定branchの`.agent-skill-chain/project/delegation.md`に範囲・条件・付与者・日時を書く。`delegation-check`が判定するのは「（聞かずに行う）」の起票の行だけで、merge等の委任は操作の直前に規則と照合する。

## 詳しい手順

- 導入：[導入・更新](USAGE.md#プロジェクト内の配布資産を導入更新する)、[Skill登録](USAGE.md#hostから配布skillを選べるようにする)、[撤去](USAGE.md#配布資産を撤去する)
- hook：[直前の案内](USAGE.md#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)、[外部変更](USAGE.md#外部を変える操作を確認つきにする)、[現在地](USAGE.md#compaction後に現在地を差し込む)、[通知](USAGE.md#止まったことを通知する)、[秘密の値](USAGE.md#秘密の値を送らない読ませない)、[読む契機](USAGE.md#ascを読む契機claude-codeでは導入時に既定で追記)、任意の[確認つきの権限](USAGE.md#取り消せない操作を確認つきにする)
- 許可：[merge](../skills/asc/references/merge-grant.md#許可の段階と範囲)、[委任の記録](../skills/asc/references/coordination.md#委任の記録)、[承認契約](OWNER_APPROVAL.md)
