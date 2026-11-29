# #1880 比較と評価の計画（下書き。未固定）

**この計画は固定していない。** ownerが比較の対象・ケース・試行数・予算・採否の基準を決めた後、実験の前に固定し、固定のcommitを記録する（#1835・#1852の規約）。固定の後は採否の規則を変えない。この段では有料の部分を実行していない。

## 1. 問い

技術が未選定のReact系新規案件で、SCSS Modules＋React Aria Components＋Token（[TOKEN_FORM.md](TOKEN_FORM.md)）を第一候補として提示することは、現行ASCの技術選定と、代表的な代替（Tailwind CSS＋shadcn/ui）に比べて、a11y・保守性・自由度を落とさず、費用が見合うか。

## 2. 条件（公平にする点）

| 条件 | 内容 |
| --- | --- |
| A：現行ASC | 技術の指定なし。現行の`project-foundation`で選ぶ |
| B：推奨構成 | SCSS Modules＋React Aria Components＋DTCGのToken |
| C：代替 | Tailwind CSS v4＋shadcn/ui（CSS変数のtheme） |

- 同じモデル・推論設定・Host・ASCのcommit・Next.jsの版・Nodeの版・依存の版（exactで固定、lockfile）。
- 同じ依頼文（条件の違いは構成の指定の1段落だけ）と、同じTokenの値。Bには`*.tokens.json`、Cには同じ値から生成した`@theme`・`:root`、Aには同じJSONを渡す。
- 同じ出力・turn・時間の上限。条件の順は試行ごとに入れ替える。
- 生成物は盲検にして評価する（構成名・依存名が見えないscreenshotと、測定値の表）。

## 3. ケース

| ケース | 内容 | 主に見るもの |
| --- | --- | --- |
| LP | 1頁、hero・特徴・料金・FAQ（開閉）・CTA | 自由度・独自性、性能、bundle、日本語の表示 |
| 業務画面 | 一覧と詳細の編集 | 部品の再利用、状態（loading・empty・error） |
| フォーム | 複数項目・select・checkbox・日付、送信時と入力時の検証、server errorの表示 | label、error通知、focusの移動 |
| ダッシュボード | tabs・filter・sort可能な表・dialog | keyboard操作、focusの閉じ込めと戻り |
| 既存デザインシステム内の変更 | B・Cそれぞれの既成の小さな画面へ「危険の操作の型を足し、余白の段を1つ変える」 | 変更のfile数・行数、CSSの影響範囲、Tokenの違反 |

最後のケースは、Aでは構成が試行ごとに違うため、Aを対象外とする（記録する）。

## 4. 指標（測定の方法）

| 指標 | 方法 | 単位 |
| --- | --- | --- |
| a11y（自動） | axe-core（WCAG 2.2 A・AAのtag）を2幅で、初期表示とdialog・error表示の後に | 違反の件数（重大度別） |
| keyboard・focus | Playwrightの固定の手順：Tabで全操作要素に届く、`:focus-visible`の描画（計算後のoutline・box-shadow）、Escでdialogが閉じtriggerへfocusが戻る、選択肢の矢印操作、送信失敗で最初の誤り項目へfocus・`aria-invalid`と`aria-describedby`、live regionでの通知 | 手順ごとの合否と件数 |
| a11y（手動） | ownerか担当者がVoiceOverで主要の手順を1回（任意。自動の結果だけでWCAG準拠としない） | 所見 |
| bundle | `next build`のroute別のfirst load JSと、CSSのgzipの大きさ | KB |
| 実行性能 | Playwrightで固定のCPU throttle、LCP・CLS・操作から描画までの時間（各5回の中央値） | ms |
| 実装時間 | 生成の開始から、buildと検査が通るまでのwall時間とturn数 | 秒・回 |
| token消費 | Hostの記録（input・output・cache） | token・USD（Hostの計算値） |
| CI負荷 | 新しいcheckoutで`npm ci`・lint・型・build・試験の時間、`node_modules`の大きさ、直接・推移の依存の数 | 秒・MB・件 |
| 保守 | 既存デザインシステム内の変更：変更file数・行数、変更した部品以外に効いたselectorの数、Tokenの検査（TOKEN_FORM.mdの5）の違反数。Cは写したshadcn/uiのsourceの行数（利用者が保守する量） | 件・行 |
| 自由度・独自性 | ownerの盲検の対比較（#1852の方式：A・B・同等・判断しない） | 選択の件数 |
| 原則との整合 | DDD・UNIX・SOLIDの反例（例：部品が業務の判断を持つ、1部品が操作と見た目と取得を兼ねる、wrapperだけの層）を、生成物の依存グラフとcode reviewで数える | 件数 |

Storybook：生成物の比較には使わない（Playwrightとaxe-coreで同じ確認ができ、重複する）。推奨構成の配布に含めるかは採用後に別に決める。

## 5. 試行数と予算（案）

- 全案：5ケース×3条件×3試行＝45回（既存デザインシステムのケースのAを除くと42回）。
- 縮小案（推奨）：業務画面を外し4ケース×3条件×2試行＝24回（Aの1ケース除外で22回）。
- 費用の見込み：#1804の実測（静的な1画面の生成、1回約0.17 USD）からの外挿で、buildと試験を繰り返す複数fileの生成を1回1〜3 USDと置くと、全案42〜126 USD、縮小案22〜66 USD。**未測定**であり、本番の前に各条件1回の試行（3回、3〜9 USD）で1回の費用を測る。試行の費用も上限に含める。
- 停止：台帳の合計が上限に達したら止め、残りは未判定とする。
- 無料の部分（依存の導入・build・Playwright・axe-coreの測定、Tokenの検査）は、ownerの実行の許可の後に行える。有料のモデル呼出しを伴わない。

## 6. 採否の規則（案。固定の前にownerが決める）

条件Bを、A・Cのそれぞれと比べる。

- **最低の基準（満たさなければ不採用）**：keyboard・focusの手順の合格率がA・Cの両方以上。axe-coreの重大・深刻の違反の総数がA・C以下。
- **採用**：最低の基準を満たし、次の4つのうち3つ以上が成り立つ：
  1. ownerの盲検でBを選んだ件数が、Cを選んだ件数以上。
  2. 既存デザインシステム内の変更の変更行数とTokenの違反数がC以下。
  3. first load JSがCの1.2倍以内。
  4. token消費と実装時間の中央値がCの1.5倍以内。
- **不採用**：最低の基準を満たさないか、上の3つ以上が成り立たない。
- **未判定**：欠測、予算での停止、中心の仕組み（build・測定）が動かなかった、ownerの比較が無い。
- 件数と分母を記録する。規模が小さく、統計的な差の証明ではない。

## 7. 配布物

評価の間、配布物（`skills/`・CLI・`src/`）は変えない。採用の場合の反映はREADMEの「ownerが決めること」の6。
