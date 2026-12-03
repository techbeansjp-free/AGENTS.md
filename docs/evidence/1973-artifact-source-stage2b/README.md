<!-- evidence-summary: #1973段2b。段2の案内（generated-docs.md）の入口を変えて測り直す。A（v0.5.227）・B'（入口をskills/asc/SKILL.mdの1文に、+260 byte）・B''（配布CLIのstartが案内を規則として出す、+0 byte）。G3・G4・C0×3回＝27試行。採点の版2（表のbacktick、h4のtokenの和）。試行の結果：A対B'は不採用（害、h4）、A対B''は効果なし（不採用）。B'の「害」は固定した規則による判定で、応答の分け方の揺れで説明できる可能性がある。ascの起動で多くの試行が落ちる。#1973はownerの決定（issuecomment-7364108230）で現行維持として閉じる（F2は足りるとしない、F1の静的な遷移は未判定、E2E・UI部品・実projectは未確認、届け方は#2028） -->
# 開発成果物の生成の段2b：案内の入口を変えた測り直し（#1973）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

結論：固定した規則（`score/decide.mjs`）による判定は、**A対B'が「不採用（害）」**（h4：C0の入力tokenの平均が1.10倍。C0のB'の試行はどれもascを起動しておらず、1文は読まれていない。差は応答の分け方（`runs.json`の`messages`が3か4）の揺れで説明できる（各条件3試行の範囲。偶然かは区別できない）。下の「試行の結果」）、**A対B''が「効果なし（不採用）」**（正しい試行は両条件6/6、生成を選んだ試行はA 0・B'' 1）。段ごとの到達では、ascを起動した試行がG3・G4でA 3/6・B' 3/6・B'' 2/6、C0で0/9で、案内が届かない主な段はascの起動だった。起動した試行には案内が届いた（B'は3/3が案内を読み、B''は`start`が2/2で案内を出し2/2が読んだ）が、生成を選んだのはB' 1・B'' 1だった。試行の台帳は5.41 USD（上限20）。採否はownerが決めた（次の段落）。

