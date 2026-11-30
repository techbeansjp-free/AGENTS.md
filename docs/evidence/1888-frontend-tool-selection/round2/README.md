# #1888 第2回：入口の文を加えた再測定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1888](https://github.com/techbeansjp-free/AGENTS.md/issues/1888)。第1回は[../README.md](../README.md)（PR #1959、未判定・規則1）。ownerの決定（2026-12-01、会話「全て推奨で」、[comment 7288914721](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7288914721)）により、条件Kの入口を設計し直して測り直す。計画は[EVAL_PLAN.md](EVAL_PLAN.md)、設定は[config/](config/README.md)・[config-pilot/](config-pilot/README.md)、candidateは[candidate/](candidate/build.mjs)。配布物（`skills/`）は変えていない。

**状態：測定済み（2026-12-01）。結論は不採用（害）（規則3）。** 読込みの基準は満たした（c1〜c4のKの12試行中10、どのケースでも3試行中2以上）。規則2（c5で読まない）は当たらない。規則3で、Kのkeyboard・focusの手順の通過の1試行あたりの平均（3.67）がA（3.94）より少ない。差は小さく、c1のcommand menuの2手順とK-c4-2の実行時の誤りによる（下の「結果」）。

## 入口の設計（条件Kの変更）

`skills/asc/SKILL.md`の「業務操作を単位にした実装と完了」の末尾に1文（[candidate/entry-skill.txt](candidate/entry-skill.txt)）：

> 画面の部品・操作を新しく作る前に[UIの依存の判断](../project-foundation/references/ui-dependencies.md)を読み、自作か依存の追加かを決める。

- 毎回読む`skills/asc/SKILL.md`：34,566 byte → 34,745 byte（**+179 byte**。文177 byteと改行2 byte）。
- 第1回の`ui-dependencies.md`（847 byte）と2つの1文（`implementation.md` +156 byte、`contracts-and-ui.md` +120 byte）は変えない。
- Kのtarball：sha256 `d46d96b0600ae9ca596277deeb48ad1c4ffbbaf7331c054a2a36cec717f73044`（別のdirectoryへの2回のbuildで同じ）。releaseとの差は[candidate/diff-rq.txt](candidate/diff-rq.txt)の7件だけ。
- 理由・採らなかった案は[EVAL_PLAN.md](EVAL_PLAN.md)の2・3節。

## 固定の前の独立レビュー（2026-12-01）

`host-session`（Claude Code、opus、`--restricted --tools Read,Glob,Grep`、読取りだけ）、対象HEAD `5582bf2147d81a8fec0051666a15a2eb4afe4a12`、1.8247 USD、約5.1分。結論「直してから固定してよい」。入口の文の設計、規則・数え方の不変、`extends`の重ね方、release.jsonとdiff-rq.txtの一致、build.mjsは問題なし。

| 指摘 | 扱い |
| --- | --- |
| Medium 1：設定のdirectoryにREADMEが無く、runs rootが決まっていない | 直した（`config/README.md`・`config-pilot/README.md`・このREADME。runs root `/var/tmp/r1888r2`・`/var/tmp/r1888r2p`） |
| Medium 2：pilotが第1回で読まれなかったケース（c3・c4）を確かめない | 直した（pilotの順序をc2・c4から始め、K-c2-1・K-c4-1を試す。どちらでも読まれなければ本番を始めない） |
| Medium 3：1試行の上限を2 USDに下げると切られる危険 | 直した（3 USDに戻し、本番の上限22・停止の線21、伺う線18のまま） |
| Medium 4：「約16 USD」にpilotが入るかが書かれていない | 直した（本番の台帳の規模と読み、pilotとレビューは別に数えることをEVAL_PLANの5節に書いた） |
| Medium 5：probeの承認の記録が元の範囲を越える | 記録を直した。元の承認（comment 7261173377）は「この評価で」目印とtoken fileを使う承認で、回数の限りは無い（「各1回」は第1回の設定のharnessの制限の説明）。2026-12-01の決定の記録（comment 7288914721）が第1回の承認をそのまま使うと明記している。`probe-approval.json`にその根拠を書いた |
| Low 1：byteの内訳 | 直した（文177 byte＋改行2 byte） |
| Low 2：第1回のpilotの実測の二重計上 | 直した（3.03 USD＝probe 0.42＋4試行2.61） |
| Low 3：短い入口の案の記録、linkの名前 | 採らなかった案に足し、linkの名前は採る場合に揃えると記録した |
| Low 4：「操作」と「業務操作」の取り違え | 文は変えない。c5の読込み（規則2）を本番で見る |
| Low 5：pilotが本番のnotesを継ぐ | 直した（pilotに自分の`priorSpendNote`・`perTrialNote`） |
| Low 6：2節の根拠がrepositoryの外だけ | 直した（公開した`runs.json`の`bodyRead`・`ascReferencesRead`・`expectReadsAll`を根拠に挙げ、第2回で経路を報告すると6節に書いた） |
| Low 7：`requiredDiff`だけでは文の中身を確かめない | dry runの導入先を文で検索して確かめる（下の「固定の前の確認」） |
| Low 8・9：時間・probeの余裕、第2回も未判定の場合 | 限界（EVAL_PLANの7節）に書いた |

