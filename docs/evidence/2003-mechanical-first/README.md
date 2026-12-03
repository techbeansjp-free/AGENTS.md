<!-- evidence-summary: Agentが行う判定の棚卸し（53件：機械化済み18・候補18・推論が必要16・他Issue1）と機械化の候補K1〜K11。採否はownerが決定済み（K1・K2・K4・K3とEを採用し実装、K5は#1987と調整、K6〜K11は今は不採用）。効果は各PRに測れた範囲で記録し、tokenと時間は未測定 -->
# 判定の棚卸し：機械で決める判定と推論が必要な判定（#2003）

対象：main `af84df7906b6cd749355cd2513f32f56d6fac217`（package `version`は変えていない）。2026-12-02。

[#2003](https://github.com/techbeansjp-free/AGENTS.md/issues/2003)の完了の基準2の記録である。利用者に届くASC（`skills/`配下のSKILL.mdとreferences、配布されるCLI）と、このrepositoryの開発運用（AGENTS.md、hook、Project #8の運用、評価・調査・merge・後片付けの手順）で、Agentが行う判定を判定ごとに挙げ、「機械化済み」「機械化の候補」「推論が必要」に分ける。候補の採否と順序はownerが決める（完了の基準3）。この記録は候補を実装しない。（棚卸しの時点の記述。採否とその後の実装は節「候補の採否（ownerの決定、2026-12-02）」）

## 集め方

一覧の材料のうち機械的に集められる部分は[collect.mjs](collect.mjs)で集めた（読取りのみ、モデル呼出しなし）。

```sh
node docs/evidence/2003-mechanical-first/collect.mjs . --hook <repo-root>/.claude/hooks/asc-guard.mjs
# --sentences を足すと、抽出した文の全文（file・行）も出す
```

集めたもの（このPRの変更を含む作業treeで実行。実行したcommitは下の「件数の再現」）：

| 材料 | 件数 | 内容 |
| --- | --- | --- |
| CLIのsubcommand | 26 | `capabilities`の`commands` |
| npm scripts | 9 | `package.json` |
| CIのjob | 7 | `.github/workflows/`の5 file |
| test file | 79 | `test/test_*.mjs` |
| hookの拒否の規則 | 5 | `.claude/hooks/asc-guard.mjs`（gitignore。このrepositoryの開発者の環境だけにあり、利用者には届かない） |
| 判定を表す文の候補 | 692 | `skills/`の46 file・AGENTS.md・利用案内・`docs/PROJECT_MANAGEMENT.md`・`docs/development.md`・`docs/evidence/README.md`。内訳は`skills/asc`が188、目的別Skillが442、開発運用・入口が62 |

文の候補は「照合・確かめ・判定・一致・失敗」等の語の一致で拾ったもので、判定の網羅や意味を確定しない。分類（下の表）だけを推論で行った。同じ判定を述べる複数の文は1つの判定にまとめた。目的別Skillの判定は、利用者のprojectについての判断（設計・見積・移行等）が中心なので、Skillごとにまとめ、機械で決められる部分だけを分けて挙げた。

## 分類の基準

- **機械化済み**：入力を観測するCLI・検査・hook・trackerの機能があり、手順がその結果を使っている。
- **機械化の候補**：入力が機械的に観測でき、出力が定型に決まるのに、Agentが文章の規則を読んで毎回推論・手作業で行っている。入力・出力・失敗時の扱い・見込む効果を書く。
- **推論が必要**：要求の解釈・設計・意味的なレビュー・判断者が決める事項、または自然言語の発言が入力である。理由を書く。

見込む効果はどれも**未測定**である（token・時間・誤りの件数を測っていない）。

## 利用者に届くASC（`skills/asc`と配布CLI）

| # | 判定 | 所在 | 分類 | 根拠・理由 |
| --- | --- | --- | --- | --- |
| A1 | 作業場所（Git管理か・worktreeの場所と名前・branch） | SKILL.md冒頭、workspace.md | 機械化済み | `start`・`worktree-create`（既存branch・作業場所を上書きしない） |
| A2 | 適用する規約の一覧とdigest | SKILL.md「プロジェクト固有ルール」 | 機械化済み | `start --path`。適用の意味的な関連は推論（`appliesTo`はpath prefixで、意味の判定ではない） |
| A3 | compaction後の現在地 | coordination.md | 機械化済み | `resume-context --hook` |
| A4 | 返ったrepo・branch・baseが依頼のIssue・baseと合うか | workspace.md | 候補（K7） | 入力：`start`の出力と期待するIssue番号・base。出力：一致／不一致。失敗：不一致・読めないを失敗にする。効果：照合の読み違いの防止（小） |
| A5 | 今回のpathのディレクトリ構成・依存方向が未整備か | SKILL.md「プロジェクト固有ルール」 | 推論が必要 | 記録と既存のコードの意味を読む判断（SKILL.mdも「CLIは判定しない」と定める） |
| A6 | 独立レビューの起動の制限（読取りツール・`--restricted`・Hostの版の対応） | SKILL.md「独立レビューと提出」、review.md、host-session.md | 機械化済み | `host-session`（`--help`で必要なoptionを確かめてから起動、原因の分類） |
| A7 | レビュー結果の状態（成功・指摘あり・中断・起動失敗・結果欠落） | review.md、host-session.md | 機械化済み | `host-session`の`status.json`、`claude-subagent --complete`の照合 |
| A8 | 再レビューの差分の範囲 | review.md | 機械化済み | `--diff-base`（`test_asc_review_scoped_rereview.mjs`） |
| A9 | 指摘の重要度・成立・是正の要否、Lowの再レビュー省略の可否 | review.md、review-and-remediation | 推論が必要 | 振る舞い・契約・権限を変えるかは意味の判断 |
| A10 | 完了の基準の各項目を満たすか（`Closes`か`Relates to`か） | review.md「完了の基準の照合」 | 推論が必要 | 各項目の充足は成果の意味の照合。ただしPR本文・commitのclosing keywordとDevelopment欄の関連付けの有無は観測できる（K1に含める） |
| A11 | merge直前：必須CIの状態（対象HEADで成功・未完了・失敗） | review.md「許可されたmergeの直前」 | 候補（K1） | 観測3。下のK1 |
| A12 | merge直前：独立レビューと是正の対象HEADがPRのHEADと一致するか | 同上 | 候補（K1） | `host-session`の記録のHEADとPRの`headRefOid`は観測できる |
| A13 | merge直前：未解決threadが無いか（ページング・`totalCount`の照合） | 同上 | 候補（K1） | 定型の1行の`gh api graphql`をAgentが実行し、ページングと件数の照合を手で行っている（`test_asc_review_thread_check.mjs`は文の形だけを検査） |
| A14 | merge直前：PRのbaseが実際のマージ先か | 同上、post-merge.md | 候補（K1） | `baseRefName`は観測できる |
| A15 | merge直前：記録した「常に許可」の取消しの検索 | SKILL.md「許可されたmerge」 | 候補（K1） | 定型行`asc-merge-grant-revoked`の`gh search`の文字列は`test_asc_revocation_search.mjs`が固定するが、実行と結果の読取りはAgentが手で行う（A13と同じ形） |
| A16 | 会話の中の許可・取消しの発言の照合、許可の段階と範囲 | SKILL.md「許可されたmerge」 | 推論が必要 | 入力が自然言語の発言。機械化を理由に許可の条件を弱めない（#2003の禁止） |
| A17 | mergeの期待HEAD拘束・`--admin`の不使用 | review.md | 機械化済み | `gh pr merge --match-head-commit`、hookの拒否（開発者の環境だけ） |
| A18 | 外部の自動レビュー（CodeRabbit等）の本文だけの指摘（outside-diff・nitpick）の有無 | review.md「外部の自動レビュー」 | 候補（K6） | 入力：PRのreview本文。出力：本文だけの指摘の一覧。失敗：読めなければ「無い」としない。指摘の成立の判断は推論のまま。効果：見落としの防止（過去にmerge後の是正が要った例：[shared-harness](../shared-harness/README.md)の節「PR #1848・#1857・#1875・#1881のCodeRabbitの本文だけの指摘の是正」）。外部の書式に依存して壊れやすい |
| A19 | merge後：PRのMERGED状態・merge commit・マージ先の読み戻し | review.md、post-merge.md | 候補（K1） | K1の`--after-merge`等で同じ入力を読む |
| A20 | merge後：整理してよいworktreeか（HEADがmerge済みPRのHEADの祖先、未追跡・ignored・未push・入れ子のrepoの有無） | post-merge.md | 候補（K4） | 入力：repo・PR番号。出力：worktreeごとの削除候補と保持理由（`docker-cleanup-plan`と同じ型、読取りのみ）。失敗：読めない項目があれば保持。効果：毎回のmerge後の手作業の確認を置き換える。継続中のAgent・別Issueの利用は観測できないので推論のまま |
| A21 | merge後：Docker資源の持ち主 | post-merge.md | 機械化済み | `docker-cleanup-plan` |
| A22 | Draftの解除がmergeを起動する構成か | SKILL.md「進め方の原則」2 | 推論が必要（一部観測可） | auto-mergeの有無は観測できるが、merge botの設定の意味は読む判断。観測できる部分だけの機械化は効果が小さい（K9） |
| A23 | mergeがrelease・本番反映を起動するか | SKILL.md「許可されたmerge」 | 推論が必要 | workflowの意味の判断 |
| A24 | ASCの更新：目的の版のtarballとchecksumの照合 | workspace.md | 候補（K8） | 入力：版。出力：取得物のsha256と公開checksumの一致。失敗：不一致・取得失敗。頻度が低い |
| A25 | ASCの更新：配布資産の差分・競合 | workspace.md | 機械化済み | `project-assets`（preview／apply） |
| A26 | 仕様書の参照切れ・二重記載 | 仕様書の書き方 | 機械化済み | `spec-check` |
| A27 | 利用者に聞く事項か（結論を左右するか）・推奨案 | SKILL.md「進め方の原則」2 | 推論が必要 | 判断者・業務の意味の判断 |
| A28 | 並行できる作業か・委譲するか・モデルの選択 | SKILL.md「進め方の原則」3、subagent-model-selection | 推論が必要 | 難度・リスク・費用の判断。Fable・Astraの禁止の解除は利用者の発言が入力 |
| A29 | テストを足す・変えるときの4つの問い | implementation.md | 推論が必要 | 守る機能・重複の意味の判断 |
| A30 | merge後：マージ先のlocal branchをfast-forwardで同期してよいか（clean・local固有commit・分岐・別worktreeでのcheckout） | post-merge.md | 候補（K4） | Gitの状態で観測できる。K4の一覧に同期の可否を加える。「他の作業に使用されていない」のうち観測できない利用は推論のまま |
| A31 | commit済み変更の許可範囲と検証結果の対応付け | implementation.md「実装と検証の実行」 | 機械化済み | `worktree-verify`（任意） |
| A32 | compose project名が既存のものと重ならないか | implementation.md「実装と検証の実行」 | 候補（K11） | 入力：予定の名前と`docker compose ls -a`。出力：重複の有無。失敗：一覧を読めなければ重複なしとしない。効果は小（Dockerを使う作業だけ） |

## 目的別Skill（利用者に届く）

| # | Skill | 分類 | 機械で決められる部分と理由 |
| --- | --- | --- | --- |
| P1 | contract-enforcement | 機械化済み（原則そのもの） | 利用者のprojectの規約を検査へつなぐSkill。失敗・設定欠落・空をskipしない規則は#2003の原則と同じ |
| P2 | verification-optimization | 推論が必要（測定は機械） | 律速・費用は実測（CIのログ・課金）で決め、同等性と配置の判断は推論。#1969と重なる |
| P3 | security-evidence | 推論が必要（検査は機械） | 脆弱性・SBOMは監査道具の出力を使い、非該当の判定の理由は推論 |
| P4 | user-journey-acceptance | 推論が必要（操作は実観測） | 実操作の結果は観測、受入の判断は推論 |
| P5 | tracker-issue-writing | 推論が必要（一部候補） | 依頼の言葉・完了の基準は推論。依存の**登録**（GitHubの依存関係）と、登録後の照合は機械（K2の前提） |
| P6 | work-coordination・execution-recovery | 推論が必要（一部観測） | 担当・依存の調整は推論。待機の理由のうちプロセス・CIの状態は観測できるが、既存のCLI（`gh`・`resume-context`）で足りる |
| P7 | decision-ownership・engineering-judgment・estimate-and-scope・migration-assurance・project-foundation・research-to-implementation・review-and-remediation・subagent-model-selection・warranty-scope | 推論が必要 | 判断者・設計・見積・移行・意味的なレビューの判断が本体。版・lockfile・型の検査は各Skillが既に既存の検査へ委ねている |

## このrepositoryの開発運用

| # | 判定 | 所在 | 分類 | 根拠・理由 |
| --- | --- | --- | --- | --- |
| D1 | Issueが`Ready`か`Backlog`か（開いている依存が無く、判断者待ちが無い）と並び順 | `docs/PROJECT_MANAGEMENT.md` | 候補（K2） | **観測1**。依存が本文の文章にしか無く、進行役が11件の本文を読んで推論で決めた。依存がGitHubの依存関係に登録されていれば、開いている依存の有無は観測できる。並び順の優先度は推論のまま |
| D2 | closeしたIssueのStatusが`Done`か（Projectの状態の更新後の読み戻しを含む） | 同上 | 候補（K2） | **観測2**。#1933がclose済みで`In progress`のまま。入力：Project #8の項目とIssueの状態。原因の調査はしない |
| D3 | 依存の文章とGitHubの依存関係の登録が食い違うか | Issue本文、tracker-issue-writing | 候補（K2の付属） | 本文の「先に終わる必要のある課題」の`#N`と`blocked by`の差は文字列で拾えるが、依存かどうかの意味は推論。警告の一覧に限り、確定に使わない |
| D4 | merge直前の確認（必須CI・レビューの対象HEAD・未解決thread・base・取消しの検索） | review.md「許可されたmergeの直前」 | 候補（K1。A11〜A15と同じ判定なので件数に数えない） | **観測3**。開発でも利用者でも同じCLIを使う |
| D5 | 評価・調査の冒頭の版の固定（main完全SHA・配布版・tarball digest・Hostの版）と関連Issueの状態 | 各評価のEVAL_PLAN・README | 候補（K3） | **観測4**。各担当が毎回集めている |
| D6 | 評価の固定・判定・台帳 | `docs/evidence/shared-harness` | 機械化済み | `fixation.mjs`・`judge.mjs`・`ledger.mjs` |
| D7 | 評価の結論（採否・未判定） | 各評価記録の判定の規則（例：`docs/evidence/*/EVAL_PLAN.md`・`decision-criteria.md`） | 推論が必要 | 層3の判断（Fable・Codexの協議、owner） |
| D8 | 各評価記録に結論の1行があるか（候補Eの後。以前は評価記録の一覧に行があるか） | 各記録の`README.md`・`.md`の1行目 | 機械化済み | `npm test`（`test_evidence_index.mjs`）。一覧は`node scripts/evidence-index.mjs`で作る |
| D9 | `skills/asc/SKILL.md`の毎回読む部分のbyte数の前後と上限 | `ASC-DOGFOOD-EVALUATION-RECORD-001` | 候補（K5） | 規則はPRに前後のbyteを書き変更ごとの上限を決めるとするが、全体の上限を検査するtestが無い（このPRで確かめた）。入力：SKILL.md。出力：byte数と上限の比較。全体の上限の値はownerが決める |
| D10 | PR本文の必須記録（配布物影響の節・byteの前後）の有無 | `ASC-DOGFOOD-DISTRIBUTION-IMPACT-001`等 | 候補（K10） | 節の有無は観測できるが、中身の正しさはレビュー。#1969と重なる可能性 |
| D11 | 配布一覧・manifest・npm収録対象の一致、品質の契約の版 | `docs/development.md` | 機械化済み | `prepack`・`package:check`・`trusted-quality` |
| D12 | releaseのtree一致・品質workflowの成功・添付物の照合 | `docs/development.md` | 機械化済み | `release.yml` |
| D13 | 新しいworktreeの場所・`isolation:"worktree"`・`EnterWorktree`の不使用 | SKILL.md冒頭（worktreeの場所）、coordination.md（`isolation`）、`.claude/hooks/asc-guard.mjs`（開発者の環境） | 機械化済み | `.claude/settings.json`のPreToolUseのhook（gitignore。開発者の環境だけ） |
| D14 | ASCを毎セッション・毎サブエージェントで使う | `.claude/settings.json`のhookが注入する文（開発者の環境） | 機械化済み | `.claude/settings.json`のSessionStart・SubagentStartのhook（gitignore。開発者の環境だけ） |
| D16 | token・時間の記録 | #2003の目的、`ASC-DOGFOOD-EVALUATION-RECORD-001` | 候補外（重なり） | 観測はHostの記録で可能。開発基盤の計測として#1969・#1987で扱う |

## 件数

| 分類 | 件数 | 判定 |
| --- | --- | --- |
| 機械化済み | 18 | A1〜A3、A6〜A8、A17、A21、A25、A26、A31、P1、D6、D8、D11〜D14 |
| 機械化の候補 | 18 | A4、A11〜A15、A18〜A20、A24、A30、A32、D1〜D3、D5、D9、D10 |
| 推論が必要 | 16 | A5、A9、A10、A16、A22、A23、A27〜A29、P2〜P7、D7 |
| 候補外（他Issueで扱う） | 1 | D16 |

D4（観測3）はA11〜A15と同じ判定なので件数に数えない。候補18件はK1〜K8・K10・K11の10件にまとまる。K9は「推論が必要」に分類したA22のうち観測できる部分である。A10・A22・P5・P6は推論が本体で、観測できる部分だけを候補へ回した。

## 候補（K1〜K11）

| 候補 | 判定 | 入口 | 入力 → 出力 | 失敗時 | 見込む効果（未測定） | 重なり |
| --- | --- | --- | --- | --- | --- | --- |
| K1 | merge直前・直後の確認をまとめる（A11〜A15、A19、A10の関連付けの有無） | 配布CLIのsubcommand（例`merge-check <PR> --head <完全HEAD>`） | PR・期待HEAD・レビューの記録 → 項目ごとの成功／不足／読めない | 1項目でも成功でなければ非0で終了し、読めない項目を「無い」としない | mergeごとの5〜6回の`gh`呼出しと手順の再読込み、ページング・件数・HEADの照合の誤りを減らす | なし（#1987の構造の最適化とは独立） |
| K2 | Projectの状態の食い違いとReadyの候補（D1〜D3） | 開発運用のscript（Projectはこのrepoの運用） | Project #8の項目・Issueの状態・依存関係 → close済みで`Done`でない、開いている依存があるのに`Ready`、依存の無い`Backlog`、本文と登録の差（警告） | API失敗・ページの欠落で非0 | 進行役が本文を読む整理の推論を置き換える | 並び順の優先度は推論のまま |
| K3 | 評価・調査の冒頭の版の固定（D5） | `docs/evidence/shared-harness`のscript | 関連Issueの一覧 → main完全SHA・`version`・`npm pack`のsha256・Hostの版・各Issueの状態 | 取得できない項目は空でなく失敗 | 各評価の冒頭の収集を置き換える | 評価の仕組み（shared-harness）。#1969と重なる可能性は小 |
| K4 | merge後の同期と整理の候補（A20・A30） | 配布CLIのsubcommand（`docker-cleanup-plan`と同じ読取りのみの型） | repo・PR → worktreeごとの削除候補と保持理由 | 読めない項目があれば保持 | merge後の確認の手作業を置き換える | なし |
| K5 | 毎回読む部分のbyte上限（D9） | `npm test` | SKILL.md → byte数と上限の比較 | 上限を超えたら失敗 | 毎回読む量の増加を機械で止める（2026-12-03決定後）。上限36,000 B（file全体のUTF-8 byte数）、`test/test_skill_size_cap.mjs`で検査。縮んだら同じPRで`min(従来の上限, 現在値を500 B単位で切り上げた値)`へ下げ、上げるにはownerの理由付きの決定が要る。#1823の「上限に近づいたとき」は「testが落ちる変更、または次の変更で上限を超える時点」。決定：[#1987](https://github.com/techbeansjp-free/AGENTS.md/issues/1987)「owner判断3問の決定」（2026-12-03） | #1987（構造の最適化）と関連 |
| K6 | 外部の自動レビューの本文だけの指摘の抽出（A18） | K1の付属 | PRのreview本文 → 指摘の一覧 | 読めなければ「無い」としない | 見落としの防止 | 外部の書式に依存 |
| K7 | `start`の期待値の照合（A4） | `start`のoption | 期待Issue・base → 一致／不一致 | 不一致で失敗 | 小 | なし |
| K8 | ASCの更新のchecksum照合（A24） | 配布CLI | 版 → 一致／不一致 | 不一致・取得失敗で失敗 | 頻度が低く小 | なし |
| K9 | Draftの解除がmergeを起動するかの観測できる部分（A22） | 配布CLI | repo・PR → auto-mergeの有無 | 読めなければ起動する構成として扱う（SKILL.mdの既存の扱い） | merge botの設定は推論のままで小 | なし |
| K10 | PR本文の必須記録の有無（D10） | CI | PR本文 → 節の有無 | 節が無ければ失敗 | 記録漏れの防止。中身はレビュー | #1969 |
| K11 | compose project名の重複（A32） | 配布CLI（`docker-cleanup-plan`の付属等） | 予定の名前 → 重複の有無 | 一覧を読めなければ重複なしとしない | 小 | なし |

## 候補の採否（ownerの決定、2026-12-02）

ownerは進行役の問い（候補ごとの推奨と順序）に「推奨どおり」と回答した（#2003のcomment）。採用した候補は各1 PRで実装し、mergeした。

| 候補 | 採否 | 実装・扱い |
| --- | --- | --- |
| K1 | 採用 | PR #2015（`merge-check`） |
| K2 | 採用 | PR #2019（`scripts/project-state-check.mjs`） |
| K4 | 採用 | PR #2020（`post-merge-check`） |
| K3 | 採用 | PR #2023（`docs/evidence/shared-harness/baseline-pin.mjs`） |
| E（評価記録の一覧の共有fileをなくす） | 採用（並行PRのmerge運用の協議の結論、#2003のcomment） | PR #2017（各記録の1行目の結論、`scripts/evidence-index.mjs`） |
| K5 | #1987と調整 | 毎回読む部分の全体の上限の値はownerが決める。#1987の構造の最適化で扱う（→ 2026-12-03、#1987のQ2で36,000 Bに決定。検査は`test/test_skill_size_cap.mjs`） |
| K6 | 不採用（今は） | 外部の自動レビューの書式に依存して壊れやすい。再検討の条件：本文だけの指摘の見落としによるmerge後の是正が再び起きたとき |
| K7 | 不採用（今は） | 効果が小さい。再検討の条件：別Issueのworktreeで`start`を実行した取違えが観測されたとき |
| K8 | 不採用（今は） | ASCの更新の頻度が低い。再検討の条件：更新の取得物の照合漏れが観測されたとき |
| K9 | 不採用（今は） | merge botの設定は推論のまま残り、機械で観測できる部分が小さい。再検討の条件：Draftの解除によるmergeの誤りが観測されたとき |
| K10 | 不採用（今は） | #1969（開発基盤・CI）と重なる。再検討の条件：#1969でCIの検査を見直すとき |
| K11 | 不採用（今は） | 効果が小さい。再検討の条件：compose project名の重複による資源の取違えが観測されたとき |

効果は各PRに測れた範囲で記録した（gh呼出しの回数・手順の行数・共有fileの数等）。tokenと時間は未測定。

## K2の実装

K2は`scripts/project-state-check.mjs`（開発運用のscript。npm配布の外）で実装した。判定の種類・errorとwarningの区別・使い方は[docs/PROJECT_MANAGEMENT.md「状態の照合」](../../PROJECT_MANAGEMENT.md#状態の照合)が正本である。上の表のK2の判定に、開いているIssueが`Done`（D2の逆向き）と、`In progress`で開いているPR・関連付けたbranch・worktreeの手掛かりが無いもの（warning）を加えた。依存の無い`Backlog`はwarning（`Ready`の候補）にとどめ、判断者等の待ちと並び順は推論のまま残す。

実repoでの実行（2026-12-02 11時台（JST）、main `489e50212`の上の作業tree、`--issue 2003 --text`）：Issue 302件（Done 292、In progress 3、Ready 3、Backlog 4）、error 0件、warning 7件、解決できない参照 0件、終了値0。観測2の#1933は実行の時点で`Done`だった。warningは、`readyCandidate`が#1963・#1980、`dependencyTextDiffers`（本文の依存の節が挙げる開いたIssueがblocked byに無い）が#2003・#2013・#1973・#1964・#1991の5件。食い違いの是正はこの実装の範囲外とした。

## K4の実装

K4は配布CLIのsubcommand `post-merge-check`（`src/post-merge-check.mjs`）で実装した。使い方と判定の項目は[`skills/asc/references/post-merge.md`](../../../skills/asc/references/post-merge.md)と[`v05/USAGE.md`](../../../v05/USAGE.md)が正本である。上の表の入力「repo・PR」は、merge自体の確認をK1（`merge-check --after-merge`）が持つため、その出力のPRのHEADとmerge commitを`--head`・`--merge-commit`で受け、local Gitだけを読む形にした（`gh`を呼ばない。fetchはAgentが先に行い、objectや新しい`<remote>/<base>`が無ければ失敗する）。整理対象のworktreeは`--worktree`で明示する。自動で探すと、merge前のマージ先から作られたまだcommitの無い別Issueのworktreeも「PRのHEADの祖先」に当たるためである。その逆向きの確認として、merge前のマージ先（merge commitの第1親）に既にあったHEADを`ownWork`で失敗にした。ただしPRのHEADから始めたまだcommitの無い後続PRのworktreeや、fast-forwardのmerge後に始めた作業は捉えられない。A20・A30のうち、継続中のAgent・プロセス・別Issueの利用は観測できないので推論のまま残した。依存のdirectory（`node_modules`等）は保持の理由にしないが、その下の入れ子のrepo（例：`pip install -e git+…`の`.venv/src/<pkg>/.git`）は探す。

実repoでの実行（2026-12-02 11時台（JST）、main `e5066e514`、PR #2019（merge済み、`merge-check --after-merge`はexit 0）の`--head cfcdccee9…`・`--merge-commit e5066e514…`）：merge済みのworktreeは整理済みで残っていなかったため、作業中のこのworktree（未commitの変更あり）と別Issueのworktree（`.worktrees/20261202_082627-1963-production-stage1`）を対象に1回実行した（読取りのみ、`e07ccff`で約1.7秒。依存のdirectoryの下も探すようにした是正後の`fc9877b`で、別Issueのworktree 1件を対象に約2.2秒。どちらも他セッションの負荷が高いmacOS）。終了値2、両方とも`headInPr`・`branchDelete`が失敗し、前者は`workingTree`で未commit・未追跡、後者はignoredの`.agent-skill-chain/local/`を保持の理由として挙げ、`commands`は空だった（意図どおり）。マージ先`main`は`origin/main`と一致でfast-forward不要。成功する場合は合成のrepo（`test/test_post_merge_check.mjs`）で確かめ、出力の`commands`を実際に実行してworktreeの削除・`main`の同期・branchの削除ができることも確かめた。

## K3の実装

K3は棚卸しの表のとおり`docs/evidence/shared-harness`のscript [`baseline-pin.mjs`](../shared-harness/baseline-pin.mjs)で実装した（評価・調査の仕組みの一部で、利用者のASCの判定ではないので配布CLIに入れない。開発運用の判定なので、試験は`npm test`とCIで走る`test/test_baseline_pin.mjs`に置いた）。使い方と照合の項目は[shared-harnessのREADME「評価・調査の基点の固定」](../shared-harness/README.md#評価調査の基点の固定2003のk3)が正本である。GitHubはK1の読取り専用の`gh`の層（GETだけ）と`gh release download`（標準出力へ）で読み、diskにもGitHubにも書かない（assetの取得はGitHubの`download_count`を増やす）。関連Issue・PRの指定（`--issue`・`--pr`）が1件も無ければ引数の誤りにする（空の対象を成功にしない）。上の表の「`npm pack`のsha256」は、利用者が実際に取得する最新releaseのtarballのsha256に変えた（`npm pack`の出力は配布版と同じbyteになる保証が無く、Phase 0の記録が固定していたのもreleaseの版だった）。tarballはSHA256SUMSの行・GitHubが示すassetのdigest・byte数と照合し、`source-commit.txt`とtarballの`package.json`の`version`もtagと照合する。

置き換えた手順：[評価記録の一覧のREADME](../README.md)の「記録には対象のcommitとrelease、Hostの版…を書く」に、関連Issue・PRの状態を加え、このscriptの終了code 0の表で、対象のcommitとrelease・Hostの版・関連Issue・PRの状態を載せる（手で集めない）と書いた。#1957・#1963・#1964・#1969・#1973・#1979の各Phase 0の記録の冒頭（main完全SHAと`origin/main`の一致、最新releaseとtagのcommit、Claude Code・Codex・Nodeの版、`gh issue view`の状態）が、これで集める対象である。`skills/`と配布物は変えていない（毎回読む部分の増加0 byte）。

実repoでの実行（2026-12-02 12時台（JST）、main `5385e0a30`、`--host claude --host codex --issue 2003,1964,1969,1973 --pr 2020`）：終了値0、失敗0件、`gh`のAPI呼出し8回とassetの取得3回。main `5385e0a30533cf02738d75b694093902c96b9440`はGitHubの`main`と一致、最新release `v0.5.223`のtagのcommitも同じ、tarball `agent-skill-chain-0.5.223.tgz`（375,325 byte）のsha256 `8dc00f0f4b22d35e68acf2644b529deda20fe3db8470162d0af112af2285c132`はSHA256SUMS・GitHubのdigestと一致、Claude Code 2.1.323・Codex 0.171.0・Node v20.12.2・Git 2.50.1。壁時計で約15〜18秒（大半はassetの取得。他セッションの負荷が高いmacOS）。存在しない`--issue 999999`とPRの`--issue 2020`では、それぞれ`Not Found (HTTP 404)`と「is a pull request」で失敗した（終了値2）。独立レビューの是正（tagのcommitを`commits/refs/tags/<tag>`で引く等）の後、main `f524c1e4d`の時点で同じ引数で再実行し、終了値0・失敗0件だった。引数の無い実行は終了値1。手で集めていたときのtoken・時間・誤りの件数は測っていない（未測定）。

## 毎回読む部分の増加（完了の基準1）

`skills/asc/SKILL.md`は34981 byteから35459 byteへ、478 byte増えた（「進め方の原則」の1に足した2文）。`ASC-DOGFOOD-EVALUATION-RECORD-001`の上限は、この変更について**500 byte**と決めた。理由：#2003の完了の基準1が求める3つの要素（観測できる判定は機械で決める、推論は機械で決められない部分に使う、失敗・設定欠落・空を成功とみなさない）を1〜2文で書く最小の長さで、例示（状態・依存・版・HEAD・CI結果・定型の照合）と推論を使う部分の例示を除くと要素の境界が読み手に伝わらないため。詳細（既存の判定を先に使う、意味的な判断と許可の条件を置き換え・弱めない、無いときの扱い）は条件付きで読む`references/implementation.md`の節「機械で決める判定」に置いた。`skills/asc/SKILL.md`全体の上限を検査するtestは無く、その上限の値はK5としてownerの判断に回す。

## 件数の再現

上の「集めたもの」の件数は、commit `26c8cd67e60ae591dd7068491cd283de705cd0f3`で`collect.mjs`を実行した値である（その後のcommitはこの`README.md`だけを変え、`README.md`は集める対象でないので値は変わらない）（CLIのsubcommand 26、npm scripts 9、CIのjob 7、test file 79、hookの拒否の規則5、文の候補692）。文の候補の数は、対象の文書が変わると変わる（このPRで足した文も含む）。

## 限界

- 判定の文は語の一致で拾った候補であり、語を含まない判定の見落としがあり得る。分類は推論で行い、独立レビューで確かめた範囲に限る。
- hookはこのrepositoryの開発者の環境（gitignore）だけにあり、`collect.mjs`は`--hook`で指定したときだけ読む。
- 効果（token・時間・誤りの件数）は測っていない。
