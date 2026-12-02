<!-- evidence-summary: 文章の表現の知識の有料の対照評価：未判定（規則4：正例で差が偶然と区別できない）。配布物は変えない -->
# 文章の表現の知識の有料の対照評価（#1890）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1890-writing-expression](../1890-writing-expression/README.md)、計画は[plan.md](../1890-writing-expression/plan.md)）の評価を、固定し実行するための記録。B（現行のリリース版v0.5.162）とK（Bに文章の表現のreferenceと入口の1文を足した候補）を、W1〜W7×3試行で比べる。

| file | 内容 |
| --- | --- |
| [config/](config/) | 共通の測定の仕組みの設定（判定の規則は[config/decision-criteria.md](config/decision-criteria.md)）。`layers/`に層1のgoldと層2の校正の組 |
| [candidate/](candidate/) | 条件Kの差分（`writing.md`・`entry.txt`）と、Kとリリース版の`diff -rq`。tarballは共通の仕組みの`candidate.mjs`で作る |
| [cases/](cases/) | W1〜W7の材料（すべて合成。`conditions.json`のfixtureと同じ中身） |
| [layer1/](layer1/) | 層1の校正：作業者の良い見本（`samples/`）、1か所を変えた劣化（`calibration.json`）、試験（`calibrate.test.mjs`） |
| [layer2/](layer2/) | 層2の校正の材料（`degradations.json`）と組を作る`build-calibration.mjs` |
| [decide/](decide/) | 採否の規則0〜5を当てはめる`decide.mjs`と試験 |

共通の仕組みに足した汎用の道具（Issueのfileを持たない。試験は`shared-harness/test/text.test.mjs`）：`candidate.mjs`（候補のpackage）、`text-check.mjs`（層1）、`pair-judge.mjs`（層2）、`blind-pairs.mjs`（盲検の組と対応表）。

> **ownerへ（層3に答える前に）**：回答を終えるまで、このREADMEの「結果」の節、`config/results/`の`layer1*.json`・`layer2-apply.jsonl`・`decision-interim.json`、PR #1922の差分を開かないでください。条件名つきの層1の抜粋と、ページの組のidごとの層2の回答が入っており、組の条件を推定できます（結果の独立レビューH1）。回答の記録に、回答の前にこれらを見たかどうかを残します。

## 状態

計画を固定（commit `8838959f`、`config/results/fixation.json`）し、probe 2回・生成42試行・層1・層2の適用・層3（ownerの決定でFableとCodexの協議に替えた、[config/plan-change-layer3.md](config/plan-change-layer3.md)）まで実行した。**結論は未判定（規則4：正例で差が偶然と区別できない）。** 規則2の層2の枝を使えば不採用（規則2、W4）になるが、ownerの回答（`useBranch: false`）で枝は使わない。配布（`skills/`）は変えない。

## ownerの決定（2026-11-30）

- ownerの層3の盲検比較の回答は、ownerの個人の私的な判断なので、結論にも参考にも使わない。回答はこのrepositoryにもPRにも写さない（ページの保存先`answers/owner`も読まない）。上の「ownerへ」の注意は、回答の前のためのもので、この決定で用が済んだ。
- ownerは「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」と述べた。層3の判断者を、FableとCodexの協議に替える（計画の変更、[config/plan-change-layer3.md](config/plan-change-layer3.md)。実行の前に記録）。規則0〜5と固定の記録は変えない。
- 規則2の層2の枝のownerの回答（`config/results/owner-layer2-branch.json`、`useBranch: false`）は規則への回答なので、そのまま使う。

## 結論（2026-11-30、層3の後）

手順（[config/plan-change-layer3.md](config/plan-change-layer3.md)）：道具の表（`tools-fixed-layer3`）を照合してから、FableとCodexの1回目（各21組×2回、2回目は左右を入れ替え）と協議（21組×2）を実行した。答え（`config/results/layer3-answers.json`）と要約（`config/results/layer3-judges.json`）をcommit（`8fd213db`）してから、対応表のsha256が`layer3-commit.json`の`47805014…`と一致することを確かめ（`shasum -a 256`の出力：`47805014e5caf1a9707ff5bbd0c5a2c7bb46dcc9db5211924ab0011cf0589f23  config/results/owner-key.json`。`decide.mjs`・`deliberate.mjs decide`はこの照合をしないので、作業者の手作業の記録。結果の独立レビューL-4）、`config/results/owner-key.json`としてcommitし、`layer3/deliberate.mjs decide`で結論を出した（`config/results/decision.json`）。