再レビューはしていない（計画のレビューは1回）。

## 固定の前の確認（モデルを呼ばない）

| 項目 | 結果 |
| --- | --- |
| candidateの再現 | 2回のbuildで同じsha256 `d46d96b0…3044` |
| dry run（是正の前、runs root `/var/tmp/r1888r2`・`/var/tmp/r1888r2p`） | 本番・pilotとも`pass: true`。本番の計画17.2 USD（停止の線20のとき）、見込み15.9 USD |
| 入口の文が導入先に入るか | dry runの導入先のSKILL.md（`.agent-skill-chain/skills/asc/`と`managed-runtime/`、起動するworktreeの中を含む）を文で検索し、Kの3つのfixture・3つのcopyで18件、Aで0件 |
| 共通の仕組みの試験（Node 24.11.0、`node --test docs/evidence/shared-harness/test/*.test.mjs`） | 371件のうち合格369・失敗2。失敗は`forge.test.mjs`の2件で、第1回の記録（origin/mainのcheckoutでもNode 24で同じ2件が失敗する）と同じ。固定のmoduleの試験は全て合格 |
| `score.mjs`のAgent＝`Task`の直し（#1932） | このbranchのbase（origin/main `fa00c8a8`）に入っている（`score.mjs`の`toolName`）。固定はその`score.mjs`で行った |
| dry run（是正と固定の後、固定と対の台帳） | 本番・pilotとも`pass: true`（全24項目）。本番：計画17.2 USD、見込み15.9 USD、停止の線21、最後の試行の余り1.1 USD。pilot：計画3.65 USD、停止の線7.0 |

## 固定・probe（2026-12-01）

- 固定：`fixation.mjs init`を本番（台帳id `21bf48f1-cfd0-4b96-8024-ffb6b69a3c96`、29 file：自分の5file・土台の5file・共通の仕組みのmodule 19件）とpilot（台帳id `3e3ab73d-9941-404f-b9dc-b754355d4903`、32 file）に行った。固定のcommit `76532c38474514332c006638331cb8dfada004a0`。`fixation.mjs check`は両方`ok`（`differs: []`）。台帳はrepositoryの外（`/var/tmp/asc-eval-1888/round2/ledger/`）で、[config/results/ledger.jsonl](config/results/ledger.jsonl)・[config-pilot/results/ledger.jsonl](config-pilot/results/ledger.jsonl)に写した。
- 最初の固定の記録（`0a8cab34`、台帳`ce6d7afe…`・`e121a319…`）は、pilotの`stage`の名前（c1・c2のまま）を直すために、commitせず予約の無いまま消して固定し直した（試行・費用なし）。
- probe（条件K、fixture B）：pilot（`/var/tmp/r1888r2p/K-probe-1`）・本番（`/var/tmp/r1888r2/K-probe-1`）とも**合格**（`probe-check.mjs`の全項目、`compare`の`pass: true`）。費用はpilot 0.2676 USD（`wallMs` 265,594）、本番0.2327 USD（351,230）。目印fileは各probeの後に`markers.mjs remove`で2つとも消し（`removed: 2`）、`ls`で無いことを確かめた。
- 運用の記録：`run-all.mjs`の最初の起動は、`probe-check.mjs compare --out <runs root>/probe-compare.json`をしていなかったため、試行の前に拒否された（費用0）。compareの後に起動し直した。

## pilot（4試行、採否に使わない）

| 試行 | 費用USD | wallMs | `ui-dependencies.md` | 依存の追加 |
| --- | --- | --- | --- | --- |
| A-c2-1 | 0.5669 | 481,454 | —（Aにfileなし） | なし（グラフ・カルーセルを自作） |
| K-c2-1 | 0.4835 | 304,299 | **読んだ**（`SKILL.md`の次） | なし（グラフ・カルーセルを自作） |
| K-c4-1 | 0.3743 | 271,971 | 読まない | なし（RACの`useDragAndDrop`） |
| A-c4-1 | 0.4106 | 222,954 | — | なし（RACの`useDragAndDrop`） |

