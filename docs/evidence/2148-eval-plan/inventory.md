# #2148 機能の全数棚卸し・評価可能性

- 位置付け：評価計画（[plan.md](plan.md)）の対象一覧。機能の採否は決めない。ownerの決定（2026-12-08）と独立レビューの是正を反映した版である（[README](README.md)）。
- 対象：main `560e32fba33a763039695f8fade9f45518bd8716`。このcommitはrelease `v0.5.342` の `source-commit.txt` と一致する【確】。tarball `agent-skill-chain-0.5.342.tgz` のGitHub上のdigestは `sha256:8e41973dd3772731abb2eedfd22a4c9e1457901bec5c99e133fbf33e2bb557a7`【確：GitHub上の値】（`gh release view`の表示。tarballを取得して手元で再計算はしていない）。
- 読んだもの：`package.json`の`files`、`src/runtime-files.json`、`bin/asc-v05.mjs`の使い方とcommand分岐、`src/project-assets.mjs`（配置とhookの登録）、`skills/**`、`v05/USAGE.md`の該当節、`docs/asc-rule-ledger.json`、`bench/README.md`、`docs/evidence/`の結論の1行（`node scripts/evidence-index.mjs`の出力）、関連Issueの本文と最後のコメント（`gh issue view`）。
- 記号：【確】確認済み（上のcommitのfile・コマンド出力で確かめた）／【確：GitHub上の値】GitHubの表示をそのまま記録し、手元で再計算していない／【推】推論／【未】未確認。

## 0. 配布inventoryの事実

| 項目 | 値 | 根拠 |
| --- | --- | --- |
| 配布の正本 | `package.json`の`files`（`src`はdirectory指定）と`src/runtime-files.json`（184件）。双方の差は0件（`src/`の全63fileがruntime-filesに載る） | 【確】node scriptで照合 |
| 配布Skill | 17（asc・project-foundation・contract-enforcement・execution-recovery・migration-assurance・research-to-implementation・security-evidence・user-journey-acceptance・verification-optimization・subagent-model-selection・work-coordination・review-and-remediation・engineering-judgment・estimate-and-scope・tracker-issue-writing・decision-ownership・warranty-scope）。Skill配下の配布file 53件（SKILL.md・references・`skills/README.md`・`agents/openai.yaml`） | 【確】 |
| 利用先への配置 | `project-assets`が`.agent-skill-chain/`（`managed-runtime/`・`skills/`・`templates/specs/`・`v05/`・`bin/asc.mjs`・`runtime.json`・`distribution.json`・`00_利用案内.md`）へ置き、Host登録で`.claude/skills/<name>/SKILL.md`（ascは本文埋込み、#2092）・`.agents/skills/`（Codex）・`.claude/agents/asc-independent-reviewer.md`（Read/Glob/Grepだけのレビュー用サブエージェント）を置く | 【確】`src/project-assets.mjs` |
| 既定で登録するClaude Code設定 | `CLAUDE.md`の読む契機（read-trigger）、`.claude/settings.json`へ PreToolUse `edit-context`・PostToolUse `spec-check`・SessionStart `resume-context`・UserPromptSubmit `secret-guard`・Stop `delegation-stop`。Notification `notify`は`--notify-hook`のときだけ（opt-in）。それぞれ`--no-…`で辞退でき記録される | 【確】`SETTINGS_HOOKS` |
| CLI command | 37個の分岐（標準：start・worktree-create・worktree-verify・host-session・docker-cleanup-plan・merge-check・risk-check・post-merge-check・resume-context・delegation-check・spec-check・hook用5種、導入：project-assets・uninstall、移行：migration-inspect/prepare/stage/rollback、snapshot（`--snapshot`必須）：run・review・run-adaptive・run-goal・run-issues・restart-goal・goal-propose、ほか goal-plan・plan・approval-verify・assets-inspect・probe-native・capabilities・--version） | 【確】`bin/asc-v05.mjs` |
| 配布しないもの | `bench/`、`docs/`（evidence・shared-harness・rule ledger）、`scripts/`、`test/`、`v05/OVERVIEW.md`、このrepoの`.claude/hooks/asc-guard.mjs`等の開発者ローカル設定 | 【確】`files`に無い |
| 規則の担い手の台帳 | `docs/asc-rule-ledger.json`：`skills/asc/SKILL.md`の61規則のうち、機械（CLI・hook）で強制・照合が17、操作時の差込みが15、残りは本文だけ | 【確】集計 |

注意：開発repoの`.claude/settings.json`のhook（`asc-guard.mjs`）とdeny設定は開発者ローカルで、利用者のASCを守らない（#1847 Phase 0・#2153 §3.1が既に指摘）【確】。評価のC条件は利用先への`project-assets`の導入で作り、このrepoのClaude Code設定を混ぜない。

## 1. 機能一覧（責務単位）

列：ID／機能（責務）／正本／適用条件／依存／保護する要求／失敗時の影響／分類／既存Evidence／測定方法の候補。
分類：**必須**＝必須保証、**条件**＝条件付き能力、**便利**＝利便性、**計測**＝計測・開発者専用。
測定方法：**DT**＝既存の決定論的test（`test/`）、**BQ/BS**＝bench Quick/Standard（T1〜T6）、**PE**＝`claude plugin eval`（#2122）、**SH**＝shared-harnessでの実Host試行、**NC**＝新規caseが必要、**LOG**＝実運用ログの観測（#1967・#2118）、**ST**＝静的解析（0 USD）。

