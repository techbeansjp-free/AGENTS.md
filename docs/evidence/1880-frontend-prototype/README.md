# 推奨フロントエンド構成の試作と測定（#1880、第1段）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1880](https://github.com/techbeansjp-free/AGENTS.md/issues/1880)の第1段。第0段（[1880-frontend-stack](../1880-frontend-stack/README.md)）の設計を、ownerの決定（2026-11-29：版を固定したnpm packageを`--ignore-scripts`でcontainerに入れてよい、測定中は通信を止める、有料は試行3回・上限10 USDだけ）の範囲で実行した。基準は`main`の`5e4c2869c086897c604e30c8c150195e52137466`。

**結論：未判定。** 採否は本番の比較（未実行。ownerの決定が要る）で決める。この段で分かったのは、出発点の3条件が同じ手順でbuild・測定でき、Tokenの検査が陽性・陰性の試験を通り、手で作った試作のフォームでは、axe-coreの違反がB・Cとも0件、keyboard・focusの10手順がB・Cとも10/10で、Tokenを経ない値（BとCで同じ定義）がB 0件・C 54件（すべてshadcn/uiの部品のsource）だったことである（下の表。手で作った1画面ずつで、採否の根拠にしない）。

## 作ったもの

| path | 内容 |
| --- | --- |
| `fixtures/A`・`B`・`C` | 条件ごとの出発点（`package.json`とlockfile。`node_modules`は含めない）。共通：Next.js 16.4.6・React 19.3.1・TypeScript 5.9.3、serverで`<html data-theme>`を出すテーマ、`lang="ja"` |
| `fixtures/B/tools/` | Tokenの生成と検査（依存なし）：[TOKEN_FORM.md](../1880-frontend-stack/TOKEN_FORM.md)の検査1〜5・7・8とTSXのstyleの直書き（`check-tokens.mjs`）、依存の境界（`check-boundaries.mjs`）、SCSSの直書き（検査6、Stylelintのplugin。局所のCSS変数・Sass変数・`var()`のfallbackも検査し、生成物以外の全`*.scss`が対象）。陽性・陰性の試験16件（hostで13件、Stylelintの3件は導入後） |
| `fixtures/C/tools/` | 同じ定義の直書きの検査（色の名前・緩急の語・文字の太さを含む。classの任意値、Tokenに結び付けていないTailwindの既定のthemeの値、CSS、CSS変数の手書きの定義、TSXのstyle）。試験3件 |
| `prototypes/B`・`C` | 出発点に重ねる、手で作ったフォームの試作（B：React Aria ComponentsとSCSS Modules、C：shadcn/uiの部品5つ） |
| `measure/` | containerでの導入・検査・build・測定（`container.mjs`）、Playwrightとaxe-coreの固定の手順（`measure.mjs`）、要約（`summarize.mjs`） |
| `gen/`・[TRIAL_PLAN.md](TRIAL_PLAN.md) | 有料の試行の計画（固定）、生成の道具（`run-gen.mjs`）、測定の前の整え（`prepare-measure.mjs`）、要約（`summarize.mjs`） |
| `results/` | 測定の要約（`measurements.json`）。試行の後に、試行の要約・台帳・測定値を置く |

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

### 評価記録の規約との関係

生成の試行はshared-harnessを使わない（2026-11-29にmainへ入ったPR #1910のshared-harnessの変更は、この試行に影響しない。ownerが承認した目印fileとtoken file（[Issueのcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1880#issuecomment-7253257880)）は、この試行では使わない。認証はHostの既存の認証）。`measure/`（画面の測定）と`gen/`（生成）は、[shared-harness](../shared-harness/README.md)の範囲（Skillの読取り・適用の測定。目印fileにownerの承認が要る）の外であり、その写しではない。#1804の生成も別の小さな道具だった。#1880の本番もこの1組だけを使い、Issueごとに写さない。生の記録（container.mjsの出力、生成の`stream.jsonl`と生成したsource）はcommitしない。

## 安全の条件（ownerの決定の実施）

