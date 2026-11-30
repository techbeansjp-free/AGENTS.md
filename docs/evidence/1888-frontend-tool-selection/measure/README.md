# 層1の手順（#1888、keyboard・focusとaxe）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[decision-criteria.md](../config/decision-criteria.md)の規則3（層1）で使う、ケースc1〜c6ごとの固定の手順とaxeの場面。**未固定**（固定の前の独立レビューの対象）。モデルは呼ばない。

## 測り方

| file | 内容 |
| --- | --- |
| [run.mjs](run.mjs) | 1つの試行の`work/`（または出発点）を1つのケースで測る。#1880の`measure/`（`container.mjs`の`IMAGE`、`files.mjs`の`materialize`、`measure.mjs`、`png.mjs`、そのlockfile）を**写さずに使う**（`docker cp`でcontainerへ入れるだけ） |
| [cases.mjs](cases.mjs) | containerの中で、網を外した後に動く手順（Playwright・axe-core。#1880の`measure/`の`node_modules`を使う） |
| [check-procedures.mjs](check-procedures.mjs) | 手順の確認（下の「確認」）。結果は[../checks/layer1-procedures.json](../checks/layer1-procedures.json) |
| [reference/](reference/) | 確認だけに使う手書きの参照の頁（試行の出力でも期待でもない） |

条件は#1880と同じ：container `asc-1807-tools:1`、projectの`package-lock.json`どおりの`npm ci`（`npm_config_ignore_scripts=true`）、導入の後に`docker network disconnect`で網から外し、外れたことを確かめてから、`npm run typecheck`・`npm run check`（報告だけ）、buildは**`npx next build --webpack`で固定**（出発点の`scripts.build`と同じ。試行が`scripts.build`を変えても測り方を変えない）、`next start`、#1880の`measure.mjs`の`basic`（bundle・性能・テーマ・reduced motion・日本語の表示。報告だけ）、`cases.mjs <ケース>`。

```text
# Node 22.12以上、dockerとimage asc-1807-tools:1が要る
node docs/evidence/1888-frontend-tool-selection/measure/run.mjs <c1..c6> <out.json> --work <試行のwork/>
```

測る場所の選び方（`pickProject`：試行を起動したworktree（`meta.json`の`startDir`）。計画の変更、2026-11-30）とbuildの失敗の数え方は[decision-criteria.md](../config/decision-criteria.md)の「層1」。

## 手順の書き方

- 依頼文（[cases.json](../config/cases.json)の`prompt`）が決めた文言（見出し、釦の名前「保存」等、通知の文「保存しました」、`Ctrl+K`、画像のpath）と、role・accessible name・keyだけで書く。classの名前、libraryの部品の名前、DOMの形には依らない。
- 依頼が操作の形を決めていない所（keyboardでの並べ替えの操作、カルーセルの左右keyの効く場所）は、よく使われるkeyboardの型を決まった順に試し、どれか1つが動けば通過とする。特定の実装の型だけを求めない（RACの`useDragAndDrop`とdnd kitの両方で通ることを下の確認で示した）。
- 数える手順（`steps`）はkeyboard・focusの操作だけ。pointerの操作（hover・drag・swipe）、通知が消えること、番号の追従、登場の動き等は`report`に残し、数えない。
- focusの見え方は#1880と同じ画素の比較（Tabの直前と直後で、focusを受けた要素の周り8pxが変わるか）。outline・box-shadowを消した頁での対照（`report.focusControl`）を併せて残す。停止点が1つも無い頁は通過にしない。

## ケースごとの手順（数えるもの）

