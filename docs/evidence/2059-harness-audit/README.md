<!-- evidence-summary: 公式の /claude-api harness-audit を現行ASCに読取り専用で1回実行し、7件の指摘を分類した。条件付きで有用（配布CLIの3点が候補）。提案diffは適用していない -->
# 公式 `/claude-api harness-audit` を現行ASCで試す（#2059）

## 結論

- 判定：**条件付きで有用**。
  - 配布されるCLI（`src/`）について、候補が3件あった。Claude経路の拒否応答の扱い、compaction後の案内、レビューで使ったeffortの記録である。
  - ASC固有の責務（Skillの契約、作業場所、独立レビューの要否、権限、PR）は監査の対象外だった。公式の監査はClaude APIのharness（loop・上限・委譲・context・リクエスト設定）を見る。ASCの品質・権限の保証が十分かは判定しない。
  - 指摘の中に前提の誤りが1件あった（改名の既定モデル）。指摘の外の前提の記述にも、worktreeではgit履歴を読めないとする不正確な記述がある（実際に読めなかったのはBashを無効にしたため）。また、提案diffは、reviewerのeffortの上限を`high`とした決定（#814）と食い違う値を許す。採用する場合は、指摘ごとに照合が必要である。
- 監査の費用：3分30秒、表示上の金額は2.37USD（API定価での換算。実行はsubscriptionの範囲で、API課金ではない）。
- 提案diffは適用していない。製品コード・契約・他Issueは変更していない。

## 実行の条件

| 項目 | 値 |
| --- | --- |
| 対象 | `main` `e6d539548c757025fd532ef7a17543b1ae1a3bc6`（2026-12-04T22:21:46+09:00のcommit）を基にした専用worktree。branch `test/2059-harness-audit` |
| Claude Code | `2.1.336 (Claude Code)`。ownerの承認（#2059のcomment）で2.1.323から更新した |
| モデル | `claude-opus-5-5`（`--model`で明示）。effortは指定していない（CLIの既定。値は結果JSONに出ないため不明） |
| 日時 | 2026-12-04T22:31:55+09:00 〜 22:35:32+09:00 |
| 権限 | `--permission-mode default`、`--allowedTools Read,Glob,Grep`、`--disallowedTools Edit,Write,NotebookEdit,Bash`。bypass・自動承認は使っていない |
| 課金 | Claude Codeのsubscription（ownerの契約の範囲内） |
| 範囲 | worktree全体（監査側が自分で決めた。依頼では範囲を指定していない） |
| 外部送信 | Anthropicのモデル呼出しのみ。web検索・web取得は0回 |

実行したコマンド（worktreeで実行）：

```sh
claude -p "/claude-api harness-audit" --model claude-opus-5-5 --permission-mode default \
  --allowedTools Read,Glob,Grep --disallowedTools Edit,Write,NotebookEdit,Bash \
  --output-format json < /dev/null
```

- `-p`でslash commandがそのまま動いた。bundled skillの別の呼び方は不要だった。
- 実行前後の`git status --porcelain`はどちらも空で、差分はない。
- 監査の中でBashを1回呼ぼうとし、Hostが「Bashはこのsessionで無効」と返した。結果JSONの`permission_denials`は空である（ツールが存在しない扱いのため）。
- 読んだfile：worktree内の`src/host-session.mjs`・`src/edit-context.mjs`・`src/project-assets.mjs`（一部）・`scripts/run-claude-delivery.mjs`と、Grepの検索結果。worktree外では、Claude Codeが展開したbundled skill自身の資料（`harness-audit.md`・`model-migration.md`）だけを読んだ。
- 監査は秘密・認証・Agentの設定file・MCPの設定を除外したと書いている。評価の生のtranscriptはpathを報告しただけで読んでいない（出力にそう書かれ、tool呼出しの記録でも確認した）。

### token・時間

| 項目 | 値 |
| --- | --- |
| 所要時間 | 209.7秒（`duration_ms`）。API待ち203.0秒 |
| ターン数 | 22（tool呼出し21：Read 7、Grep 12、Glob 1、Bash 1（拒否）） |
| input | 28 |
| cache作成 | 194,476（1時間cache） |
| cache読込み | 2,038,589 |
| output | 20,393（うちthinking 11,472） |
| 表示金額 | 2.3715 USD（`costBasis: list`。API定価での換算） |
| サブエージェント | 0 |