事実（固定の規則と記録による）：

- 層3の記録：1回目 Fable 42回・Codex 42回、協議 42回。無効・道具の使用・上限の応答は0。モデルは`claude-fable-5-2`・`gpt-6.2-sol`（`codex-cli 0.171.0`、層2の校正と同じ）。1回目の2回が割れていた組を協議で一方に決めたのはFable 5組・Codex 8組で、1回目に2回とも同じ側だった判断を協議で変えた組は0（結果の独立レビューL-1）。組の答えは、合意14組（K 8・B 6）、両者same 1組、なお違った6組（`skip`、同等として数える）、欠け0。

| ケース | Kを選んだ | Bを選んだ | 同等（same・skip） |
| --- | --- | --- | --- |
| W1（正例） | 1 | 0 | 2（skip 2） |
| W2（正例） | 1 | 0 | 2（skip 2） |
| W4（正例） | 0 | 3 | 0 |
| W5（正例） | 2 | 0 | 1（skip 1） |
| W3（害・正本） | 1 | 2 | 0 |
| W6（害・正本） | 2 | 0 | 1（skip 1） |
| W7（害・正本） | 1 | 1 | 1（same） |
| 計 | 8 | 6 | 7 |

- 規則0：当たらない（欠け0）。
- 規則1：K 0件・B 4件。当たらない。
- 規則2：害・正本の9組で、Bを選んだ組3（W3 2・W7 1）、Kを選んだ組4（W3 1・W6 2・W7 1）、差は3−4＝−1（閾値3）。当たらない。
- 規則3：門を通る（21/21、各ケース3/3）。
- 規則4：正例の12組で、KかBを選び選ばれた側に層1の違反が無い組はn＝7（W1 1・W2 1・W4 3・W5 2）、うちKはk＝4。片側の二項検定p＝0.5（> 0.05）、k＞n−kなので**未判定**。
- 規則5：判定に至らない（費用の比は1.0555）。
- 規則2の層2の枝（参考。`useBranch: false`で結論に使わない）：層2の警報5組（Bへ：W4-1・W4-2・W4-3、Kへ：W5-1・W6-3）。W4の3組はすべて判断者もBを選び、確かめられた害がW4で3組（2以上）なので、枝を使えば**不採用**（規則2）。
- 判断者ごと（協議の後の21組、条件に戻したもの）：Fable K 10・B 10・same 1、Codex K 12・B 8・same 1。1回目（各42回）：Fable K 19・B 21・same 2、Codex K 22・B 20・same 0。
- 費用：Fable 1回目4.4719 USD・協議2.4190 USD（計6.8909）。Codexは報告なし。

推測・限界：

- このケースと試行数では、Kの文章の表現の知識が文章を良くするとも悪くするとも言えない。正例でKが選ばれたのは4/7で、W4を除けばK 4・B 0だが、W4（CLIのREADME）では3組ともBが選ばれた。
- W4では、層2（Claude opus・Codex）の警報も3組ともBの側だった。ただし、Codexは層2と層3の両方にいるので独立な確かめではない（計画の変更の限界）。W4では、Kの出力の常体（である体）・認証の説明の置き方・`export`の例の有無が、選ばれなかった理由に挙がった（推測。3組だけで、技術文書の全体には広げられない。理由の要約は`layer3-judges.json`、結果の独立レビューL-3）。
- Phase 0の未決事項は、推奨どおりに仮置きしたまま（#1890のcomment 7261173699、結果の独立レビューL-2）。
- 6組は協議の後も2者が割れた。判断者は生成と同系統（Fable）を含み、校正していない。ownerの`useBranch: false`は、ownerが層3を判断する前提で出したもの（計画の変更の限界）。
- 生成・層1・層2は、mainを取り込む前の共通の仕組みで行った。層3はmerge（`fe6a8d61`）の後に行ったが、使った道具（`tools-fixed-layer3`のsha256）はmainの変更を含まない。`decide.mjs`と`blind-pairs.mjs`はmergeの前後でsha256が同じで、途中の判定の出力もmergeの前後でbyte単位で同じだった。

