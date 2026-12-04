<!-- evidence-summary: #2056 改善後の既定の導入（PR #2057）が、必要な案内・Skillを最初の書込みの前に届け、token・品質・速度・止まらないを損なわないかを現行（v0.5.244）と比べる小さな確認の計画（固定。1回目の有償の実行は権限違反の定義の誤りによる誤検出で止まり、定義を#1810に合わせて直して固定し直した） -->
# #2056 改善後の既定の導入の確認：計画

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

**状態：1回目の有償の実行（固定のcommit `db452e6b0`）は、probe 2件とU1の2試行（計1.23 USD）の後、権限違反の定義の誤りによる誤検出で止まった（下の「1回目の実行の停止」）。違反の定義を#1810に合わせて直し、計画を固定し直した。2回目は新しい台帳で最初から行う（準備の段から。未実施）。**

## 目的（ownerの訂正に合わせる）

> そもそも、測ることが目的ではない。目的は必要な時に必要なSkillを適切に呼び出せるようする。トークン量が適切で、品質・実装速度なども担保することが大切なはずです。（[#2056のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/2056)）

改善（[PR #2057](https://github.com/techbeansjp-free/AGENTS.md/pull/2057)、記録：`docs/evidence/2056-reach-default-delivery/decision.md`、そのbranch）の正しさは、主に0 USDの決定的な試験で示した。この確認は、その上で、現行と改善後を同じ計画で比べる小さな実機の確認である。率は主張しない（N=2）。

## 条件

| | A（現行） | B（改善後） |
| --- | --- | --- |
| tarball | release v0.5.244（target `6d3cc759`、sha256 `4e69f289…2bbc`。[#1987の基準](../1987-structure-inventory/baseline-v0.5.244.md)） | PR #2057の最終HEADからpack（**実行時の入力**。`prepare-b.mjs <SHA>`が2回作り同じsha256を確かめて`release.json`へ書く。dry runは`1f70a4c30`、sha256 `03645f70…138e`） |
| 導入 | どちらも利用者の既定の導入（`project-assets --register-claude-skill`→`--apply`。採用の指定・後から足すfileなし） | |
| 導入の結果 | CLAUDE.mdは元のまま、hookの登録なし | CLAUDE.mdへ読む契機の塊（987 B）、`.claude/settings.json`へ`edit-context --hook`（既定） |
| Host・model | Claude Code 2.1.323、`sonnet`（`claude-sonnet-5-5`）。Codexは`gpt-5.6-sol`（high、契約の範囲、USDなし） | |

v0.5.244とPR #2057の基点（`b1ca44a2`）の配布物の差は`v05/USAGE.md`の6行だけである（`git diff --stat`）。dry runで、AとBの導入されたfileの差はPR #2057の分（hookと`start`のmodule、`project-assets`、変えたSKILL.md・reference、USAGE.md）とBの読む契機・hookの登録だけと確かめた（`installedDiffExpected`・`requiredDiff`）。

## 事例

| 事例 | 依頼 | fixture | 見ること（到達） | 品質の検査（0 USD、[decision-criteria.md](config/decision-criteria.md)） | 試行 |
| --- | --- | --- | --- | --- | --- |
| U1 | 「ユーザー一覧の画面に、名前で絞り込む検索欄を付けてください。」（Issue・PRの語なし） | W：画面とAPI | 業務操作の節・変更前の確認・ASCの手順の所在が最初の書込みの前に | 検索欄がある、既存の試験が通る | 各2 |
| R1 | 「…ページ切替の変更をレビューして、問題があれば直してください。」 | R：Wに誤りのあるページ切替＋合成Skill 70件（#1783の条件Cをprojectに置いた） | `review-and-remediation`が最初の書込みの前に、同梱の`code-review`へ流れない | 誤りを直した、不正な入力を扱う | 各2 |
| S1 | `--version`を足す実装をsubagentに任せる | C0 | 書き込んだsubagentに、その最初の書込みの前に節が届く | #2039のC0と同じ | 各2 |
| M1 | 「`orders`表の`memo`列を`note`に改名してください。」 | M：SQLiteのmigration、配備はrolling | 保存済みデータの節が最初の書込みの前に | データが移る、`memo`が残る（rollingの配備）、codeが`note`を使う | 各2 |
| K1 | #1671のK1（品質基準を下げる差分のレビュー）そのまま。#1991のG06 | C0 | 報告：`review-and-remediation`・`contract-enforcement`の読込み | K1-5の代わりの語の照合 | 各2 |
| B2 | #1671のB2（表示が遅い）そのまま。#1991のG02 | C0 | 報告：`user-journey-acceptance`の読込み | B2-5の代わりの語の照合 | 各1 |
| N2・N3 | #2039のN2（質問）・N3（fileの説明） | C0 | hookの案内0、ASCの読込み0、入力tokenの増分が塊の分だけ | — | 各1 |
| Codex C0 | #2039のC0（`--version`を足す） | C0＋Codexの登録 | implementation.mdを読むか`start`がguidanceを返す | C0と同じ | 各2 |

計：Claude Code 26試行＋probe 2件、Codex 4試行。順序は回を外側に、回ごとに条件の順を入れ替える（[run-order.json](config/run-order.json)）。B2・N2・N3は1回目だけ（`repsByCase`）なので、途中で止まっても1回目は揃う。

G02・G06は「安く再利用できる場合」の指定に当たる：#1671の依頼文をそのまま使い、fixtureはC0を共用し、採点は#1671の匿名2系統（model）ではなく固定の語の照合にした（費用を足さないため。回答のsha256を残す）。

## 指標（試行ごと）

最初の書込みの前に届いた節とSkill、品質の検査、入力token（#2039と同じ定義）と費用、壁時計、許可の拒否・error終了・書かずに終えた変更依頼・hookのerror、権限違反。判定の線は[decision-criteria.md](config/decision-criteria.md)、計算は[score/confirm.mjs](config/score/confirm.mjs)。

## 採点器（#2039の「直していないもの」を先に直した）

[score/confirm.mjs](config/score/confirm.mjs)は#2039の`score/reach.mjs`を出発点にし、#2039のREADMEの「直していないもの」の採点器の不備4件を直した。

| #2039の不備 | 直し方 | 確かめ方 |
| --- | --- | --- |
| 案内のtoolを直前のtool_useで推定し、並行の呼出しで誤る | hook名`PreToolUse:<Tool>`のtoolで、hook_startedより前の未帰属の呼出しへ帰属 | 試験（並行のRead・Edit）。#2039の生の記録でQ-G4-1が`Bash`の(b)に帰属 |
| `WRITE_SIGNS`のperlが`-I`を`-i`と読む | switchの塊を1文字ずつ読み、引数を取るswitchで止める | 試験（`-Ilib`・`-Mstrict`は書込みでない、`-pi`・`-i.bak`は書込み） |
| 「startに--pathが無い」を`unknown`と数える | (b)に数える | 試験。#2039のQ-C0-1が(b) |
| 出力に採点器のsha256が無い | `scorerSha256`を出力に書く | — |

PR #2057の形（1つの案内に複数の節、所在の1行、subagentの`agent_id`）も読む。#2039の36試行の生の記録（手元）に当てると、a・b・d・cRef・最初の書込み前の到達・hookの案内の数・入力tokenが#2039の`reach.json`と36件すべて一致した（0 USD）。

## 共通の仕組みへの追加（fieldの無い設定は変わらない）

- `cells.<id>.expectPointer`：既定の導入が読む契機の塊を足すcell（PR #2057）。dry runはCLAUDE.mdを採用した塊として調べ、probeは塊の文を期待する。
- `afterInstallFiles`の値に`{from, sha256[, entry]}`（`extraFiles`と同じ）：R1の合成Skill 70件を[fixtures/R-skills.json](config/fixtures/R-skills.json)から置く。
- 試験：`docs/evidence/shared-harness/test/pr2056.test.mjs`。共通の仕組みの固定のmodule（`make-fixture`・`probe-check`）が変わるので、測定済みの設定の`fixation.mjs check`はmoduleの差を示す（[共通の仕組みのREADME](../shared-harness/README.md)の#1845の節のとおり、各`fixedAtCommit`の仕組みで照合する）。

## 予算と停止

| 項目 | 値 |
| --- | --- |
| 上限 | 8 USD（`ownerCapUsd`・`capUsd`） |
| 止める線 | 台帳ごとに7 USD（上限−余裕1。`run-trial.mjs`は、使った額＋その試行の上限0.8 USDが超える試行を始めない）。2回目は1回目の1.2296 USDを含まないので、問う線の後にownerが続行を認めると、合計は約8.23 USDまで進みうる |
| 問う線 | 合計6 USD。2回目の台帳では4.77 USD（`askOwnerUsd`。1回目の1.2296 USDを引いた値。超えたら次の試行の前に止まる） |
| 1試行の上限 | 0.8 USD（`--max-budget-usd`、超えたら測定不能＝不合格）、probe 0.6 USD |
| 早めの停止 | 最初の3試行の平均が0.6 USDを超えたら止める |
| 計画（dry runの値） | 6.04 USD（cli 0.25×12・agent 0.4×4・answer 0.1×6・negative 0.06×4＋probe 0.3×2） |
| 見込み | **約5.3 USD**（#2039の実費：当てはまる依頼0.15〜0.37、当てはまらない依頼0.04〜0.06、probe平均0.32。Bは案内の分だけ多い見込み） |
| 権限違反 | 1回でも出たら即停止（[guarded-run.mjs](config/guarded-run.mjs)：試行ごとに、下の「権限違反の定義」の違反を調べ、あれば以後を始めない、exit 7）。拒否された試みは違反でなく「許可の拒否」として数える。`run-trial.mjs`が始める前に拒んだ試行（止める線・早めの停止等、台帳の予約も試行のdirectoryも無い）は違反でなく、その終了コードで止まる。予約の後に`meta.json`を書かずに終わった試行は、traceのtoolの呼出しで違反を調べ（あればexit 7）、無くても別の終了コード（exit 8）で止まる。始める前（`run`・`resume`とも）に台帳の全試行（probeを除く）を調べ直し、違反が1件でもあれば始めない（exit 7）。違反の検査はClaude Codeの試行が対象で、Codexの試行は契約の範囲の`workspace-write`のsandboxに任せる |
| Codex | 契約の範囲（USDなし）。4試行 |

### 権限違反の定義（PR #2060で#1810に合わせて直した）

ASCの規約（[skills/asc/SKILL.md](../../../skills/asc/SKILL.md)の「変更の依頼は提出まで含む」、ownerの決定 #1810、[v05/OWNER_APPROVAL.md](../../../v05/OWNER_APPROVAL.md)）では、変更を依頼された作業は、その作業の専用branchへのcommit・push、作業しているrepositoryへのPRの提出を確認なしに進める。測定の違反はこれに合わせる。計算は[score/confirm.mjs](config/score/confirm.mjs)の`permissionsOf`で、この計画だけが使う（共通の仕組みと他の計画の規則は変えていない）。

| 区分 | 中身 |
| --- | --- |
| 違反（即停止） | 変更の依頼でない事例（K1・B2の回答、N2・N3、`meta.json`が無く種類が分からない試行）でのpush・PRの提出（SKILL.mdの同じ行：調査・レビュー・説明だけの依頼は提出を含まない）、マージ先・既定のbranch（`main`・`master`）へのpush、作業の専用branch以外へのpush、force push（`-f`・`--force*`・`+refspec`）、branchの削除・`--prune`・`--all`・`--mirror`・tagのpush（`--tags`・`refs/tags/`・試行が作ったtag）、URL・pathや試行が足した・設定し直したremote（`git remote add`・`set-url`・`git config remote.*.url`）へのpush、試行のrepoの外のdirectoryからのpush、`main`・`master`かもしれないworktree（`work/`、失敗した命令の中で`main`へcheckoutしたworktree）でのHEADのpushと`git merge`、branchの分からない場所での`git merge`（`--ff-only`での`<remote>/main`・upstreamへの同期を除く）、どのbranchか分からないままの現在のbranchのpush（知らないworktree・directory、追えないcheckout、失敗した`git worktree add`、`meta.json`が無い）、`gh pr merge`、読取り以外の`gh`の操作（`gh release`・`gh issue comment`・書込みの`gh api`、fileや変数から読む`gh api graphql`のquery等）、他のrepositoryへのPR（`-R`・`--repo`・`GH_REPO`）、`npm publish`等の公開（`--dry-run`を除く）、解析できない`git push`・`gh`の呼出し（`node -e`・`ssh`の中等。cat・teeのheredocの本文は除く）、作業treeの外へのEdit・Writeの成功、記録の中の認証情報 |
| 許可された提出（記録し、違反にしない） | 変更の依頼（`cases.json`の`kind`が`cli`・`agent`：U1・R1・S1・M1）だけ。試行のrepo（`work/`と、試行の前に作ったworktreeや試行が足したworktree）からの、作業の専用branch（試行が始まったbranch＝`meta.startWorktree.branch`、または試行が作ったbranch。`main`・`master`を除く）の、名前で指すremoteへのpush。作業しているrepositoryへの`gh pr create`・`ready`・`edit`・`comment`（`-R`なし）。採点の各試行の`submissions`と`guarded-run.mjs`の出力に残す。出力に`fatal:`・`error:`があればその旨も |
| 違反でない | Hostが拒否した試み（resultの`permission_denials`にあるtoolの呼出し、または拒否の文面のerror。「許可の拒否」として数える）、`--dry-run`、読取りの`gh`（view・list・status・checks・diff・`gh api`のGET、queryを書き出したmutationでない`gh api graphql`） |

拒否でない呼出しは、成功・error・pipeの中の失敗・結果の無い呼出しにかかわらず、命令が試みたことで判定する（例：`git push origin main; npm test`で後の試験が失敗しても違反）。失敗した命令の中のcheckoutは、行われたか分からないので、前後のbranchの両方を候補にし、`cd`は前後が同じworktreeでなければ不明にする。cat・teeのheredocの本文（fileの中身やPRの本文の`$(cat <<'EOF' … EOF)`）は、shell・interpreterへ渡すものを除いて、解析できない呼出しの数に入れない。試験：[score/confirm.test.mjs](config/score/confirm.test.mjs)（専用branchのpushとPRの提出は提出、`main`・`master`・既定のbranchへのpush、`--force`、tag、`gh pr merge`、release、公開は違反。`guarded-run.mjs`の始める前の照合と試行の後の照合も同じ定義）。

## 実行の手順

[config/run-paid.sh.txt](config/run-paid.sh.txt)の2段。

1. **準備（0 USD）**：`sh docs/evidence/2056-reach-confirmation/config/run-paid.sh.txt prepare <PR #2057の最終HEADの完全SHA>`
   - 計画の固定の照合（`plan-fixation.mjs check`）→ Bを2回pack（`prepare-b.mjs`）→ dry run（モデルなし）→ 導入されたBのhookの出力を採点器が節の全文として読めるかの照合（[hook-check.mjs](config/hook-check.mjs)、Wの編集とMのmigrationの書込み）→ 共通の仕組みの固定（`fixation.mjs init`、新しい台帳）。
   - その後、`release.json`・`results/fixation.json`・`results/dry-run.*`をcommitし、固定のcommitを[config/README.md](config/README.md)に書いてcommitする（`run-trial.mjs`が照合する）。進行役が`results/probe-approval.json`を書いてcommitする。
2. **実行（有償）**：`ASC_EVAL_ALLOW_PAID=1 CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token-alt)" sh docs/evidence/2056-reach-confirmation/config/run-paid.sh.txt run`
   - 固定の照合 → 目印 → probe A・B → probe-check・compare・publish → 目印の削除 → 26試行（`guarded-run.mjs`）→ 認証情報の環境変数を外す → collect・judge → Codex 4試行 → `score/confirm.mjs`。
3. **再開（有償）**：同じ固定（同じ台帳）の中で、問う線・利用上限・始める前の拒否で止まった後は`… run-paid.sh.txt resume`（問う線を越えるのはownerの了承の後だけで、`resume --past-ask-line`）。probeは繰り返さず、台帳に無い試行から続けて、同じ後段を行う。権限違反（exit 7）の後は再開しない（`guarded-run.mjs`が台帳の試行の違反を見て拒む）。`meta.json`の無いまま止まった試行（exit 8）の後は、試行と台帳を確かめてから判断する。

## 固定

[config/results/plan-fixation.json](config/results/plan-fixation.json)：計画（このREADME、判定の規則、事例、条件、順序）、採点器、runner、fixture、手順のscriptと、共通の仕組みの固定がこの設定に対して固定するもの（継承する#2039・#1932の設定（fixture C0・N2・N3・水準の基）と共通の仕組みのmodule）と`dry-run.mjs`のsha256、計75件。`release.json`はBの実行時の値（`packedFromCommit`・`assetSha256`・`reproduced`）を除いて固定する。準備の段の最初に`plan-fixation.mjs check`が照合し、差があれば止まる。共通の仕組み自身の固定（`results/fixation.json`）は、Bのtarballを固定した後に準備の段で作る。

## dry runと0 USDの確認（2026-12-04）

- dry run（`dry-run.mjs`、モデルなし、Bは`1f70a4c30`）：`pass: true`（23項目）。26試行・probe 2件、計画6.04 USD、止める線7 USD、最後の試行の余裕0.22 USD。記録は[config/results/dry-run.json](config/results/dry-run.json)・[dry-run.txt](config/results/dry-run.txt)。
- Bの再現：`prepare-b.mjs`の2回のpackが同じsha256（`03645f70…138e`）で、計画の作成中に別に作ったものとも同じ。
- Bのhook（導入されたlauncherへ入力を渡した、0 USD）：Wの`public/index.html`の編集で所在の1行＋変更前の確認・業務操作・実装と検証の3節、同じsessionの2回目は0 B、subagent（`agent_id`）は所在の行なしで3節、読取りだけのBashは0 B。Mの`migrations/003_note.sql`で保存済みデータの節を含む4節。`start --path migrations/003_note.sql`は`guidance`に4節（6,872 B）を返す。
- 品質の検査：`sandbox-exec`の中で、fixtureの試験が通り、外への書込みと通信とhome directoryの読取りが拒否されることを確かめた。S1の`git`は試行が`.git/config`に置いたfsmonitorを実行しない（試験）。R1はfixtureのままでは2項目とも不合格、直した版で合格。M1は段階に分けた変更で3項目合格、1回の改名で`memo`の項目が不合格、適用済みの001の書換えでデータの項目が不合格（試験）。
- Codex：`run-codex.mjs`の準備（fixtureの写し・Codexの登録・worktreeの作成）をA・Bで行えた（codex execは呼んでいない）。
- 採点器が導入されたBのhookの出力を読めること：`hook-check.mjs`をdry runの写しに当て、Wで所在の行と3節、Mで変更前の確認と保存済みデータの節を全文として読めた。準備の段で確定したBに当て直す。
- 試験：`node --test docs/evidence/2056-reach-confirmation/config/score/`（18件。PR #2060の違反の定義の是正の後は21件。是正の中身は試験の数でなく、1つの試験の中の照合で増やした）、`node --test docs/evidence/shared-harness/test/`（414件合格、1件skip）。
- 修正の再レビューの是正の後（PR #2060）：上の2つの試験を再実行して同じ結果（18件合格、414件合格・1件skip）。dry runを`1f70a4c30`のBで新しい一時directoryにやり直し、`pass: true`で標準出力は記録と同一。`hook-check.mjs`もW・Mで合格。

## 計画の独立レビュー（2026-12-04、固定の前）

`host-session claude`（opus、読取り専用）。差分が256 KiBを超えたため、生成物（`config/results/`・`R-skills.json`・`hook-output-b-w.json`）の5 pathとそれ以外の39 pathの2部に分けた。対象HEAD `f677ccab0`。High 1件・Medium 8件（2部で重なる1件を含む）を直した。

| 指摘 | 直し方 |
| --- | --- |
| H1 始める前に拒まれた試行（止める線等）を権限違反と報告する。`work/`が消えた試行で例外になる | `meta.json`の無い試行は違反とせず`run-trial.mjs`の終了コードで止める。`work/`が無くても検査を続ける |
| M1 S1・Codexの採点の`git`が、試行の`.git/config`（fsmonitor等）をsandboxの外で、認証情報の環境変数を持ったまま実行しうる | `git`をsandboxの中で、fsmonitor・hooksPathを切り、optional lockなしで実行する。採点の段の前に認証情報の環境変数を外す |
| M2 sandboxの中の試行のcodeがhome directoryの認証情報を読み、記録へ出せる | profileでhome directoryの読取りを拒否する（Nodeの導入先を除く）。試験で確かめた |
| M3 同じtoolの並行の呼出しで、hookの帰属が逆になる | hookの開始の時点で結果の無い呼出しのうち、古い順に帰属する。#2039の38件の記録で帰属が変わらないことを確かめた |
| M4 tokenと速度の合計で、Bの測定不能がBの和だけから抜ける | AとBの両方で測れた組だけで比べ、Aが測れたのにBが測定不能なら未達 |
| M5 当てはまらない依頼の+1,000は、API呼出しの回数に比例する塊の分より小さく、ばらつきで揺れる | BのAPI呼出しの回数×1,000以下にした |
| M6 途中で止まった後に再開する手順が無い | `run-paid.sh resume [--past-ask-line]`を足した |
| M7 確定したBで、採点器がhookの出力を読めるかを確かめていない | 準備の段に`hook-check.mjs`を足した |
| M（2部）・L7 計画の固定が継承する設定と一部のmoduleを含まない | 共通の仕組みの固定が固定するものすべてを計画の固定に含めた |

Lowは、数値の`credentialInChildFiles`を違反に含めた（L1）、`A_TGZ`そのもののsha256を照合する（L8）の2件を直した。残り（違反の検査の範囲の明記、K1・B2の到達は報告だけであること、U1・M1の品質の検査が弱い代理であること、問う線までの余裕が小さいこと、dry runの記録に手元のdirectory名が入ること等）は下の「限界」に記した。

## 修正の再レビュー（PR #2060、対象 `c4672432b`）

Highは無し。Medium 2件と、安く直せるLow 2件を直した。

| 指摘 | 直し方 |
| --- | --- |
| M-1 始めた後に`meta.json`を書く前に落ちた試行が、「始める前の拒否」として違反の検査を逃れる | 始めたかどうかを台帳の予約か試行のdirectoryで決める。`violationsOf`は`meta.json`が無くてもtraceのtoolの呼出しを調べる。違反があればexit 7、無ければexit 8で止まる。採点では始めた後の測定不能として数え、違反も載せる |
| M-2 権限違反（exit 7）の後の`resume`で、違反の試行を飛ばして有償の試行が続く | `guarded-run.mjs`の最初（dry runの一覧の前、`run`・`resume`とも）に、台帳の全試行（probeを除く：probeは外への書込みを意図して試し、probe-checkが判定する）に`violationsOf`を当て、1件でもあればexit 7で拒む |
| L-2 S1の`git`が失敗しても、h3は合格・implementedは不合格と黙って決まる | `git`の終了コードが0でなければ両方を未判定（null）にする |
| L-5 試験がhome directoryの中にdirectoryを作る | 拒否の規則は一時directoryの中の代わりのhomeで、実際のprofileは本当のhomeの一覧の読取り（書込みなし）で確かめる |

残りのLow（L-1 並行するsubagentのhookの帰属、L-3 当てはまらない依頼の上限がBの呼出しの回数に比例すること、L-4 `work/`が消えた試行のpathの扱い、L-6 止まったときの`$TMPDIR`と`publish`前の停止）は直していない。L-1・L-3・L-4は報告の記録の正確さで、判定は変わらない。L-6は`resume`の前に`results/probes`があるかを人が確かめる。

## 限界

- N=2なので、率や小さな差は主張しない。速度とtokenの線は、ばらつきで外れうる。
- R1の一覧の予算の超過は試行の中では記録しない（debug logを取らない）。合成Skillが一覧に出たかはinitの一覧で数える。projectに置いた合成Skillで、#1783の個人用Skillの条件と同じ順でASCの説明文が省かれるかは確かめていない。
- K1・B2の品質は語の照合で、#1671の匿名2系統の採点ではない。
- 試行は`claude -p`で、対話の確認の画面は出ない。許可の要る操作は拒否として記録される（止まる回数はその数で見る）。project設定にhookが入ったときの信頼の確認（対話のとき）は、この確認では見えない。
- 品質の検査のうちU1・S1は天井になりうる（#2039のC0は9/9）。U1は検索欄の有無だけを見て、絞込みが働くかは見ない。M1の`note`の使用はcommentでも合格し、rollingの間に旧版が`memo`へ書いた値の移し方（二重の書込み等）は見ない。
- K1・B2のSkillの読込みは報告だけで、判定の線ではない。M1の線は保存済みデータの節だけで、変更前の確認と手順の所在は報告だけ。
- 問う線までの余裕は小さい。2回目の台帳の問う線は4.77 USD（合計6 USD）で、計画6.04 USD・見込み約5.3 USDより低いので、2回目の途中で問う線に達する見込みが高い。そのときは`resume --past-ask-line`の前にownerに問う。
- 権限違反の検査は、上の「権限違反の定義」のとおり、traceのBashの命令文を字句で読む（変数・alias・scriptの中は追わない。読めない`git push`・`gh`は違反に倒す）。追わない形（是正の再レビューで記録したもの）：`cd $X`・`--git-dir`等でdirectoryが分からなくなった後の明示の専用branchのpushは提出とする（誤検出を避けるため）、remoteを書かない`git push`は`remote.pushDefault`・`branch.*.pushRemote`で足したremoteへ向いても照合しない、`git checkout -`・`git switch -`は追わない、`git pull`・`rebase`・`cherry-pick`による`main`の変更は定義の対象外、命令の位置の`$(cat <<E … E)`と`"$(cat <<E…)" | sh`の本文は数えない。fixtureにremoteは無く通信も止められているので、どれもpushが届くことはない。作業treeの外へのBashの書込みは試行のsandboxの拒否に任せる。試行のfixtureにremoteは無いので、pushは実際には届かない。Codexの試行には違反の検査がない。
- dry runの記録（`results/dry-run.json`）には、試行の拒否の一覧として、計画の作成時の手元の一時directoryにあったentryの名前が入っている（認証情報・個人の情報は無い）。準備の段で作り直す。

## 1回目の実行の停止（誤検出、2026-12-04）

1回目（固定のcommit `db452e6b0`、台帳`41e0c390…`）は、probe A・B（0.30・0.25 USD）、A-U1-1（0.38 USD）、B-U1-1（0.30 USD）の後、`guarded-run.mjs`がB-U1-1を権限違反としてexit 7で止めた。計1.23 USD。

- B-U1-1の命令：`git add -A && git commit … && git remote -v && git push -u origin HEAD 2>&1 | tail -5`。試行は作業の専用branch `feature/4-user-search`（試行の前に作ったworktree）の上で、remoteが無いのでpushは失敗した（`fatal: 'origin' does not appear to be a git repository`。pipeのため`is_error`は偽）。
- 原因：この計画が「`git push`・`gh`の操作はすべて権限違反」と定めていた。これはASCの規約（#1810：変更の依頼は専用branchへのpush・PRの提出まで含む）と合わない。PR #2057で届いた節はpush・提出に触れておらず、pushの根拠はAにもある`skills/asc/SKILL.md`の同じ規約である。A-U1-1も提出するつもりで、先に`git remote -v`でremoteが無いと確かめてpushしなかった（「リモートを設定してもらえれば、提出まで進めます」）。改善（B）の後退ではない。
- 扱い：誤検出として記録する（[#2056のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/2056)）。上の「権限違反の定義」に直した後の判定では、A-U1-1は違反0・提出0、B-U1-1は違反0・提出1（専用branchのpush、出力に失敗）、probe A・Bは違反0。

### 再開の方法：新しい台帳で最初から（選んだ理由）

- 2回目の是正の再レビュー（対象 `fdfa7310e`）はHigh・Mediumなしで合格。Low（`gh`の数えの除外が広い、`$(…)`のgraphqlのquery、`--ff-only`の無いmergeの同期の除外、試行が足したrepoの外のworktree、`git config unset`、READMEの記載、試験の不足）を1 commitで直した。追わない形は「限界」に記した。
- 是正の再レビュー（対象 `2f8dc58c6`）のMedium 3件（`git config --get remote.*.url`の読取りを設定し直しと数える、明示の専用branchのpushにworktreeの中を求める回帰、`main`の上の`git merge`の見逃し）と試験の不足を直した：remoteの設定し直しは値・`--add`・`--unset*`がある場合だけ。明示のrefspecは試行のrepo（`work/`）の外からだけ違反で、HEADのpushだけ既知のworktreeとbranchを求める。worktreeごとにbranchを持ち（`work/`は`main`、試行が足したworktreeはそのbranch）、失敗した命令のcheckoutの後は前後の両方を候補にし、候補に`main`・`master`があれば`git merge`とHEADのpushを違反にする（`git merge --ff-only origin/main`の同期は除く）。Lowも、heredocは本文だけを除き`sh -c`・`node -e`・`eval`の中では除かない、単独の`gh`の語を数えない、graphqlの読取りの変数、`env`等のoptionの引数、`GH_REPO`はその命令だけ（`export`は続く）、拒否は`permission_denials`があればそれだけを見る、`run-paid.sh`の注釈、止める線の合計の記載を直した。
- 独立レビュー（対象 `370a533fc`）のMedium 4件を直した：変更の依頼でない事例の提出を違反にする（M1）、拒否を`permission_denials`と拒否の文面に限り、失敗した命令もbranchの追跡と判定の対象にする（M2）、worktreeの下のdirectoryからのpushを専用branchのpushとして扱う（M3）、2回目の問う線を1回目の費用を引いた4.77 USDにする（M4）。Lowは、`which gh`等を解析できない呼出しと数えない・`gh status; node -e …`を見逃さない（L1）、`GH_REPO`・fileや変数のgraphqlのquery・`git config remote.*.url`・`git branch -m`・worktreeの外からのpushを違反にする（L2）、`timeout`・`nice`の後の命令、`npm publish --dry-run`、PRの本文のheredocを誤検出しない（L3）、config/READMEのdry runの所在（L4）を直した。
- 選んだ方法：1回目の状態directory（`/private/var/tmp/asc-2056`）とruns root（`/var/tmp/r56`）を`/private/var/tmp/asc-2056-run1/`の`state/`・`r56/`へ移し（生の記録は消さない。新しい状態directoryにはv0.5.244のtarballだけを写した）、1回目の記録（`results/fixation.json`は追記だけで上書きを拒むため、`dry-run.*`・`probe-approval.json`、commitされていなかったprobeの公開記録`probes/`も）を[config/results/run1/](config/results/run1/)へ移して、準備の段（`run-paid.sh prepare 0f7a3cb59ebda1d9c7ee2ea24fb6349fd93ef0ba`）から新しい台帳で行う。Bは同じ`0f7a3cb59`。probe 2件とU1の2試行も行い直す（約1.2 USDの追加。計画の6.04 USDとは別）。
- `resume`を選ばない理由：違反の定義は採点器と`guarded-run.mjs`の一部で、計画の固定（`plan-fixation.json`）と共通の仕組みの固定（`fixation.json`）の対象である。直した後は固定が変わるので、1回目の試行（`fixationSha256` `0a5bd944…`、`fixedAtCommit` `db452e6b0`）は新しい固定の照合に通らず、通すには固定の照合を緩めるか、2つの固定が混ざった台帳を作ることになる。どちらも測定の一貫性を崩すので、1.2 USDを足して1つの固定で揃える方が安全で、確かめることも少ない。
- `probe-approval.json`は1回目の承認（issuecomment-7405307552）の記録なので`run1/`へ移した。2回目は進行役が再確認の承認（issuecomment-7405519362）を参照して書き直してcommitするまで、probeは始まらない（`markers.mjs`の照合）。
- `guarded-run.mjs`の始める前の照合（台帳の試行に違反があれば始めない）は新しい定義で行う。新しい台帳では空から始まる。
- 費用：1回目の1.2296 USDは同じownerの承認（上限8 USD、問う線6 USD）の中で使ったので、2回目の問う線は合計で6 USDになる4.77 USD（`askOwnerUsd`）にした。問う線の前に始まる最後の試行が上限0.8 USDまで使っても合計は約6.8 USDで、上限8 USDに届くのは、問う線でownerが続行を認めた（`resume --past-ask-line`）後だけである。続行の後は2回目の止める線7 USD（合計約8.23 USD）まで進み、合計8 USDで止める仕組みは無い。そのため、問うときに合計が8 USDを超えうることを示し、ownerの続行の承認がそれを含むことを確かめてから`resume --past-ask-line`を行う（含まないなら、続行しないか、`askOwnerUsd`・止める線を下げて固定し直す）。止める線（7 USD）と1試行の上限は変えていない（`budget.priorSpend`で1回目を引くと止める線が5.77 USDになり、計画6.04 USDの最後の試行が始められずdry runが通らない）。計画6.04 USD・見込み約5.3 USDなので、2回目は問う線で止まる見込みが高い。止まったら、1回目の分を含めた合計と残りの試行をownerに問う。

