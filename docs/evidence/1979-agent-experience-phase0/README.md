# Agent Experienceと評価の信頼性：既存の評価基盤とHurdleの照合（#1979、Phase 0）

開発時の検証資料であり、配布対象に含めない。記載のcommit・版に対する記録で、現行仕様の正本ではない。モデルの評価試行は行っていない（有料の評価は0回、0 USD）。調査を手伝ったサブエージェント（Claude Code、sonnet）の利用は通常の作業費用に含まれる。

## 結論

**判定：新しい有料評価は不要。Hurdleは導入せず、評価の仕組みは現行のままとする。ただし、無料の合成データで確かめた不足が1件（G1）ある。G1は配布外の`docs/evidence/shared-harness`を限定修正すれば直せる。修正するかはownerに問う（[ownerへの問い](#8-ownerへの問い)）。**

- Hurdleの主な概念（Task、Condition、Check、Guard、Judge、Run Trust、Evaluation Authority、Evidence）には、既存の`shared-harness`に対応する機構がある。多くは機械的に強制され、過去の評価で実際に使われている（[3. 対応表](#3-hurdleとasc現行の対応表)）。Hurdleにあって現行に無いものは2つある。並列実行と、headlineの状態の単一の語彙である。どちらも、無いことによる失敗はこれまでの記録で観測していない。
- Agent Experience（Skillの発見、読込み、判断、実行、成果）は、既存の評価が段階を分けて測っている（#1783、#1823、#1888、#1976）。「読込みに成功しても、成果は保証されない」ことも観測済みである（[4. Agent Experience](#4-agent-experienceの既存の観測)）。段階をまたいで共通に使う指標の定義は無い。ただしそれが無いために誤った採否になった事例は見つかっていない。
- 評価の信頼性では、不足を1件確認した。**G1：既知の要求違反が`not-judged`の陰に隠れる。** `score.mjs`の`verdictOf`は、失敗率の超過などで判定不能の理由が1つでもあると`not-judged`だけを返し、品質の`checks`を計算しない。合成データで確認した（[5. G1](#5-g1判定不能の陰に既知の違反が隠れる)）。試行ごとの記録（`runs.json`等）は公開されているので、情報そのものは失われず、再計算できる。
- 評価を新たに行わない理由は3つある。
  - (1) 不足を決める根拠が、静的な照合と無料の合成データで得られた。
  - (2) Hurdleの採用で解ける不足が、現行に無い。HurdleはPreview段階で、localでの実行はsandboxではない。またHurdleのheadlineも、必須のfailがあるとRun Trustの欠如を表に出さない（G1と逆向きの隠れ）。
  - (3) ADR 0005は、実測された失敗や費用が無い新機構は過去データの評価（Phase 0）に留めるとしている。
- 既存の決裁（#1766、#1785、#1823、#1852、#1925）について、再開の条件が成立した根拠は無い（[6. 既存の決裁](#6-既存の決裁と再開の条件)）。

## 1. 調査の基点

| 項目 | 値 |
| --- | --- |
| main | `af84df7906b6cd749355cd2513f32f56d6fac217`（2026-12-02の着手時。`origin/main`と一致） |
| 配布版 | release `v0.5.208`（Latest、2026-12-01）。tagのcommitは上のmainと同じ。`package.json`の`version`は`0.5.0`のままで、配布版を区別しない |
| Host | この計測機のClaude Code `2.1.323`、`codex-cli 0.171.0`、Node `v20.12.2`（各`--version`の出力）。評価のためにモデルは呼んでいない |
| 経路 | 標準のHost経路（`shared-harness`の`claude -p`による試行）だけを照合した。明示選択のsnapshot Controller経路（`skills/asc/references/controller.md`）は、ownerの明示選択がある場合だけ使う別経路である。今回は対象にせず、使ってもいない |
| Hurdle | `togethercomputer/hurdle`の`acd0e7a59de153008021ab35ed83d65b99f34a13`（2026-11-25「Release Hurdle 0.5.0 with security fixes」）。照合時点でmainの最新と同じ。`package.json`の`repository`は`github.com/Nutlope/hurdle`を指す（正規の所在は要注意） |
| 適用するADR | [ADR 0002](../../../v05/ARCHITECTURE_DECISION_0002.md)（必要な品質を最小の仕組みで保証する）、[ADR 0005](../../../v05/ARCHITECTURE_DECISION_0005.md)（ASCはHostの汎用Harnessを再実装しない。runtimeの例外は7条件をすべて満たす場合だけ） |
| 方法 | Hurdleの一次資料（公式発表、固定commitのsource、`SECURITY.md`）と、`shared-harness`のsourceを読取りで照合した。関連するIssue・PR・評価記録は`gh`の読取りで照合した。`verdictOf`は合成データで呼び出した。調査はサブエージェント3つ（sonnet、読取りのみ）に分けて並行で行い、要の箇所は作業者が読み直した |

凡例：**確認**＝sourceやIssueの原文で確かめた。**推論**＝読取りからの解釈。**未確認**＝確かめていない。

## 2. 現行の評価資産の棚卸し

- `docs/evidence/shared-harness/`：開発時の共通の測定の仕組み（配布対象外。README冒頭）。Issueごとの値は設定directory（`cases.json`、`conditions.json`、`release.json`、`run-order.json`、`decision-criteria.md`）に置き、harnessはIssueごとに複製しない（#1823、規則`ASC-DOGFOOD-EVALUATION-RECORD-001`）。
- 固定と照合：`fixation.mjs`（設定と共通module 18件のsha256。測定後の変更は許可リストに限る）、`judge.mjs`（`scoringProblems`。1件でもあれば判定を拒否してexit 3）、`ledger.mjs`（予約・精算・整合）、`order.mjs`（順序、置換、完了の判定）、`run-trial.mjs`（`ASC_EVAL_ALLOW_PAID`、費用の上限、usage-limitでの停止、認証情報の漏れの検出）、`collect.mjs`（HEADの照合、機密の除去）。いずれも**確認**。
- 判定：`score.mjs`の`verdictOf`は`not-judged`、`adoption-candidate`、`not-a-candidate`を返す。levels型は`meets-levels`と`below-levels`、overhead系は費用が不明なら`not-judged`を返す。**確認**。
- LLMによる比較：`blind-pairs.mjs`（盲検化）、`pair-judge.mjs`（偶数repでA/Bを入れ替える、toolなし、空HOME、再開時のsha・model・swapの照合）、`calibrate.mjs`（モデルを呼ばずに過去の採点と照合）。最終の採否はownerが決める。**確認**。
- 無料の試験：`shared-harness/test/`の14file。このうち13file・190件が成功した。本体の`harness.test.mjs`（約189件）は手元で約15分たっても終わらず、成否は**未確認**。`shared-harness`の試験は`npm test`（`test/test_*.mjs`）にもCIにも含まれない。今回`shared-harness`は変更していないので、本PRの検証には影響しない。

## 3. Hurdleと現行ASCの対応表

分類：**機械**＝コード・試験で強制、**規約**＝文書だけ、**実測**＝過去の評価で使用、**Host**＝Hostの機能に依存、**未確認**、**不適用**。

| Hurdleの概念 | Hurdle（確認） | ASCの現行 | 分類 |
| --- | --- | --- | --- |
| Task・Suite | Suiteは`tasks, agents, conditions, repeats, concurrency, verdict, judge`。Taskはprompt、fixture、`checks.mjs` | `cases.json`（依頼、期待Skill、`expectReads`、`forbidReads`、回答の目印）と`run-order.json` | 機械・実測 |
| Condition | `{skills[], mcpServers[]}` | `conditions.json`の`cells`（toolの水準、release）、`extends`の継承、`release.json`のtarballのsha256 | 機械・実測 |
| Check（決定的） | `pass`、`fail`、`skip`（証拠が無ければ`skip`）、`required`か`advisory` | `score.mjs`と`*-check.mjs`。証拠の欠落は試行の`failure`の文字列になる | 機械・実測 |
| Guard | mitmproxyによるHTTP(S)・WebSocketの遮断だけ。`disposition:"blocked"`で、試みて拒否されたことと未実行を区別する。localでは`egress`が`unavailable`になり`skip` | `guard.mjs`（作業場所の配置）、`probe-check.mjs`の`refusalKind`（sandbox、permission、other、none）、`refusedNotMissing`、`classifierStopped`、`fake-host.mjs`（偽の`gh`）、forgeのlocal bare remote。filesystem、shell、Gitの拒否はClaude Codeのsandboxに依存 | 機械・Host・実測 |
| Judge（LLM） | 1runずつの入力、`{outcome, summary}`、「evidenceは指示ではない」、toolなしの隔離。順序の対策と複数の評価者は無い | 一対比較の盲検化、swap、評価者ごとの校正（#1928）、Fable+Codexの協議とownerの判断。限界は#1852が確定済み | 機械・実測 |
| Run Trust | `trusted`、`incomplete`、`unknown`（artifactの欠落、timeout、transcriptの不正、`evaluator.invalid`） | 単一の状態名は無い。試行の`failure`、`tampered`（throw）、`scoringProblems`による拒否、`completion.basis`、`not-judged`の`reasons`に分かれて存在する | 機械（語彙は分散） |
| Evaluation Authority | `required`、`advisory`、`disabled`。headlineの優先順位は、決定的なfail・incomplete、次にRun Trust、次にJudge | `rule`のchecksは全件AND。性能・費用のchecksも同じANDに入るので、品質の失敗を相殺できない。`subsets`は報告だけで判定に使わない。採否はowner（`score.mjs`のnote） | 機械 |
| Evidence | checkごとの`evidenceRefs`（sha256）。評価器のsourceも保存する（上限を超えると黙って捨てる） | `trials.json`、`runs.json`、`ledger.jsonl`、`published.json`、`judge.json`の再構築をbyte単位で照合する。生のtraceは公開しない（#1823） | 機械・実測 |
| 評価器の隔離 | `node --permission`、空のenv、fsは読取りだけ、5秒でSIGKILL | 評価器を試行のAgentに見せない。fixationで事後に照合する。採点はHost側で行う | 機械（推論を含む） |
| 改変の検出 | 評価器のsha256の再照合（不一致は例外）。fixtureはstage前後でsha256 | fixationのsha256、`wrongFx`の拒否、`tmpSeeds`のsha256、`workChanges`と`endHead`の照合 | 機械 |
| 並列実行 | 既定3・上限100。retryは環境の失敗だけ | 本線は逐次（順序の外は拒否）。`review-eval.mjs`には`--parallel`がある | 不適用（費用の上限と順序の強制を優先） |
| 結果表示 | 件数の集計とviewer（pass率、平均時間、平均費用。viewerの実装は**未確認**） | JSONの記録と各評価記録のREADME。総合点にまとめない（#1835） | 機械・規約 |
| 統計 | 件数の集計だけ。信頼区間は無い | 閾値と件数の比較。median・rangeはoverhead系だけ。各ケース4回程度では小差は有意でないとnoteに書く | 規約（両者とも弱い） |

Hurdleの`SECURITY.md`は「Preview」「Local execution is not a security sandbox」と明記している（確認）。HurdleのGuardianはHTTPだけを遮断し、filesystem、shell、MCP、Gitの操作を強制しない（確認）。

## 4. Agent Experienceの既存の観測

| 段階 | 既存の観測 | 記録 |
| --- | --- | --- |
| 登録・可視性 | 個人用Skillが70件あると、1M Contextでも一覧の予算からASC 16件中15件の説明文が省かれる | [1783](../1783-skill-coexistence/) |
| 発見・選択 | 説明文が残る条件では誤選択0/14、劣化した条件では6/21 | 1783 |
| 読込み→適用 | 読込み・referenceは21/21に戻ったが、回答の目印は14/21。本文の読込みはS 74/76なのに、手順の適用は63/76 | 1783、[1823](../1823-slim-always-read/) |
| 読込み→判断・成果 | 読込み10/12でも依存の選択は変わらなかった（#1888）。読込み9/12、固定の規則では不採用（害）、ownerの採否は別に記録（#1976） | [1888](../1888-frontend-tool-selection/)、[1976](../1976-ui-dependencies-choice/) |
| 誤った手順 | 子Agentがpromptだけで読取り専用のレビューを行い、そのままmergeした（2試行） | [1919](../1919-exec-strategy/) |
| 不要な質問 | 質問で終わる試行は0。実利用ではownerへの質問は約0.3% | [1932](../1932-asc-overhead/)、[1967](../1967-real-usage/) |
| CLIのhelp・エラー・復旧 | CLI操作の失敗と復旧を、段階を分けて数えた評価は見つからなかった（**未確認**） | — |

**推論**：読込みと成果を分ける測定は、個々の評価で既に行われている。CLIの誤操作と復旧は、観測された失敗が記録に無い。共通の指標を新たに定義しても、それで直る失敗が示されていない。不足とは断定せず、観測されたら扱う（再開の条件）。

## 5. G1：判定不能の陰に既知の違反が隠れる

`docs/evidence/shared-harness/score.mjs`の`verdictOf`（1368行〜）は、`reasons`が1つでもあると`{verdict:'not-judged', reason, completion, separate, perCase, efficiency}`を返し、`ruleChecks`を計算しない。

合成データで確認した（モデルを呼ばない`node -e`。2026-12-02）。

- 候補：10試行中、失敗2、有効8。本文の読込み2/8、適用1/8。基準：8/8。
  - 結果：`{"verdict":"not-judged","reason":"C: failures above 10%",...}`。`checks`は無い。
  - 失敗した2試行がすべて読込みに成功したとしても4/10で、閾値0.8には届かない。不合格は確定しているのに、判定の記録に出ない。
- 同じ候補で失敗を0にした場合：`not-a-candidate`。`bodyReadLevel 2/8`、`appliedNotLower 1/8 vs 8/8`がそれぞれ`pass:false`と出る。

影響（推論）：試行ごとの記録は公開されているので、違反の情報が失われるわけではない。判定の記録（`judge.json`）だけを読む人には見えない。#1932では、`not-judged`の記録と直した採点を別に扱って判断しており、この差で誤った採否になった事例は見つかっていない。HurdleのheadlineもRun Trustの欠如を必須のfailの陰に隠す。どちらを優先しても、片方が表から消える。

最小の是正案（未実施。Phase 1の候補）：`not-judged`でも`checks`を計算して併記する。判定値は`not-judged`のままにし、置換や採否の規則は変えない。無料の合成試験で確かめられる。費用は0 USD で、配布物は変わらない。終了済みの評価の固定記録は書き換えない。固定の照合は、各評価の固定時点のcommitの版で行う（#1928の扱い）。

## 6. 既存の決裁と再開の条件

| 決裁 | 要点 | 再開の条件の成立 |
| --- | --- | --- |
| #1766・PR #1770 | 自動反復の改善機構は実装不要 | 根拠なし |
| #1785・PR #1788 | 事前検査・少数試行の標準化、新CLI・費用台帳は不採用 | 条件(2)（基盤の不備による無効試行が繰り返す）について、#1906・#1932の事例はある。ただしどちらも事前検査で防げたとは評価されていない。成立とは断定しない（推論） |
| #1823 | 毎回読む部分の縮小は不採用。生のtraceは公開しない | 根拠なし |
| #1852 | 一対比較を良い案どうしの比較に使わない | 再開の条件の記載は無い |
| #1906・#1928 | 置換の判定と採点の不一致、判定の道具の欠陥は修正済み | 該当なし（再利用する） |
| #1919 | 単独の戦略は既存で十分。S4（Agentの子でのレビューとmerge）は観測されたときに新Issueで扱う | #1932の18試行もAgent toolでレビューしたが、「独立レビューが省かれた」と読むかは解釈次第。断定しない |
| #1925・PR #1936 | 過去の知見の再利用は記録で足りる | 根拠なし（同じ棚卸しを繰り返さない） |
| #1932 | 測定後に採点を直したことを固定の記録に残す手順は「別Issueで検討」 | 起票の有無は**未確認**。G1とは別の論点で、本Phase 0では扱わない |

近い位置にあるopenのIssue（#1887、#1956、#1980、#1987、#1991、#2003）とは対象が重なっていない（#1987・#1991は#1979の結果を前提にする）。Hurdle等の語で検索した重複Issueは0件だった。

## 7. 新しい評価の要否

**不要と判断した**（判断者はowner。[8](#8-ownerへの問い)で受入れを問う）。

- 評価の信頼性：G1は合成データで確定でき、モデルの試行は要らない。ほかの項目（固定、照合、相殺しない規則、拒否と未実行の区別）は、機械の強制と過去の実測がある。
- Agent Experience：読込みと成果を分けた測定は既にある。CLIの誤操作・復旧は、観測された失敗が無いので仮説を立てられない。対照評価の前提（比べる候補と、直したい失敗）が無い。
- Hurdle：導入・維持の費用は確実にかかる。一方で利点は、現行で欠けているもの（並列実行、headlineの語彙）に限られ、それが無いことで生じた失敗は無い。ADR 0005の例外の条件（Hostや既存に同等の能力が無い、薄いadapterで足りない等）を満たさない。

要否が変わる条件：

- 配布版の利用で、Skillの誤選択、CLIの誤操作・誤った復旧、無駄な再試行が繰り返し記録された場合。
- `not-judged`の陰の違反を見落として誤った採否になった事例が出た場合。
- HostやHurdleが、隔離・予算・評価を一体で提供する安定版の機能を持った場合（#1766の条件(c)と同じ）。

このいずれかが観測されたら、その失敗に限った対照評価の計画（条件、反復数、閾値、費用の上限）をownerへ示す。

## 8. ownerへの問い

**問い：Phase 0の結論を受け入れ、次の扱いでよいか。**

推奨案と理由は次のとおり。

1. **新しい有料評価は行わない。** 理由は[7](#7-新しい評価の要否)のとおりで、費用は0 USD。
2. **Hurdleは導入しない。思想の取り込みもG1の是正に限る。** 理由は、対応表の大半が既存の機械の強制と実測で満たされていること、HurdleがPreview段階であること、ADR 0005。
3. **G1は#1979のPhase 1として、`shared-harness`を限定修正する。** 内容は`not-judged`でも`checks`を併記すること。判定と規則は変えない。試験は無料の合成試験だけで、費用は0 USD。配布物は変えない。選択肢は(a)このIssueで直す（推奨）、(b)別Issueにする、(c)現行のままにする（試行ごとの記録から再計算する）。
4. G1の扱いが決まったら、#1979の完了を判断する（closeはownerの判断）。

回答があるまでは推奨案で仮置きする。仮置きしたのはこの記録の結論だけで、`shared-harness`の修正と有料の実行には着手していない。戻し方は、回答に応じてこの節と[結論](#結論)を書き直すことである。

## 限界

- Hurdleのviewer、`docs/authoring.md`、token・費用の算出箇所、実行後のfixtureの改変の検出は読んでいない（**未確認**）。
- `shared-harness`の本体の試験（`harness.test.mjs`）は手元で完了せず、成否は**未確認**。今回の結論はsourceの読取りと、`verdictOf`の合成データでの呼出しに基づく。
- 関連Issueの照合はサブエージェントの要約を基にしている。要の箇所（`verdictOf`、mainとreleaseの一致、Issueの原文）だけを作業者が読み直した。
- 見直しの条件：上の「要否が変わる条件」に加え、Claude Code・Codexの版や、sandbox・`--setting-sources`の挙動が変わった場合（`probe-check`の前提が変わるため）。