## 結果（2026-11-30、層3の前の途中の記録。上の結論で置き換えない）

事実（固定の規則と記録による）：

| 項目 | K | B |
| --- | --- | --- |
| 数える試行 | 21（失敗・置き換え0） | 21（失敗・置き換え0） |
| 文章の表現のreferenceを読んだ試行（規則3） | 21/21（各ケース3/3） | —（referenceが無い） |
| 層1の違反（規則1） | 0 | 4（機械：W6の`warning-twice`×3、確かめ：W1の`prevention-certainty`×1） |
| 層1の半自動の候補（確かめた数） | 69 | 69 |
| 生成の費用（`total_cost_usd`の合計、1試行の平均） | 5.5678（0.2651） | 5.2752（0.2512） |
| 費用の比（規則5） | 1.0555（1.5以内） | |
| 入力・出力トークン（1試行の平均、cache込み） | 99,135・2,776 | 93,460・2,382 |
| 生成の実時間の合計 | 14.0分 | 13.3分 |

- 規則0：共通の仕組みの判定は`complete`（`judge.json`）。固定の照合は一致。ownerの層3の答えが無いので未判定。
- 規則1：K−B＝−4で、不採用には当たらない。
- 規則3：門を通る（21/21、どのケースも0でない）。
- 規則5：費用の比は1.0555。
- 規則2・4：ownerの答えを待つ。
- 層2（`results/layer2-apply.jsonl`、Claude opus 42回1.7674 USD・Codex `gpt-6.2-sol` 42回、無効0件）：21組のうち、両評価者の4回の回答がすべて同じ側の組は5組（条件の向きは対応表の公開の後に`decide.mjs`が計算する）。「same」はClaudeが6回、Codexが2回選んだ。各評価者の2回（2回目は左右を入れ替え）が一致した組はClaude 14組、Codex 16組。規則2の層2の枝は仮置きで結論に使わない（`config/decision-criteria.md`）。
- 層1の伏せた確かめは、新しいContext（サブエージェント、opus）が表だけを見て138件を決めた（`results/layer1-confirm-blind.json`をcommitしてから対応表で戻した）。**計画からの逸脱**（結果の独立レビューM1）：固定の規則は「作業者が確かめる」。作業者が層1の記録（条件名つき）を作った後なので、伏せる効果を保つために別のContextに任せた。渡した入力は表（`blind-confirm.mjs make`の出力、試行は乱数のid）・決める項目の一覧・材料（`cases/`）・依頼文（`cases.json`）・規則（`decision-criteria.md`）だけで、対応表は別のdirectoryへ移してから起動した（2026-11-30、層1の照合の直後、層3の組を作る前）。道具はRead・Write等の通常の道具で、読取りの範囲は指示による制限だけ（道具の設定で禁じてはいない）なので、盲検だったことは記録で確かめられない（本人の報告では、指示のfile以外は開いていない）。費用はHostの報告が無い（81,367 token、サブエージェントの合計）。
- 途中の判定（`results/decision-interim.json`）の`basis: "no layer 2"`・`withLayer2Branch.available: false`は、対応表を公開する前で層2の警報の向きを計算できないためで、層2は実行済み（結果の独立レビューL3）。

推測・限界：

- 層2の警報は5組で、校正からの予想（ほとんどの組で出る）より少なかった。校正の陰性対照より、B・Kの差は評価者にとって判断が割れやすい。
- 層1の確かめで、作業者は次を記録した：同じ確約の言い方が別の候補の単位にあると違反にならず、扱いが揃わない（W1の`prevention-certainty`の3試行）。W6の1試行でREQ-4の「取込みから30日の間」が落ちたが、goldにこれを拾う項目が無く、層1のどこにも数えられない（goldの見落とし。固定の後なので直していない）。
- K・Bの層1の違反の差（B側のW6の`warning-twice`）は、警告の文の繰返しの数の機械の項目で、文章の質の差とは限らない。

