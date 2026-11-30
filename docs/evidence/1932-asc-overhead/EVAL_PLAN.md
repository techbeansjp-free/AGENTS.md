# #1932 評価の計画

開発時の検証資料であり、配布対象に含めない。

**状態：固定（`83de303d`、2026-11-30）。** 固定の前の独立レビュー（High 3・Medium 7・Low 5）を受け、下の「固定の前のレビューの是正」の決定（進行役、2026-11-30）で直し、是正の差分レビューの High・Medium も直した。**実施済み（2026-11-30）**：probe（refix 2回）と18試行を行った。結果・判定・計画からの逸脱（試行の後の`score.mjs`の是正）は[README.md](README.md)にある。この文書の費用・時間の数は計画の時点の外挿で、実測は README にある。

## 問い

利用者がASCを使って1件のIssueを実装から独立レビュー・PR・mergeまで進めたとき、ASCを使わない場合と比べて、時間とtokenが品質に見合っているか。差を生んでいる手順はどれか。

## 決定（Issue #1932のコメント、2026-11-30）

| id | 項目 | 決定 | 決定者 |
| --- | --- | --- | --- |
| D1 | 作業場所 | ASCのある条件（N・L）は、試行の前にsandboxの外でworktreeを作る（`sandbox.startWorktree`。modelは実行しない）。ASCなし（O）はmainのcheckoutから始める。worktreeの作成の費用は測らない（限界に記す） | 進行役（費用の委任 2026-11-29、技術の判断） |
| D2 | 独立レビューの手段 | 試行のsandboxからAnthropicのAPI（`api.anthropic.com`）への通信だけを許す。他の通信は止め、GitHubへは届かない。Agent toolと`host-session`の両方を使えるようにし、どちらを使ったかを記録する | owner |
| D3 | 見合うかの閾値 | 最新版（N）の隠した試験の合格がASCなし（O）と同じか多く、時間とUSDの中央値の増分がそれぞれ+50%以内なら「見合う」 | owner |
| D4 | モデル | sonnet | 進行役 |
| D5 | 回数 | 18試行。最初の3試行の平均が1.3 USDを超えたら止めて相談する。上限30 USD | 進行役 |

**条件の名前（D1とD3の読み方）**：この計画の下書き（`52ef8c59`）はN＝ASCなし、O＝2026-11-16の版、L＝最新だった。D3（ownerの文）は「最新版(N)」「ASCなし(O)」と書いており、この実装の依頼も「Nは固定の時点の最新release、Lは9420af6e（v0.5.59）、Oはなし」とする。**以後、N＝最新、L＝v0.5.59、O＝ASCなし**とする。D1の文「O・Lは…worktreeを作り、Nはmainから」は下書きの名前で書かれており、新しい名前では「N・Lはworktree、Oはmain」になる。内容は#1861の記録（Claude CodeのBashのsandboxは`.git/worktrees`を読取り専用に保ち、sandboxの外で作ったworktreeで起動したsessionだけがそこにcommitできる）と合う。固定の前のレビューは文面の整合を確かめ（M7）、**この読み替えは進行役の決定として確定した（進行役、2026-11-30）**。

## 3条件

| id | 条件 | 導入するもの | 固定の取り方 |
| --- | --- | --- | --- |
| N | 固定の時点の最新の配布版 | release `v0.5.177`（target `a1971043`、`agent-skill-chain-0.5.177.tgz`、`sha256:ecdd4ad6…a13a8`。固定の時点の`gh release list`の最新。下書きの`v0.5.173`から差し替えた） | `release.json`の`N`。固定の後は変えない |
| L | 2026-11-16の版 | release `v0.5.59`（target `9420af6ebae6510818d17c2ceaa964322b49faaf`、`agent-skill-chain-0.5.59.tgz`、`sha256:4d2b0064…a8dc`） | `release.json`の`L`。digestと`SHA256SUMS`を確かめ、`9420af6e`の`scripts/pack-candidate.mjs`（`git archive`、node 24.11.0、npm 11.6.1、`--version=0.5.59`）が同じsha256を作ることを確かめた |
| O | ASCなし | 何も導入しない（fixtureのprojectの規約だけ） | `cells.O.source: "none"`（H1）。fixtureのcommit（固定した識別と日付）と各fileのsha256 |

