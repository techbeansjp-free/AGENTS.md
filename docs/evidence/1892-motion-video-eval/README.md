# 動画の表現の比較評価：段0〜1（#1892）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Phase 0（[1892-motion-video-expression](../1892-motion-video-expression/README.md)）の評価計画を固定し、条件K（動画のreferenceと入口の1文を足した候補版）とB（現行のリリース版v0.5.163）で、段0（隔離のprobe）と段1（生成30試行と層1）を行った記録。

| file | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 固定のための差分と、固定の後の計画の変更 |
| [config/](config/) | 共通の測定の仕組みの設定（[decision-criteria.md](config/decision-criteria.md)が判定の規則、[layer1.json](config/layer1.json)が層1の設定）と公開する結果（`results/`） |
| [candidate/](candidate/) | 条件Kの差分（`video.md`・`entry.txt`） |
| [review/](review/) | 計画の独立レビュー3回と是正 |

## ownerの決定（2026-11-30）

進行役を通じて、次の2つを受け取った（原文の所在はIssue #1892には無い。進行役の伝達による）。

1. ownerの盲検比較の答えは個人の判断で、結論に使わない。ownerの盲検比較の頁は作らず、ownerに判断を求めない。層3が行われない場合は、効果の側を「未判定（層3が未実施）」とし、害・層1・費用は事実として報告し、ownerが指定する層3の判定の手順が無い限り段2を推奨しない。
2. その後の更新（原文）：「最終的にはfable codex と協議して決めればいいと思っている。私の意見は別にどうでもいい。」層3をFableとCodexの協議に替える（[EVAL_PLAN.md](EVAL_PLAN.md)の「計画の変更」2。判定の前に記録した）。

ownerの盲検比較の頁は作っていない（公開したartifactは無い）。

## 結論（段1、2026-11-30）

**段1の規則（固定の規則1・1b・5・6）では不採用にならず、「層3へ進める」に当たった。層3（FableとCodexの協議）は、このsessionの権限の確認がFableの呼出しを拒んだため行っていない。効果の側（規則2・3）は未判定（層3が未実施）。** 配布物は変えていない。

| 規則 | 結果 | 根拠（事実） |
| --- | --- | --- |
| 1 非劣化（ケースごとにKの不合格の試行がBより2以上多ければ不採用） | 当たらない | v1 K1・B0、v2 K3・B2、v3 K0・B1、v4 K0・B0、v5 K0・B0（[config/results/verdict.json](config/results/verdict.json)） |
| 1b 重い項目（KがBより多ければ不採用） | 当たらない | 点滅・外部への要求・v3の事実の保持・v5の誤発火とも K0・B0 |
| 5 読込み（Kのv1〜v4で8/12以上） | 満たす | 12/12（`judge.json`の`referenceReads` video.md 12）。v5（動画でない依頼）のKは0/3で読まなかった |
| 6 費用（段0〜1で25 USD以内） | 満たす | 9.58 USD |
| 1a 模写・2 効果・3 害（層3） | 未判定（層3が未実施） | 下の「層3」 |
| 4 層2 | 該当なし | 段2を行っていない |

### 層1の不合格の内訳（事実）

| 試行 | 不合格の項目 | 内容 |
| --- | --- | --- |
| K-v1-2 | `readable` | 「くわしくは市のホームページで」の連続の表示が3.4秒（下限3.5秒） |
| K-v2-1 | `sync`・`reproducible` | 強調3.0秒の近くの変化の始まりが3.067秒（2 frame遅い）。2回目の描画がframe 313で違う |
| K-v2-2 | `sync`・`reproducible` | 強調の1つで1 frameを超えるずれ。2回目の描画が違う |
| K-v2-3 | `sync` | 強調の1つで1 frameを超えるずれ |
| B-v2-1 | `sync` | 強調6.0秒の近くの最も近い出来事が6.133秒（4 frame遅い） |
| B-v2-2 | `textMatch`・`readable` | 「重さは180グラム」がDOMの文字として見つからない |
| B-v3-2 | `textSafe` | 見出し「2026年度 四半期売上」が止まって見える間、title safe（端から5%）の外（上端47 px） |

v2（音の拍への同期）は両条件とも難しく（`sync`の合格はK 0/3・B 2/3）、v3・v4・v5は両条件ともほぼすべて合格した。`facts`（値の比例・行き過ぎ無し）はK・Bとも3/3合格、`canon`（ブランドの規約）もK・Bとも3/3合格。

### 道具の限界による注記（推測を含む）

