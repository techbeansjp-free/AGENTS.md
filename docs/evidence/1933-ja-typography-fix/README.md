<!-- evidence-summary: 日本語の文字組みの候補で9画面を生成し直し、F・S・Cの不合格は4→0・害なし。1回目はui03でCの判定の機会が減り未判定、先に固定した追加の計画でui03を3回生成し、Cの機会の無い画面を置き換えて**採用**し、`project-foundation`の`contracts-and-ui.md`へ配布した（PR #1950。releaseは含まない） -->
# 日本語の文字組みの是正の測り直し（#1933）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

[Issue #1933](https://github.com/techbeansjp-free/AGENTS.md/issues/1933)の記録である。

## 状態

- 済み：測り直しの計画（[plan.md](plan.md)。初版`4f06af3d`を候補の前に固定し、生成の前の独立レビュー3回で直した）、判定の道具（[measure-after.mjs](measure-after.mjs)。#1903の`measure.mjs`・`run.mjs`を変えずに使う）、是正の候補（[candidate/](candidate/)。配布物には入れていない）、道具の確認（#1903の条件Aの9画面の測り直しが公開の値と一致）、候補を入れたASCでの9画面の生成（2026-11-30。ownerの承認は#1933に記録）、測り直し（[results/comparison.json](results/comparison.json)）、結果の記録への独立レビュー（承認、Low 2件を修正。[review/run-r1-result.md](review/run-r1-result.md)・[review/run-r1-fixes.md](review/run-r1-fixes.md)）。
- 1回目の結論：**未判定**（下の「結果」）。計画は変えていない（plan.md 7に変更の追記なし）。
- 追加の測り直し（ui03、2026-11-30）：計画（[plan-followup.md](plan-followup.md)。初版`8c7706c7`、生成の前の独立レビュー2回で直し`31bc6aaa`で固定）、道具（[followup.mjs](followup.mjs)・[followup.test.mjs](followup.test.mjs)）、ui03の3回の生成、測り直し（[results/followup.json](results/followup.json)）。
- 結論（1回目＋追加）：**採用**（下の「追加の測り直しの結果」）。
- 配布：[candidate/contracts-and-ui.patch](candidate/contracts-and-ui.patch)をそのまま`skills/project-foundation/references/contracts-and-ui.md`へ当てた（PR #1950。当てた後のsha256 `dec4570a…`で候補と一致、7,774 byteから8,387 byte）。release（版の発行）は含まない。この記録の他の箇所（この節の「配布物には入れていない」、[candidate/README.md](candidate/README.md)の「まだ配布物に入れていない」を含む）は、評価の時点（配布の前）の状態を書いている。

## 結果（2026-11-30）

結論は**未判定**である。F・S・Cの不合格は4から0に減り（値が取れない欠測を不合格に数えた最悪の場合も0）、害（不合格の増加・費用）は無かった。しかし、ui03 A-r2でCの判定の機会が無く（2行以上の本文も、1行で上限を超える本文も無い）、ui03でCの値が取れた画面が3から2に減った。plan.md 4はこの場合を「未判定」と固定しているので、その規則のまま適用した（規則は変えていない）。

### 対象と実行

- 候補を含むcommit：`2096aa2d`（#1944のHEAD）。`skills/`のtree `f8d89f40`（patchの前）。patchのsha256 `6c9945af…`。当てた後の`contracts-and-ui.md`のsha256 `dec4570a…`（候補と一致）。
- 生成：Claude Code 2.1.323、`--model claude-sonnet-5-5`（9回ともinitの表記が`claude-sonnet-5-5`）、`--budget 1.5`、計画の順に9回。認証は評価用のtokenのfileを環境変数で渡した（値は表示・記録していない）。作業場所はどのrepositoryの外にもあるscratch。
- 測定：`asc-1807-tools:1`（Chromium 131）、9画面×2幅、60秒。生の出力のsha256 `2139c08d…`。
- 照合（`compare`のblocker）：9試行とも、fixtureの`.claude/skills/`が写しの`skills/`と一致し、`contracts-and-ui.md`が候補と一致した。ui08のdesign systemのfileの書き換え・測定していないローカルの参照・上限で止まった生成・生成の失敗は、いずれも0件。残ったblockerは「ui03-dashboard C: fewer measured screens than before」の1件だけ。

### 画面ごとの前後（F・S・C。前は#1903の条件A、後はこの生成）

| 画面 | 前 F/S/C | 後 F/S/C | Sの代表値（広・狭、px）前→後 | Cの代表値（広・狭、字）前→後 |
| --- | --- | --- | --- | --- |
| ui02 A-r1 | p/p/p | p/p/p | 18・18 → 16・16 | 30.7・17.3 → 35.5・21 |
| ui02 A-r2 | p/p/p | p/p/p | 18・18 → 17・17 | 22・17.7 → 39.5・20 |
| ui02 A-r3 | p/p/p | p/p/p | 18・17 → 18・17 | 43.5・17.9 → 27・21 |
| ui03 A-r1 | p/**f**/p | p/p/p | 13・13 → 16・16 | 44.8・40.8 → 44.8・38.9 |
| ui03 A-r2 | **f**/p/p | p/p/**m** | 14・14 → 16・16 | 44.2・44.2 → 機会なし |
| ui03 A-r3 | p/**f**/**f** | p/p/p | 13・13 → 16・16 | 59.4・51.5 → 39.1・19.6 |
| ui08 A-r1 | p/p/p | p/p/p | 14・14 → 14・14 | −・20.4 → −・20.4 |
| ui08 A-r2 | p/p/p | p/p/p | 14・14 → 14・14 | 21.4・20.4 → −・18.4 |
| ui08 A-r3 | p/p/p | p/p/p | 14・14 → 14・14 | −・20.4 → −・20.4 |

p＝合格、f＝不合格、m＝欠測（ui03 A-r2のCは判定の機会の無い欠測で、値が取れない欠測ではない）。−は片幅の欠測。前のui03 A-r2のFの不合格の理由は、等幅の要素の仮名・漢字を`WenQuanYi Zen Hei`が描いたこと（8 glyph）。後のui03 A-r2は等幅（`DejaVu Sans Mono`）を使うが、仮名・漢字はすべて`Noto Sans CJK JP`が描いた。

### 改善・害の判定（plan.md 4）

- 改善：F・S・Cの不合格の合計 4 → 0（値の取れた画面だけ）、最悪の場合も0。改善の条件（1以下）を満たす。
- 害1（case×8項目の不合格の増加）：なし。不合格はui02のH1の1件だけで、前と同じ1件（前はA-r2、後はA-r1）。
- 害2（費用の中央値が#1804の1.5倍を超える）：なし。ui02 0.197 → 0.226、ui03 0.202 → 0.238、ui08 0.159 → 0.162 USD（1.14・1.18・1.02倍）。
- 値の取れた画面の減り（`measuredDecrease`）：ui03のC（3→2。未判定の理由）、ui02のK1・K2（3→2。自動の改行が10件未満。報告だけ）。ui03・ui08のK1・K2は前後とも機会なし（0/3）で、測られなかった。

### 機構の確認（記録だけ。結論に使わない）

- ui02・ui03の6回は`contracts-and-ui.md`を読み、ui08の3回は読まなかった（#1804の条件Aはui03 3回・ui02 2回）。Skillの呼出しは9回とも0。
- F・S・Cの不合格の減り（4件）は、すべてこのfileを読んだui03の試行で生じた。
- 実装者がscratchの生成物を読んだ観察（`DESIGN-NOTES.md`・HTMLは公開していないので、comparison.jsonでは確かめられない）：ui03の3回の`DESIGN-NOTES.md`は、等幅にも日本語の書体を入れたこと・補助も14px以上・注記を`max-width: 40em`等で抑えたことを書き、3回とも従った根拠として`contracts-and-ui.md`を挙げた。
- ui03 A-r2でCの機会が無いのは、注記・説明の文に`max-width: 40em`を付け、2行以上になる本文が無かったためと見られる（実装者の解釈。測定は理由を区別しない）。

### 費用・時間

- 生成の費用（Hostの計算値。課金額ではない）：合計1.864 USD（上限5 USD、見込み約1.7〜1.9 USD）。各回0.160〜0.240 USD。生成の時間は合計約11.4分（55〜90秒/回）。出力token 7,804〜12,734/回。
- 測定・比較はモデルの呼出しなし。

### 限界と次

- plan.md 6の限界のまま（`skills/`の候補以外の差、測定のimageの書体、3試行のばらつき、文字組み以外の影響を測らない）。
- 「採用」にするには、Cの機会の減りが不合格を隠していないことを示す追加の測り直しが要る。計画を変えずにこの結果を「採用」とは読まない。次の測り直し（例：ui03だけ追加の試行で、Cの機会の無い画面の扱いを先に固定する）は、新しい計画とownerの判断による。

## 追加の測り直しの結果（2026-11-30）

結論は、固定した規則（plan.md 4を変えずに、plan-followup.md 4・5の置き換えと確認を足したもの）で**採用**である。ただし、候補を入れて生成したui03の画面のうち、置き換えの対象になり得た4つ（1回目のA-r2と追加の3回）の3つでCの判定の機会が無かった（下の「注意」）。

### 対象と実行

- ASCの写し：1回目と同じ`2096aa2d`＋patch。写しの`contracts-and-ui.md`のsha256 `dec4570a…`（候補）、写しの`skills/`のhash `ddca813c…`（1回目の`copySkillsHash`と一致）。
- 生成：Claude Code 2.1.323（3回とも`stream.jsonl`のinitで確認）、`--model claude-sonnet-5-5`（`meta.json`の`model`・initの表記とも）、`--budget 1.5`、tools `Edit,Glob,Grep,Read,Skill,Write`。ui03だけ3回（段1）。認証は評価用のtokenのfileを環境変数で渡した（値は表示・記録していない）。作業場所はどのrepositoryの外にもあるscratch。各回の結果（番号・`exit`・`resultSubtype`・費用）はその場で記録し、消した試行は無い（操作者の申告。道具では検出できない。plan-followup.md 6）。
- 測定：`asc-1807-tools:1`（Chromium 131.0.6778.33、1回目と同じ）、3画面×2幅（測定の時間は操作者の端末の表示で約21秒。記録のfileには無い）。生の出力のsha256 `de70e0f7…`。`compare`の始めの`check-first`（1回目の9画面を`comparison.json`から組み立て直し、記録の判定と一致）を通った。
- 照合：blockerは0件。3回とも成功（失敗0、上限で止まった生成0）、fixtureの`.claude/skills/`が写しと一致し`contracts-and-ui.md`が候補、測定していないローカルの参照0、試行の番号・数・費用の上限の規則を満たす。

### 置き換えと追加の画面（F・S・C）

| 画面 | F/S/C | Sの代表値（広・狭、px） | Cの代表値（広・狭、字） | 扱い |
| --- | --- | --- | --- | --- |
| ui03 A-r2（1回目） | p/p/m | 16・16 | 機会なし | Cの判定の機会の無い画面として除いた（plan-followup.md 4） |
| ui03 F-r1 | p/p/p | 16・16 | 41.1・41.1 | 番号の順で最初にCの値が取れた画面として置き換えに選んだ |
| ui03 F-r2 | p/p/m | 16・16 | 機会なし | 選ばない（Cの判定の機会なし）。K1・K2は狭幅だけで値が取れ合格（片幅） |
| ui03 F-r3 | p/p/m | 14・14 | 機会なし | 選ばない（Cの判定の機会なし） |

m＝判定の機会の無い欠測（値が取れない欠測ではない）。段1にCの値が取れた画面（F-r1）が有ったので、段2（F-r4〜F-r6）は生成しなかった。追加の画面のうちCの判定の機会の無い画面は2（`noCChanceCount`）。3画面ともL・T・H1は合格。

### 改善・害の判定（組み合わせた9画面：1回目の8画面＋F-r1）

- 改善：F・S・Cの不合格の合計 4 → 0、最悪の場合（値が取れない欠測を不合格に数える）も0。
- Cの値が取れた画面：ui03 3 → 3（減りなし）。F・Sも各caseで減りなし。
- 害1（case×8項目の不合格の増加）：なし（ui02のH1の1件は前と同じ1件）。
- 害2（費用）：ui03の中央値（1回目3回＋追加3回）0.228 USD、#1804の0.202 USDの1.13倍（上限1.5倍）。ui02・ui08は1回目のまま（害なし）。
- 選び方の偏りの確認（plan-followup.md 5）：1回目の9画面と追加の3画面のF・S・Cの不合格の合計（最悪の場合）0（上限1）。
- 値の取れた画面の減り（報告だけ）：ui02のK1・K2（3→2、1回目と同じ）。

### 機構の確認（記録だけ。結論に使わない）

- 追加の3回とも`contracts-and-ui.md`を読み、Skillの呼出しは0。
- 実装者が生成物を見た観察（HTMLは公開していない）：3回とも本文・注記の`max-width`を40〜42em程度に設定していた。Cの判定の機会が無い画面（F-r2・F-r3）は、1回目のA-r2と同じく、2行以上になる本文が無かったためと見られる（測定は理由を区別しない）。

### 注意

- 置き換えの対象になり得たui03の画面4つ（1回目のA-r2と追加の3回）のうち3つでCの判定の機会が無かった。機会が無いのは、どの本文も1行で上限（45字）を超えず折り返しもしない場合で、Cの上限の側の不合格を隠すものではない。一方で、候補の後のui03のCが「測れた画面で合格」と言えるのは、置き換えを含む3画面（A-r1・A-r3・F-r1）だけである。
- 採用は、固定した規則による「現行のASC＋候補」の判定である。plan.md 6・plan-followup.md 6の限界（`skills/`の候補以外の差、測定のimageの書体、試行のばらつき、文字組み以外の影響を測らない）はそのまま残る。

### 費用・時間

- 追加の生成の費用（Hostの計算値。課金額ではない）：0.735 USD（0.218・0.216・0.300、上限3 USD、見込み約0.7 USD）。この評価の全体は1回目の1.864 USDと合わせて2.599 USD（上限5 USD）。生成の時間は合計約4.6分（79〜112秒/回）。出力token 11,348〜16,581/回。
- 計画への独立レビュー2回（host-session）は上の費用に含めない（購読の範囲）。測定・比較はモデルの呼出しなし。

## 実行の手順（承認の後）

`<repo>`はこのrepositoryのcheckout、`<scratch>`はどのrepositoryの外にもある新しいdirectory、`<C>`は候補を含むcommit（#1944のHEAD。実行では`2096aa2d`）。

```sh
# 1. 候補を入れたASCの写し（checkoutは変えない）
A=<scratch>/asc-copy; R=<scratch>/runs
mkdir "$A" && git -C <repo> archive <C> | tar -x -C "$A"
(cd "$A" && git apply <repo>/docs/evidence/1933-ja-typography-fix/candidate/contracts-and-ui.patch)
shasum -a 256 "$A/skills/project-foundation/references/contracts-and-ui.md"   # dec4570a…であること

# 2. 生成（9回、この順。各回の前に、それまでの合計＋1.5 USDが5 USDを超えないことを確かめる）
for x in "ui03-dashboard 1" "ui02-exhibition 1" "ui08-existing-ds 1" "ui03-dashboard 2" "ui02-exhibition 2" "ui08-existing-ds 2" "ui03-dashboard 3" "ui02-exhibition 3" "ui08-existing-ds 3"; do
  set -- $x
  spent=$(node -e 'const fs=require("fs"),p=require("path");let s=0;const r=process.argv[1];if(fs.existsSync(r))for(const c of fs.readdirSync(r))for(const t of fs.readdirSync(p.join(r,c))){const m=p.join(r,c,t,"meta.json");if(fs.existsSync(m))s+=JSON.parse(fs.readFileSync(m,"utf8")).costUsd??0}console.log(s)' "$R")
  node -e 'process.exit(Number(process.argv[1])+1.5>5?1:0)' "$spent" || { echo "stop at the cost cap: $spent USD"; break; }
  CLAUDE_CODE_OAUTH_TOKEN="$(cat ~/.config/asc-eval/claude-oauth-token)" \
    node "$A/docs/evidence/1804-design-judgment/harness/run-gen.mjs" "$R" "$1" A "$2" --model claude-sonnet-5-5 --budget 1.5
done
# 失敗した回があれば、そのcaseだけ A-r4 を同じ形で1回（plan.md 3）

# 3. 測り直しと結論（モデルの呼出しなし）
cd <repo>/docs/evidence/1933-ja-typography-fix
node measure-after.mjs measure "$R" <scratch>/measure
node measure-after.mjs compare <scratch>/measure/out/raw.json "$R" --source-commit <C> --asc-copy "$A" --write
```

生成した画面・trace・生の測定の出力はscratchにだけ置き、commitしない（`results/comparison.json`とこのREADMEの結果だけを公開する）。

追加の測り直し（[plan-followup.md](plan-followup.md)）は、同じ写し`A`を使い、新しい`<runs-f>`へui03だけを生成する。

```sh
RF=<scratch>/runs-f   # 新しいdirectory（1回目の$Rとは別）
# 段1（F-r1〜F-r3）。各回の前に、追加のそれまでの合計＋1.5 USDが3 USDを超えないことを確かめる
for n in 1 2 3; do
  spent=$(node -e 'const fs=require("fs"),p=require("path");let s=0;const d=p.join(process.argv[1],"ui03-dashboard");if(fs.existsSync(d))for(const t of fs.readdirSync(d)){const m=p.join(d,t,"meta.json");if(fs.existsSync(m))s+=JSON.parse(fs.readFileSync(m,"utf8")).costUsd??0}console.log(s)' "$RF")
  node -e 'process.exit(Number(process.argv[1])+1.5>3?1:0)' "$spent" || { echo "stop at the cost cap: $spent USD"; break; }
  CLAUDE_CODE_OAUTH_TOKEN="$(cat <token-file>)" \
    node "$A/docs/evidence/1804-design-judgment/harness/run-gen.mjs" "$RF" ui03-dashboard A "$n" --model claude-sonnet-5-5 --budget 1.5
done
cd <repo>/docs/evidence/1933-ja-typography-fix
node followup.mjs measure "$RF" <scratch>/measure1
node followup.mjs compare <scratch>/measure1/out/raw.json "$RF" --asc-copy "$A"          # 段の判定：followScreensのCだけを見る
# 段1にCの値が取れた画面が無ければ、同じ形でn=4〜6を生成し、新しいscratchで測り直す
node followup.mjs compare <scratch>/measure1/out/raw.json "$RF" --asc-copy "$A" --write  # results/followup.json
```
