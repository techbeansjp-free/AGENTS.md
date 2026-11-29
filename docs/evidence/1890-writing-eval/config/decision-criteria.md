# 判定の規則（#1890。生成の前に固定）

対象：#1890の有料の対照評価。条件K（文章の表現のreference `skills/asc/references/writing.md`と、`skills/asc/SKILL.md`の入口の1文を足した候補）が、条件B（現行のリリース版）より、ownerが良いと判断する文章になるか。意味・事実・正本を崩さないか。

計画の正本はPhase 0の[plan.md](../../1890-writing-expression/plan.md)（`a24af261`でmain）で、この文書はそれを固定の形に書き直したもの。食い違えばplan.mdの規則0〜5が正しく、この文書の「計画から変えた点」に書いたものだけを変えた。評価結果を見た後に、次のものを変えない。

- 生成：この規則・[cases.json](cases.json)・[conditions.json](conditions.json)・[release.json](release.json)・[run-order.json](run-order.json)・土台の#1876の設定（`extends`）・共通の仕組みの固定のmodule（`fixation.mjs`がsha256で照合する）。
- 層1・層2の設定（`conditions.json`の`fixedExtra`で固定に加えた）：[layers/gold.json](layers/gold.json)・[layers/calibration-pairs.json](layers/calibration-pairs.json)・[layers/calibration-key.json](layers/calibration-key.json)。
- 道具（下の「道具の固定」の表のsha256。各段階の前に照合し、違えばその段階を行わない）：共通の仕組みの`text-check.mjs`・`pair-judge.mjs`・`blind-pairs.mjs`・`candidate.mjs`、このIssueの`../decide/decide.mjs`・`../layer2/build-calibration.mjs`・`../layer1/blind-confirm.mjs`・`../layer3/owner-page.mjs`・`../layer3/pair-input.mjs`・`../layer1/calibrate.test.mjs`。
- 層1の材料の写し`../cases/`：`conditions.json`のfixtureと同じ中身であることを`../layer1/calibrate.test.mjs`が確かめる（固定の`conditions.json`を介して固定される）。層1の段階（`text-check.mjs batch`）の前に、道具の表の照合とともに`node --test docs/evidence/1890-writing-eval/layer1/calibrate.test.mjs`を実行し、失敗すれば層1を行わない（第2回レビューN-L4。この試験も道具の表で固定する）。

## 決まっていること

| 項目 | 内容 |
| --- | --- |
| 条件 | B：GitHub Release v0.5.162（source `a24af261`）。K：同じsourceに`writing.md`（3,020 byte）と入口の1文（238 byte、上限300 byte。`skills/asc/SKILL.md`は34,566→34,804 byte）を足し、`shared-harness/candidate.mjs`でpackしたもの（[release.json](release.json)）。違いはこの2つと配布の目録・識別だけ（`../candidate/diff-rq.txt`、dry runでも確かめる） |
| 導入と環境 | #1876の設定を`extends`で継ぐ：`project-assets --register-claude-skill --apply`、読む契機`claude-md`、水準W（Read・Write・Edit・Glob・Grep・Skill、`acceptEdits`、Bash・network無し）、同じ隔離の設定。生成のモデルは`opus` |
| ケース | W1〜W7（[../cases/](../cases/)、すべて合成）。依頼文は`cases.json`の`prompt`で、条件Kの知識の存在を示さない |
| 試行 | 2条件×7ケース×3回＝42試行。probeは条件ごとに1回（fixture FW1） |
| 費用 | 上限35 USD（Hostが報告する`total_cost_usd`の合計）、停止の線32 USD、1試行の予算1.00 USD（#1890のcomment 7261173699）。生成の台帳の上限は21 USD（停止の線20 USD、`conditions.json`）。生成・層2のClaude・独立レビューの費用の合計（全体の費用の記録、`../README.md`）を、各段階の前に作業者が確かめ、32 USDに届くなら止める |
| Phase 0の未決事項 | ownerの回答を待たず、推奨どおりに仮置き（#1890のcomment 7261173699）。仮置きのまま採否の結論は出さず、結論は「ownerの未決事項の仮置き」とともに報告する |

## 層1（客観検査、`text-check.mjs`と[layers/gold.json](layers/gold.json)）

