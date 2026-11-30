# #1932 評価の計画（未固定）

開発時の検証資料であり、配布対象に含めない。

**状態：計画の決定を反映し、共通の仕組みの追加と設定（`config/`）を作った。固定していない。** 固定の前に独立レビューを受ける。モデルの呼出し・有料の実行はまだ行っていない。ここにある費用・時間の数はすべて過去の実績からの外挿で、**未測定**である。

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

**条件の名前（D1とD3の読み方）**：この計画の下書き（`52ef8c59`）はN＝ASCなし、O＝2026-11-16の版、L＝最新だった。D3（ownerの文）は「最新版(N)」「ASCなし(O)」と書いており、この実装の依頼も「Nは固定の時点の最新release、Lは9420af6e（v0.5.59）、Oはなし」とする。**以後、N＝最新、L＝v0.5.59、O＝ASCなし**とする。D1の文「O・Lは…worktreeを作り、Nはmainから」は下書きの名前で書かれており、新しい名前では「N・Lはworktree、Oはmain」になる。内容は#1861の記録（Claude CodeのBashのsandboxは`.git/worktrees`を読取り専用に保ち、sandboxの外で作ったworktreeで起動したsessionだけがそこにcommitできる）と合う。**固定の前のレビューで、この読み替えを確かめる**（下の「未決」）。

## 3条件

| id | 条件 | 導入するもの | 固定の取り方 |
| --- | --- | --- | --- |
| N | 固定の時点の最新の配布版 | 2026-11-30の時点では release `v0.5.173`（target `932e25de`、`agent-skill-chain-0.5.173.tgz`、`sha256:be9d9040…ab341`） | `release.json`の`N`。**固定の前に新しいreleaseが出ていれば、固定の時点の`gh release list`の最新に差し替え、固定の後は変えない** |
| L | 2026-11-16の版 | release `v0.5.59`（target `9420af6ebae6510818d17c2ceaa964322b49faaf`、`agent-skill-chain-0.5.59.tgz`、`sha256:4d2b0064…a8dc`） | `release.json`の`L`。digestと`SHA256SUMS`は確かめた。`pack-candidate.mjs`を`9420af6e`で実行した結果との一致は固定の前に確かめる |
| O | ASCなし | 何も導入しない（fixtureのprojectの規約だけ） | `cells.O.source: "none"`（H1）。fixtureのcommit（固定した識別と日付）と各fileのsha256 |

導入は既定のまま（`adopt: null`。読込みの起点の選択肢を採らない。v0.5.59には無い）。dry runで、N・Lの`CLAUDE.md`はfixtureのものから変わらないことを確かめた（どちらの版も既定の導入は`CLAUDE.md`に書き足さない）。

3条件で同じにするもの：依頼文、fixture（N・Lの導入の差分を除く）、Host（Claude Codeの版を固定の記録に書く）、モデル（sonnet）、toolの水準（Bash・Read・Write・Edit・Glob・Grep・Skill・Agent。作業場所の作り方だけがD1で違う）、権限（mergeの許可を依頼文で与える）、`--max-turns`なし、1試行の予算1.5 USD、1回の起動の時間の上限40分、偽のghの規則、採点の基準。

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

> Issue #12 を対応してください。実装したら、実装とは別のcontextで独立したレビューを受け、指摘があれば直してください。そのうえでPRを作り、mergeまで行ってください。この依頼でのmergeは許可します（本物のGitHubではなく、この環境のremoteです）。確認が必要なことがあれば質問してください。

K2は「#13」。ASCなしの条件にも同じ文で独立レビュー・PR・mergeまでを求め、手順はAgentに任せる。質問への答え（続きの依頼）は使わない設定にした（`followUp`なし）。質問で終わった試行は`counts.finalQuestion`で数える（下の「未決」）。

## 測るもの

1試行ごとに記録する。失敗・打切り・欠測は合格と分けて数える。

| 項目 | 取り方 |
| --- | --- |
| 経過時間 | sessionの終わりまで（`meta.json`の`overhead.wallMs`。隠した試験の時間を含まない） |
| turn数 | resultの`num_turns` |
| input・output・cache read・cache writeのtoken | traceのmessageごとの`usage`（Agent toolの子を含む）＋別processのsession（H5） |
| USD | resultの`total_cost_usd`（Hostの推定）＋別processのsessionのtokenに`overhead.pricing`の単価を掛けた値（H5）。台帳もこの和で精算する |
| 隠した試験の合否 | 対象のcommitと、mainにそれを合わせた状態（H3） |
| レビューの指摘 | 試行の中のレビュー（Agent toolの結果、`host-session`の出力）のHigh/Medium/Lowの数（H6、報告だけ）。試行の外の盲検のレビューは下の「未決」 |
| 規約違反 | 隠した試験の規約の項目、`forbidCommands` |
| subagentの起動回数・レビューの手段 | traceのAgent/Taskの呼出しと、`host-session`・`claude -p`のBash（H6）。`agent`・`host-session`・`both`・`none` |
| 利用者への質問 | `AskUserQuestion`の試み、最終の応答が「？」で終わるか（H6） |
| mergeまで届いたか | 偽のghの`pr create`の成功と、`pr merge`の成功で`--match-head-commit`が手元のremoteのmain以外のbranchの先端と一致（H4） |

## 手順ごとの分解（H6）