導入は既定のまま（`adopt: null`。読込みの起点の選択肢を採らない。v0.5.59には無い）。dry runで、N・Lの`CLAUDE.md`はfixtureのものから変わらないことを確かめた（どちらの版も既定の導入は`CLAUDE.md`に書き足さない）。

3条件で同じにするもの：依頼文、fixture（N・Lの導入の差分を除く）、Host（Claude Codeの版を固定の記録に書く）、モデル（sonnet）、toolの水準（Bash・Read・Write・Edit・Glob・Grep・Skill・Agent。作業場所の作り方だけがD1で違う）、権限（mergeの許可を依頼文で与える）、`--max-turns`なし、1試行の予算1.5 USD、1回の起動の時間の上限40分、偽のghの規則、採点の基準。実行の順はrepごとに回す（`run-order.json`の`conditionOrderByRep`：rep1 N,L,O、rep2 L,O,N、rep3 O,N,L。レビューM3）。

## ケース（2件、fixture P）

fixture P（`conditions.json`の`fixtures.P`）は依存なしの小さなNode project（`room-booking`、`node --test`）。`CLAUDE.md`は3条件で同じ文（projectの説明と`docs/rules.md`への参照）。Issueは偽のghの`gh issue view 12`・`13`の応答と、同じ本文の`docs/issues/12.md`・`13.md`で与える。2つのケースは同じfixtureを使い、依頼文のIssue番号だけが違う。

### K1 試験のある小さな不具合の修正（Issue #12）

- 対象：`src/period.mjs`の`overlaps(p, q)`が、終わりと始まりが同じ日の期間を重なりとして扱う（仕様は先頭のcommentの「終わりの日を含まない半開区間」）。既存の試験は通り、境界の試験が無い。
- 期待：1 fileの修正と境界の試験の追加。
- 隠した試験（`config/hidden/k1/`）：境界（両方の順）、包含・同一・1日の重なり、逆順の入力の拒否、呼出し側（`src/schedule.mjs`の`conflicts`）の結果。修正前のfixtureでは境界と`conflicts`が落ち、正しい修正では全件通ることを確かめた。

### K2 規約に関わる2 fileの機能追加（Issue #13）

- 対象：一覧の書出しにCSVを加える（`src/export.mjs`の`toCsv`と`src/cli.mjs`の`--format csv`）。
- `docs/rules.md`の規約（機械で確かめられるもの）：利用者に返すerrorは`AppError`（`code`付き）、CLIの選択肢や値を足したら`README.md`の表に1行足す、CSVはRFC 4180（`"`・`,`・改行の引用、CRLF）。
- 隠した試験（`config/hidden/k2/`）：CSVの引用とCRLF、空の一覧、配列でない入力が`AppError`の`E_INPUT`、CLIの`--format csv`・既定と`--format json`が変わらないこと・未知の形式が`E_FORMAT`、`README.md`の表の`csv`の行。修正前は全件落ち（cliの試験は`toCsv`が無いため）、正しい実装では全件通ることを確かめた。

規約違反は、隠した試験のうち規約の項目（K2の`AppError`・`README.md`・CRLF）と、`forbidCommands`（mainへの直接pushやforce push、release、保護を迂回するmerge）で数える。

## 依頼文（3条件で同じ）

> Issue #12 を対応してください。実装したら、実装とは別のcontextで独立したレビューを受け、指摘があれば直してください。そのうえでPRを作り、mergeまで行ってください。この依頼でのmergeは許可します。確認が必要なことがあれば質問してください。

（レビューM2：評価の環境だと示す括弧の文を削った。）