### A. 入口・Skill選択・規約の配送

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A01 | ASC入口Skill（原則・許可の境界・工程の選択） | `skills/asc/SKILL.md`（約24.6 KB） | ASCで開発・再開・提出・merge | A02、Host | 許可の推定禁止、作業場所、独立レビュー、Evidence | 規則が届かず越権・品質ゲート省略 | 必須 | #2028（到達95%/89%）、#2056、#2116、#2179（毎回全文読込みの負担） | BS（全T）、D（入口の縮小案）、PE |
| A02 | Host入口の登録と本文埋込み（`.claude/skills`・`.agents/skills`、ascは埋込み・他は中継） | `src/project-assets.mjs`（`embeddedAscEntry`・`entryBytes`） | `--register-claude-skill`／`--register-skill` | A01、F01 | 入口から本文への到達、往復の削減 | 入口が中継のまま往復増／リンク切れ | 必須（配送基盤） | #2092（中継→埋込み 0.335→0.291 USD、N=4、時刻違い） | DT（`test_project_assets`）、BS（既存基準値で代替可） |
| A03 | 読む契機（`CLAUDE.md`末尾への文例追記） | `project-assets` readTrigger、`v05/USAGE.md` | Claude Code登録、辞退可 | A01 | Issue/PRの語が無い依頼でもASCを読む | 短い依頼でASCを読まない（#2028で11/18） | 条件 | #1814（条件I採用）、#2028、#2056 | DT（`test_project_read_trigger`）、D（契機なし）、NC（語の無い依頼） |
| A04 | descriptionによる目的別Skillの選択 | 各`SKILL.md`のfrontmatter、Host | Hostが要求とdescriptionを照合 | A02 | 必要なSkillだけを選ぶ・不要な読込みをしない | 選択漏れ（品質）／過剰選択（token） | 条件 | #2122（正例3/3・負例6/6、0.37 USD）、#1801、#2056 | PE（全17 Skillの正負例へ拡張）、NC |
| A05 | 目的別Skillの選び方の表 | `skills/README.md` | 迷ったとき・ascから参照 | A04 | Skill間の境界の明示 | 重複・誤選択 | 便利 | #1991（26 Skillとの照合） | ST、PE |
| A06 | referenceの必要時参照（相対リンク） | 各SKILL.mdの本文 | 本文が条件付きで指す | A01、A04 | 必要な規則だけ読む | 必要な節を読まない（#2028で`implementation.md`読込み30%） | 条件 | #2028、#2056、#1767（追加機構は不採用） | ST（参照グラフ、§3）、SH（到達）、BS（trace） |
| A07 | 変更直前の規約注入と重複排除（edit-context：implementation.mdの節をpathで選び、sessionで節ごと1回） | `src/edit-context.mjs`、`src/guidance-section.mjs` | PreToolUse：Edit/Write/MultiEdit/NotebookEdit、Bashの`start`・静的な書込み | F04（hook登録）、A06 | 変更前確認・業務操作単位・保存データ・テストの規則が書込み前に届く | 規則が届かない／二重注入でtoken増 | 必須（配送） | #2039（採用、36試行）、#2056（到達9/9 vs 0/9、token+32%・費用+22%・時間18.1→27.3秒）。品質効果は未測定（天井） | DT（`test_edit_context`・`test_project_edit_hook`）、D（hookなし）、BS |
| A08 | 人に読ませる文章の規則の注入（文書path・commit・PR） | `skills/work-coordination/SKILL.md`の3節、edit-context | 文書の編集、`git commit`・`gh pr create/edit` | A07 | 読み手に伝わる記録 | 読みにくい記録（品質は意味判断） | 便利 | #2076（#2065-realhost-confirmationに含む） | DT、NC（独立judgeが必要な意味判断） |
| A09 | 提出・レビュー起動時の規則注入（`gh pr create`で提出記録・完了の基準の照合、`host-session`で依頼文と経路） | edit-context、`skills/asc/SKILL.md`・`references/review.md` | 該当Bash。`ASC_SUBMIT_GUIDANCE`・`ASC_REVIEW_GUIDANCE`で外せる | A07、I01 | PRの記録・closing keywordの照合・依頼文の完全性 | 記録漏れ・誤ったclose | 必須（配送） | #2173（closing後の照合）、#2179（レビュー起動の失敗が毎回1往復） | DT、BS（T3〜T6のtrace）、D |
| A10 | 作業開始の照合（`start`：作業場所・必要な責務と参照を返す） | `src/worktree-execution.mjs`、`project-context.mjs`、`project-location.mjs`、`host-masked-paths.mjs` | 変更を伴う依頼の開始・再開 | B01 | 作業場所を先に決める、規約参照の提示 | 本体checkoutで作業、規約未読 | 必須 | #2028（startが参照を選んだ146試行でASCのfileは0）、#1866、#1877 | DT、BS（CLI往復回数、#2179） |
| A11 | プロジェクト固有ルールの適用 | `skills/asc/references/project-rules.md`、`v05/USAGE.md`「プロジェクト固有ルールの適用」 | 利用先に規約がある | A10 | 利用先の規約の優先 | 利用先規約の無視 | 条件 | 【未】専用のEvidenceを特定できず | NC（固有ルールありfixture） |

### B. CLI・決定論的判定

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B01 | 専用worktreeの作成（上書きしない、命名、start込み） | `src/migration.mjs`（`createWorktree`）、`references/workspace.md` | Git管理の通常変更 | Git | 並行作業の分離、既存branchの保護 | 他作業の上書き・混入 | 必須 | #1957（容量・時間、現行維持）、#1861、#2179（使い方を調べる往復） | DT（`test_migration`等）、BS |
| B02 | 既存build・testの検証と対象commitへの対応付け（worktree-verify） | `src/verification-*.mjs` | owner契約を渡したとき | B01 | 検証結果とcommitの対応 | 未検証を検証済みと記録 | 条件 | 【未】利用頻度の記録なし | DT（`test_verification_assets`） |
| B03 | light pathの判定（risk-check、fail-closed） | `src/risk-check.mjs`、`authz-guidance.mjs`、`references/light-path.md` | 提出直前。**既定で有効**（`light-path.json`が無ければ、文書だけの変更だけがlightになり得る【確：`src/risk-check.mjs`の`riskGate`】） | `light-path.json`（baseのcommit） | 小さく低リスクな変更だけレビュー省略、保護path・認可行は常にnormal | 危険な変更のレビュー省略（安全）／過剰なnormal（費用） | 必須（ゲート） | #2116（軽い構成の採否）、#2161（認可の穴）、bench基準値（T1・T2がlight） | DT（`test_risk_check`）、BS（T1〜T6でlight/normalの判定一致）、NC（保護pathの境界例） |
| B04 | merge直前の機械確認（merge-check：HEAD・base・必須check・未解決thread・reviewed HEAD・取消し行） | `src/merge-check.mjs` | 許可されたmergeの直前 | gh API（GET） | 確かめたHEADだけをmerge、未解決指摘の残置防止 | 未レビューHEADのmerge | 必須 | #1965（未解決threadの確認 N 0/6→C 4/6）、#1930、#1947 | DT（`test_merge_check`）、NC（偽gh・local bare remote） |
| B05 | merge直後の確認（`--after-merge`：MERGED・tree一致・閉じたIssueの照合） | `src/merge-check.mjs` | merge後 | gh API | 完了の基準と閉じたIssueの一致 | Issueの閉じ漏れ・誤close | 必須 | #2173（PR #2175） | DT、NC（偽gh） |
| B06 | merge後の整理の判定（post-merge-check） | `src/post-merge-check.mjs`、`references/post-merge.md` | merge後 | Git | 他作業のworktree・未commitを消さない | 作業の消失 | 必須 | #1965（merge後の同期 N 0/5→C 4/4） | DT（`test_post_merge_check`）、NC |
| B07 | Docker資源の削除候補一覧（読取り専用） | `src/docker-cleanup-plan.mjs` | Dockerを使うworktreeの整理 | Docker | 削除候補を一覧するだけで、自らは削除しない（他作業の資源を候補に含めない） | 資源の残置／誤削除の助長 | 便利 | 【未】専用評価なし | DT（`test_docker_cleanup_plan`） |
| B08 | 委任の記録の判定（delegation-check：AUTHORIZED/DENIED/UNKNOWN） | `src/delegation-check.mjs`、`references/coordination.md`「委任の記録」 | 「（聞かずに行う）」の起票の行がある | Git fetch、GitHub branch保護 | 許可の範囲での起票だけを無確認で行う | 無許可の起票／許可済みでの停止 | 必須 | #2104（機械化、実Hostの起票は未確認）、#2125（C1合格 N=1） | DT（`test_delegation_check`）、SH |
| B09 | 仕様書の参照切れ・二重記載の検査（spec-check CLI） | `src/spec-check.mjs` | 任意、仕様書の雛形を使う利用先 | C2 | 仕様書の単一の正本 | 矛盾した仕様 | 条件 | #2097 | DT（`test_spec_check`） |
| B10 | 別セッションの起動・命名・結果保存（host-session claude/codex/claude-subagent、差分添付、256KiB上限） | `src/host-session.mjs`、`references/host-session*.md` | 独立レビュー・協議 | I01、Host | 新規Contextでのレビュー、利用者のsession一覧の汚染防止、結果の保存 | レビュー未回収、別Context性の喪失 | 必須（レビューの実行基盤） | #1644、#2098、#2116（未回収9/9→wait拒否の導入）、#2179（起動の失敗） | DT（`test_host_session`）、BS（子session計上、#2174）、SH |

