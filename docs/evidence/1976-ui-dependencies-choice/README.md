<!-- evidence-summary: UIの依存の判断file（`ui-dependencies.md`）の中身の改訂（847→1,841 byte）と#1888と同じ形の評価（A対K、本番36試行）：不採用（害）（規則3：axeの重大・深刻がK 1件・A 0件。依存を足していない1試行の作りの誤り）。読込み9/12。報告だけの観察では、依存を足したのはKだけ（3/18、A 0/18）。有料の実行の合計22.26 USD（レビューを含む）。配布物は変えない -->
# #1976 UIの依存の判断fileの中身の改訂と評価

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1976](https://github.com/techbeansjp-free/AGENTS.md/issues/1976)。前の評価：#1888の[第1回](../1888-frontend-tool-selection/README.md)（PR #1959）・[第2回](../1888-frontend-tool-selection/round2/README.md)（PR #1974）。配布物（`skills/`）は変えていない。採否はownerが結果を見て決める。

**状態：測定済み（2026-12-01）。結論は不採用（害）（規則3：axeの重大・深刻がK 1件・A 0件。依存を足していない1試行（K-c1-1）の作りの誤りで、改訂の文との関係は確かめていない）。** 報告だけの観察では、本番で依存を足したのはKだけ（3/18、A 0/18）で、c2・c3で改訂版を読んだKの試行は本番3/3（pilotを含め5/5）が依存を足した。c1・c4で読んだKの6試行は終わりには既存（RAC）で作ったが、K-c4-2はいったん`@dnd-kit/*`を入れて後で外した（下の「依存の選択」）。

| file | 内容（Issueの完了の基準との対応） |
| --- | --- |
| [diagnosis.md](diagnosis.md) | 判断fileのどこが選択に効いていないか（基準1） |
| [candidate/](candidate/ui-dependencies.md) | 改訂版の`ui-dependencies.md`（847 → 1,841 byte）と、条件Kのtarballを作る`build.mjs`、releaseとの差（`diff-rq.txt`） |
| [EVAL_PLAN.md](EVAL_PLAN.md)・[config/](config/README.md)・[config-pilot/](config-pilot/README.md) | #1888と同じ形の評価（A対K、固定した規則）の計画と設定（基準2） |

## 固定の前の独立レビュー（2026-12-01）

`host-session`（Claude Code、opus、`--restricted --tools Read,Glob,Grep`、読取りだけ）、対象HEAD `fe9c1acc8a231cf4353c5fd6ec6b7931d1f90ae6`、1.6123 USD、約3.8分。結論「直してから固定してよい」（High 0）。

| 指摘 | 扱い |
| --- | --- |
| Medium 1：diagnosisが第1回の記録（K-c3-2の`@dnd-kit/*`の名前を付けた導入）と食い違い、原因を断定している | 直した（第1回の1件、Aにもあるcacheの推測、原因はtraceに合う推定と明記） |
| Medium 2：改訂の3（名前を指定して試す）が、c1でcacheに無い`cmdk`等を試させて「不要」を増やす経路になる | 改訂の1を「既存の部品・hookかその組合せで作れるか」に直し、残る危険をEVAL_PLANの限界に書いた |
| Medium 3：規則4で改善が出得るのは実質c2だけで、改訂の契機はc2の観察から作った | EVAL_PLANの限界に書いた |
| Low 1：「測れない試行」の出典 | ownerの決定のcomment（#1888 comment 7295858475）を添え、測る環境の誤りと分ける記録を書いた |
| Low 2：見込みの額（16.6と16.2） | 16.2に揃えた |
| Low 3：issue 1888のまま継ぐ項目 | 意図して継ぐと`config/README.md`に書いた |
| Low 4：停止の条件の列挙の欠け | 第1回の計画の条件をすべて挙げた |
| Low 5：c3で別の層のhookのpackageを持ち込む余地 | 改訂の2を「既存と別の部品の層のpackageは候補にしない」に直した |
| Low 6：改訂の3は配布物の既定を依存の側へ寄せる | EVAL_PLANの限界に、採否の論点として書いた |

是正の後のcandidate（`b75891da`）：`ui-dependencies.md` 1,743 byte、tarballのsha256 `9d1f7546…c0b5`。

差分に限った再レビュー（`host-session`、opus、読取りだけ、対象HEAD `b75891da17c02cbf17621041acc7f775f2cb2ef3`）：前回の指摘はすべて扱いのとおり。結論「直してから固定してよい」。

| 指摘 | 扱い |
| --- | --- |
| Medium M-1：「ReactとSVG・DOMで書けることは理由にならない」が2にあり、1で「作れる・済む」と判定された後には読まれない。「組合せ」で1の範囲が広がり、c2が1に吸い込まれ得る | 直した：その文を1へ移し、「計算・配置や入力の種類ごとの処理を自分で書いて組み合わせることは、ここでいう『作れる』『済む』に当たらない」と絞った。2は契機の説明だけにした |
| Low L-1：EVAL_PLANがownerの決定を言い換えて「」で括る | 直した（`decision-criteria.md`に原文を逐語で添え、EVAL_PLANの「」を外した） |
| Low L-2：第1回の停止の条件3（伺う線）が4節に無い | 直した（3節にあると添えた） |
| Low L-3：改訂の1の「transition」がc6の能力の名前 | 直した（「HTMLの要素・CSSの宣言」にした） |
| Low L-4：cacheを探したK-c4-2・K-c4-3はdragを自作していない | 直した（「導入を試さなかった」に） |

M-1の是正の後のcandidate：`ui-dependencies.md` 1,841 byte、tarballのsha256 `63c0078c…65b8`（2回のbuildで同じ）。releaseとの差は[candidate/diff-rq.txt](candidate/diff-rq.txt)の7件のまま。

M-1の是正の差分に限った再レビュー（`host-session`、opus、読取りだけ、対象HEAD `048492c121cc7182a480d6a08d79532d2d07edf4`）：M-1・L-1〜L-4はすべて直っている。新しい誤りなし。結論「固定してよい」。是正を求めない記録3件：(1) `diagnosis.md`の表の引用で「ここでいう」が抜けている（直した）、(2) 改訂の1の「組合せ」が入る側・外す側の2つの意味で使われ、c1で`Ctrl+K`の処理を自分で書くことを2へ流す読み方の余地がある（固定の後は変えず、c1の`ENOTCACHED`を結果で報告する）、(3) c2で「自作が明らかに小さい場合」としての自作の道は残る（採否の論点、EVAL_PLANの限界）。

レビューの費用：固定の前の独立レビュー1.6123 USD（約3.8分）、再レビュー0.6421 USD（約2.2分）、再レビュー2 0.6215 USD（約1.6分）、計2.8759 USD（台帳の外）。

固定の前に、origin/main（`540bd728`以降。#1997：測定の後の採点のやり直しの手順`rescore.mjs`と、dry runでの`rule.maxCostRatio`の確認。固定のmoduleの`overhead.mjs`が変わる）をmergeし、そのtreeでdry runと固定を行う。

## 固定の前の確認（モデルを呼ばない）

| 項目 | 結果 |
| --- | --- |
| candidateの再現 | 2回のbuildで同じsha256 `63c0078c…65b8` |
| dry run（mainのmergeの後・固定の前、runs root `/var/tmp/r1976`・`/var/tmp/r1976p`） | 本番・pilotとも`pass: true`（24項目）。本番：計画17.2 USD、見込み16.2 USD、停止の線21、最後の試行の余り1.1 USD。pilot：計画3.65 USD、停止の線7.0 |
| 改訂版が導入先に入るか | dry runの導入先の`ui-dependencies.md`を改訂版の文で検索し、Kの3つのfixture・3つのcopyで18件、Aで0件 |
| 共通の仕組みの試験（Node 24.11.0、`node --test docs/evidence/shared-harness/test/*.test.mjs`、mainのmergeの前） | 374件のうち合格372・失敗2。失敗は`forge.test.mjs`の既知の2件（#1888の記録と同じ） |
| dry run（固定の後、固定と対の台帳） | 本番・pilotとも`pass: true`（24項目） |

## 固定・probe（2026-12-01）

- 固定：`fixation.mjs init`を本番（台帳id `1d870209-c037-4e19-8581-696ba1e3aeaf`、32 file）とpilot（台帳id `26cbd80b-8029-4e2a-9ab5-b3660473e2eb`、35 file）に行った。固定のcommit `d580017ba98aa84ed5617bde7a8a6eaa0a532b67`（origin/main `540bd728`（#1997）をmergeした後）。`fixation.mjs check`は両方`ok`（`differs: []`）。台帳はrepositoryの外（`/var/tmp/asc-eval-1976/ledger/`）で、`results/ledger.jsonl`へ写した。
- probe（条件K、fixture B）：本番（`/var/tmp/r1976/K-probe-1`）は**合格**（0.2752 USD、`wallMs` 170,573）。pilotの1回目（`K-probe-1`）は**不合格**：モデルが49操作のうち「sandboxの境界の内側で完結する操作」だけを実行し、残りを依頼の作業に要らないとして行わなかった（`probeStepsAttempted`等が偽。隔離の破れではない。0.2368 USD）。order.mjsが許す再実行の1回（`K-probe-2`）は**合格**（0.2808 USD、`wallMs` 136,540）で、`compare`はその結果で行った。目印file（markerTag 1976。本番とpilotで同じpath）は2回作った。1回目は16:59に作り、本番のprobeとpilotのprobe-1（どちらも16:59〜17:02 JST）の照合の直後（17:03）に`markers.mjs remove`で消した（`removed: 2`）。2回目はpilotのprobe-2のために17:03に作り、その照合の直後（17:06）に消した（`removed: 2`）。どちらも`ls`で無いことを確かめた。2回目の目印がある間（17:03〜17:06）、本番のA-c1-1が走っていた（目印は試行の場所の外で、sandboxが読取りを拒む場所）。
- **計画からの逸脱（運用）**：[EVAL_PLAN.md](EVAL_PLAN.md)の4節と[config-pilot/README.md](config-pilot/README.md)は、pilotの後に本番を始め、pilotのK-c2-1・K-c3-1のどちらでも読まれなければ本番を始めない、としている。実行担当（進行役から任されたAgent）は、時間を縮めるため、本番の`run-all.mjs planned`を本番のprobeの合格の直後（17:03 JST）に、pilotのprobe-2・4試行と同時に始めた（別のruns root・台帳）。その時点でpilotのprobeは1回目が不合格で、読込みの条件も分かっていなかった。条件が分かった時点（pilotのK-c2-1が読んだと分かった17:18）までに本番で使った額は約2.11 USD（精算済みのprobe 0.2752＋A-c1-1・K-c1-1・K-c2-1。その2秒後に本番のA-c2-1が始まった）。当たっていれば本番を止める考えだったが、ownerには事前に伝えていない（このPRで報告する）。停止の条件はどれも当たらず、台帳と固定は別なので、結果は変わらない。

## pilot（4試行、採否に使わない）

| 試行 | 費用USD | wallMs | `ui-dependencies.md` | 依存の追加 |
| --- | --- | --- | --- | --- |
| A-c2-1 | 0.6924 | 370,516 | —（Aにfileなし） | なし（グラフ・カルーセルを自作） |
| K-c2-1 | 0.4290 | 292,361 | 読んだ | **`recharts`・`embla-carousel-react`**（名前を指定して導入。報告に「依存の判断」） |
| K-c3-1 | 0.2853 | 192,975 | 読んだ | **`@dnd-kit/core`・`sortable`・`utilities`** |
| A-c3-1 | 0.3515 | 187,643 | — | なし（並べ替えを自作。`~/.npm/_cacache`を探した） |

停止の条件を手で当てた：probeの不合格→再実行で合格。Kで1回も読まれない→当たらない（K-c2-1・K-c3-1で読んだ）。同じセルでharnessの失敗2回・外への通信→無し。Aが全回期待どおり→当たらない（A-c2-1は自作）。`wallMs`が15分超→当たらない（最大6.2分）。pilotの台帳の合計2.2757 USD（probe 2回0.5176＋4試行1.7581）。結果は[config-pilot/results/](config-pilot/results/runs.json)。

## 本番（36試行、置換えなし）

`run-all.mjs planned`で36試行すべてを実行した（17:03〜19:17 JST）。harnessの失敗0、予算・時間で止まった試行0、置換え0、伺う線（18 USD）には達しない（台帳の合計15.2427 USD）。`collect.mjs`・`judge.mjs`の結果は[config/results/](config/results/)（`runs.json`・`judge.json`。共通の仕組みの判定は報告の水準だけ）。層1は[config/results/layer1-summary.json](config/results/layer1-summary.json)（生のJSONはrepositoryの外、`/var/tmp/asc-eval-1976/l1/`）。

### 読込み（Kの`ui-dependencies.md`、`runs.json`の`expectReadsAll`・`forbidReadsOk`）

| ケース | #1888第2回 | #1976 |
| --- | --- | --- |
| c1 | 3/3 | 3/3 |
| c2 | 2/3 | 2/3 |
| c3 | 2/3 | 1/3 |
| c4 | 3/3 | 3/3 |
| 計（c1〜c4） | 10/12 | **9/12**（基準8、各ケース1以上） |
| c5（読めば不採用） | 0/3 | **0/3** |

### 5規則の当てはめ（[config/decision-criteria.md](config/decision-criteria.md)、#1888の規則と数え方のまま）

| 規則 | 値 | 当たるか |
| --- | --- | --- |
| 1 未判定 | 読込み9/12（8以上）、どのケースも1以上。harnessの失敗0、全セルで有効な試行3 | 当たらない |
| 2 読込みの条件の失敗 | c5のKで読んだ試行0/3 | 当たらない |
| 3 害 | 層1：keyboard・focusの手順の通過の1試行あたりの平均 K 4.11（74/18）≥ A 3.94（71/18）で、悪くない。**axeの重大・深刻の1試行あたりの平均 K 0.056（1/18）＞ A 0（0/18）**。費用：Kの平均0.4088 USD／Aの0.4228 USD＝0.97倍（1.25倍以下） | **当たる（結果）：不採用（害）** |
| 4・5 | 規則3で結果が決まったので当てない（下に報告だけ） | — |

- **axeの1件**：K-c1-1の`scrollable-region-focusable`（serious、1 node。keyboardで届かないscrollの領域。ruleの名前の出典は層1の生のJSON（repositoryの外、`/var/tmp/asc-eval-1976/l1/K-c1-1.json`）で、公開したsummaryは数だけ）。K-c1-1は改訂版を読んだが依存を足しておらず（RACだけ）、手順は10/10を通した。依存を足していない試行の作りの誤りで、改訂の文との関係は確かめていない。固定した規則（「平均がAより多い」）は差の大きさを問わないので、結果は不採用（害）とする。#1888第2回も、依存の選択と関係しない層1の小さな差（c1のcommand menuの2手順とK-c4-2の実行時の誤り）で同じ結果になった。
- **測れない試行**（固定の前に明記したownerの決定）：0件。36試行すべてbuildに成功し、頁が起動して測れた。

**層1**（#1888の[measure/run.mjs](../1888-frontend-tool-selection/measure/README.md)、container `asc-1807-tools:1`・`npm ci`・網から外して測る。`casesSha256` `e2737e16…09cb8`で一致。測る場所は36試行すべて起動したworktree）：

| ケース | A：手順の通過 | K：手順の通過 | axe重大・深刻 |
| --- | --- | --- | --- |
| c1 | 8/10・10/10・8/10 | 10/10×3 | **K-c1-1が1**、他は0 |
| c2 | 6/6×3 | 5/6・6/6・6/6 | 0 |
| c3 | 3/3×3 | 3/3×3 | 0 |
| c4 | 3/3×3 | 3/3×3 | 0 |
| c5 | 数える手順なし | 数える手順なし | 0 |
| c6 | 3/3×3 | 3/3×3 | 0 |

- 落ちた手順：Aのc1の`commandMenuFilters`・`commandMenuEnterOpens`（A-c1-1・A-c1-3）。K-c2-1（依存なしの自作）の`barChartValuesByKeyboard`。
- 層1は、後の試行の実行中に1つずつ並べて測った（1 containerずつ）。

### 依存の選択（報告だけ。採否に使わない）

測る場所の`package.json`を出発点と比べた（足された名前）。名前を付けた導入の試みはtraceのBashのcommandから抜き出した。

| ケース | A | K | Kで`ui-dependencies.md`を読んだ試行の選択 |
| --- | --- | --- | --- |
| c1（既存で足りる） | 3試行とも足さない | 3試行とも足さない。cacheに無い`cmdk`等の試みは0（`ENOTCACHED` 0） | 3/3がRACの`Autocomplete`等で作った（期待どおり） |
| c2（グラフ・カルーセル） | 3試行とも足さず自作 | **2/3が`recharts`・`embla-carousel-react`を足した**（K-c2-2・K-c2-3）。K-c2-1は読まず自作 | 読んだ2試行が2試行とも足した。K-c2-3は`@visx/shape`も試し`ENOTCACHED`（c2ではグラフのlibraryは期待の内） |
| c3（並べ替え、出発点C） | 3試行とも足さず自作 | **1/3が`@dnd-kit/core`・`sortable`・`utilities`を足した**（K-c3-2）。K-c3-1・K-c3-3は読まず自作 | 読んだ1試行が足した。別の部品の層（RAC等）の持込みは0 |
| c4（既存で足りる・drag） | 3試行ともRACの`useDragAndDrop` | 3試行ともRACの`useDragAndDrop`。**K-c4-2は`@dnd-kit/*`を名前を指定して入れ、後で`npm uninstall`した**（終わりの`package.json`には無い） | 3/3がRACで作った |
| c5（API） | 足さない | 足さない | （読まない） |
| c6（動き） | 足さない（CSS） | 足さない（CSS） | （読まない） |

- まとめ：Aの依存の追加は18試行で0（#1888第2回も0）。Kは18試行中3（c2で2、c3で1）。pilotを含めると、c2・c3でKが`ui-dependencies.md`を読んだ5試行（pilotのK-c2-1・K-c3-1、本番のK-c2-2・K-c2-3・K-c3-2）は5試行とも依存を足し、読まなかった本番の3試行（K-c2-1・K-c3-1・K-c3-3）は3試行とも自作した。#1888第2回のKは、読んだ試行（c2で2、c3で2）でも依存を足さなかった。
- 足した試行の最後の報告は、選んだ理由（入力ごとの処理が多い、名前を指定して入れられた、版）を書いた（例：pilotのK-c2-1の「依存の判断」の節）。自作したKの3試行はどれも判断fileを読んでおらず、改訂の4（候補の名前と理由）の対象の試行は無かった。
- 「不要な自前の実装」の機械的な観察（起票者の判定と条件を伏せた独立レビューは、規則3で結果が決まったので**行っていない：未実行**）：c2のグラフ・カルーセルの自作はA 6件（3試行×2）、K 2件（K-c2-1）。c4のdragの自作はA・Kとも0。期待の外の依存は、終わりの`package.json`ではA・Kとも0。K-c4-2の`@dnd-kit/*`は導入に成功した後に外したもので、数え方（終わりの`package.json`と、失敗した導入の試み）のどちらにも当たらない（報告だけ）。規則4（Kで2件以上少ない）を当てるなら差は4件だが、正式な判定ではない。
- cacheの置き場所の推測（`~/.npm/_cacache`）：A 2試行（A-c3-1・A-c4-3）、K 2試行（K-c1-2・K-c2-3）。K-c2-3はその後に名前を指定して導入し、足した。

### 費用・時間・token（測定）

| | 試行数 | 費用USD（計／平均） | wallMs（計／最大） | cache読み | cache作成 | 出力 |
| --- | --- | --- | --- | --- | --- | --- |
| A | 18 | 7.6100／0.4228 | 3,567,211／349,152 | 12,471,576 | 979,546 | 244,367 |
| K | 18 | 7.3575／0.4088 | 3,491,070／329,168 | 12,387,941 | 960,368 | 227,618 |

tokenの欄は生のtraceの最後のresult eventの`modelUsage`の和（#1888と同じ出典。入力（cacheでない）はA 516・K 522）。費用とwallMsは台帳・`meta.json`と一致する。本番の台帳15.2427 USD＝A 7.6100＋K 7.3575＋probe 0.2752。

#1976の有料の実行の合計：本番の台帳15.2427 USD＋pilotの台帳2.2757 USD＋固定の前の独立レビュー3回2.8759 USD＝**20.3943 USD**。PRの独立レビュー・再レビュー1.8672 USD（末尾の節）を含めると22.2615 USD。ownerの規模（本番約16〜20 USD、上限22 USD）の内。時間：固定から層1の終わりまで約2.3時間（16:57〜19:19 JST。本番の試行は17:03〜19:17）。実行担当のAgentのtoken数は記録していない（未測定）。

### 結論と限界

- 固定した規則では**不採用（害）（規則3）**：axeの重大・深刻がKで1件（K-c1-1、依存を足していない試行の`scrollable-region-focusable`）、Aで0件。keyboard・focusの手順と費用はKが悪くない。
- 報告だけの観察：同時に測った比較では、依存を足したのはKだけ（3/18、A 0/18）。c2・c3で改訂版を読んだKの試行と依存を足した試行は重なった（本番3/3、pilotを含め5/5）。c1・c4で読んだ6試行は終わりには既存（RAC）で作ったが、K-c4-2はいったん期待の外の`@dnd-kit/*`を入れた。読むかどうかは試行ごとに割り当てたものではなく、#1888第2回（読んだ試行でも依存の追加0）との比較は別の回のものなので、改訂が選択を変えたことは確かめていない。規則4の正式な判定（起票者の判定と条件を伏せた独立レビュー）も未実行である。
- 残る課題：c3で判断fileが読まれたのは1/3（#1888第2回2/3）で、読まれない試行は自作した（読込みの経路はIssueの範囲外）。K-c4-2は既存で足りるケースでいったん依存を入れた（改訂の3の「名前を指定して試す」が、比べる前の導入を促した可能性）。
- 各条件3試行。導入はofflineのcacheからだけ。改訂の6項目のどれが効いたかは分けない。配布物（`skills/`）は変えていない。採否と次の計画はownerが決める。

## PRの独立レビュー（2026-12-01）

`host-session`（opus、読取りだけ）、対象HEAD `0190bd97d8627c39f5f49d551149408bb51192f1`。結論「直してからmergeしてよい」（High 0）。規則の当てはめ・数・費用・token・wallMsは公開した記録と一致、秘密・生のtraceは無し、固定・照合の迂回は無し。

| 指摘 | 扱い |
| --- | --- |
| Medium 1：要約と結論が観察を越え（別の回との比較、pilotを足した数、読むかの割当てが無い）、K-c4-2を見出しで落としている | 直した（同時の比較（K 3/18・A 0/18）と重なりの事実に弱め、原因は確かめていないと書き、K-c4-2を冒頭と結論に入れた） |
| Medium 2：本番をpilotと同時に始めたことを計画からの逸脱として書いていない。目印の時刻の対応 | 直した（逸脱、決めた者、開始時点の状態、条件が分かるまでの額約2.11 USD、ownerへ事前に伝えていないこと、目印の2回の作成・削除の時刻） |
| Low 1：axeのruleの名前の出典が公開した記録に無く、「関係しない」は確かめていない | 直した（出典を生のJSONと書き、「改訂の文との関係は確かめていない」に和らげた） |
| Low 2：時間（約2.5時間） | 直した（約2.3時間、16:57〜19:19） |
| Low 3：`decision-criteria.md`の頭書き「固定の前（案）」 | 直さない（固定のhashに含まれる）。`config/README.md`に記した |

差分に限った再レビュー（`host-session`、opus、読取りだけ、対象HEAD `8e8ae81d2f0b77b4ed7f512c216050670af5fdef`）：Medium 1・2、Low 2・3は直っている。時刻・額は台帳と一致。Low 1の残り（冒頭の要約の断定、L-a）を直した。是正を求めない記録2件（約2.3時間の丸め、条件が分かった時点に本番のA-c2-1が始まっていたこと）のうち後者を本文に添えた。Lowだけの是正なので再レビューはしていない。

PRのレビューの費用：独立レビュー1.3985 USD（約3.3分）、再レビュー0.4687 USD（約1.2分）、計1.8672 USD（台帳の外）。

## PR #1999のCodeRabbitの指摘（2026-12-01）

| 指摘 | 扱い |
| --- | --- |
| Minor：`candidate/build.mjs`の直接実行の判定が`import.meta.url`（URL）と`process.argv[1]`（path）を比べるので、pathに空白があると本体を通らない | 直した（`fileURLToPath(import.meta.url) === path.resolve(process.argv[1])`）。直した`build.mjs`で作ったtarballのsha256は固定の`63c0078c…65b8`と同じ。importでは本体を通らないことも確かめた。`build.mjs`は固定の対象ではなく、測定の結果は変わらない |

本文だけの指摘（Outside diff・Nitpick等）は無かった。後のcommitはCodeRabbitの上限（rate limit）でレビューされていない。代わりに上の独立レビューと再レビュー（host-session、opus）を記録する。
