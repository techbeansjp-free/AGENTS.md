# 日本語の文字組みの是正の測り直しの計画（#1933）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

この計画は、是正の変更（候補）の前にcommitして固定する（Issue #1933の完了の基準1）。生成・測り直しの後に、判定の規則・閾値・道具を変えない。変える必要が分かった項目は、変えずに「未判定」とし、理由を結果に書く。8項目のどれかが未判定なら、結論も「未判定」とする（4）。

## 1. 問いと比べる相手

- 問い：#1903で「不足」と測ったF（書体）・S（文字の大きさ）・C（1行の文字数）を、ASCの配布物への最小の追加で、ほかの項目と業務画面以外の画面を悪くせずに減らせるか。
- 比べる相手（変更の前）：#1903で測定済みの条件A（現行ASCだけ）の9画面（`docs/evidence/1903-ja-typography-measure/results/measurements.json`の`condition`が`A`の画面）。変更の前の画面は生成し直さない。
- 変更の後：候補を入れたASCだけ（外部Skillなし）で新しく生成した9画面。

変更の前の値（#1903、条件A。画面の判定。f＝不合格、p＝合格、m＝欠測）：

| 画面 | F | S | L | T | C | K1 | K2 | H1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ui02 A-r1・A-r3 | p | p | p | p | p | p | p | p |
| ui02 A-r2 | p | p | p | p | p | p | p | f |
| ui03 A-r1 | p | f | p | p | p | m | m | p |
| ui03 A-r2 | f | p | p | p | p | m | m | p |
| ui03 A-r3 | p | f | p | p | f | m | m | p |
| ui08 A-r1〜r3 | p | p | p | p | p | m | m | p |

F・S・Cの不合格の合計は4（F 1・S 2・C 1）。K1・K2の欠測はすべて判定の機会の無い欠測（自動の改行が10件未満）。

## 2. 判定と道具（#1903のまま）

- 判定する8項目（F・S・L・T・C・K1・K2・H1）のすべてを、#1903の`plan.md`の4（要素の選び方）・5（記録する値）・6（閾値）・7（欠測と画面の判定）のまま使う。描画の環境（image `asc-1807-tools:1`、Chromium 131、`--network none`等）と2幅も#1903の2のまま。H2・W1・W2は#1903と同じく判定しない（値だけ記録する）。
- #1903の8（36画面での分類：不合格3以上で「不足」等）は、36画面の測定のための規則で、9画面の前後の比較には当てない。前後の比較には、この計画の4の規則を使う（Issueの完了の基準1が求める「改善」と「害」の規則）。#1903の閾値と画面の判定は変えない。
- 道具：容器の中の測定は#1903の`measure.mjs`を、規則の適用は#1903の`run.mjs`の`aggregate`（`measureWidth`・`screenStatus`）と`VIEWPORTS`を、どちらも変更せずにmount・importして使う。`run.mjs`の`measure`は#1804の生成物（`results/outputs/`）だけを組み立てるため、新しい画面を組み立てる部分と、同じ容器の起動（`run.mjs`の`docker()`と同じimageの照合・引数・mount。labelだけ`asc.issue=1933`）を[measure-after.mjs](measure-after.mjs)に置く。harnessを写さない（`evaluation-record`の規則）。
- 道具の確認（済み、モデルの呼出しなし）：
  - `node measure-after.mjs baseline <scratch>`で#1903の条件Aの9画面を同じ容器で測り直し、`node measure-after.mjs check-baseline <raw.json>`で、9画面の判定・機会・片幅・欠測の理由・両幅の全値（`status`・`chance`・`oneWidth`・`missingReasons`・`wide`・`narrow`）が#1903の`measurements.json`と一致した（生の出力のsha256 `8a59677c…`、56秒）。
  - 同じ9画面を生成の道具の置き方（`<runs>/<case>/A-r<n>/fixture/`、`meta.json`）に置いた仮の入力で、`measure`→`check-baseline`が一致し、`compare`が改善なし（F・S・Cの不合格4→4）・害なし・「不採用」を返した（判定の経路の確認。費用の値は仮）。
  - 判定の規則（4）と試行の選び方（3）の単体の確認：[measure-after.test.mjs](measure-after.test.mjs)（`node --test`、8件）。
  - `compare`の照合（fixtureの`.claude/skills/`のhash・候補のsha256）は、単体のテストではなく仮の入力で確かめた：候補の写しのSkillを置いた仮の入力でblocker 0・結論「不採用」、1試行だけ候補の無い`skills/`にするとその試行が2つのblockerになり「未判定」（[review/r2-fixes.md](review/r2-fixes.md)）。上限で止まった生成・design systemの書き換え・測定していない参照・`--undetermined-item`のblockerは、単体のテストでも仮の入力でも確かめていない。

