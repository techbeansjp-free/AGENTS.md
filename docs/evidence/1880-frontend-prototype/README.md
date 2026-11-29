# 推奨フロントエンド構成の試作と測定（#1880、第1段）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1880](https://github.com/techbeansjp-free/AGENTS.md/issues/1880)の第1段。第0段（[1880-frontend-stack](../1880-frontend-stack/README.md)）の設計を、ownerの決定（2026-11-29：版を固定したnpm packageを`--ignore-scripts`でcontainerに入れてよい、測定中は通信を止める、有料は試行3回・上限10 USDだけ）の範囲で実行した。基準は`main`の`5e4c2869c086897c604e30c8c150195e52137466`。

**結論：未判定。** 採否は本番の比較（未実行。ownerの決定が要る）で決める。この段で分かったのは、出発点の3条件が同じ手順でbuild・測定でき、Tokenの検査が陽性・陰性の試験を通り、手で作った試作のフォームでは、axe-coreの違反がB・Cとも0件、keyboard・focusの10手順がB 10/10・C 9/10（Cは日付の入力のfocusの描画）だったことである（下の表。手で作った1画面ずつで、採否の根拠にしない）。

## 作ったもの

| path | 内容 |
| --- | --- |
| `fixtures/A`・`B`・`C` | 条件ごとの出発点（`package.json`とlockfile。`node_modules`は含めない）。共通：Next.js 16.4.6・React 19.3.1・TypeScript 5.9.3、serverで`<html data-theme>`を出すテーマ、`lang="ja"` |
| `fixtures/B/tools/` | Tokenの生成と検査（依存なし）：[TOKEN_FORM.md](../1880-frontend-stack/TOKEN_FORM.md)の検査1〜5・7・8とTSXのstyleの直書き（`check-tokens.mjs`）、依存の境界（`check-boundaries.mjs`）、SCSSの直書き（検査6、Stylelintのplugin）。陽性・陰性の試験14件 |
| `fixtures/C/tools/` | 同じ定義の直書きの検査（classの任意値・CSS・TSXのstyle）。試験3件 |
| `prototypes/B`・`C` | 出発点に重ねる、手で作ったフォームの試作（B：React Aria ComponentsとSCSS Modules、C：shadcn/uiの部品5つ） |
| `measure/` | containerでの導入・検査・build・測定（`container.mjs`）、Playwrightとaxe-coreの固定の手順（`measure.mjs`）、要約（`summarize.mjs`） |
| `gen/`・[TRIAL_PLAN.md](TRIAL_PLAN.md) | 有料の試行の計画（固定）と実行の道具 |
| `results/` | 測定の要約（`measurements.json`）、試行の要約・台帳 |

### 版（exact、lockfile）

| | 主な依存 |
| --- | --- |
| A | next 16.4.6、react・react-dom 19.3.1（他はTypeScriptと型だけ） |
| B | Aに加え react-aria-components 1.22.1、sass 1.108.2、stylelint 17.16.0、postcss-scss 4.0.9 |
| C | Aに加え tailwindcss・@tailwindcss/postcss 4.3.5、shadcn 4.22.2（`init -b radix -p vega`）、radix-ui 1.8.1（@radix-ui/react-select 2.4.1）、class-variance-authority 0.7.1、cn 0.5.2、lucide-react 1.73.0、tw-animate-css 1.4.0 |
| 測定 | playwright 1.49.1（imageのchromium-1148と同じ版）、@axe-core/playwright 4.13.0（axe-core 4.13.x） |

版は、公開から2週間以上たった最新を選んだ（Next.js・Reactを除く主要の依存。shadcnの`init`が`^`で書いた版もexactへ直した）。

### 第0段の設計から変えた点

- 画面の置き場：Next.jsは`app/`を`src/app/`か直下に要るため、`src/frontend/app/`ではなく`src/app/`とした。部品・機能・Tokenは`src/frontend/`。
- 条件C：`shadcn init`は`next/font/google`（Inter）を足すが、buildで通信が要り日本語の字形も持たないため外し、Tokenの文字の指定を使った。`.dark`のclassは、他の条件と同じ`<html data-theme>`へ置き換えた。shadcnの`init`は`shadcn`自体を実行時の依存に足す（`shadcn/tailwind.css`のため）。そのためCのlockfileは469件で、Bの201件の約2.3倍になる。
- 測定の基準の1つ：`aria-invalid`はbuttonのroleでは使えない（ARIA 1.2）。React Aria ComponentsのSelectのtriggerはbutton（`aria-haspopup="listbox"`）で`aria-invalid`を出さず、`aria-invalid`を渡しても出力されなかった。最初の版の基準（必須の4項目すべてに`aria-invalid`）ではBが9/10だった。buttonのroleの項目は誤りの文の結び付けだけで数えるよう基準を直し、両方の試作を測り直した（直す前の結果：B 9/10、C 10/10）。focusの描画の判定も、最初の版（focus中にoutlineかbox-shadowがあれば可）がshadcn/uiの常に付く影（`shadow-xs`）を描画と数えたため、focus中と外した後の比較に直した。これらの直しは有料の試行の固定より前で、試行には直した基準を使う。表は直した版での測り直し（2026-11-29、hostの再起動で途中の生の結果を失ったため全runを再実行）である。