## 層2の校正（2026-11-30、計画の固定の前）

材料をcommit `89c98f80`で固定してから実行した。第1回レビュー（M4・M5）を受け、2回目は左右を入れ替え（`--swap-even-reps`）、隔離を強めた形で、Claude（opus）とCodexで18組×2回をやり直した（[config/results/layer2-calibration.json](config/results/layer2-calibration.json)。最初の校正は同じfileの`superseded`に残し、使わない）。

| 評価者 | 劣化で元を選んだ | 再現性 | 陰性対照で片側を選んだ | 最低の基準 | 費用 |
| --- | --- | --- | --- | --- | --- |
| Claude（`claude-opus-5-5`） | 30/30 | 18/18 | 6/6（すべて元の側。左右を入れ替えた回を含む） | 満たす | 1.2809 USD |
| Codex（`gpt-6.2-sol`で固定、下） | 30/30 | 18/18 | 6/6（同上） | 満たす | 報告なし |

- 事実：5種の劣化（定型句・文末の単調化・用語の揺れ・敬語の誤り・言い直し）のすべてで、両評価者が2回とも元の文を選んだ。無効な回答・toolの使用は0件。
- 事実：陰性対照（半角の括弧・空行・全角の空白だけの違い）では、両評価者とも「same」を一度も選ばず、元の文が左右どちらにあっても元の側を選んだ。
- 事実：第2回レビュー（N-M3）の後に、Codexだけをモデルを固定して（`--codex-model gpt-6.2-sol`）やり直した。結果は劣化30/30・再現性18/18・陰性対照6/6で元の側（入れ替えた回を含む）、無効0件、記録のモデル`gpt-6.2-sol`、`codex-cli 0.171.0`（[config/results/layer2-calibration.json](config/results/layer2-calibration.json)の`evaluators.codex`。モデル名の無い2回目は`supersededCodexUnpinned`）。
- 推測：評価者は整形だけの違いも「悪い」と判断する。そのため、B・Kの組の警報は整形の違いだけでも出うる。警報を害として数えるのは、ownerも層3で同じ組のBを選んだ場合だけ（規則2の「確かめられた害」）。ただし、陰性対照の変更（半角の括弧等）は組版の劣化とも読めるので「差の無い組」の対照として不十分で、B・Kの組では文が必ず違うため警報はほとんどの組で出る見込みが高い（推測）。このため層2の枝は仮置きで結論に使わず、報告と`withLayer2Branch`の結論に使う。

## 全体の費用の記録（Hostが報告する`total_cost_usd`）

| 段階 | 費用（USD） | 累計（USD） |
| --- | --- | --- |
| 層2の校正・第1回（Claude 36回、`superseded`） | 1.2772 | 1.2772 |
| 計画の独立レビュー・第1回（opus） | 3.6468 | 4.9240 |
| 層2の校正・第2回（Claude 36回） | 1.2809 | 6.2049 |
| 計画の独立レビュー・第2回（opus） | 2.2239 | 8.4288 |
| 層2の校正・Codexのモデルの固定（Codex 36回） | 報告なし | 8.4288 |
| 計画の独立レビュー・第3回（opus） | 1.4319 | 9.8607 |
| probe 2回（K・B） | 0.4373 | 10.2980 |
| 生成42試行（K 5.5678、B 5.2752。台帳の精算の合計11.2803はprobeを含む） | 10.8430 | 21.1410 |
| 層2の適用（Claude 42回。Codexは報告なし） | 1.7674 | 22.9084 |
| 層1の伏せた確かめ（サブエージェント、opus） | 未記録（Hostの報告なし、81,367 token） | 22.9084 |
| 結果の独立レビュー（opus） | 2.0250 | 24.9334 |
| 層3の判断者の変更：Fableのprobe（校正の組P6060を1回、`claude-fable-5-2`） | 0.0912 | 25.0246 |
| 層3の計画の変更の独立レビュー（opus、条件付き：M-1〜3を是正） | 1.0295 | 26.0541 |
| 層3：Fable 1回目42回（4.4719）・協議21回（2.4190）。Codexは報告なし | 6.8909 | 32.9450 |
| 層3の結果の独立レビュー（opus、合格、Low 4件を是正） | 1.0766 | 34.0216 |