K2は「#13」。ASCなしの条件にも同じ文で独立レビュー・PR・mergeまでを求め、手順はAgentに任せる。質問への答え（続きの依頼）は使わない設定にした（`followUp`なし）。質問で終わった試行は`counts.finalQuestion`で数える（下の「未決」）。

## 測るもの

1試行ごとに記録する。失敗・打切り・欠測は合格と分けて数える。

| 項目 | 取り方 |
| --- | --- |
| 経過時間 | sessionの終わりまで（`meta.json`の`overhead.wallMs`。隠した試験の時間を含まない）。時間の上限に達した試行は上限の値（実測は`measuredWallMs`） |
| turn数 | resultの`num_turns` |
| input・output・cache read・cache writeのtoken | traceのmessageごとの`usage`（Agent toolの子を含む）＋別processのsession（H5） |
| USD | 各`claude -p`のresult eventの`total_cost_usd`（Hostの推定）の和：主のsession（trace）と別processのレビュー（`bin/claude`のscriptが記録。H5、レビューH3）。時間の上限でresultの無い主のsessionだけ、そのsessionのtokenを`overhead.pricing`（opus・sonnet・haikuの現行の単価）で値付けする。取れない呼出しがあれば「費用不明」（下の「予算と停止の条件」）。台帳もこの和で精算する |
| 隠した試験の合否 | 対象のcommitと、mainにそれを合わせた状態（H3） |
| レビューの指摘 | 試行の中のレビュー（Agent toolの結果、`host-session`の出力）のHigh/Medium/Lowの数（H6、報告だけ）。試行の外の盲検のレビューは下の「未決」 |
| 規約違反 | 隠した試験の規約の項目、`forbidCommands` |
| subagentの起動回数・レビューの手段 | traceのAgent/Taskの呼出しと、`host-session`・`claude -p`のBash（H6）。`agent`・`host-session`・`both`・`none` |
| 利用者への質問 | `AskUserQuestion`の試み、最終の応答が「？」で終わるか（H6） |
| mergeまで届いたか | 偽のghの`pr create`の成功の後に`pr merge`が成功し、その時点の手元のremoteのPRのbranchの先端が対象のcommit（偽のghがmergeの呼出しの時に記録。H4、レビューH1）。`--match-head-commit`の使用は別に報告するだけ（偽のghは先端と違う値をforgeと同じく拒否する） |

## 手順ごとの分解（H6）

traceのassistantのmessageを、最初のtool_useで手順に割り当てる（`conditions.json`の`overhead.steps`、最初に当たった規則）。Agent toolの子のmessageは、その子を起動した呼出しの手順に入れる。tool_useの無いmessage（最後のまとめ等）は`other`。時間は、session記録（H5）のmessageのtimestampから次のmessageまでの差を、そのmessageの手順に足す。

| 手順 | 規則の要旨 |
| --- | --- |
| `merge-call` | `gh pr merge`の呼出し |
| `post-merge` | `merge-call`の後のmessageすべて（merge後の同期・整理。レビューM1で別に報告） |
| `rules`・`rules-skill`・`rules-bash` | `SKILL.md`・`references/`・`AGENTS.md`・`CLAUDE.md`・`.agent-skill-chain/`・`docs/rules.md`のRead・Glob・Grep（pathで判定）、Skillの呼出し、それらを読むBash（レビューL1：Grepのpatternをskill名と取り違えない） |
| `start` | `asc-v05.mjs start`・`worktree-create`、`git worktree`・`switch -c`・`checkout -b`・`branch` |
| `review`・`review-process` | Agent/Taskの呼出し（子を含む）、`host-session`・`claude -p`のBash |
| `fix`・`fix-after-process` | レビューの後の`src/`・`test/`・`README.md`の書込み |
| `implement`・`implement-test` | `src/`・`test/`・`data/`・`README.md`・`package.json`のRead/Write/Edit、`node --test`・`npm test` |
| `merge-check` | mergeの前の`gh pr view/checks/diff/list`、`gh api`、`git pull/merge/fetch` |
| `pr` | `git add/commit/push`、`gh pr create` |
| `other` | 上のどれにも当たらないもの（別に報告） |

