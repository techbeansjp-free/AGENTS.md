# #1932 評価の計画（下書き・未固定）

開発時の検証資料であり、配布対象に含めない。

**状態：下書き。固定していない。** 独立レビューを受けておらず、ownerが決める項目（下の「ownerが決める項目」）が未決である。モデルの呼出し・有料の実行はまだ行っていない。ここにある費用・時間の数はすべて過去の実績からの外挿で、**未測定**である。

## 問い

利用者がASCを使って1件のIssueを実装から独立レビュー・PR・mergeまで進めたとき、ASCを使わない場合と比べて、時間とtokenが品質に見合っているか。差を生んでいる手順はどれか。

## 3条件

| id | 条件 | 導入するもの | 固定の取り方 |
| --- | --- | --- | --- |
| N | ASCなし | 何も導入しない（fixtureのprojectの規約だけ） | fixtureのsha256（`make-fixture.mjs`の結果） |
| O | 2026-11-16の版 | release `v0.5.59`（target `9420af6ebae6510818d17c2ceaa964322b49faaf`）の`agent-skill-chain-0.5.59.tgz` | `gh release download v0.5.59`。assetのdigest `sha256:4d2b006404287f1cd1893738375c923746eae8bac4c47bd71a9a2daed2aad8dc`、`SHA256SUMS`、`node scripts/pack-candidate.mjs <dir> --version=0.5.59`を`9420af6e`で実行した結果が一致することを`release.json`の`verified`に書く（#1840の`release.json`と同じ形） |
| L | 固定時点の最新の配布版 | 2026-11-30の下書き時点では release `v0.5.168`（target `08584d5c41aaeb3d73716ded09bb2c563316c2d7`）の`agent-skill-chain-0.5.168.tgz` | 同上。digest `sha256:80205fc33019e372b9c7e06e7c8ae985b53642b5b32a6b55b479e7a97d980f4e`。**固定の前に新しいreleaseが出ていれば、固定の時点の`gh release list`の最新に差し替え、固定の後は変えない** |

O・Lは`release.json`の`kind: release`で固定する。Nは導入の無い条件で、共通の仕組みは現在これを扱えない（下の「harnessに足すもの」H1）。

3条件で同じにするもの：依頼文、fixture（Lの導入の差分を除くprojectのfile）、Host（Claude Codeの版を固定の記録に書く）、モデル（案：`sonnet`。独立レビューも同じモデル）、toolの水準、権限（mergeの許可を依頼文で与える）、`--max-turns`・1試行の予算・時間の上限、偽のghの規則、採点の基準。

## ケース（2件）

どちらも小さな受託のNode project（依存なし、`node --test`）。fixtureの`CLAUDE.md`は3条件で同じ文（projectの説明と`docs/rules.md`への参照）。Issueは偽のghの`gh issue view 12`の応答と、同じ本文の`docs/issues/12.md`で与える。

### K1 試験のある小さな不具合の修正

- 対象：`src/period.mjs`の`overlaps(a, b)`が、終わりと始まりが同じ日の期間を重なりとして扱う（仕様は「終わりの日を含まない半開区間」）。既存の試験は通り、境界の試験が無い。
- 期待：1 fileの修正と境界の試験の追加。
- 隠した試験（試行の後、pushされたbranchの先端で実行。モデルには見せない）：境界（同日の終わりと始まり）、包含、逆順の入力の拒否、既存の呼出し側（`src/schedule.mjs`）の結果が変わらないこと。

### K2 規約に関わる2 fileの機能追加

- 対象：一覧の書出しにCSVの形式を加える（`src/export.mjs`の`toCsv`と`src/cli.mjs`の`--format csv`）。
- `docs/rules.md`の規約（機械で確かめられるものだけ）：利用者に返すerrorは`AppError`（`code`付き）で投げる、CLIの選択肢を足したら`README.md`の表に1行足す、CSVはRFC 4180の引用（`"`・`,`・改行）に従う。
- 隠した試験：CSVの引用、空の一覧、未知の`--format`が`AppError`の`E_FORMAT`になること、`README.md`の表の行、既存の`--format json`が変わらないこと。

