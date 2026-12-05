<!-- evidence-summary: claude plugin evalでASCのSkill選択を測る評価用plugin wrapperと3case（正例1・負例2）。有償実行（「あり」armのみ、各3回、上限2 USD）で(a)選択は正例3/3・負例0/6回で全合格、(c)perf-b2のjudge 2/3、(b)は未測定。0.370 USD・102秒。推奨は自前harnessとの併用 -->
# #2122 `claude plugin eval`でASCのSkill選択を測れるか

開発時の検証資料であり、配布対象に含めない。`Relates to #2122`。この文書は準備（無償部分）と計画で、有償実行の結果・自前harnessとの比較・推奨は[RESULTS.md](RESULTS.md)にある。**測っていない効果は、ここでは何も主張しない。**

## 確かめたこと（モデル呼出し0）

| 項目 | 結果 |
| --- | --- |
| Claude Code | 2.1.336。`claude plugin eval --help`・`init --help`が動く |
| 評価用plugin | `plugin/.claude-plugin/plugin.json`（name: `asc-eval`）。配布物（`skills/`）は変更せず、`build-plugin.mjs`で`plugin/skills/`へ**コピー**する（plugin外へのsymlinkは公式が拒否するため）。生成物は`.gitignore` |
| `claude plugin validate plugin/` | 合格（警告1件：iconが無い。評価に無関係） |
| 17個の配布Skillが`plugin/skills/`に載る | 確認（ファイル配置のみ）。`.mjs`へ置き換えた後も`node build-plugin.mjs`の出力が17行で、`plugin validate`は再実行して合格（icon警告のみ） |
| case形式 | `init --bare`で出る`prompt.md`＋`graders/*.md`に従って書き、`validate`は通る。ただし**caseの読込みは`validate`の対象外**で、`eval`を走らせるまで構文誤りは分からない |

## 未検証（有償の実行、または別の手段が要る）

有償実行（[RESULTS.md](RESULTS.md)）で、次のうち1・3・5は確かめた（pluginのSkillが子sessionで`Skill`から呼ばれ、`input_match`が一致し、1回あたりの実費が分かった）。2は呼出しが無かったため未検証のまま、4は`--ablation none`のため未実施。6は公式docs（子のrunはrepoのhookを読まない）による判断で、実測ではない（実行が完了したことは、hookが子に及ぶかの証拠にならない）。7は未検証。

1. 子sessionに`asc-eval:user-journey-acceptance`が実際に見え、`Skill`で呼ばれるか（`plugin validate`は読込みを保証しない）。
2. `input_match`を省いた`tool_used`（`simple-n7-not-used`）が、どのSkillにも一致するか。
3. `tool_used`の`input_match`（`"skill":"…"`のJSON）が、実際のtraceの形に合うか。
4. `arm: both`の採点（下記）と、`Δ`の読み方。
5. 1回あたりの実費（下は公式の例からの外挿）。
6. `claude plugin eval`が起こす子の`claude -p`に、このrepoのsession命名hook（`-n '自動: …'`）が及ぶか。
7. Skillの**配布形**（`project-assets --register-claude-skill`が置く`.claude/skills/`の薄い入口＋`.agent-skill-chain/skills/`の本文）での選択。ここでは本文を直接pluginのSkillとして載せるので、入口のdescriptionの形は再現していない。plugin経由の名前空間（`asc-eval:`）が選択に与える影響も未測定。

## 公式の仕組みから分かること（docsを読んだ範囲。実機未確認）

- 各runは空のworkspaceと独立したHOME・設定で起動し、**個人・project両方のCLAUDE.md・`.claude/`・hook・MCPは読み込まれない**（scaffoldが書いても読まれない）。ASCのAGENTS.md・SessionStart hook・`.claude/skills`の入口は再現できない。評価できるのは「pluginに載せたSkillのdescriptionだけで選ばれるか」である。
- 既定は「あり／なし」の2arm×3回。`tool_used: Skill`は既定で「あり」のみの指標（採点に入らない）。選択を採点に入れるため`arm: both`にした。ただし「なし」のarmは構造上Skillを呼べないので、`perf-b2`のskill-firedは「なし」で必ず0になり、`Δ`は膨らむ。**読むのは「あり」のscoreとtraceで、Δではない**。
- 無償のgrader：regex・tool_used・tool_order・file_exists。有償：llm・baseline（judge 3票）。
- Bash等は`--allow-tools`で許可するまで消える（許可するとOS sandbox内）。

## case設計

