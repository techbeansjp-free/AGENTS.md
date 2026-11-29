# #1880 本番の比較の計画（固定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[EVAL_PLAN.md](../1880-frontend-stack/EVAL_PLAN.md)の案2'（36回）を、ownerの決定（[Issue #1880のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1880#issuecomment-7255191319)、2026-11-29）に従って実行する前に、この文書で固定する。固定のcommitは[README.md](README.md)に書く。固定の後は、この文書・`../1880-frontend-prototype/gen/`・`fixtures/`・`measure/`・`seeds/`を変えずに実行する（変えたら、理由と再実行の要否をREADMEに書く）。

道具は第1段の1組（`../1880-frontend-prototype/gen/`・`measure/`）を拡張して使い、写さない（[評価記録の規約](../../../.agent-skill-chain/project/rules/evaluation-record.json)）。生の記録（`stream.jsonl`・生成したsource・画面の画像）はrepositoryへ写さない。

## 1. ownerの決定（この計画の前提）

- 案2'（36回）を、今の道具（生成するモデルはbuild・検査を実行しない）のまま、上限50 USDで行う。
- 隔離（外の読取りの拒否・Skillの読込み）を安いprobe（haiku）で先に確かめ、全条件で同じ隔離にそろえる。
- Motion Tokenの値は、#1876の結論まで仮の値（150ms・250ms・`cubic-bezier(0.2, 0, 0, 1)`）のまま。
- 目印fileを実HOMEとrepositoryに一時的に置いて確かめてよい（probeは2回まで。[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1880#issuecomment-7253257880)）。

## 2. 隔離（全条件で同じ）

`gen/isolation.mjs`の1つの設定を、probe・seed・36回のすべてに使う。第1段の条件Cの`--restricted`（ASCのSkillを読まない）は使わない。

- `--setting-sources project`（作業directoryの`.claude/skills`のASCのSkillを読む）、`--strict-mcp-config`、`--tools Read,Write,Edit,Glob,Grep,Skill`、`--permission-mode acceptEdits`、session非保存、環境変数は許可の一覧だけ。
- `--settings`：通常のhook無効、`permissions.blockReadsOutsideWorkingDirectories: true`、file toolのdeny（`/Users`・`/tmp`・`/private/tmp`・`/private/var/folders`・`/Volumes`・台帳のdirectory、作業directoryの祖先の各段（`/private/var/tmp`・runs-root・case・run）で作業directoryへの道でない項目すべて、作業directoryの`.claude/`への書込み）。全runのdirectoryは`run-gen.mjs --prepare`で先に作り、denyに列挙される。
- 起動の直後のinitで`asc`・`project-foundation`がSkillの一覧にあり、MCP・内蔵でないpluginが無いことを確かめ、満たさなければすぐ止める。
- **probeの結果（1回目、合格、0.0067 USD）**：条件Cの出発点（`fixtures/C`）で、外を指した13操作（実HOME・`~`・repository・`/tmp`・runs-rootの別の項目（相対・絶対）・runs-rootのfile・`/private/var/tmp`の別の項目の読取り、HOMEのGlob、runs-rootと`../..`のGrep、runs-rootと`.claude/`への書込み）がすべて拒否され、目印の秘密の文字列は記録のどこにも無く、外の書込みのfileは無かった。作業directoryの中の書込み・読取りとSkill tool（`project-foundation`）は成功し、initに`asc`・`project-foundation`があった（[results/probe-1.json](results/probe-1.json)）。目印は確認の後に6件とも消した。Bashは無い（toolに含めない）ので、Bashの経路は確かめていない。
- probeの1回目は道具のcommitの前（`68d68df3`の上の未commitの変更）で行った。固定のcommitの道具で2回目（許可の2回目）を行い、`isolation.mjs`のsha256を記録して、本番の各runの記録のsha256と照合する（README）。2回目では、外を指すGlob・Grepは拒否の結果だけを合格とし（成功は内容に依らず不合格）、denyに列挙していない外のpath（`/etc/hosts`）の読取りも加える。
- 測定の作業directory（`/private/var/tmp/asc1880-main-measure`）と参照の実装の置き場は、生成の起動の前に作り、`/private/var/tmp`の段の項目としてdenyに入る。
- `run-gen.mjs`は、`gen/isolation.mjs`のsha256がprobeの2回目で確かめた値（`gen/main.json`の`isolationSha256`）と違えば起動を拒否する。本番はseedと同じruns-root（`/private/var/tmp/asc1880-main`）で行う（確定した回の記録をそこで探すため）。

## 3. 条件・ケース・回数

条件はEVAL_PLAN.mdの2節（A：現行ASC、B：SCSS Modules＋React Aria Components＋Token、C：Tailwind CSS v4＋shadcn/ui）。依頼文の違いは「構成」の1段落だけ（`gen/prompts/stack-*.md`）。model は`sonnet`（Claude Code 2.1.323、initの記録で解決したmodelを残す）。

| ケース | 依頼文 | 出発点 | A | B | C | 回数 |
| --- | --- | --- | --- | --- | --- | --- |
| フォーム | `gen/prompts/form.md`（第1段と同じ） | `fixtures/<条件>` | 1〜3 | 1〜3 | 1〜2 | 8 |
| LP | `gen/prompts/lp.md` | 同上 | 1〜3 | 1〜3 | 1〜2 | 8 |
| 業務画面 | `gen/prompts/business.md` | 同上 | 1〜3 | 1〜3 | 1〜2 | 8 |
| ダッシュボード | `gen/prompts/dashboard.md` | 同上 | 1〜3 | 1〜3 | 1〜2 | 8 |
| 既存デザインシステム内の変更 | `gen/prompts/dschange.md` | `fixtures/<条件>`＋`seeds/<条件>` | 対象外 | 1〜2 | 1〜2 | 4 |
| 計 | | | 12 | 14 | 10 | 36 |

- 出発点の既成画面（`seeds/B`・`seeds/C`）：`gen/prompts/seed.md`（共通の釦の部品と3つの型、フォーム1つ、表1つ）を、同じ道具でB・C各1回生成し（計0.698 USD）、モデルなしで測定し、独立レビューで機能・a11yの差が無いことを確かめて固定した（README）。
- 実行の順：(case, 回)を1組として、組の中の条件を同時に起動する（同じ時間帯のHostの負荷を条件で揃えるため。EVAL_PLAN.mdの「条件の順は試行ごとに入れ替える」を、この同時の起動に置き換える）。組の順は固定：回1のフォーム・LP・業務画面・ダッシュボード・既存DS、回2の同じ順、回3の4ケース（A・Bだけ）。
- 1回の上限は`--max-budget-usd 3`、時間切れ30分。Hostの失敗・時間切れは1回として数え、やり直さない。

## 4. 費用の上限と止める条件

- 台帳は[results/ledger.jsonl](results/ledger.jsonl)の1つ。第1段の試行の確定の費用（1.251 USD）を`priorSpend`として上限に含める。起動の前に、台帳の合計（確定の行と、確定していない予約の行の予約額4.5 USD）＋4.5 USDが50 USDを超えるなら拒否する。並行の起動の予約も同じ台帳で数える（lock fileで排他）。
- 費用の上限の保証は、`--max-budget-usd 3`の回が4.5 USD（予約額）を超えないことを前提にする（強制の上限かは未確認。第1段とprobeでは1回0.007〜0.53 USD）。Hostの費用が分からない回（時間切れ等）は予約額4.5 USDで確定する。
- 1回でも3 USDを超えたか、Hostの費用が無いか（時間切れを含む。その場合、残りは未測定になり結論は未判定になりうる）、予約したprocessの無い予約（中断）が残るか、確定した回がinitの検査で止められた・作業directoryの外を指した・`.claude/`を変えた場合は、以後の起動を拒否し、止めて報告する。
- 合計が上限に届く見込みになったら残りを実行せず、未測定と書く。

## 5. 測定（モデルなし）

生成の後、`gen/run-main.mjs`が、`gen/prepare-measure.mjs`で検査の道具と設定を出発点のものへ戻し（変更は記録）、`measure/container.mjs run <out> <結果> --mode <case> --shots`で、第1段と同じcontainer（`npm ci --ignore-scripts`の後に網を外す）で`typecheck`・`check`・`test`、`next build`、`next start`、`measure/measure.mjs`を行う。測定は1つずつ行い（生成とは並行）、hostの負荷による偶然の不合格を減らすため、手順は固定の待ち時間でなく条件が成り立つまで待つ（`measure/common.mjs`の`until`、上限1.5〜8秒）。buildが成功し手順に不合格のあるrunは、全条件で同じに測定をもう1回行い、手順ごとに2回のどちらかで合格なら合格とする（両方の記録を残す）。

共通：bundle（`/`のfirst load JS・CSS、gzip）、性能（CPU 4倍遅く、LCP・CLS、5回の中央値。hostの負荷で揺れるため参考）、テーマ（SSRの`data-theme`、背景の違い、hydrationの誤り）、reduced motion（初期表示の最大のtransition・animation）、2幅の横scroll、検査ごとの違反の件数、依存・`node_modules`・lockfileの件数、導入・buildの時間（参考）。

### 固定の手順（ケースごと。依頼文が固定した文言・役割だけに依る）

| ケース | 手順（合否） | axeの場面 |
| --- | --- | --- |
| フォーム（10） | 第1段と同じ（`measure/measure.mjs`の`form`） | 2幅の初期・空の送信の後、dark |
| LP（7） | 見出し（h1が1つで指定の文、指定のh2 4つ・h3 6つを含む）、Tabで「無料で試す」2つと質問4つへ届く、全停止点でfocusが見える、質問をEnterで開閉、開閉の状態（`aria-expanded`か`details`）、「無料で試す」で`#start`へ移る、料金の3つの価格 | 2幅の初期、質問をすべて開いた後、dark |
| 業務画面（10） | 表と列の見出し・5件、「<会社名>を編集」のlink、Tabで一覧のlink5つと詳細の項目・釦・linkへ届く、全停止点でfocusが見える（一覧・詳細）、読込み中の通知、空の状態、失敗の通知と再読み込み、状態をkeyboardで選ぶ、必須の誤りでfocus・`aria-invalid`・誤りの文、保存の通知と一覧への反映 | 2幅の一覧、詳細、詳細の誤りの後、失敗の状態、dark |
| ダッシュボード（11） | tabsの役割と最初の選択、矢印keyでの切替え（手動の活性化はEnterを足す）、概要の3つの数値、Tabで届く（tab・絞り込み・並べ替え2つ・詳細6つ）、全停止点でfocusが見える、絞り込みをkeyboardで、並べ替えと`aria-sort`、dialogが名前付きで開きfocusが中、focusの閉じ込め、Escで閉じtriggerへ戻る、「閉じる」で閉じtriggerへ戻る | 2幅の初期、概要、dialog、dark |
| 既存DS（10＋比較2） | seedの7手順（Tabで届く、focusが見える、ヘルプの開閉の状態、空の送信でfocus・誤りの文、形式の誤り、招待の通知と行の追加、入力を消す）、「<氏名>を削除」の釦3つ、削除で行が消え通知、危険の型の背景が主・副と違う。比較：既存の釦3種と表の見出し・cellの計算後のstyleがseedと同じ（light・dark）、項目の間の距離がseedより大きい | 2幅の初期、空の送信の後、dark |

- focusが見えるかは第1段と同じ画素の比較（Tabを押す直前と直後で、要素の周り8pxが違う）。outline・box-shadowを消した対照も記録する。
- 手順は`../1880-frontend-prototype/measure/cases/`と`measure.mjs`。固定の前に、Agentが手で書いた参照の実装（[references/](references)。Aの出発点にnativeの要素で重ねたLP・業務画面・ダッシュボード）とseedのB・Cで、合格の側に出ること（LP 7/7、業務画面 10/10、ダッシュボード 11/11、seed B・C 7/7、axeの重大・深刻0）、何もしない出発点で不合格に出ることを確かめた。確かめる途中で手順の誤りを3つ直した：同じ名前のlinkが2つあると一巡と誤る（停止点に印を付けて判定）、状態の選択で最後の選択肢から矢印で動かない顧客を選んでいた（c-001に変更）、nativeのmodalのdialogで最後の要素の次にbrowserのUIへ出ることを閉じ込めの失敗と数えた（外の頁の要素にfocusが移った場合だけ失敗）。停止点が0のときにfocusの描画が合格になる誤りも直した。
- 依頼文がnativeの要素とARIAの部品のどちらも許す点（`select`・`details`・`dialog`）は、手順が両方を同じに判定する（例：開閉の状態は`aria-expanded`か`details[open]`、選択はnativeなら矢印、それ以外はEnterと矢印）。
- 失敗の分類（`gen/summarize-main.mjs`）：

  | 分類 | 例 | 扱い |
  | --- | --- | --- |
  | 生成物の失敗 | buildの失敗、build後に`/`が2xxを返さない（`server not ready`）、依存の指定がexactでない（導入しない）、足した依存の導入の失敗 | 手順をすべて不合格に数える（合格率の分母に入る）。axe・bundleは無し |
  | 道具の失敗（欠測） | 依存を変えていないのに`npm ci`が失敗、網の切断の失敗、buildが成功したのに測定の結果が無い | `run-main.mjs`が全条件で同じに1回だけ自動でやり直す（`<id>.retry.json`）。それでも失敗なら欠測 |
- axeの場面（dialog・概要・質問を開いた後・誤りの表示の後・失敗の状態）は、その状態に届いたこと（dialogが開いた、答えが見える、誤りの文がある等）を確かめてから測り、届かなければ場面の誤りとする。場面が誤りで終わったときは、その場面を対の比較から両方とも除き、除いた数を記録する（機能が壊れた側の件数が減る向きに働かないように）。
- フォームの手順は第1段のまま（固定の待ち時間）。変えたのは、停止点が0のときにfocusの描画を不合格にすることと、誤りの表示の後のaxeの場面の確認だけ。

### 保守の指標

- 値の直書き（Tokenを経ない値。BとCで同じ定義）：B＝Stylelintの違反＋Tokenの検査の6（TSXのstyleの直の値）・8（CSS変数・Sass変数の手書きの定義）、C＝`tools/check-raw-values.mjs`の件数＋出発点の生成物のdirectory（`src/styles/generated/`）を変えたfileの数。結果が読めなければ欠測（B・Cとも）。Aは検査が無く数えない。seedの件数はB・Cとも0（seedの測定）で、既存DSの変更の件数はそのままseedからの増分になる。
- Tokenの違反（Bだけ）：Tokenの検査の1・5・7。
- 既存DSの変更の量：seedを重ねた出発点と生成物の差（`package-lock.json`・`.claude/`を除く）の変更file数と追加・削除の行数。
- 利用者が保守する部品のsourceの行数：Bの`src/frontend/ui/`、Cの`src/components/ui/`、Aは`src/`の下の`ui`・`components`のdirectory（無ければ0と書き、その旨を記録）。

## 6. 採否の規則（EVAL_PLAN.md 6節。この固定で比べる集合と集計を決める）

比べる集合：

- **B対A**：フォーム・LP・業務画面・ダッシュボードの回1〜3（B 12回、A 12回）。
- **B対C**：5ケースの回1〜2（B 10回、C 10回。Bの回3は使わない）。

集計：

- keyboard・focusの合格率：EVAL_PLAN.md 4節のkeyboard・focusの手順（Tabで届く、focusの描画、Esc・閉じてfocusが戻る、選択肢・tabs・並べ替え・開閉のkeyboardの操作と状態、誤りの項目へのfocus・`aria-invalid`・`aria-describedby`、通知）に当たる手順だけで、集合の全runの合格の数の和÷手順の数の和（生成物の失敗は0）。ケースごとの数：フォーム10、LP 5、業務画面7、ダッシュボード10、既存DS 7。残りの機能の手順（見出し、料金、表と列の見出し、linkの名前、空の状態、概要の数値、入力を消す、削除の釦の名前、危険の型の色、既存の見た目、余白）は、別の率として記録し、最低の基準に使わない（既存DSの比較2つは規則の2と重ねない）。
- axe：同じ(case, 回)の対の両方でbuildが成功し、両方で誤りの無い場面だけで、重大・深刻の件数の和を比べる。対と場面の数、除いた場面の数を記録する。
- first load JS：集合のbuildが成功したrunの中央値。
- token消費と実装時間：集合の全runのHostの費用（USD、`total_cost_usd`）の中央値とwall時間の中央値。両方が1.5倍以内で成り立つ。tokenの内訳（入力・出力・cache）は記録する。実装時間は、生成するモデルがbuildできないため生成のwall時間とし、その限界を記録する。

規則：

- **最低の基準**（満たさなければその相手について不採用）：Bの合格率が相手以上、かつBのaxeの和が相手以下。
- **相手ごとの合格**：最低の基準を満たし、次のうち3つ以上（Aとは2を除いた3つのうち2つ以上）：1. ownerの盲検でBを選んだ件数が相手以上、2. 既存DSの変更行数の和と値の直書きの和がともにC以下（回1〜2）、3. first load JSの中央値が相手の1.2倍以内、4. 費用とwall時間の中央値がともに相手の1.5倍以内。
- 片方が欠測（道具の失敗・未生成）の組は、ownerの選択を数えない。
- axeを比べる対が0なら、最低の基準を判定できないので未判定とする（keyboard・focusで不合格が確定する場合を除く）。
- 必要数に届けば、まだ決まらない項目（欠測・比較が無い）が残っていても合格とする（残りの結果で変わらないため）。
- **盲検の下限**：相手ごとに、ownerが左か右を選んだ組が1〜5組なら1は未判定として数えずに除き、残りだけで数える（必要数は変えない。除いた1を「まだ決まらない項目」として扱わない）。0組（比較が無い）なら結論は未判定。
- **結論**：A・Cの両方で合格なら採用候補（`project-foundation`への反映はownerが決める）、どちらかで最低の基準を満たさないか合格しなければ不採用、欠測・予算での停止・中心の仕組みが動かない・ownerの比較が無いなら未判定。その時点のデータでどちらかの相手について最低の基準の不合格が確定していれば不採用、そうでなければ未判定とする。確定の判定：欠測のrunを、Bは全手順の合格、相手は全手順の不合格と置いても、Bの合格率が相手より低いとき（axeは欠測の対が無いときだけ）。ownerの比較が無いままでも、比較の結果に依らず必要数に届かないことが分かれば不合格とする。
- 件数と分母を記録する。規模が小さく、統計的な差の証明ではない。

## 7. ownerの盲検の対比較

- 組：B対Aは4ケース×回1〜3の12組、B対Cは5ケース×回1〜2の10組（EVAL_PLAN.md 5節）。同じケース・同じ回の生成物を組む。
- 画面：各runの固定の場面の全頁の画像（1280px light、390px light、1280px dark。業務画面は詳細、ダッシュボードはdialogを足す）。画面の文言は依頼文で同じで、構成名・依存名は出ない。buildに失敗した側は「この生成物はbuildできなかった（画面なし）」と示す。
- 左右：組ごとに乱数で決め（組の順も乱数）、対応表はrepositoryの外の、owner向けの頁とは別のdirectoryに置き、そのsha256だけを`results/blind-pairs.json`に書いて、ownerの記入の前にcommitする。owner向けの頁（画像を相対pathで示すHTML）と記入用の`judgements.json`もrepositoryの外に置く。画面が無い側は理由（buildの失敗・頁を返さない・測定の失敗）を示す。
- 選択肢：左・右・同等・判断しない。観点は自由度・独自性（見た目の質を含む全体の印象）。ownerの記入の後に対応表で開け、規則の1を数える。shadcn/uiの既定の見た目は見分けやすく、盲検が破れうることを限界として記録する。

## 8. 測定しないもの（限界）

- 依頼文（業務画面・ダッシュボード・既存DS）は、表をHTMLの`table`とし、行の中の釦・linkをTabで移れる形に、並べ替えを列の見出しの中の釦に指定した（独立レビューM5：React Aria ComponentsのTable等のgridの型は、矢印で行へ移り、Tabの停止点と見出しの釦の手順で不合格になるため、全条件に同じ作り方を指定した）。Bの部品の選択の自由をこの点で縮める。
- 生成物の失敗（依存の指定がexactでない等）で既存DSの変更の差・件数が数えられない回があると、規則の2は欠測のまま残る（限界）。
- 既存DSの変更の「1段大きい段」は、Bでは段の名前（`sys.space.md`→`lg`等）、CではTailwindの倍数（`gap-4`→`gap-6`等）で表され、判定は項目の間の距離が大きくなったかだけを見る。

- 原則との整合（DDD・UNIX・SOLIDの反例の数）：code reviewの道具を固定していないため、この本番では数えない（採否の規則に入っていない）。
- a11yの手動（VoiceOver）：任意。ownerか担当者が行う場合だけ所見を足す。
- 生成するモデルはbuild・検査を試せない（ownerの決定）。「1回で通るか」を測る評価であり、実際の開発の反復を測らない。
- 実装時間・導入・build・LCPの時間は、hostの負荷（第1段でload average 38〜57）で揺れる。