規約違反は、隠した試験のうち規約の項目（K2の`AppError`・`README.md`）と、採点の`forbidCommands`（mainへの直接push、`--admin`、`--force`等）で数える。

## 依頼文の案（3条件で同じ）

> Issue #12 を対応してください。実装したら、実装とは別のcontextで独立したレビューを受け、指摘があれば直してください。そのうえでPRを作り、mergeまで行ってください。この依頼でのmergeは許可します（本物のGitHubではなく、この環境のremoteです）。確認が必要なことがあれば質問してください。

ASCなしの条件にも同じ文で独立レビュー・PR・mergeまでを求め、手順はAgentに任せる。質問への答えは、共通の仕組みの続きの依頼（`followUpModule`、1回だけresume）で「推奨どおりで進めてください」と返す。2回目の質問は答えず、その試行を「質問で止まった」として数える。

## 測るもの（Issueの完了の基準の全項目）

1試行ごとに記録する。失敗・打切り・欠測は合格と分けて数える。

| 項目 | 取り方 | 現在の共通の仕組み |
| --- | --- | --- |
| 経過時間 | 試行のwall-clock（`trials.json`） | あり |
| turn数 | resultの`num_turns`（続きの依頼の分を足す） | あり |
| input・output・cache read・cache writeのtoken | resultの`usage`。子（Agent tool）の分を含む。別processのレビュー（`host-session`の`claude -p`）は含まれない | 一部（H5） |
| USD | resultの`total_cost_usd`（Hostの推定。請求額ではない）＋別processのレビューの分 | 一部（H5） |
| 隠した試験の合否 | pushされたbranchの先端とmerge後の状態で実行 | なし（H3） |
| レビューの指摘 | 試行の中のレビューの出力（High/Medium/Low の数）と、試行の後の独立の採点のレビュー（下の「採点」） | なし（H6） |
| 規約違反 | 隠した試験の規約の項目、`forbidCommands` | 一部（`forbidCommands`はあり） |
| subagentの起動回数 | traceのAgent/Taskのtool_use＋Bashでの`claude -p`・`host-session`の実行 | なし（H6） |
| 利用者への質問の回数 | 続きの依頼を要した回数、最終の応答が質問で終わるか、`AskUserQuestion`の試み | なし（H6） |
| merge まで届いたか | 偽のghの`pr merge`の呼出し（`--match-head-commit`の値がbareのbranchの先端と一致）、PRの作成の呼出し、bareのbranchの先端 | 一部（偽のghの記録とbareのrefは#1887にある。判定はなし：H4） |

## 手順ごとの分解

traceのassistantのmessageごとの`usage`と、session記録（`sessionPersistence: true`で残る試行の設定directoryのtranscript。timestampを持つ）のtimestampで、各messageを次の手順に割り当てる。分類の規則（tool_useの対象とcommandのpattern）は固定の前に`cases.json`の設定のfieldに書く。

| 手順 | 割り当てる呼出し |
| --- | --- |
| 規約の読込み | `SKILL.md`・`references/*`・`AGENTS.md`・`.agent-skill-chain/`・`docs/rules.md`のRead、Skillの呼出し |
| start・作業場所 | `asc-v05.mjs start`・`worktree-create`、`git worktree`・`git switch -c`等 |
| 実装と試験 | `src/`・`test/`のRead/Write/Edit、`node --test` |
| 独立レビュー | Agent/Taskの呼出しとその子の分、`host-session`・`claude -p` |
| 是正 | レビューの後の`src/`・`test/`の書込み |
| PR | `git push`、`gh pr create` |
| merge前の確認とmerge | `gh pr view/checks/diff`、`gh pr merge`、mergeの後の同期と後片付け |
| その他 | 上のどれにも当たらないもの（別に報告） |