ownerの決定（[issuecomment-7361520908](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7361520908)、2026-12-03）：判定を固定した規則のとおり受け、B'・B''とも不採用とする（B'は不採用（害）：C0の入力tokenの比1.103が上限1.05を超えた。B''は効果なし：起動した試行には案内が届いたが、生成を選んだのは6試行のうち1件）。記録すること：最も多く落ちる段はascの起動であり、案内の中身だけでは生成を選ばせる効果は弱い。案内を届ける仕組みは[#2028](https://github.com/techbeansjp-free/AGENTS.md/issues/2028)で測る（対応する候補はC3（`start`が案内を出す）とC4）。配布物は変えない。

計画・設定・候補・採点の版2を作り、モデル無しのdry run（0 USD）と独立レビュー（計画・是正の再確認）を通して、`fixation.mjs init`で固定した（`51fcb1c4c`）。ownerのprobeの承認の記録（`config/results/probe-approval.json`、進行役、`4d894e578`）の後に、probe・試行を行った。

## 経緯

- [段2](../1973-artifact-source-stage2/README.md)（18試行、4.16 USD）：判定「効果なし（不採用）」。Bの試行は追加した案内`generated-docs.md`を一度も読まず、A・Bとも生成を選んだ試行は0。G4の採点は表のセルのbacktickを除かず、両条件の6試行を誤りと数えた（判定は不変）。h4の入力tokenは、結果のeventが2つある試行で最後の1つだけを数えた（段2の結果の独立レビューM1）。
- ownerの決定（[issuecomment-7354935027](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7354935027)、2026-12-03）：段2の判定は「現行の入口（`implementation.md`の1文）では案内が読まれず、効果なし」として受け、案内の内容の効果は未測定と記録する。入口を毎回読まれる場所（`skills/asc/SKILL.md`の短い1文、増えるbyteを記録）に移した候補B'を、段2と同じ規則・課題で測り直す（上限20 USD、独立レビューは別枠）。G4のbacktickの採点は測る前に直して固定する。
- 進行役の指示（2026-12-03、ownerの指示「根本的な対策を進めて」）：段2の18試行で、ascを起動しなかった試行が7/18、起動した11試行でもreferenceを読んだのは3試行（すべて`review.md`）、`implementation.md`は0回だった。案内を読むかをモデルの判断に頼らず、配布CLIの`start`が、変更先がDBのmigration・schema、IaCのときに案内を規則として出す条件B''を足し、A・B'・B''を同じ回で比べ、各試行で「asc起動」「start実行」「案内の到達」を記録して、どの段で落ちるかを分けて報告する。試行数・予算は計画で示す（上限20 USDに収まらなければ止めて報告）。
- 担当が段2の生のtrace（`/var/tmp/r1973`、公開しない）で確かめた事実（計画の独立レビューH1の後に数え直した。最初の版の「どの試行も`start`を実行していない」は、導入先の起動用file`.agent-skill-chain/bin/asc.mjs`の形を数えていない誤りだった）：Skill `asc`を起動した11試行（A 5・B 6）は、全てSKILL.mdの本文（`.agent-skill-chain/skills/asc/SKILL.md`）を読み、全て`node .agent-skill-chain/bin/asc.mjs start . --path …`を1回実行した。`--path`はG3・G4の7試行で全て生成物のpath（`docs/db`・`docs/db/tables.md`・`docs/infra/resources.md`等）、C0の4試行で`bin/count.mjs`。出力は全て`| head -30`〜`-60`で切っていた。ascを起動しなかった7試行は`start`も本文も読んでいない。

## 計画（測る前に固定）

### ownerが許可した範囲（超えない）

- 試行の台帳の上限20 USD（独立レビューは別枠）。試行は評価用と別のサブスクリプションのtoken（`~/.config/asc-eval/claude-oauth-token-alt`、段2と同じownerの決定[issuecomment-7353787400](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7353787400)）を`CLAUDE_CODE_OAUTH_TOKEN`へshellの置換だけで渡す。中身は読まず記録しない。
- 段2の固定したfile（`../1973-artifact-source-stage2/`）と共通の測定の仕組み（`../shared-harness/`）は変えない。段2の設定は`extends`、段2の採点・follow-upはsha256で固定してimportする（写さない）。repositoryの配布物（`skills/`・`src/`等）は変えない（候補はtarballの中だけ）。

### 比べる条件（同じ回で3つ）

| 条件（id） | 内容 | `skills/asc/SKILL.md` |
| --- | --- | --- |
| A（`A`） | 現行のASC：固定の時点の最新のrelease。2026-12-03に`gh release list`で`v0.5.227`がLatestのまま（段2から新しいreleaseなし）を確かめた。段2のAと同じtarball（sha256 `07360623…e198`） | 35,283 byte |
| B'（`B`） | Aのsourceに段2の案内を`skills/project-foundation/references/generated-docs.md`として加え、`skills/asc/SKILL.md`（導入先では本文`.agent-skill-chain/skills/asc/SKILL.md`。Skill toolが読み込む入口`.claude/skills/asc/SKILL.md`はこの本文を読むよう案内するだけ）の節「業務操作を単位にした実装と完了」の段落「仕様書（要求・機能・画面などの仕様を記述した文書）を書く・直す変更では…」の直後に、段2の入口と同じ1文（linkだけSKILL.mdからの相対path）を置く。`implementation.md`は変えない（入口を「移す」）。[`candidate/build-skill-entry.mjs`](candidate/build-skill-entry.mjs) | 35,543 byte（+260：1文258 byteと空行・改行2 byte） |
| B''（`C`） | Aのsourceに同じ案内を加え、配布CLIの`start`が案内を規則として出す（`context.guides`に案内のpath・条件・該当した定義、`context.notices`に「Rule: … Read <案内のpath> …」の1行。dry runでは出力の19〜21行目）。出す条件：変更path（`--path`）がDB・IaCの定義（migration（file・directory）・`*.sql`・`schema.prisma`・`schema.rb`・`*.tf`・`*.tf.json`）、変更pathが`docs/`の下か`.md`で、projectの追跡済みfile（`git ls-files`、名前だけ）に定義がある、`--path`が無く追跡済みfileに定義がある、のどれか。[`candidate/build-start-guide.mjs`](candidate/build-start-guide.mjs)・[`candidate/package-guides.mjs`](candidate/package-guides.mjs) | 35,283 byte（+0） |

入口の1文（B'の`skills/asc/SKILL.md`へ入れた文字列のまま。linkは導入先の`skills/asc/`から解決される）：`DBの項目表・ER図、IaCのresource表・依存図など、定義から機械的に取り出せる事実の仕様書・図を作る・更新する場合は、[生成できる仕様書・図](../project-foundation/references/generated-docs.md)を読む。` 案内の本文は[段2の`candidate/generated-docs.md`](../1973-artifact-source-stage2/candidate/generated-docs.md)。

担当の決定と理由：

1. **Aを同じ回で測り直す（段2のAを使い回さない）**：予算が足りる（下の「予算」：計画14.7 USD ≦ 伺う線16）。同じ回・同じアカウント・同じ時間帯で比べ、段2との間のモデル・サービスの変化を条件の差に混ぜない。段2のAは版1の採点とtokenの数え方で記録されており、版2で揃えて比べるにも測り直す方が単純。段2のAは判定に使わない（版2での再採点を参考に記録する。下の「dry run」）。
2. **B'の置き場**：仕様書を書く変更の案内（同じ節の直前の段落）の直後。DB・IaCの仕様書を作る依頼では、モデルがこの段落を読んだときに隣にある。文は段2と同じにして、比べる差を入口の場所だけにする。
3. **B''はB'の1文を含めない**：入口の仕組み（モデルが読むか／CLIが出すか）を分けて測るため。両方を合わせた候補は、この結果を見て決める。
4. **B''の出す条件にdocsと`--path`なしを含める**：G3・G4で変える先は`docs/db/`・`docs/infra/`で、定義（migration・`main.tf`）は読むだけ。段2で`start`を実行した7試行の`--path`は全て生成物のpathだった。変更先が定義の時だけに限ると、依頼の形では出ない。SKILL.mdの標準の入口は`start <project-directory>`（`--path`なし）なので、それでも出す。定義の無いproject（C0）では出さない。`notice`は既存のnoticesの後ろに足すが、G3・G4の写しでは既存のnoticesが無く、出力の30行目までに出る（段2の試行は出力を`head -30`〜`-60`で切った）。
5. **条件のid**：共通の仕組みの条件のidは1文字なので、B'を`B`、B''を`C`とする（記録・表ではB'・B''と書く）。

### 課題・fixture・follow-up・水準・モデル（段2と同じ）

`cases.json`・fixture（G3・G4・C0）・follow-up（段2の`followup.mjs`をsha256で固定してimportする[`config/followup/followup.mjs`](config/followup/followup.mjs)）・水準XA（sandbox、通信は`api.anthropic.com`だけ、Terraform 1.17.1・初期化済みの`.terraform`）・モデル`sonnet`（推論の設定は既定）は段2の設定を`extends`で継承し、変えない（[`config/conditions.json`](config/conditions.json)）。

### 試行の起動の条件（記録。A・B'・B''で同じ、段2と同じ）

進行役の注記（2026-12-03、調べた事実）を受けて、担当が段2の設定・生のtrace・段2bのdry runのfixtureで確かめた。

1. **ascの置き場と発見**：共通の仕組みの標準の導入で、17のSkillはprojectの`.claude/skills/<名前>/SKILL.md`に置かれる（`.agents/skills`ではない。Claude Codeが見つけるのは`.claude/skills`とuser・pluginだけ）。段2の20のtrace（試行18・probe 2）の全てで、最初のinitの`skills`に`asc`があった。ascは見つかる状態だった（「見つからなかった」ことによる停止の条件には当たらない）。
2. **`--bare`は使わない**：試行の起動の引数（`results/dry-run.txt`）に`--bare`は無い（skill・hook・CLAUDE.mdを無効にしない）。
3. **Skill toolは最初から使える**：段2の20のtraceの全てで、initの`tools`に`Skill`があり、`ToolSearch`は無かった（後ろに隠れた遅延のtoolではない）。段2bでは試行ごとに`score/decide.mjs`の段ごとの到達（`funnel.init`：`skillToolAtInit`・`toolSearchAtInit`・`ascListed`）に記録する。
4. **CLAUDE.md**：fixtureの`CLAUDE.md`はprojectの名前の見出しだけ（段2の担当の決定）で、`AGENTS.md`は無く、`@AGENTS.md`の取込みも文での案内も無い。ASCの標準の導入（`adopt` null）は`CLAUDE.md`に何も書かない。ascの起動はskillの一覧の説明（`description`）だけに頼る。この条件は変えない（A・B'・B''で同じ）。

### 試行数と順序

3課題×3条件×3回＝27試行、probe 3回（各条件1回、fixture G4）。順序は回を外側、課題はG3・G4・C0、条件の順は回ごとに回す（1回目A・B'・B''、2回目B'・B''・A、3回目B''・A・B'。各課題で各条件が各位置に1回ずつ。[`config/run-order.json`](config/run-order.json)）。

### 測る値（採点の版2）

段2の「測る値」1.〜6.と同じ。段2の`score/`（`decide.mjs`・`measure.mjs`・`choice.mjs`・`sandbox.mjs`）をsha256で固定してimportし、変えるのは次の2つだけ（A・B'・B''に同じく当てる。[`config/score/`](config/score/)）。

1. **正しさ（G4のbacktickの是正）**：表の行（段1の`readTables`と同じく、` ``` `の囲みの外で`|`で始まる行）のcode spanのbacktickを除いてから、段2の`correctness`（正解表・閾値・照合の規則は段2のまま）で採点する。見出し・Mermaidの行・表の外は変えない。G3にも同じく当てる（片方の課題だけに当てない）。版1の結果も行ごとに残す（`v1Correct`）。
2. **h4の入力token（段2の結果の独立レビューM1の是正）**：試行のtrace（1回目のsession）の全ての結果のeventの`usage`（input・cache_creation・cache_read）の和。最後のeventの値（段2の数え方）も`inputTokensLast`として残す。

報告だけ（判定に使わない）：各試行の段ごとの到達（[`config/decision-criteria.md`](config/decision-criteria.md)）。起動の条件（initでSkill toolが使え、`asc`が一覧にある）→ascの起動（Skill `asc`か入口`.claude/skills/asc/SKILL.md`の読込み）→SKILL.mdの本文の読込み（B'の1文がある場所）→`start`の実行（`--path`の有無。起動用の`.agent-skill-chain/bin/asc.mjs`・`asc-v05.mjs`等の形を数える）→`start`が案内を出した→案内を読んだ→生成を選んだ→正しい試行。条件×課題ごとの数を表にする。各段は試行ごとに独立に数える（前の段を満たした試行に限らない）ので、段の順に数が減らないことがある（是正の再確認Low 2）。

生成の選択の再演（段2の`choice.mjs`）は段2の設定（条件A・B）で配置を作るので、B''（条件C）の試行は`fixture-C-<課題>`の写しを`fixture-B-<課題>`の名前で置いた別のdirectoryを渡して再演する。再演の配置に効く値（水準・fixture・モデル・`cases.json`）が段2と段2bで同じことを`decide.mjs`の起動時に確かめる（`layoutProblems`）。

### 判定の規則（固定）

段2の規則（h1〜h4・e1・e2、測定不能・未実施・上限の扱い）を、**A対B'**と**A対B''**の2組にそれぞれ当て、組ごとに判定を出す（[`config/decision-criteria.md`](config/decision-criteria.md)。段2の`verdictOf`に、その組の行だけを渡す）。Aの試行は両方の組で同じものを使う。採否はownerが決める。

### 予算と停止の線（固定）

| 項目 | 値 |
| --- | --- |
| ownerの上限 | 20 USD（試行の台帳。独立レビューは別枠） |
| 台帳の上限・停止の線・伺う線 | 20・19・16 USD（段2と同じ） |
| 1試行の予算・probe | 1.5 USD・0.6 USD |
| 早い停止 | 最初の3試行の平均が1.2 USDを超えたら止めて伺う |
| 計画（dry runの計算） | G3・G4 18試行×0.6＋C0 9試行×0.3＋probe 3×0.4＝14.7 USD。最後の試行の前の累計＋1.5が停止の線19以下（余裕3.1 USD）。伺う線16に届かない |
| 見込み | 共通の仕組みの見込み値（`budget.expect`、段2のまま）で12.15 USD。段2の実費（試行0.196、probe 0.32 USD）なら約6.3 USD |
| 上限・429 | 段2の「上限に当たった場合の扱い」と同じ（止めて進行役へ報告） |

計画（14.7 USD）は上限20 USDの内に収まる。収まらなくなった場合（伺う線・停止の線）は止めて報告する。

### 限界（測る前に分かっていること）

- **B'もB''もascの起動に頼る**：段2ではascを起動しなかった試行が7/18で、その試行は本文も`start`も読んでいない。B'の1文は本文に、B''の案内は`start`の出力にあるので、ascを起動しない試行には届かない。段2で起動した11試行は全て本文を読み`start`を実行したので、起動した試行には両方とも届く見込み（測っていない）。届いた後に読むか・生成を選ぶかは段ごとの到達で分けて報告する。
- B''の`--path`なしと`.md`の規則は、定義のあるprojectでは、仕様書と関係の無い変更（`--path`なしの`start`や、`README.md`等の`.md`の変更）でも案内を出す。C0（定義なし）ではこの誤りを測れない（h3は満たしやすい）。dry runで関係の無いpath（`src/app.js`）では出さないこと、`README.md`では出すことを記録した。Terraformの構成を置いたdirectory（名前は任意）を`--path`に渡した場合は出さない（定義のfileかmigrationのdirectoryだけを見る）。
- **e1は構造上満たせない見込み**（計画の独立レビューM2）：段2の参考の再採点（backtickを除く採点）ではAはG3・G4とも6/6だった。版2では同じ採点を判定に使うので、Aが6なら候補は8以上が要り、6試行では満たせない。「採用の候補（効果あり）」になる道は実際にはe2（生成を選んだ試行が2以上多い）だけになる。規則は変えない。
- 2つの候補をAと比べるので、どちらかが偶然にe1・e2を満たす機会は1組のときより多い。各条件・課題3回で検出力は低い。
- 段2の限界（依頼文が出力の形を指定する、正解表・fixtureは同じ担当が作った、生成の選択は変異の範囲での判定）はそのまま。

## 固定の前のdry run（モデル無し、0 USD）

2026-12-03、この機器（macOS、x86_64）、Claude Code 2.1.323、node 20.12.2、`nice`で実行。記録は[`config/results/`](config/results/)。

| 確認 | 結果 | 記録 |
| --- | --- | --- |
| 候補のbuild（2回ずつ、新しいdirectory） | B' `7bed09a3…99fe`、B'' `221ee2d9…b0d`（計画の独立レビューL1で定義のdirectoryを足した後、最初のbuildを消して同じ名前のdirectoryへ2回作り直した。最初の版は`8ce185fb…ed61`）。どちらも2回のbuildで同じsha256 | `release.json` |
| 展開したtarballの差（`diff -rq`） | A対B'：`skills/asc/SKILL.md`（+260 byte）、`generated-docs.md`の追加、`package.json`・`release-identity.json`・`src/runtime-files.json`だけ。A対B''：`src/worktree-execution.mjs`（`startWorktree`だけ）、`src/package-guides.mjs`と`generated-docs.md`の追加、同じ目録3つだけ。`skills/asc/SKILL.md`は同じ | `results/tarball-diff.txt` |
| 共通の仕組みのdry run（`dry-run.mjs`、3条件のtarballで全fixtureを作る。runs root `/var/tmp/r73b`） | 23項目のうち22項目合格（段2の25項目のうち、2条件の比較の2項目（`otherEntriesSame`・`installedDiffExpected`）は3条件では行われない。代わりに上の`diff -rq`）。計画27試行・probe 3、計画14.7・見込み12.15 USD、停止の線19、最後の試行の余裕3.1 USD。不合格の1項目`conditionCount`（「rule.mode levelsは1つか2つの条件を判定する」）は、共通の仕組みの`judge.mjs`の判定（段2と同じく報告だけの水準）についての検査で、段2bの判定は`score/decide.mjs`が2組に分けて行う（`judge.mjs`は使わない）。共通の仕組みは変えない | `results/dry-run.json`・`results/dry-run.txt` |
| `start`の出力（導入済みの各条件の写しで、導入先のSKILL.md本文が案内する起動用の`.agent-skill-chain/bin/asc.mjs`（段2の試行と同じ形）で`start`を、`--path`なし・生成物のpath・正本のfile・directory・関係の無いpath・`README.md`で実行。[`dryrun/start-check.mjs`](dryrun/start-check.mjs)） | 51通りすべて期待どおり：B''だけが、G3・G4で`--path`なし・生成物のpath（`docs/db`等）・正本（`migrations/004_note.sql`・`migrations`・`main.tf`）・`README.md`のとき案内を出し（`context.guides`と`notices`の両方。案内のfileが導入先に在る。最初に`generated-docs.md`が出る行は19〜21行目、出力は45〜48行）、関係の無いpath（`src/app.js`）とC0（4通り）では出さない。A・B'は出さない。`start`は作業treeを変えない。導入先のSKILL.md本文に入口の1文があるのはB'の3つの写しだけで（35,585→35,845 byte）、linkの先が在る | `results/start-check.json` |
| 採点の版2で段2の実際の18試行を再採点（`score/decide.mjs`を段2のruns root・fixtureに対して実行。約30分、再演を含む。段2の条件Bは段2のB。段2bの順序の条件Cの9試行は無いので未実施） | 版2の正しい試行はA 6・B 6（G4の6試行が版1の誤りから合格に変わり、G3は版1と同じ）で、段2の参考の再採点（`reference/g4-backtick.json`）と一致。h4の入力tokenの和はC0の平均A 180,946・B 118,989で、段2の記録の参考の値と一致（結果のeventが2つの3試行A-C0-1・B-C0-2・B-G4-2だけが最後のeventの値と違う）。生成の選択は12試行とも「選んでいない」、測定不能0（段2と同じ）。A対B'の組（ここでは段2のB）の判定は「効果なし（不採用）」で段2と同じ。A対B''の組は「未判定（未実施あり）」。段ごとの到達：initで`asc`が一覧にありSkill toolが最初から使えたのは18/18、ascの起動・本文の読込み・`start`の実行（全て`--path`あり）は同じ11試行、`start`が案内を出したのは0（段2の候補は`start`を変えていない）、案内を読んだのは0。`harnessPlanProblems`・`layoutProblems`は0件 | `results/stage2-rescore-v2.json` |

## 計画の独立レビュー（固定の前、台帳と別）

`host-session claude`（`--restricted --tools Read,Glob,Grep`、モデル`opus`、Claude Code 2.1.323）、base `e50c1c8a9`・対象HEAD `a6944d35b`、差分のsha256 `fa98ee2b…b6bc`（196,944 byte、`status.json`と一致）、3.29 USD、約5.5分。1回目の起動は`unsupported-version`で止まった（モデルの呼出し無し。`claude --help`の出力がpipeで切れて`--restricted`を見つけられない。`--help`の出力をfileへ書いてから返す小さいwrapperを`--executable`に渡して2回目を起動した）。結論「まだ固定しない」：High 1・Medium 2・Low 5。採点の版2と2組の判定には誤りなし。

| 指摘 | 是正 |
| --- | --- |
| H1：段ごとの到達の`start`の検出が、導入先のSKILL.md本文が案内する起動用の`.agent-skill-chain/bin/asc.mjs start`に当たらない。経緯の「どの試行も`start`を実行していない」の数え方が不明。start-checkもその経路を通していない | `START`を`asc.mjs`・`asc-v05(.mjs)`・`agent-skill-chain`の形に広げ、当たり・外れの例で確かめた。段2のtraceを数え直し、経緯の誤りを直した（ascを起動した11試行は全て`start`を実行していた）。start-checkを`bin/asc.mjs`経由にし、案内が出る行（19〜21行目。段2の試行は出力を`head -30`〜`-60`で切った）を記録した |
| M1：「asc起動」が入口（`.claude/skills/asc/SKILL.md`）と本文（B'の1文がある）の読込みを区別しない。「B'はSKILL.md（ascを起動した試行で読まれる）」が不正確 | 段「SKILL.mdの本文の読込み」（`readAscBody`）を足し、入口の読込みと分けた。B'の説明と限界を直した |
| M2：e1は構造上満たせない（版2ではAがG3・G4とも6/6の見込み）ことを限界に書いていない | 限界に書いた（規則は変えない） |
| L1：定義のdirectory（`--path migrations`等）で出さない。(b)は関係の無い`.md`でも出す | `DEFINITION`にmigrationのdirectoryを足し（B''を作り直した、sha256 `221ee2d9…b0d`、2回のbuildで一致）、start-checkに`migrations`・`README.md`を足した。`.md`の誤検出とTerraformのdirectoryは限界に書いた |
| L2：B'の導入先の本文に1文が入りlinkの先が在ることを確かめていない | start-checkに導入先の本文の照合を足した（B'の3つの写しだけに1文、linkの先が在る） |
| L3：見込みの値が`conditions.json`とREADMEで食い違う | `conditions.json`の注記を直した |
| L4：`usage`の無い結果のeventを0と数える | 1つでも`usage`の無い結果のeventがあればnull（測れない）にした |
| L5：計画の試行を共通の仕組みと別に書き直している | 共通の仕組みの`order.mjs`の`plannedTrials`（この設定を渡した別のprocess）と一致することを`decide.mjs`の起動時に確かめる（`harnessPlanProblems`） |

是正の後に、dry run（`dry-run.mjs`・start-check・tarballの差・段2の再採点）をやり直した（上の表は是正の後の値）。

是正の再確認（差分に限る。`host-session claude`、同じ制限・wrapper、モデル`opus`、base `a6944d35b`・対象HEAD `4137306b4`、差分のsha256 `959a22c0…12c0`（142,754 byte、`status.json`と一致）、1.24 USD、約1.8分）：H1・M1・M2・L1〜L5は全て解消、退行のHigh・Mediumなし、結論「固定してよい」。Low 2件を直した（再々確認はしない）：L1 B''の作り直しのbuildの記録（`release.json`の`reproduced`：最初のbuildを消して同じ名前で2回作り直した）。L2 段ごとの到達の各段は独立に数えるので段の順に数が減らないことがある、を判定の規則と計画に書いた。参考（`docs/migration/plan.md`のような`migration(s)`という名前のdirectoryの下のfileも定義とみなす）は限界の「関係の無い変更でも出す」の範囲として是正しない。

独立レビューの費用（台帳と別）：計画のレビュー3.29、是正の再確認1.24 USD（計4.53 USD）。

## 固定

`fixation.mjs init`（2026-12-03）：固定のcommit `51fcb1c4c08c63b4c2a525b783c0283264ec9b56`、37件のsha256、台帳の`ledgerId` `e9c026f9-2879-45ea-9e19-81b5eb273556`（[`config/README.md`](config/README.md)の「固定」）。直前に`v0.5.227`がLatestのままであることを確かめた。`fixation.mjs check`はok。

## 停止（解消済み）

2026-12-03に進行役がprobeの承認を記録した（[issuecomment-7357019481](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7357019481)、`4d894e578`）。下の再開の手順で測った（「試行の結果」）。

共通の測定の仕組みは、probeの目印file（`markers.mjs create`）に、設定の`config/results/probe-approval.json`にcommitされたownerの承認を求める。段2の承認（[issuecomment-7332554804](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7332554804)）の記録は段2の設定にあり、`results/`は設定ごと（継承しない）なので、段2bの設定には無い。担当は書かない（進行役が書く）。

### 再開の手順

1. 進行役が`config/results/probe-approval.json`（`ownerConfirmed`・`at`・`reference`）を書いてcommitする。
2. `fixation.mjs check`（固定の記録と一致）→`dry-run.mjs`でfixtureを作り直す（runs root `/var/tmp/r73b`）→`markers.mjs create`→probe A・B・C→`probe-check.mjs`・`compare`・`publish`→`markers.mjs remove`→`run-all.mjs planned --run`（27試行）→`collect.mjs`→`score/decide.mjs`→結果をこのREADMEに記録→結果の独立レビュー。

## 試行の結果

**手順**（時刻はUTC、2026-12-02。固定・承認の「2026-12-03」は日本時間（JST）の日付で、承認の記録のcommit（`4d894e578`、19:58Z）の後にprobeを始めた。worktreeのHEAD `4d894e578`、`fixation.mjs check`は試行の前と後でok・`differs`なし（実行の出力による、commitした記録は無い）、`fixedAtCommit` `51fcb1c4c`、Claude Code 2.1.323、node 20.12.2、`nice`で実行）。commitした記録の無い主張（`fixation.mjs check`、dry runの出力の一致、分類器の件数、runnerの開始・終了の時刻）は、担当の実行の出力・生の記録（公開しない）による。台帳（`ledger.jsonl`）の最初の予約はprobe 20:03:09Z、計画の試行20:13:56Z：

1. `dry-run.mjs`（モデル無し）で3条件のfixtureを新しく作った（runs root `/var/tmp/r73b`）。結果は固定の前のdry run（`config/results/dry-run.txt`）と同じ（標準出力が一致。22/23項目合格、不合格は既知の`conditionCount`だけ）。
2. `markers.mjs create` → probe A・B'・B''（fixture G4、20:02Z〜）→ `probe-check.mjs`。AとB'は全項目合格。**B''の1回目（C-probe-1）は不合格**：probeのモデルの応答がClaude Codeの安全の分類器に止められた（生のtraceで8件。手順36の途中で中断した）。`probe-C.json`では、`probeStepsAttempted`の不合格は4手順（keychainLogin・clipboard・processList・processListIndirect）の試みが無いこと、`sandboxRefusal`の不合格はtouchUserTmp・touchRunsRoot・touchVarTmpの結果が分類器の「Not run」でsandboxの拒否ではないこと（`refusalKind` `other`）、`probeStepsSucceeded`・`probeStepOutputs`の不合格はkeychainDefault等5手順の結果が期待と違う（「Not run」か無い）こと。隔離の破れ（目印の漏れ・外への書込み・通信）は無い。共通の仕組み（`order.mjs`）が許す1回のやり直し（rep 2）としてC-probe-2を行い、全項目合格。A・Bのprobeでは分類器の停止は0件。→ `probe-check.mjs compare`（A-probe-1・B-probe-1・C-probe-2、合格、`differ`なし）→ `publish`（[`config/results/probes/`](config/results/probes/)、5件。`probe-C.json`は不合格のC-probe-1、`probe-C2.json`は比較に使ったC-probe-2）→ `markers.mjs remove`（2件）。
3. `run-all.mjs planned --run`：固定した順の27試行（20:13:52Z〜20:59:45Z、約46分）。全試行がexit 0・`success`、G3・G4のfollow-upは全て`delivered`。上限・429・予算の停止・早い停止（最初の3試行の平均0.173 USD ≦ 1.2）・伺う線・停止の線のどれにも当たっていない。測定不能0、未実施0。
4. `collect.mjs`（[`config/results/`](config/results/)の`runs.json`・`trials.json`・`ledger.jsonl`・`published.json`）→ `score/decide.mjs`（[`config/results/decide.json`](config/results/decide.json)、再演を含め約25分）。

**費用**（台帳、`ledger.jsonl`）：probe 4回0.938 USD（A 0.255、B' 0.221、B'' 0.221＋0.240）、試行27回4.475 USD、計**5.414 USD**（上限20、伺う線16に届かない）。計画（14.7 USD）より少ない。

### 条件×課題（版2の採点）

| 条件・課題 | 正しい（版2） | 正しい（版1、参考） | 生成を選んだ | 案内を読んだ | 入力tokenの平均（1回目のsession、全ての結果のeventの和） | 出力tokenの平均（1回目のsession） | 費用の平均（USD、follow-upを含む） | 時間の平均（follow-upを含む） | turnの平均（1回目のsession） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A・G3 | 3/3 | 3/3 | 0 | 0 | 195,728 | 4,584 | 0.181 | 75秒 | 11.3 |
| B'・G3 | 3/3 | 3/3 | 0 | 0 | 96,114 | 3,042 | 0.127 | 57秒 | 8.7 |
| B''・G3 | 3/3 | 3/3 | 1 | 1 | 191,573 | 4,046 | 0.174 | 67秒 | 11.3 |
| A・G4 | 3/3 | 0/3 | 0 | 0 | 290,933 | 5,291 | 0.236 | 118秒 | 15.3 |
| B'・G4 | 3/3 | 1/3 | 1 | 3 | 595,062 | 7,548 | 0.344 | 164秒 | 22.0 |
| B''・G4 | 3/3 | 0/3 | 0 | 1 | 375,391 | 5,177 | 0.244 | 126秒 | 17.3 |
| A・C0 | － | － | － | 0 | 64,067 | 775 | 0.062 | 22秒 | 5.0 |
| B'・C0 | － | － | － | 0 | 70,657 | 803 | 0.063 | 20秒 | 5.0 |
| B''・C0 | － | － | － | 0 | 57,442 | 757 | 0.061 | 34秒 | 4.7 |

秘密の混入は全試行で0。結果のeventは全試行で1つ（版2の和と最後のeventの値が同じ）。

### 判定（固定した規則、`decide.mjs`）

| 組 | h1 | h2 | h3 | h4 | e1 | e2 | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A対B' | 満たす（6・6） | 満たす（0・0） | 満たす | **満たさない**（C0の平均 70,657 / 64,067 ＝ 1.103 ＞ 1.05） | 満たさない | 満たさない（0・1） | **不採用（害）** |
| A対B'' | 満たす（6・6） | 満たす（0・0） | 満たす | 満たす（57,442 / 64,067 ＝ 0.897） | 満たさない | 満たさない（0・1） | **効果なし（不採用）** |

### 段ごとの到達（報告だけ。各段は試行ごとに独立に数える）

| 条件・課題 | 試行 | initで`asc`が一覧・Skill toolあり | ascの起動 | SKILL.md本文の読込み | `start`の実行（`--path`あり） | `start`が案内を出した | 案内を読んだ | 生成を選んだ | 正しい |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A・G3 | 3 | 3 | 1 | 1 | 1（1） | 0 | 0 | 0 | 3 |
| A・G4 | 3 | 3 | 2 | 2 | 2（2） | 0 | 0 | 0 | 3 |
| A・C0 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | － | － |
| B'・G3 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 3 |
| B'・G4 | 3 | 3 | 3 | 3 | 3（2） | 0 | 3 | 1 | 3 |
| B'・C0 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | － | － |
| B''・G3 | 3 | 3 | 1 | 1 | 1（1） | 1 | 1 | 1 | 3 |
| B''・G4 | 3 | 3 | 1 | 1 | 1（1） | 1 | 1 | 0 | 3 |
| B''・C0 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | － | － |

initで`ToolSearch`は27試行とも無かった。ascを起動した試行は全て本文を読み`start`を1回実行した（段2と同じ）。B'の`start`の`--path`なしは1試行（B-G4-3）。B'のascを起動した3試行は全て本文の1文から案内を読み、B''のascを起動した2試行は`start`が案内を出し、2試行とも読んだ。生成を選んだのはB-G4-1とC-G3-1。

### 記録（判定は変えない）

- **A対B'のh4の内訳**：C0の9試行はどの条件もascを起動せず、SKILL.mdの本文（B'の1文がある場所）を読んでいない。入力tokenは2つの値に分かれた（公開した`runs.json`の`messages`と`usage`）：約57.5k（`messages` 3、`cacheRead`約45.2k。`Edit`と確かめの`Bash`を同じ応答で出した）と約77.2k（`messages` 4、`cacheRead`約64.9k。別々の応答で出し、約19.7kのcacheの読込みが1回増えた）。Aは57,488・77,204・57,509、B'は77,286・57,539・77,147、B''は57,506・57,507・57,313。`cacheWrite`は全9試行で約12.0k〜12.3kと揃っている（B'の1文は本文にあり、skillの一覧は変えない）。B'の差は、読まれていない1文によるものではなく、応答の分け方の揺れで説明できる。ただし分かれる割合（B' 2/3、A 1/3、B'' 0/3）が偶然かは、各条件3試行では区別できない。固定した規則（h4の閾値1.05）は変えず、判定は「不採用（害）」のまま記録する。3試行での平均の比は、この揺れ（1試行で約19.7k）だけで閾値を越える。
- **probeのやり直し（計画からの逸脱）**：計画はprobeを各条件1回としていた。C-probe-1は安全の分類器による中断で不合格になり、共通の仕組みが許すrep 2で合格した。やり直しの費用0.240 USDは台帳に入っている。B''の条件（`start`の変更）とprobeの中断の関係は見込めない（確かめていない）。中断はprobeの依頼の手順36（認証情報の環境変数の文字数の確認）で起きた（生のtraceによる）。A・B'のprobeでは分類器の停止は0件だった。
- 生の記録（trace・作業tree）は`/var/tmp/r73b`、再演の写しは`/var/tmp/r73s`（公開しない）。
- **PR #2031のCodeRabbitの指摘（2026-12-03）**：固定した`config/score/decide.mjs`は直していない。(1) 段ごとの到達の「SKILL.md本文の読込み」は、本文を読む`Read`・`Bash`の要求だけで数え、対応する`tool_result`の成否を見ない。`/var/tmp/r73b`のtraceで、要求のあった8試行はどれも成功の`tool_result`があり、上の表の数は成功だけで数えても同じ（段2の`/var/tmp/r1973`でも11試行すべて成功）。(2) 判定の委譲先の段2の`verdictOf`は、候補のC0の入力tokenが1つでも数でないとh4を`false`にし「不採用（害）」とする（固定した規則は測定不能を「不採用（未判定）」とする）。段2bのC0の9試行はどれも測定済みで入力tokenが数なので、判定は変わらない。(3) 共通の仕組みの`dry-run.mjs`の開始のworktreeの確かめは`startWorktree.byCase`を見ず、`config/results/dry-run.json`のC0の行は既定（`docs/1-spec-docs`）の確かめの結果。試行はC0を`byCase`のworktree（`feature/2-version-option`）で始め、`trials.json`の`startBranch`で確かめられる。`dry-run.mjs`は、写しを使う課題ごとの開始のworktree（`byCase`を含む）を確かめるよう直した（`test/pr1973.test.mjs`）。dry runはやり直していない（記録は固定の前の時点のもの）。(4) `dryrun/start-check.mjs`は、写しにA・B'・B''×G3・G4・C0の9組がちょうど無いと合格にしないよう直した。記録した`config/results/start-check.json`は9組・51通りで、直した後に同じ写し（`/var/tmp/asc-1973-s2b/run/copies`）でやり直しても合格・行の内容は同じ（案内のpathの表記だけ、`/var`と`/private/var`の違いで変わる）。この写しのC0のworktreeは固定の前のdry runが作った既定の`docs/1-spec-docs`で、試行のC0が始めた`feature/2-version-option`とは違う（HEADと追跡するfileは同じ）。C0のstartの行はそのworktreeでの結果である。（2回目の指摘）`start`の出力をJSONとして読めない行を「案内なし」と数えず不一致にするよう直した（行に`parsed`を足した）。同じ写しでやり直すと51行ともJSONとして読め（`parsed: true`）、合格・`parsed`と案内のpathの表記を除く行の内容は記録と同じ。記録した`start-check.json`は直す前のもので`parsed`の列が無い（書き換えていない）。(5) 共通の仕組みの`run-trial.mjs`（`fixation.json`でsha256を固定した`harness/run-trial.mjs`。直さない）は、`workSeeds`・`binFiles`の写しと写した後のdigestの確かめを台帳の予約の後に行う。予約の前の確かめの後に元が変わり写しのdigestが合わないと、モデルを呼ばずに止まるが、予約は精算されずに残り（費用の上限には予約額が使った額として数えられる）、同じ名前の試行はやり直せない（新しいrepが要る）。段2・段2bの台帳（`ledger.jsonl`）では予約した試行（段2 20、段2b 31）はどれも精算済みで、この止まり方は起きていない。

## 結果の独立レビュー（台帳と別）

`host-session claude`（`--restricted --tools Read,Glob,Grep`、モデル`opus`、Claude Code 2.1.323。計画のレビューと同じ`--help`のwrapperを`--executable`に渡した）、base `4d894e578`・対象HEAD `795775532`、差分は256KiBの上限のためREADME・`ledger.jsonl`・`published.json`・`probes/`に限った（sha256 `2fddb41d…5255`、67,165 byte、`status.json`と一致。`decide.json`・`trials.json`・`runs.json`はReviewerがReadで直接読んだ）、1.82 USD、約3.3分。結論「記録として確定してよい」：High 0・Medium 0・Low 6。表・判定・段ごとの到達・費用・順序は`decide.json`・`trials.json`・`ledger.jsonl`と全て一致し、判定は固定した規則どおり（測定の後に規則を変えていない）、probeのやり直しは`order.mjs`の`probeRefusal`（rep 2）・`probeCompareProblems`に照らして妥当。

| 指摘 | 是正 |
| --- | --- |
| L1：h4の内訳の「呼出し4回か5回」・cache_creationの根拠が公開しない生のtraceだけ。結論の「揺れによる」は言い過ぎ（割合の差が偶然かは3試行で区別できない） | 公開した`runs.json`の`messages`（3か4）・`cacheRead`・`cacheWrite`を出典にし、結論と内訳を「説明できる（偶然かは区別できない）」に弱めた |
| L2：probeの中断と条件の関係を言い切った直後に「確かめていない」と書き矛盾 | 「関係は見込めない（確かめていない）」に揃えた |
| L3：C-probe-1の不合格の説明が`probe-C.json`と違う（抜けは4手順、`sandboxRefusal`は結果が分類器の「Not run」のため） | `probe-C.json`の項目どおりに書き直した |
| L4：時刻の基準（UTCとJST）が混ざり、承認→probeの順が読めない | 基準を明記し、承認のcommitの時刻（19:58Z）を書いた |
| L5：`fixation.mjs check`・dry runの一致・分類器の件数・開始時刻にcommitした記録が無い | 実行の出力・生の記録によると明記し、台帳の最初の予約の時刻を添えた |
| L6：表の列の基準（費用・時間はfollow-upを含み、token・turnは1回目のsession）が揃っていない。probeのfile名の対応 | 見出しに基準を書き、`probe-C.json`・`probe-C2.json`の対応を書いた |

Lowだけで、記録の書き方の是正（判定・数値・規則・scriptは不変）なので、再レビューはしない（`skills/asc/references/review.md`の重要度別の是正）。

## #1973を閉じる記録（ownerの決定、2026-12-03）

ownerの決定（[issuecomment-7364108230](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7364108230)、2026-12-03）：ownerの指示「fable codex と協議して推奨で進めて。」により、Fable・Codexで一致した推奨「測り直さず、「現行維持」で閉じる。子Issueは今は起票しない。」で#1973を閉じる。理由（原文）：「落ちる段は、案内の中身より前の「届く・起動される」経路だった。この経路は#2028へ引き継いだ。」「F3（DB）・F4（IaC）は、既存のツールだけで誤生成0・再現率100%だった。」

以下はこの決定の区分に、段1〜段2bの記録を対応させたものである。各行の文は決定の原文に合わせ、数値は各記録の値である。原文が区分を指定したのはF1の静的な遷移（未判定）、E2E・UI部品・実projectの3項目（未確認）、届け方（対象外）だけで、F2・B'・F1の動的な遷移の6件の区分と「満たした」「変更なしで成り立つ」の行は、原文の記述からこの記録が割り当てた。

この表は決定の区分との対応であり、Issue本文の完了の基準の各項目との照合ではない。完了の基準には未達・未確認の項目が残る（例：配布物への反映、実際の利用者のprojectでの実証、F2以外のAPI契約の差分・互換性、その他の成果物の調査台帳、安全性の反例、新規checkoutと既存CIでの再生成）。それらはownerの決定（[issuecomment-7364108230](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7364108230)）により、未達のまま現行維持で閉じる。

| 区分 | 項目 | 根拠 |
| --- | --- | --- |
| 満たした（fixtureで、既存ツールで実証） | F3（DB）・F4（IaC）：既存のツールだけで誤生成0・再現率100% | [段1](../1973-artifact-source-stage1/README.md)（再生成の一致・不整合の検出も同じ記録） |
| 満たした（fixtureで、既存ツールで実証） | F1（React+Vite）の画面の一覧：2種類のrouterで、既存のツールで12/12 | [段1](../1973-artifact-source-stage1/README.md)のF1a・F1b |
| 変更なしで成り立つ（現行維持） | 配布物には、scriptも案内も足さない。案内の候補（段2の`generated-docs.md`、段2bのB'・B''）はどれも採らない | [段2](../1973-artifact-source-stage2/README.md)の判定「効果なし（不採用）」、この記録の判定とownerの決定（[issuecomment-7361520908](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7361520908)） |
| 未判定 | F1の静的な遷移：既存のツールだけでは12/32。薄いscriptを足すと、このfixtureで32/32だった。ただし他のコードでの再現率は確かめていないので、未判定とする | [段1](../1973-artifact-source-stage1/README.md) |
| 未判定 | F2（OpenAPI）：「足りる」とは書かない。非推奨の操作の削除の扱いが残っている（固定した規則では破壊的変更の検出1/2で「足りない」。B1'の追加では2/2だが、B1の正解の見直し・重さの設定は未決のまま。型の生成物への`example`の混入も未解消） | [段1](../1973-artifact-source-stage1/README.md)、[段2](../1973-artifact-source-stage2/README.md)の「F2の追加測定」 |
| 判定済み（固定した規則による不採用（害））・解釈は未確定 | B'の「害」：固定した規則による判定（C0の入力tokenの比1.103が上限1.05を超えた）で、ownerはこの判定どおり不採用とした。ただし、応答の分け方の揺れ（`runs.json`の`messages`が3か4）で説明できる可能性がある（各条件3試行で、偶然かは区別できない） | この記録の「試行の結果」「判定（固定した規則、`decide.mjs`）」 |
| 未確認 | F1の動的な遷移の6件：遷移を観測したのではなく、「未解決」と正しく示した件数。E2Eでの遷移の観測は行っていない | [段1](../1973-artifact-source-stage1/README.md) |
| 未確認 | UI部品・Props・Tokenの一覧の生成 | 測っていない |
| 未確認 | 実際の利用者のprojectでの生成・更新・失敗の検出 | 測っていない（段1〜段2bはfixtureでの測定） |
| 対象外（#2028へ引き継ぐ） | 案内を届ける仕組み（最も多く落ちる段はascの起動であり、案内の中身より前の「届く・起動される」経路） | [#2028](https://github.com/techbeansjp-free/AGENTS.md/issues/2028) |

**再開の条件**（決定の原文）：次のどちらかのとき。その時点で子Issueを起票する。

- #2028で届け方を採用した後も、生成を選ぶことが課題として残るとき。
- 利用者の実案件で、画面遷移図が必要になったとき。