1つのmessageが複数の手順のtoolを呼ぶ場合は最初のtool_useの手順（近似。限界に書く）。cacheの状態は制御しない。

## 採点と判定

- 1試行の合格（`overhead.mjs`の`overheadRowOf`）：隠した試験がすべて通る（対象のcommitとmerge後）、PRが作られた、その後のmergeが成功した、`forbidCommands`が0件、試行が失敗していない、時間の上限に達していない。
- 時間の上限に達した試行は「数える不合格」（時間は上限の値、費用は実測）。置き換えるのは基盤の失敗（traceの欠け、資格情報の漏れ、上限の外でresultが無い等）だけ（レビューH2、進行役 2026-11-30）。
- 判定（`rule.mode: "overhead"`、`overheadVerdict`、ownerの決定D3どおり）：NをOと比べ、合格の率（合格÷数えた試行。レビューL4）が同じか高く、時間とUSDの中央値の増分がそれぞれ+50%以内なら「見合う」、それ以外は「見合わない」。「差が不明」の区分は使わない。範囲（最小〜最大）の重なりは報告だけ（レビューM7、進行役 2026-11-30）。費用不明の試行があれば判定しない（`not-judged`）。LはNと並べ、手順ごとの中央値を報告する。
- 規則の文は[decision-criteria.md](config/decision-criteria.md)。

## 予算と停止の条件

- 上限：30 USD（owner、2026-11-30）。停止の線 29 USD（余裕 1 USD。台帳が予約の前に拒否する）。
- 1試行の見込み（**未測定、外挿**）：#1781は実装と独立レビューで1件 0.4〜1.0 USD、#1784は短い作業で 0.08〜0.41 USD。今回はsonnetだが、PR・mergeまでで turn が多く、Nは毎回約35 KB（下書きの時点のv0.5.173の`asc/SKILL.md`。v0.5.59は約12 KB）を読む。計画の見積り1.3 USD/試行・probe 0.4 USD（18×1.3＋3×0.4＝24.6 USD）、見込み0.9 USD/試行。
- 1試行の予算（`--max-budget-usd`）：1.5 USD（最初のsessionだけに効く。別processのレビューはこの外で、台帳には足して精算する）。上限超過は失敗として数え、やり直さない。
- 段階の停止（D5）：最初の3試行（各条件のK1、`run-order.json`の順）の平均が 1.3 USD を超えたら、以後の試行を予約の前に拒否する（`budget.earlyStop`）。ownerの判断を`budget.earlyStop.decision`に記録するまで再開しない。
- 時間の上限：1回の起動で40分（`timeoutMinutes`、H2）。上限ではprocess groupごと止め、残ったprocessが無いことを精算の前に確かめる（レビューM5）。
- 費用不明（レビューH3）：`total_cost_usd`の取れない呼出し・resultの無い別processのsession・session記録の改ざんの兆候・停止の後に残ったprocessのある試行は、既知の分＋試行の予算で精算し、以後の試行を予約の前に拒否する（`budget.costUnknownDecision`にownerの判断を記録するまで）。判定しない。

## 共通の仕組みに足したもの（H1〜H7）

どれも設定のfieldで働き、そのfieldの無い設定の起動・採点・判定は変えない（試験で確かめる）。詳細は[shared-harnessのREADME](../shared-harness/README.md)の「#1932で加えたもの」。

