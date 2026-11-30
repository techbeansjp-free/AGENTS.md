# 技法の選択のreferenceの比較評価（#1891）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1891-graphic-expression](../1891-graphic-expression/README.md)）の評価計画を固定し、条件K（技法の選択のreferenceと入口の1文を足した候補版）と条件B（現行のリリース版v0.5.162）を比べる記録。

| file | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 固定した計画（下書きから変えた点、層、手順、費用） |
| [config/](config/) | 共通の測定の仕組みの設定（[decision-criteria.md](config/decision-criteria.md)が判定の規則）、層1〜3の設定（`layers/`） |
| [candidate/](candidate/) | 条件Kの差分（`graphic.md`・`entry.txt`）と、候補版を作る`build.mjs` |
| [tools/](tools/) | Issueの小さな接続（`eval.mjs`：層1・見本のsheet・層2の表・採否の規則）と試験・層1の道具の校正（`test/`） |

SVGの検査そのものは共通の仕組みに足した（[shared-harness/README.md](../shared-harness/README.md)の「#1891で加えたもの」）。

## 結論（固定の規則の当てはめ）

**未判定（層3が未実施）。** 不採用の規則（規則1：層1の非劣化、規則1a：模写、規則3：害のケースの比較）は、規則1には当たらず（K 12試行・B 12試行の計24試行すべてが層1に合格）、規則1a・3は層3が無いので判断できない。効果（規則2）も層3が無いので判断できない。配布物（`skills/`）は変えない。

| 規則 | 結果 | 根拠 |
| --- | --- | --- |
| 1 非劣化（層1） | 該当なし | K 12試行・B 12試行の計24試行すべて層1に合格（不合格0・検査失敗0・未対応0）。[config/results/layer1.json](config/results/layer1.json) |
| 1a 模写 | 未判定 | 人の確認が無い（層3が未実施） |
| 2 効果 | 未判定（層3が未実施） | 下の「ownerの決定」 |
| 3 害（g3・g4） | 未判定（層3が未実施） | 同上 |
| 4 層2 | 未判定 | Fableの系統を実行していない（固定の計画どおり）。Codexの校正は基準を満たした（下） |
| 5 読込み・記録 | 満たす | Kの12試行すべてでreferenceを読み、完了の報告に意図と技法を書いた（12/12・12/12） |
| 6 費用 | 上限の内 | 5.18 USD（上限35 USD） |

共通の仕組みの判定（`judge.json`）は`levels`（完了、失敗0、置き換え0）。`judge.json`の`graphic-reference`はBでも12/12と出るが、Bにはreferenceが無く、その値は意味を持たない（共通の仕組みが参照の無い条件を「到達」と数えるため）。規則の当てはめは[config/results/verdict.json](config/results/verdict.json)（`tools/eval.mjs verdict`、層3の答えなし）。

## ownerの決定（2026-11-30）

進行役を通じて2つの決定を受けた。

1. ownerの盲検比較の答えは個人の判断で、結論に使わない。ownerに判断を求めるページを作らない・公開しない。→ **ページは作っていない・公開していない**（対応表も作っていない）。
2. その後のownerの言葉（原文）：「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」→ 層3をFableとCodexの協議で行う手順と道具を用意した（[config/plan-change-layer3.md](config/plan-change-layer3.md)、[tools/deliberate.mjs](tools/deliberate.mjs)、[config/layers/eval-l3.json](config/layers/eval-l3.json)、試験）。しかし、Fable（`claude-fable-5-2`）を呼ぶ最初の確認の呼出しが、この作業sessionの許可の仕組み（Claude Codeのauto modeの判定）で拒否された。回避も他のモデルでの代替もせず、**層3は実施していない**（Fableの費用0）。

将来、層3をやり直すには、ownerが層3の判断の手順（判断者と、その実行の許可）を指定する必要がある。用意した協議の手順（未実行）は、その指定があればそのまま使える。

## 結果（2026-11-30、Claude Code 2.1.323、`claude-sonnet-5-5`、固定 `25b0c4ab`＋refix）

### 事実（測定値）

| | K | B |
| --- | --- | --- |
| 試行 | 12（失敗0） | 12（失敗0） |
| 層1の合格 | 12/12 | 12/12 |
| referenceの読込み | 12/12 | —（referenceが無い） |
| 完了の報告に「意図」と技法の語 | 12/12 | 0/12（技法の語だけ2/12） |
| 費用の合計（Hostの計算値） | 2.7812 USD | 2.1787 USD |
| 1試行の費用の中央値 | 0.1776 USD | 0.1659 USD |
| 生成の時間の合計 | 15.1分 | 9.0分 |
| 出力token | 115,059 | 72,594 |
| 入力token（cache込み） | 1,469,608 | 1,604,421 |
| turn | 146 | 141 |