- 依存の導入は`npm ci --ignore-scripts`（lockfileの作成は`npm install --ignore-scripts`）。imageは既存の`asc-1807-tools:1`（Ubuntu 24.04、Node 22.12.0、Playwrightのbrowserを含む。browserを新たに取得していない）。
- containerへはprojectと測定のfileだけを`docker cp`で入れた。hostのHOME・秘密・環境変数は渡していない。
- 導入の後に`docker network disconnect`で網から外し、registryへの`fetch`が失敗することを確かめてから、検査・build・測定を行った（全runで`networkOffDuringBuildAndMeasure: true`）。
- 取得先：lockfileの`resolved`はすべて`registry.npmjs.org`。条件Cの`shadcn init`・`add`だけが`ui.shadcn.com`のregistryを読んだ。通信先の制限は、実行したcommandとlockfileの照合によるもので、網の層で許可リストを強制したものではない。
- imageはx86_64で、Apple siliconのhostでは模倣で動く。image IDは測定の記録に残す（`sha256:03213dc6d4b2…`）。

## モデルを呼ばない測定

`sh measure/run-all.sh <out>`。各runは新しいcontainerで、導入から測定まで1回ずつ順に行った（2026-11-29、2回目の独立レビューの是正の後の版）。性能はCPUを4倍遅くし5回の中央値。a11yは幅390px・1280pxの初期表示と、空で送信した後、darkの初期表示の5場面。

| run | build | lockfileの件数 | node_modules（MB） | first load JS（gzip、KB） | CSS（gzip、KB） | keyboard・focus | axe（重大・深刻） | Tokenを経ない値 | Tokenの検査・境界・Stylelint | reduceでの最大の動き（ms） | 横scroll（px） | テーマ（SSR） | hydrationの誤り |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 出発点A | 成功 | 60 | 489 | 131.7 | — | — | — | — | — | 0 | 0 | 不成立（CSSが無い） | 0 |
| 出発点B | 成功 | 201 | 578 | 131.7 | 1.2 | — | — | 0 | 0・0・0 | 0 | 0 | 成立 | 0 |
| 出発点C | 成功 | 469 | 655 | 131.7 | 4.1 | — | — | 0 | — | 0 | 0 | 成立 | 0 |
| 試作B | 成功 | 201 | 578 | 218.3 | 2.3 | 10/10 | 0 | 0 | 0・0・0 | 0 | 0 | 成立 | 0 |
| 試作C | 成功 | 469 | 655 | 178.2 | 7.2 | 10/10 | 0 | 54 | — | 0 | 0 | 成立 | 0 |

- keyboard・focusの10手順：Tabで6つの操作要素に届く、全停止点でfocusが見える（Tabを押す直前と直後の全頁の画像で、focusを受けた要素の周り8pxの画素が違う）、種別をkeyboardで選ぶ（操作の前後で表示が選択肢へ変わる）、空の送信で最初の誤りの項目（氏名）へfocus、必須の4項目の誤りの状態と、送信の後に新しく結び付いた誤りの文、件数を含む通知が新しく出る、メールアドレスのblur時の検証（新しく結び付いた誤りの文）、server error（`taken@example.com`）の表示と通知、server errorでメールアドレスへfocus、完了の通知。
- Tokenを経ない値は、検査ごとに別に実行して数えた（`measure/container.mjs`の`countViolations`。Stylelintは`--ignore-disables`で注釈で消した違反も数え、注釈の数を別に記録する）。定義はBとCで揃えた：色・長さ・時間・緩急・文字の太さ・z-indexの直の値で、Tokenを経ないもの（局所のCSS変数・Sass変数・`@theme`・`:root`の中の宣言も含む。除くのは出発点の生成物のdirectoryだけ）。Cでは、classの任意値に加え、Tokenに結び付けていないTailwindの既定のthemeの値（色のpalette、影、ringの太さ、`text-xs`、`font-medium`、`duration-100`、`z-50`、Tokenの段にない余白・寸法の`h-9`・`px-2.5`等）を数える。Cの出発点は、Tailwindの`--spacing`・`text-sm`〜`xl`・`font-normal`・`bold`・既定のtransitionをTokenへ結び付けてある。試作Cの54件（任意値5、既定のthemeの値49）はすべて`src/components/ui/`（shadcn/uiの部品のsource）にあり、手で書いた画面には無い。Cの`check`・`test`の失敗はこの54件による（`test`の陽性の試験は出発点の0件を前提にしている）。
- focusの判定の対照：outline・box-shadowを全部消した頁で同じ手順を行うと、試作Bでは36停止点のうち見えるのは日付の欄（年・月・日。欄の背景が変わる）の13だけだった。試作Cでは36すべてが見えると出た。shadcn/uiの部品はfocus時に枠の色も変える（`focus-visible:border-ring`）ためで、判定の誤りではない。
- focusの描画：試作Cの「希望日」（shadcn/uiの`Input`に`type="date"`）は、計算後のstyleでは変化が無く（`focusStyleUnchanged`）、要素が`:focus-visible`にも当たらなかった。画素では違いがあり（Chromiumが日付の欄に付ける強調）、見えると数えた。shadcn/uiの`focus-visible:`の枠は出ていない。
- `aria-invalid`：試作Bの「お問い合わせ種別」（React Aria ComponentsのSelectのtrigger、button）は`aria-invalid`を出さない（4項目中3項目）。ARIA 1.2でbuttonのroleは`aria-invalid`を使えないため、buttonのroleの項目は誤りの文の結び付けだけで数えた。CのRadixのtriggerはcomboboxのroleで、`aria-invalid`を求めた（4項目中4項目）。基準が構成で非対称になることを限界とする。
- reduced motion：B・CともMotion Token（`--sys-motion-duration-short`）が`0s`に切り替わり、`reduce`での最大の動きは0msだった。最初の出発点CはTailwindの既定のtransitionの時間をTokenへ結び付けておらず、`reduce`でも150msが残った（出発点の作り方の欠けで、Tailwindの性質ではない。直した）。
- 試作B（React Aria Components）は、試作C（Radix）よりfirst load JSが40.1KB（gzip）大きかった。手で作った1画面の比較であり、生成物の比較ではない。
- 時間（導入・build・LCP）は表に入れていない。hostの負荷が高く（load average 38〜57）、同じ出発点の導入が16〜63秒、buildが7〜26秒と大きく変わったため。値は`results/measurements.json`にある。