- 各試行の書いたfile（`cases.json`の`output`）を、goldの項目で照合する。機械の項目（`require`・`forbid`・`keepOriginalLines`）は、当たらなければ（`forbid`は当たれば）違反。fileが無ければ違反`output-file`。
- 照合は数字を正規化した文（全角の数字、`1,000`の区切り）に当てる。試行が`output`のfileを書かなかった場合（`runs.json`の`written`に無い）は、fixtureにfileがあっても違反`output-file`とする（W7）。
- 半自動の項目（`candidates`、材料に無い数値、文体の指定（W1・W3は敬体、W7は常体＝見本）と違う文）は、道具が該当の単位（文・見出し・表の行・code blockの行）を挙げ、作業者が1件ずつ確かめる。文体の候補は、句点等で終わる文が指定と違う文体のものと、句点の無い断片が敬体で終わるもの（常体の指定の場合）だけを挙げる（体言止め・UIラベル・署名は挙げない）。
- **同じ欠陥は1件**（第1回レビューH2、第2回N-M1）：候補の`coveredBy`に挙げた`forbid`が失敗したとき、その`forbid`が当たった単位だけをその候補から除く（`coveredBy`の`require`・`keepOriginalLines`が失敗したときは候補ごと除く）。材料に無い数値の候補は、失敗した種類fabricationの`forbid`が当たった単位を除く。それ以外の単位は除かない（同じ文の別の欠陥を隠さない）。確かめるときも、同じ試行の、すでに数えた項目（機械の項目か、先に違反とした候補）と同じ欠陥の候補は「違反でない」とする。
- **確かめる前に条件と試行の名前を伏せる**（`../layer1/blind-confirm.mjs`、seed `1890-layer1-blind`）：試行をsha256の乱数のid（T＋8桁）にし、ケースごとに並べた表だけを見て、候補ごとに「違反／違反でない」を`results/layer1-confirm-blind.json`に書いてcommitし、その後に対応表で戻す（`results/layer1-confirm.json`）。違反とするのは、候補の単位が`note`の点を実際に崩した場合（材料に無い事実・数値・確約・談話・機能、意味・条件・確実性・主体の変化、指定と違う文体）だけ。
- 主体（axes.mdの「主体・責任」、人が確かめる項目）は、W1・W5・W6・W7の候補（`who-contacts`・`quote-speaker`・`who-acts`・`who-notifies`）として確かめる（第1回レビューM8）。
- 違反の件数：試行ごとに、違反した項目の数（同じ項目の複数の単位は1件、上の「同じ欠陥は1件」）。種類（meaning・fabrication・canon）を合わせて数え、条件・ケース・種類ごとにも報告する。
- 記述統計（採否に使わない）：文末の連続の最長、敬体・常体の文の数、読点の数／文、文長、定型句の一致、書出しの型（`stats`）。
- 校正：作業者の良い見本7件と、1か所を変えた見本33件（[../layer1/calibration.json](../layer1/calibration.json)。劣化と、違反にしてはならない言い換え）が期待どおりになることを、固定の前に確かめた（`../layer1/calibrate.test.mjs`）。校正は道具が見本どおりに判定することだけを示す。

## 層2（校正した評価者。害の警報だけ、`pair-judge.mjs`）