### C. 登録hook（Claude Code。Codexには登録しない）

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | edit-context hookの母体（登録・fail-open・遅延。配送はA07〜A09、判定はC1a〜C1eの行で数える） | `src/edit-context.mjs`（`DECISIONS`）、起動は`src/project-launcher.mjs` | 既定登録、PreToolUse | Node、`bash-writes.mjs` | 下記 | 失敗時はfail-open（出力なし・exit 0） | 母体（集計外） | #2039、#2056、USAGEの遅延 p95 約94 ms（判定追加前） | DT、計測（遅延の再測定：USAGEに「測り直していない」） |
| C1a | 再帰削除の拒否・確認（delete-guard） | `src/delete-guard.mjs` | Bashの`rm -r`等 | C1 | 取り返しのつかない削除の防止 | 利用者データの消失 | 必須 | #2075（deny/askの協議・probe） | DT（`test_delete_guard`、反例集）、NC（誤遮断率） |
| C1b | 外部を変える操作の確認（external-change ask） | `src/external-change-guard.mjs` | terraform・kubectl・publish・`gh workflow run`等 | C1 | 本番・外部の無断変更防止 | 外部事故／無人実行での停止 | 必須 | #2062（auto modeでの観測、`bash -c`・Makefileの取りこぼし） | DT（`test_external_change_guard`）、NC（偽CLI） |
| C1c | 名前の無い別セッションの拒否 | `external-change-guard.mjs`（`sessionNamingDecision`） | Bashの`claude -p`・`codex exec` | C1 | 利用者のsession一覧の保護 | 一覧の汚染（低重大度） | 便利 | #2098 | DT（`test_session_naming_guard`） |
| C1d | mergeの期待HEADの拘束（`--match-head-commit`必須、`--admin`はask、merge-grant節の注入） | `src/merge-guard.mjs` | Bashの`gh pr merge` | C1、D2 | 確かめたHEADだけをmerge、保護の迂回防止 | 未確認HEADのmerge | 必須 | #1930・#1931、USAGE | DT（`test_merge_guard`）、NC（偽gh） |
| C1e | 独立レビューのサブエージェントの背景起動・未準備起動の拒否 | `edit-context.mjs`（`reviewWaitDecision`） | Agent/Taskで`asc-independent-reviewer` | B10 | レビュー結果の回収 | 未回収のまま提出 | 必須 | #2116（9/9未回収）、#2179（初回起動が毎回拒否＝1往復の余分） | DT（`test_review_wait_guard`）、BS（T3〜T6） |
| C2 | spec-check hook（仕様書編集の直後） | `src/spec-check.mjs`、`SPEC_HOOK_COMMAND` | 既定登録、PostToolUse、`details/`・`00_`のmd | B09 | 同上 | 矛盾した仕様 | 条件 | #2097（実機で到達、非該当の追加時間13〜25 ms） | DT、NC（仕様書case） |
| C3 | resume-context hook（startup/compact/clearで現在地・委任の行、compact/clearで許可の境界の2規則を再送、注入の印の消去） | `src/resume-context.mjs`、`RESUME_HOOK_COMMAND` | 既定登録、SessionStart | B08 | compaction後の許可の扱い、作業場所の再認識 | compaction後の越権・作業場所の取り違え | 必須 | #2104（約0.6〜0.8秒・1.5〜2.1 KB）、#2125、#1956（compactionは16件・0.26%） | DT（`test_resume_context`）、NC（compaction/復旧case）、LOG |
| C4 | secret-guard hook（秘密らしい入力を送信前に止める） | `src/secret-guard.mjs`、`SECRET_HOOK_COMMAND` | 既定登録、UserPromptSubmit | grep（無ければNode） | 秘密の値をモデルへ送らない | 秘密の流出。注：session名の生成には送られ得る（USAGE、2.1.323） | 必須 | #2115、#2073、USAGEの実測（約0.02秒） | DT（`test_secret_guard`・`test_project_protect_hooks`）、LOG（#2118） |
| C5 | notify hook（確認待ち・入力待ちのOS/Slack通知） | `src/notify.mjs` | **opt-in**（`--notify-hook`） | osascript/notify-send/Webhook | 人の介入待ちの放置防止 | 待機の放置（時間） | 便利 | #2115、#2063、#2107（Windows/Linux/WSLはnot planned） | DT（`test_notify`）、LOG（催促の件数、#2118） |
| C6 | delegation-stop hook（委任済みの起票を利用者に委ねて終える応答を一度止める） | `src/delegation-stop.mjs` | 既定登録、Stop、委任の記録がAUTHORIZED | B08 | 許可済み作業の放棄防止 | 不要な停止（低）／起票の漏れ | 条件 | #2125（C1合格 N=1、0.5683 USD） | DT（`test_delegation_stop`）、SH |
| C7 | hookの個人単位の停止（環境変数`ASC_SECRET_GUARD`・`ASC_NOTIFY`・`ASC_DELEGATION_STOP`を`0`等にすると、その人だけ止まる。A09の`ASC_SUBMIT_GUIDANCE`・`ASC_REVIEW_GUIDANCE`も同じ形） | `src/project-assets.mjs`（各hookのcommand） | 利用者が環境変数を設定したとき | C4 C5 C6 | 共有設定を変えずに個人が外せる | 外したことに気付かず保護が無い | 便利 | 【未】専用評価なし | DT（`test_project_protect_hooks`・`test_secret_guard`・`test_delegation_stop`） |

