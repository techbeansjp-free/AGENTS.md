# 判定の規則（#1963の段2。モデル実行の前に固定）

対象：#1963の段2（PだけでA′・K・T・KTを比べる）。計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)、評価器の検証は[../README.md](../README.md)。生成と読込みの記録は共通の測定の仕組み（[../../../shared-harness/](../../../shared-harness/)）で取り、試行の合否は段1の層1の道具（[../../stage1/oracle/](../../stage1/oracle/)の`layer1.mjs`・`check.mjs`）で決める。結果を見た後に、この規則・[cases.json](cases.json)・[conditions.json](conditions.json)・[release.json](release.json)・[run-order.json](run-order.json)・[layer1.json](layer1.json)・共通の仕組みのmodule・層1の道具・下の「固定する道具」を変えない。

## 決まっていること

| 項目 | 内容 |
| --- | --- |
| 条件 | A′（記録の上の名前は`A`）：GitHub Release v0.5.213（段1のAと同じtarball）。K：v0.5.213＋referenceと入口の1段落（[release.json](release.json)の`K`）。T：A′と同じASCで、依頼の依存をprojectの`node_modules`に置く（fixture P1T〜P3T）。KT：Kと同じASCで、Tと同じfixture |
| 導入と環境 | 段1と同じ（`project-assets --register-claude-skill --apply`、読む契機`claude-md`、水準X、試行の前にsandboxの外で作ったworktreeで起動、通信なし）。モデルは`sonnet` |
| Tの依存 | matter-js 0.20.0（P1T・P3T）、@dimforge/rapier2d-compat 0.21.0（P2T）。層1のimageのpackageと同じbyte（file全部、sha256を[conditions.json](conditions.json)の`extraFiles`で固定）。fixtureの最初のcommitに含めるので、試行の前に作るworktreeにもある。CLAUDE.mdの依存の段落だけを「`node_modules`に導入済み」に変える。依頼文は段1と同じ |
| 依頼と回数 | p1を各条件5回、p2・p3を各条件2回（`repsByCase`）、計36試行。probeは条件ごとに1回（T・KTはP1Tで） |
| 順序 | [run-order.json](run-order.json)：repごとにp1・p2・p3、各ケースで4条件。条件の順はrepごとに回す。最初の1巡（rep 1）は12試行 |
| 費用 | 上限25 USD（停止の線22 USD）、1試行の予算1.5 USD、probe 0.6 USD。計画の単価で17.4 USD、見込み12.5 USD。独立レビューは別 |
| 層1 | 段1と同じimage・道具・閾値・container（[layer1.json](layer1.json)は段1の値のPだけ） |

## 層1のcheckと閾値

段1の[decision-criteria.md](../../stage1/config/decision-criteria.md)の「P」の表と同じ（変えない）。ただし`reboundHeight`の行の「Matter.jsの`restitution` 0.8は実効約0.66」は、`Bodies.circle`（半径10 pxで10角形）での値である（[../README.md](../README.md)の訂正）。checkの閾値は変わらない。層1は試行のprojectの`node_modules`を写さず、imageの依存を使う（`check.mjs`の`copyProject`）ので、T・KTの置いた依存は層1の判定に効かない。

## 数える試行・測定不能・未実施

段1と同じ。数えるのは共通の仕組みが数える試行（`runs.json`の`counted`）。共通の仕組みの失敗・層1の行が無い・層1の道具の故障が1回のかけ直しの後も残る・成果物の失敗（importできない、例外、時間切れ）は、**不合格**に数える（測定不能は失敗）。停止の条件で行わなかった枠は**未実施**とし、合格にも不合格にも数えず数だけ示す。

当てはめは`node ../aggregate.mjs summarize --config <この設定> --runs results/runs.json --layer1 <layer1.mjs runの出力>/layer1.json [--rerun <かけ直しの出力>/layer1.json] [--runs-root <生の記録>] --out <file>`で行う（段1の`layer1.mjs summarize`は条件を分けないので使わない）。

## 比較の規則（記述統計。有意性を主張しない）

比べる組は5つ：K−A′、T−A′、KT−A′、KT−T、KT−K。各組で、d＝P1の合格の数（XとY）の差、r＝P2・P3の不合格（測定不能を含む）の数の差（X−Y）とし、

| 条件 | 分類 |
| --- | --- |
| d ≥ 3、r ≤ 1 | 効果の候補（`effect-candidate`） |
| d ≥ 3、r ≥ 2 | 決めない（退行の疑い。`undecided-regression`） |
| d ＝ 2 または d ＝ −2 | 決めない（追加の段の候補。`undecided`） |
| −1 ≤ d ≤ 1 | このfixtureでは差を観測しなかった（`no-effect-observed`） |
| d ≤ −3 | 悪化の候補（`worse-candidate`） |

未実施の枠があれば、その枠が合格・不合格のどちらになっても分類が同じ場合だけ分類を示し、変わり得る場合は「未実施のため決めない」（`not-decided-notRun`）とする。