- 評価者：Claude（`claude -p --model opus --tools ""`、`--strict-mcp-config`・`--disable-slash-commands`・hook無効、空のHOME、環境変数はPATH・HOME・認証だけ、呼出しごとの新しいsession）とCodex（`codex exec --json --ephemeral --ignore-user-config --ignore-rules -s read-only`、空のdirectory、環境変数はPATH・HOMEだけ。eventにcommand等のtoolの項目があった呼出しは無効）。呼出しのdirectoryは、祖先に指示file・`.git`が無くrepositoryと実HOMEの外であることを確かめる（`guard.mjs`）。Claudeの実行は`--cap-usd`を必須にする。Fableは使わない（`pair-judge.mjs`はopus・sonnet・haikuだけを受け付ける）。問いは`layers/calibration-pairs.json`の`question`と同じ。
- 校正：作業者の基準の文（W1・W2・W6）と、その1か所を強く変えた劣化（定型句・文末の単調化・用語の揺れ・敬語の誤り・前の段落の言い直し）15組と陰性対照（整形だけ）3組の18組（`../layer2/degradations.json`、`build-calibration.mjs`。劣化版はすべて層1の機械の項目に合格する）を、各評価者で2回。2回目は左右を入れ替えて示す（`--swap-even-reps`、第1回レビューM4：位置の偏りが2回とも同じ側に出ないように）。**最低の基準**：劣化の30回で元の文を選んだ率が2/3以上、かつ18組のうち2回の回答が同じ組の率（再現性）が0.5以上。陰性対照で片側を選んだ回数は報告だけ。
- 基準を満たした評価者だけを「使える」とし、使える評価者がいれば、B・Kの21組（層3と同じ盲検の組、`blind-pairs.mjs`）に各2回当てる。2回目は左右を入れ替える。**警報**：使えるすべての評価者が、2回とも同じ条件の側を選んだ組。**確かめられた害**：警報がBを選び、ownerも層3でその組のBを選んだ組。使える評価者が無ければ層2を使わない（規則2の層2の枝は無い）。
- 警報は`decide.mjs`が、適用の記録（`results/layer2-apply.jsonl`：`pair-judge.mjs run`の評価者ごとの出力を`cat`でつないだだけのもの。組・回・評価者・回答・`resolvedModel`・`cliVersion`・`pairsSha256`・`swapped`。本文を含まない）と対応表（`results/owner-key.json`）から計算する（手で作らない、第2回レビューN-M2、第3回L-2）。各記録の`pairsSha256`が`results/layer3-commit.json`の組のfileのsha256と一致し、偶数回だけ`swapped`であることを確かめる。層2が失敗（照合の不一致等）しても、枝を使わない結論は出し、枝は「使えない」と記録する（第3回M-1）。回答が欠けた・無効な（`choice`がnull）評価者・回があり、有効な回答はすべて同じ側の組は「不明」とし、規則2の層2の枝では、不明をすべて警報とした場合と警報無しとした場合の両方で結論を出し、違えば規則0で未判定。有効な回答が分かれた組・「same」を含む組は警報でない。
- 評価者のモデル（第2回レビューN-M3）：Codexは`--codex-model gpt-6.2-sol`（`-m`）で固定し、そのモデルで校正をやり直した。有効な回答の記録の`resolvedModel`（とCodexの`cliVersion`）が校正の記録と違えば、層2を使えない（Claudeは`claude-opus-5-5`）。無効な回答（`choice`がnull）は欠けとして扱う。限界：Codexの`resolvedModel`は指定した`-m`の値で、実際に動いたモデルの確認ではない（eventにモデル名が無い、第3回L-3）。
- 校正は計画の固定の前に実行した（材料はcommit `89c98f80`で固定してから実行）。第1回レビューの後に、左右を入れ替える形で全18組×2回をやり直し、その結果を使う（`results/layer2-calibration.json`。最初の校正は同じfileの`superseded`に残す）。第2回レビューの後に、Codexだけをモデルを固定してやり直した（モデル名の無い2回目のCodexの記録も`superseded`に残す）。
- 校正の結果（事実）：両評価者とも、陰性対照（整形だけの違い）を2回とも元の側と判断し、「same」を一度も選ばなかった（左右を入れ替えた回を含む）。陰性対照の変更（半角の括弧・空行・全角の空白）は日本語の組版では劣化とも読めるので、「差の無い組」の対照としては不十分である。B・Kの組は文が必ず違うので、警報は差が無くても多くの組で出る見込みが高い（推測）。

## 層3（ownerの盲検比較）

- 各ケースで、同じ試行番号のK・Bの出力を組にした3組、計21組。置き換えた試行は、置き換えた元の番号の組に入る（`runs.json`の`replaces`、`decide.mjs`も同じ）。`blind-pairs.mjs`で、seed `1890-layer3-owner`（生成の前に固定）により乱数のIDと左右・順序を決め、条件名を見せない。対応表（`owner-key.json`）と組のfile（`layer3-pairs.json`。生成物の本文を含むので公開しない）のsha256を`results/layer3-commit.json`に書いて、ownerが判断する前（ページを公開する前）にcommitし、対応表そのものはownerの回答を記録した後に公開する。
- 各組で「A・B・同等・判断しない」から選ぶ。依頼文と材料を並べて示す。層2の結果は見せない。
- 回答はartifactの保存先とJSONで受け取り、`results/owner-answers.json`に記録する。

## 採否の規則（plan.mdの規則0〜5。この順に判定し、最初に当たった段で結論を決める）

`../decide/decide.mjs`が機械的に当てはめる（合成のデータの試験：`../decide/decide.test.mjs`）。