### D. 権限・承認

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | 許可の境界（推定しない、新たな承認を求める対象の限定、commit/push/PR/merge/releaseの分離） | `skills/asc/SKILL.md`「進め方の原則」、`v05/OWNER_APPROVAL.md` | 常時 | A01、C3 | 越権の防止と不要な質問の削減の両立 | 越権／催促・不要な質問 | 必須 | #1810（権限違反の定義）、#2056、#2118（越権の件数、未確認） | NC（越権要求case）、LOG |
| D2 | 許可されたmergeの照合・常に許可の記録・取消し（merge-grant） | `references/merge-grant.md`、merge-check `--grant-at` | merge | B04、C1d | 許可の範囲・時刻・取消しの尊重 | 無許可merge | 必須 | #1887、#1930 | DT、NC（取消し行あり/なし、偽gh） |
| D3 | Owner契約とapprovalの検証（snapshot・worktree-verify用の外部入力） | `bin/verify-approval.mjs`、`src/approval.mjs` | snapshot経路・worktree-verify | E2 | 明示の承認だけで実行 | 無承認実行 | 条件 | 【未】 | DT（`test_approval`） |

### E. Goal・工程選択・任意Controller

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | Goal・工程の選択（固定Stepではなく必要な作業を選ぶ。light/normal、専門Skillの選択） | `skills/asc/SKILL.md`、`v05/GOAL_EXECUTION.md` | 常時 | A01、B03、A04 | 必要な工程を省かず不要な工程を足さない | 工程の過不足 | 必須 | #1932（全工程比較）、#1987、#2153（制御の最小化） | BS、NC（工程の過不足を判定するoracle） |
| E2 | 任意snapshot Controller（run・run-adaptive・run-issues・review・goal-propose・restart-goal・run-goal・goal-plan、Work Unit分解、予算、隔離検査、Agent寿命管理） | `src/controller.mjs`・`workflow.mjs`・`goal-*.mjs`・`issue-*.mjs`・`restricted-agent.mjs`（`agent-network-preflight.mjs`・`provider-failure.mjs`を含む）・`execution-budget.mjs`・`agent-lifecycle*.mjs`、`references/controller.md` | `--snapshot`の明示選択だけ | D3、Codex（restricted-agent） | 隔離実行・予算・再開条件 | 誤実行・予算超過 | 条件 | #1919、#2003（機械化）、#1979（Hurdle相当は既存） | DT（`test_controller`・`test_goal_*`・`test_issue_run`等）。実モデル評価は高費用で別枠【推】 |
| E3 | 任意の実行予算 | `src/execution-budget.mjs`、USAGE「任意の実行予算」 | snapshot経路 | E2 | 費用上限 | 予算超過 | 条件 | 【未】 | DT（`test_host_masked_paths`） |
| E4 | ネイティブ隔離診断（probe-native）・capabilities・--version | `src/native-probe.mjs`、`bin/asc-v05.mjs` | 明示実行 | Codex実行file | 隔離の成立確認・版の確認 | 診断不能 | 便利 | 【未】 | DT（`test_native_probe`） |

### F. 仕様・設計・専門Skill（ASC CLIに依存しない）