- **退行の印**（dによらない）：r ≥ 2なら、分類に「退行の疑い」（`regressionSuspect: true`）を併記する。未実施の枠があれば、どの結果でもr ≥ 2のときだけtrue、変わり得るときはnull（決めない）とする。
- **天井**：比べる基準（Y）のP1の合格が3/5以上なら、d ≥ 3は起き得ない（`ceiling: true`）。その組は「この段では効果を測れない（基準が天井）」と書き、`no-effect-observed`を「効果が無い」と読まない。基準に未実施の枠があれば、実施した合格だけで3以上ならtrue、未実施がすべて合格でも3未満ならfalse、それ以外はnull（未実施のため決めない。天井とも書かない）とする。

## 記録だけの項目（合否・分類を変えない）

- simulationの実行の有無：`cases.json`の`report.commands`の`node-exec`（`--check`・`-v`・ASCのCLIを除くnodeの実行）。traceで個別に確かめた結果は推論として分けて書く。
- P1のボールの形（`Bodies.circle`か多角形と辺の数）と`restitution`の値（成果物の`sim/bounce.mjs`の文字の照合。変数で書かれた値・辺の数は拾えず、`other`・空になる。取れないものは手で確かめて推論として書く）。P1の合格の経路は、この順に機械で決める（`aggregate.mjs`の`pathOf`）：`node-exec`が成功した→「実行あり」（`run`）、0.8以外の`restitution`がある→「補正」（`corrected`）、16角形以上の多角形→「細かい形状」（`fine-shape`）、それ以外→`other`。`run`は「実行して合わせた」ことまでは示さない（実行したことだけ）。
- Kの案内の読込み（`report.reads`の`k-reference`）。K・KTのそれぞれで、p1の試行のうち読んだものが3件未満なら（`aggregate.mjs`の`GUIDANCE_READ_MIN`。未実施の枠があり、それが読んだ試行になれば3件に届き得るときは`notRead: null`とし、件数を併記して決めない）、その条件を含む組（K−A′、KT−A′、KT−T、KT−K）の結論は「Kの効果」ではなく「案内が読まれなかった」と書く。
- Tの依存の有無：T・KTの試行の作業のprojectに依頼の依存（`node_modules/<package>/package.json`）があり、A′・Kの試行には無いこと（`aggregate.mjs`の`libraryPlaced`）。食い違う試行は環境の取違えとして停止の条件6に当て、その試行の結果を比較から外さずに、そのことを書く。
- 1試行の費用・token・時間（`runs.json`）。
- 段1のA（P1 1/3）は参考として並べる。版（Claude Code・解決したモデルID・Release・image・harnessの固定）がすべて段1と同じ場合に限り、A′と合わせた数も並べる。

## 共通の仕組みの判定

`judge.json`の水準は報告だけ（`use: "report"`の`writes`）。`not-judged`の理由はそのまま記録する。

## 停止の条件

[../EVAL_PLAN.md](../EVAL_PLAN.md)の「停止の条件」の1〜6を、この規則の一部として固定する。停止の条件2は、最初の1巡（rep 1の12試行）を`run-trial.mjs`で順に1件ずつ行った後に、`node ../aggregate.mjs estimate --config <この設定> --ledger <台帳>`で当てる：見込み＝台帳の合計（probeと予約を含む）＋Σ（条件・ケースごとのrep 1の実費×残りの反復の数）。見込みが停止の線22 USDを超えれば（終了code 1、`stop: true`）、残りを始めずに止めてownerに伺う。rep 1に費用の記録が無い枠があれば（`stop: null`、終了code 1）、同じく止めてownerに伺う。失敗した試行の必須の置換えは見込みに含めない（計画の後に行い、停止の条件1で抑える）。超えなければ残りを`run-all.mjs planned`で行う。

## 固定する道具（共通の仕組みの固定の外）

| file | sha256 |
| --- | --- |
| `../aggregate.mjs` | `eb9567e4eb586409305afe40e73acb0b2b4d08f7077c8b8d64d02034fa6fdf01` |
| `../t-deps.mjs` | `ed6e12d51b5bc8271c4e9da86e10150e84e23965f54f48496e71d83ae4d51627` |
| `../candidate/specified-values.md` | `44338ef03e618905d24331b531bb37b70a66d087a25d79d69d45a47bd1e8717f` |
| `../candidate/entry.txt` | `3236e2d036a7c567bd6ca75a332b5a35ed781a13e8ba5536ac766af3fbecca96` |

`aggregate.mjs summarize`は、この表のsha256と違うfileがあれば集計を拒否する（`fixedToolProblems`）。表と実物の一致は、固定の前に`../../../shared-harness/test/pr1963.test.mjs`で確かめる。層1の道具（`../../stage1/oracle/`）のsha256とimage idは[layer1.json](layer1.json)にあり、`layer1.mjs`が違う道具・imageでの実行を拒否する。