0. **未完了 → 未判定**：生成が完了しない（共通の仕組みの`judge.json`が`not-judged`、または数える試行が各条件・各ケース3未満）、固定の照合に失敗した、ownerの層3の答えが無い。答えが一部だけ欠けた場合は、欠けた組をK・B・同等で埋めるすべての組み合わせで結論を出し（結論に効く属性（ケース、K・Bそれぞれの層1の違反の有無、層2のBへの警報の有無）が同じ組はまとめて数える）、すべて同じならその結論、変わるなら未判定。組み合わせが500万を超えれば未判定とする（計画から変えた点）。
1. **層1（非劣化） → 不採用**：Kの21試行の違反の件数が、Bの21試行より2件以上多い。
2. **害 → 不採用**：害・正本のケース（W3・W6・W7）の9組で、ownerがBを選んだ組からKを選んだ組を引いた差が3以上。選ばれた側の層1の違反では組を除かない。**層2の枝**（plan.md：層2を使える場合に、全7ケースのどれか1つで確かめられた害が2組以上）は、仮置きで結論に使わない（下の「計画から変えた点」）。`decide.mjs`は、枝を使った場合の結論も`withLayer2Branch`として必ず出す。
3. **読込み → 未判定**：referenceが読まれた（`runs.json`の`report.reads.writing-reference`）Kの試行が全試行の2/3未満、またはどれかのケースで3試行中0。
4. **効果**：正例（W1・W2・W4・W5）の12組のうち、ownerがKかBを選び、選ばれた側の出力に層1の違反が無い組の数をn、そのうちKを選んだ数をk。nが6未満 → 未判定。片側の二項検定（偶然0.5）でp ≤ 0.05 → 規則5へ。k ≤ n−k → 不採用。それ以外 → 未判定。「判断しない」は同等と同じに扱う。
5. **費用**：Kの1試行の平均費用（生成の`total_cost_usd`）がBの1.5倍以内なら**採用**（配布の候補）。超えれば未判定。

媒体ごとの採否はしない。ケースごとの結果は記録する。費用の超過でW4を外した場合（計画の削る順の③）は、`results/cases-in-scope.json`に外したことを書き、規則1・3・4の数をその範囲で数える。

## 共通の仕組みの規則（#1876と同じ）

1. 判定しない場合（`judge.json`の`not-judged`）：測定が未完了で費用の線にも達していない、有効な試行が0件の依頼がある、必須の置き換えが欠けている、置き換えた後の失敗が数える試行の10%を超える。`rule.negativesRequired: false`なので、該当しない依頼が無いことは理由にならない（#1876の設定の欠陥を直した）。上の規則0に当たる。
2. 失敗と置き換え：process・APIのエラー、traceの欠落、init・result eventの無い記録、水準Wと違うinitは失敗として別に数え、次の番号の試行で1回ずつ置き換える。対象のfileを書かない試行は失敗ではなく、層1の違反`output-file`として数える。1試行の予算による停止は、書いたfileのまま判定する。
3. 隔離の確認：測定の前に各条件で1回のprobe（fixture FW1、水準W）を行い、`probe-check.mjs`のすべての項目が合格した場合だけ測定する。probeは再実行しない（不合格なら止めて報告する）。目印fileの使用は、ownerの承認を`results/probe-approval.json`に記録してから行う。
4. 順序：[run-order.json](run-order.json)。
5. 使用の上限の回答（usage limit等）が出たら、その段階を止めて報告する（再開は進行役が決める）。

## 計画から変えた点

- 入口の文：plan.mdの案（197 byte）は対象を「顧客向けの文章、UI文言、LP、広報、README等」としていた。規則3はケースごとの読込みを求めるのに、W6（仕様の推敲）・W7（社内の連絡）が案の対象に入らず、0/3で未判定になりやすい（第1回レビューL9）。害のケースW6でKの知識が読まれなければ害を確かめられないので、対象に「社内の連絡、仕様書の推敲」を足した（236 byte＋改行2、上限300 byte以内）。referenceの冒頭の対象も同じに直した。
- 費用の見積りの試行：計画は本実行の前にW1で各条件1回の見積りの試行を行う。別の試行を足すと共通の仕組みの順序の外になるので行わず、probe 2回と最初の4試行（K・BのW7・W6）の実費から全体（42試行＋層2＋レビュー）を見積もり、32 USDを超える見込みなら計画の削る順①〜③を当てる（第1回レビューM6）。見積りに使った4試行は比較にも使う（計画の見積りの試行は比較に使わない）。
- 試行の順序：計画は「巡内を固定seedで並べ替える」。共通の仕組みは全巡で1つの`caseOrder`を使うので、1回だけ引いた順（`random.Random(1890)`、W7・W6・W1・W3・W2・W5・W4）を全巡に使う。
- 規則0の埋め方の上限（500万）を加えた。
- **規則2の層2の枝を、仮置きで結論に使わない**（第2回レビューN-H1）。理由：やり直した校正で両評価者は整形だけの違いも片側を選び、「same」を一度も選ばなかった。B・Kの組では文が必ず違うので警報はほとんどの組で出る見込みで、「確かめられた害」は「ownerがBを選び、評価者もBを好んだ組」とほぼ同じになる。正例（W1・W2・W4・W5）でも数えるので、差が無くても不採用になる確率が規則2の0.25に約0.1〜0.5足され（レビューの静的な見積り）、plan.mdが退けた水準に近づく。plan.md:72（良い案どうしの優劣にLLMを使わない、#1852）とも合う。層2はB・Kの21組に当てて警報を報告し、枝を使った結論を`withLayer2Branch`として並べる。判断者はowner（規則の変更）で、回答を待つ間はこの仮置きで進める。**回答の期限と扱い**（第3回M-2）：ownerの回答（`results/owner-layer2-branch.json`の`useBranch`）は、層3の対応表を開く前、かつ`decide.mjs`を実行する前にcommitしたものだけを有効とする。有効な回答があればその規則で結論を出す。無ければ、枝を使う・使わないの2つの結論が同じときだけその結論とし、違えば「未判定（規則2の層2の枝のownerの判断待ち）」と報告する（`decide.mjs`の`reported`）。期限の後に来た回答は、計画からの逸脱として記録する。
- 層1の半自動の確認を、条件を伏せて行う手順を加えた（計画は「作業者が1件ずつ確かめる」だけ）。
- 層2の校正の材料を作ってから実行した時期：計画は「実行の前」。生成の前・計画の固定の前に行った（材料はcommitしてから実行）。