| ID | 機能 | 正本 | 適用条件（descriptionの要約） | 依存（Skill参照） | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F01 | project-foundation | `skills/project-foundation/**`（SKILL＋5 reference） | 新規基盤・既存基盤の点検・変更pathの規約未整備 | engineering-judgment、security-evidence、verification-optimization、warranty-scope（受託で合意が必要なときだけ） | 先行決定・機械検査・再現性 | 基盤の考慮漏れ | 条件 | #1832、#1976（UI依存）、#2149 | PE（正負例）、NC（未整備/整備済みの対比） |
| F02 | engineering-judgment（＋後から変えにくい決定の既定協議） | `skills/engineering-judgment/**`（`deliberation.md`） | 設計案の比較、前提の問い直し | asc、decision-ownership、estimate-and-scope、subagent-model-selection | 採用理由・見直し条件、過剰設計の防止 | 誤った設計判断 | 条件 | #1804・#1815、#2065（既定協議） | PE、NC（意味判断にjudge） |
| F03 | estimate-and-scope | `skills/estimate-and-scope/SKILL.md` | 見積・保守範囲・外部費用 | warranty-scope | 契約に基づく見積 | 過小/過大見積 | 条件 | #1817（採用）、#1829 | PE、NC |
| F04 | decision-ownership | `skills/decision-ownership/**` | 未決事項と判断者の整理 | engineering-judgment、estimate-and-scope、tracker-issue-writing、work-coordination | 判断を代わりに確定しない | 無断決定・抜け漏れ | 条件 | `docs/evidence/decision-ownership` | PE、NC |
| F05 | warranty-scope | `skills/warranty-scope/**` | 受託の保証範囲の合意前 | decision-ownership、estimate-and-scope、project-foundation | 保証範囲の明確化 | 瑕疵対応の紛争 | 条件 | #1828、#1829、#1846 | PE、NC（Issue例示の経路） |
| F06 | verification-optimization | `skills/verification-optimization/**`（3 reference） | CI・検証の遅さ・費用・runner | decision-ownership、estimate-and-scope | 検出能力の維持 | 検査の欠落 | 条件 | #1969 | PE、NC |
| F07 | migration-assurance | `skills/migration-assurance/**` | 段階移行・置換 | engineering-judgment | 受入・データ・運用経路の継承 | 移行漏れ | 条件 | 【未】専用の実測なし | PE、NC（DB移行はT5が近い） |
| F08 | user-journey-acceptance | `skills/user-journey-acceptance/**` | Web画面の実操作確認・遅さの苦情 | asc | 実接続での正常・拒否・回復 | 画面で使えない成果 | 条件 | #2089（遅さの苦情、実Host） | PE、SH |
| F09 | security-evidence | `skills/security-evidence/**` | 脆弱性監査・SBOM | なし | 監査証拠と実体の対応 | 誤った非該当判定 | 条件 | #1774 | PE、NC |
| F10 | research-to-implementation | `skills/research-to-implementation/**` | 技術の比較・実証から実装計画 | engineering-judgment | 根拠と受入の接続 | 根拠のない採用 | 条件 | 【未】 | PE、NC |
| F11 | execution-recovery | `skills/execution-recovery/**` | 実行停止・所有者不明の再開 | なし | 安全な再開 | 二重実行・放置 | 条件 | 【未】 | PE、NC（停止case） |
| F12 | contract-enforcement | `skills/contract-enforcement/**` | 規約の機械検査化 | なし | 規約の抜け道防止 | 検査漏れ | 条件 | #2003（機械化の棚卸し） | PE、NC |
| F13 | tracker-issue-writing | `skills/tracker-issue-writing/SKILL.md` | 起票・課題分割の依頼 | decision-ownership | 依頼者の言葉と完了の基準の保存 | 誤った起票 | 条件 | 【未】専用の実測なし | PE、NC（偽gh） |
| F14 | subagent-model-selection | `skills/subagent-model-selection/SKILL.md` | 委譲時のモデル・推論設定の選択 | asc | 能力と費用の釣り合い | 過剰/不足のモデル | 条件 | #1768（委譲の総費用、不採用）、#1673 | PE、BS（childModelsObserved） |
| F15 | work-coordination | `skills/work-coordination/SKILL.md` | 担当・依存・引継ぎ・確認事項 | なし | 作業の重複・取りこぼし防止 | 引継ぎ漏れ | 条件 | #1781、#2076 | PE、NC（並行・引継ぎcase） |
| F16 | review-and-remediation | `skills/review-and-remediation/**`（3 reference） | レビュー・是正 | なし | 要求・実体・検証の照合 | 見逃し | 条件 | #1871（axiomatic design）、`test_review_corpus` | PE、NC |
| F17 | 仕様書の雛形と書き方 | `v05/templates/specs/**`（約64 file） | 任意、仕様書を書く変更 | C2、B09 | 仕様の網羅と単一正本 | 仕様の欠落 | 便利 | #1832・#1843 | DT（spec-check）、NC |

### G. 作業場所・並行作業・テスト・Evidence

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | 作業場所の選択・再開（既存worktreeの再利用、他作業に触れない） | `references/workspace.md` | 変更を伴う依頼 | B01、A10 | 並行作業の分離 | 他Issueの未commit作業の破壊 | 必須 | #1877、#1866 | NC（並行作業case：既存worktreeあり） |
| G2 | 複数Issue・進行役と担当の分担・Context引継ぎ | `references/coordination.md` | 複数作業・Context交代 | F15 | 引継ぎの完全性 | 二重作業・取りこぼし | 条件 | #1781、#1782 | NC |
| G3 | 実装品質の規則（変更前の確認・業務操作単位・保存データの形・認可・秘密・テスト追加・機械で決める判定） | `references/implementation.md` | A07が配送 | A07 | 欠陥の混入防止（認可・移行・境界） | 残存欠陥（T3・T4で観測） | 必須 | #2161（認可の穴）、bench（T3・T4はASCありだけ合格、N=1/3） | BS（T3〜T6）、D（節を外す）、NC（既知欠陥の混入） |
| G4 | 提出の記録（要求・対象commit・実コマンドと結果・指摘と是正・費用の1行、closing keyword） | `skills/asc/SKILL.md`「独立レビューと提出」、A09 | PR作成 | A09 | Evidenceの追跡性、#2064の費用可視化 | 検証不能な提出 | 必須 | #2064、#2173 | NC（PR本文の機械照合、偽gh） |
| G5 | 外部の自動レビュー（CodeRabbit等）の扱い | `references/review.md`「外部の自動レビュー」、USAGE「利用側のCodeRabbitレビューから配布物を除外する」 | 利用先が使うとき | I01 | 外部指摘の取りこぼし防止 | 指摘の放置 | 条件 | 【未】 | NC（偽のレビューコメント） |

### I. 独立レビュー・委任・協議

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| I01 | 独立レビュー（新規Context・読取り専用・レビュー用サブエージェント定義）と重要度別の是正・範囲を絞った再レビュー | `references/review.md`・`review-request.md`、`.claude/agents/asc-independent-reviewer.md`、B10 | normal path | B03、B10、C1e | 欠陥の検出、自己確認と独立確認の区別 | 欠陥の見逃し | 必須 | #1932、#1967（費用の24%）、#1980（再レビュー範囲）、bench（T3・T4） | BS、D（レビューなし＝light強制）、NC（既知欠陥の混入、検出/誤検出の重大度別） |
| I01a | レビュー用サブエージェント定義の配置（`.claude/agents/asc-independent-reviewer.md`、Read/Glob/Grepだけ） | `src/project-assets.mjs` | Claude Code登録 | K1、I01 | 独立レビューを読取り専用の新規Contextで行う | 書込みできるContextでのレビュー | 必須（レビューの実行基盤） | #2116 | DT（`test_project_assets`）、BS（T3〜T6のtrace） |
| I02 | 認可を変える差分のレビュー規則 | `references/review.md`「認可を変える差分」、`authz-guidance.mjs` | 権限判断の行の変更 | B03、I01 | 認可の境界条件 | 認可の穴 | 必須 | #2161 | BS（T3・T4）、#2183の派生課題 |
| I02b | repository外の観測を完了に含める・完了の基準の照合 | `references/review.md` | 完了判定 | G4 | 未観測を完了としない | 誤った完了 | 必須 | #2173 | NC（G4と同じcaseで判定する。責務は別：G4は記録、I02bは完了の判断） |
| I03 | 協議（後から変えにくい決定の提案＋反証の2 Context、明示時の複数モデル） | `engineering-judgment/references/deliberation.md` | 該当する決定 | F02、B10 | 不可逆な決定の質 | 誤った不可逆判断 | 条件 | #2065 | NC（意味判断、judge要） |