## 安全の条件（ownerの決定の実施）

- 依存の導入は`npm ci --ignore-scripts`（lockfileの作成は`npm install --ignore-scripts`）。imageは既存の`asc-1807-tools:1`（Ubuntu 24.04、Node 22.12.0、Playwrightのbrowserを含む。browserを新たに取得していない）。
- containerへはprojectと測定のfileだけを`docker cp`で入れた。hostのHOME・秘密・環境変数は渡していない。
- 導入の後に`docker network disconnect`で網から外し、registryへの`fetch`が失敗することを確かめてから、検査・build・測定を行った（全runで`networkOffDuringBuildAndMeasure: true`）。
- 取得先：lockfileの`resolved`はすべて`registry.npmjs.org`。条件Cの`shadcn init`・`add`だけが`ui.shadcn.com`のregistryを読んだ。通信先の制限は、実行したcommandとlockfileの照合によるもので、網の層で許可リストを強制したものではない。
- imageはx86_64で、Apple siliconのhostでは模倣で動く。時間の値は条件の間の比較にだけ使う。

## モデルを呼ばない測定

`sh measure/run-all.sh <out>`。各runは新しいcontainerで、導入から測定まで1回ずつ順に行った（2026-11-29）。性能はCPUを4倍遅くし5回の中央値。a11yは幅390px・1280pxの初期表示と、空で送信した後、darkの初期表示の5場面。

| run | build | 導入（秒） | build（秒） | lockfileの件数 | node_modules（MB） | first load JS（gzip、KB） | CSS（gzip、KB） | LCP（ms） | keyboard・focus | axe（重大・深刻） | 直書き等の違反 | reduceでの最大の動き（ms） | 横scroll（px） | テーマ（SSR） | hydrationの誤り |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 出発点A | 成功 | 35.6 | 6.8 | 60 | 489 | 131.7 | — | 149 | — | — | — | 0 | 0 | 不成立（CSSが無い） | 0 |
| 出発点B | 成功 | 34.8 | 8.4 | 201 | 578 | 131.7 | 1.2 | 127 | — | — | 0 | 0 | 0 | 成立 | 0 |
| 出発点C | 成功 | 45.4 | 6.1 | 469 | 655 | 131.7 | 3.4 | 100 | — | — | 0 | 0 | 0 | 成立 | 0 |
| 試作B | 成功 | 35.2 | 8.6 | 201 | 578 | 218.3 | 2.3 | 221 | 10/10 | 0 | 0 | 0 | 0 | 成立 | 0 |
| 試作C | 成功 | 43.0 | 9.0 | 469 | 655 | 178.2 | 7.1 | 243 | 9/10 | 0 | 5 | 150 | 0 | 成立 | 0 |

- keyboard・focusの10手順：Tabで6つの操作要素に届く、全停止点でfocusの描画（focus中とpointerでfocusを外した後で、要素と近くの装飾のoutline・box-shadow・枠の色が違うこと。常に付いている影をfocusの描画と数えない）、種別を矢印とEnterで選ぶ、空の送信で最初の誤りの項目（氏名）へfocus、必須の4項目の誤りの状態と誤りの文の結び付け、誤りの件数の通知、メールアドレスのblur時の検証、server error（`taken@example.com`）の表示と通知、server errorでメールアドレスへfocus、完了の通知。
- 試作Cの10手順のうち落ちた1つはfocusの描画で、「希望日」（shadcn/uiの`Input`に`type="date"`）だった。Chromium（chromium-1148）では、Tabで日付の入力の中の欄にfocusがあるとき、要素が`:focus-visible`に当たらず（測定で`focusVisibleSelectorNotMatched`）、`focus-visible:`の描画が出なかった。Bの「希望日」はReact Aria ComponentsのDateField（欄ごとの要素）で、描画が出た。
- 導入の時間は取得の通信を含み、実行ごとに大きく変わった（同じ試作Bで21〜85秒）。比較に使えるのはlockfileの件数と`node_modules`の大きさで、導入の時間は参考にとどめる。
- 試作Bの`check`（Token・境界・Stylelint）と`test`（14件）は成功した。試作Cの`check`は5件の違反で失敗した。すべてshadcn/uiの部品のsourceの任意値（`rounded-[min(var(--radius-md),8px)]`等4件、`rounded-[4px]`1件）で、手で書いた画面には無い。Cの`test`の失敗は、出発点を前提にした陽性の試験（違反0件）が、この5件で落ちたものである。
- reduced motion：B・CともMotion Token（`--sys-motion-duration-short`）は`0s`に切り替わった。CではTailwindの`transition-*`のutilityの既定の時間（150ms）がTokenを経ないため、`reduce`でも150msの動きが残った。
- 試作B（React Aria Components）は、試作C（Radix）よりfirst load JSが40.1KB（gzip）大きかった。手で作った1画面の比較であり、生成物の比較ではない。

## ownerが決めること

試行の後に追記する。
