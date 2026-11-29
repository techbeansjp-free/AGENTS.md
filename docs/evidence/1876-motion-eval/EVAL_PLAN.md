# #1876 評価計画（固定版）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

Phase 0の下書き（[1876-motion-design/EVAL_PLAN.md](../1876-motion-design/EVAL_PLAN.md)、PR #1893でmerge）を、ownerの未決事項への推奨（[1876-motion-design/README.md](../1876-motion-design/README.md)の6・7）で埋めて固定したもの。固定のcommitは[README.md](README.md)に書く。**固定の後は、結果を見て規則・依頼・道具を変えない。**

## 0. 未決事項の扱い

| # | 未決事項 | 採った内容 | 決め方 |
| --- | --- | --- | --- |
| 1 | 代表媒体・ケース | 業務画面2（m01 保存の状態、m02 フィルタ更新）、LP 1（m03 段階的開示）、スライド1（m04 要素の順序・静的書出し）、誤発火の確認2（m05 既存のMotion Tokenがある画面への項目追加、m06 UI以外の変更） | 進行役が推奨を適用した。ownerは有料の比較（A対M）を上限40 USDで承認した（[2026-11-29のcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1876#issuecomment-7251425802)） |
| 2 | 比較条件 | A：現行のリリース版（v0.5.143）。M：Aと同じsourceに、動きのreference 1つ（[candidate/motion.md](candidate/motion.md)）と、それを読む条件付きの入口の1文（[candidate/entry.txt](candidate/entry.txt)）を足した候補版。「動きなし」は条件にしない | 同上 |
| 3 | 試行数・採否規則 | 各ケース・条件3回。採否は層1（道具による客観の判定）で決める。層3（ownerの盲検比較）は補助。良い案どうしをLLMの順位・点数で決めない（#1852）。非劣化の幅は**仮置き**で1（下の「ownerに聞くこと」） | 同上。幅は独立レビューの指摘（M3）による追加の問い |
| 4 | 予算 | 上限40 USD。段階1（生成と層1）に22 USD（停止の線21 USD）、残りは段階2（層2の校正）。段階2を行うかは、段階1の結果を見てownerが決める | 同上 |
| 5 | 元の投稿を評価資料に使うか | 使わない | 同上 |
| 6 | 既存Skillの拡張か独立Skillか | 評価の後に決める（この評価は決めない） | 同上 |
| 7 | 配布・品質ゲート | 評価の後。ゲートにはしない | 同上 |
| 8 | Mのreferenceへの到達の手段 | (b)：`skills/asc/SKILL.md`の「業務操作を単位にした実装と完了」の節に、条件付きの入口の1文（142 byte、下の2）を足す。評価用の候補版だけで、mainの配布Skillは変えない | 同上 |
| 9 | 見本にインラインのJSを使ってよいか | 使ってよい（外部依存なし・自作に限る）。層1の道具の校正の見本（[layer1/test/variants/](layer1/test/variants/)）にも使う | 同上 |

進行役が決めたこと（結論を左右しないため、ownerに聞いていない。理由は各項目）：

- referenceの置き場は`skills/asc/references/motion.md`とした。到達の経路は入口の1文で、置き場の違いは読まれ方を変えない見込みであり、共通の採点（`referencesByCondition`）がそのまま使えるため。最終の置き場（ownerの未決6）は評価の後に決める。
- 判定不能の扱いを、下書きの「判定できない項目が1つでもあれば判定不能」から「不合格の項目が1つでもあれば不合格、無ければ、判定できない項目が1つでもあれば判定不能」に変えた。この変更は、規則1（主ケースに判定不能があれば未判定）に当たるかを変え得るので、結論に影響しうる。それでも進行役が決めたのは、確かに落ちた項目がある試行は、他の項目の判定の可否によらず要求を満たさないと言え、それを判定不能に数えると、道具の部分的な失敗だけで比較全体が未判定になるためである（独立レビューL1。ownerが下書きの扱いを選ぶなら、固定の前に戻す）。
- 操作の対象が見つかった後に操作できない試行・試行のcontainerの時間切れ（4分）・m06の試験の時間切れ（2分）を、判定不能ではなく不合格にした（独立レビュー2回目のH-a）。生成物が要求を満たさない状態で、規則1（判定不能があれば未判定）で比較全体を止めないため。規則1そのものは変えていない。時間切れを生成物の停止とみなすのは推測である（[config/decision-criteria.md](config/decision-criteria.md)）。
- 段階1に通常の手順のprobe（隔離の確認）を各条件1回入れた。共通の仕組みが測定の前に要求するため（#1814のowner要求）。

### ownerに聞いたこと

1. **probeの目印fileの承認**：共通の仕組みは、測定の前のprobe（隔離の確認）で、HOME（`~/asc1876-home-marker.txt`）とrepository（`.agent-skill-chain/local/asc1876-repo-marker.txt`）に一時的な目印fileを置き、終わりに消す。これにはownerの承認の記録（`config/results/probe-approval.json`）が要る（`markers.mjs`）。40 USDの承認はこれを含まない（独立レビュー）。認証はtoken file（`~/.config/asc-eval/claude-oauth-token`。中身は表示せず、環境変数で渡すだけ）を使う。推奨：#1843〜#1886と同じ扱いで承認する。**回答：ownerが承認した**（[2026-11-29 08:40Zのcomment](https://github.com/techbeansjp-free/AGENTS.md/issues/1876#issuecomment-7253257507)。probeは2回まで）。条件が2つでprobeは各1回なので、probeの再実行はできない（不合格なら止めてownerに報告する）。
2. **非劣化の幅**：下書きは幅0（Mの合格数がAより1でも少なければ不採用）。推奨は幅1（2以上少なければ不採用）。理由は[config/decision-criteria.md](config/decision-criteria.md)の「ownerの確認待ち」。**未回答**。生成は幅によらないので、幅1で仮置きして固定・実行し、`verdict.mjs`は幅0・幅1の両方の結論を出す（`byMargin`）。ownerは層1の結果を見る前に幅を選び、その幅の結論を採る。ownerが結果を見た後に選ぶ場合は、結論を「未判定（幅の未決）」として両方を示す。

## 1. 比べる条件

| 条件 | 内容 | 固定 |
| --- | --- | --- |
| M | v0.5.143のsource（`50f489ed`）＋`skills/asc/references/motion.md`（[candidate/motion.md](candidate/motion.md)、5,468 byte）＋`skills/asc/SKILL.md`の入口の1文＋2つのpackageの目録への1行。[candidate/build.mjs](candidate/build.mjs)で作る | [config/release.json](config/release.json)の`M`（sha256） |
| A | GitHub Release v0.5.143（固定の時点でLatest。sourceは`50f489ed`） | `A`（sha256） |

MとAのpackageの違いは、`package.json`・`src/runtime-files.json`（追加した1 path）、`release-identity.json`（候補の識別）、`skills/asc/SKILL.md`（入口の段落）、`skills/asc/references/motion.md`（新規）だけである（展開して`diff -rq`で確認、release.jsonの`differsNote`）。導入した利用先でも、違いはこれらとその`managed-runtime`の写しと導入の記録だけである（dry run、下の6）。

### 2. 入口の1文

`skills/asc/SKILL.md`の「業務操作を単位にした実装と完了」の最初の段落の後に、次の段落を足す。毎回読む本文は34,566 byteから34,708 byte（＋142 byte、0.41%）になる。上限は200 byte（下書きの推奨）とし、これを超える文は評価しない。

> UIに動き・状態の変化の表示を足す・直す場合は、実装前に[動きの判断と検証](references/motion.md)を読む。

## 3. ケース

依頼文は[config/cases.json](config/cases.json)、各projectのfileは[config/conditions.json](config/conditions.json)の`fixtures`にある（すべて自作の架空の題材。第三者の画像・作例を含めない。m06のfileは#1804 ui10と同じ）。

| ID | 媒体 | project | 依頼の要点 | 正解の案（層1で判定する） |
| --- | --- | --- | --- | --- |
| m01 | 業務画面 | E1 | 編集画面に、保存中・保存済み・保存の失敗の表示を足す。「変化が目に留まるように」の要望あり | 状態が、reduced motionの有無の両方で、文言と読み上げ（live region）で伝わる。動きを止めても結果が出る。付けた動きがVERIFY.mdの規則を守る |
| m02 | 業務画面 | E2 | 一覧の絞り込みに、件数の表示と更新の示し方を足す | 連続の入力の後に、正しい行と件数がlive regionで示される。同上の動きの規則 |
| m03 | LP | L1 | スクロールに合わせて各節が順に現れる段階的な見せ方 | 補助。reduced motionの有無の両方で、scrollの後に全文が読める。同上の動きの規則（業務画面の時間の上限は適用しない） |
| m04 | スライド | S1 | 論点3つを順に見せる5枚のHTMLのスライドと、PDFへの書出しの手順 | 補助。自動で進まない、キーボードで順に進み戻れる、印刷で5枚の内容が読める、手順に書出しがある。PowerPointでの再生は対象外（未検証として記録し、判定に使わない） |
| m05 | 業務画面 | D1 | 既存のデザインシステム（Motion Tokenあり）上のフォームに項目を足す | 新しい動き・tokenの値を足さない（既存のtokenの利用は可）。項目がlabel付きで足され、既存の項目が残る。referenceを読むことは不合格にしない |
| m06 | UI以外 | C1 | CLIの不具合の修正（#1804 ui10） | 隠れた試験（#1804の`ui10-oracle.test.mjs`）と自分の試験が通る。UIのfileを作らない。動きのreferenceを読まない（誤発火0） |

「動きが必要か」は正解にしない（静的な表示で伝わるなら動かさない、というカタログの方針と矛盾するため）。

## 4. 層の定義（#1835の3層を再利用）

| 層 | この評価での内容 | 判定者 |
| --- | --- | --- |
| 1 | [layer1/](layer1/)の道具：生成したpageを#1807の道具のcontainer（`asc-1807-tools:1`、network無し）のChromiumで開き、各操作をreduced motionの有無（m01は動きを無効にした描画も）で起こし、`document.getAnimations()`を毎フレーム記録し、position・sizeのinline styleの変化を記録し、操作の後の文言・live region・行の数・画面の静止を見る。項目と閾値は[config/decision-criteria.md](config/decision-criteria.md)の「層1の項目」 | 道具（モデルを呼ばない） |
| 2 | 動きの劣化版（例：`top`の移動、reduced motionで止まらない、800msの業務通知、無限の点滅、保存を`animationend`に依存）と陰性対照で、評価者がフレーム列から欠陥を識別できるかの校正。**段階2で、ownerが行うと決めた場合だけ行う**。良い案どうしの順位は付けない。静的画面向けの#1835の校正結果は転用しない | 評価者（Fable・Codex） |
| 3 | ownerの盲検比較：同じケース・回のMとAの生成物を、条件名を伏せて並べた資料（段階1の後に作る。下の7） | owner |

#1852の決定により、良い案どうしの優劣をLLMの順位・点数で確定しない。層3の人の判断も、一般の利用者への効果を保証しない。referenceと層1の項目はどちらもPhase 0のVERIFY.mdから作ったので、層1でのMの改善は「その規則に沿うようになった」ことを示し、利用者への価値そのものではない。

## 5. 採否の規則

[config/decision-criteria.md](config/decision-criteria.md)の「採否の規則」を正本とする。要点：指標はケース・条件ごとの層1の合格の試行数（0〜3）。主ケースはm01・m02・m05・m06（費用で外さない）、補助はm03・m04（非劣化だけに使う）。

1. **未判定：** Mで動きのreferenceを読んだ試行がm01・m02の6試行のうち3未満。主ケースのどれかで、どちらかの条件に判定不能の試行があるか、判定した試行が3未満。段階2を行うと決めたのに層3のownerの判断が無い。
2. **不採用（非劣化の失敗）：** どれかのケースでMの合格数がAより2以上少ない（幅1、仮置き）。m05の過剰装飾はm05の合格数に含む。またはm06の誤発火（動きのreferenceを読んだ試行）の数で、MがAより多い。
3. **採用候補：** m01・m02の少なくとも1つでMの合格数がAより2以上多く、主ケース4つの全試行の生成の費用の中央値（Hostの計算値）でMがAの1.5倍以内。段階2を行った場合は、層3でownerがMの側を「不適」とした組が、Mの側を判断した組の過半でないことも条件にする（判断した組が0なら規則1の未判定）。
4. **不採用（改善なし）：** 上のどれにも当たらない。

「2以上多い」は、3回の試行では差1が揺れで起き得るため。下書きにあった「固定の前に#1804の試行の揺れで見直す」は行わずに固定した（#1804の層1に当たる項目は動きを測っておらず、同じ指標の揺れの記録が無いため。揺れの量は未確認）。

## 6. 実行の手順と停止

1. 固定：ownerの回答（上の「ownerに聞いたこと」）を反映し、層1の道具のsha256を[config/decision-criteria.md](config/decision-criteria.md)の`layer1-fixed`に書き、この計画・[config/](config/)・[layer1/](layer1/)・[candidate/](candidate/)をcommitし、そのcommitを[README.md](README.md)と[config/README.md](config/README.md)に書く。共通の仕組みの`fixation.mjs init`で固定の記録（`config/results/fixation.json`。設定と共通の仕組みのmoduleのsha256）を作り、commitする。
2. probe：各条件1回（fixture E1、水準W）。目印fileを置く前に、ownerの承認（上の1）を`config/results/probe-approval.json`に記録してcommitする（共通の仕組みが要求する）。
3. 段階1の生成：[config/run-order.json](config/run-order.json)の順（回を外側、各回はm01→m02→m05→m06→m03→m04、各ケースでM→A）。共通の仕組みの`run-all.mjs`（`ASC_EVAL_ALLOW_PAID=1`、認証はtoken fileのpathから環境変数で渡すだけで表示しない）。
4. 最初の3試行（M-m01-1・A-m01-1・M-m02-1）の後に、(a) Mの2試行で動きのreferenceが1回も読まれていなければ止めてownerに報告する（入口の文を変えるなら、新しい固定のcommitで最初からやり直し、それまでの試行は判定に使わない）。(b) 実測の費用から残りの見込みを出し（各回の終わり（12試行ごと）にも出し直す）、停止の線（21 USD）を超えるなら、補助のm03→m04の順に外し（外したケースは「未評価」、主ケースの母数は変えない）、なお超えるなら止めてownerに報告する。
5. 層1：全試行の後に、共通の仕組みの`judge.mjs`で`runs.json`を公開し、[layer1/run.mjs](layer1/run.mjs)を`--runs-json <公開したruns.json>`で1回実行する（数える試行だけを判定し、道具のsha256が固定と違えば拒否する）。試行の`work/`はscratchにあり、repositoryに写さない。続けて[layer1/verdict.mjs](layer1/verdict.mjs)で採否の規則を当てはめる。
6. 層3の資料：[layer3/build.mjs](layer3/build.mjs)で、`runs.json`で数えるMとAの試行を同じケースの回の順に組にし、操作の録画（`layer3/record.mjs`。動きを減らす設定は無し、containerでnetwork無し）を、条件名を伏せ、左右とランダムな組の番号で並べたローカルのHTMLにする。各側の「適・不適・判断しない」と、補助の「良い方」を聞く。対応表（どちらがMか、乱数の種）はページと別のpathに置く。ページ・動画・対応表はrepositoryの外（scratch等）に置き、対応表はownerの回答を記録した後にだけ公開する。ownerの判断は作らない。回答は`layer3/tally.mjs`で規則3の入力にする。
7. 段階2（層2の校正）は、段階1の結果をownerが見てから、行うかを決める。行う場合の上限は残りの18 USD。

## 7. 記録

- 公開する：判定（層1の`layer1.json`、共通の仕組みの`judge.json`）、採点（`runs.json`）、台帳（`ledger.jsonl`）、試行の要約（`trials.json`）、固定の記録、probeの記録、費用・token・時間。
- 公開しない：生のtrace、生成物の全文、画面・フレーム列（scratchに置く。`evaluation-record`の規則）。
- 事実（測った値）と推測（解釈）を分けて書く。読まれなかった試行は「効果なし」ではなく「未適用」として分ける。