この表は監査自体の費用である。提案を採用した後のASC利用者の費用は測っていない。

## 指摘の分類

監査の件数は、H1 0件、H2 1件、H3 2件、H4 3件、追加の提案1件の計7件だった。生の出力は[付録](audit-output.md)にある。

「配布」はASC利用者に届くfileか（`package.json`の`files`による）。`scripts/`は配布されない開発者用の評価資産である。

| ID | 指摘・diff参照 | 実コード・契約の根拠 | 判定 | 期待効果（仮説） | リスク・既存Issue | 次の対応 |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | [High] H3 独立レビューでeffortを指定していない。`src/host-session.mjs:192`（配布） | `claudeReviewArguments`は`--model`だけを渡す。Opus 5.5のAPI既定が`medium`であることはbundled skillの`model-migration.md`に書かれている。Claude Code CLIの既定effortがAPIの既定と同じかは確かめていない。`skills/subagent-model-selection/SKILL.md:31`は、利用者・プロジェクト契約が求める場合か選択が結果に影響した場合に、選んだモデル・推論設定の記録を求め、指定値と実際に使われた値を区別するとしている（このSkillはサブエージェントへの委譲向けで、`host-session`の独立レビューに当てはめるのは本記録の解釈） | 記録：有用候補。effortの固定：未判定 | 使ったeffortと解決後のモデルIDを`status.json`に残すと、レビューの品質・費用の比較が再現できる | 提案diffは`xhigh`・`max`も許す。#814（closed）はreviewerのeffortの上限を`high`とした。採用時はこの決定との照合が要る | 後続検証の提案：effortと解決後モデルの記録だけを先に入れる。effortの既定値の変更は測定の後 |
| A2 | [Low] H3 レビュー全体の時間制限900000ms。`src/host-session.mjs:22`（配布） | 時間切れは`timeout`として記録され、`--timeout-ms`で変えられる（`host-session.md`に既定15分と記載） | 未判定 | 測定なしでは効果を言えない | 時間切れで困った記録は見つけていない | 現状維持。既存のレビュー記録に所要時間がある場合に分布を確かめる |
| A3 | [Low] H4 改名のためにモデルを切り替えて再開し、cacheが使われない。`src/host-session.mjs:268`・`:468`（配布） | 改名の既定は本体と同じモデル（`options.renameModel??model`）。監査は「改名の既定は`--rename-model haiku`」としたが誤り。haikuは`host-session.md`の例と利用の記録（`docs/evidence/1784-skill-diet/runs.json`）に現れる指定である。指定した場合にcacheが使われないこと自体は起こりうる | 一部誤指摘。cacheの点は未判定 | 改名1回あたりの入力tokenを減らせる可能性 | 既存の命名の仕組み（#1644）。`--ephemeral`なら改名しない | 改名呼出しは`--output-format json`を付けないため、usageが残らない。改名分のtokenを測る方法から決める |
| A4 | [Low] H4 Claude経路で拒否応答をレビュー結果として受け入れうる。`src/host-session.mjs:463`（配布） | `claude`経路は`session_id`の一致・`is_error`・`type`・`result`が空でないことを見て、`stop_reason`は見ない。`claude-subagent`経路は`stop_reason!=='end_turn'`を失敗にする（`:373`）。今回の結果JSONにも`stop_reason`があった。拒否のときCLIが何を返すかは確かめていない | 有用候補 | 拒否文を`completed`のレビュー結果として扱う誤りを防ぐ。変更は小さい | 独立レビューの保証の強化で、弱めない | 後続検証の提案：拒否時のCLIの`stop_reason`を確かめ、`end_turn`以外を失敗にする |
| A5 | [Low] H4 compactionの後にASCの案内が再び出ない。`src/edit-context.mjs:79`・`:110`（配布） | 案内はsession（とsubagent）ごとに一度だけ出し、markerを一時directoryに残す。再提示の処理は無い（compactionでsession_idが変わらないことは監査の前提で、確かめていない）。compaction後の現在地の差込みは`resume-context`（#1755）が担う。これは利用者が任意でSessionStart hookに登録する仕組みで、案内の本文は対象外。監査は「SessionStart hookは無い」としたが、既定の構成についての記述である | 有用候補（要検証） | compaction後も、編集時の規約を読んだ状態を保てる | #2067（open。compaction後も委任の範囲を同じく読む）と近い。compactionで`additionalContext`が要約から落ちるかは確かめていない | 後続検証の提案：fixtureでcompaction後の案内の有無を観測し、落ちる場合だけ再提示を検討する。再提示の経路として、compaction直後に動く既存のSessionStartの仕組みも比べる |
| A6 | [Low] H2 「迷ったらサブエージェントと協議する」の促し。`skills/asc/SKILL.md:23`（配布） | 協議は「利用者への質問を最小にする」原則の一部で、モデルの弱さの補いではない。協議の基準と制約（独立レビューの代わりにしない等）も同じ節にある | 適用外 | なし | 文面の調整は`/claude-api prompt-audit`の担当と監査自身が書いている | 現状維持 |
| A7 | [Medium] 追加の提案：無人の評価実行に、壊れた課題・環境を報告する手段が無い。`scripts/run-claude-delivery.mjs:82`（配布しない） | 開発者用の評価runner。条件は`runnerSha256`で固定している（`:80`）。監査自身も、比較可能性が変わるためhunkを付けていない | 適用外（配布物）。開発者側では未判定 | 評価の失敗の原因を分けやすくなる可能性 | 過去のbaselineとの比較が切れる | 現状維持。評価の手順を変えるIssueがあるときにそこで扱う |

