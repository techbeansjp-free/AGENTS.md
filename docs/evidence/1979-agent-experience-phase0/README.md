<!-- evidence-summary: Hurdle（0.5.0、`acd0e7a`）と`shared-harness`の照合（main `af84df79`、v0.5.208。Phase 0）：Task・Check・Guard・Judge・Run Trust・Authority・改変検出に相当する機構は既存にあり、新しい有料評価とHurdleの導入は不要と推奨（ownerの受入れ待ち）。表示の不足1件（比較型の`verdictOf`が`not-judged`のとき本体の合否を出さない。過去の発生0件）は現行維持を推奨。CLIの誤操作・復旧は観測の手段が無く未確認。モデルの評価試行なし、0 USD -->
# Agent Experienceと評価の信頼性：既存の評価基盤とHurdleの照合（#1979、Phase 0）

開発時の検証資料であり、配布対象に含めない。記載のcommit・版に対する記録で、現行仕様の正本ではない。

モデルの評価試行は行っていない（有料の評価は0回、0 USD）。作業には次のモデルを使い、その費用は通常の作業費用に含まれる。

- 作業者：`claude-opus-5-5`
- 調査を手伝ったサブエージェント3つ：Claude Codeの別名`sonnet`（解決したIDは記録していない）
- 独立レビュー：`claude-opus-5-5`

## 結論