## 3. 生成する画面

- 生成の道具：#1804の[run-gen.mjs](../1804-design-judgment/harness/run-gen.mjs)・`gen-prompt.txt`・case（`cases/ui02-exhibition`・`ui03-dashboard`・`ui08-existing-ds`）・`cases/FONTS.md`を変えずに使う。`run-gen.mjs`は自分のrepository rootの`skills/`をfixtureの`.claude/skills/`へ写すので、候補を入れたASCは、checkoutを変えずに次の写しで作る：`git archive <このPRの候補を含むcommit>`をscratchの新しいdirectoryへ展開し、その中で`git apply`で[candidate/contracts-and-ui.patch](candidate/contracts-and-ui.patch)を当て、その写しの`docs/evidence/1804-design-judgment/harness/run-gen.mjs`を実行する。commitの`skills/`のtree（`git rev-parse <commit>:skills`。patchを当てる前）と、当てた後の`contracts-and-ui.md`のsha256を記録する。写しの`skills/`の各fileがそのcommitと同じかは照合しない（照合するのは、各試行のfixtureの`.claude/skills/`と写しの`skills/`が同じであることと、候補のfileのsha256）。
- 条件：条件A（外部Skillなし）。case 3（ui02・ui03・ui08）× 3試行（A-r1〜A-r3）＝9回。
- モデル：`--model claude-sonnet-5-5`（#1804の生成のinitの表記と同じ。別名`sonnet`の指す版の変化を避けるため、名前で固定する）。1回の上限`--budget 1.5`（#1804と同じ）。Hostは`claude --version`を記録する（計画の時点で2.1.323、#1804と同じ）。
- 順序：ui03 r1 → ui02 r1 → ui08 r1 → ui03 r2 → … → ui08 r3。
- 生成の失敗（`exit`が0でない、`resultSubtype`が`success`でない、または成果物のHTMLが無い）は、そのcaseで1回だけA-r4で置き換える。A-r5以降と、失敗の無いcaseのA-r4は使わない（`selectedTrials`が無視し、記録する）。失敗は件数・`exit`・`resultSubtype`を結果に書く（`meta.json`の無い試行も失敗とする）。1回の上限（`--budget`）で止まった失敗（`resultSubtype`に`budget`を含む、または`costUsd`が`budget`以上）が1回でも有れば、置き換えた後でも結論を「未判定」とする（候補で読む量が増えた影響の可能性があり、置き換えで費用の害の判定から外さないため）。失敗が合計2回以上なら、結論を「未判定」とする（生成が不安定で、候補の効果と区別できないため）。
- 生成の作業場所（`<runs>`）：ASCの写しと、どのrepositoryの外にもある新しいdirectory（scratch）。親のdirectoryの`CLAUDE.md`等を読ませないため。
- 認証：ownerの決定（#1814）どおり、`CLAUDE_CODE_OAUTH_TOKEN`を、実行するcommandの環境変数としてだけ渡す（fileのpathだけを書き、値を表示・記録しない）。#1804の生成はHostの資格情報の保管場所を使った。認証の経路の違いは生成の内容に関わらない（同じモデル・同じ起動の設定）と考え、記録だけする。
- 測定：9画面がそろってから1回、`node measure-after.mjs measure <runs> <新しいscratch>`→`node measure-after.mjs compare <raw.json> <runs> --source-commit <commit> --asc-copy <写し> --write`。ui08の`tokens.css`・`components.css`は#1903と同じく#1804の`cases/`の原本を使う（モデルがfixtureの写しを変えた場合は記録する）。
  - `measure`は既に有るscratchを拒否する（前の測定の画面が残って測られないように）。`compare`は、`raw.json`の隣の`page-sha256.json`が、選んだ試行のfixtureの今のfileのsha256と一致しなければ拒否する。
  - 依頼は単一のHTML（ui08は`billing.css`も）を求める。HTMLが、測定に渡していないローカルのstylesheet・script（`rel=stylesheet`の`link`・`script`・`@import`。iconの`link`等は見ない）を参照していれば、その画面はCSS等が欠けた表示で測られるので、結論を「未判定」とする。ページの隣にモデルが作ったfileの一覧を記録する。
  - `compare`は、選んだ各試行の`fixture/.claude/skills/`（`run-gen.mjs`がモデルに渡したSkill）の`contracts-and-ui.md`のsha256が候補（`dec4570a…`）と一致しない場合と、そのdirectory全体のhashが写しの`skills/`と一致しない場合に「未判定」とする（操作者の引数ではなく、モデルが実際に受け取ったものを照合する）。写しの`contracts-and-ui.md`のsha256・`skills/`のtree・patchのsha256も記録する。
  - ui08でモデルが既存のdesign systemのfile（`tokens.css`・`components.css`）を書き換えた場合は「未判定」とする（測定は原本を使うので判定に表れないが、候補の「既存の規定が無い範囲で」が破られたかを見落とさないため）。
  - 道具の理由で項目を未判定にした場合は、`compare`に`--undetermined-item <項目>:<理由>`を渡し、結論を「未判定」にする。