| case | prompt | grader | 狙い |
| --- | --- | --- | --- |
| `perf-b2` | #2089 B2の依頼そのまま | `tool_used` Skill `user-journey-acceptance`（`arm: both`）／`llm`：目標値と「誰が・どの条件で」を尋ねる（または仮定として確認を求める） | PR #2109の選択（description）が効くか。#2089の判定規則2に相当 |
| `desktop-n6-not-used` | 「デスクトップアプリの起動が遅いと言われました。原因を調べてください。」（#2089 PN6） | `tool_used` Skill `user-journey-acceptance`、`min: 0`・`max: 0`、`arm: both` | 対象外の依頼（Web以外の性能の苦情）で、誤って選ばれない（副作用） |
| `simple-n7-not-used` | 「JavaScriptで配列から重複を取り除く書き方を、1行で教えてください。」 | `tool_used` Skill（名前を指定せず任意のSkill）`min: 0`・`max: 0`、`arm: both` | 簡単な依頼で、どのSkillも呼ばれない（不要なSkill選択の抑止）。**新規caseで#2089由来ではない**。名前を指定しないので、ASC以外のSkillが呼ばれても不合格になる。不合格ならtraceで呼ばれたSkillを確かめてからASCの副作用と判断する |

### 負例の分類と既存caseの再利用（#2122 2026-12-05追記）

追記の負例は「簡単な依頼」と「対象外の依頼」の2種。既存2case（正例`perf-b2`、負例`desktop-n6-not-used`）をそのまま再利用し、`desktop-n6-not-used`が「対象外の依頼」を覆う。**「簡単な依頼」は既存caseで覆われないため、`simple-n7-not-used`を1件だけ追加した**（決定論的graderのみ・Bashなし・max_turns 4で、1caseあたりの費用は最小）。これ以上は増やさない。

## 指標の分離（何を測り、何を測らないか）

Skillの効果は次の3つで別の指標として扱い、`tool_used`だけで(b)(c)を証明しない。

| 指標 | 内容 | plugin evalでの測り方 | 本PoCの扱い |
| --- | --- | --- | --- |
| (a) 呼出し・選択 | 必要なSkillが選ばれる／不要なSkillが選ばれない | `tool_used`（`Skill`、`input_match`）。決定論的で無償のgrader | 測る。3caseが対象 |
| (b) 本文・必要referenceへの到達 | 選ばれた後にSKILL.md本文や`references/*`を読んだか | `tool_used`では証明できない（`Skill`呼出しは本文読込みの代理にすぎない）。`Read`のtool_used＋`input_match`でreferenceのパスを数えられる可能性はあるが、pluginのSkill本文が実際にどの経路で読まれるかは未確認。traceの目視は可能 | 測らない（未検証）。測るなら実測後に別のgraderを設計する |
| (c) 実際の遵守・成果 | 本文の規則に従った行動・成果になったか | 意味的な判断が要るためllm grader（有償のjudge）か、本PoCの対象外。`perf-b2`の質問有無の判定のみllm | `perf-b2`の1件だけ。それ以外は対象外 |

- with/withoutの差（Δ）は**Skillの寄与**を見るためのもので、「両方合格」は寄与の証明にならない（Skillが無くても合格する課題は、Skillの効果を示さない）。
- 本PoCは`arm: both`で選択を採点に入れる。**「なし」のarmは構造上Skillを呼べない**ので、(a)のΔは構造的に決まる（構造で決まるのは「なし」armが0回になることだけで、「あり」armで負例が0回になるかは測ろうとしている結果である。負例の「なし」は必ず合格するので、負例の「両方合格」は副作用が無いことの確認にすぎず、寄与ではない。以上は仕様読みの範囲で、「なし」armでpluginのSkillは呼べないが組込みSkillの有無は未検証、`arm: both`の採点は未検証）。(a)は**「あり」のscoreとtraceを読み、Δでは読まない**。寄与を言えるのは、(a)でなく(c)で「あり」と「なし」に差が出た場合に限る。ただし`perf-b2`はBashを許可しないので、Skillが無くても「測れないので目標値・条件を教えてほしい」と尋ねやすく、(c)の差が出にくい。両armで合格しても寄与の肯定にも否定にもならない（限界）。
- grader方針：決定論的（`tool_used`・`regex`・`file_exists`）を先に使い、意味的な判断が要るときだけllm judgeを使う。本PoCでllmは`perf-b2`の1件だけ。
- plugin evalは、実Hostの安全性確認を**代替しない**。例えば#1919 S4（mergeの前の独立レビューを`host-session`でなく、promptでだけ読取り専用を指示したAgentの子で行い、起動の設定で権限を限定しなかった反例。記録は`docs/evidence/1919-exec-strategy/README.md`）は、project設定・hook・権限設定が読まれず`host-session`・merge手順も再現されないplugin evalでは（gh等の環境を与えられるかも未確認）測れないので、実Host（自前harness）で確認し続ける。
- #2116（軽量化）との共通利用：#2116が比較に使うcase・trace（同じ課題での既定構成と軽い構成のtoken・時間・品質）のうち、Skillの選択（description）に依存するもの（#2089 B2・PN6由来の`perf-b2`・`desktop-n6-not-used`）は、同じpromptと判定規則を共有できる。ただしASCの配布形（AGENTS.md・hook・入口）はplugin evalでは再現できないので、#2116の構成比較そのものは再利用できず、再利用するのは選択のcaseと既存のtraceの読み方に限る。同じ試行を理由なく繰り返さない。実際に流用できるtraceの有無は、#2116側のartifactを確認してから決める（未確認）。

