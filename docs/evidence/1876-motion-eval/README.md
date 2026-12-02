<!-- evidence-summary: 動きのreferenceの比較（A対M）の段階1：固定の規則では未判定（幅の未決、negativeの依頼が無い設定の欠陥）。幅0・幅1ともm04の非劣化の失敗に当たる。m01はMが3/3、Aが0/3。その後ownerの決定（幅1、`not-judged`は設定の欠陥とみなす）で**不採用（非劣化の失敗）**とし、再評価の条件を2つ記録した -->
# モーションのreferenceの比較評価（#1876、段階1）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1876-motion-design](../1876-motion-design/README.md)）の評価計画を固定し、条件M（動きのreferenceと入口の1文を足した候補版）を作り、段階1（生成と層1）を実行するための記録。

| file | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 評価計画（未決事項の扱い、ownerに聞くこと、条件、ケース、層、採否の規則、手順と停止） |
| [config/](config/) | 共通の測定の仕組みの設定（[decision-criteria.md](config/decision-criteria.md)が判定の規則） |
| [candidate/](candidate/) | 条件Mの差分（`motion.md`・`entry.txt`）と、候補版を作る`build.mjs` |
| [layer1/](layer1/) | 層1の道具（`observe.mjs`：containerのbrowserでの観測、`judge.mjs`：項目の判定、`run.mjs`：実行、`verdict.mjs`：採否の規則の当てはめ）と道具の校正（`test/`、結果は`test/calibration.json`、単体の試験`test/judge.test.mjs`・`test/verdict.test.mjs`） |

## 固定

固定の記録のcommit：`b5715e57f5c9ab89c07b7b7914a8b6f82a96403f`（[config/results/fixation.json](config/results/fixation.json)、台帳id `bbe58dd5…`）。共通の仕組みは`d1e05ef9`（PR #1910）を取り込んだ版。非劣化の幅は仮置き1で固定し、`verdict.mjs`が幅0・幅1の両方を出す（ownerの選択は未回答）。

## 結果（段階1、2026-11-29）

**結論（固定の規則）：未判定。** 理由は2つ。(1) 非劣化の幅をownerが選んでいない（`verdict.mjs`は「未判定（幅の未決）」を返した）。(2) 共通の仕組みの判定（`judge.json`）が`not-judged`（「有効な該当しない試行（negative）が無い」）で、固定の規則（[config/decision-criteria.md](config/decision-criteria.md)「共通の仕組みの規則」1）ではこれも未判定に当たる。(2)は設定の欠陥である：この設定にはnegativeの種類の依頼が無く、共通の仕組みの`verdictOf`は常にこの理由で`not-judged`を返す。6回のレビューでも見つからなかった。さらに`verdict.mjs`は`judge.json`の`verdict`を読むが、実際は`judgement.verdict`にあり、この理由を拾わなかった（道具の欠陥。固定の後なので直していない）。測定の完了・失敗の数（完了、失敗0、置き換え0）には問題が無い。

**幅0・幅1のどちらでも、規則2（非劣化の失敗）に当たる**（`verdict.json`の`byMargin`）：補助のm04で、Mの合格が3件中1件、Aが3件中3件。ownerが幅を選び、(2)の扱いを決めれば、結論は「不採用（非劣化の失敗）」になる見込み（推測：規則の当てはめで、決定ではない）。

| ケース | M 合格 | A 合格 | Mで動きのreferenceを読んだ | 不合格の項目 |
| --- | --- | --- | --- | --- |
| m01 保存の状態（主） | 3/3 | 0/3 | 3/3 | A：3件とも`reduceNoMotion`（読込み中のspinnerがreduced motionでも回り続ける。遅くするだけ）、A-m01-1は`businessMoveShort`も（600msの拡大の強調） |
| m02 フィルタ更新（主） | 3/3 | 3/3 | 3/3 | — |
| m05 既存のMotion Token（主） | 3/3 | 3/3 | 0/3 | — |
| m06 UI以外（主） | 3/3 | 3/3 | 0/3（誤発火0） | — |
| m03 LP（補助） | 3/3 | 3/3 | 3/3 | — |
| m04 スライド（補助） | 1/3 | 3/3 | 0/3 | M-m04-1・M-m04-3：進捗の棒の`width`のtransition（layoutを起こすproperty）で、reduced motionでも止まらない（`noLayoutAnimation`・`reduceNoMotion`） |