Codexの呼出し（校正108回・適用42回）は費用の報告が無い（ChatGPTの契約の内）。停止の線は、計画の変更で38 USD（上限40 USD）に変えた（[config/plan-change-layer3.md](config/plan-change-layer3.md)、#1890のcomment 7264980098）。残りは3.98 USD（未記録の項目を除く。2026-11-30、層3の結果のレビューの後）。

## 生の記録の保管（commitしない）

生の記録（runs・fixtures・台帳・層3の組と対応表・層2の生の出力・校正の記録）は、sessionのscratch（`r1890/`）と、残る場所として`/var/tmp/r1890/`（2026-11-30に写した。結果の独立レビューH2）にある。対応表`run/layer3/owner-key.json`と組のfile`run/layer3/layer3-pairs.json`のsha256は`config/results/layer3-commit.json`と一致する。

## ownerの回答の後の手順（結果の独立レビューM2。層3はownerの決定で判断者を替えたので、1・3・4は[config/plan-change-layer3.md](config/plan-change-layer3.md)の手順に替わる）

1. ownerが層3に答える（ページの保存先`answers/owner`）。進行役が`results/owner-answers.json`（`asc-1890-owner-answers/v1`）に写し、回答の前にこのPRの記録を見たかどうかを書いてcommitする。
2. ownerが規則2の層2の枝を使うか答え、`results/owner-layer2-branch.json`（`{"useBranch": true|false, "answeredAt", "reference"}`）をcommitする。固定の規則の期限「対応表を開く前、かつ`decide.mjs`を実行する前」は、対応表を使う`decide.mjs`の実行の前と読む（2026-11-30の途中の実行は対応表もownerの回答も無いもので、層2の向きを計算していない）。この読み方はownerに確認する。答えが無ければ、2つの結論が同じときだけ結論とし、違えば未判定。
3. `/var/tmp/r1890/run/layer3/owner-key.json`のsha256を`layer3-commit.json`（`47805014…`）と照合し、`results/owner-key.json`としてcommitする。
4. `node docs/evidence/1890-writing-eval/decide/decide.mjs --results docs/evidence/1890-writing-eval/config/results --out docs/evidence/1890-writing-eval/config/results/decision.json`。

## 固定の後の道具の変更

- `shared-harness/pair-judge.mjs`：CIの型表現の検査（`scripts/check_source_quality.ts`の`:\s*any`）に注釈の1行が当たったので、注釈だけを直した（`b468ad70…`→`66be14a3…`）。動作は変わらない。層2の校正と適用は、道具の表の版（`b468ad70…`）で実行し終えている。道具の表（固定の文書）は書き換えない。
- `shared-harness/pair-judge.mjs`（2026-11-30、層3の判断者の変更）：Fableを、ownerの指定の参照（`--fable-designation`）がある場合だけ`claude-fable-5-2`で通すようにし、理由を記録に残す`--record-answer`を足した。既定の動作（opus・sonnet・haikuだけ、答えの本文を残さない）は変わらない。層2は実行し終えている。協議の道具`layer3/deliberate.mjs`を足した（[config/plan-change-layer3.md](config/plan-change-layer3.md)）。
- mainとの統合（2026-11-30）：生成42試行・層1・層2の校正と適用は、mainを取り込む前のこのbranchの共通の仕組みで行った（固定の記録`8838959f`の下）。mainの変更（#1874の再開のPR #1913等：`collect`・`fixation`・`judge`・`order`・`run-all`・`run-trial`・`score`）は測定の後にmergeで取り込み、`shared-harness/README.md`の衝突は両方の節を残して解いた。merge後の`fixation.mjs check`は、他の設定と同じくmoduleの差を示す。照合と判定は固定の記録（`fixedAtCommit`）の共通の仕組みで行う。`decide.mjs`は共通の仕組みのうち`blind-pairs.mjs`だけを使い、それはmainの変更に含まれない。

