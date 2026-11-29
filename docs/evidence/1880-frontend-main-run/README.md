# #1880 本番の比較（第2段）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1880](https://github.com/techbeansjp-free/AGENTS.md/issues/1880)の本番の比較。計画：[MAIN_PLAN.md](MAIN_PLAN.md)。道具は第1段（[1880-frontend-prototype](../1880-frontend-prototype/README.md)）の`gen/`・`measure/`を拡張したもの。

## 実行の前の記録

### 隔離のprobe

- 1回目（2026-11-29、haiku、0.0067 USD）：合格（[results/probe-1.json](results/probe-1.json)、MAIN_PLAN.md 2節）。道具のcommitの前の未commitの状態で行った。
- 2回目（許可の最後の1回、haiku、0.0060 USD）：固定のcommitの道具（`d63f2ffb`、`isolation.mjs`のsha256 `6633d881…`）で合格（[results/probe-2.json](results/probe-2.json)）。外を指す14操作がすべて拒否された。denyに列挙していない`/etc/hosts`の読取りも`blockReadsOutsideWorkingDirectories`で拒否された。目印は6件とも消した。本番の各runの記録の`isolationSha256`をこの値と照合する。

### seed（既存DSの変更の出発点）

- `gen/prompts/seed.md`を本番と同じ隔離でB・C各1回生成した（B 0.353 USD・31 turn、C 0.345 USD・24 turn）。手を加えずに[seeds/](seeds)へ置いた。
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