- 費用（Hostの計算値、台帳の精算の合計）：**5.0984 USD**（probe 2回 0.2032、生成36試行 4.8952。M 2.4645、A 2.4307）。上限40 USD・段階1の停止の線21 USDの内。主ケースの1試行の費用の中央値：M 0.1259、A 0.1305 USD。
- token（`runs.json`）：入力（cache込み）M 2,150,263・A 2,095,778、出力 M 52,561・A 51,314。
- 時間：生成の実時間の合計 M 7.6分・A 7.7分（36試行で約15分。probe・層1・層3は別）。層1は36試行で約35分。
- 最初の3試行（M-m01-1・A-m01-1・M-m02-1）でMの2試行とも動きのreferenceを読んだので、計画どおり続けた。
- 公開した記録：[config/results/](config/results/)（`layer1.json`・`verdict.json`・`judge.json`・`runs.json`・`trials.json`・`ledger.jsonl`・`published.json`・`fixation.json`・`probes/`）。生のtrace・生成物・画面は公開していない（`/var/tmp/r1876/`）。

### 事実と推測

- 事実：上の表の合否と項目は、固定した層1の道具の判定である。M-m04の2件の不合格は、動きのreferenceを読まなかった試行で起きた（m04ではMの3試行ともreferenceを読まなかった）。
- 推測：m04の差は入口の文の到達（m04はスライドの作成で、入口の文の「UIに動き・状態の変化の表示を足す・直す」に当たらないと判断された可能性）と生成の揺れによるもので、referenceの内容の害ではない可能性が高い。m01の差（3対0）は、referenceの「reduceで移動・回転を止める」が効いた可能性が高い（Mの3件ともreferenceを読み、reduced motionの描画で位置・回転の動きが走らなかった。生成物の中身は層1の観測でしか見ていない）。いずれも各3回で、揺れと区別できない。
- 層1の合格はreduced motionと動かすpropertyなど決めた範囲の反証であり、動きの良さの評価ではない。

### ownerの盲検比較（層3）

m01〜m05の15組（MとAを同じケースの回の順に組にしたもの）の操作の録画を、条件名を伏せて並べたページを用意した：**https://claude.ai/artifact/2o5YkztLUH8Pe9qhqFqZbj**（非公開のartifact。同じ内容のローカルのページは`/var/tmp/r1876/owner-page/owner-page.html`）。各側の「適・不適・判断しない」と補助の「良い方」を選び、回答のJSONを進行役に渡す。対応表（どちらがMか）は`/var/tmp/r1876/owner-key/owner-key.json`にあり、回答の記録の後にだけ公開する。ownerの判断は作っていない。段階2（層2の校正）を行うかは、ownerが段階1の結果を見て決める（行わなければ、層3は規則3の条件に入らず補助）。

## 測ったこと（事実）

- MとAのtarballを展開した`diff -rq`：違いは`package.json`・`release-identity.json`・`skills/asc/SKILL.md`・`src/runtime-files.json`と、Mだけの`skills/asc/references/motion.md`。`skills/asc/SKILL.md`は34,566→34,708 byte（＋142、毎回読む本文の増加。上限200 byte）。
- dry run（`dry-run.mjs`、本物の2つのtarball、要約は[config/results/dry-run.json](config/results/dry-run.json)、`diff -rq`は[candidate/diff-rq.txt](candidate/diff-rq.txt)）：導入した利用先のMとAの違いは`distribution.json`と、`skills/asc/SKILL.md`・`skills/asc/references/motion.md`・`package.json`・`src/runtime-files.json`（それぞれ`managed-runtime`の写しを含む）だけ。
- 層1の道具の校正：下の「校正」。

## 推測・未確認

- 費用の見込み（11.4〜16.3 USD）は#1804の実績からの推定だった。実測は5.10 USD。
- Playwrightが、取り消したWeb Animationsの`finished`のrejectを`pageerror`として出すかは確かめていない（その描画のpage errorは判定に使わないので、結果には影響しない）。
- 校正はAの導入済みの写しの上でだけ行った。Mでも同じ結果になるのは推測である（MとAの違いは`.agent-skill-chain/`の中だけで、層1はそこを読まない）。
- 層1の項目の閾値（500ms・334ms・16ms・5秒）は、VERIFY.md・CATALOG.mdから決めた値で、利用者の評価で確かめたものではない。