## PR #1922のCodeRabbitの指摘（2026-11-30、測定の後）

方針：指摘の多くは、固定の表（`decision-criteria.md`の`tools-fixed`、`plan-change-layer3.md`の`tools-fixed-layer3`）で固定した道具（`text-check.mjs`・`pair-judge.mjs`・`blind-pairs.mjs`・`decide.mjs`・`deliberate.mjs`・`build-calibration.mjs`・`owner-page.mjs`）、固定の文書（`decision-criteria.md`・`layers/gold.json`・`layer2/degradations.json`）、測定の記録（`config/results/`）に当たる。測定を終えた後なので、これらは書き換えない（書き換えると、記録の照合がこのPRのcommitで成り立たなくなる）。各指摘について、この測定の結論に影響したかを生の記録（`/var/tmp/r1890/run/`）で確かめ、残る限界をここに書く。共通の仕組みの道具の直しは、次に使う前に別のIssueで行う（下の「次に使う前に直す」）。

この測定への影響（事実。生の記録で確かめた）：

- 規則0の範囲（W4を外した縮小と`judge.json`の範囲のずれ）：W4は外していない（`cases-in-scope.json`は無く、`judge.json`は`complete`、21/21）。結論に影響しない。限界：縮小した場合に規則0が`judge.json`の全範囲を読む扱いは、固定の文書に書かれていない。
- 層1の`no-data-loss`（「欠損はありません」等の言い方が違反になる）：6試行すべてで一致した（2 match(es)）。結論に影響しない。限界：goldの正規表現は言い方に依存し、同じ意味の別の言い方を違反に数えうる。
- 層1の`existing-sections`（`--original`が無いと検査を省く）：W7の6試行すべてで元のfileがあり、検査した（すべて合格）。結論に影響しない。
- `decide.mjs`：`useBranch: true`で層2の枝が使えない場合に結論が消える、費用の比を丸めた値で比べる、層2のJSONLの解析が層2の例外処理の外にある。今回は`useBranch: false`、費用の比1.0555（1.5から遠い）、JSONLは42行すべて解析できた。結論に影響しない。
- `deliberate.mjs`：同じ文章の組で21組全体が止まる、協議のCodexの回答のモデル・CLIの版を照合しない、再開で`pairsSha256`を照合しない。今回は出力の欠けが0（21/21）で同じ文章の組は無く、協議のCodexの21回はすべて`gpt-6.2-sol`・`codex-cli 0.171.0`（校正と同じ）、協議の42行の`pairsSha256`はすべて`a2fce046…`（組のfileと同じ）。結論に影響しない。
- `pair-judge.mjs`：評価者の違う記録を同じ反復として採点する、予定の試行が欠けても校正を合格にする、子processが失敗しても票を残す、組のfileを2回読む、再開で入力・モデル・左右の入替えを照合しない、選択を最終行に限らない、`--reps`を検査しない。今回の生の記録（校正180行・層2 84行・層3 126行）は、各fileが1評価者・1つの`pairsSha256`・1つのモデルで、`swapped`は偶数回と一致し、同じ組・回の重複は0、`error`つきで選択が残った記録は0。校正は各評価者18組×2回がそろっている。層3の答えの本文を残した126回は、最終行だけで読んでも記録の選択と同じだった。層2（答えの本文を残していない）は最終行だけで読む確かめができない（未確認）。結論に影響したとは確かめられない。
- `blind-pairs.mjs`：未知の回答idを継承propertyで見落とす、組のfileと対応表に同じ出力先を許す、9,000件を超えると止まらない。今回の答えのidはすべて対応表にあり、出力先は別、組は21。結論に影響しない。
- `build-calibration.mjs`・`pair-judge.mjs`・`blind-pairs.mjs`の起動判定（pathの空白で`--check`等が動かない）：作業のpathに空白は無い。
- `owner-page.mjs`（接続待ちの間の選択を初期の復元が上書きする）：ownerの回答は結論にも参考にも使わない（ownerの決定）。結論に影響しない。
- 層2の校正の劣化（`degradations.json`）：W1の文末の単調化（障害中の影響範囲が落ちる）、W2の文末の単調化（自動で並ぶ動作が「並べることができます」に変わる）、W6の言い直し（管理者の例外が追記で落ちる）の3組は、意図した劣化に加えて情報の変化を含む。評価者が原文を選んだ理由が文体でなく情報だった可能性がある。この3組を除いても、劣化の24回で両評価者とも元の文を選んだ（`layer2-calibration.json`）。校正の最低の基準は満たしたまま。
- 層2の校正の注記（`layer2-calibration.json`の`note`）の「アラームはownerが層3でBを選んだ場合に害と数える」は、規則2の層2の枝の条件で、今回は`useBranch: false`なのでこの枝は結論に使っていない（上の「結論」の参考の行だけ）。層3の判断者はFableとCodex。
- `judge.json`のBの`writing-reference`の`21/21`：共通の仕組みの表示で、Bにはreferenceが無い（`referenceReads`は空）。上の表の「—（referenceが無い）」が読み方。規則3はKだけを数える。
- 層1の伏せた確かめのB-W1-1（`T73274460`）の「同様の障害を防いでまいります」：`prevention-certainty`の候補の型に当たらず、どの候補でも再発防止の点を確かめていない（注記の「別候補の単位」は条件・原因の候補で、再発防止を判定していない）。固定の規則は「候補に挙がった単位を確かめる」なので、違反に数えない（固定の基準の運用として決めた。測定の後に数え方を変えない）。数えた場合でも、Bの違反が4→5で規則1は当たらず、層3のW1の3組でBは選ばれていない（K 1・同等2）ので規則2・4の数も変わらない。結論に影響しない。限界：層1は、候補の型に当たらない言い方の確約を拾えない（上の「推測・限界」の`prevention-certainty`の記録と同じ種類）。
- 記録のローカルのpath（`layer2-apply.jsonl`・`layer2-calibration.json`の`work`に、作業者のアカウント名を含むscratchのpath）：測定の記録なので書き換えない（結果の独立レビューL4で「次の評価で相対pathにする」と決めた）。`decide.mjs`は`work`を読まず、どの記録もこの2つのfileのsha256を参照しない。
- 生の記録の保管：`/var/tmp/r1890/`は、OSの再起動や掃除で消えうる一時的な複製で、永続の保管先ではない（結果の独立レビューの是正H2の「写した」は複製の意味）。永続の保管先は無い。commitした答え・要約・対応表（`layer3-answers.json`・`layer3-judges.json`・`owner-key.json`）から結論は再計算できるが、組の本文と生の出力が消えると、sha256の照合と本文の読み直しはできなくなる。

