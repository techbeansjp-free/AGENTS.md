<!-- evidence-summary: 評価計画であり、評価の結果ではない。#2148の総合受入評価の前に、配布ASCの機能の棚卸し（86件）、条件A/B/C/Dの比較設計・判定・停止条件・事前登録の固定、ownerの決定（2026-12-08）を固定した。独立レビューの是正で積算が約145 USDになり、上限95 USD・拡張規則・10回の閾値の3点がowner確認待ち（[decisions](2148-eval-plan/decisions.md)）。有料の評価の試行は0件 -->
# #2148 総合受入評価の計画

ASCの総合受入評価（Issue #2148）を始める前に、何を・どの条件で・何回・いくらで測り、どう判定して止めるかを固定する記録である。評価の結果はまだ無い。読み手はowner・評価の実施者・結果のレビュー担当である。

## 位置付け

- 対象の版：main `560e32fba33a763039695f8fade9f45518bd8716`（release v0.5.342の`source-commit.txt`と一致【確】）を読んで作った。評価の基準版は、完了集合の後の最初のreleaseである（[decisions.md](decisions.md)の#2）。
- ownerの決定：2026-12-08に10項目を推奨どおりに決めた（[Issue #2148のコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/2148#issuecomment-7492389027)）。
- 独立レビュー：下書きに対して1回（新しいContext、読取りだけ）。指摘をすべて照合し、正しいものを是正した（付録A）。是正後の差分に再レビューを1回行った（付録B）。
- owner確認待ち：予算の上限（積算が約145 USDになり上限95 USDを超えた）、拡張規則の対称化、10回へ足した組の閾値（ownerの決定に無い）の3点。案と影響は[decisions.md](decisions.md)の§2にある。
- 行わなかったこと：有料の評価の試行、benchの改修（別PR）、製品の変更。

## 構成

| file | 内容 |
| --- | --- |
| [inventory.md](inventory.md) | 配布ASCの機能の全数棚卸し（責務・正本・適用条件・分類・既存Evidence・測定方法）、件数、Skillの参照グラフ、評価に影響する懸念 |
| [plan.md](plan.md) | 評価の前提（benchの改修の一覧）、条件A/B/C/D、case・oracle、試行数・判定・停止条件・事前登録の固定、費用と時間の積算 |
| [decisions.md](decisions.md) | ownerの決定10項目、決定の範囲に触れる修正（owner確認待ち）、Agentが決めた事項と戻し方 |

## 主な是正

- benchの改修を評価の前提として一覧にした（Dの辞退フラグ、C1の`light-path.json`なし、Bの指示文、条件の実行順の入れ替え、ASCなしのtrace検査、run全体の予算）。別PRで行う。
- 因果の書き方を直した。D-reviewは「レビュー工程一式の除去」、D-editは「edit-context hook全体の寄与」とし、T3・T4の差の由来は仮説とした。
- 品質の判定の語を「劣後の兆候／区別できない」の2つにした。
- 試行数と費用を積算し直した。新規caseを5回にし、D-trigger・D-resume・D-specとC2を数えた。合計は367試行＋約380呼出し、約145 USD（予備込み）。
- 停止条件を埋めた。累計の予算を主、段の超過を副とし、1試行の上限・子sessionの下限・評価器の事前検証の失敗を加え、測れない試行の2段の扱いを整理した。事前登録の固定手段（merge commitのhashと日付をIssueに記録）を書いた。
- Bを「ASCの要求だけを課した条件」と明記した。
- 棚卸しに漏れていた6行（I01a・C7・K1a・K8・K9・K10）を足し、母体のC1を集計から外した。件数は81から86になった（ownerの決定は変えていない）。

## 付録A 1回目の独立レビューの指摘と対応

対象：下書き3つ（main `560e32fba`を読んで作成）。レビューは`bench/run.mjs`・`src/project-assets.mjs`・`bin/asc-v05.mjs`・`v05/USAGE.md`と照合した。

| 指摘 | 判断 | 対応 |
| --- | --- | --- |
| High 1：benchにDの辞退フラグを渡す口が無い。C1（`light-path.json`なし）も今のbenchでは作れない | 正しい【確：`bench/run.mjs`の`prepareTemplate`】 | plan §0.1に改修の一覧を置き、Dの状態を「要改修」にした |
| High 2：D-reviewの「合格差の由来」は言い過ぎ。D-reviewはレビュー工程一式、D-editはhook全体の除去 | 正しい | plan §2のDの表を「外れるもの」「言えること」の形に直した |
| High 2：D-lightの`enabled:false`は1因子 | 正しい【確：`src/risk-check.mjs`】 | C1ではコードの変更がlightにならないため、D-lightはC2対D-lightで測ると明記した |
| High 3：判定の語が統計的に強すぎる。語を「劣後の兆候／区別できない」に | 正しい | plan §5.2とdecisions #7の語を改めた（閾値は不変） |
| High 3：拡張規則が非対称 | 正しい | 是正は#7の中身を変えるため、案だけをdecisions §2のBに置いた（未適用） |
| Medium 4：試行の合計は262、段5の3回は#6と食い違う、D-trigger等の試行と費用が無い、単価の不揃い、Bの単価は仮定、予算の主副が曖昧 | 正しい | plan §6を積算し直し、単価の根拠を表にした。予算の主副は§5.5に書いた。増分の内訳はdecisions §2のA |
| Medium 5：停止条件の欠落（予算超過時、子sessionの下限、評価器の検証失敗）、測れない試行の二重定義、事前登録の固定手段 | 正しい | plan §5.4・§5.5・§5.7 |
| Medium 6：Bは「ASCの要求だけを課した条件」と明記。Aの指示文の扱いがdecisionsに無い | 正しい | plan §2。Aの指示文はAgentの判断として、decisions §3に戻し方つきで置いた |
| 7：漏れ（レビュー用サブエージェント定義、`--adopt-read-trigger`等、個人の停止の環境変数、権限設定の案内、Git未管理での開始、Host生成物・null mask） | 正しい | inventoryにI01a・K1a・C7・K8・K9・K10を足した |
| 7：`project-launcher.mjs`等の5 moduleはE2の内部か | 一部誤り。E2の内部は`agent-network-preflight.mjs`・`provider-failure.mjs`だけで、他はK1・C1（launcher）、A10・K9（location）、K5（session-rpc）の内部【確：`import`の参照元】 | 行は立てず、各行の正本に書いた |
| 8：C1とC1a〜eの二重計上で必須が過大 | 正しい | C1を母体として集計から外した（必須31は、C1を外しI01aを足した値） |
| 8：I02bはG4と重複の疑い | 採らない。G4は記録、I02bは完了の判断で責務が違う | 別行のまま、同じcaseで両方を判定すると書いた |
| 8：B07は必須寄りか | 採らない。読取りだけの一覧で自ら削除せず、削除を防ぐ保証はC1aが担う | 便利のまま、保護する要求の書き方を直した |
| 9：digestの印は【確：GitHub上の値】に。Open Issueの確認方法。文書だけlightの根拠。下限は片側95% | 正しい | 印と確認方法（2026-12-08の`gh issue list`）を書き、根拠を`riskGate`にした |
| 10（Low）：条件の実行順の入れ替えはbenchの改修。時間の「半日」の根拠が薄い | 正しい | plan §0.1の4、§6.3を1〜2日に直した |
| Low：Node.js 24は端末で未確認 | 既に明記していた | 変更なし |

## 付録B 再レビューの結果

対象：HEAD `52cf3f3a3`（base main `560e32fba`、4 fileの差分）。`host-session claude`（sonnet、読取りのtoolだけに限った起動）で1回行った。Highは無く、Medium 3件・Low 3件だった。1回目の指摘は、下の2件を除いて「直った」と判定された。

| 指摘 | 判断 | 対応 |
| --- | --- | --- |
| Medium 1：10回へ足した組の閾値（3/10）、費用の重なりの拡張条件、「ASCの優位の兆候」の語がownerの決定に無く、案にもAgentの判断にも分けていない | 正しい | 閾値はdecisions §2のC（owner確認待ち、仮置き）へ、拡張条件と語はdecisions §3へ置いた |
| Medium 2：plugin evalと連鎖caseを3回に戻したときの減額（約6 USD）がplugin evalだけの値 | 正しい | 約10 USDに直した |
| Medium 3：拡張の見積りの単位（セルか組か）が曖昧。benchは5回に続きを足せない | 正しい | 比べる組（35）×約2割×10試行に直した（約70試行、19.6 USD）。合計は約145 USDになった。benchの改修の一覧に7を足した |
| Low 4：付録Bが未記入 | 正しい | この節を書いた |
| Low 5：予備15.1と20%の15.2の差 | 明記済み | 変更なし |
| Low 6：【推】の単価を実測で置き換える旨 | 正しい | plan §6.1の冒頭に書いた |

再レビューが確かめていない項目：Open Issueの件数（`gh`を使えない起動のため）、tarballのdigest、既存Evidenceの数値（基準値・#2122・#1967）、台帳とCLI分岐の件数、参照グラフの件数。Medium 1〜3の是正の後に、もう一度のレビューは行っていない（有料の再レビューは1回の指示のため）。