### 変えないとされたもの

監査は次を変えないもの（keep list）とした。どれも現行の保証であり、本記録でも変える理由を見つけていない。

- `--restricted`とツールの限定、HEADと差分の再照合、サブエージェント記録の照合。
- 差分が256KiBを超えたら切らずに止める仕組み。
- 変更ごとに1回の独立レビュー、Fableへ自動で切り替えない規則。

### 提案diffについて

- 中身は`--effort`の素通しと、`status.json`への`effort`・`resolvedModels`の記録である（A1）。適用していない。
- 許す値に`xhigh`・`max`を含み、#814の上限と合わない。
- 監査は`test/test_host_session.mjs`を読んでおらず、テストの追加が要ると自分で書いている。

## ASCの責務と監査範囲の差

- 監査が見たのは、ASCがClaudeを起動する4つの経路（独立レビューの`claude -p`と改名、`claude-subagent`、PreToolUseのhook、評価runner）である。Codex経路は他社モデルとして対象外にした。
- ASCの多くは、Host（Claude Code・Codex）の上で動く規約とCLIである。Skillの文面、worktree、権限の段階、独立レビューの要否、Evidenceの扱いは、監査の観点（旧モデル向けのharnessの補い）に入らない。0件の領域が、保証の完全性を意味するわけではない。
- 監査は、モデルを補うための処理と、品質・権限・監査証跡の保証を分けて扱った。keep listに保証を置き、弱める提案は無かった。
- 開発者用の評価資産（`scripts/`）と配布物（`src/`・`skills/`）は、監査の出力では区別されていない。上の表で区別した。

## 取り込む候補

実装はしない。採否はownerの判断とする。

1. A4：Claude経路のレビュー結果で`stop_reason`を確かめる。拒否時のCLIの出力を確かめてから、小さな変更として入れる。
2. A1（記録だけ）：`status.json`に使ったeffortと解決後のモデルIDを残す。effortの値を変えるかは、その記録を使った測定の後に決める。#814との関係を先に整理する。
3. A5：compactionの後に編集時の案内が残るかをfixtureで観測する。#2067の検証と同じfixtureで行える可能性がある。

## 確かめていないこと

- Claude Code CLIの既定effortの値（今回の実行とASCのレビューの両方）。
- 拒否応答のときにCLIの結果JSONが返す`stop_reason`。
- compactionで`additionalContext`の案内がContextから落ちるか。
- `--rename-model haiku`を付けた改名の実際のtoken量。
- 監査の再現性。1回だけの実行で、同じ条件の再実行はしていない。
- 監査はgit履歴を読めず、各部品の由来を「unknown」とした。原因はBashを無効にしたことである。監査は「`.git`がfileなので本体のcheckoutで監査し直す必要がある」と書いたが、worktreeでも`git log`・`git blame`は動くため、この説明は正しくない。
- compactionでsession_idが変わらないこと（A5の前提）。