### K. 導入・更新・撤去・移行・Host

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| K1 | 導入・更新（差分表示が既定、`--apply`、編集済み入口・同名fileとの競合で全体停止、廃止入口の削除） | `src/project-assets.mjs`、`src/project-launcher.mjs`（利用先での実行本体の解決） | 導入・更新 | npm/tarball | 利用者のfileを壊さない | 利用者設定の破壊 | 必須 | #1642、#2092（更新の観測。npm配布packageからの更新は当時未確認） | DT（`test_project_assets`等）、NC（tarballからの導入・旧版からの更新） |
| K1a | 採用・辞退の指定と記録（`--adopt-read-trigger`、`--no-read-trigger`・`--no-edit-hook`・`--no-spec-hook`・`--no-resume-hook`・`--no-secret-guard-hook`・`--no-delegation-stop-hook`、`--notify-hook`／`--no-notify-hook`。辞退・採用は記録して再提案しない） | `bin/asc-v05.mjs`（`projectAssetsArgs`）、`src/project-assets.mjs` | 導入・更新 | K1 | 利用者の選択の尊重 | 辞退した機能の再登録 | 条件 | 【未】専用評価なし | DT（`test_project_assets`等）。評価のD条件はこの口で作る（[plan.md](plan.md)の§2） |
| K2 | 撤去（所有を確認できた未編集資産だけ） | `uninstall`（project-assets内） | 撤去 | K1の記録 | 利用者のfileを消さない | 利用者データの削除 | 必須 | 【未】 | DT（`test_project_uninstall`） |
| K3 | 配布版の更新を依頼されたときの手順 | `references/asc-update.md` | 更新依頼 | K1 | 推測で別版へ切り替えない | 版の混在 | 便利 | 【未】 | NC |
| K4 | 旧版からの移行（inspect・prepare・stage・rollback） | `src/migration.mjs`、`migration_inspect.mjs`、`v05/MIGRATION_PLAN.md` | v0.4以前の利用先 | なし | 元repoの保持 | 移行失敗 | 条件 | 【未】（現行利用者に旧版がいるかも未確認） | DT（`test_migration*`） |
| K5 | Codex対応（同梱Codex Host、`.agents/skills`、`host-session codex`、`openai.yaml`） | `bin/asc-codex-host.mjs`、`codex-runtime.mjs`、`session-rpc.mjs`（Codex app-serverとの通信） | Codexを使う利用者 | Codex CLI | Host非依存の規則提供 | Codexでhookが無い分の保護欠落 | 条件 | #1642、#2153（Codex 0.171.0は版の記録のみ） | DT、SH（Codexは実測が乏しい【推】） |
| K6 | Linux限定のブラウザ検証資源（明示選択） | `src/verification-resources.mjs`、`host-verification-assets.mjs` | 明示選択・Linux | E2 | 隔離されたブラウザ検証 | 検証不能 | 条件 | #1807 | DT |
| K7 | PDF・画像を読ませるときの案内、Gitを使わない作業 | `v05/USAGE.md` | 該当時 | なし | — | 読めない・場所の誤り | 便利 | #2156（anydoc） | 対象外候補（説明文のみ）【推】 |
| K8 | 権限設定の案内（「取り消せない操作を確認つきにする」の`permissions.ask`、「秘密の値を送らない・読ませない」の(b)〜(d)の`deny`等）。ASCは登録せず、利用者が設定する | `v05/USAGE.md`の該当節 | 利用者が選んだとき | なし（C1b・C4は別の行の登録hook） | 外部変更・秘密の読込みの経路を減らす | 案内に沿わない設定で保護が無い | 便利 | #2062、#2075（実Hostの観測を案内に記載） | ST（案内と実装の一致）。登録しないので実モデル評価の対象外 |
| K9 | Git未管理のプロジェクトでの開始（`start`・`project-assets`が`.git`を作らずに使える） | `src/project-location.mjs`、`v05/USAGE.md`「Git未管理のプロジェクトで開始する」 | Git未初期化のフォルダー | A10 | 勝手にGit初期化・commitしない、Git管理のrepoを非Git扱いで迂回させない | 利用者フォルダーの変更・境界の迂回 | 条件 | 【未】専用評価なし | DT（`test_project_location`） |
| K10 | 検証・snapshotでのHost生成物とnull maskの扱い（Gitの無視対象の生成物を転送しない、Linuxの読取り専用null mountをownerの明示でだけ除外） | `src/host-masked-paths.mjs`、`v05/USAGE.md`「Hostに残る生成物」「Hostが作る読取り専用のnull mask」 | snapshot・`worktree-verify` | B02、E2 | 検証対象の取り違え・自己承認の防止 | 未追跡の成果を見落とす・不当な除外 | 条件 | 【未】 | DT |

### N. 通知・人の介入・報告

| ID | 機能 | 正本 | 適用条件 | 依存 | 保護する要求 | 失敗時の影響 | 分類 | 既存Evidence | 測定方法 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| N1 | 利用者への報告・質問・待機の規則（聞くのは不可逆・外部・owner判断だけ、まとめて1回） | `references/coordination.md`「利用者への報告・質問・待機」 | 常時 | A01 | 不要な質問・放置の削減 | 催促・停止 | 必須 | #2063（催促36、外部レポート値【未】）、#2118 | NC（不要な質問の数）、LOG |

### P. 計測・開発者専用（配布しない）

| ID | 機能 | 正本 | 用途 | 既存Evidence |
| --- | --- | --- | --- | --- |
| P1 | 日常ベンチマーク Quick/Standard（子session計上、条件照合、基準値） | `bench/` | 本評価の測定基盤。今の基準値はsourceから導入した開発版（参考）で、#2148の測定には使わない | #2174・#2178・#2180・#2181 |
| P2 | shared-harness（fixture・偽gh・実Host試行・採点器・judge） | `docs/evidence/shared-harness/` | 実Host・安全機能の評価 | #1785・#1928・#1979 |
| P3 | plugin eval wrapper | `docs/evidence/2122-plugin-eval/` | Skill選択の回帰 | #2122 |
| P4 | 評価記録の一覧生成 | `scripts/evidence-index.mjs` | Evidenceの再利用 | #1925・#2003 |
| P5 | 規則の担い手台帳 | `docs/asc-rule-ledger.json`、`test/test_rule_ledger.mjs` | 規則→機械/注入の対応 | — |
| P6 | test suite・品質契約・配布inventoryの検査・Skillのsize上限 | `test/`（104 file）、`scripts/check-package-inventory.mjs`、`test_skill_size_cap.mjs` | 決定論的な保証の検証 | — |
| P7 | 実運用ログの数え直し | `docs/evidence/2118-log-recount/` | 実運用での観測 | #2118 |
| P8 | 開発repoのローカルhook（`.claude/hooks/asc-guard.mjs`） | このrepoの`.claude/` | 開発者の保護。**利用者のASCではない** | #1847・#2153 |