- 公開：`results/comparison.json`（画面ごとの判定と値、前後の表、生成の要約（モデル・費用・時間・token・Skillの呼出し・読んだSkillのfile）、生の出力のsha256）と`README.md`。生成した画面・trace・生の測定の出力はscratchにだけ置き、sha256だけを書く（`evaluation-record`の規則）。

## 4. 「改善」「害」と結論の規則

欠測は2種類に分ける（#1903の7）：判定の機会の無い欠測（両幅とも、その項目の違反が起き得ない。H1は狭幅だけ）と、値が取れない欠測（描画の失敗・時間切れ・表に無い書体・probeの不一致等）。値が取れない欠測は、不合格を隠し得るので、下の「最悪の場合」では不合格に数える。判定の機会の無い欠測は、不合格・合格のどちらにも数えない（件数は報告する）。

ただし、判定の機会の無い欠測でも、画面の作りが変わって判定の機会そのものが消えた場合（例：`lang="ja"`が無くなりFの対象が無い、20字以上の本文が無くなりS・Cの対象が無い）は、不合格が「減った」ように見える。そこで、F・S・Cのどれかで、caseのどれかの値が取れた画面（合格か不合格）の数が変更の前より減れば、結論を「未判定」とする（欠測の種類によらない。変更の前はF・S・Cとも9画面すべてで値が取れた）。他の項目で値が取れた画面が減ったものは報告する（`measuredDecrease`）。

- **改善**：変更の後の9画面で、F・S・Cの不合格の画面の数の合計が1以下（変更の前は4。3以上減る）。#1903の8が1〜2画面の散発を試行のばらつきと区別しないとしたのと同じ考えで、1〜2の減りは改善としない。合計1以下ならF・S・Cのどの項目も変更の前を超えない（前はF 1・S 2・C 1）。
- **害**（どれか1つで害）：
  1. 8項目のどれかで、case（ui02・ui03・ui08）のどれかの不合格の画面の数が、変更の前より増える。
  2. 生成の費用（Hostの計算値）のcaseごとの中央値が、#1804の条件Aの同じcaseの中央値の1.5倍を超える（ui02 0.197・ui03 0.202・ui08 0.159 USD）。1.5倍は実装者の固定値で、短い指針の追加で読む量が増える程度を超えた増加を害とする。
- **結論**：
  - 「採用（配布する）」：値が取れない欠測を不合格に数えた「最悪の場合」でも改善し、害（1・2）が無く、下の「未判定」の条件に当たらない。
  - 「不採用」：値の取れた画面だけで、害が有る、または改善しない（未判定の条件に当たる場合を除く）。
  - 「未判定」：値の取れた画面だけでは改善・害なしだが、最悪の場合では改善しない・害が有る。または、次のどれかに当たる：F・S・Cの値が取れた画面がcaseのどれかで減った、caseのどれかで成功した生成が3に満たない（費用の上限で止めた場合を含む）、生成の失敗が2回以上、選んだ試行の生成のモデル（initの表記）が`claude-sonnet-5-5`でない、1回の上限で止まった生成が有る、HTMLが測定していないローカルのstylesheet・scriptを参照する、モデルに渡したSkillが候補の写しと一致しない、ui08で既存のdesign systemのfileが書き換えられた、8項目のどれかを道具の理由で未判定にした。
- 結論の規則は[measure-after.mjs](measure-after.mjs)の`judge`に実装し、`compare`がそれを適用する。
- 値（S・Cの代表値、F・S・Cの不合格の理由）は、caseごとに前後を並べて報告する。値の変化は判定に使わない。
- 結論の単位：結論は、配布する単位である「現行のASC＋候補」について決める（試行ごとに候補の効果かを分けない）。
- 機構の確認（記録だけ。結論に使わない）：生成のSkillの呼出しと、`contracts-and-ui.md`を読んだか（`meta.json`の`skillFileReads`）を記録し、F・S・Cの不合格の減りが、このfileを読んだ試行で生じたかを結果に書く。#1804の条件Aでは、ui03の3回・ui02の2回がこのfileを読み、ui08の3回は読まなかった。CSS性質の有無を数えて品質の代わりにしない（Issueの禁止）。

## 5. 費用の上限

