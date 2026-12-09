# agent-skill-chain v0.5

ASCがすること・既定で入るもの・外し方・利用者が決めることは[1枚の概要](https://github.com/techbeansjp-free/AGENTS.md/blob/main/v05/OVERVIEW.md)にまとめています。

配布Skillには`asc`と、開発基盤・規約を整備・点検する[project-foundation](skills/project-foundation/SKILL.md)があります。`project-foundation`はASCの工程から独立して使え、Codex用は`project-assets --register-skill --apply`、Claude Code用は`project-assets --register-claude-skill --apply`で全配布SkillのHost入口を配置できます。Claude Codeでは、`--apply`がCLAUDE.mdの末尾へASCの入口（SKILL.md）を取り込む読む契機の塊を既定で追記し（以前の版が追記した未編集の塊は置き換え）、作業用worktreeの写しを二重に読み込まないよう`.claude/settings.json`へ`claudeMdExcludes`を足します。このprojectのClaude Codeのsessionは毎回、入口の本文（約23 KB）を読みます。差分表示で確かめ、`--no-read-trigger`で辞退できます（[v0.5利用手順](v05/USAGE.md#ascを読む契機claude-codeでは導入時に既定で追記)）。Claude Codeの`--apply`は、秘密らしい文字列を含む入力を送信前に止めるhookと、委任の記録が許可した起票を利用者に委ねて終える応答を一度だけ止めるhookも`.claude/settings.json`へ既定で足します。確認待ち・入力待ちをOSの通知（macOS・`notify-send`のあるLinux）で知らせるhookは、`--notify-hook`を付けたときだけ足します（opt-in）。普通の入力で足される待ちは手元の計測で約0.02秒です。全員で外すには、登録の前なら`--no-secret-guard-hook`・`--no-notify-hook`・`--no-delegation-stop-hook`で辞退し、登録の後なら`.claude/settings.json`の該当する項目を消します。自分だけ外すには環境変数`ASC_SECRET_GUARD=0`・`ASC_NOTIFY=0`・`ASC_DELEGATION_STOP=0`を使います（[止まったことの通知](v05/USAGE.md#止まったことを通知する)・[秘密の値](v05/USAGE.md#秘密の値を送らない読ませない)）。検証高速化・移行・実操作受入・監査・技術調査・実行復旧・規約検査・サブエージェントのモデル選択・作業調整・レビュー是正のSkillも選べます（[目的別一覧](skills/README.md)）。

ASCは、Goal・要求・リスク・プロジェクト契約・検証Evidenceから必要な開発作業を選ぶAI開発ハーネスです。固定Step 0〜11を実行する旧runtimeは、新版の標準CLIと配布物には含めません。

v0.5系を正式版として提供します。[GitHub Release](https://github.com/techbeansjp-free/AGENTS.md/releases)の固定tarballを明示指定して導入してください。v0.4とは非互換のため、既存プロジェクトへの適用前に移行手順を確認してください。

公開版は[GitHub ReleaseのLatest](https://github.com/techbeansjp-free/AGENTS.md/releases/latest)で確認し、使用するタグと添付tarballを選んでください。release時にタグと配布パッケージの版を一致させます。実際に使用する版は配布物の`package.json`と`--version`で確認できます。

## 利用入口

Release添付のtarballを新規の専用一時prefixへ導入し、[導入手順](v05/USAGE.md)の`project-assets`で実行本体を`.agent-skill-chain/managed-runtime/`へ配置します。Git共有時は本体もcommitし、clone・worktreeごとに同じ版を使います。既存の共有prefixや`.agent-skill-chain/`へnpm install・uninstall・pruneを行いません。ASC本体のビルドは不要です。通常のコマンド名は`agent-skill-chain`です。`asc-v05`も同じruntimeを呼び出します。旧コマンドへの暗黙の切り替えは行いません。

```sh
node .agent-skill-chain/bin/asc.mjs --version
node .agent-skill-chain/bin/asc.mjs capabilities
node .agent-skill-chain/bin/asc.mjs start /absolute/path/to/project
```

Git管理済みrepoでは専用worktreeを使い、現在のClaude Code／Codexが既存の開発環境・依存関係を使って実装・検証し、別Contextの独立レビューを経てDraft PR/CIへ進む経路です。ASC本体は直接実行できる配布物で、利用者にASCのビルドや依存資産のコピー・ハッシュ登録を要求しません。`start`は作業場所と責務の案内で、開発完了やレビューの証明ではありません。

Git未管理のフォルダーや、複数repoをまとめるGit未管理の親ディレクトリにも導入できます。Git初期化やPR提出は強制しません。Git管理する対象ではrepoごとに専用worktreeを使います。

snapshot Controllerは明示選択の別経路です。利用する場合だけ `run --snapshot <external-owner-request.json>` 等を指定します。そこで必要となる隔離・依存コピーの制約は、標準経路の前提ではありません。

入力・前提条件は[実行手順](v05/USAGE.md)、権限は[承認契約](v05/OWNER_APPROVAL.md)、分解と統合は[Goal実行](v05/GOAL_EXECUTION.md)を参照してください。[ASC Skill](skills/asc/SKILL.md)は同じ配布物内のCLIを利用します。

## 標準経路の流れ

Git管理済みrepoでの1 Issueの流れです。各段階の詳細は[ASC Skill](skills/asc/SKILL.md)、[独立レビューとmerge直前の確認](skills/asc/references/review.md)、[同期と整理](skills/asc/references/post-merge.md)が正本です。Git未管理のフォルダーでは専用worktree・PR提出・merge後の整理を使わず、実装・実テスト・独立レビューで完了できます。Gitでの提出を求められた場合だけ、許可されたGit導入と専用worktreeへの移行を行います。変更の依頼は、専用branchへのcommit・pushとPR提出まで含みます（例外は[進め方の原則](skills/asc/SKILL.md#進め方の原則)）。merge・releaseは利用者の許可がある場合だけ行います。

```mermaid
flowchart TD
  A["start：作業場所と規約の参照を返す<br/>Agentは起動しない"] --> B["専用worktreeとbranchを作成"]
  B --> C["現在のHostが実装・実テスト"]
  C --> D["別Contextで独立レビュー"]
  D -->|指摘あり| E["重要度別に是正・影響する検証を再実行<br/>Lowは非是正の根拠を残すことも可"]
  D -->|"未完了（対象を確認できない等）"| X["提出へ進まず未完了として報告"]
  E -->|"High・Medium、または振る舞い・契約・権限が変わる／影響不明のLow"| D
  E -->|"影響しないと確認できたLowだけ"| P
  D -->|指摘なし| P{"変更の依頼か（調査・下書きだけ等の例外でないか）"}
  P -->|いいえ| Q["検証結果を報告"]
  P -->|はい| F["Draft PR提出とCI確認"]
  F --> G{"利用者がmergeを許可したか"}
  G -->|いいえ| H["PRまでで報告"]
  G -->|はい| I["直前確認：CI・未解決thread・HEAD<br/>確認済みHEADに固定してmerge<br/>MERGED状態・merge commitを読み戻す"]
  I --> J["マージ先の同期と完了worktreeの整理"]
```

```mermaid
sequenceDiagram
  actor U as 利用者
  participant H as Host（Claude Code／Codex）
  participant C as ASC CLI
  participant R as 独立レビューのContext
  participant G as GitHub（PR・CI）
  U->>H: Issueの開発を依頼
  Note over U,H: 変更の依頼はcommit・push・PR提出まで含む。merge・releaseは利用者の許可が必要
  H->>C: start・worktree-create
  C-->>H: 作業場所と規約の参照
  H->>H: 実装・実テスト
  H->>R: 手順・要求・worktree・差分（未commitを含む）・検証結果を渡す
  R-->>H: 指摘・未確認事項・判定（未完了なら提出へ進まない）
  H->>H: 是正・再検証
  opt High・Medium等の是正後
    H->>R: 再レビュー
    R-->>H: 解消と回帰の確認
  end
  H->>G: Draft PR提出
  G-->>H: CI結果
  H-->>U: 対象commit・検証結果・指摘と是正を報告
  U->>H: mergeを許可
  H->>G: 直前確認とHEAD固定のmerge
  G-->>H: MERGED状態・merge commit・マージ先
  H->>H: 同期と整理
  H-->>U: 同期・削除・保持した対象を報告
```

独立レビューではReviewerが[変更のレビューと是正](skills/review-and-remediation/SKILL.md)を読みます。それ以外の目的別Skill（検証高速化・実操作受入など）は、依頼に該当する作業があるときだけこの流れの中で読みます（[目的別一覧](skills/README.md)）。

## 利用者プロジェクトの配置と更新

利用者側の入口は従来と同じ`.agent-skill-chain/`です。利用者プロジェクトに`v05/`を作る必要はありません。

```text
利用者プロジェクト/
├── .agent-skill-chain/
│   ├── 00_利用案内.md
│   ├── bin/asc.mjs          同梱本体の起動入口
│   ├── runtime.json         使用版
│   ├── managed-runtime/     実行可能なASC本体（Git共有可能）
│   ├── v05/                 利用・移行などの資料
│   ├── project/             利用者固有ルール（保持）
│   ├── skills/              ASCと目的別Skill・一覧
│   ├── templates/specs/     仕様書の雛形
│   └── distribution.json   配布資産の更新判定用
├── .agents/skills/<name>/   全配布SkillのHost向け入口（明示登録時のみ）
├── docs/specs/              作成済み仕様書（既存配置を優先）
├── src/                     利用者のアプリ
└── .worktrees/              Issue別作業先
```

ASCのプログラムも案内・Skill・雛形と一緒に更新します。更新先の固定tarballを導入し、その版のCLIの`project-assets <project-directory>`で差分を確認して、`--apply`で適用します。Git管理済みなら専用worktreeで行います。既存の同梱CLIは自動で新版をダウンロードしません。Host向け入口も配置する場合だけ`--register-skill`を指定します。

未編集の配布資産だけを更新し、利用者が編集・削除した資産は競合として停止します。`project/`、作成済み仕様書、独自の雛形、アプリは上書きしません。旧Step専用の設定・Hook・Skillの撤去はこの更新操作に含めません。 ASC管理資産の撤去には[uninstall](v05/USAGE.md#配布資産を撤去する)を使い、preview後に`--apply`で未編集の管理ファイルだけを削除します。具体的な操作と制約は[配布資産の導入・更新](v05/USAGE.md#プロジェクト内の配布資産を導入更新する)を参照してください。

## 品質と移行

実装者とReviewerのContextを分離し、元要求・実差分・テスト・規約を検分します。標準経路では現在のHostが実テストとレビューを行い、Git提出時に対象commitとCIの一致を確認します。任意の`worktree-verify`は変更範囲と実検証結果をcommitへ対応付けます。明示選択のsnapshot経路ではControllerがこれらを制御します。文書やGherkin・DDD等は利用プロジェクトの契約と変更内容に応じて適用し、毎回の生成や専用Agent起動を強制しません。

v0.4の`workflow advance`等とは非互換です。旧設定や利用者の成果を勝手に削除・変換しません。[移行・復旧手順](v05/MIGRATION_PLAN.md)を確認してください。

詳細な構成・保証境界は[v0.5利用案内](v05/README.md)を参照してください。