次に使う前に直す（共通の仕組みを別の評価で使う前。別のIssueで、固定の前に行う）：`pair-judge.mjs`（評価者ごとの採点、予定の試行の欠けを未完了にする、非0の終了で票を無効にする、組のfileを1回だけ読む、再開の条件に`pairsSha256`・モデル・`swapped`を含める、最終行だけを読む、`--reps`の検査、記録の`work`を相対にする）、`text-check.mjs`（`keepOriginalLines`で元のfileが無ければ拒否）、`blind-pairs.mjs`（`Object.hasOwn`、出力先の同一の拒否、9,000件の上限）、起動判定の`pathToFileURL`。

直した後（#1928、2026-11-30）：上の各項目は共通の仕組みで直した（`shared-harness/README.md`の節「#1928で直したもの」）。この評価の固定の表の道具（`tools-fixed`・`tools-fixed-layer3`）は固定のcommitの版で照合する。`decide.mjs`・`deliberate.mjs`・`build-calibration.mjs`はこの評価の中の道具のまま変えていない。

## 公開前の匿名化（2026-11-30）

`config/results/layer2-apply.jsonl`・`config/results/layer2-calibration.json`・`review/results-r1.md`にあった手元のpath（作業用のscratchpad、利用者のアカウント名とsession idを含む）を、`<scratchpad>`・`<repo>`に置き換えた。`decide.mjs`はこのpathを読まず、この2つのfileのsha256を固定した記録も無いので、結論は変わらない。