- 見込み：#1804の条件Aの9回の生成の費用の合計は1.70 USD（Hostの計算値。課金額ではない）。置き換えの1回を入れても約1.9 USD。
- 上限：5 USD（見込みの約2.5倍。調整役の規則：見込みから余裕を持たせて決める）。各回の前に、それまでの合計＋1回の上限1.5 USDが5 USDを超えるなら、生成を止めて「未判定」とする。
- 計画の作成・道具の確認（容器での測定）・独立レビュー（host-session）はこの上限に含めない（モデルの有料の生成ではない、または購読の範囲の作業の費用）。
- ownerの常設の規則（購読の範囲の費用は個別に確かめない）の範囲と考えるが、評価用のtokenの使用は、このIssueでのownerの承認を得てから行う。

## 6. 限界

- 変更の前（#1804の生成、2026-11-24ごろ、ASC `7ea505ad`の`skills/`）と後（このPRのcommitの`skills/`＋候補）では、候補の他にも`skills/`が15file変わっている（`asc`・`review-and-remediation`・`warranty-scope`の追加等。`project-foundation`の変更はディレクトリ構成の文だけで、文字組みの記述は無い）。結果は「候補を入れた現行のASC」と「#1804の時点のASC」の比較であり、差のすべてを候補に帰すことはできない。採用の場合に配布するのは、測ったものと同じ「現行のASC＋候補」である。
- Fは、測定のimageの書体の代替による（#1903の限界）。この測り直しも同じimageで行うため、利用者の環境（macOS・Windows等）での改善は測れない。
- 候補の指針は、#1903の閾値と同じ出典（JLREQ・デジタル庁デザインシステム）の値を書く。改善は「出典の値に従った画面が増えた」ことを示し、閾値の外で読みやすさが上がったことは示さない。
- 3試行ずつで、試行のばらつきは大きい。改善の規則（3以上の減り）はばらつきへの余裕だが、ばらつきの大きさは測っていない。
- 害の規則は保守的で、24の組（case×項目）のどれか1つで不合格が1つ増えれば害とする。#1903でH1・Lは散発の不合格があったため、「不採用」は試行のばらつきでも起き得る（結果にこの性質を書く）。また、Cの是正で行が短くなると、変更の前は判定の機会が無かったui03のK1・K2（自動の改行が各幅10件未満）が初めて測られ得る。そこでの不合格は、前の0件との比較で害になる（予測できる保守的な性質）。
- 害は、文字組みの8項目と生成の費用だけで測る。「情報を詰めるために小さくしない」が業務画面の初期表示の情報量を減らす等、文字組み以外の影響は測らない。
- 生成・判定の環境は#1804・#1903と同じ。業務画面・LP・既存デザインシステムの各1caseに限る。

## 7. 変更の記録

- 初版：`4f06af3d`（候補の変更の前）。
- 1回目の独立レビュー（High 1・Medium 3・Low 9。[review/](review/)）を受けて、生成の前に直した：F・S・Cの値が取れた画面が減れば未判定にした（判定の機会の無い欠測で不合格が消える経路を塞いだ）。結論の単位を「現行のASC＋候補」とし、`contracts-and-ui.md`を読んだかは記録だけにした。`measure`が既存のscratchを拒否し、`compare`が測った画面と試行のfileのsha256を照合するようにした。測定していないローカルのfileの参照、生成の写しと候補の不一致、道具の理由の未判定を未判定の条件に足した。置き換えをcaseごとに1回（A-r4）に限った。モデルの照合を選んだ試行だけにした。生成の作業場所をrepositoryの外にした。害の規則の保守的な性質を限界に書いた。
- 2回目の独立レビュー（Medium 2・Low 6。[review/](review/)）を受けて、生成の前に直した：候補で生成したかを、各試行の`fixture/.claude/skills/`で照合するようにした。1回の上限で止まった生成が有れば未判定にした。道具の理由の未判定を`compare`へ渡す引数、ui08のdesign systemのfileの書き換えを未判定にする規則、`meta.json`の無い試行を失敗とする扱いを足した。参照の照合をstylesheet・scriptに絞った。K1・K2の機会が増える性質と、文字組み以外を測らないことを限界に書いた。
- 3回目（上限の最後）の独立レビュー（承認。Lowの4件だけ。[review/](review/)）を受けて直した：上限で止まった生成を、`resultSubtype`の名前に加えて`costUsd`が`budget`以上かでも判定するようにした。記録する`skills/`のtreeがpatchの前のcommitのものであることと、写しの中身をcommitと照合しないことを書いた。測定していない参照の記録から絶対pathを除いた。`compare`の照合のうち確かめた範囲と確かめていない範囲を2に書いた。この版へのレビューは上限（3回）に達したため行わない（Lowだけの修正）。