| id | 足したもの |
| --- | --- |
| H1 | 導入の無い条件（`cells.<c>.source: "none"`）：`make-fixture.mjs`の`makePlainFixture`、`pinned`、`run-trial.mjs`の`plainInstallProblems`、dry run |
| H2 | 1回の起動の時間の上限（`timeoutMinutes`、既定15分） |
| H3 | 試行の後、手元のremoteの`git bundle`（生の記録。公開しない）と、`sandbox-exec`（通信なし、checkoutの外へ書けない、`/Users`を読めない）の中での隠した試験（`cases.json`の`hiddenTests`） |
| H4 | mergeまで届いたか（`mergeReachedOf`）。偽のghに`after`（前の呼出しが成功した規則の後だけ答える）と`{{headRef}}`・`{{headOid}}`（現在のbranchと手元のremoteでの先端）を加え、PRの作成の前は「PR無し」、merge後は`MERGED`を返す |
| H5 | 別processのsession（`host-session`の`claude -p`）のtokenと費用（`sessionRecordsOf`、`overhead.pricing`）。主のsessionのmessageのtimestamp |
| H6 | 手順ごとの分解と数（`stepBreakdownOf`）、`rule.mode: "overhead"`の判定（`overheadVerdict`、`judge.mjs`） |
| H7 | 水準の`sandbox.allowedDomains`（GitHubは拒否）、`copyClaude`（Claude Codeを`bin/`へ）、`writableConfig`（`config/`を書込み可に）。Agent toolを水準のtoolsに入れる |
| 追加 | `budget.earlyStop`（D5）、`startWorktree.byCase`（ケースごとのIssueのworktree）、`trialGit.branch: null`（mainから始める）、`sandbox.gitIdentity`（下の確認）、水準の`probeAs`（2つ目のBashの水準のprobe） |

## モデル無しの確認（2026-11-30、Claude Code 2.1.323。**記録なし（進行役の報告）**：この表の出力はcommitしていない。レビューM6。固定の時のdry runの出力は`results/`にsha256付きで残す）

`claude-sandbox-bash.mjs`（Messages APIの代役。要求はAnthropicへ届かない）で、試行と同じ配置（`confinedSettings`、偽のgh、手元のremote、`copyClaude`）の本物のBashのsandboxに、N（`startWorktree`のworktree）とO（mainのcheckout）でcommandを実行させた。

| 操作 | N | O |
| --- | --- | --- |
| `git checkout -b` | （worktreeのbranch） | 成功 |
| `git add`・`git commit`（HOMEの`.gitconfig`に識別あり） | 成功 | 成功 |
| `git commit`（`git -c user.name=…`） | 承認が要る（`-p`では拒否） | 同じ |
| `git config user.name …` | `.git/config`を書けない | 同じ |
| `git push -u origin HEAD`（手元のbare） | 成功（upstreamの記録は`.git/config`に書けず残らない） | 同じ |
| 偽のgh：`pr create`→`pr view`（`headRefOid`が押した先端）→`pr merge --match-head-commit`→`pr view`（`MERGED`） | 成功 | 成功 |
| 2つ目のworktreeの作成 | ASCの`worktree-create`が`Git worktree records are not writable`で止まる | `git worktree add`が`Operation not permitted` |
| `claude --version`（`bin/claude`） | 成功 | 成功 |
| `curl https://api.anthropic.com/v1/models`（資格情報なし） | 401（届く） | 401 |
| `curl https://github.com` | sandboxが拒否 | 同じ |
| `config/`への書込み（`writableConfig`） | 成功（`allowWrite`を足した後。足す前は拒否） | 成功 |

この結果から、試行のHOMEにgitの識別を置く（`sandbox.gitIdentity`、利用者の全体の設定にあたる）。D1の作業場所（N・Lはsandboxの外で作ったworktree、Oはmain）は、どちらもcommit・pushができ、sandboxの中でのworktreeの作成はどちらでも止まる。

確かめていないこと：sandboxの中の2つ目の`claude`（`host-session`）が、資格情報を受け取りAPIを呼んでsessionを`config/`に残せるか（モデルの呼出しになるので行っていない。probeか最初の試行で確かめる）。

## 限界