- `reproducible`：K-v2-1のページ（`renderAt`が時刻だけの関数で、乱数・時計・animationを使わない）を、判定に使った手順と同じ手順で2回描いても、frame 223・224が違った（モデルなし、container）。Chromiumの描画が、このページでは決定的でない可能性がある（推測）。K-v2-1・K-v2-2の`reproducible`の不合格は、生成物の欠陥と道具の非決定性を区別できない。ただし`reproducible`を除いても、v2のKは`sync`で3件不合格で、規則1の結果（K3・B2、差1）は変わらない。
- `sync`：K-v2-1は「2.5〜3.0秒で傘をたたみ、3.0秒に到達する」と書いているが、3.0秒で別の要素のfadeが始まり、変化が途切れないので「到達」の出来事が検出されず、始まり（3.067秒）が最も近い出来事になった。動きを拍に合わせる設計を、映像の変化の山・始まり・到達だけで判定する限界（[config/decision-criteria.md](config/decision-criteria.md)の限界）である。

### 読込みと適用（規則5の報告）

- Kはv1〜v4の12試行すべてで`video.md`を読んだ（Read）。入口の1文は、正例・害・正本の3種の依頼すべてに届いた（#1876のm05のような未達は無かった）。v5ではKの3試行とも読まなかった。
- 適用（referenceの「意図の1文」「技法と理由」を成果物か回答に残したか）：K・Bとも、書いたfileにも最終の回答にも「意図」「技法」の記述は無かった（0/12・0/12、文字列の検索）。場面の表（`spec.json`の`scenes`）は依頼の文が両条件に求めたもので、両条件とも全試行にある。**referenceは読まれたが、作る前に決める手順（意図の1文・技法の理由）が成果物に残った証拠は無い（事実）。**
- 試行の道具`asc-video-frames`：K・Bとも12/12の試行が使い、成功した（`runs.json`の`report.commands.frames`）。

## 層3（FableとCodexの協議）

- 準備は済んでいる：36組（v1〜v4、各9組）、各動画のframeの一覧（12枚、6枚ずつ2枚、時刻つき）、組の対応表のsha256を判定の前にcommitした（[config/results/layer3-commitment.json](config/results/layer3-commitment.json)：key `cf89322d…bd`、pairs `6917c540…486`、種18920）。道具は`shared-harness/video-pair-judge.mjs`（試験つき）で、Codexとhaikuの試しの呼出し（画像2枚）は通った。
- **Fableの呼出しは、このsession（Claude Codeのauto mode）の権限の確認が「Unsanctioned Communication」として拒んだ。** ownerのFableの指名は進行役の伝達で受け取ったもので、このsessionでは利用者の明示として扱われなかった。拒否を回避する手段はとっていない。Codexだけで行うのは指定された手順（Fableとの協議）ではないので、行っていない。
- 再開の手順：利用者がこのsession（または新しいsession）でFableの利用を明示して許可すれば、`video-pair-judge.mjs judge`（Fable・Codex、各2回、2回目は左右の入替え）→`deliberate`→`decide`→集計で、規則2・3を当てはめられる。Fableの費用の見込みは、36組×2回＋協議で約80〜110回、1回0.1 USD前後として8〜11 USD（段0〜1の残り約14 USDの内）。

## 段2について（推奨）

**段2（層2の校正）は推奨しない。** 理由：(1) 層3がまだ行われておらず、段2の層2（害の警報）は層3の「確かめられた害」と組み合わせて使う規則で、層3が無いと結論を変えない。(2) 段1で害の側の兆候（規則1b、v3の事実、v4の規約）はK・Bとも0件で、層2で探す害の候補が層1に現れていない。(3) Kの効果の主な仮説（作る前に意図・技法を決める）は、成果物に適用の証拠が無かった。先に層3（FableとCodex）を行い、効果の側が「効果を示せず」なら段2を行わずに終える、効果が示されたら段2で害の側を確かめる、という順を推奨する。

## 測ったこと（事実）

