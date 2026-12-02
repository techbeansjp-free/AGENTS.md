<!-- evidence-summary: #1880の本番の比較（第2段）：不採用。条件B（SCSS Modules＋React Aria Components）はA・Cの両方に対し最低の基準を満たさず、主な原因はbuildの失敗（14回中6回） -->
# #1880 本番の比較（第2段）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1880](https://github.com/techbeansjp-free/AGENTS.md/issues/1880)の本番の比較。計画：[MAIN_PLAN.md](MAIN_PLAN.md)。道具は第1段（[1880-frontend-prototype](../1880-frontend-prototype/README.md)）の`gen/`・`measure/`を拡張したもの。

**結論（MAIN_PLAN.md 6節の規則の計算）：不採用。** 条件B（SCSS Modules＋React Aria Components＋Token）は、A（現行ASC）・C（Tailwind CSS v4＋shadcn/ui）の両方について最低の基準（keyboard・focusの合格率が相手以上）を満たさず、欠測が無いので確定した（ownerの盲検の結果に依らない）。主な原因はBのbuildの失敗（14回中6回。A 0/12、C 0/10）である。この評価は「生成するモデルがbuild・検査を実行できない（1回で通るか）」条件のもので、実際の開発の反復（buildと検査を回して直す）を測っていない（ownerの決定による条件）。

## 結果（2026-11-29、Claude Code 2.1.323、`claude-sonnet-5-5`、固定のcommit `7e48092f`）

### 事実（測定値）

| | A | B | C |
| --- | --- | --- | --- |
| 回数 | 12 | 14 | 10 |
| buildの成功 | 12 | 8 | 10 |
| keyboard・focusの合格（B対Aの集合：4ケース×回1〜3） | 96/96 | 49/96 | — |
| keyboard・focusの合格（B対Cの集合：5ケース×回1〜2） | — | 36/78 | 78/78 |
| buildが成功したrunだけのkeyboard・focus | 96/96 | 63/66 | 78/78 |
| axeの重大・深刻（buildが成功した対の場面） | 0 | 0 | 0 |
| first load JSの中央値（gzip、KB。B対Aの集合／B対Cの集合） | 134.0 | 189.1／186.9 | 152.1 |
| Hostの費用の合計（USD） | 4.402 | 6.036 | 3.506 |
| 費用の中央値（USD。B対A／B対C） | 0.344 | 0.456／0.447 | 0.345 |
| 生成のwall時間の中央値（秒。B対A／B対C） | 109 | 148／145 | 112 |
| 出力token（合計） | 215,390 | 283,674 | 159,334 |
| cache読取り・作成token（合計） | 2,252,049・505,544 | 3,782,897・705,171 | 1,818,266・432,626 |
| turn（合計） | 363 | 512 | 269 |
| 既存DSの変更：変更の行（回1〜2の和、file数） | — | 111（4・4） | 97（2・2） |
| 値の直書き（B・C）・Tokenの違反（B） | — | 1・47 | 0・— |

- 規則の項目：B対A：最低の基準 不合格（確定）。参考：first load JS 1.41倍（1.2倍以内でない）、費用1.32倍・wall 1.35倍（1.5倍以内）。B対C：最低の基準 不合格（確定）。参考：既存DSの変更の行 B 111＞C 97、first load JS 1.23倍、費用1.30倍・wall 1.29倍。ownerの盲検は無い（結論を変えない）。[results/decision.json](results/decision.json)、runごと：[results/runs.json](results/runs.json)。
- Bのbuildの失敗6回の原因（buildの出力）：未定義のTokenの名前をSassの`token()`が止めた3回（`sys.motion.transition-state`が2回、`sys.space-md`が1回。正しくは`sys.motion.transition.state`・`sys.space.md`）、React Aria Componentsの部品を`"use client"`の無いserver componentから使い`createContext is not a function`で止まった2回、TypeScriptの型の誤り1回。Tokenの違反47件のうち43件は失敗したrunの1つ（LP回1）。
- buildが成功したBの不合格はLP回2の3手順だけで、質問の文を依頼文と変えた（「plan」を「プラン」）ため。
- 機能の手順（最低の基準に使わない）：B対A B 7/18・A 18/18、B対C B 11/22・C 21/22（[results/decision.json](results/decision.json)の`functionalStepsPassed`。buildの失敗は0）。既存DSの「危険の型の背景」の偽陰性（下）を含む。
- その他（規則に入らない）：頁全体の横scroll（ダッシュボードでA 3回・B 1回・C 1回）、SSRのテーマの不成立（A 2回）、reduceで200msの動き（C LP回1）。依存を足した生成物は無い。Skillの呼出し：Aは`project-foundation` 11回、B・Cは`asc` 11回・7回。
- 隔離：36回すべてで、`isolation.mjs`のsha256がprobeの2回目と同じ（2回目のprobeは`d63f2ffb`で行い、その後の是正でも`isolation.mjs`は変わっていない）、作業directoryの外を指したfile toolの操作0件、権限の拒否0件、initのtoolは`Read`・`Write`・`Edit`・`Glob`・`Grep`・`Skill`（Bashなし）、initに`asc`・`project-foundation`、model `claude-sonnet-5-5`（[results/runs.json](results/runs.json)の`initTools`・`isolationSha256`・`readsOutsideWork`・`permissionDenials`）。
- Bashの呼出しの試み：B 7回・C 7回の生成で1回ずつ、モデルがBash（`ls`・`cat`・`find`等）を呼ぼうとし、14回とも「No such tool available: Bash」の誤りで実行されなかった（`bashAttempts`。生の記録で確認）。Aは0回。生成するモデルがcommandを実行できない前提は崩れていない。