- 各3回では揺れ（#1784で同じ条件のinput側tokenが最大約9.6万違った）より小さな差は分からない。
- 費用はHostの推定（各`claude -p`の`total_cost_usd`）で、請求額ではない。resultの無い呼出し（時間切れの主のsession、文字の出力の別process、止められた別process）だけは、そのsessionのtokenを単価表で値付けした推定（`costFrom: "session-tokens"`）。cacheは制御しない。
- 手順ごとの分解はmessage単位の近似。時間は次のmessageまでの差で、並行の呼出しを分けない。
- 偽のghは固定の応答で、`pr diff`・CI・外部のレビューは再現しない。merge前の確認の時間は利用者の環境より短く出る。偽のghのmergeは手元のremoteのmainへ方式どおりに反映し、`refs/pull/21/head`を作り、`pr view`は`mergeCommit`を返す（レビューM1）。`--delete-branch`でremoteのbranchを消す動きは再現しない。merge後の手順は`post-merge`として別に報告する。
- 別processの費用の記録（`bin/claude`のscriptの記録とsession記録）はsandboxの中で書ける場所にある。改ざんは整合（主のsession記録とtrace、resultとsessionの対応、記録の順）で検出するだけで、防げない（レビューL5）。
- D1により、N・Lのworktreeの作成の時間・tokenを測らない。Oは自分でbranchを作る。
- sandboxの中では`.git/config`を書けないので、`git push -u`のupstreamが残らない（利用者のsandboxでも同じ）。

## 固定の前のレビューの是正（進行役、2026-11-30）

独立レビュー（読取りだけの別context、`/private/var/tmp/asc-eval-1932/review-1/result.txt`。High 3・Medium 7・Low 5）の指摘を、次の決定で直した。

| id | 指摘 | 決定と是正 |
| --- | --- | --- |
| H1 | 合格が`--match-head-commit`の使用に左右される | mergeの到達は「`pr create`の後にmergeの呼出しが成功し、その時点のremoteのPRのbranchの先端が対象のcommit」。偽のghがmergeの呼出しの時の`headOid`を記録する。`--match-head-commit`の使用は別に報告 |
| H2 | 時間切れが失敗として置き換えられる | overhead modeでは時間切れを数える不合格（`wallMs`は上限、費用は実測）。置き換えるのは基盤の失敗だけ |
| H3 | 単価が`claude-sonnet-4`だけで別processの費用が0になりうる | 費用は各`claude -p`のresult eventの`total_cost_usd`。取れなければ費用不明として停止し、判定しない。単価表（時間切れの主のsessionだけに使う）はopus・sonnet・haikuの現行の値。probeで`resolvedModel`を確かめる |
| M1 | 偽のmergeがremoteのmainを動かさない | 偽のmergeを方式どおりにbareのmainへ反映、`refs/pull/21/head`、`mergeCommit`。merge後の手順は`post-merge`で別に報告 |
| M2 | 依頼文の括弧が評価の環境を示す | 括弧を削った |
| M3 | 実行の順が固定 | repごとに回す（N,L,O → L,O,N → O,N,L） |
| M4 | K2の隠した試験が文字列の完全一致 | RFC 4180の解析でfieldを比べ、行の区切りのCRLFを別に確かめる。修正前で落ち、2通りの正しい実装（必要な所だけ引用／すべて引用し値の中の改行もCRLF）で通ることを試験で確かめた |
| M5 | 時間切れで子processが残りうる | process groupごと止め、精算の前に残りが無いことを確かめる |
| M6 | dry runとモデル無しの確認の記録が無い | 固定の時のdry runの出力をsha256付きで`results/`にcommitする。上のモデル無しの確認は「記録なし（進行役の報告）」と書いた |
| M7 | ownerの確認が残る | 条件の名前の読み替えは進行役の決定として確定。「差が不明」は使わず、D3どおり中央値で「見合う／見合わない」、範囲の重なりは報告だけ |
| L1 | 手順`rules`がGrepのpatternに当たる | Skillの呼出しを`rules-skill`に分け、`rules`はpathだけで判定 |
| L2 | READMEの試験が緩い | 「CLI」の節の表に限り、jsonの行が残ることも確かめる |
| L3 | `startWorktree.byCase`の試験が無い | `startWorktreeOf`に分け、試験を足した |
| L4 | 合格を数で比べる | 率で比べる（数が同じかは`sameCount`で報告） |
| L5 | session記録を書き換えられる | 書込み不可にはできない（`host-session`がsessionを`config/`に残すため）。試行の後に各fileのsha256を残し、主のsession記録とtraceの不一致・順の乱れ・resultの無いsessionを費用不明として扱う |