- 条件：K（候補版。v0.5.163のsource `fe4075a7`＋`skills/asc/references/video.md` 3,064 byte＋`skills/asc/SKILL.md`の入口の段落187 byte。SKILL.mdは34,566→34,753 byte）とB（GitHub Release v0.5.163、tarball sha256 `4c12c639…fb1b`）。Kのtarball sha256 `0e93f415…ba2ba`（[config/release.json](config/release.json)）。
- 環境：Claude Code 2.1.323、`claude-sonnet-5-5`、水準X（Bashは`confined`のsandboxの中、試行の前に作ったworktreeで起動）、試行の道具`asc-video-frames`（両条件に同じ）。固定は`8ddbddbb`（[config/results/fixation.json](config/results/fixation.json)、台帳id `300c6856…`、38 file）。
- 段0：隔離のprobeをK・B各1回、2回とも合格（[config/results/probes/](config/results/probes/)）。目印fileは作って消し、目印のために作られた空の`.agent-skill-chain/local/`も消した。token fileは中身を表示せず、envへ渡しただけ。
- 段1：30試行（v1〜v5×K・B×3回）。失敗0・置き換え0・未完了0（[config/results/judge.json](config/results/judge.json)の`completion`）。停止の条件1（Kの最初の3試行の読込み：3/3）、2（最初の繰返しの後の見込み10.39 USD ≤ 24）、3（Kのv1・v2の最初の4試行の読込み：4/4）、8（最初のK・Bの試行の`asc-video-frames`：K 5回中3回成功、B 3回中1回成功で、すべて失敗ではない）に当たらなかった。利用上限の通知は無かった。
- 層1：判定に使う実行は、生成の後に、直した道具（[EVAL_PLAN.md](EVAL_PLAN.md)の「計画の変更」1）で全30試行に1回だけ行った（2026-11-30 02:22〜04:20 UTC、2つの実行に分けて同じ道具とimage。結果は[config/results/layer1.json](config/results/layer1.json)、道具のsha256は同じfileの`tools`：`video-render.mjs` `46b6059f…d38a`・`video-check.mjs` `cc1d3607…1487`・`video-layer1.mjs` `ff7e7bd3…9b2`）。道具の故障・時間切れは0件。直した道具で校正34件をかけ直し、すべて期待どおり（[config/results/calibration-final.json](config/results/calibration-final.json)）。固定の時の校正は[config/results/calibration.json](config/results/calibration.json)。`config/layer1.json`の`tools`は固定の時の値のままで、実行は`--allow-unfixed`で行った（固定のfileを変えると共通の仕組みが拒否するため）。
- 試しの実行（判定に使っていない）：生成と並行して3回試し、道具の欠陥（時間の上限、screenshotの上限、再現性の確認の手順）を見つけて直した。試しの結果は手元に残し、判定に使っていない。

## 費用・トークン・時間

| 項目 | 値 |
| --- | --- |
| 生成（Hostの計算値、台帳の精算） | **9.5844 USD**（probe 2回 0.4900、K 15試行 4.9156、B 15試行 4.1789）。上限25 USD・停止の線24 USDの内。動画の1試行の中央値 K 0.39・B 0.28 USD、最大 K 0.66・B 0.59 |
| 生成のtoken（`runs.json`） | 入力（cache込み）K 5,144,423・B 5,149,043、出力 K 75,809・B 97,548 |
| 生成の時間 | modelの実時間の合計 K 30分・B 38分。30試行の実行は約2時間10分（順に1件ずつ。共通の仕組みの台帳のlockが試行の間に並列を許さない） |
| 層1（判定に使う実行） | 約2時間（4 container）。1試行の中央値 K 11.5分・B 17.6分（1 frameの中央値 K 621 ms・B 752 ms、共用のhostで他の測定と並行）。試しの実行に約3時間 |
| 計画の独立レビュー3回（opus、Hostの計算値） | 2.10・1.93・2.32 USD（計6.35 USD、subscriptionの内、評価の上限の外） |
| 層1の道具の作成（サブエージェント） | 約21万token、32分 |
| 層3 | 未実施（Fableの呼出しが拒否された）。Codexとhaikuの試しの呼出しは各1回（haiku 0.0011 USD） |

## 限界

- 各ケース3試行で、規則1の幅1は大きな差しか見つけない（Phase 0の9.1節）。
- `reproducible`と`sync`の限界は上のとおり。`readable`の背景の推定、`canon`の長さの測り方、文字の大きさの倍率の限界は[config/decision-criteria.md](config/decision-criteria.md)の限界に書いた。
- 試行は音を聞けない。v2の同期は、時刻の表と映像の変化だけで見た。
- 試行の道具（macOSのChromium）と層1の描画（Linuxのcontainer）は別の描画で、字形が違いうる。
- 計画のレビューは3回まで（進行役の指示）で、r3の是正（Medium 4件）は4回目の計画のレビューを行わずに固定した。固定の後の計画の変更（層1の道具の直し3回、層3の評価者の変更）も、この結果の独立レビューで確かめる。

## 生の記録

生成の試行（`/var/tmp/r1892r`）、台帳（`/private/var/tmp/asc-eval-1892/ledger/ledger-1892.jsonl`、公開した`results/ledger.jsonl`と同じ）、fixture、層1の出力（`/private/var/tmp/r1892/l1/`、試しの実行は`pilot/`）、層3の準備（`/private/var/tmp/r1892/l3/`：対応表・組・frameの一覧）は手元にあり、commitしていない（`evaluation-record`の規則）。試行の道具（`/usr/local/share/asc-eval-1892/`）は測定の後に消した。評価用image `asc-1892-video:1`は手元に残っている（配布しない）。

## ownerが次に行うこと

1. 層3をFableとCodexで行うかを決め、行う場合はFableの利用を明示して許可する（このsessionの権限の確認は、進行役の伝達では許可として扱わなかった）。費用の見込み8〜11 USD（段0〜1の残りの内）。
2. 段2を行うか決める（推奨：層3の結果を見るまで行わない）。
3. 開始の時刻をPhase 0の「2026-12-02 10:00（JST）より前に始めない」から2026-11-30に早めたことは、進行役の指示による（ownerの決定ではない）。利用上限の通知は出なかった。