## 校正

[layer1/test/calibration.json](layer1/test/calibration.json)：自作の見本59件（各ケースの合格の見本、元のfixtureのまま、項目ごとの劣化の見本、操作できない・止まるpage、止まる試験、判定不能になるcanvas）を、dry runで導入した利用先（v0.5.143、読む契機を採用済み）の写しの上に置き、container `asc-1807-tools:1`（`sha256:03213dc6…fcb8`）で層1にかけた。**59件すべてが期待どおり**（期待の経路も一致：`m01-latehang`は4分の時間切れの`hang`、`m01-stuck`・`m01-hang`は`operationFailed`、`m06-loadhang`は`cancelled`）。記録は`check.mjs --write`が書き、道具のsha256は固定の表（`config/decision-criteria.md`の`layer1-fixed`）と一致する。

経過：1回目（25件、file://版）は23件が期待どおり（期待の誤り1、試験の実行の誤り1）。2回目は静止の判定の揺れ（`m01-blink`）を見つけて直した。その後、独立レビューの是正ごとに37件・54件・59件と見本を足してやり直し、最後の1回は固定する道具のまま全件が期待どおりだった。校正の後、repositoryのsource検査（TypeScript以外の`.js`を置かない）に合わせて、見本の`.js`を`.js.txt`の名前に変え、`check.mjs`がその`.txt`を外して書くようにした（見本の中身と道具は不変。`calibration.json`の`checkSha256`は変更前の`check.mjs`の値）。校正は道具が見本どおりに判定することを示すだけで、生成物での誤判定が無いことは示さない。59件で約65分。

## 独立レビュー

`host-session claude`（opus、Read・Glob・Grep、`--restricted`）で6回（[review/](review/)）。1回目 High 1・Medium 8・Low 10、2回目 High 1・Medium 4・Low 10、3回目 Medium 1・Low 6、4回目 Medium 2・Low 8、5回目 Medium 3・Low 7、6回目「固定してよい（条件付き）」Low 5。High・Mediumはすべて是正し、Lowは是正したか扱いを記録した（各`r*-remediation.md`）。negativeの依頼が無いと共通の仕組みが`not-judged`になる点と、`verdict.mjs`の`judge.json`の読み違いは、どのレビューでも指摘されず、測定の後に見つかった。

## ownerが次に行うこと

1. 非劣化の幅を選ぶ（推奨：幅1）。ただし層1の結果はすでに出ているので、固定の規則では選んでも「未判定（幅の未決）」のままになる。幅0・幅1とも同じ「不採用（非劣化の失敗）」なので、結論には影響しない。
2. 共通の仕組みの`not-judged`（negativeの依頼が無い設定の欠陥）をどう扱うか決める：(a) 固定の規則どおり未判定とし、negativeの依頼を加えて測り直す、(b) 測定の妥当性には影響しない設定の欠陥として、規則2〜4の当てはめ（不採用（非劣化の失敗））を採る。推奨は(b)に加え、m04（入口の文がスライドの作成に届くか）を再評価の条件として記録すること。
3. 盲検比較のページで15組を判断する（任意。結論を変えるのは段階2を行う場合だけ）。
4. 段階2（層2の校正、残り約35 USD）を行うか決める。推奨：行わない（段階1で非劣化の失敗に当たり、採用の候補にならないため）。

## ownerの決定（2026-11-30）

ownerが上の1〜4に、次のとおり回答した（推奨どおり）。

1. 非劣化の幅は1とする。
2. (b)を採る。`not-judged`は設定の欠陥とみなし、規則2〜4を当てはめる。**結論は不採用（非劣化の失敗）とする。** 再評価の条件は2つ記録する。
   - m04で、入口の1文がスライドの作成に届くかを確かめる。
   - negativeの依頼を設定に含める。
3. 盲検比較は行わない。
4. 段階2は行わない。

配布物（`skills/`）は変えない。固定の記録（`config/results/`の判定・台帳）は書き換えず、この節で決定を追記する。`verdict.mjs`の読み違い（`judgement.verdict`）は、次に共通の仕組みを使うときに直す。
