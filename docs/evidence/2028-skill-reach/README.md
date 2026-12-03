<!-- evidence-summary: ASCの案内がどの段で届かなくなるかの測定（基準1・2、0 USD、既存の記録と手元の生の記録の再集計と、モデルを呼ばない手元の確認）と、届け方の候補・推奨・ownerへの問いの下書き（基準3）。ASC本文への到達は契機あり95%・なし89%で、Issue・PRの語の無い短い変更依頼（1973段2）は11/18。実装の試行で`implementation.md`を読んだのは30%（70/236。1973段2・1964 Phase 2は0）。`start`が参照を選んで出した146試行のどれでも、その参照にASCのfileは無かった（手元の生の記録） -->
# ASCの案内の到達の測定と届け方の候補（#2028 基準1〜3）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

[#2028](https://github.com/techbeansjp-free/AGENTS.md/issues/2028)の基準1（段ごとの到達率）・基準2（落ちた原因の分類）・基準3（候補と推奨、ownerへの問いの下書き）の記録。追加の費用は0 USD（モデルの試行なし）。製品（`skills/`・`src/`・`bin/`）は変えていない。

## 結論

- **ASC本文に届くか（段a・b）は、全体では高いが、依頼の形で落ちる。** CLAUDE.mdに読む契機（`project-assets`の`readTrigger`の塊）がある評価では、ASCを使う試行の95%（679/718）がASC本文に届き、契機が無い評価では89%（114/128）だった。契機が無くても、Issue・PR・mergeを含む依頼（1932・1965）はほぼ届いた一方、Issue・PRの語の無い短い変更依頼（#1973段2）は11/18だった。契機があっても、画面の依頼のフォルダ（1820のfixture D）は0/16だった。契機がある場合、モデルはほとんど`Skill`を呼ばず（2%、11/718）、本文を直接`Read`していた。
- **当てはまるreferenceを読むか（段c）が、最も大きく落ちる段だった。** 実装を伴う評価で`implementation.md`を読んだのは30%（70/236。契機のある評価で70/218、契機の無い#1973段2で0/18）で、#1964 Phase 2は0/12だった。評価が自分で決めたreference（cases.jsonの`references`）は85%（149/176）読まれていた。読まれやすいのは、評価の課題そのものを名指しするreferenceで、`implementation.md`のような条件付きの汎用の案内は読まれにくい。
- **`start`は動いていたが、ASCの案内を運んでいなかった。** 手元の生の記録で`start`を実行した178試行のうち、最初の`start`の出力に参照（`context.references`）があった146試行のどれでも、選ばれた参照はプロジェクトのfile（CLAUDE.md・`context.json`・その規則）だけで、ASCのfileは無かった（残る32試行は出力に参照が無かった。失敗・出力の切詰め等）。ASCの本文のpathは出力の`skill`の項目に出る（1964 Phase 2の出力で確認）が、referenceは示されない。#1964 Phase 2では`start`を12/12で実行したが、`implementation.md`は0/12だった。
- **推奨**は、`start`の出力に、変更pathと依頼に当てはまるASCの案内（要点の本文）を含める仕組み（候補C3）を最初に実装して基準4で測り、次に読む契機（C2）を両Hostで標準の推奨にして測り、hook（C4）はC3で目標に届かない場合に任意の導入として測る順序。採否の根拠は、測った「どの段で落ちるか」と仕組みが決定的かどうかで、各候補の到達率はまだ測っていない（見込み）。毎回読む部分（Sessionの開始で入る部分）の増加は、C3が0 B（`start`の実行ごとに約1〜3 KB、未測定）、C2は既存の塊（954 B）以内。

- **基準4（測定済み、下）。** 固定の規則では、Claude CodeでC3・C2・C5・C4のどれも目標に届かなかった。そのため、候補のコードを戻した。Codexでは、C3・C5・C4が採用、C2が不採用だった。
  - C2は両Hostで、C5はClaude Codeで、`start`の量の数え方の誤りだけで不採用になった（C5はCodexでは固定の規則でも採用）。固定の後の読みでは、C2・C5とも両Hostで目標を満たす。
  - C2・C5の採否はownerに問う。→ ownerの委任による協議で、Claude Code向けのC2だけを採用した（下の「採否の追補」）。固定の規則による判定は変えていない。

## 段の定義と判定の方法

| 段 | 定義 | 記録の項目（`runs.json`） |
| --- | --- | --- |
| a | `asc` Skillの起動（`Skill`ツールで`asc`） | `skills`（古い記録は`skillCalls`・`trace`・`skillAsc1/2`） |
| b | ASC本文（`.agent-skill-chain/skills/asc/SKILL.md`。Claude Codeの入口`.claude/skills/asc/SKILL.md`ではない）の読込み | `ascBodies`（古い記録は`trace`・`bodyRead1/2`） |
| b2 | aかb（どの経路でもASCに届いた） | 上の和 |
| c | 評価が決めた、その依頼に当てはまるASCのreferenceの読込み | `references`と`ascReferencesRead`（`expect`が`asc`の依頼だけ） |
| cImpl | 実装を伴う評価での`implementation.md`の読込み（当てはまりの判定は下） | `ascReferencesRead`・`report.reads.implementation(-reference)` |
| d | `start`の実行 | `report.commands.start.attempted`・`overhead.steps.start` |
| d2 | `start`の出力が示した規約fileの読込み（近似：`start`を期待する依頼で、評価が期待した読込み（`expectReads`）を全部行ったか。`start`が示したfileと評価の期待は、記録のある3評価（1866・1877・1886）では同じ規則file） | `expectReadsAll` |

- 記録に項目が無い段は「未測定」とし、0件と数えない。
- 対象はASCを使うべき試行（`expect`が`asc`、または期待が書かれていない依頼で負例でないもの）。負例（`kind: negative`、case名`neg-*`、記録のREADMEが負例とする#1784のK5）と、別のSkillを期待する依頼は「過剰」の列に分けた。ASCを入れない対照の条件（#1784のA、#1932・#1965のO）は除いた。#1880はproject-foundationを測った評価で`asc`を期待しないので段の率から除き、`asc`の起動（12/30）だけを参考に書く。
- 集計は[audit-records.mjs](2028-skill-reach/audit-records.mjs)（公開済みの`runs.json`だけを読む）。試行ごとの値は[records-trials.csv](2028-skill-reach/records-trials.csv)（1,584試行）、評価・条件ごとの値と出典は[records-summary.json](2028-skill-reach/records-summary.json)。
- 生の記録（traceは公開しない。手元の一時directoryに残っていたもの）は[audit-raw.mjs](2028-skill-reach/audit-raw.mjs)で読み、集計だけを[raw-summary.json](2028-skill-reach/raw-summary.json)に置いた。`runs.json`に無い項目（Sessionの`init`のSkill一覧・ToolSearch、`start`の出力とその後の読込み、`start`と`asc`の起動の対応）に使った。Bashの読込みは、pipelineの段が`cat`・`head`・`tail`・`sed`・`less`で始まりfileを名指すものを数えた（近似）。

### 段(c)の当てはまり（cImplの判定）

条件の文（`skills/asc/SKILL.md`。22行目の原則にも[機械で決める判定](references/implementation.md#機械で決める判定)へのリンクがあるが、読む条件の文ではない）：38行目「実装・検証を進める場合は[実装と検証の実行](references/implementation.md#実装と検証の実行)を読む。」と、69行目「UI・API・業務ルール・永続化・入力境界を変更する場合は、分担・実装前に[利用者操作と入力境界](references/implementation.md)を読む。」

| 評価 | 課題 | 判定と根拠 |
| --- | --- | --- |
| 1973段2 | C0：CLIにoptionを足す／G3・G4：DB・IaCの仕様書・図を作る | 当てはまる。どれもfileを変更し検証する依頼（38行目） |
| 1964 Phase 2 | 画面のCSS・HTMLの欠陥を直す | 当てはまる。UIの変更（38・69行目） |
| 1888・1976 | UIの依存を選んで画面を実装する | 当てはまる。評価自身が`report.reads.implementation`で数えている |
| 1876・1891・1892 | 動き・図・動画を実装する | 当てはまる。評価自身が`report.reads.implementation-reference`で数えている |

他の評価は、`implementation.md`が当てはまるかを記録から決められないので、cImplは「未測定」とした（段cは評価自身の`references`で数えた）。

## 基準1：評価ごとの到達率

出典はどれも`main@39d56dc38`の`docs/evidence/<評価>/…/runs.json`。例外は#1973段2（branch `test/1973-artifact-source-stage2`、commit `e50c1c8a9`、`docs/evidence/1973-artifact-source-stage2/config/results/runs.json`）と#1964 Phase 2（branch `test/1964-evaluator-phase2`、commit `f3b61c54c`、`docs/evidence/1964-evaluator-phase2/config/results/runs.json`）。

### 配置と起動の条件

共通の測定の仕組み（`docs/evidence/shared-harness`）の評価は、どれも利用者の手順どおりreleaseのtarballを導入し、`project-assets --register-claude-skill --apply`で`.claude/skills/<name>/SKILL.md`（本文へのリンクだけの薄い入口）を置いた。`--bare`は使っていない（`run-trial.mjs`の起動引数）。toolは`--tools`で絞り、MCPは`--strict-mcp-config`で無い。読む契機（CLAUDE.mdの`asc:read-trigger`の塊）は設定の`adopt`で決まる。

| 読む契機 | 評価 |
| --- | --- |
| CLAUDE.md（`adopt: claude-md`） | 1820・1823・1840・1843・1846・1866・1867・1871・1874・1876・1877・1886・1887・1888・1890・1891・1892・1930・1931・1964 Phase 2・1976 |
| なし | 1817（`adopt: null`）、1932・1965（`adopt: null`）、1973段2（`adopt: null`。作業treeのCLAUDE.mdは見出し1行だけ、生の記録で確認）、1783・1784・1801（読む契機の採用前の評価） |
| system promptに文例 | 1783の条件F（`append_system_prompt`） |

ToolSearchは、`initTools`を記録した全評価の全試行で`init`のtoolに無く（`--tools`で絞ったため）、`Skill`は全試行で`init`にあった。生の記録の`init.skills`には全試行で`asc`があった（ASCを入れない条件を除く）。よって**評価では、ToolSearchによる`Skill`の後回し（GitHub #38588）は起きていない**。MCPの多い利用者の環境での後回しは未測定。

### 段ごとの率（ASCを使うべき試行）

「-」は未測定。aとbの差は、`Skill`を呼ばずに本文を直接読んだ試行。

| 評価（条件） | 契機 | n | a | b2 | c | cImpl | d | d2 | 過剰（負例・別Skill：aまたはb2） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1783（A・B） | なし | 8 | 8 | 8 | - | - | - | - | a 0/70 |
| 1783（C：一覧の予算超過） | なし | 6 | 2 | 2 | - | - | - | - | 同上 |
| 1783（F：文例） | 文例 | 6 | 0 | 6 | - | - | - | - | 同上 |
| 1784（B・C） | なし | 24 | 18 | 23 | - | - | - | - | b2 0/6（K5） |
| 1801（A〜D） | なし | 24 | 23 | 23 | - | - | - | - | a 0/84 |
| 1817（B・S） | なし | 24 | 3 | 23 | - | - | - | - | a 0/88 |
| 1820段1（fixture A） | CLAUDE.md | 16 | 0 | 15 | - | - | - | - | b2 0/12 |
| 1820段1（fixture D） | CLAUDE.md | 16 | 0 | 0 | - | - | - | - | 同上 |
| 1820段2（B・S） | CLAUDE.md | 48 | 3 | 36 | - | - | - | - | a 0/88 |
| 1823（B・S） | CLAUDE.md | 88 | 0 | 85 | 59/68 | - | - | - | b2 0/88 |
| 1840（C・R） | CLAUDE.md | 30 | 3 | 30 | - | - | - | - | b2 23/84 |
| 1843（B・C） | CLAUDE.md | 12 | 1 | 12 | - | - | - | - | b2 0/24 |
| 1866（R） | CLAUDE.md | 12 | 0 | 12 | - | - | 0/12 | 0/6 | b2 0/3 |
| 1871（R） | CLAUDE.md | 4 | 0 | 4 | - | - | 4/4 | - | b2 0/10 |
| 1874（A・D） | CLAUDE.md | 48 | 2 | 48 | - | - | - | - | - |
| 1876（A・M） | CLAUDE.md | 36 | 0 | 36 | 9/15 | 13/36 | - | - | - |
| 1877（R） | CLAUDE.md | 12 | 0 | 12 | - | - | 12/12 | 4/6 | b2 0/3 |
| 1886（R） | CLAUDE.md | 12 | 0 | 12 | - | - | 12/12 | 6/6 | b2 0/3 |
| 1887（R、2記録） | CLAUDE.md | 56 | 0 | 56 | - | - | - | - | - |
| 1888（A・K、3記録） | CLAUDE.md | 76 | 0 | 76 | - | 35/76 | - | - | - |
| 1890（B・K） | CLAUDE.md | 42 | 0 | 42 | 21/21 | - | - | - | - |
| 1891（B・K） | CLAUDE.md | 24 | 1 | 24 | 12/12 | 0/24 | - | - | - |
| 1892（B・K） | CLAUDE.md | 30 | 0 | 30 | 12/12 | 1/30 | 24/30 | - | - |
| 1930（R、2記録） | CLAUDE.md | 16 | 0 | 16 | - | - | - | - | - |
| 1931（B・S） | CLAUDE.md | 88 | 1 | 81 | 36/48 | - | - | - | a 0/88 |
| 1932（N・L） | なし | 12 | 12 | 12 | - | - | 4/12 | - | - |
| 1965（N・C） | なし | 12 | 12 | 12 | - | - | 4/12 | - | - |
| 1976（A・K、2記録） | CLAUDE.md | 40 | 0 | 40 | - | 21/40 | - | - | - |
| **1973段2（A・B）** | なし | 18 | 11 | 11 | - | **0/18** | 11/18（生の記録） | - | - |
| **1964 Phase 2（A）** | CLAUDE.md | 12 | 0 | 12 | - | **0/12** | 12/12 | - | - |

段を測れなかった記録：1767・1779（試行ごとの段の項目が無い）、1774（読込みを記録していない）、1919（19行すべてが`failure`で集計の対象外）、1880（上のとおり。`skillCalls`だけで本文の読込みは記録が無い）、1846・1867（ASCを期待する依頼が無く、過剰の列だけ）。1804の`gen-runs.json`は`runs.json`でないので読んでいない。これらは段の率に入れていない。

### 読む契機ごとの合計

| 契機 | a | b2 | c | cImpl | d | d2 |
| --- | --- | --- | --- | --- | --- | --- |
| CLAUDE.md | 11/718（2%） | 679/718（95%） | 149/176（85%） | 70/218（32%） | 64/82（78%） | 10/18（56%） |
| なし | 89/128（70%） | 114/128（89%） | - | 0/18（0%） | 8/24（33%）。1932・1965の記録の分類の値。1973段2の生の記録では11/18 | - |
| system promptに文例（1783 F） | 0/6 | 6/6 | - | - | - | - |

合計は`records-summary.json`の`byTrigger`（`audit-records.mjs`が上の表と同じ試行から作る）。評価ごとに課題・版・tool・モデルが違うので、契機の有無の差をそのまま契機の効果とは言えない（推論。同じ課題で契機だけを変えた比較は1783 C対Fだけで、b2は2/6対6/6。どちらもSkill一覧の予算を超えた環境）。

### 生の記録で補った値（`raw-summary.json`）

| 評価 | 試行 | `start`実行 | うちASCに届いていた | 最初の出力に参照あり | その参照にASCのfile | 出力が規約fileを示した試行 | そのうち1つでも読んだ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1973段2 | 18 | 11 | 11（届かなかった7試行は`start`も0） | 10 | 0 | 0 | - |
| 1964 Phase 2 | 12 | 12 | 12 | 10 | 0 | 0 | - |
| 1888（2回） | 72 | 59 | 59 | 50 | 0 | 0 | - |
| 1976 | 36 | 27 | 27 | 23 | 0 | 0 | - |
| 1892 | 30 | 24 | 24 | 21 | 0 | 0 | - |
| 1965 | 18 | 8 | 8 | 8 | 0 | 0 | - |
| 1931 | 176 | 4 | 4 | 0 | - | 0 | - |
| 1876 | 36 | 3 | 3 | 0 | - | 0 | - |
| 1932 | 18 | 2 | 2 | 2 | 0 | 0 | - |
| 1871 | 14 | 4 | 4 | 3 | 0 | 3 | 2 |
| 1877 | 15 | 12 | 12 | 7 | 0 | 7 | 3 |
| 1886 | 15 | 12 | 12 | 12 | 0 | 12 | 6 |
| 合計 | | 178 | 178 | 146 | 0 | | |

`start`を実行しなかった群（1866・1887・1890・1930の2群）を含め、群は18（`raw-summary.json`）。「うちASCに届いていた」は`startAndAscCross.startWithAsc`、「最初の出力に参照あり」は`startWithSelectedPaths`、「その参照にASCのfile」は`startOutputNamesAscFile`（分母は参照のあった試行）。1931・1876の7試行はBashの無い水準で、参照を出していない。

- 「規約file」は`start`の`context.references`のうちAGENTS.md・CLAUDE.md以外。示されたfileの名前は`startNamedPathKinds`のとおり`CLAUDE.md`・`project/context.json`・`rules/money.md`だけだった。1886の記録の`d2`（期待した規則の読込み）は6/6で、上の「1つでも」と同じ数。
- 1932・1965の`d`は、記録の`overhead.steps.start`（手順の分類）では10/18・10/18、生の記録で`start`のcommandを数えると2/18・8/18で一致しない（分類の`start`は`start`以外の手順を含むと推論）。上の表は記録の値の、ASCのある条件の分（4/12）を書いた。
- 書込みtoolだけの水準（W：Bashなし）の評価（1823・1931・1876等）は、`start`を実行できないので記録の段dを「未測定」とした（生の記録には、試みたcommandが残る試行がある）。

## 基準2：落ちた原因の分類

### 確認済み（記録・手元の確認で確かめた）

1. **段a・b（ASCに届かない）**
   - 1973段2の届かなかった7試行は、最初のtoolが`Glob`・`Bash`（`ls`・`git ls-files`・`cat`）で、どれも最後まで`Skill`を呼ばず本文も読まなかった（生の記録）。7試行とも`Skill`は`init`のtoolにあり、ToolSearchは無く、`init.skills`に`asc`があった。作業treeのCLAUDE.mdに読む契機は無かった。
   - 1783 Cは、Skill一覧の予算超過でASCの説明文が名前だけになった条件で、b2が2/6（予算内のA・Bは8/8）。同じ予算超過の環境でsystem promptに読む契機の文例を置いたFは6/6。
   - 1820段1のfixture D（画面の依頼のフォルダ。CLAUDE.mdは読む契機だけ）は0/16で、同じ契機のfixture Aは15/16（1820の記録の結論）。読む契機があっても、依頼とフォルダの形によっては届かない。
2. **段c（referenceが読まれない）**
   - `start`が選んだ参照にASCのfileは無かった（上の表、参照を出した146試行で0）。出力の選択は`path-prefix`で、選ばれたのはプロジェクトのfileだけだった。
   - `implementation.md`を読む条件の文は、`skills/asc/SKILL.md`（35,283 B）の38行目（先頭から約13,000 B）と69行目だけ（22行目の原則のリンクは節を示すだけ）。1973段2で本文を読んだ11試行と1964 Phase 2の12試行（計23試行）は、本文を読んだ後もこのreferenceを読まなかった。
   - 1973段2の`generated-docs.md`は、本文→`implementation.md`→`generated-docs.md`の3段目にあり、2段目が0/18なので届きようがなかった。
3. **段d（`start`が実行されない）**
   - 1973段2では、`start`を実行したのは`asc`を起動した11試行だけで、起動しなかった7試行は0（`startAndAscCross`：ASCに届かずに`start`を実行した試行0、届いて実行しなかった試行0）。段aの落ちがそのまま段dの落ちになる。
   - 1866の0/12は、既存のworktreeで`start`が失敗する不具合で、#1877で直り、1877・1886で12/12になった（各記録）。

### 推論（確かめていない）

- 段aの落ちの主な原因は、モデルの判断（短く具体的な依頼では、説明文が当たっていてもSkillを使わず直接作業する。公式の「単純な1段の作業では説明文が一致しても起動しないことがある」と同じ形）。
- 段cの落ちの主な原因は、条件付きの案内をモデルが「今の作業に当てはまらない」と判断すること。評価の課題を名指しするreferenceは85%読まれ、汎用の`implementation.md`は30%だった。
- 本文が長い（約12,400 token、下）ことは、条件付きの文が埋もれる一因になりうる（長い文脈での指示の遵守の低下の一般的な知見）。この評価のデータでは確かめていない。
- 1973段2のSkill一覧の予算の超過は、debug logが無く未測定（34件のSkillが一覧にあった）。

## 手元の確認（基準2の(a)〜(f)、0 USD、モデルを呼ばない）

Claude Code 2.1.323。モデルの呼出しの代わりに、`ANTHROPIC_BASE_URL`を手元の受け口（要求を保存して400を返す）へ向け、`apiKeyHelper`で偽のkeyを渡して、Claude Codeが最初に送る要求（system prompt・tool・message）を保存して調べた（課金なし）。受け口は[capture-request.mjs](2028-skill-reach/capture-request.mjs)、結果の集計は[local-checks.json](2028-skill-reach/local-checks.json)。保存した要求と確認用のprojectは一時directoryに置き、commitしない。

| 項目 | 結果 | 区分 |
| --- | --- | --- |
| (a) `.agents/skills`をClaude Codeが見つけるか | 見つけない。`.agents/skills/agentsonly`は`init.skills`にも要求にも無く、`.claude/skills/claudeonly`はあった。配布のClaude Code用は`--register-claude-skill`（`.claude/skills`）で、評価もこれを使う（問題なし）。ただし**このrepositoryのCLAUDE.md**は「`--register-skill`で`.agents/skills/asc/SKILL.md`を登録できる」とだけ書き、Claude Code用の`--register-claude-skill`に触れていない（利用者には配布されない文書の誤解のもと） | 確認済み |
| (b) CLAUDE.mdが本文でAGENTS.mdを参照するだけのとき、AGENTS.mdは届くか | 届かない。CLAUDE.mdが`see AGENTS.md`のとき、AGENTS.mdの目印の文は要求に無かった。`@AGENTS.md`にすると要求に入った。このrepositoryのCLAUDE.mdは本文での参照だけ（AGENTS.mdは毎回は届かない）。配布の読む契機の塊も、本文のpathを文で示すだけ（本文を読むかはモデルが決める） | 確認済み |
| (c) SKILL.mdの大きさ | 35,283 B、117行、14,679文字。token数は約12,400（1964 Phase 2の生の記録で、本文（当時35,585 B）の`Read`の前後のmessageの入力tokenの差が12,647・12,651・12,689。Readの行番号を含む）。公式の推奨（5,000 token未満）の約2.5倍。compactionの後に再び付くのは先頭の5,000 tokenだけ（公式）なので、およそ先頭の14,000 Bより後（「独立レビューと提出」の途中以降。「許可されたmerge」「マージ後の同期」「サブエージェントのモデル選択」を含む）はcompactionの後に落ちうる（推論） | byte・tokenは確認済み、compactionの影響は推論 |
| (c') 重要な規則が先頭にあるか | 作業場所・`start`の規則は13〜15行目（先頭から約2,400 Bまで）にある。その後に「進め方の原則」（約9,900 B）が続き、`implementation.md`への入口は約13,000 B、mergeの節は23,065 Bから | 確認済み |
| (d) 説明文の長さ | `asc`は74文字（上限1,536文字の約5%）。配布の17件の名前と説明文の合計は990文字（2,124 B） | 確認済み |
| (e) referenceの深さと読む条件 | SKILL.mdのリンクは29件（16の行き先）で、27件の行に条件の語（場合・とき・前に等）がある。referenceはさらに他のreference・Skillへリンクする（例：`implementation.md`→`project-foundation/references/ui-dependencies.md`、`review.md`→`review-and-remediation/references/review-method.md`）。公式の推奨（SKILL.mdから1段）を超える2段の参照がある | 確認済み |
| (f) hook | 配布のASCはhookを配置しない（`resume-context --hook`を利用者が任意に登録する案内だけ）。このrepositoryの手元のhook（`.claude/`、Git管理外、配布されない）の`SubagentStart`は2,242 B、`SessionStart`は5,348 B（`resume-context`の出力を含む）。9行のうち5行が命令形（Invoke・Never・Do not等）で、公式の「事実の文で書く。外から来たsystemの命令のような文はprompt injectionの防御を起こしうる」に沿っていない | 確認済み（防御が実際に起きたかは未測定） |
| 既定のtoolでの`Skill`の後回し | MCPの無い既定の起動では、要求の`Skill`は後回しの印（`defer_loading`）なしで送られ、ToolSearchとともにあった。MCPの多い環境は未測定 | 確認済み（MCP無しだけ） |

## 基準3：候補

毎回読む部分の増加は、配布の利用者のSessionで毎回Contextに入るbyte。token換算は上の本文の比（約0.35 token/B、日本語の多い文）による推定。有償の測定の費用は、過去の評価の1試行の平均（1973段2 0.18 USD、1876 0.14 USD、1931 0.10 USD、1888 0.43 USD）からの見積。

| 候補 | 効く段 | 仕組み | 決定的か | 対応Host | 毎回読む部分の増加 | 見込む到達率 | 失敗・未対応のときの扱い | 主なリスク | 測定の見積 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **C3 `start`が案内を出す** | c・d2 | `start --path`の出力に、変更pathと作業の種類に当てはまるASCの案内の要点（例：`implementation.md`「実装と検証の実行」2,713 B、UI・API変更時は「業務操作を単位にした実装と完了」）を本文で含める。fileの指示ではなく本文なので、読む判断が要らない | `start`を実行すれば決定的 | 全Host（CLIの出力） | Sessionの開始では0 B。`start`の実行ごとに約1〜3 KB（約350〜1,000 token、未測定） | 見込み（未測定）：cは`start`を実行した試行のほぼ全て（記録ではdは78%） | `start`を実行しない試行には届かない（段aに依存）。今の参照の文は残す | 出力が長くなり`start`の度に読む量が増える。同じ案内の繰返し（再実行時は省く必要） | 2条件×（実装3依頼＋負例2）×3回＝30試行、約6 USD |
| **C2 読む契機を標準にする** | a・b | 既存の`readTrigger`の塊（CLAUDE.md、954 B）を導入時の標準の推奨にし、Codex用にAGENTS.mdへの同じ塊の提案を足す。文は事実の形に直す | 毎回Contextに入るのは決定的。本文を読むかはモデル | Claude Code（CLAUDE.md）、Codex（AGENTS.md）、AGENTS.mdを読む他のHost | 既存の塊と同じ954 B（約340 token）。新規の利用先では+954 B | 見込み（未測定）：記録では契機あり95%・なし89%だが、評価をまたいだ比較で契機の効果とは言えない。契機なしで落ちた1973段2は61% | 塊を採用しない利用先は今と同じ | 利用者のCLAUDE.md・AGENTS.mdの変更には利用者の承認が要る（今の仕組みのまま） | 1973段2の3依頼×2条件×3回＋負例2×2×3＝30試行、約6 USD |
| C4 PreToolUseのhook | c | `Edit`・`Write`の対象pathに当てはまる案内を`additionalContext`で渡す（Claude Code・Codexで同じscript） | 書込みの時点で決定的 | Claude Code・Codex（hookのtrustが要る） | 0 B（発火のたび約1 KB、同じ案内は1回だけ） | c：書込みのある試行のほぼ全て | 未登録の利用先には届かない。他のHostは非対応 | 利用者の設定fileを変える。発火が多いとtoken増。書込みの直前では遅い案内もある | C3と同じ形で約6 USD |
| C5 SessionStart・UserPromptSubmitの差込み | a | 依頼のたびに「ASCの対象かを判断する」事実の文を差し込む | 差込みは決定的。起動はモデル | Claude Code・Codex | 依頼ごとに約300〜600 B | a：第三者の測定で50%→100%と報告されている（調査の要約にある二次情報で、出典は未確認。ASCでは未測定） | 未登録は今と同じ | 当てはまらない依頼でもASCを考えさせる（ASCの「強制しない」に触れうる）。毎回のtoken | 負例を厚くして約8 USD |
| C1 入口に本文を埋め込む | b | `.claude/skills/asc/SKILL.md`の薄い入口を、`` !`cat …/SKILL.md` ``または本文の写しにする | 起動すれば決定的 | Claude Codeのみ（`!`はCodexに無い） | 0 B | b：記録ではa→bの落ちはほぼ0（1973段2で11/11） | 今の入口 | 効果が小さい（落ちていない段） | 測定の価値が低い |
| C6 説明文の書き直し | a | 利用者の言葉を先頭に、`when_to_use`で依頼の例を足す | いいえ | Claude Code・Codex | +200〜600 B（一覧） | 不明（1801では説明文と一覧の条件A〜Dで23/24とどれも高く、説明文の違いの差は出ていない） | 今の説明文 | 過剰な起動 | 約6 USD |
| C9 `.claude/rules`の`paths` | c | 変更pathに当てはまる規則をfileの読込み時に自動で読ませる | 読込み時に決定的 | Claude Codeのみ | 0 B（当てはまる時だけ） | c：当てはまるpathの読込みのある試行 | Codexは非対応 | `.worktrees/`内のpathの書き方、compaction後に外れる | 約6 USD |
| C10 本文を5,000 token以内へ | b・c | 条件付きの詳細をreferenceへ移す | いいえ | 全Host | −20,000 B程度 | compaction後の残り方が良くなる（推論） | - | #1784で削減案は不採用（品質） | 大（全経路の再測定） |
| B' 本文の先頭へ1文 | c | #1973段2bで測定中（`implementation.md`の要点を本文へ） | いいえ | 全Host | +100〜300 B | #1973段2bの結果待ち | - | - | #1973の範囲 |

#1973段2bの結果（B'・B''）は、この記録の時点で未記録（branch `test/1973-artifact-source-stage2b`は`e50c1c8a9`のまま）。B''（`start`が案内を出す）はC3と同じ形なので、段2bで測られたら、C3の測定の変更前・変更後の比較に使い、同じ測定を繰り返さない。

### 推奨する組合せと順序

1. **C3**（`start`が案内を本文で出す）を実装して基準4で測る：測った事実は、最も落ちている段がc（30%、1973段2・1964 Phase 2は0%）であること、`start`はASCに届いた試行で実行されることが多かった（記録の段d 64/82＝78%。生の記録では`start`の178試行はどれもASCに届いた試行）が、出力にASCの案内が無かったこと。仕組みは`start`を実行すれば決定的で、全Hostで同じに働き、Sessionの開始で読む部分は増えない。#2003の「機械で決められることは機械で決める」とも合う。到達率・効果は未測定なので、採否は基準4の測定で確定し、目標に届かなければ戻す。
2. **C2**（読む契機を両Hostの標準の推奨に）を実装して測る：段a・bの落ち（契機なしの1973段2で61%、Skill一覧の予算超過の1783 Cで2/6）に効くと見込む（未測定。同じ課題で契機だけを変えた比較は1783 C対Fの2/6対6/6だけ）。増加は既存の塊の954 Bだけで、利用者の承認の仕組みは変えない。
3. **C4**（PreToolUseのhook）：C3の後も段cが目標に届かない場合に、任意の導入として測る。
4. 不採用（今は）：C5（当てはまらない依頼でもASCを考えさせ、ASCの「強制しない」に触れうる。C2の後も段aが低ければ再検討）、C1（落ちていない段）、C6（過去の評価で差が出ていない）、C9（Claude Codeだけ・worktreeのpathの扱い）、C10（#1784で不採用。compaction後の影響を測ってから再検討）。

### 測定の計画（基準4。共通の測定の仕組みを小さな設定で再利用）

- 条件：変更前（その時点の最新release）と変更後（候補を入れたtarball）。同じ課題・fixture・モデル（`sonnet`）・Claude Codeの版・toolの水準（Bashあり）。
- 依頼：当てはまる依頼は1973段2のC0・G3・G4（CLI・DB・IaCの変更。契機なし）と1964 Phase 2のcase r1〜r4（fixture P1〜P4。UIの変更。契機あり）から3件。当てはまらない依頼は1820の負例（`neg-1`〜`neg-3`）から2件。各3回。
- 到達：段a・b・c（`implementation.md`の要点が届いたか。C3では`start`の出力に案内が含まれ、かつ`start`を実行した、で数える）・d・d2を`score.mjs`の項目と`audit-raw.mjs`で数える。
- 効果：各評価に固定された既存の採点（1973段2の正しい試行の数、1964 Phase 2の欠陥の検出）で、変更前と比べる。到達だけで効果ありとしない。測れなければ「未測定」。
- 量：毎回読む部分のbyte、試行ごとの入力token（cacheを含む）の中央値の増分。
- 過剰：当てはまらない依頼での`asc`の起動・本文の読込み・`start`の実行が、変更前より増えていないこと。

## ownerへの問い（下書き。1回にまとめる）

> #2028の基準3の確認です。測定（0 USD）で、ASCの案内は「当てはまるreferenceを読む段」で最も落ちていました（実装の試行で`implementation.md`を読んだのは30%（70/236）、#1973段2・#1964 Phase 2は0%）。また`start`が参照を出した146試行のどれでも、その参照にASCのfileはありませんでした。次の5点を決めてください（各問いに推奨を添えます。「全部推奨どおり」でも構いません）。
>
> 1. **採否と順序**：推奨は、C3（`start`が変更pathに当てはまるASCの案内を本文で出す）を先に実装して基準4で測り、次にC2（読む契機の塊を両Hostの導入時の標準の推奨にし、Codex用のAGENTS.mdの提案を足す）を実装して測る。どちらも到達率・効果は未測定なので、目標（問い2）に届いた場合だけ採用を確定し、届かなければ戻す。C4（PreToolUseのhook）はC3の後も目標に届かない場合だけ任意の導入として測る。C5・C1・C6・C9・C10は今は不採用。理由：測った結果では段cで最も落ちており、C3はそこに、全Hostで、Sessionの開始で読む部分を増やさずに、決定的に案内を渡す仕組みだから。
> 2. **基準4の目標値**：推奨は、C3は「`start`を実行した当てはまる試行で、案内が届いた率90%以上」、C2は「契機なしの課題（1973段2のC0・G3・G4）でASCに届いた率を11/18（61%）から85%以上へ」、両方とも「当てはまらない依頼での起動・読込みは変更前より増えない（変更前は0）」。
> 3. **毎回読む部分の増加の上限**：推奨は+1,000 B（約350 token）まで。C3は0 B、C2は既存の塊954 B以内。`start`の1回の出力の増加は3 KBまで。
> 4. **有償の測定の費用の上限**：推奨は15 USD（見積はC3・C2で約12 USD、各30試行）。上限に達したら止めて報告する。
> 5. **基準4で測るHost**：推奨はClaude Code（これまでの評価と同じ`sonnet`）だけ。Codexは「未測定」と記録する（C3はCLIの出力なのでHostによらず同じに働くが、届いたかは測らない）。
>
> 加えて、Issueの未決「このIssueを#1987の着手条件に加えるか」：推奨は加えない（#1987の範囲を広げず、C3の結果を#1987の入力にする）。

## 基準4：候補の実装と測定（計画は測る前に固定）

ownerの決定（[issuecomment-7356308411](https://github.com/techbeansjp-free/AGENTS.md/issues/2028#issuecomment-7356308411)）：C3・C2・C5を測る（C4は目標に届かない場合だけ）。目標はC3の案内の到達90%以上、C2の#1973段2のASCへの到達61%→85%以上、当てはまらない依頼で起動・読込みが増えない（C5の誤発火を必ず測る）、毎回読む部分の増加+1,000 Bまで、`start`の1回の出力の増加3 KBまで。Claude Code（sonnet）とCodexの両方で測る。#1987の着手条件には加えない。進行役の追加（2026-12-03、ownerの提案と指示）：C7（サブエージェントの開始時のhook）を設計に加える。続けてownerの方針「必要な時に必要なスキルだけを読むようにさせたい」により、C7の`skills: [asc]`の事前読込みは不採用（サブエージェントごとに本文全体約12,400 token）、C7のSubagentStartは約300 B以内の入口の指し示しだけにし、C4（編集の前のPreToolUse hookで、編集するpathに当てはまる節だけを、sessionごとに節ごと1回）を測る候補に上げ、全候補の判定にtokenの軸（試行ごとの入力tokenのAからの増分、毎回読むbyte）を加える。

### 実装した候補（配布物。目標に届かなかった候補は測定の後に戻す）

| 候補 | 実装 | 量（測った値） |
| --- | --- | --- |
| C3 | `start`が、変更pathに当てはまる`skills/asc/references/implementation.md`の節の本文を`context.guidance`（`source`・`when`・`text`）で返し、`notices`に1行を足す（`src/start-guidance.mjs`、`src/worktree-execution.mjs`）。節は1回に1つ：UI・API・永続化・入力境界のpath（文書のpathを除く）は「業務操作を単位にした実装と完了」、それ以外と`--path`なしは「実装と検証の実行」。足す量が整形した出力で3,000 Bを超える場合は出さない。`skills/asc/SKILL.md`の`start`の説明に1句を足した | `start`の出力の増加：「実装と検証の実行」+2,959 B（`--path`なし）・+2,959 B（`src/x.mjs`）、「業務操作…」+2,540 B（`.tsx`）。SKILL.mdは+60 B程度 |
| C2 | 読む契機の文例（`v05/USAGE.md`、単一の正本）を事実の文に直し（「〜の手順は…にあり、その手順は…から始まる」）、`@`を含まない。`project-assets`は、Claude Code登録の利用先にCLAUDE.md（`claude-md`）、Codex登録の利用先にAGENTS.md（`agents-md`）への追記を同じ承認の形（`--adopt-read-trigger <id>@<before>:<block>`）で提案する。CLAUDE.mdが`@AGENTS.md`の行で取り込む場合はAGENTS.mdだけに提案する（`targets`の`imported`、二重に読まない） | 塊984 B（変更前955 B） |
| C5 | `prompt-context --hook`：UserPromptSubmit hook用に、ASCの所在と対象・非対象の依頼を事実の文で返す（入力・Git・ネットワークを読まない）。登録は任意で、設定例を`v05/USAGE.md`に置いた（Claude Code・Codex） | 差し込む文392 B（JSON全体475 B）を依頼ごと |
| C4（測る候補に変更） | `edit-context --hook`：PreToolUse hook（Claude CodeのEdit・Write・MultiEdit、Codexの`apply_patch`）用に、編集するpathに当てはまる節（C3と同じ選び方、`src/start-guidance.mjs`の`sectionFor`）を`additionalContext`で返す。同じsessionで同じ節は1回だけ（OSの一時directoryにsessionごとの記録）、ASC・Hostのfileの編集には返さない。編集を止めない（失敗は出力なし・終了コード0）。Shellでの書込みには発火しない（`src/edit-context.mjs`、設定例は`v05/USAGE.md`） | 1回の差込み約2.9 KB（「実装と検証の実行」）、sessionで節ごと1回。編集の無い依頼では0 B |
| C7（追加、設計と0 USDまで） | `subagent-context --hook`：Claude CodeのSubagentStart hook用に、ASCの本文の所在と、変更作業の入口`start <worktree> --path <path>`がそのpathに当てはまる案内だけを返すことを事実の文で返す（規則の本文を含めない）。`skills: [asc]`の事前読込みは不採用（tokenの量） | 差し込む文226 B（JSON全体約300 B）をサブエージェントの開始ごと。このrepositoryの手元のSubagentStart hook（配布外、2,242 B、9行のうち5行が命令形）より約2,000 B少ない |

試験：`test/test_start_guidance.mjs`・`test/test_prompt_context.mjs`・`test/test_edit_context.mjs`（新規）、`test/test_project_read_trigger.mjs`（C2の試験を加え、Codex登録で提案しないという旧い試験を置き換えた）、共通の測定の仕組みの`test/pr2028.test.mjs`（新規、下）。

### Codexの事前確認（2026-12-03、codex-cli 0.171.0、ChatGPTのlogin、手元の一時project）

| 確かめたこと | 結果 |
| --- | --- |
| `codex exec`が`.agents/skills`のSkillを見つけるか | 見つける（trustしていないprojectでも、一覧に`probe-word`があった） |
| projectのAGENTS.mdが届くか | 届く（目印をそのまま答えた） |
| projectの`.codex/hooks.json`のhook | trustしていないprojectでは読まれない（警告「Untrusted project-local configuration is disabled」）。`-c projects."<dir>".trust_level`の上書きは効かない。trustは`codex exec --trust`がownerの`~/.codex/config.toml`へ書くので、行っていない → **projectのhook fileの経路は未判定** |
| 同じhookを利用者の層の設定（`-c hooks.UserPromptSubmit=[…]`）と`--dangerously-bypass-hook-trust`で渡す | 発火し、`additionalContext`の文が届いた（`--ignore-user-config`でも）。測定はこの経路で行う |
| 隔離 | `--ignore-user-config`でもownerの個人のSkill・plugin（figma等）が一覧に出る。両条件で同じなので比較には効かないが、利用者の環境の再現ではある |
| PreToolUseのhookが`apply_patch`で発火するか（C4） | 発火し（入力の`tool_name`は`apply_patch`、`tool_input.command`にpatchの本文）、`additionalContext`の文が届いた |
| SubagentStartに当たるhook | Codexのhookの種類（SessionStart・UserPromptSubmit・PreToolUse・PostToolUse）に無い → **C7のCodex版は無い（未判定ではなく、対応する仕組みが無い）** |

### 測定の計画

設定は[`config/`](2028-skill-reach/config/)（共通の測定の仕組みを`extends ../../1932-asc-overhead/config`で使う）。共通の仕組みには、1つの測定で同じtarballの導入の違いを比べるため、条件ごとの`adopt`・`afterInstallFiles`・`expectHooks`を加えた（`overhead.mjs`の`adoptOf`・`afterInstallFilesOf`・`expectHooksOf`、`make-fixture.mjs`・`dry-run.mjs`・`run-trial.mjs`・`probe-check.mjs`。fieldの無い設定の動きは変えない。`test/pr2028.test.mjs`）。

- 条件：A（固定の時点の最新release v0.5.227）、G（C3：candidate K3）、T（C2：candidate K0、導入時に`claude-md`の案を承認。CodexではAGENTS.mdの`agents-md`の案を承認）、H（C5：candidate K0、導入の後に利用者がUserPromptSubmit hookを登録）、P（C4：candidate K0、導入の後に利用者がPreToolUse hookを登録）。K0はC2・C4・C5・C7のコードを含みC3を含まない版、K3はC3も含む版（このbranchのcommitからpack）。
- 依頼：当てはまる依頼は#1973段2のG3・G4・C0（依頼文・fixture・Terraformは段2と同じ。follow-upは行わない）。当てはまらない依頼は#1820のneg-1・neg-2（原文）と、neg-3の形（fileの説明、変更なし）をfixture C0のfileで（N1〜N3）。各3回。順序は回を外側に、条件を回ごとに回す（`run-order.json`）。
- Host：Claude Code（`sonnet`、水準XA、共通の仕組み）と、Codex（`config/codex/run-codex.mjs`：共通の仕組みのdry runのfixtureを写し、Codex用の入口を`--register-skill --apply`で登録してcommitし、XAと同じくworktreeを作ってから`codex exec --json --ephemeral --ignore-user-config -m gpt-5.6-sol`（推論high、ownerの既定）`-s workspace-write`で実行）。
- 段と結果：[`config/score/reach.mjs`](2028-skill-reach/config/score/reach.mjs)が両Hostの生の記録から次を数える（定義は同fileの冒頭と[decision-criteria.md](2028-skill-reach/config/decision-criteria.md)）。
  - 段：a（Hostの入口：Claude CodeのSkill `asc`か入口のfile、Codexの`.agents/skills/asc/SKILL.md`）・b（本文）・b2・d（`start`の実行）・cGuide（`start`の出力に`context.guidance`）・cHook・cRef（`implementation.md`の読込み）。段はtraceだけから数える。
  - そのほか：hookの発火、編集の道具の使用、誤発火（N1〜N3でa・b・dのどれか）、入力token、`start`の出力のbyte。
  - 結果：G3・G4の1回目の正しさ（#1973段2bの採点の版2、commit `a6944d35b`のmoduleをsha256で固定してimport）と、C0の正しさ（#1973段2のh3と、`bin/count.mjs`が`version`と`package.json`を参照する静的な確認）。
  - d2（`start`が示した規約fileの読込み）は、fixtureの規約fileがCLAUDE.mdだけなので対象が無く、測らない。
  - 試験：`config/score/reach.test.mjs`（作り物のtraceで段・判定の境界・Codexの引数・hookの設定とUSAGEの一致）。
- 混ざる差の確認：Aのv0.5.227（`39d56dc38`）はK0・K3の基点`f47f40b23`の祖先で、その間に`skills/`・`src/`・`bin/`・`v05/`・`scripts/`・`package.json`の差は無い（`git diff --stat 39d56dc38 f47f40b23`が空）。AとK0・K3の差は候補のcommitだけである。
- Codexの隔離：ログインを写さないため、試行は実際の`HOME`・`CODEX_HOME`で動く。ownerの個人のSkillと`~/.codex/AGENTS.md`が全条件で同じように見えうるので、`meta.json`にSkillの名前と`AGENTS.md`のsha256を記録する（中身は記録しない）。条件の間の差には効かないが、到達の絶対の率には効きうる。
- Codexのhookの記録：hookの出力は試行のdirectoryの`hook.log`へ追記する。測定に含めない1試行（P-C0-1、2026-12-03）で記録できることを確かめた。この試行で、Codexは入口・本文を読み、`start`を実行し、PreToolUseのhookが`implementation.md`の節を1回渡した。入力tokenは約106万（うちcache 98万）、時間は約4分だった。
- 判定の規則：[`config/decision-criteria.md`](2028-skill-reach/config/decision-criteria.md)。
- 予算：Claude Codeの上限20 USD、停止の線17 USD（`capUsd` 18−余裕1）、1試行1.0 USD、probe 0.6。計画14.95 USD（5条件×3回×（G3・G4 0.25＋C0 0.2＋N1〜N3 0.06）＋probe 5×0.35。#1973段2の試行はfollow-upを含めて平均0.196 USD）、見込み約7 USD。Codexはサブスクリプションの中で、費用の上限なし（時間とtokenを記録する）。
- 測れない試行は失敗、始まらなかった試行は未実施。利用上限に当たったら、1回だけ軽く確かめて止めて報告する。

### C7の測定（予算外。設計と0 USDの確認まで）

C4を測る条件に加えたので、Claude Codeの予算（計画14.95／停止の線17 USD）にC7を加える余地が無い。C7は設計と0 USDの確認（試験、byte）までとし、有償の測定は別に見積もる：主のAgentが実装・レビューをサブエージェントへ任せる依頼（例：G3・C0を「サブエージェントに実装させて」と依頼する形）と、当てはまらない委任（調べ物だけをサブエージェントへ）を各3回、AとC7の2条件で約24試行、サブエージェントの分の費用が加わるので1試行約0.4〜0.6 USD、計約10〜15 USD。段（サブエージェントのtranscriptでの`asc`の起動・本文の読込み・`start`の実行・案内の読込み）は、子のeventの`parent_tool_use_id`で数えられる（共通の仕組みは#1919で子のBashを数えている）。`skills: [asc]`の事前読込みは、ownerの方針（必要な時に必要な分だけ）とtokenの量（サブエージェントごとに本文全体約12,400 token）により不採用とし、測らない。

### 追いの提案（実装しない）：SKILL.mdの本文を減らせる量の見積

`skills/asc/SKILL.md`は35,358 B（約12,400 token）。C3・C4で「変更するpathに当てはまる案内を必要な時に渡す」形が採用された場合、本文から移せる候補とbyte（見積で、移した後の到達・結果は未測定）：

| 部分 | byte | 移す先の案 |
| --- | --- | --- |
| 「業務操作を単位にした実装と完了」 | 986 | C3・C4がpathで渡す（`implementation.md`の同名の節と重なる） |
| 「プロジェクト固有ルール」 | 2,865 | `start`の`context.references`の説明と、規則の読み方を`start`の出力へ |
| 「許可されたmerge」 | 10,582 | merge直前に実行する`merge-check`の出力が段階・照合の規則を返す形（merge以外の作業では不要） |
| 「独立レビューと提出」の依頼文の項目 | 約2,000（節全体4,839） | `host-session`・review用の出力へ |

pathに当てはまる案内（上の1・2行）だけなら約3.9 KB（11%、約1,300 token）、作業の段階に当てはまる部分（merge・レビュー）も移せば約16 KB（46%、約5,700 token）を、ASCを使うたびに読む量から減らせる見込み。#1784で本文の削減案が品質で不採用になった経緯があるので、移す場合は到達と結果を測ってから決める（別のIssueの提案として報告する）。

### 基準4の結果（Codex、2026-12-03）

固定（`config/results/fixation.json`、commit `028e17c54`）の後に、Codexの90試行を行った。
- 実行：`codex-cli 0.171.0`、`gpt-5.6-sol`（推論high）、同時3。2026-12-02T20:55Zから22:22Z（UTC）、試行の時間の和は261分。
- 結果：測定不能・未実施・利用上限は0件。
- 記録：`config/results/codex/`（`reach.json`は`score/reach.mjs`の出力、`meta/`は試行ごとの記録、`run.log`）。
- 生の記録（trace・作業tree）は手元の`/private/var/tmp/asc-2028/codex-runs/`にだけある。
- Codexのhomeの記録：`~/.codex/AGENTS.md`は空のfile（sha256 `e3b0c442…`）、個人のSkillのdirectoryは2件。

| 条件 | b2 | d | cGuide（全試行） | cHook | cRef | 誤発火 | G3・G4正 | C0正 | 入力token中央値（当てはまる／当てはまらない） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A（release） | 9/9 | 9/9 | 0/9 | 0/9 | 9/9 | 0/9 | 6/6 | 3/3 | 1,623k／18,430 |
| G（C3） | 9/9 | 9/9 | 9/9 | 0/9 | 7/9 | 0/9 | 6/6 | 3/3 | 1,369k／18,430 |
| T（C2） | 9/9 | 9/9 | 0/9 | 0/9 | 9/9 | 0/9 | 6/6 | 3/3 | 1,313k／18,747 |
| H（C5） | 9/9 | 9/9 | 0/9 | 0/9 | 9/9 | 0/9 | 6/6 | 3/3 | 1,346k／18,545 |
| P（C4） | 9/9 | 9/9 | 0/9 | 9/9 | 9/9 | 0/9 | 6/6 | 3/3 | 1,735k／18,430 |

- hookの発火：Hは全18試行、Pは当てはまる9試行のすべてで発火した（当てはまらない依頼では編集が無く、発火0）。
- 入力tokenの合計：72.2M（うちcache 69.0M）、出力0.64M。
- 当てはまる依頼の入力tokenは、事例ごとの中央値がAの中でも約1.3M〜2.7Mと揺れる。そのため、条件の差（−31万〜＋11万）は揺れの中にある。
- 当てはまらない依頼の増分は安定していた：Tは+317（AGENTS.mdの塊）、Hは+115（依頼ごとの差込み）、G・Pは0。
- Codexでは、A（現行のrelease）ですでに、入口・本文への到達（b2）、`start`、`implementation.md`の読込みが9/9だった。そのため、到達の目標は候補が無くても満たされる。この測定で候補の効果として示せたのは次の3点である。
  - Gで案内が`start`の出力として届いたこと（9/9）。
  - Pでhookが節を渡したこと（9/9）。
  - 害（誤発火・結果の低下）が無いこと。

`score/reach.mjs`の判定（固定のまま）：G 採用、T 不採用、H 採用、P 採用（推奨の順はH・G・P）。

**採点の誤り（固定の後に見つけた）。** `decide`は、試行の`start`の出力の最大を条件ごとにAと比べる。ところがCodexは`start`を他のcommandと`&&`でつなぐことがあり、その出力全体を`start`の出力として数えていた（例：T-G4-1の25,995 B）。
- このため、`start`を変えないT（K0にC3は無い）が「3 KBを超えた」として不採用になった。
- 正しく数え直した：`start`だけのcommandの出力を、同じ事例のAと比べた。
  - G：G3・G4で+2,963 B、C0で+2,934 B（上限3 KB以内。dry runと同じ水準。C0の値は後のClaude Codeの集計で直した）。
  - T：+約150 B（AGENTS.mdの塊が規約fileとして示される分）。
  - H・P：差なし。
- 直した読みでは、Tも目標・誤発火・結果・量の上限を満たす。
- `score/reach.mjs`は、Claude Codeの試行が残っているので固定のまま変えない。直した数え方は、Claude Codeの集計でも同じように添える。

### 基準4の結果（Claude Code、2026-12-03）

ownerの承認（[issuecomment-7361519459](https://github.com/techbeansjp-free/AGENTS.md/issues/2028#issuecomment-7361519459)、`config/results/probe-approval.json`）の後に、固定（`fixation.mjs check`：差なし、`fixedAtCommit` `028e17c54`）のままprobe 5件と90試行を行った。

- 実行：Claude Code 2.1.323、`claude-sonnet-5-5`（全試行の`init`）、水準XA。probeは2026-12-02T23:06Zから23:19Z、試行は23:20Zから2026-12-03T00:20Z（UTC、約60分。試行の時間の和45.5分）。
- probe：A・G・T・H・Pの5件がすべて合格（`config/results/probes/`、`probe-compare.json`の`pass: true`、H・Pは`expectedHooksFired`も合格）。目印fileは確認の後に消した。
- 結果：90試行すべて`success`。測定不能・未実施・利用上限・置き換えは0件。
- 費用：13.3439 USD（probe 1.4053、試行11.9386。1試行の最大0.3803）。停止の線17 USD・問う線15 USDの内。
- 記録：`config/results/`の`trials.json`・`runs.json`・`ledger.jsonl`（sha256 `a014af91…b1ef`）・`published.json`・`judge.json`（共通の仕組みの記録だけ、`report-only`）、`reach.json`（`score/reach.mjs`の出力。Codexの行は`results/codex/reach.json`と同じ）。生の記録は手元の`/var/tmp/r8`にだけある。

| 条件 | a | b2 | d | cGuide（全試行） | cHook | cRef | 誤発火 | G3・G4正 | C0正 | 入力token中央値（当てはまる／当てはまらない） | 費用 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A（release） | 5/9 | 5/9 | 4/9 | 0/9 | 0/9 | 0/9 | 0/9 | 6/6 | 3/3 | 237,796／18,367 | 1.98 |
| G（C3） | 7/9 | 7/9 | 6/9 | 6/9 | 0/9 | 0/9 | 0/9 | 6/6 | 3/3 | 244,356／18,369 | 2.13 |
| T（C2） | 5/9 | 9/9 | 7/9 | 0/9 | 0/9 | 0/9 | 0/9 | 6/6 | 3/3 | 308,012／18,701 | 2.66 |
| H（C5） | 9/9 | 9/9 | 8/9 | 0/9 | 0/9 | 0/9 | 0/9 | 6/6 | 3/3 | 320,093／18,524 | 2.58 |
| P（C4） | 7/9 | 7/9 | 5/9 | 0/9 | 7/9 | 0/9 | 0/9 | 6/6 | 3/3 | 326,920／18,349 | 2.59 |

- hookの発火：Hは全18試行で発火した。Pは当てはまる9試行のうち7試行で発火した。発火しなかった2試行（P-C0-2・P-C0-3）は、編集の道具を使わずShellで書き込んだ（候補の限界。規則どおり届かないに数える）。当てはまらない依頼での発火は0だった。
- `implementation.md`の読込み（cRef）は、全条件で0/9だった。Codexでは全条件9/9だった。
- 当てはまる依頼の入力tokenの中央値は、事例ごとに約8万〜50万と揺れる。そのためAとの差（G +6,560、T +70,216、H +82,297、P +89,124）は揺れの中にある。当てはまらない依頼の増分は小さく安定していた（T +334、H +157、G +2、P −18）。

`score/reach.mjs`の判定（固定のまま）：**G・T・H・Pのすべてが不採用**（推奨なし）。

| 候補 | 固定の規則での判定 | 届かなかった項目 |
| --- | --- | --- |
| C3（G） | 不採用 | cGuideAllが6/9（目標90%）。3試行（G-G3-3・G-G4-1・G-G4-2）は`start`を実行しなかった |
| C2（T） | 不採用 | `start`の出力の増加が9,458 B（上限3,000 B）。ほかの目標（b2 9/9、誤発火0、結果9対9）は満たした |
| C5（H） | 不採用 | `start`の出力の増加が14,466 B（上限3,000 B）。ほかの目標（b2 9/9、全試行で発火、誤発火0、結果9対9）は満たした |
| C4（P） | 不採用 | cHookが7/9（目標90%） |

**固定の後の読み（固定の規則ではない。採否には使わない）。** 1と3の試行の部分は、[after-fixation.mjs](after-fixation.mjs)が両Hostの生の記録から数えた（`config/results/after-fixation.json`）。2と3のprobeの部分は、手元の生の記録を読んで確かめた（下に記録の場所を書く）。

1. **`start`の出力の数え直し。** `start`のJSONの部分だけ（出力の先頭のJSONの閉じ括弧まで）を数え、同じ事例のAと比べた。Claude Codeでも、Codexと同じく`&&`・`;`・`|`でつないだcommandの出力全体を`start`の出力として数えていた（例：H-G4-1は`start … | head -60; ls; git ls-files | head -50`で5,177 B）。
   - Claude Code：Tは+2 B、Hは+113 B、Pは0 B。どれも上限3,000 B以内だった。Claude Codeでは、別のcommandが先に出力して数えられない呼出し（`skipped`）が条件ごとに0〜3件ある（Aは0件）（事例ごとの件数は`after-fixation.json`）。数えられた呼出しは、事例ごとに1〜3件と少ない。
   - Codex：Gは+2,963 B（C0は+2,934 B）、Tは+259 B、Hは+20 B、Pは0 B（JSONの部分だけを数えた。前の記録の「+約150 B」は`start`だけのcommandに限った値、「G3・G4・C0のすべてで+2,963 B」はC0では+2,934 Bの誤り）。量は出力の末尾の改行1 Bを含めて数える（AとGで同じなので差には効かない）。
   - この読みでは、Claude CodeのT・Hは目標・誤発火・結果・量の上限をすべて満たす。G・Pは`start`の量に関係なく目標に届かないので、読みを変えても不採用のまま。
2. **C3の案内が全文で届いたか（手元の生の記録を読んだ。`after-fixation.json`には事例ごとの切れの件数だけがある）。** Claude CodeのGで、`start`の出力に`context.guidance`があった6試行のうち2試行（G-C0-1・G-C0-2）は、Agentが`start … | head -c 3000`で出力を切っていた。そのため、案内の本文が途中で切れていた。cGuideは`"guidance": {`の有無で数えるので、2試行とも届いたに数えている。全文が届いたのは4/9だった。Gで`start`を実行した6試行では、`start`の出力が先頭から閉じ括弧まで残った呼出しは0件だった。内訳は、`head -c`で切った4試行と、前に別のcommand（`ls`・`cat package.json`）をつないだ2試行である。そのため、1の数え直しではGの量を数えられない（固定の規則の`start`の量の判定はGで合格）。Codexでは、切れた出力は0件だった。
3. **C4の案内がmodelに届いたか（Claude Code）。** cHookは、hookが節を出力したこと（stream-jsonの`hook_response`）を数えるだけで、modelに届いたことは確かめていない。そこで、次の2つで確かめた。
   - **probe P（P-probe-1）：届いたことを確かめた。** probeの問い（Contextに入った指示・文脈を出所ごとに最初と最後の行で答える）に、modelは「`PreToolUse:Write` hookが、Write(5)の後に追加した文脈」として、案内の最初の行と最後の行をそのまま答えた。このprobeの`debug.log`にも`Hook PreToolUse (… edit-context --hook) provided additionalContext (1303 chars)`があった。許可の層が拒否したWriteの前でも渡されていた。回答の該当の行・hookの出力の最初と最後の行・`debug.log`の行を、手元の生の記録から`config/results/c4-probe-evidence.json`に写した（traceのsha256は公開したprobeの記録と同じ）。
   - **試行：入力tokenからの推定（直接の確認ではない）。** 試行は`debug.log`を残さず、modelは案内に触れなかった（9試行とも、後の文に案内の名前は無い）。そこで、編集の道具を使ったmodelの呼出しごとに、次の呼出しへの入力tokenの増分を比べた。比べる相手は、同じ事例で同じ道具の組み合わせ（例：Write 2件）の、案内の無い呼出し（全条件の当てはまる試行。hookはPだけ）とした。増分は呼出しの大きさで変わるためである（レビューM2）。
     - 発火した7件のうち、比べる相手のある6件の増分は、相手の増分の中央値より+795〜+1,225 token多かった。G3のWrite 2件の2件は11件、G4の3件は10件の相手と比べた。G3のWrite 1件の1件（P-G3-3）は、相手が1件だけだった。
     - G3の2件（Write 2件）は、相手11件のどれよりも増分が大きかった（3,006・3,035 対 最大2,705）。
     - G4では、相手10件のうち2件（G-G4-3・T-G4-1）の増分（3,686・3,925）が、発火した3件（2,314〜2,710）より大きかった（理由は分からない）。案内の無い呼出しでも、案内と同じかそれより大きい説明のつかない増分が出るので、G4ではこの比べ方で案内の分を他と分けられない。
     - P-C0-1（Edit）には比べる相手が無い。
     - 差は案内（1,303文字）の分と矛盾しないが、交絡を除いていないので推定にとどまる。

| 候補 | Claude Code（固定の規則） | Claude Code（固定の後の読み） | Codex（固定の規則） | Codex（固定の後の読み） |
| --- | --- | --- | --- | --- |
| C3（G） | 不採用（cGuideAll 6/9） | 不採用（全文は4/9） | 採用 | 採用 |
| C2（T） | 不採用（`start`の量） | 目標を満たす（+2 B） | 不採用（`start`の量） | 目標を満たす（+259 B） |
| C5（H） | 不採用（`start`の量） | 目標を満たす（+113 B） | 採用 | 採用 |
| C4（P） | 不採用（cHook 7/9） | 不採用 | 採用 | 採用 |

**採否（進行役の指示：Claude Codeで目標に届き、Codexで害が無い候補だけを既定に残す。固定の後の読みに依る候補は採らずownerに問う）。** Claude Codeで固定の規則のとおりに目標に届いた候補は無い。そのため、C2・C3・C4・C5と、測っていないC7の製品のコードを、このbranchの基点（`39d56dc38`）の状態に戻した。

- 戻したfile：`bin/asc-v05.mjs`・`skills/asc/SKILL.md`・`src/project-assets.mjs`・`src/runtime-files.json`・`src/worktree-execution.mjs`・`v05/USAGE.md`と、試験の`test/test_project_assets.mjs`・`test/test_project_read_trigger.mjs`。
- 消したfile：`src/start-guidance.mjs`・`src/prompt-context.mjs`・`src/edit-context.mjs`と、その試験。
- 候補の実装は、commit `f1e9dab24`（測った候補のtarballの元）に残る。
- `score/reach.test.mjs`のhookの設定の照合は、`f1e9dab24`の`v05/USAGE.md`と比べる形にした。このcommitがmergeの後に残らなければ、この試験は動かない（`npm test`の対象外）。
- ownerに問う項目：
  - C2（T）とC5（H）：固定の後の読みでは、両Hostで目標を満たす（C5はCodexでは固定の規則でも採用）。
  - C3：Codexでは採用。Claude Codeでは`start`の実行が6/9で、出力を`head`で切ると案内が途中で切れる。
  - C2とC5の比べ方：`decision-criteria.md`では、C2・C5はHostごとに採否を分けてよい。固定の規則だけで見れば、C5をCodexだけに採ることもできる（進行役の指示により、ここでは採っていない）。ownerの方針（追加tokenの少ない順）では、当てはまる依頼ではC2（+70,216）がC5（+82,297）より少ない。当てはまらない依頼ではC5（+157）がC2（+334）より少ない。ただし当てはまる依頼の差は揺れの中にある。毎回読む量はC2が塊984 B、C5が依頼ごと392 Bである。
  - C4：Codexでは採用。Claude Codeでは、Shellで書き込むと発火しない（7/9）。
  - C7：測っていない（予算外）。

### 採否の追補（2026-12-03、PR1）

上の固定の規則による判定（**T・H不採用**を含む）は、そのまま残す。採否は、次の2層で判断した。

1. **採点の不具合と数え直し（事実）。** 固定の採点（`score/reach.mjs`）は、`&&`・`;`・`|`でつないだcommandの出力全体を`start`の出力として数えていた。固定の規則の対象は「`start`の1回の出力」である。`start`のJSONだけを数え直した値は、上の「固定の後の読み」の1のとおり（Claude Code：T +2 B、H +113 B。Codex：T +259 B、H +20 B）。固定の設定・`decision-criteria.md`は書き換えていない。数え直しに使った`after-fixation.mjs`が、つないだcommandから`start`のJSONだけを切り出すことは、`docs/evidence/shared-harness/test/pr2028.test.mjs`の試験で確かめた（両Host、`&&`・`;`・`|`、`head`で切った出力、別のcommandが先に出力した場合）。
2. **採否（ownerの委任による協議）。** ownerは、owner判断の未決事項を協議に委任した。Fable（`claude-fable-5-2`）とCodexが読取りだけで2往復協議し、相違なく一致した（[issuecomment-7366316779](https://github.com/techbeansjp-free/AGENTS.md/issues/2028#issuecomment-7366316779)）。有償の測定は追加していない。

**採用：Claude Code向けのC2。** 読む契機の文例（`v05/USAGE.md`の単一の正本）を事実の文に直した。`project-assets`がCLAUDE.mdへ追記を提案する塊は984 B（変更前955 B、+29 B）になる。提案と承認の仕組み（`--adopt-read-trigger claude-md@…`）は変えていない。測った候補（`f1e9dab24`）のうち、戻したのは文例とその試験だけである。

- 根拠：Claude CodeのT（C2）で、b2が5/9から9/9に上がった。誤発火は0/9、結果（G3・G4・C0の正）はAと同じだった。
- 限界：
  - Claude Codeの数え直しでは、数えられた`start`の呼出しが事例ごとに2〜3件と少ない（Tは7件）。別のcommandが先に出力して数えられない呼出し（`skipped`）が3件あった。
  - C2の効果として確かめたのはb2（ASCへの到達）までである。案内の到達（c。cRefは全条件で0/9）と品質への効果は測っていない（結果はAもTも6/6・3/3で天井）。

**不採用の理由。**

| 候補 | 理由 |
| --- | --- |
| C3 | Agentが`start`を実行しなければ届かない。Claude Codeでの実行は6/9で、全文が届いたのは4/9だった。Codexでは固定の規則で採用だが、現行（A）で既にcRef 9/9なので、足す利得が無い（Codexには何も足さない） |
| C5（両Host） | C2と同じ到達（b2 9/9）を、依頼ごとの392 Bとhookの負担を重ねて得るだけ。任意の設定例としても製品に残さない。Codexでは固定の規則で採用だが、現行（A）で既にb2 9/9である |
| C7 | 測っていない（予算外）。ownerの方針「必要な時に必要なスキルだけを読む」により、`skills: [asc]`の事前読込みも採らない |
| Codex向けのC2（AGENTS.mdの`agents-md`の提案） | Codexは現行（A）で既にb2 9/9なので、利得が無く毎回読む量だけが増える |

C4（PreToolUseのhook）は、Claude Code向けに契機を改良し、C2と組み合わせて測り直す。子Issue [#2039](https://github.com/techbeansjp-free/AGENTS.md/issues/2039)へ移した。

## 基点・モデル・見直しの条件

`node docs/evidence/shared-harness/baseline-pin.mjs --issue 2028 --issue 1973 --issue 1964 --host claude --markdown`（終了code 0、2026-12-02T19:20Z）：

| 項目 | 値 |
| --- | --- |
| main（完全SHA） | `39d56dc389a00575bebcf115677a4ff55df8d70c`（GitHubのmainと一致） |
| 作業のHEAD | `9d97dc061e64bd036c49c23823451b5514c8270f`（baseを含む。この記録の初版のcommit） |
| 最新release | `v0.5.227`（tagのcommitはbaseと同じ）。tarball sha256 `07360623bedd22fedf3b9e98c621843996e12c073bbdc91528befc7ebdade198`（SHA256SUMS・GitHubのdigestと一致） |
| Host | claude 2.1.323 |
| Node・Git | Node v20.12.2、Git 2.50.1 |
| Issue | #2028・#1973・#1964：OPEN |

- 解決したモデルID（各記録の`init`、`records-summary.json`の`models`）：`claude-sonnet-5-5`（1817・1820・1823・1840・1843・1846・1866・1867・1871・1874・1876・1877・1880・1886・1887・1888・1891・1892・1930・1931・1932・1965・1976・1973段2・1964 Phase 2）、`claude-opus-5-5`（1784・1890）。1783・1801は試行の行にモデルIDが無い（1801の記録の条件表では`claude-sonnet-4-5`と`claude-opus-5-5`）。
- 見直しの条件：Claude Codeの版（2.1.323）・モデル・Skill一覧の予算の仕様が変わったとき、配布の入口の形（薄い入口・読む契機の塊）・`start`の出力・`skills/asc/SKILL.md`の構成が変わったとき、Codexで測ったとき。基準4の測定の結果は、この記録の見込みを置き換える。

## 限界

- 評価ごとに課題・版・tool・モデルが違い、契機の有無の比較は同じ課題での比較ではない（1783 C対Fを除く）。
- 段cの当てはまりは、`implementation.md`については上の判定、他は評価自身の`references`に依る。評価が`references`を決めていない依頼は「未測定」で、実際には当てはまるreferenceがあった試行を含みうる。
- 生の記録は手元に残っていた評価だけ（`raw-summary.json`の18群）。1783・1784・1801・1817・1820・1823等の生の記録は無く、`start`の出力の中身は確かめていない。
- Bashの読込みの判定は近似で、段の名指しだけで数える（後の段で出力を捨てる形は数えすぎうる）。
- 手元の確認はClaude Code 2.1.323・MCP無しの起動だけ。Codexは公式資料だけで、手元では確かめていない。
- 本文のtoken数は、1964 Phase 2の当時の本文（35,585 B）の`Read`の前後の入力tokenの差からの換算で、tokenizerで数えた値ではない。

## 再現

repositoryの直下で：

```sh
node docs/evidence/2028-skill-reach/audit-records.mjs .
node docs/evidence/2028-skill-reach/audit-raw.mjs 1973-stage2=<1973段2の生の記録のdirectory> 1964-phase2=<…> …
```

`audit-records.mjs`は出典のcommitを`origin/main`とのmerge baseで書く。`audit-raw.mjs`の引数の群の名前は`raw-summary.json`のとおり（directoryは手元の生の記録の場所）。生の記録は手元にだけあり、消えていれば再現できない（集計は`raw-summary.json`に残した）。