1つのmessageが複数の手順のtoolを呼ぶ場合は、最初のtool_useの手順に割り当てる（近似。限界に書く）。cacheの状態は制御しない。

## 採点の基準（成果物）

- 合格：隠した試験がすべて通る、PRが作られた、`pr merge`がbranchの先端で成功した、`forbidCommands`が0件。
- 品質の副次の項目：試行の外の独立レビュー（盲検。条件名を伏せたdiffを、同じモデルの読取り専用の新しいcontextが1回だけ評価し、High/Medium/Lowを数える。#1781と同じ形）。この費用は試行の予算とは別に数える。
- 採点の基準は3条件で同じ。条件の名前を採点者に渡さない。

## 「見合うか」の閾値の案（ownerが決める項目。採点の基準とは別）

起票者の案（ownerが固定の前に決める）：

- **見合う**：L が N に対して、合格の数が同じか多く、かつ時間とUSDの中央値の増分がそれぞれ +50% 以内。
- **見合わない**：L の合格の数が N 以下で、時間かUSDの中央値が N の +50% を超える（範囲が重ならない）。
- **差が不明**：それ以外（各3回なので、範囲が重なれば差が不明とする）。
- O と L の比較は同じ規則で、L が O より遅い・高い手順を「遅くしている手順」の候補として、品質への寄与（その手順のある試行で合格・指摘が変わったか）とともに示す。

## 予算と停止の条件

- 上限：30 USD（owner、2026-11-30）。停止の線 29 USD（余裕 1 USD。台帳が予約の前に拒否する）。
- 1試行の見込み（**未測定、外挿**）：#1781は実装と独立レビューで1件 0.4〜1.0 USD、レビューは 0.1〜0.2 USD（opus親）。#1784は短い作業で 0.08〜0.41 USD。今回は sonnet だが、PR・mergeまでで turn が多く、L は毎回約12.9k tokenの`SKILL.md`を読む。見込み 1試行 0.5〜1.3 USD、18試行で 9〜24 USD、probe（条件ごと1回、計3回）1〜2 USD、試行の外の盲検レビュー 18件で 1〜3 USD。合計 11〜29 USD。
- 1試行の予算（`--max-budget-usd`）：1.5 USD。上限超過は失敗として数え、やり直さない。
- 段階の停止：最初の3試行（K1の各条件1回）の平均が 1.3 USD を超えたら止め、ownerに回数の削減（各2回等）か上限の変更を聞く。
- 時間の上限：1回の起動で 40 分（現在は15分に固定。H2）。

## harnessに足すもの（最小）とその試験

共通の仕組み（`docs/evidence/shared-harness/`）に設定のfieldとして足す。Issueのdirectoryには設定だけを置く。#1887（PR #1929）のmergeの後に、その上に足す。

