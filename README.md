# agent-skill-chain v0.5

配布Skillには`asc`と、開発基盤・規約を整備・点検する[project-foundation](skills/project-foundation/SKILL.md)があります。`project-foundation`はASCの工程から独立して使え、Codex用は`project-assets --register-skill --apply`、Claude Code用は`project-assets --register-claude-skill --apply`で全配布SkillのHost入口を配置できます。Claude Codeでは、差分表示がCLAUDE.mdの末尾へASCを読む契機の文例を追記する案も示し、表示された値で承認（`--adopt-read-trigger <id>@<beforeSha256>:<blockSha256>`）した場合だけ追記します（[v0.5利用手順](v05/USAGE.md)）。検証高速化・移行・実操作受入・監査・技術調査・実行復旧・規約検査・サブエージェントのモデル選択・作業調整・レビュー是正のSkillも選べます（[目的別一覧](skills/README.md)）。

ASCは、Goal・要求・リスク・プロジェクト契約・検証Evidenceから必要な開発作業を選ぶAI開発ハーネスです。固定Step 0〜11を実行する旧runtimeは、新版の標準CLIと配布物には含めません。

v0.5系を正式版として提供します。[GitHub Release](https://github.com/techbeansjp-free/AGENTS.md/releases)の固定tarballを明示指定して導入してください。v0.4とは非互換のため、既存プロジェクトへの適用前に移行手順を確認してください。

公開版は[GitHub ReleaseのLatest](https://github.com/techbeansjp-free/AGENTS.md/releases/latest)で確認し、使用するタグと添付tarballを選んでください。公開版と、ソースcheckoutの開発用基準版0.5.0は区別してください。release時にタグと配布パッケージの版を一致させます。実際に使用する版は配布物の`package.json`と`--version`で確認できます。`v05/RELEASE_READINESS.json`の未公開状態は記録内の`sourceCommit`時点の候補についての履歴であり、現在の公開状態ではありません。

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

独立レビューではReviewerが[変更のレビューと是正](skills/review-and-remediation/SKILL.md)を読みます。それ以外の目的別Skill（検証高速化・実操作受入など）は、依頼に該当する作業があるときだけこの流れの中で読みます（[目的別一覧](skills/README.md)）。mainへのmerge後の[自動リリース](#自動リリース)はこのリポジトリ自身の配布手順であり、利用者プロジェクトの流れには含みません。

## 利用者プロジェクトの配置と更新

利用者側の入口は従来と同じ`.agent-skill-chain/`です。このリポジトリの`v05/`は開発・配布元の配置であり、利用者プロジェクトに`v05/`を作る必要はありません。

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

v0.4の`workflow advance`等とは非互換です。旧設定や利用者の成果を勝手に削除・変換しません。[移行・復旧手順](v05/MIGRATION_PLAN.md)と[対象commit付きの受入記録](v05/RELEASE_READINESS.json)を確認してください。通常配布入口の切り替えと、全移行経路・正式release手順の受入完了は別です。

## 開発と検証

`src/`と`bin/`はv0.5 runtime、`test/`はv0.5のテストです。`npm test`（別名`npm run test:v05`）と`npm run quality`で検証します。cloneや新しいworktreeでは、検証の前に`npm ci --ignore-scripts`で依存を導入します（CIと同じ手順。導入しないと`tsx`を使うテストが失敗します）。`worktree-create`は依存を自動で導入しません（依存の導入はlockfileとHostの権限に従い、CLIはnpm installを自動実行しないため。[v0.5利用手順](v05/USAGE.md#owner入力)）。旧Step専用runtime・テスト・Hook・Skill・ビルドスクリプトは現行treeから削除し、旧版の参照はGit履歴で行います。

`scripts/check_project_quality.ts`・`check_source_quality.ts`と`quality-support/`はbase側CIの契約移行に必要な互換検査です。製品runtimeや配布物には含めません。必須CIは`scripts/release.mjs`が要求する9件（`linux`、Host protocol・worktreeの各3 OS、Mac native sandbox and dependencies、base validatorで品質自己緩和を拒否）と同一で、GitHub rulesetがmergeの条件として強制します。

詳細な構成・保証境界は[v0.5利用案内](v05/README.md)を参照してください。

## 自動リリース

v0.4系と同様、mainへのマージでRelease CIが起動し、既存の正式タグから`v0.5.1`、`v0.5.2`…とpatchを採番します。同じcommitの再実行は同じタグを使い、既存の公開物は上書きしません。続けてmainが更新された場合、追い越された実行は停止し、最新mainの実行が未公開変更をまとめて配布します。

ソースのpackage.jsonは開発用の基点バージョンです。配布生成時に確定バージョンを埋め込み、**タグ・配布package.json・導入後の両CLIの`--version`を一致**させます。バージョン更新commitをbotが追加しないため、リリースの無限起動も発生しません。

公開前に、同じrepositoryからmainへマージされたPRのHEADと公開対象のtree一致、指定された全品質workflowの成功を確認します。品質CIはPR HEADを明示取得し、Release側では同一内容の総合テストを繰り返さず、実際に配布するtgzのオフライン導入と版表示を確認します。既存タグの別commit、添付物の不一致、Latestの巻き戻しは拒否します。アップロード後のbyte列を再取得して照合してからDraftを公開します。

手動の`workflow_dispatch`では`version`と`dry_run`（既定true）を指定できます。Alpha・Beta・RCはプレリリース扱いでLatestを変更しません。公開失敗時は同じ実行を再実行でき、途中のDraftと一致する添付物を再利用します。公開先はGitHub Releasesで、npm registryへは公開しません。

候補だけをローカル生成する場合は`node scripts/pack-candidate.mjs /absolute/existing/output --version=0.5.N`を使います。この入口は配布inventory・manifest・npm収録対象の一致を検査し、未列挙ファイルがあれば候補を生成せず停止します。生成自体は公開許可ではありません。配布物の出自記録とruntimeの権限表示は、GitHub上の公開状態とは別です。