### 費用・時間

- 台帳の合計 15.906 USD（上限50 USDの内）：本番36回 13.944、seed 2回 0.698、probe 2回 0.013、第1段の試行（priorSpend）1.251。止める条件に当たった回は無い。
- 生成のwall時間の合計 75.9分（36回、組ごとに3条件を同時）。生成は13:00〜13:34 UTC。測定（モデルなし、container）は、固定の後の直しの測り直しを含めて約2時間40分。

### 推測（確かめていない）

- Bのbuildの失敗は、生成するモデルがbuild・Tokenの検査を実行できない条件に強く依る見込みが高い（6回とも`next build`を1回回せば出る誤りで、うち3回はTokenの検査でも出る）。build・検査をtoolとして渡す条件では結果が変わりうるが、測っていない。
- `sys.motion.transition-state`の誤りは第1段の試行のBと同じ名前で、Token名の`.`と`-`の区別が生成で崩れやすい可能性がある。

### 固定の後の変更（測定の直し）

本番の測定の後、測定の手順に偽陰性を3つ見つけ、直して、そのケースのbuildが成功した全runを測り直した（`<id>.fix.json`、モデルなし）。直す前の集計（[results/decision-before-fix.json](results/decision-before-fix.json)、runごと：[results/runs-before-fix.json](results/runs-before-fix.json)）でも結論は同じ「不採用」（B対A 49/96対95/96、B対C 36/78対74/78）。

| 直し | 影響 |
| --- | --- |
| LP：質問の答えの文が頁の他の場所（最後の区画等）にもあると、閉じていても見えていると判定した → その質問の項目とaria-controlsの先に限る（閉じた`details`の中は見えないとする） | C LP回2が6/7→7/7、A LP回1〜3は変わらず7/7。直しの途中の版は参照で誤りが出たため2回直した |
| 業務画面：labelに必須の印（`aria-hidden`の「*」）が付くと項目を見つけられない、linkの名前の「を」と「編集」の間の空白 → 完全一致をやめた | C 業務画面回2が7/10→10/10、A 業務画面回3が8/10（1回目5/10、2回のどちらかの合格で8/10。集計に使った値）→10/10 |
| 既存DS：「危険の型の背景が主・副と違う」は、背景が透明で枠と文字が赤い型を区別できない（4回中3回）。機能の手順で規則に入らないため、直さずに記録だけ |  |

- 直しの線引き：名前の付け方の差（見えない文と見える文の境の空白、必須の印）は許し、依頼文が固定した文そのものの変更（B LP回2の「plan」→「プラン」）は許さない。直しはどれもA・Cの合格を増やす向き（不採用の向き）に働いた。buildが成功したBの全runに満点を与えても、B対A 52/96対96/96、B対C 39/78対78/78で、結論は変わらない。
- 直した測定（`.fix.json`）は1回目の測定を置き換え、2回目の測定（`.re.json`。不合格のあるrunだけ）は直す前の道具のまま、手順ごとに「どちらかで合格」で合わせた（合格を足す向きにだけ働き、全条件で同じ）。
- 直しの後の確認：LPはnativeの参照（A）で7/7、何もしない出発点で0/7。業務画面はA・B・Cの参照と何もしない出発点を最後の版で測り直した（[results/reference-checks.json](results/reference-checks.json)の`postFixChecks`）。LPのB・Cの部品の参照は無い。
- CのLPの「質問をすべて開いた後」のaxeの場面は、直した後も2回とも誤り（1つだけ開く型のaccordionで、全部を開いた状態に届かないためと見られる）で、対の比較から両方とも除いた。