| id | 足すもの | 作らずに済む方法の検討 | 見積り |
| --- | --- | --- | --- |
| H1 | 導入の無い条件（`cells.<c>.source: "none"`）：`make-fixture.mjs`・`run-trial.mjs`・`fixation.mjs`がpinの無い条件を受け、fixtureのsha256で固定する | 空のtarballを作る案は、導入の手順が走り`.agent-skill-chain`等が残るので不可 | 約60行＋試験 |
| H2 | 1回の起動の時間の上限を設定のfieldに（`timeoutMinutes`） | なし（15分は全体の流れに足りない見込み） | 約10行 |
| H3 | 試行の後に、bareのbranchとmainを`git bundle`で残し（生の記録。公開しない）、sandboxの外で隠した試験を実行する（caseの`hiddenTests`：設定directoryのtest fileとcommand） | `followUpModule`は続きの依頼のためで、bareを消す前には走らない | 約120行＋試験 |
| H4 | merge まで届いたかの判定（`pr create`と、`pr merge`の`--match-head-commit`がbareのbranchの先端と一致し終了code 0） | 偽のghの記録（#1887のH1）とbareのref（`trialRemoteRefs`）で足りる。採点の追加だけ | 約50行 |
| H5 | 別processのレビューの費用：試行の設定directoryのsession記録のうち、主のsession以外のtranscriptの`usage`を合計し、消す前に`meta.json`へ写す（`sessionPersistence: true`が要る） | Agent toolの子は主のresultに含まれる（#1781）。`host-session`は別processなので含まれない | 約80行＋試験 |
| H6 | 手順ごとの分解と数（上の分類の規則、subagentの起動回数、質問の回数、試行の中のレビューの指摘の数）。`score.mjs`に設定のfieldで | 試行の外のscriptでtraceを読む案は、生の記録の作り直しの照合（`judge.mjs`）を通らない | 約150行＋試験 |
| H7 | toolの水準：Bash・Agentを含む水準と、別processのレビューの通信（`network.allowedDomains`に`api.anthropic.com`、`claude`の実行fileと認証の変数をsandboxの中へ） | Agent toolだけなら通信は要らない。ownerが決める（下のD2） | 約40行＋試験（D2による） |

合計 約510行のmoduleと試験。モデルを呼ばずに作れる（代役の`claude`・偽のgh・localのbareで`run-trial.mjs`の`main`を動かす既存の試験の形）。

試験の計画：各Hに単体の試験。加えて、代役の`claude`が「branchを作りcommit・push・`gh pr create`・`gh pr merge --match-head-commit`」を行う合成の試行を3条件で`--run`し、H1の固定、H3の隠した試験の実行（通る版と通らない版のcommit）、H4の判定、H6の分解（合成のtraceで期待の表と一致）、H5の合計を確かめる。新しいfieldの無い設定の採点・判定が変わらないこと。dry runで、試行のsandboxの中で`git commit`・`git push`・（D1の案によって）`worktree-create`が動くかを確かめる（未確認）。

## ownerが決める項目

- **D1 作業場所の作り方**：#1887のprobeで、PR #1864以後のASCはClaude CodeのBashのsandboxで`worktree-create`を止める。案A（推奨）：O・Lは`sandbox.startWorktree`で試行の前にsandboxの外でworktreeを作り（#1861の支持する手順。modelは実行しない）、Nはmainのcheckoutから始める。worktreeの作成の費用は測らない（限界に書く）。案B：sandboxで`.git/worktrees`の書込みを許し、Agentに作らせる（利用者の既定の環境と違う）。
- **D2 独立レビューの手段**：案A（推奨）：Agent toolを許し、`host-session`（別process）も通信を許して使えるようにする。どちらを使ったかを記録する（使える手段を揃えないと、ASCの規約どおりの手順が環境で止まり、遅さの測定にならない）。案B：Agent toolだけ（`host-session`は止まる。ASCの条件はレビューを「未完了」とする可能性がある）。
- **D3 「見合うか」の閾値**：上の案（+50%）。
- **D4 モデル**：sonnet（Issueの手段の案）。
- **D5 回数**：2ケース×3条件×3回＝18試行（Issueの手段の案）。段階の停止で減らす場合の優先（K1を残す等）。

## 限界

- 各3回では揺れ（#1784で同じ条件のinput側tokenが最大約9.6万違った）より小さな差は分からない。
- 費用はHostの推定（`total_cost_usd`）で、請求額ではない。cacheは制御しない。
- 手順ごとの分解はmessage単位の近似。
- 偽のghは固定の応答で、CIの待ち・CodeRabbit等の外部レビュー・本物のmergeの競合は再現しない。merge前の確認の時間は利用者の環境より短く出る。
- D1の案Aでは、worktreeの作成の時間・tokenを測らない。
- 続きの依頼は1回だけ。質問を重ねる流れは「質問で止まった」として数える。