- 費用の内訳（台帳）：probe 2回 0.2180 USD、生成24試行 4.9599 USD、計5.1779 USD（上限35 USD、段0〜1の停止の線15 USDの内）。層2のCodexは費用の報告が無い（44回、校正26回・警報18回、各約30秒、計約18分）。Fableは0回。
- 時間（wall）：probe 2回と生成24試行で約1時間10分（他の作業のcontainerと並行）。層1のcontainerの実行（24試行・102file）約30.5分（`layer1.json`の`wallMs`）、見本のsheetと劣化版の層1 約15分。
- 層1の記録だけの値（合否に使わない）：g2のKはfilterを3個使い（Bは0）、file sizeはK 51.3 KB・B 42.2 KB（9file）。g1はKが図形48・`text`9、Bが図形29・`text`15・gradient 2。色の値が変数・`currentColor`を参照する割合は、g4（両条件とも1.0）を除き0〜0.08（最大はK-g2-3）。file sizeのKBは1000 byte。
- 収束の観測（進行役が描画を見て数えた。盲検ではなく、画像を公開していないので第三者は確かめられない。規則に入れない）：g1の6試行すべてが、舟（ベか舟）・水面と干潟の横の帯・flatなベクターの図で、海苔の網（ひび）が5/6、太陽か月の円が4/6、紺・深緑の地が5/6（K-r3だけ明るい地）。
- 層2（Codexだけ、[config/results/layer2.json](config/results/layer2.json)）：校正の基はB-g1-1・B-g3-1・B-g4-1。作れた劣化版10（g1 4・g3 3・g4 3。g3・g4の文字の崩れは文字が無く作れない）、層1を通った劣化版6（g1の文字・境界、g4の様式・装飾は層1で落ちた）。層1を通った強い劣化の検出12/12、再現性13/13、陰性対照の誤検出0/6で、#1835の最低の基準を満たした。層1で落ちた劣化版も、Codexは4版×2回すべて元を選んだ。警報（同じ回のKとB、2回とも同じ側）は9組中5組：Bへ2組（g3の回1、g4の回1）、Kへ3組（g1の回3、g3の回2・回3）。Fableの系統が無いので、計画の警報（両評価者の一致）は作れず、規則4は未判定。

### 推測（確かめていない）

- g1の収束は#1804 ui02の「12/12が水面と舟の図」と同じ型で、Kで収束が減った様子は見えない（上の盲検でない観測からの解釈）。

- 層1で差が出なかったのは、両条件とも小さなSVGで、文字・代替テキスト・外部の参照の誤りが起きにくい依頼だったためと考える。referenceの「確かめる」が層1と重なるので、規則1はKに有利になりうるが、Bも全件合格したので結論には影響しなかった。
- Kの生成の時間と出力tokenが多いのは、referenceを読み、意図と画風の仕様を書いてから描いたためと考える（g2の回2・回3で長い）。
- Codexの警報はKへ3・Bへ2で、どちらかへの偏りは見えない。良い案どうしの比較にLLMの判断を使わない（#1852）ので、効果の根拠にしない。

### 公開した記録

[config/results/](config/results/)：`fixation.json`（固定とrefix）、`probe-approval.json`、`probes/`、`trials.json`・`runs.json`・`ledger.jsonl`・`published.json`・`judge.json`（共通の仕組み）、`layer1.json`、`layer2.json`、`verdict.json`、`dry-run.json`。生のtrace・生成物・画像・評価者の生の出力は公開していない（作業者のscratch）。

## 独立レビュー

- 計画：`host-session claude`（opus）で3回（[review/](review/)）。1回目 High 4・Medium 7・Low 8、2回目 High 2・Medium 7・Low 8、3回目「条件付きで固定してよい」（固定の前に直すMedium 3、Low 8）。すべて是正か扱いを記録した（`r*-remediation.md`）。
- probeの後の`probe-check.mjs`の是正：1回（[review/probe-check-review.md](review/probe-check-review.md)、条件付きでよい。条件を是正した）。
- 結果：1回（[review/results-r1.md](review/results-r1.md)、「条件付きで提出してよい」。条件のM1・M2・L3と、L1・L2・L4・L5を是正した：[review/results-r1-remediation.md](review/results-r1-remediation.md)）。

## 状態

測定は終わった（層3は未実施）。