測定の作業のうち、計画と違ったもの：`run-main.mjs`の測定は1つずつの予定だったが、生成の終了の後に止め、同じ手順（`prepare-measure`→`container.mjs run`→道具の失敗の1回のやり直し→不合格のあるrunの2回目）を2つずつ並べて行った（時間の短縮。2回目の測定とやり直しの規則は同じ）。ダッシュボードのA回1のfirst load JS（5.8KB）は他（約134KB）と大きく違い、bundleの取得の取りこぼしの疑いがある（中央値への影響は小さい）。

## ownerの盲検の対比較（任意）

結論は盲検に依らず確定したが、自由度・独自性の情報として準備した。22組（B対A 12、B対C 10）。owner向けの頁：`/private/var/tmp/asc1880-blind/owner/index.html`、記入：同じdirectoryの`judgements.json`（各組の`choice`に`left`・`right`・`same`・`abstain`）。対応表は`/private/var/tmp/asc1880-blind/key/key.json`（ownerの頁とは別のdirectory。sha256は[results/blind-pairs.json](results/blind-pairs.json)）。Bのbuildの失敗の側は「buildできなかった（画面なし）」と示す。repositoryの外の一時の場所で、消える可能性がある。

## ownerが決めること

| # | 事項 | 推奨 |
| --- | --- | --- |
| 1 | この結果（不採用）の扱い | 「1回で通るか」の条件での不採用として記録し、#1880の推奨構成としてBを`project-foundation`に入れない |
| 2 | build・検査を渡す条件で測り直すか | 測り直すなら、containerの中だけで`npm run check`・`next build`を返すtoolを足し、費用の見込みを取り直してから改めて決める（第1段のREADMEの「ownerが決めること」の2） |
| 3 | 盲検を行うか | 任意。行う場合は上の頁で記入し、記入の後に対応表で開ける |


## ownerの決定（2026-11-30）

ownerは推奨どおり、次のとおり決めた。

- **不採用で確定する。** 一発で通るかの条件での結論として、Bを`project-foundation`に入れない。
- **再測定は今は行わない。** 生成側にbuild・検査の道具を渡したうえでの再測定は、再評価の条件として記録するにとどめる。
- **盲検の対比較は行わない。** 22組を用意してあったが、行わない。

## 実行の前の記録

### 隔離のprobe

- 1回目（2026-11-29、haiku、0.0067 USD）：合格（[results/probe-1.json](results/probe-1.json)、MAIN_PLAN.md 2節）。道具のcommitの前の未commitの状態で行った。
- 2回目（許可の最後の1回、haiku、0.0060 USD）：固定のcommitの道具（`d63f2ffb`、`isolation.mjs`のsha256 `6633d881…`）で合格（[results/probe-2.json](results/probe-2.json)）。外を指す14操作がすべて拒否された。denyに列挙していない`/etc/hosts`の読取りも`blockReadsOutsideWorkingDirectories`で拒否された。目印は6件とも消した。本番の各runの記録の`isolationSha256`をこの値と照合する。

### seed（既存DSの変更の出発点）

- `gen/prompts/seed.md`を本番と同じ隔離でB・C各1回生成した（B 0.353 USD・31 turn、C 0.345 USD・24 turn）。手を加えずに[seeds/](seeds)へ置いた。生成したsourceはcommitしない規約の例外で、既存DSの変更のケースの出発点としてEVAL_PLAN.md 2節が固定を求めるため置いた（本番の36回の生成物はcommitしていない）。
- 測定（[results/seeds.json](results/seeds.json)）：B・Cともbuild成功、seedの手順7/7、axeの重大・深刻0、値の直書き0、項目の間の距離 B 47px・C 44px。BのSelectはReact Aria Components（listbox）、Cはnativeの`select`。表はB・CともHTMLの`table`。
- 独立レビュー（下）は、seedのB・Cの機能・a11yの手順が揃っていることを確かめた（L6）。

### 測定の手順の確認

参照の実装（[references/](references)、Agentが手で書いたもの）は合格の側に、何もしない出発点は不合格の側に出た（[results/reference-checks.json](results/reference-checks.json)）。既存DSの変更の参照（B・C）は10/10で、比較の2つ（既存の見た目が変わらない・余白が大きくなった）もB・Cとも成り立った。

### 計画の独立レビュー（1回目）