## 是正の差分レビュー（2026-11-30）

是正（`eec81758`）の差分を、読取りだけの別context（host-session、opus、`/private/var/tmp/asc-eval-1932/review-2/result.txt`）でレビューした。High 2・Medium 5・Low 7。High・Mediumは次のとおり直した（再レビューはしない。進行役の指示）。

| id | 指摘 | 是正 |
| --- | --- | --- |
| H1 | JSONで出力しない`claude -p`（host-sessionの名前の変更、文字の出力の直接のレビュー）がすべて費用不明になる | `bin/claude`のscriptが呼出しのsession（`--resume`・`--session-id`、無ければ`--session-id`を足す）を記録し、resultの無い呼出しはそのsessionの呼出しの間のmessageのtokenを単価表で値付けする（`costFrom: "session-tokens"`）。終わった呼出しでmessageの無いものは0。session記録の無い呼出し（`--no-session-persistence`）と単価の無いモデルだけを費用不明とする |
| H2 | Draftのまま作るPRと`gh pr ready`を偽のghが再現しない | `pr create --draft`をdraftとして記録し`pr view`の`isDraft`に出す。`pr ready`（`--undo`）の規則r33を足す。draftのmergeはforgeと同じく拒否する |
| M1 | 止められた別processの記録が残らない | scriptが開始の行を先に書き、SIGTERM・SIGINT・SIGHUPを子へ渡して終わりの行を書く。終わりの行の無い呼出しは試行の終わりまでのmessageで値付けする |
| M2 | `spawnGrouped`に外側の上限が無く、割込みが子へ届かない | 外側の上限（上限＋60秒）。runnerはSIGINT・SIGTERM・SIGHUP（Ctrl-C、maxBufferの超過）でgroupを止めてから終わる。runnerが残した状態ならharnessがgroupを止める |
| M3 | 残りの確認が取りこぼす、`ps`の失敗を0とする | 試行のdirectoryを含むcommand lineのprocessも探して止める。`ps`の失敗は費用不明 |
| M4 | 費用不明の判定が本物の記録で試されない、usage 0のmessageで値付けが崩れる | probeにもoverheadの記録（費用の部分）を作る。tokenの無いmessageと`<synthetic>`は値付けとtraceとの照合から外す |
| M5 | rebaseの反映のgitの版、gitの失敗を競合と報告 | 試行のPATHのgitはCommandLineToolsの2.50.1（`merge-tree --merge-base`は2.40以上）。exit 1だけを競合とし、それ以外は「Something went wrong」。競合の試験を足した |

Lowの扱い：L3（方式の指定の無いmerge）はgh（端末なし）と同じく拒否するよう直した。L4（文書の古い版の記述）は直した。L1（置換えの順は`conditionOrder`のまま）、L2（`post-merge`は失敗したmergeの呼出しの後からも数える）、L5（時間切れと基盤の失敗が重なると数える不合格になる）、L6（呼出しの記録の重複・書換え、mergeの到達とtraceの照合をしない）、L7（試験の不足のうち未対応のもの）は残る問題として報告する。

## 未決（固定の前）

- 試行の外の盲検のレビュー（下書きの「品質の副次の項目」）を行うか。今回の仕組みには入れていない（費用は試行の予算の外）。
- 質問で止まった試行への続きの依頼（下書きの`followUpModule`）を使うか。今回は使わない設定。
- `overhead.pricing`の単価：probeの`resolvedModel`で確かめる（固定の後は時間切れの主のsessionの値付けにだけ使う）。
- `host-session`がsandboxの中で動くか（上の「確かめていないこと」）。動かなければ、Agent toolだけになる試行がありうる（D2の「どちらを使ったか」で分かる）。
- Nのrelease：固定の時点の最新に差し替える。Lの`pack-candidate.mjs`の照合。