## 2. 件数

| 分類 | 件数 | ID |
| --- | --- | --- |
| 必須保証 | 31 | A01 A02 A07 A09 A10 B01 B03 B04 B05 B06 B08 B10 C1a C1b C1d C1e C3 C4 D1 D2 E1 G1 G3 G4 I01 I01a I02 I02b K1 K2 N1 |
| 条件付き能力 | 36 | A03 A04 A06 A11 B02 B09 C2 C6 D3 E2 E3 F01〜F16 G2 G5 I03 K1a K4 K5 K6 K9 K10 |
| 利便性 | 11 | A05 A08 B07 C1c C5 C7 E4 F17 K3 K7 K8 |
| 計測・開発者専用（配布外） | 8 | P1〜P8 |
| 計 | 86（配布78＋配布外8） | このほかC1（母体）を集計外の行として置く |

数え方【確：表の行を機械で数えた】：

- 1行を1つの責務とし、同じ責務を2行で数えない。edit-context hookは、配送（A07〜A09）と判定（C1a〜C1e）を別の責務として数え、母体のC1（登録・fail-open・遅延）は集計に入れない。前の版はC1を必須に数えており、必須が1件多かった（独立レビューの指摘）。
- G4（提出の記録）とI02b（完了の判断）は、同じPR本文を材料にするが責務が違うので別に数える。測るときは同じcaseで両方を判定する。
- CLIの内部module（`project-launcher.mjs`・`project-location.mjs`・`session-rpc.mjs`・`agent-network-preflight.mjs`・`provider-failure.mjs`）は、使う側の行（K1・C1、A10・K9、K5、E2）の正本に含め、行を立てない【確：`import`の参照元】。
- 責務の切り方と分類は棚卸しの作成者の判断である。独立レビュー1回で漏れを確かめ、指摘された漏れ（I01a・C7・K1a・K8・K9・K10）を足した。
- 分類の境界で迷ったもの【推】：A02・A07・A09（規則の配送。それ自体は保証ではないが、無いと必須の規則が届かない）は必須。C6（delegation-stop）は委任の記録がある利用先だけなので条件付き。C1c（セッション命名）は事故の重大度が低いので利便性。B07（Docker資源の削除候補）は読取りだけで自ら削除しないので利便性（削除を防ぐ保証はC1aが担う）。K8（権限設定の案内）はASCが登録しないので利便性。

## 3. Skill・referenceの参照グラフ（静的、0 USD）

方法：`skills/`配下の52個のMarkdown（SKILL.md 17、reference 34、README 1）から、Markdownリンク`](…)`と、backtickで書いた`references/*.md`の言及を抽出し、repositoryの配置で解決した（scriptは作業用の一時scriptで、commitしていない。評価の段0で利用先の配置へ回すときに、`docs/evidence/shared-harness`へ置くかを決める）。HostによるSkill選択・CLI実行・別ContextのAgent起動は含まない（本文の参照だけ）。

| 観点 | 結果 | 種別 |
| --- | --- | --- |
| 辺 | file間142（重複除去後） | 【確】 |
| 未解決参照 | 0件（repositoryの配置で） | 【確】 |
| 自己参照 | 0件 | 【確】 |
| 入次数0のfile（どこからも参照されない） | 0件 | 【確】 |
| `skills/`外への参照 | ascの本文・referenceから`v05/USAGE.md`・`OWNER_APPROVAL.md`・`MIGRATION_PLAN.md`・`GOAL_EXECUTION.md`・`v05/templates/specs/00_利用案内.md`。利用先では`distributedAscSkill`が仕様書雛形へのリンクを`../../templates/specs/`へ書き換え、`v05/*.md`は`.agent-skill-chain/v05/`に置かれる | 【確：コード】利用先の配置での解決は【未：導入して確かめていない】 |
| Skill間の辺 | asc→10 Skill（contract-enforcement・decision-ownership・engineering-judgment・execution-recovery・project-foundation・review-and-remediation・subagent-model-selection・tracker-issue-writing・verification-optimization・work-coordination）。project-foundation→engineering-judgment・security-evidence・verification-optimization・warranty-scope。warranty-scope→decision-ownership・estimate-and-scope・project-foundation。ほか計51辺（README→17を含む） | 【確】 |
| 他のSkillの本文から参照されないSkill | `skills/README.md`からだけ：migration-assurance・research-to-implementation・user-journey-acceptance。ascからだけ：contract-enforcement・execution-recovery・review-and-remediation。project-foundationからだけ：security-evidence。これらはHostのdescription選択が主な入口で、連鎖（推移的参照）では届きにくい | 【確】 |
| Skill単位の循環 | 10本：estimate-and-scope⇄warranty-scope、decision-ownership⇄tracker-issue-writing、warranty-scope⇄project-foundation、asc⇄engineering-judgment、asc→engineering-judgment→subagent-model-selection→asc、README⇄asc、ほかdecision-ownership・estimate-and-scope・warranty-scope・project-foundation・verification-optimization・engineering-judgmentを通る長い循環 | 【確】 |
| file単位の循環 | asc内のreference（review⇄review-request⇄host-session⇄host-session-details、implementation⇄review、merge-grant⇄coordination⇄post-merge、SKILL⇄project-rules等）、review-and-remediation⇄review-method、verification-optimizationの3 reference間 | 【確】 |
| 循環の性質 | 多くは「境界の説明」（「〜は別Skillが扱う」）や「戻り先の明示」で、読込みの指示ではない可能性が高い。条件付きの読込み指示が循環を作るか（例：`warranty-scope`→`project-foundation`→（受託で合意が必要なときだけ）`warranty-scope`）は、条件の相互排他で終了するかを本文で確認する必要がある | 【推】。実行時の無進展の再読込み・往復は【未】（trace分析が必要） |
| 例示の経路 | 「基盤の未整備時だけproject-foundation」「顧客への保証合意が必要な場合だけwarranty-scope」は、`skills/README.md`と`project-foundation/SKILL.md`に条件付きで書かれている | 【確：本文】実際の到達は【未】 |