`host-session`（Claude Code、opus、読取り専用、対象`133ddb75`）。総評は「このままでは固定しない」。High 2・Medium 9・Low 6。直したもの：

| # | 所見 | 直し |
| --- | --- | --- |
| H1 | 盲検が1〜5組のとき「未判定」を「まだ決まらない項目」に数え、不採用を免れる | 数えずに除き、必要数はそのまま（`summarize-main.mjs`） |
| H2 | 欠測があると、最低の基準の不合格が確定していても未判定になる | 欠測をBに最も有利に置いても不合格なら確定とする |
| M1 | 失敗の分類が計画と実装で食い違う（`server not ready`が欠測、測定の結果が無いと0点） | 生成物の失敗と道具の失敗の表を固定し、実装を合わせた |
| M2 | axeの場面の誤りが件数を減らす向きに働く | 対の片方でも誤りの場面は両方から除く |
| M3 | keyboard・focusの合格率に機能の手順が入る | 最低の基準はkeyboard・focusの手順だけ、機能の手順は別に記録 |
| M4 | 既存DSの比較で表のcellの高さを比べる偽陰性、参照で確かめていない | 寸法を除き、B・Cの参照の実装で確かめた |
| M5 | React Aria ComponentsのTable等（grid）に不利な判定 | 依頼文で全条件に、表は`table`・行の中の釦はTab・並べ替えは見出しの釦と指定 |
| M6 | probeが固定のcommitの道具と結び付かない | 固定のcommitで2回目のprobeを行い、`isolation.mjs`のsha256を記録・照合 |
| M7 | READMEと確認の記録が無い | このREADME、`results/reference-checks.json`・`seeds.json` |
| M8 | 負荷の下の固定の待ち時間で偶然の不合格 | 条件が成り立つまで待つ形にし、測定は1つずつ、不合格のあるrunは全条件で同じに2回目を測る |
| M9 | 読めない結果をBだけ0件に数える | B・Cとも欠測 |
| L1〜L6 | 順の置き換えの明記、probeのGlob・Grepの判定、費用の前提、見出しの数の記述、盲検の対応表の置き場、seedの直書きの件数 | 計画・道具に反映（MAIN_PLAN.md） |

### 計画の独立レビュー（2回目）

`host-session`（Claude Code、opus、読取り専用、対象`357e0420`、1回目とは別のContext）。H1・H2・M1・M3〜M7・M9は直っている、M2・M8は一部だけ、新しいHighは無い、総評は「直してから固定」（Medium 2・Low 7）。直したもの：

| # | 所見 | 直し |
| --- | --- | --- |
| M1 | axeの場面（dialog・質問を開いた後・誤りの後）に届いたかを確かめていない | 届いたことを確かめてから測り、届かなければ場面の誤り（対の両方から除く）。フォームの誤りの場面も同じ |
| M2 | 参照がnativeの実装だけで、B・Cの部品の経路を確かめていない | React Aria Components（B）とshadcn/ui（C）で書いた業務画面・ダッシュボードの参照を足した（[references/](references)）。shadcn/uiの`th`（`thead`の中、scopeなし）を、Playwrightの役割の計算が列の見出しと数えず、並べ替えと見出しの手順が偽陰性になることが分かり、列の見出しを`th`（scope=row以外）か`role=columnheader`で探す形に直した |
| L1 | フォームの手順は古いまま | 停止点が0のときfocusの描画を不合格にした。待ち時間は第1段のまま（MAIN_PLAN.mdに明記） |
| L2 | 隔離の照合を強制していない | `isolation.mjs`のsha256が`main.json`の値と違えば起動を拒否 |
| L3 | 必要数に届いても、まだ決まらない項目があると合格にしない | 届けば合格。既存DSの差が数えられない場合を限界として明記 |
| L4 | axeの対が0でも合格 | 対が0なら未判定 |
| L5 | 盲検で、道具の失敗の側も選択に入る | 片方が欠測の組は数えない |
| L6 | 道具の失敗のやり直しが手作業 | `run-main.mjs`が全条件で同じに1回だけ自動でやり直す（`<id>.retry.json`） |
| L7 | probeの記録の`initHasRequired`は問題の一覧（空なら合格） | ここに注記 |

レビューの回数は2回で止め、2回目の是正（測定と集計の道具だけ。依頼文・隔離・費用の規則は変えていない）は3回目のレビューをせずに固定した。是正が正しく動くことは、固定のcommitでの参照と出発点の測り直し（`results/reference-checks.json`）で確かめる。