### 測定の基準を直した経緯

- 最初の版の基準では、`aria-invalid`を必須の4項目すべてに求め、Bが9/10だった。上の理由で、buttonのroleの項目は誤りの文の結び付けだけで数えるよう直した。
- focusの描画は、最初の版（focus中にoutlineかbox-shadowがあれば可）がshadcn/uiの常に付く影（`shadow-xs`）を描画と数えた。次の版（計算後のstyleの比較）はChromiumの日付の欄の強調を見落とした。独立レビュー（M5）を受けて画素の比較にし、再レビュー（M-6）を受けて比べる相手を「Tabを押す直前」にした（focusを外した後に出る検証の表示を描画と数えないため）。
- 独立レビュー（M3・M5・M6）を受けて、誤りの文・通知・種別の選択を操作の前後の差で判定し、違反を検査ごとに数え、直書きの定義をB・Cで揃えた。
- これらの直しは有料の試行の固定より前で、試行には直した基準を使う。直す前の生の結果は、hostの再起動で一部を失った。

### 既知の限界（Tokenの検査）

現在のTokenでは発症しないが、`tokens.mjs`は次を扱わない：`hex`があるときの`alpha`、`typography`・`shadow`の配列、`$value`の中を指すJSON Pointer、modifierの組合せ（darkとreducedを同時に選ぶ場合）の検査、contextでの`$type`の変更の検出。`exceptions.json`は値と性質だけを持ち、TOKEN_FORM.mdの「対象のfileとselector」を持たない。

## 有料の試行

計画：[TRIAL_PLAN.md](TRIAL_PLAN.md)。**固定のcommit：`4111c91d8459031d685072270ec9af1c0e509c42`**（独立レビュー4回の後。`TRIAL_PLAN.md`・`gen/`・`fixtures/`・`measure/`はこのcommitのまま実行する）。

**固定の後の変更**：条件C（`4111c91d`で実行、0.367 USD）の後、`--restricted`ではASCのSkillが読み込まれないと分かり、A・Bの隔離を変えた（[TRIAL_PLAN.md](TRIAL_PLAN.md)の「固定の後の変更」）。A・Bは、その変更と2回の独立レビューの是正の後のcommitで実行する（下の表に記録する）。Cはやり直さない。

結果は試行の後に追記する。

## ownerが決めること

試行の後に追記する。
