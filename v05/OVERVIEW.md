# ASCの概要（人向けの1枚）

正本は[実行手順](USAGE.md)で、食い違えばそちらに従う。

## ASCがすること・しないこと

ASCは、Claude Code・Codexでの開発を、専用worktree、規約、別Contextの独立レビュー、PRの提出、許可されたmergeと後片付けで結ぶ。実装・テストは使用中のAIが行う。

ASCは固定の工程を強制しない。ビルドは不要（Nodeは必要）。`project-assets`はHostの権限設定・`AGENTS.md`・ユーザー全体の設定を変えない。

## 既定で入るものと外し方

`project-assets <dir>`は差分の表示だけで、`--apply`で`.agent-skill-chain/`に本体・Skill・資料を置く。Host入口は選んだ時だけ置く（`--register-claude-skill`で`.claude/skills/`と独立レビュー用の`.claude/agents/`、`--register-skill`でCodex用の`.agents/skills/`）。

Claude Codeを登録すると、`--apply`は次も既定で加える。どれも差分に出し、辞退は記録し再提案しない。

| 加えるもの | 置き場所・契機 | 働き | 辞退 |
| --- | --- | --- | --- |
| `edit-context` | `PreToolUse`（`Edit\|Write\|MultiEdit\|NotebookEdit\|Bash\|Agent\|Task`） | 変更の直前に案内を示す。既定で拒否するのは、明示した根（`/`・home・repositoryの根・`.git`等）の取り消せない再帰削除と、Hostのdeny規則を`git -C <dir> commit`等にも当てる`commit.rule`だけ。mergeの照合（`ASC_MERGE_GUARD=1`）・gh apiの書込み（`ASC_GH_WRITE_GUARD=1`）・memoryへの書込み（`ASC_MEMORY_GUARD=1`）の拒否はopt-in。確認は求めない。モデル選択の規則は最初のサブエージェントの起動の結果と一緒に示す（止めない） | `--no-edit-hook` |
| `spec-check` | `PostToolUse`（`Edit\|Write\|MultiEdit`） | 仕様書の編集直後に点検（止めない） | `--no-spec-hook` |
| `resume-context` | `SessionStart`（`startup\|compact\|clear`） | compaction・`/clear`後に現在地、起動時は委任の起票の行だけを示す | `--no-resume-hook` |
| `secret-guard` | `UserPromptSubmit` | 秘密らしい文字列を含む入力を送信前に止める（完全ではない。貼った値は再発行する） | `--no-secret-guard-hook` |
| `delegation-stop` | `Stop` | 委任済みの起票を利用者に委ねる応答と、未レビューのcommitを残す応答に1回案内を出す | `--no-delegation-stop-hook` |
| `prompt-context` | `UserPromptSubmit` | merge・許可・委譲の語を含む入力に、その規則を添える | `--no-prompt-context-hook` |
| ASCを読む契機 | `CLAUDE.md`末尾の塊 | 該当する依頼でSkill本文を読ませる | `--no-read-trigger` |

一部は`env`（個人だけなら`.claude/settings.local.json`）の`ASC_SECRET_GUARD=0`（秘密の検査）、`ASC_DELEGATION_STOP=0`・`ASC_REVIEW_STOP=0`（応答の終わりの案内。Claudeは`ASC_STOP_BLOCK=1`で止める。`codex exec`は案内を表示せず既定で止め、`=0`では止めず案内も見えない）、`ASC_PROMPT_CONTEXT=0`（規則の添付）、`ASC_NOTIFY=0`（通知）で外せる。`ASC_MERGE_GUARD=1`でmergeも止める。案内と再帰削除の判定、モデル指定の起動の拒否は残る。

採用後に外すには、Host設定の項目か`CLAUDE.md`の塊を手で消す（再提案されない）。全体は`uninstall <dir>`で確かめ、`--apply`で管理資産・Host入口と、採用を記録したhook（既定の6つのhookと通知・shimのうち）を取り除く。形が1つでも違えばhookは全部残し、消し方を示す。利用者のfile、`CLAUDE.md`の塊、手で書いた項目は残す。

既定で入らないもの：`notify`（確認待ち・入力待ちのOS通知。`--notify-hook`で加える）、`exec-shim`（gh・git起動時。`--exec-shim-hook`）、Hostの許可設定（`permissions`。利用者が書く。[例](USAGE.md#取り消せない操作を確認つきにする)）。
Slackへは`notify`と個人の環境変数`ASC_NOTIFY_SLACK_WEBHOOK`（秘密のURL。fileに書かない）で送る。Codexは`.codex/hooks.json`（信頼承認要）。

## 利用者が決めること

- merge：既定は専用branchへのpush・PR・CI・レビュー対応まで。mergeは利用者が「このIssueはmergeまで」「常に許可」と明示した時だけ（PR・CI等から推定しない）。「常に許可」はHostの永続指示（memory等）に記録される（断れる）。mergeがrelease・本番反映を自動で起動する（不明を含む）構成では、それを含めた許可でだけ行う。
- release：mergeの許可に含まれず、別に許可する。
- 承認を求める操作：取り消せない削除、本番の変更、依頼に含まれない外部への公開・送信（委任の記録で「（聞かずに行う）」の起票を除く）、権限の拡大、計画外の大きな費用。
- 委任の記録：会話をまたぐ委任は、既定branchの`.agent-skill-chain/project/delegation.md`に範囲・条件・付与者・日時を書く。`delegation-check`は「（聞かずに行う）」の起票の行だけを判定し、merge等の委任は操作の直前に規則と照合する。

## 詳しい手順

- 導入：[導入・更新](USAGE.md#プロジェクト内の配布資産を導入更新する)、[Skill登録](USAGE.md#hostから配布skillを選べるようにする)、[撤去](USAGE.md#配布資産を撤去する)
- hook：[直前の案内](USAGE.md#変更の直前に当てはまるascの案内を示すclaude-codeでは導入時に既定で登録)、[危険な操作を止めるもの](USAGE.md#危険な操作を止めるもの)、[現在地](USAGE.md#compaction後に現在地を差し込む)、[通知](USAGE.md#止まったことを通知する)、[秘密の値](USAGE.md#秘密の値を送らない読ませない)、[読む契機](USAGE.md#ascを読む契機claude-codeでは導入時に既定で追記)
- 許可：[merge](../skills/asc/references/merge-grant.md#許可の段階と範囲)、[委任の記録](../skills/asc/references/coordination.md#委任の記録)、[承認契約](OWNER_APPROVAL.md)