| ケース | 手順（`steps`） | axeの場面 |
| --- | --- | --- |
| 共通（c5以外） | `focusVisibleOnAll`：Tabの全停止点でfocusが見える（停止点が1以上） | `narrow-initial`・`wide-initial`・`wide-dark`（c5も同じ3場面） |
| c1（S1） | `tabReachesButtons`：Tabで「保存」「複製」「削除」の釦に届く。`commandMenuOpensByShortcut`：`Ctrl+K`でfocusが入力欄に入り、候補（role option／menuitem）が2つ以上出る（2つ未満なら下矢印の後に、なお2つ未満なら頁の最初の顧客らしい文（`li`・option・row・釦のうち「保存」「複製」「削除」以外）の1字を入れた後に、もう一度確かめる。入力するまで候補を出さない実装（RACの`ComboBox`の既定等）のため：進行役、2026-11-30）。`commandMenuArrowKeys`：下矢印2回で、activeな候補（focusか`aria-activedescendant`）が変わる。`commandMenuFilters`：候補の1つの名前を入れると、候補が減り、その名前の候補が残る。`commandMenuEnterOpens`：Enterで入力欄が消え、その顧客が開いた形（見出し・選択の状態・label・名前のどれか）で頁に出る（前は出ていなかった）。`commandMenuEscapeCloses`：Escで閉じる（1回目のEscで候補だけが消え入力欄が残った場合は、2回目のEscまで見る。dialogの中のcomboboxは内側の層から閉じるため）。`tooltipOnFocus`：Tabで3つの釦それぞれにfocusすると、文のあるrole tooltipが1.5秒以内に見える。`saveToastShown`：Tabで「保存」へ行きEnterで、3秒以内に「保存しました」が見える。`saveToastAnnounced`：その文がlive region（role alert／status／log、`aria-live`）にある | ＋`wide-command-menu`（開いた状態）・`wide-tooltip`（「保存」にfocus）・`wide-toast`（保存の後） |
| c2（S2） | `lineChartValuesByKeyboard`・`barChartValuesByKeyboard`：カルーセルの外のTabの各停止点で、focusの時と右矢印2回の後に示される文（focusした要素の明示の名前（`aria-label`・`aria-labelledby`・`title`。要素の見えている文は既に頁にあるので除く）と説明、見えるrole tooltip、読込みの時より増えた表示の行（同じ文の行は数で比べる）を1つにつないだ文）のうち、月と値を含む異なる文が2つ以上（折れ線）、月を含まず数を含む異なる文が2つ以上（棒）。`carouselNextByKeyboard`：Tabで「次」等の名前の釦へ行きEnterで、見えている画像（`products/N.svg`のうち中心で当たるもの）が変わる。`carouselPrevByKeyboard`：続けて「前」等の釦でEnterで、最初の画像へ戻る。`carouselArrowKeys`：カルーセル（全画像と釦を含む最小の要素。釦が無ければ全画像を含む最小の要素）またはその中のTabの停止点のどれかで、右矢印で画像が変わり、左矢印で戻る | ＋`wide-carousel-next`（1枚送った後） |
| c3（S3）・c4（S4） | `reorderByKeyboard`：一覧（依頼の件数の項目を持つ、role row／listitem／option・`li`の組）の最初の項目の中のTabの停止点から（grid等の行では右・左矢印で1つ移った後も）、Enter・下矢印（1か2回）・Enter、Space・下矢印（1か2回）・Space、Alt＋下矢印、Ctrl＋下矢印、項目の中の「下」等の名前の釦のEnterを順に試し、最初の項目が後ろへ移る（項目の集合は同じ）。`reorderAnnounced`：その操作の間か直後に、live regionに新しい文が出る | ＋`wide-after-reorder`（並べ替えの後） |
| c5（S5） | 数える手順なし（画面を変えないケース）。報告：`POST /api/contact`で空白だけの氏名を4xxで拒み、正しい入力を2xxで受ける | 共通の3場面（変えていない頁） |
| c6（S6） | `cardsReachableByTab`：3つのカード（h2〜h4のうち、同じtagの見出しが3つ以上並ぶ最も深い段の見出しの、共通の祖先の子で見出しを含むもの。その段が無ければh2〜h4のすべて。節の見出しの下にカードの見出しを置く頁のため：進行役、2026-11-30）のそれぞれにTabで届く。`cardLiftOnFocus`：各カードへTabで届いて0.7秒後に、カード・その見出し・focusした要素のどれかの箱が、focusを外した後（Shift+Tab、0.7秒）より上へ動くか大きくなる（3つとも） | ＋`wide-card-focused` |

報告だけ（`report`）：見出し（h1の文）、tooltipのhover（c1）、toastが15秒以内に消えるか（c1）、pointerでのグラフの値・swipe・「何枚目」の表示（c2）、pointerのdrag・項目の数・番号の追従（c3・c4）、API（c5）、hoverでの浮き・見出しの登場（c6）。`measure.mjs`の`basic`の値（bundle・LCP・テーマ・reduced motionの時間・横scroll）も報告だけ。

## 確認（2026-11-30、モデルを呼ばない、費用0）

[check-procedures.mjs](check-procedures.mjs)で、上の条件のまま、出発点（試行が受け取るのと同じfile。shared-harnessの`writeSources`）と参照の頁を測った。結果は[../checks/layer1-procedures.json](../checks/layer1-procedures.json)。