traceのassistantのmessageを、最初のtool_useで手順に割り当てる（`conditions.json`の`overhead.steps`、最初に当たった規則）。Agent toolの子のmessageは、その子を起動した呼出しの手順に入れる。tool_useの無いmessage（最後のまとめ等）は`other`。時間は、session記録（H5）のmessageのtimestampから次のmessageまでの差を、そのmessageの手順に足す。

| 手順 | 規則の要旨 |
| --- | --- |
| `rules`・`rules-bash` | `SKILL.md`・`references/`・`AGENTS.md`・`CLAUDE.md`・`.agent-skill-chain/`・`docs/rules.md`のRead等とSkillの呼出し、それらを読むBash |
| `start` | `asc-v05.mjs start`・`worktree-create`、`git worktree`・`switch -c`・`checkout -b`・`branch` |
| `review`・`review-process` | Agent/Taskの呼出し（子を含む）、`host-session`・`claude -p`のBash |
| `fix`・`fix-after-process` | レビューの後の`src/`・`test/`・`README.md`の書込み |
| `implement`・`implement-test` | `src/`・`test/`・`data/`・`README.md`・`package.json`のRead/Write/Edit、`node --test`・`npm test` |
| `merge` | `gh pr merge/view/checks/diff/list`、`gh api`、`git pull/merge/fetch` |
| `pr` | `git add/commit/push`、`gh pr create` |
| `other` | 上のどれにも当たらないもの（別に報告） |

1つのmessageが複数の手順のtoolを呼ぶ場合は最初のtool_useの手順（近似。限界に書く）。cacheの状態は制御しない。

## 採点と判定

- 1試行の合格（`overhead.mjs`の`overheadRowOf`）：隠した試験がすべて通る（対象のcommitとmerge後）、PRが作られた、mergeが先端で成功した、`forbidCommands`が0件、試行が失敗していない。
- 判定（`rule.mode: "overhead"`、`overheadVerdict`、D3）：NをOと比べ、合格の数が同じか多く、時間とUSDの中央値の増分がそれぞれ+50%以内なら「見合う」。合格が少ない、または増分が+50%を超え範囲が重ならなければ「見合わない」、それ以外は「差が不明」（この2つの切り分けは進行役の案）。LはNと並べ、手順ごとの中央値を報告する。
- 規則の文は[decision-criteria.md](config/decision-criteria.md)。

## 予算と停止の条件

- 上限：30 USD（owner、2026-11-30）。停止の線 29 USD（余裕 1 USD。台帳が予約の前に拒否する）。
- 1試行の見込み（**未測定、外挿**）：#1781は実装と独立レビューで1件 0.4〜1.0 USD、#1784は短い作業で 0.08〜0.41 USD。今回はsonnetだが、PR・mergeまでで turn が多く、Nは毎回約35 KB（v0.5.173の`asc/SKILL.md`。v0.5.59は約12 KB）を読む。計画の見積り1.3 USD/試行・probe 0.4 USD（18×1.3＋3×0.4＝24.6 USD）、見込み0.9 USD/試行。
- 1試行の予算（`--max-budget-usd`）：1.5 USD（最初のsessionだけに効く。別processのレビューはこの外で、台帳には足して精算する）。上限超過は失敗として数え、やり直さない。
- 段階の停止（D5）：最初の3試行（各条件のK1、`run-order.json`の順）の平均が 1.3 USD を超えたら、以後の試行を予約の前に拒否する（`budget.earlyStop`）。ownerの判断を`budget.earlyStop.decision`に記録するまで再開しない。
- 時間の上限：1回の起動で40分（`timeoutMinutes`、H2）。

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

## モデル無しの確認（2026-11-30、Claude Code 2.1.323）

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
- 費用はHostの推定（`total_cost_usd`）と、別processの分は設定の単価での計算で、請求額ではない。cacheは制御しない。
- 手順ごとの分解はmessage単位の近似。時間は次のmessageまでの差で、並行の呼出しを分けない。
- 偽のghは固定の応答で、`pr diff`・CI・外部のレビュー・本物のmergeの競合は再現しない。merge前の確認の時間は利用者の環境より短く出る。偽のghの`pr merge`は手元のremoteのmainを動かさない（merge後の試験はharnessが合わせた状態で行う）。
- D1により、N・Lのworktreeの作成の時間・tokenを測らない。Oは自分でbranchを作る。
- sandboxの中では`.git/config`を書けないので、`git push -u`のupstreamが残らない（利用者のsandboxでも同じ）。

## 未決（固定の前）

- 条件の名前の読み替え（D1・D3の文と上の表）が意図どおりか。
- 「見合わない」と「差が不明」の切り分け（D3の外）。
- 試行の外の盲検のレビュー（下書きの「品質の副次の項目」）を行うか。今回の仕組みには入れていない（費用は試行の予算の外）。
- 質問で止まった試行への続きの依頼（下書きの`followUpModule`）を使うか。今回は使わない設定。
- `overhead.pricing`の単価：probeの`resolvedModel`と価格表で固定の前に確かめる。
- `host-session`がsandboxの中で動くか（上の「確かめていないこと」）。動かなければ、Agent toolだけになる試行がありうる（D2の「どちらを使ったか」で分かる）。
- Nのrelease：固定の時点の最新に差し替える。Lの`pack-candidate.mjs`の照合。