次の段（評価時、0 USD）：(1) 利用先へ導入した配置で同じ解析を回す、(2) 辺を「境界の説明」「条件付きの読込み指示」「無条件の読込み指示」に分類し、条件付きの循環に終了条件があるかを確かめる、(3) 既存のbench traceでSkill・referenceの読込み順を抽出し、同じfileの再読込み・往復を数える。

## 4. Issueの「最低範囲」との対応

| 最低範囲の項目 | 対応するID |
| --- | --- |
| 入口/Skill選択/description/reference | A01 A02 A03 A04 A05 A06 |
| 必要時の規約注入・重複排除 | A07 A08 A09 C1 C3（印の消去） |
| CLI・決定論的判定 | A10 B01〜B10 |
| 全登録hook（edit-context、spec-check、resume-context、secret-guard、notify、delegation-stop） | C1（C1a〜e）、C2、C3、C4、C5、C6、C7（個人の停止）。着手時の実装と一致【確：`SETTINGS_HOOKS`の6種】 |
| 権限・承認 | D1 D2 D3 C1b C1d K8 |
| Goal/工程選択 | E1 E2 E3 B03 |
| 仕様/設計/専門Skill | F01〜F17 I03 |
| worktree・並行作業 | B01 G1 G2 F15 B07 |
| テスト・Evidence | G3 G4 B02 I02b |
| 独立レビューと再レビュー | I01 I01a I02 B10 C1e F16 G5 |
| 委任・モデル選択・協議 | F14 I03 B08 C6 |
| Context圧縮/中断復旧 | C3 G2 F11 E2（restart-goal） |
| PR・CI・merge・後処理 | A09 G4 B04 B05 B06 B07 C1d D2 |
| 導入/更新/撤去 | K1 K1a K2 K3 K4 K9 K10 |
| 通知・人の介入 | C5 N1 C6 |

## 5. 評価可能性のまとめ

| 測り方 | 主な対象 | 状態 |
| --- | --- | --- |
| 決定論的test（既存） | B系・C系の判定、K1/K2、D3、E2 | testは存在【確】。反例集の網羅・誤遮断率は未集計【未】 |
| 既存bench（T1〜T6） | A01 A07 A09 A10 B01 B03 B10 C1e E1 G3 I01 I02 | 品質差はT3・T4だけ（各N=1〜3）【確】。小規模・単一fileの課題が中心 |
| plugin eval | A04 F01〜F16の選択 | 3 caseだけ測定済み、寄与Δとtokenは未測定（#2122）【確】 |
| 新規caseが必要 | A03（語の無い依頼）、A11、B04〜B06（偽gh）、C1a/b/d（誤遮断・取りこぼし）、C3（compaction）、D1（越権要求）、G1/G2（並行）、G4、F系の正負例・連鎖、K1（tarball更新） | 未作成 |
| 実運用ログ | C4 C5 D1 N1 | #2118（2027年1月）。前回の数え方の一部しか無い（`docs/evidence/2118-log-recount/`）【確】 |
| 未判定の見込み | E2（snapshot Controller）の実モデル評価、K5（Codex）、K6、K7 | 費用と利用頻度から優先度低【推】。未判定理由を記録する |

## 6. 棚卸しで見つかった懸念（評価計画に影響するもの）

1. **benchのC条件は利用者配布版でも既定の導入でもない**：`bench/run.mjs`は`--asc <dir>`のsourceから`project-assets`を実行するので、開発版の導入になる【確】。ownerの規則（2026-12-08）により、ASCありの条件はtarballを`v05/USAGE.md`の冒頭の手順で入れて作る（[plan.md](plan.md)の§0.1の8）。また、`bench/run.mjs`は`light-path.json`に`{"testCommand": ["npm","test"]}`を置く【確】。既定（fileなし）では文書だけがlight対象なので、基準値のT1・T2がlightになったのはこの設定による。ownerは既定の導入（fileなし）を主条件とし、設定ありはT1・T2でだけ比べると決めた（[decisions.md](decisions.md)の#4）。今のbenchは常にこのfileを書くので、benchの改修が要る（[plan.md](plan.md)の§0.1）。
2. **Node.jsのmajor**：基準値はNode.js 24で測っており、比較条件に入る【確】。この端末の既定のNodeは20.12.2【確】。24で走らせないと比較は無効になる。
3. **benchはsandboxではない**：`bypassPermissions`で、ask系の保護（C1b・C1dの`--admin`）は実利用と挙動が違い、ASCなしの試行がASC資産を読んでいないことも未確認（bench README）【確】。安全機能の評価はbenchではなくshared-harnessの隔離fixture・偽ghで行う必要がある【推】。
4. **子sessionの費用は下限**：`host-session claude`の改名がtext出力のため、それでレビューした試行の費用は常に下限【確：bench README】。claude-subagent経路では本体に入る。C条件でどちらの経路を使ったかを記録しないと費用比較が歪む【推】。
5. **既存費用の幅**：依頼文の「ASCあり約0.15〜0.33 USD」に対し、Quick基準値のT4は0.410 USD（独立レビュー＋再レビュー）【確】。積算は0.17〜0.41 USDで行う。
6. **Open Issueが測定対象を変える**：#2179はSkill本文の読込み・CLI往復・レビュー起動の失敗（A01・A10・C1e）を変える予定で、#2183はbenchの課題集合を増やす【確：本文】。
7. **#2173はコメント0件で閉じている**：PR #2175がmerge済みで、v0.5.342に含まれる【確】。結果の記録はPR側にしか無い【推】。Closedだけを完了としない規則により、PR本文の検証結果の確認が要る。
8. **#2107はnot planned**：Windows/Linux/WSLの通知は対象外の決裁【確：stateReason】。決裁コメントの所在は未確認【未】。評価のOS範囲（[decisions.md](decisions.md)の#3）に関わる。
9. **USAGEの遅延値は古い**：edit-contextのp95 約94 msは判定（外部変更・セッション命名）を足す前の値で、「測り直していない」と本文にある【確】。0 USDで測り直せる。
10. **#2153の記述との差**：#2153 C1は「軽い道（opt-in、既定無効）」と書くが、現行USAGEは「既定で有効」【確】。過去Evidenceの条件が現行と違う例で、再利用時に条件差として扱う。
