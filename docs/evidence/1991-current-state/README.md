<!-- evidence-summary: 評価記録ではない。#1991の0 USD現状整理（addyosmani/agent-skillsの対象commit・license固定、前回調査との差分、26 SkillとASCの照合表、不足の候補一覧、候補と既存の決裁の照合、不採用・現行維持とした16件の再検討）。採否・評価・試作・製品変更なし -->
# #1991 現状整理：外部26 SkillとASCの照合（0 USD）

#1987の判断確定前にIssueが許す範囲だけを行った資料整理。範囲の確認：[#1987のコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1987#issuecomment-7397709286)の「#1991」節（外部repoの対象commit・licenseの固定と、26 SkillとASCの照合表）。有料評価・試作・製品変更・採否判断・既存Issue本文の変更はしていない。

## 結論

- 外部の対象版を`57d90c8b288b6d87787e6451f24af6e095ef4488`、licenseをMIT（`LICENSE`のsha256 `6f202f8b…c9fd7`）に固定した。26 Skillの構成はIssue記載の表と同一で、追加・削除はない。
- ASCの`a8a978bde488af2f1870871312842603182425fb`と照合し、被覆はpresent 7件、partial 19件、missing 0件と分類した（独立レビューで、仕様書雛形などの見落としを指摘され、初回のmissing 1件を訂正した）。静的な本文照合であり、実行・効果は未測定。
- 不足の候補21件を列挙した（採否は未決定）。

## 固定した対象

| 項目 | 値 |
| --- | --- |
| 外部repo | `addyosmani/agent-skills`、取得時（2026-12-04）のmain先頭 |
| 対象commit | `57d90c8b288b6d87787e6451f24af6e095ef4488`（committer date 2026-12-02T21:46:18-08:00、`chore(release): bump plugin manifests to 0.6.19`） |
| tree | `d9b36ad1856d20ce20eda8dbb880e0d21da0522d`（290 file） |
| license | MIT。`LICENSE`のsha256 `6f202f8bd568cd730dbb2b0d1f8e243bc74c2fa1f64dbce9b2c7ea08bd5c9fd7`、`Copyright (c) 2025 Addy Osmani`。repository直下のLICENSEだけで、各Skillの個別license表記は見つからなかった（語句検索） |
| 取得物のdigest | `git archive --format=tar`のsha256 `4d890ee0e96c72cfe406fd27558e850d3f067a03c3b5ffde23c537021f31f281`（Apple Git 2.50.1。git版で変わり得るため照合はtreeを正とする）、`git ls-tree -r`出力のsha256 `60dae565d499e251d108d9688b7a74352fbfd66bf00d3586bcca880d73a6e3f4` |
| ASC側 | `a8a978bde488af2f1870871312842603182425fb`（main） |
| 26 SkillのSKILL.md digest・前回調査の差分の値など | [source-pin.json](source-pin.json) |

取得方法：`git clone`を新規の空directoryへ行い、対象commitをcheckoutした（読取りのみ）。取得物は信頼しないデータとして扱い、内容を実行していない（hooks・`scripts/`・`*.sh`・`*.mjs`の実行なし）。外部本文はこのrepositoryへ複製していない（digestと要約のみ）。

## 前回調査との差分

| 前回 | commit | 対象版との差 |
| --- | --- | --- |
| #1991起票時（Issue本文、2026-12-01） | `e997ac5b9a74eab332d5e9793bb38a38c8cfdd74`（committer date 2026-11-23） | 52 commit、50 file（+1,249/−81）。**Skillの追加・削除なし（26のまま）**。`skills/`内は13 file（+366/−9）。主な変更：`references/shared/agent-first-clis.md`が4 Skill（code-review-and-quality、context-engineering、debugging-and-error-recovery、git-workflow-and-versioning）へ追加（repository直下の`references/agent-first-clis.md`と同内容の85行）、documentation-and-adrsのdrift検出にshallow clone対策、git-workflow-and-versioningのworktree例の修正、shipping-and-launchのエラーhandler例、source-driven-developmentの文言変更、performance-optimizationのdescription、browser-testing-with-devtoolsの1行。評価では`evals/`に性能のSkill発火ケースを追加、`hooks/sdd-cache-*`、`scripts/`（lint・run-evals）の変更 |
| #1671/#1740の比較（[source-hashes.json](../1671-agent-skills-comparison/source-hashes.json)） | `39b723ceebf81474d0557c1fecd01eddab585563`（2026-11-13） | 109 commit。**Skillが25→26（accessibility-engineeringの追加）**、`skills/`で44 file（+3,730/−74）、`references/shared/`の共有referenceが複数のSkillへ追加。当時の4 Skillのうち`code-simplification`と`constraint-driven-development`のSKILL.mdはsha256が同一、`browser-testing-with-devtools`と`source-driven-development`のSKILL.mdと`constraint-driven-development/references/floor-guard.md`は変化 |

差分の件数（commit数・shortstat）は、取得したcloneで`git rev-list --count`・`git diff --shortstat`を実行した出力で、再実行用のコマンドと値を[source-pin.json](source-pin.json)の`previousSurveys`に記録した。差分は構造的な変更の列挙で、各変更がASCに意味を持つかは評価していない。#1671の比較結果（裁定後98点満点の初回の採点1/採点2：ASC 83/85、agent-skills 78/79、併用90/90、回答のみの評価。是正1回目の値は#1671のEvidenceを参照）は外部版が古い（`39b723ce`）。26本のうち#1671が対象としたのは4本で、残りの22本は対照評価されていない。

## 成果物

- [mapping.md](mapping.md)：26 SkillとASC実在ファイルの照合表（概念的類似・実ファイル対応・仕様書雛形を区別）、被覆の集計、Anthropic 5 repoの扱い。
- [gaps.md](gaps.md)：不足の候補一覧（採否未決定）。
- [source-pin.json](source-pin.json)：対象版・license・digest・26 SkillのSKILL.md digest。
- [decision-check.md](decision-check.md)：G01〜G21と既存の決裁の照合（#1987後、0 USD）。既決7・既存Issue3・残る候補11、関門1に記録のある候補はG02・G06の2件。
- [reconsider.md](reconsider.md)：不採用・現行維持とした16件（既決7・関門1不通過9）を、ownerの命題（速い・高品質・場面に見合うtoken・止まらない・伴走）と#2056の場面で届ける前提で再検討（0 USD、Fable＋Codexと協議）。採る4・条件付き5・維持7、本文案と置き場所・量・#2056への届け方の提案。

## 限界・未実施

- 静的な本文照合のみ。ASCの配布版・Host実行・隔離利用者projectでの確認、外部Skillの実行、モデルを使う評価は未実施。
- 外部の補助資産（references・scripts・hooks・evals fixtures）は存在と差分の確認にとどまり、内容の精読は未実施。
- 外部Skillの本文の読み込みは節見出しとdescription中心で、全文の逐語照合ではない。
- 初回の照合で`v05/templates/specs/details/`などを漏らし、独立レビューで是正した。その後の再確認も語句検索と通読の範囲で、全fileの全行は読んでいない。「未検出」は不足の断定ではない。
- Anthropic公式5 repoは取得・照合していない（Issueコメントの固定版を入力として記録しただけ）。
- 既存Issue・PR・決裁・Evidenceの照合は名前の一致による。各結論・再開条件は再確認していない（#1987後の照合は[decision-check.md](decision-check.md)を参照）。
- 被覆の分類は筆者の判断で、独立レビューと#1987後の再確認の対象。
- このdirectoryは開発時の資料で配布対象に含めない。