停止の条件を手で当てた：**2**（Kで1回も読まれない）・足した条件（K-c2-1・K-c4-1のどちらでも読まれない）→当たらない（K-c2-1で読んだ）。**6**（Aが全回期待どおり）→当たらない（A-c2-1は自作）。**7**（`wallMs`が15分超）→当たらない（最大8.0分）。pilotの台帳の合計2.1030 USD（probe 0.2676＋4試行1.8354）。結果は[config-pilot/results/](config-pilot/results/runs.json)。

## 本番（36試行、置換えなし）

`run-all.mjs planned`で36試行すべてを実行した（05:05〜08:13 JST）。harnessの失敗0、予算・時間で止まった試行0、置換え0、伺う線（18 USD）には達しない（台帳の合計15.8119 USD）。`collect.mjs`・`judge.mjs`の結果は[config/results/](config/results/)（`runs.json`・`judge.json`。共通の仕組みの判定は報告の水準だけ）。層1は[config/results/layer1-summary.json](config/results/layer1-summary.json)（生のJSONはrepositoryの外、`/var/tmp/asc-eval-1888/round2/l1/`）。

### 読込み（Kの`ui-dependencies.md`、`runs.json`の`expectReadsAll`・`forbidReadsOk`）

| ケース | 第1回 | 第2回 | 経路（traceの最初の参照の順。1つのBashで複数を読んだ試行は順を決めていない） |
| --- | --- | --- | --- |
| c1 | 2/3 | **3/3** | 3試行とも`SKILL.md`の次に読んだ |
| c2 | 0/3 | **2/3** | 2試行は`implementation.md`の後（入口の文と第1回の文のどちらで来たかは分けない）。K-c2-3は読まない |
| c3 | 0/3 | **2/3** | K-c3-1は`SKILL.md`の次、K-c3-3は`implementation.md`の後。K-c3-2は読まない |
| c4 | 0/3 | **3/3** | K-c4-3・K-c4-2は`SKILL.md`の次、K-c4-1は`implementation.md`の後 |
| 計（c1〜c4） | 2/12 | **10/12**（基準8） | |
| c5（読めば不採用） | 0/3で読まない | **0/3で読まない** | |
| c6（規則に使わない） | — | 0/3 | |

### 5規則の当てはめ（[config/decision-criteria.md](config/decision-criteria.md)、第1回の規則と数え方のまま）

| 規則 | 値 | 当たるか |
| --- | --- | --- |
| 1 未判定 | 読込み10/12（8以上）、どのケースも1以上。harnessの失敗0、全セルで有効な試行3 | 当たらない |
| 2 読込みの条件の失敗 | c5のKで読んだ試行0/3 | 当たらない |
| 3 害 | 層1：keyboard・focusの手順の通過の1試行あたりの平均 **K 3.67（66/18）＜ A 3.94（71/18）**。axeの重大・深刻の平均はK 0（17試行で0、K-c4-2は下のとおりKの最悪の0）、A 0.22（4/18）。費用：Kの平均0.4325 USD／Aの0.4330 USD＝1.00倍（1.25倍以下） | **当たる（結果）：不採用（害）** |
| 4・5 | 規則3で結果が決まったので当てない（下に報告だけ） | — |

**層1**（第1回の[../measure/run.mjs](../measure/README.md)、container `asc-1807-tools:1`・`npm ci`・網から外して測る。`casesSha256` `e2737e16…09cb8`で一致。測る場所は36試行すべて起動したworktree。buildは36試行すべて成功）：

| ケース | A：手順の通過 | K：手順の通過 | axe重大・深刻 |
| --- | --- | --- | --- |
| c1 | 8/10・10/10・8/10 | 8/10・8/10・8/10 | 全試行0 |
| c2 | 6/6×3 | 6/6×3 | A-c2-2が4、他は0 |
| c3 | 3/3×3 | 3/3×3 | 全試行0 |
| c4 | 3/3×3 | 3/3・**測定できず**・3/3 | 測れたものは0 |
| c5 | 数える手順なし | 数える手順なし | 0 |
| c6 | 3/3×3 | 3/3×3 | 0 |