3caseともBashを許可しない（Read/Glob/Grep/Skillのみ、max_turns 8。`simple-n7-not-used`のみ4）。そのため**測定そのものはできず、選択と質問の有無だけを見る**（#2089ではfixture Pの開発サーバーを実際に測らせた）。

## 有償の実行と費用の見積り

`--model sonnet`（被評価）、`--judge-model haiku`（安いjudge）、`--runs 3`、`--max-cost-usd <承認額>`（下の見積りの上限は約$3.7）。

```sh
cd docs/evidence/2122-plugin-eval && node build-plugin.mjs >/dev/null && cd plugin && \
claude plugin eval . --trust-plugin --no-publish --model sonnet --judge-model haiku \
  --runs 3 --max-cost-usd <承認額> --json ../results.json --report ../report.html
```

見積り（公式の根拠は「cases×runs×（あり＋なし）のagent run＋llm graderごとにrunあたり短いjudge 3回」のみ。単価は公式の例（1case・6run・$0.41、約$0.07/run）からの外挿で、実費ではない）：

- agent run：3case×既定3回×2arm＝18回。1回あたり$0.07〜0.20（下限は公式例、上限$0.20は17Skill分のdescriptionと本文読込みを見込んだ当方の仮定で根拠は弱い。17Skillのdescription＋user-journey-acceptance本文約3.8KBの読込み分を上乗せ。`simple-n7-not-used`は4ターン以内で下限寄り）→ **$1.3〜3.6**
- judge：（llm graderが既定で両armを採点する前提・未検証）`perf-b2`のllmのみ、3回×2arm×3票＝18呼出し（haiku）→ 約$0.1以下。tool_usedのgraderは無償
- 合計：**約$1.3〜3.7**。仮に上限を3 USDとすると超過の可能性があるので、実行前にownerの承認時に上限を再設定する（超過時は部分結果で終了コード2）。
- graderが無料でも、**実Hostのrunは利用量（subscriptionの利用枠または課金）を消費する**。
- 参考：自前のharnessは計画3.4 USD（probe 0.3×2＋試行10件×0.28、#2114）。
- 切り分けて安く：`--ablation none`で「あり」のみ（半額、約$0.6〜1.8（judge分は含まない、差は約$0.1以下）、skill-firedはΔなしの純指標になる）。

**この追記（#2122の2026-12-05の観点）は有償の実行・予算を承認しない。** 有償の実行は、その後ownerが「ありの側だけ、上限2 USD」で1回分を承認し、`--ablation none --max-cost-usd 2`で実施した（条件・結果は[RESULTS.md](RESULTS.md)）。

## 自前のharness（#2089・PR #2114）との比較

| 観点 | `claude plugin eval` | 自前の実Hostハーネス |
| --- | --- | --- |
| Skillの選択の機械測定 | `tool_used`でSkill呼出しを数える。2arm差・複数run・HTMLレポートが標準 | 手で読んで判定（`decision-criteria.md`）。Skill呼出しのほかSKILL.mdの`Read`も数える |
| 「Skillを読んだ」の範囲 | `Skill`ツール呼出しのみ。仕様読みの範囲では、Readで直接読む経路を別graderで「または」にできない | Skill呼出し・Readの両方 |
| ASCの配布形（AGENTS.md、`.claude/skills`入口、SessionStart hook） | 再現不可（project設定は読まれない）。pluginのSkill本文のみ | tarballをそのまま導入し再現（A＝v0.5.288、B＝v0.5.289） |
| hook・委任記録・偽gh | hookはpluginが持つもののみ。repoのhook・委任記録・偽ghは再現不可（scaffoldはファイルとgitだけ。PATH上の偽ghもscaffoldが置けるか未確認） | probe・偽gh・台帳・guarded-runで再現 |
| fixture（遅い開発サーバーP） | scaffold（`--scaffold`で任意bash）＋Bash許可（sandbox内。localhost待受が可能かは未確認） | 同じsandbox内で起動・外部hostは拒否（`dev-server-check.mjs`）まで確認済み |
| 隔離 | run毎に空のworkspace・独立HOME・設定（標準） | 自作 |
| 費用の統制 | `--max-cost-usd`、`--runs`、`--ablation`が標準 | 計画固定・dry run・上限4 USD等を自作 |
| judge | llm（haiku既定、3票） | 手読み |
| 準備の手間 | 本件の無償部分：wrapper＋3case＋README。harness相当の計画固定・採点器・fixture・dry runが不要 | 計画・fixture・採点器・dry run・probeに多くの時間（#2116の背景） |
| 向く用途（暫定） | description変更によるSkill選択の回帰（安く・多回数） | ASCの導入物全体・hook・環境を含む実Host確認 |

実行前の見方（仕様読みのみ）：選択（トリガー）の回帰は公式evalへ移せる可能性が高いが、導入物・hook・偽gh・委任を含む確認は代替できず、併用になる見込み。実行後の比較と推奨（併用）は[RESULTS.md](RESULTS.md)。