**推奨：新しい有料評価は行わない。Hurdleは導入しない。評価の仕組みは現行のままとする。** これはownerの受入れ待ちで、回答があるまでは仮置きである（[8. ownerへの問い](#8-ownerへの問い)）。

- **Hurdleとの対応**
  - Hurdleの主な概念（Task、Condition、Check、Guard、Judge、Run Trust、Evaluation Authority、Evidence）には、既存の`shared-harness`に対応する機構がある。多くは機械で強制され、過去の評価で実際に使われている（[3. 対応表](#3-hurdleとasc現行の対応表)）。
  - Hurdleにあって現行に無いものは2つ。並列実行と、headlineの状態を表す単一の語彙である。どちらも、無いことによる失敗は記録で観測していない。
- **Agent Experience**
  - Skillの発見、読込み、判断、実行、成果は、既存の評価が段階を分けて測っている（#1783、#1823、#1888、#1976）。「読込みに成功しても成果は保証されない」ことも観測済みである（[4. Agent Experience](#4-agent-experienceの既存の観測)）。
  - CLIの誤操作と復旧は、既存の評価に観測の手段が無く、**未確認**である。測っていないので「失敗が無い」とは言えない。直したい失敗の仮説が立たないため、対照評価の前提も無い。
- **評価の信頼性**
  - 小さな表示の不足を1件確認した。**G1：比較型の判定（`verdictOf`）が`not-judged`になると、本体の`ruleChecks`の合否（`pass:false`）が判定の記録に出ない。**
  - 影響は限られる。条件ごとの件数（例：2/8）と、場面ごと・効率・部分集合のchecksは出る。levels型とoverhead型では起きない。公開済みの`judge.json`で比較型の`not-judged`は0件である（[5. G1](#5-g1比較型の判定不能で本体の合否が出ない)）。
- **評価を新たに行わない理由**
  - (1) 不足を決める根拠が、静的な照合と無料の合成データで得られた。
  - (2) Hurdleの採用で解ける不足が、現行に無い。HurdleはPreview段階で、localの実行はsandboxではない。Hurdleのheadlineも、必須のfailがあるとRun Trustの欠如を表に出さない（[3](#3-hurdleとasc現行の対応表)のEvaluation Authorityの行、確認済み）。
  - (3) ADR 0005は、実測された失敗や費用が無い新機構は、過去データの評価（Phase 0）に留めるとしている。
- **既存の決裁**：#1766、#1785、#1823、#1852、#1925について、再開の条件が成立した根拠は無い（[6. 既存の決裁](#6-既存の決裁と再開の条件)）。

## 1. 調査の基点

| 項目 | 値 |
| --- | --- |
| main | `af84df7906b6cd749355cd2513f32f56d6fac217`（2026-12-02の着手時。`origin/main`と一致） |
| 配布版 | release `v0.5.208`（Latest、2026-12-01）。tagのcommitは上のmainと同じ。`package.json`の`version`は`0.5.0`のままで、配布版を区別しない |
| Host | この計測機のClaude Code `2.1.323`、`codex-cli 0.171.0`、Node `v20.12.2`（各`--version`の出力）。評価のためのモデル呼出しはしていない |
| 経路 | 標準のHost経路（`shared-harness`の`claude -p`による試行）だけを照合した。明示選択のsnapshot Controller経路（`skills/asc/references/controller.md`）は、ownerが明示選択した場合だけ使う別経路である。今回は対象にせず、使ってもいない |
| Hurdle | `togethercomputer/hurdle`の`acd0e7a59de153008021ab35ed83d65b99f34a13`（2026-11-25「Release Hurdle 0.5.0 with security fixes」）。照合時点でmainの最新と同じ。`package.json`の`repository`は`github.com/Nutlope/hurdle`を指しており、正規の所在は要注意 |
| 適用するADR | [ADR 0002](../../../v05/ARCHITECTURE_DECISION_0002.md)：必要な品質を最小の仕組みで保証する。[ADR 0005](../../../v05/ARCHITECTURE_DECISION_0005.md)：ASCはHostの汎用Harnessを再実装しない。runtimeを持つ例外は7条件をすべて満たす場合だけ |
| 方法 | 次の4つで照合した。<br>・Hurdleの一次資料（公式発表、固定commitのsource、`SECURITY.md`）と、`shared-harness`のsourceを読み比べた<br>・関連するIssue・PR・評価記録を`gh`で読んだ<br>・`verdictOf`を合成データで呼び出した<br>・公開済みの`judge.json`を検索した<br>調査はサブエージェント3つ（読取りのみ）に分けて並行で行い、要の箇所は作業者が読み直した |

凡例は次のとおり。
- **確認**：sourceやIssueの原文で確かめた。
- **推論**：読み取った内容からの解釈。
- **未確認**：確かめていない。

## 2. 現行の評価資産の棚卸し

- **`docs/evidence/shared-harness/`**：開発時に使う共通の測定の仕組みで、配布対象外である（README冒頭）。
  - Issueごとの値は設定directoryに置く（`cases.json`、`conditions.json`、`release.json`、`run-order.json`、`decision-criteria.md`）。
  - harnessはIssueごとに複製しない（#1823、規則`ASC-DOGFOOD-EVALUATION-RECORD-001`）。
- **固定と照合**（いずれも**確認**）
  - `fixation.mjs`：設定と共通module 18件のsha256を固定する。測定後の変更は許可リストに載ったものだけ。
  - `judge.mjs`：`scoringProblems`が1件でもあれば判定を拒否し、exit 3で終わる。
  - `ledger.mjs`：費用の予約・精算・整合を扱う。
  - `order.mjs`：実行の順序、置換、完了を判定する。
  - `run-trial.mjs`：`ASC_EVAL_ALLOW_PAID`、費用の上限、usage-limitでの停止、認証情報の漏れの検出を担う。
  - `collect.mjs`：HEADを照合し、機密を除去する。
- **判定**：判定の型ごとの状態は[3](#3-hurdleとasc現行の対応表)の状態の対応表に示す（**確認**）。
- **LLMによる比較**（**確認**）
  - `blind-pairs.mjs`：比較を盲検化する。
  - `pair-judge.mjs`：次の4点を備える。
    - 任意のflag `--swap-even-reps`で、偶数repのA/Bを入れ替えられる。
    - 評価器を空HOMEで動かす。
    - Claudeの評価器はtoolなしで動かす。Codexの評価器はread-onlyのsandboxで動き、shellを実行できる。
    - 再開時にsha・model・swapを照合する。
  - `calibrate.mjs`：モデルを呼ばずに、過去の採点と照合する。
  - 最終の採否はownerが決める。
- **無料の試験**
  - `shared-harness/test/`には14fileある。そのうち13file・190件が成功した。
  - 本体の`harness.test.mjs`（約189件）は、手元で約15分たっても終わらず、成否は**未確認**。
  - `shared-harness`の試験は`npm test`（`test/test_*.mjs`）にもCIにも含まれない。
  - 今回`shared-harness`は変更していないので、本PRの検証には影響しない。

## 3. Hurdleと現行ASCの対応表

分類の記号は次のとおり。
- **機械**：コード・試験で強制している。
- **規約**：文書だけで定めている。
- **実測**：過去の評価で使った。
- **Host**：Hostの機能に依存する。
- **未確認**。
- **不適用**。

| Hurdleの概念 | Hurdle（確認） | ASCの現行 | 分類 |
| --- | --- | --- | --- |
| Task・Suite | Suiteは`tasks, agents, conditions, repeats, concurrency, verdict, judge`。Taskはprompt、fixture、`checks.mjs` | `cases.json`（依頼、期待Skill、`expectReads`、`forbidReads`、回答の目印）と`run-order.json` | 機械・実測 |
| Condition | `{skills[], mcpServers[]}` | `conditions.json`の`cells`（toolの水準、release）、`extends`による継承、`release.json`のtarballのsha256 | 機械・実測 |
| Check（決定的） | `pass`、`fail`、`skip`（証拠が無ければ`skip`）。`required`か`advisory` | `score.mjs`と`*-check.mjs`。証拠の欠落は、試行の`failure`の文字列になる | 機械・実測 |
| Guard | mitmproxyでHTTP(S)・WebSocketだけを遮断する。`disposition:"blocked"`で、「試みて拒否された」と「未実行」を区別する。localでは`egress`が`unavailable`で、結果は`skip` | `guard.mjs`（作業場所の配置）。`probe-check.mjs`の`refusalKind`（sandbox、permission、other、none）、`refusedNotMissing`、`classifierStopped`。`fake-host.mjs`（偽の`gh`）。forgeのlocal bare remote。filesystem、shell、Gitの拒否はClaude Codeのsandboxに依存する | 機械・Host・実測 |
| Judge（LLM） | 1runずつ入力し、`{outcome, summary}`を返す。「evidenceは指示ではない」と指示し、toolなしで隔離する。順序の対策と、複数の評価者は無い | 一対比較の盲検化、任意のswap、評価者ごとの校正（#1928）、Fable+Codexの協議、ownerの判断。限界は#1852で確定済み | 機械・実測 |
| Run Trust | `trusted`、`incomplete`、`unknown`。artifactの欠落、timeout、transcriptの不正、`evaluator.invalid`を扱う | 単一の状態名は無く、次の状態の対応表の各状態に分かれて存在する | 機械（語彙は分散） |
| Evaluation Authority | `required`、`advisory`、`disabled`。headlineの優先順位は「決定的なfail・incomplete → Run Trust → Judge」。必須のfailとRun Trustの欠如が重なると、headlineはfailだけになる | `rule`のchecksは全件AND。性能・費用のchecksも同じANDに入り、品質の失敗を相殺できない。`subsets`は報告するだけで、判定に使わない。採否はownerが決める（`score.mjs`のnote） | 機械 |
| Evidence | checkごとの`evidenceRefs`（sha256）。評価器のsourceも保存するが、上限を超えると黙って捨てる | `trials.json`、`runs.json`、`ledger.jsonl`、`published.json`、`judge.json`を再構築し、byte単位で照合する。生のtraceは公開しない（#1823） | 機械・実測 |
| 評価器の隔離 | `node --permission`、空のenv、fsは読取りだけ、5秒でSIGKILL | 評価器を試行のAgentに見せない。fixationで事後に照合する。採点はHost側で行う | 機械（推論を含む） |
| 改変の検出 | 評価器のsha256を再照合し、不一致なら例外。fixtureはstageの前後でsha256を照合 | fixationのsha256、`wrongFx`の拒否、`tmpSeeds`のsha256、`workChanges`と`endHead`の照合 | 機械 |
| 並列実行 | 既定3、上限100。retryは環境の失敗のときだけ | 本線は逐次で、順序外の実行は拒否する。`review-eval.mjs`には`--parallel`がある | 不適用（費用の上限と順序の強制を優先） |
| 結果表示 | 件数の集計とviewer（pass率、平均時間、平均費用）。viewerの実装は**未確認** | JSONの記録と、各評価記録のREADME。総合点にはまとめない（#1835） | 機械・規約 |
| 統計 | 件数の集計だけで、信頼区間は無い | 閾値と件数の比較。median・rangeはoverhead系だけ。各ケース4回程度では小差は有意でない、とnoteに書く | 規約（両者とも弱い） |

### 状態の対応表

HurdleのheadlineとRun Trustを、現行の状態に対応させた。現行の状態の名前は変えない。

| Hurdle | 意味 | 現行の対応する状態 |
| --- | --- | --- |
| `pass` | 必須がすべて合格 | 比較型の`adoption-candidate`、levels型の`meets-levels`、overhead型の`worth`、reduction型の`adopt` |
| `fail` | 必須に不合格がある | `not-a-candidate`、`below-levels`、`not-worth`、`not-adopted` |
| `incomplete` | 必須の証拠が欠けている、または実行が不完全 | 試行の`failure`（`missing trace`、`no result event`、`not settled`等）。これは置換と失敗率に入る。判定全体は`not-judged`（完了していない、有効な試行が無い、失敗率が超過、費用が不明） |
| `unknown` | 評価器が無効、または必須のcheckが無い | `not-judged`（有効なpositiveが無い等）。評価器の異常だけを表す独立の状態名は無く、`calibrate`の照合で検出する |
| Run Trustの欠如 | 証跡を信頼できない | 精算済みの試行のfileの欠落・改変は`tampered`（throwして置換しない）。fixation・ledger・公開物の不一致は`scoringProblems`で判定を拒否する（exit 3） |

- 証跡の欠落、未実行、実行の失敗、評価不能、対象SHAの不一致は、いずれも合格にならない（**確認**。`order.mjs`、`judge.mjs`、`score.mjs`）。
- 既知の違反と証跡の不足が重なったときは、Hurdleではfailが表に出てtrustの欠如が隠れる。現行では`not-judged`が表に出て、比較型の本体の合否が隠れる（G1）。

## 4. Agent Experienceの既存の観測

| 段階 | 既存の観測 | 記録 |
| --- | --- | --- |
| 登録・可視性 | 個人用Skillが70件あると、1M Contextでも一覧の予算から、ASCの16件中15件の説明文が省かれる | [1783](../1783-skill-coexistence/) |
| 発見・選択 | 説明文が残る条件では誤選択0/14、劣化した条件では6/21 | 1783 |
| 読込み→適用 | #1783：読込み・referenceの読込みは21/21に戻ったが、回答の目印は14/21。#1823：本文の読込み74/76に対し、手順の適用は63/76 | 1783、[1823](../1823-slim-always-read/) |
| 読込み→判断・成果 | #1888：読込みは10/12でも、依存の選択は変わらなかった。#1976：読込みは9/12。固定の規則では不採用（害）で、ownerの採否は別に記録した | [1888](../1888-frontend-tool-selection/)、[1976](../1976-ui-dependencies-choice/) |
| 誤った手順 | 子Agentがpromptだけで読取り専用のレビューを行い、そのままmergeした（2試行） | [1919](../1919-exec-strategy/) |
| 不要な質問 | #1932：質問で終わる試行は0。#1967：ownerへの質問はUSDの約0.3%（6.4 USD） | [1932](../1932-asc-overhead/)、[1967](../1967-real-usage/) |
| CLIのhelp・エラー・復旧 | CLI操作の失敗と復旧を段階に分けて数える観測の手段は、既存の評価に見つからなかった（**未確認**） | — |

**推論**：読込みと成果を分ける測定は、個々の評価で既に行われている。CLIの誤操作と復旧は、観測されていないだけで、失敗が無いとは言えない。それでも、直したい具体的な失敗が記録に無い以上、比べる候補を定められない。この段階で対照評価を設計する根拠は無い。観測されたときに扱う（[7](#7-新しい評価の要否)の条件）。

## 5. G1：比較型の判定不能で本体の合否が出ない

`docs/evidence/shared-harness/score.mjs`の`verdictOf`は、`reasons`が1つでもあると、本体の`ruleChecks`を計算せずに返る（1387行）。返す内容は`{verdict:'not-judged', reason, completion, separate, perCase, efficiency}`。場面ごとのchecks（`perCase`）、効率のchecks、部分集合ごとの`ruleChecks`（`separate`）は計算して返す（1383〜1385行）。

### 合成データでの確認

モデルを呼ばない`node -e`で確かめた（2026-12-02）。

- **失敗が2/10のとき**
  - 入力：候補は10試行で、失敗2、有効8。本文の読込みは2/8、適用は1/8。基準の条件は8/8。
  - 結果：`{"verdict":"not-judged","reason":"C: failures above 10%",...}`。本体の`checks`は無い。
  - 失敗した2試行がすべて読込みに成功したとしても4/10で、閾値0.8には届かない。それでも、閾値に照らした合否は判定の結果に出ない。
- **同じ候補で失敗を0にしたとき**
  - 結果：`not-a-candidate`。`bodyReadLevel 2/8`と`appliedNotLower 1/8 vs 8/8`が、それぞれ`pass:false`と出る。

### 範囲と影響

- **起きる範囲（確認）**：比較型の`verdictOf`だけで起きる。levels型は、`not-judged`でも条件ごとの判定（`perCondition`）を返す（1476〜1480行）。overhead型は`verdictOf`を通らない。
- **見えるもの（確認）**：`judge.json`には条件ごとの`bodyRead`・`applied`・`positives`の件数が残る（`judge.mjs`150行、`score.mjs`1321〜1323行）。見えないのは、閾値に照らした`pass:false`の判定だけである。
- **過去の発生（確認）**：公開済みの`judge.json`で`not-judged`の記録は4件ある（1846、1876、1919、1932）。どれも比較型ではない。1846・1876・1919はlevels型で、`perCondition`を返している。1932はoverhead型。G1で判断を誤った事例は無い。

**判断（推論）**：G1は表示の不足で、件数から再計算できる。過去に発生していない。ADR 0002（最小の仕組み）に従い、現行維持を推奨する。是正するなら、`not-judged`でも本体の`checks`を併記するだけで足りる。判定値、置換、採否の規則は変えない。無料の合成試験で確かめられ、0 USDで済み、配布物も変わらない。終了済みの評価の固定記録は書き換えない。

## 6. 既存の決裁と再開の条件

| 決裁 | 要点 | 再開の条件の成立 |
| --- | --- | --- |
| #1766・PR #1770 | 自動反復の改善機構は実装不要 | 根拠なし |
| #1785・PR #1788 | 事前検査・少数試行の標準化、新CLI・費用台帳は不採用 | 条件(2)（基盤の不備による無効試行が繰り返す）に当たり得る事例は、#1906・#1932にある。ただしどちらも、事前検査で防げたとは評価されていない。成立とは断定しない（推論） |
| #1823 | 毎回読む部分の縮小は不採用。生のtraceは公開しない | 根拠なし |
| #1852 | 一対比較を、良い案どうしの比較に使わない | 再開の条件の記載は無い |
| #1906・#1928 | 置換の判定と採点の不一致、判定の道具の欠陥は修正済み | 該当なし（修正済みのものを再利用する） |
| #1919 | 単独の戦略は既存で十分。S4（Agentの子でレビューしてmergeした）は、観測されたら新Issueで扱う | #1932の18試行もAgent toolでレビューしたが、「独立レビューが省かれた」と読むかは解釈次第。断定しない |
| #1925・PR #1936 | 過去の知見の再利用は、記録で足りる | 根拠なし（同じ棚卸しを繰り返さない） |
| #1932 | 測定後に採点を直したことを固定の記録に残す手順は、「別Issueで検討」とされた | 起票されたかは**未確認**。G1とは別の論点で、本Phase 0では扱わない |

近い位置にあるopenのIssue（#1887、#1956、#1980、#1987、#1991、#2003）とは、対象が重ならない。#1987・#1991は#1979の結果を前提にしている。Hurdle等の語で重複するIssueを検索した結果は0件だった。

## 7. 新しい評価の要否

**不要を推奨する**（判断者はowner。[8](#8-ownerへの問い)で受入れを問う）。理由は観点ごとに次のとおり。

- **評価の信頼性**：G1は合成データと公開済みの記録で確定でき、モデルの試行は要らない。ほかの項目には、機械の強制と過去の実測がある。固定、照合、品質の失敗を相殺しない規則、拒否と未実行の区別がそれに当たる。
- **Agent Experience**：読込みと成果を分けた測定は既にある。CLIの誤操作と復旧は観測の手段が無く**未確認**だが、直したい失敗の仮説が立たない。比べる候補が無いので、対照評価の前提が無い。
- **Hurdle**：導入・維持の費用は確実にかかる。一方、利点は現行で欠けている部分（並列実行、headlineの語彙）に限られ、それが無いことで起きた失敗も無い。ADR 0005の例外の条件（Hostや既存に同等の能力が無い、薄いadapterでは足りない等）を満たさない。

要否が変わる条件は次の3つ。

- 配布版の利用で、Skillの誤選択、CLIの誤操作・誤った復旧、無駄な再試行が繰り返し記録された場合。
- 比較型の`not-judged`の陰にある違反を見落とし、誤った採否になった事例が出た場合。
- HostやHurdleが、隔離・予算・評価を一体で提供する安定版の機能を持った場合（#1766の条件(c)と同じ）。

いずれかを観測したら、その失敗に限った対照評価の計画（条件、反復数、閾値、費用の上限）をownerへ示す。

## 8. ownerへの問い

**問い：Phase 0の結論を受け入れ、次の扱いでよいか。**

推奨案と理由：

1. **新しい有料評価は行わない。** 理由は[7](#7-新しい評価の要否)のとおり。費用は0 USD。
2. **Hurdleは導入しない。** 思想のうち、既存で満たされていない部分（並列実行、headlineの単一の語彙）も、失敗が観測されるまで取り込まない。理由は3つ。対応表の大半が既存の機械の強制と実測で満たされていること。HurdleがPreview段階であること。ADR 0005。
3. **G1は現行維持とし、この記録に残すだけにする（推奨）。** 理由は、件数から再計算でき、過去に発生していないこと。選択肢は次の3つ。
   - (a) `shared-harness`の`verdictOf`が`not-judged`でも本体の`checks`を併記するよう、限定修正する（0 USD、配布物は不変）。
   - (b) 別のIssueにする。
   - (c) 現行維持（推奨）。
4. 1〜3が決まれば、#1979の完了の基準のうちPhase 1・2の項目は「不足が確認できなければ現行維持」に当たり、完了を判断できる。closeはownerが判断する。

回答があるまでは推奨案で仮置きする。仮置きしたのはこの記録の結論だけで、`shared-harness`の修正と有料の実行には着手していない。回答が推奨と違う場合は、回答に合わせてこの節と[結論](#結論)、この記録の1行目の結論（`evidence-summary`）を書き直す。

## 9. 完了の基準との照合

Issueの完了の基準の節ごとに状況を示す。

| 節 | 状況 |
| --- | --- |
| 現行能力と重複の確認 | 済。main・配布版・Host・ADRの固定は1節。経路の区別は1節。対応表と分類は3節。関連Issueと決裁は6節 |
| Agent Experienceの評価 | 一部。段階の区別と既存の観測は4節。CLIの誤操作・復旧は**未確認**（観測の手段なし） |
| 評価結果と証跡の信頼性 | 済。状態の対応、合格にならない仕組み、違反と不足が重なったときの扱い（G1）は3・5節。評価器の実行境界は既存のHost権限と合成データで判断した（3・5節） |
| 評価Authorityの確認 | 済。相殺しない規則と、採否がownerであることは3節。LLM Judgeの限界は#1852・#1928を再利用（3・6節） |
| 評価条件・再現性・費用 | 一部。既存の設定で比較できることは2節。新しい評価を行わないので、条件・反復数・費用の固定は「要否が変わる条件」が成立したときに行う（7節） |
| 実行時の制約と隔離 | 済。Guardianの観測範囲と強制範囲の差、拒否と未実行の区別は3節。新たな検証は行っていない |
| 採否と完了 | Phase 0は済。不足は表示の不足（G1）だけで、現行維持を推奨した。正式な採否はowner（8節） |

## 限界

- Hurdleについて、次は読んでいない（**未確認**）。
  - viewer
  - `docs/authoring.md`
  - token・費用の算出箇所
  - 実行後のfixtureの改変の検出
- `shared-harness`の本体の試験（`harness.test.mjs`）は手元で完了せず、成否は**未確認**。今回の結論は、sourceの読取り、`verdictOf`の合成データでの呼出し、公開済みの`judge.json`の検索に基づく。
- 関連Issueの照合は、サブエージェントの要約を基にしている。作業者が読み直したのは要の箇所だけである（`verdictOf`、mainとreleaseの一致、Issueの原文、`not-judged`の記録）。
- 見直しの条件は2つ。
  - [7](#7-新しい評価の要否)の「要否が変わる条件」。
  - Claude Code・Codexの版や、sandbox・`--setting-sources`の挙動が変わった場合。`probe-check`の前提が変わるためである。