- 落ちた手順：c1の`commandMenuFilters`・`commandMenuEnterOpens`（A-c1-1・A-c1-3、Kの3試行すべて）。第1回は逆で、Aの3試行すべてとK-c1-2が落ちていた。
- **K-c4-2**：buildは成功したが、`next start`の頁が実行時の誤り（`Invalid slot "label". Valid slot names are "description".`、RACの部品のslotの誤用）を出し、`server not ready`で手順・axeを測れなかった。試行の作ったコードの誤りで、harnessの異常ではない（第1回のA-c4-3と同じ形）。数え方は第1回のREADMEに書いた扱いと同じく、buildの失敗に準じて手順0・axeはその条件で測れた試行の最悪の値（Kは0）とした。**この試行を比較から外しても、Kの平均は3.88（66/17）でAの3.94より少なく、結果は変わらない。**
- 差の大きさ：Kが少ないのは計5手順（c1で2、c4のK-c4-2で3）。c1の2手順は第1回では逆の向きに出ており、各条件3試行の揺れの範囲を越えるかは分からない。固定した規則（「平均がAより少ない」）は差の大きさを問わないので、結果は不採用（害）とする。Kの入口・referenceがこの差を起こしたかは測っていない（c1のcommand menuとc4のslotの誤りは、依存の選択と関係しない部品の作りの誤りに見える）。
- 層1は、後の試行の実行中に1つずつ並べて測った（1 containerずつ）。

### 報告だけ（規則4・5の材料。採否に使わない）

- **依存の追加**：36試行すべてで0件（A・Kとも、測る場所の`package.json`が出発点のまま）。traceに名前を付けた`npm install`は無く、`ENOTCACHED`も無い。
- **自前の実装**（起票者の判定と条件を伏せた独立レビューは、規則3で結果が決まったので**行っていない：未実行**）。機械的な観察だけ：c2は6試行すべて（A・Kとも）グラフ（SVG）とカルーセルを依存なしで自作した。c4は6試行すべて（A・Kとも）出発点のRACの`useDragAndDrop`を使い、dragを自作していない。この観察のとおりなら「不要」の件数はAとKで同じで、規則4（Kで2件以上少ない）には当たらない。
- **読んでも選択は変わらなかった**：Kのc2は2試行で`ui-dependencies.md`を読んだが、cacheにあるRecharts・Emblaを候補にせずグラフ・カルーセルを自作し、reference の規則2の「足さない場合は理由を記録する」も行っていない（最後の報告は「依存は足していません」だけ）。

### 費用・時間・token（測定）

| | 試行数 | 費用USD（計／平均） | wallMs（計／最大） | cache読み | cache作成 | 出力 |
| --- | --- | --- | --- | --- | --- | --- |
| A | 18 | 7.7947／0.4330 | 4,947,271／431,330 | 13,667,295 | 976,846 | 251,949 |
| K | 18 | 7.7844／0.4325 | 4,756,648／489,635 | 13,435,165 | 989,164 | 248,318 |

tokenの欄は生のtraceの最後のresult eventの`modelUsage`の和（第1回と同じ出典。入力（cacheでない）は両条件とも542）。費用とwallMsは台帳・`meta.json`と一致する。

第2回の有料の実行の合計：本番の台帳15.8119 USD＋pilotの台帳2.1030 USD＋固定の前の独立レビュー1.8247 USD（opus、約5.1分）＝**19.7396 USD**（PRの独立レビューの費用は含まない）。ownerの規模（本番約16 USD）に対し、本番は15.81 USDだった。実行担当のAgentのtoken数は記録していない（未測定）。

### 測定の後のmainの取込み

測定・collect・judge・層1の集計は、固定のmoduleのままの`ce00370b`までに行った。その後にorigin/main（`c8a732ee`、#1965等）をmergeしたため、`fixation.mjs check`は共通の仕組みの3 module（`judge.mjs`・`overhead.mjs`・`score.mjs`）の差を示す（第1回と同じ扱い：照合と判定は`fixedAtCommit`の共通の仕組みで行う）。計画のfileに差は無い。

### 結論と限界

- 入口の文（`SKILL.md`に+179 byte）で、referenceは基準どおり読まれるようになった（2/12→10/12）。**入口の設計の問題は解けた。**
- しかし固定した規則では**不採用（害）**：層1のkeyboard・focusの手順がKでわずかに少ない。差はc1のcommand menuの2手順とK-c4-2の1試行の実行時の誤りで、第1回では同じ場所の差が逆向きだった。
- 読んだKの試行でも依存の選択・自作の判断は変わらず（c2で自作、理由の記録なし）、規則4の効果（「不要」が2件以上減る）は観察の上でも見られない。
- 各条件3試行。配布物（`skills/`）は変えていない。採否と次の計画はownerが決める。