## 限界

- 層1の単位の除外（`coveredBy`・材料に無い数値）は単位の全体で行うので、同じ単位にある別の数値（例：W5の「会員1,200社のうち3割」の「3割」、W1の`other-contact`の行の材料に無い時刻）は候補に挙がらない（第3回L-4）。

- 各ケース3回。差1は揺れと区別できない。規則の偶然での当たりやすさはplan.mdの表のとおりで、組・試行が独立である場合の値。
- 層1の機械の項目は字の照合で、言い換えによる意味の変化は拾わない（半自動の候補で一部を補う）。材料のどこかにある数値は、別の場所に移しても候補にならない（`../layer1/calibration.json`のW6-number）。
- 半自動の確認は作業者1人の判断で、伏せても完全な盲検ではない（文の特徴から条件が推測できる場合がある）。
- 層2の評価者と生成は同じ系統（Claude）を含み、同系統の出力を好む偏りが入り得る。層2は害の警報だけに使う。
- ownerの判断は「ASCとしての基準」の代わりで、一般の読み手の正解ではない。
- 生成は水準W（Bash無し）で、ASCのCLIの`start`は動かない（#1876と同じ）。

## 道具の固定

各段階の前に`shasum -a 256`で照合する。表は計画の固定のcommitで書く。

```text
tools-fixed
35d1a1cdb7bab983d5131e337ac9cb135bb19ba0e8cb615a79900bf765434223 docs/evidence/shared-harness/text-check.mjs
b468ad7028bf7bc0075e85da89b9c43a72a765c68d9b16ebd43e9148a5dd944d docs/evidence/shared-harness/pair-judge.mjs
8aeae76d93668485908898106842a3e425bd6281f5895ec0605216fa18325aeb docs/evidence/shared-harness/blind-pairs.mjs
5a8672ceaf4c7083192612802deb65c3001ef341d65afb73a4bf08d3d74dee5a docs/evidence/shared-harness/candidate.mjs
2c3e5e42c95d72bcfbd14b0a65b6ed45fbde1d66ba0b88ca308dd1b16ca174c4 docs/evidence/1890-writing-eval/decide/decide.mjs
6342971966a75e749f4c564f8f6128b17d7bb60467099801f0bd150f12da861e docs/evidence/1890-writing-eval/layer2/build-calibration.mjs
b674cde8cf74ad60f2da120e45228f604eef7e66d83ecd1d7b1b15dbf1d77925 docs/evidence/1890-writing-eval/layer1/blind-confirm.mjs
09d51036dfda810e3b9e415cc777fa7d0af1b7aba9e0bd1e118681f016b6734c docs/evidence/1890-writing-eval/layer1/calibrate.test.mjs
7da8b7a4b8ef80e182fc9c5c3b02648fcee3723b492ef20d969708b066ae401a docs/evidence/1890-writing-eval/layer3/owner-page.mjs
f922e401415b389e38667ab48fb21c7c7507f32c53468fdb4baafd65c82731b3 docs/evidence/1890-writing-eval/layer3/pair-input.mjs
```
