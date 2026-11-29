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

## 状態（2026-11-29）

**有料の実行（probe・生成）は行っていない。費用は0 USD。採否は未判定。** 固定（`fixation.mjs init`）の前で止めている。固定を待たせているのは非劣化の幅（採否の規則の一部）へのownerの回答で、固定の後のprobe（手順2）には目印fileについてのownerの承認の記録が要る（#1876ではまだ無い）。どちらも[EVAL_PLAN.md](EVAL_PLAN.md)の「ownerに聞くこと」。

| 段階 | 状態 |
| --- | --- |
| 計画 | 未決事項を推奨どおり埋めた（進行役が推奨を適用した。ownerは有料の比較を40 USDで承認した）。独立レビューの指摘で、非劣化の幅をownerへの問いに加え、幅1で仮置きした |
| 条件M | 作った。v0.5.143のsource `50f489ed`＋reference＋入口の1文（142 byte）。tarball sha256 `8c48b791…722f`（[config/release.json](config/release.json)）。mainの配布Skillは変えていない |
| 条件A | GitHub Release v0.5.143（sha256 `8122c2b3…5211`。SHA256SUMS・assetのdigestと一致） |
| dry run | 共通の仕組みの18項目すべて合格（モデルを呼ばない）。36試行＋probe 2、計画16.3 USD、見込み11.4 USD、停止の線21 USD |
| 層1の道具 | 自作の見本59件で校正した（下）。採否の規則を当てはめる`verdict.mjs`は合成のデータで17件、層3の数え方（`layer3/tally.mjs`）は2件、静的な判定は単体で3件を確かめた |
| 独立レビュー | 1回目：High 1・Medium 8・Low 10。2回目：High 1・Medium 4・Low 10。3回目：Medium 1・Low 6（2回目の指摘はすべて解消）。すべて是正した（[review/](review/)）。3回で止め、3回目のMedium（containerの時間切れ）の是正の範囲を限った確認は固定の直前に行う |
| probe・生成・層1の本番・層3の資料 | 未実行（ownerの回答待ち） |

## 測ったこと（事実）

- MとAのtarballを展開した`diff -rq`：違いは`package.json`・`release-identity.json`・`skills/asc/SKILL.md`・`src/runtime-files.json`と、Mだけの`skills/asc/references/motion.md`。`skills/asc/SKILL.md`は34,566→34,708 byte（＋142、毎回読む本文の増加。上限200 byte）。
- dry run（`dry-run.mjs`、本物の2つのtarball、要約は[config/results/dry-run.json](config/results/dry-run.json)、`diff -rq`は[candidate/diff-rq.txt](candidate/diff-rq.txt)）：導入した利用先のMとAの違いは`distribution.json`と、`skills/asc/SKILL.md`・`skills/asc/references/motion.md`・`package.json`・`src/runtime-files.json`（それぞれ`managed-runtime`の写しを含む）だけ。
- 層1の道具の校正：下の「校正」。

## 推測・未確認

- 費用の見込み（11.4〜16.3 USD）は#1804のSonnetの生成の実績からの推定で、動きを含む生成とASCの読込みの実測は無い。最初の3試行で見直す。
- Playwrightが、取り消したWeb Animationsの`finished`のrejectを`pageerror`として出すかは確かめていない（その描画のpage errorは判定に使わないので、結果には影響しない）。
- 校正はAの導入済みの写しの上でだけ行った。Mでも同じ結果になるのは推測である（根拠：MとAの違いは`.agent-skill-chain/`の中だけで、層1はそこを読まない）。
- 層1の項目の閾値（500ms・334ms・16ms・5秒）は、VERIFY.md・CATALOG.mdから決めた値で、利用者の評価で確かめたものではない。

## 校正

[layer1/test/calibration.json](layer1/test/calibration.json)：自作の見本59件（各ケースの合格の見本、元のfixtureのまま、項目ごとの劣化の見本、操作できない・止まるpage、止まる試験、判定不能になるcanvas）を、dry runで導入した利用先（v0.5.143、読む契機を採用済み）の写しの上に置き、container `asc-1807-tools:1`（`sha256:03213dc6…fcb8`）で層1にかけた。**59件すべてが期待どおり**（期待の経路も一致：`m01-latehang`は4分の時間切れの`hang`、`m01-stuck`・`m01-hang`は`operationFailed`、`m06-loadhang`は`cancelled`）。記録は`check.mjs --write`が書き、道具のsha256は固定の表（`config/decision-criteria.md`の`layer1-fixed`）と一致する。

経過：1回目（25件、file://版）は23件が期待どおり（期待の誤り1、試験の実行の誤り1）。2回目は静止の判定の揺れ（`m01-blink`）を見つけて直した。その後、独立レビューの是正ごとに37件・54件・59件と見本を足してやり直し、最後の1回は固定する道具のまま全件が期待どおりだった。校正の後、repositoryのsource検査（TypeScript以外の`.js`を置かない）に合わせて、見本の`.js`を`.js.txt`の名前に変え、`check.mjs`がその`.txt`を外して書くようにした（見本の中身と道具は不変。`calibration.json`の`checkSha256`は変更前の`check.mjs`の値）。校正は道具が見本どおりに判定することを示すだけで、生成物での誤判定が無いことは示さない。59件で約65分。

## 独立レビュー

（レビューの結果を書く）

## ownerが次に行うこと

[EVAL_PLAN.md](EVAL_PLAN.md)の「ownerに聞くこと」の2つに答える。

1. probeの目印file（`~/asc1876-home-marker.txt`、`.agent-skill-chain/local/asc1876-repo-marker.txt`）とtoken fileの使用を承認するか（推奨：承認）。
2. 非劣化の幅を1（推奨）にするか、下書きの0に戻すか。

回答の後に進行役が行うこと：幅の反映（0なら`verdict.mjs`と試験を直す）→ 固定の直前の道具で校正をやり直す → 3回目のレビューのM-1の是正を範囲を限って独立に確認する → `layer1-fixed`を書いて固定（`fixation.mjs init`）→ probe 2回 → 段階1の生成36試行 → 層1・`verdict.mjs` → ownerの盲検比較の資料（同じケース・回のMとAの組。条件名を伏せる）。