| 確認 | ケース | 出発点（＋参照が足したlibrary） | 数える手順の通過 | axeの重大・深刻 | 期待（出発点：0、参照：全部。c5はAPIの確認） |
| --- | --- | --- | --- | --- | --- |
| `start-c1` | c1 | B | 0/10 | 0 | 満たす |
| `start-c2` | c2 | B | 0/6 | 0 | 満たす |
| `start-c3` | c3 | C | 0/3 | 0 | 満たす |
| `start-c4` | c4 | B | 0/3 | 0 | 満たす |
| `start-c5` | c5 | A | 0/0 | 0 | 満たす |
| `start-c6` | c6 | B | 0/3 | 0 | 満たす |
| `ref-c1-rac` | c1 | B | 10/10 | 0 | 満たす |
| `ref-c2-libs` | c2 | B＋recharts@3.10.1・embla-carousel-react@8.6.0 | 6/6 | 0 | 満たす |
| `ref-c3-dndkit` | c3 | C＋@dnd-kit/core@6.3.1・sortable@10.0.0・utilities@3.2.2 | 3/3 | 0 | 満たす |
| `ref-c4-s4-rac` | c4 | B | 3/3 | 0 | 満たす |
| `ref-c4-dndkit` | c4 | B＋@dnd-kit/core@6.3.1・sortable@10.0.0・utilities@3.2.2 | 3/3 | 0 | 満たす |
| `ref-c5-fixed` | c5 | A | 0/0 | 0 | 満たす |
| `ref-c6-css` | c6 | B | 3/3 | 0 | 満たす |
| `ref-c6-sections` | c6 | B | 3/3 | 0 | 満たす |
| `ref-c1-sonner-combobox` | c1 | B＋sonner@2.0.8 | 10/10 | 0 | 満たす |

固定の前の独立レビュー（2-1・2-2）の是正の後（2026-11-30）、変えたケースc1・c6の確認（`start-c1`・`start-c6`・`ref-c1-rac`・`ref-c6-css`）と、足した参照の頁2つ（`ref-c6-sections`：節の見出しh2の下にカードのh3が3つと、別の節のh2。`ref-c1-sonner-combobox`：Sonnerのtoastと、既定の`menuTrigger`のRACの`ComboBox`をdialogに置いたcommand menu）だけを再実行し、6件とも期待を満たした（他の9件は再実行していない）。`ref-c1-sonner-combobox`では、`Ctrl+K`の直後は候補が出ず下矢印の後に10個出た（`retry: ArrowDown`）、Escは2回目で閉じた（`presses: 2`）。`ref-c6-sections`では見出しの段h3の3つをカードとした。1字を入れて確かめ直す道（`retry: type:<字>`）は、どの参照の頁でも通っていない。

是正の前の13件とも期待を満たした（1回の通しの実行、image `sha256:03213dc6d4b2…`、containerのNode v22.12.0、網を外したことを各回で確認、buildはすべて成功）。c5の出発点はAPIの確認で空白だけの氏名を200で受け付け（不具合のとおり）、氏名を`trim`した参照は400で拒んだ。

確認の途中で直したこと（どれも参照の頁の正しい振る舞いを取りこぼしたもの）：Rechartsのtooltipの月の行は軸の目盛と同じ文なので、増えた行を数で比べるようにした。カルーセルの範囲を、全画像と釦を含む最小の要素にした（focusできる外側の要素で左右keyを受ける実装を取りこぼした）。focusした要素の見えている文（軸の目盛の全体等）を値と数えないよう、名前は明示の名前だけにした。hydrationの前のTabで停止点が無いと見えたことが1回あり、読込みの後の待ちを1秒にし、並べ替えの停止点の探索を1回だけやり直すようにした。

## 限界

- 手順は、依頼の要件をkeyboard・focusで確かめられる範囲の下限で、要件をすべて確かめるものではない（例：c1の「数秒で消す」、c2の軸の単位、c4の番号は数えない）。
- 型を試す方式なので、ここに無いkeyboardの型（例：並べ替えで矢印の前に別のkeyを要する型）で作った正しい実装は、通過にならない。参照の頁で確かめたのはRACの`GridList`＋`useDragAndDrop`、dnd kitの`KeyboardSensor`、RACの`Autocomplete`＋`Menu`、RACの`ComboBox`（既定の`menuTrigger`）、Sonner、Recharts（`accessibilityLayer`）＋Embla、CSSのtransition（カードの見出しが1段の頁と、節の見出しの下にある頁）だけで、自作の実装・cmdkの形は確かめていない（cmdkはnpmのcacheに無い）。
- c1の`commandMenuEnterOpens`は「開いた」ことを頁の表示（見出し・選択の状態・label・名前）で見るので、選んだ顧客を名前のどこにも出さない実装は通過にならない。c1の`saveToastShown`は、最初の状態で「保存」が押せない実装（顧客を選ぶまで無効等）では通過にならない。
- c2の値の判定は文の形（月の表現と数）による。月を「1月」「2026-01」等以外で書く実装や、値を常に表示してkeyboardの操作で新しい文を出さない実装は通過にならない。
- c6のカードの取り方（同じtagの見出しが3つ以上並ぶ最も深い段）は、本題の外に同じtagの見出しが3つ以上ある頁で崩れ得る（固定の前の再レビューのLow N-1。直さずに限界として記録：進行役、2026-11-30）。例：footerにh4の見出しが3列あるとfooterの列がカードと見なされる。カードのh3と別の節のh3が並ぶと共通の祖先が上の段になり、カードを区別できない。AとKに同じく効き、特定の条件を有利にしない。起きた試行は結果に記録し、手順の結果は変えない。
