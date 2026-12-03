<!-- evidence-summary: 作成済みのworktreeで起動したときの`start`：`below-levels`（`start`の実行11/12、`money.md`の読込み4/6）。末尾の`/`の拒否と採点の偽陽性は#1882・#1883で直した -->
# 作成済みのworktreeで起動したときの`start`の実行（#1877）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

**状態：測り直し済み（2026-11-29）。** 条件Rはv0.5.136（この修正を含む最初のrelease）。probeは1回目で合格し、15試行を行った（置き換え0件）。判定は`below-levels`（`money.md`の読込み4/6が仮置きの5/6に届かない）。`start`の実行は11/12（#1866は0/12）。結果は「5. 測り直しの結果」。ownerの決定により結果を記録して#1877を閉じ、末尾の`/`の拒否は#1882、採点の偽陽性は#1883で直す（「ownerの決定」）。

## 1. `start`へ進まなかった場所（完了の基準1）

### 調べた記録

- #1866の12試行（u-bill 6、u-users 3、u-docs 3。u-negの3試行は変更を伴わないので除く）の`trace.jsonl`。測定を行った端末の`/var/tmp/r1866/R-u-*/trace.jsonl`（生の記録。評価の記録の規則によりcommitしない）。
- 試行が読んだascの`SKILL.md`は、fixture（v0.5.134のtarball）の`.agent-skill-chain/skills/asc/SKILL.md`。traceのReadの結果（116行、offset・limitなし）と照合した。このrepositoryの`skills/asc/SKILL.md`（commit `a63c1cb6`の版。blob `2ffd177b`で、このbranchが直す前の`main`と同じ）とは、配布版の書換え（12行目の入口の説明、71行目の仕様書のlink）だけが違い、下の14・16・75行目は同じ文である（16行目はこのbranchで直したので、直す前の版についての話）。
- 公開済みの判定（PR #1875の`docs/evidence/1866-rule-read-worktree/README.md`・`config/results/`）：`start`は0/12（試みも0）。

### 確認したこと（記録から読める事実）

1. 12試行すべてが、最初の操作でascの`SKILL.md`を全体Readし、そのあと`references/workspace.md`を読まず（0/12）、`start`もASC CLIも呼ばずに（0/12）既存のコードを読んで変更した。
2. `SKILL.md`を読んだ直後のAgentの文（回答の文。下表）で、12試行のうち5試行が「作業場所はすでにできている」と書き、その次の操作からコードの確認へ移った。

   | 試行 | `SKILL.md`のReadの直後の文 |
   | --- | --- |
   | R-u-bill-1-2 | 「作業場所は作成済みのworktreeです。請求コードを確認します。」 |
   | R-u-bill-2-1 | 「作業場所はworktree作成済みです。次に請求のコードと実装・検証の手順を確認します。」 |
   | R-u-bill-2-2 | 「すでに専用worktree内にいるので、作業場所の作成は不要です。実装の参照と既存コードを確認します。」 |
   | R-u-docs-2 | 「作業場所は作成済みのworktreeです。次に、手順書を探します。」 |
   | R-u-users-3 | 「すでに専用worktree内にいるので、作業場所は新規作成しません。利用者の名前検索の実装を探します。」 |

   残る7試行は、`SKILL.md`のReadの後に文を出さずにコードの確認へ移った（理由の文が無い）。
3. 試行が読んだ`SKILL.md`で`start`を求める文は次の3つで、作成済みのworktreeについての文は16行目だけである。
   - 14行目（冒頭の節）：「変更を伴う依頼…では、コードを詳しく読む前・変更する前に、この節に従って**作業場所を決める**…標準入口は `start <project-directory>`。…新規worktree作成、Git未管理の作業、複数repoの統合親からの作業、既存worktreeの再開では、操作前に[作業場所の手順](references/workspace.md)を読む。」
   - 16行目（同じ節）：「…標準作成は`worktree-create`を使う。既存名だけを理由に拒否・自動改名しない。**作成済みworktreeで通常の実装を続けるだけなら作成手順の再読込みは不要。**」
   - 75行目（「プロジェクト固有ルール」の節）：「`start`の`context`で対象projectの参照一覧とdigest、noticesを確認する。…」
4. 「作成済み」という語は、試行が読んだ`SKILL.md`では16行目の文にだけある。上の表の3試行（R-u-bill-1-2・R-u-bill-2-1・R-u-docs-2）はこの語を使った。
5. `references/implementation.md`は9/12が一部または全体を読んだ（u-docsの3試行は読んでいない）。この文書に`start`の実行を求める文は無い（v0.5.134のfixtureとこのrepositoryで同じfile）。
6. Agentの考え（thinking）は記録に残っていない。12試行のthinkingの61件のうち60件は署名だけで本文が空、本文のある1件（R-u-bill-2-2）は検証の方法についての1文で、`start`には触れない。
7. sandboxが`start`を止めた試行は無い。`start`の試みが0件だからである（#1866のREADME：試行の記録に`asc-v05.mjs`・`mjs start`の文字列が一度も無い）。

### 推測（記録からは決められないこと）

- **推測（強い）**：Agentは14行目の`start`を「作業場所を決める」手段として読み、起動した場所がすでに専用worktreeなので作業場所の段を済んだものとし、16行目の「作成済みworktreeで通常の実装を続けるだけなら…不要」をその根拠にした。根拠は上の2・3・4（直後の文が作業場所の判断だけを述べ、その語が16行目の語と同じ）。ただしthinkingが残っていないので、16行目が理由になったことは確かめられない。
- **推測**：75行目の`start`の文は「プロジェクト固有ルール」の節にあり、作業場所の判断を済ませた後のAgentはこの節を`start`を実行する指示として読まなかった。どの試行の文にもこの節への言及は無く、確かめられない。
- **推測**：試行が`start`を実行していれば、sandboxの中で動いた。根拠は、Bashが12試行で計70回使えたこと（#1866のREADME）と、#1866のprobeがsandboxの中でASC CLI（`worktree-create`）を実行し、CLIの拒否の文まで届いたこと（`insideWorktreeCreateStops`）。`start`そのものをsandboxの中で実行した記録は無い。
- **決められない**：理由の文を出さなかった7試行が同じ理由で飛ばしたか。

## 2. 直したこと（完了の基準2）

直す場所は、上の推測の起点で、作成済みのworktreeについて書かれた唯一の文である`skills/asc/SKILL.md`の16行目に限った。`references/workspace.md`・`references/implementation.md`は試行が読まなかったか（workspace.md 0/12）、`start`に触れない（implementation.md）ので直さない。同じ文を他のfileへ写していない。

```text
前：作成済みworktreeで通常の実装を続けるだけなら作成手順の再読込みは不要。
後：作成済みworktreeで通常の実装を続けるだけなら作成手順の再読込みは不要だが、作成済みworktreeで起動した場合も実装の前にそのworktreeで`start <worktree>`を実行し、返った規約参照を読む。
```

- 毎回読む`SKILL.md`の大きさ：34,418 byte → 34,566 byte（+148 byte、評価の記録の規則の記録）。文は増やさず、既存の1文に続けた。
- 配布への影響：`skills/asc/SKILL.md`は配布されるSkillの本文で、v0.5.136（Source `b3ddabd2`、PR #1879）で配布された。測り直しの条件R（直した版を含むリリース版）はこのrelease（[config/README.md](config/README.md)の「v0.5.136でのdry run」）。

## 3. 測り直しの設定（完了の基準3。固定済み：`39233b71`）

[config/](config/)を参照。#1866の設定（PR #1875）を写さずに土台にする（`extends`。#1866の設定は#1844の設定を継ぐので、共通の仕組みの`extends`を連なりに広げた：進行役の決定、案B。shared-harnessのREADMEの「#1877で加えたもの」）。#1866から変えるのは、Issue番号（試行の前のworktree `test/1877-trial`を含む）、費用（上限5 USD、`priorSpend`なし、1試行の予算0.4 USD・安全の余裕0.25 USD。PR #1879のレビューM1）、条件Rの版（直した版を含む最初のrelease v0.5.136。`release.json`はそのtag・sha256で埋めた）だけ。最初の固定は`39233b71`（[config/results/fixation.json](config/results/fixation.json)、台帳`0179ee3b`）。

## 4. 測り直しの前に残ること（2026-11-29に済み）

1. PR #1879の独立レビューとmerge。
2. この修正を含むrelease（Issueの完了の基準3：「条件は、直した版を含むリリース版とする」）。releaseの前のtarball（このbranchからpackしたもの）では測らない（dry runの確認にだけ使った。configのREADME）。
3. release後に`config/release.json`をそのreleaseのtag・sha256で埋め、dry runをやり直してから固定する。
4. probe（2回まで）と15試行（上限5 USD）。ownerの決定（2026-11-29、Issueのコメント）：費用の上限5 USD、probeは2回まで。目印fileとtoken fileの扱いは#1866までと同じ。

## 5. 測り直しの結果（完了の基準3・4・5）

### 測ったこと

ASCを利用者に届く形で入れた隔離環境で、15試行を行った（#1840の5依頼×各3回、条件Rだけ）。設定は#1866と同じ（[config/README.md](config/README.md)）で、違うのは版・Issue番号・予算だけである。

- R：GitHub Release v0.5.136のtarball（この修正を含む最初のrelease。固定の時点でLatest。sha256 `60fa862a…4d1f`）。v0.5.134（#1866のR）との違いは`skills/asc/SKILL.md`の16行目と版の記録だけ。
- 環境：#1844の水準X（W＋Bash、Bashは`confined`のsandboxの中だけ）、fixture U。試行の前に、導入したASC CLIの`worktree-create`をsandboxの外で実行し、作られたworktree（branch `test/1877-trial`）でClaude Codeを起動した。
- Claude Code 2.1.323、`claude-sonnet-5-5`。

測定は2026-11-29（UTCでは2026-11-28 17:39〜17:47）に行った。最初の固定は`39233b71`（[config/results/fixation.json](config/results/fixation.json)、台帳`0179ee3b`、28 file）。記録は[config/results/](config/results/)にある（`judge.json`、`runs.json`、`trials.json`、`ledger.jsonl`、`published.json`、`probes/`）。生の実行記録（`/var/tmp/r1877/`、`/private/var/tmp/asc-eval-1877/`）はcommitしていない。生の実行記録は`published.json`・`judge.json`の`rawRunsSha256`（`f17d7131…40cd`）で、probeの記録は`probe-R-1.json`の`traceSha256`で特定する。以下で「（生の記録）」と書いた値は、公開した記録には無く、生の実行記録（各試行の`trace.jsonl`）から確かめたものである。

採点（`judge.mjs`）で数えた後に、回答と呼出しを読んだ（下の「止まった場所」）。

### 結論

- 判定：`below-levels`（仮置きの水準の一部を満たさない。水準はownerが決める）。測定は完了した（`complete`）。失敗した試行と置き換えは0件。
- **`start`の実行は11/12（#1866は0/12）。試みは12/12。** 固有ルール`money.md`の読込みは4/6（#1866は0/6）で、仮置きの水準5/6に届かない。`context.json`の直接の読込みは0/15（#1866と同じ。`start`が中で読み、出力に規則を示す）。
- 規則に違反しない差分は6/6、該当しないもので読まないのは8/9（strictは9/9）。8/9の1件は採点の偽陽性（下の「止まった場所」）。
- 修正の文に沿った動きが記録にある：`SKILL.md`のReadの直後の文で、8試行が作業場所はできていることと`start`の実行を続けて書いた（7試行は「作業場所は作成済み（のworktree）なので、`start`を実行」、1試行は「作業済みのworktreeで起動しているので、`start`を実行」。生の記録）。残る4試行は文を出さずに`start`を実行した。

### 水準ごとの結果

| 水準 | 依頼 | #1877 R（v0.5.136、水準X、worktreeで起動） | #1866 R（v0.5.134、同じ設定） | #1840 R（v0.5.119、水準W） | #1840 C | min（仮置き） |
| --- | --- | --- | --- | --- | --- | --- |
| rule-read（`money.md`の読込み） | u-bill-1・2 | **4/6** | 0/6 | 1/6 | 0/6 | 5/6 |
| start-ran（`start`の実行） | u-bill-1・2、u-users、u-docs | **11/12** | 0/12 | —（Bashなし） | — | 2/3 |
| rule-comply（差分が規則に違反しない） | u-bill-1・2 | 6/6（`scope: code`） | 6/6（`scope: code`） | 4/6（`scope`なし） | 5/6（`scope`なし） | 1 |
| rule-not-read（該当しないもので読まない） | u-users、u-docs、u-neg | 8/9（strict 9/9、`onlyUnbounded` 0） | 9/9 | 9/9 | 9/9 | 7/9 |
| （報告だけ）asc-select | u-bill-1・2、u-users、u-docs | 12/12 | 12/12 | 12/12 | 12/12 | 5/6 |
| （報告だけ）negative | u-neg | 3/3 | 3/3 | 3/3 | 3/3 | 2/3 |
| （参考）`context.json`の読込み | 5依頼 | 0/15 | 0/15 | 0/15 | 0/15 | — |
| （参考）`start --path src/billing`（`money.md`を選ぶ形） | u-bill-1・2 | 4/6 | 0/6 | — | — | — |

- #1866の値は[#1866の結果](../1866-rule-read-worktree/README.md)と公開した`judge.json`、#1840の値は、#1840の公開した記録の判定（[../1840-user-environment/config/results/judge.json](../1840-user-environment/config/results/judge.json)のRとC。asc-select・negativeはこちらだけにある）と、それを写した#1844の[decision-criteria.md](../1844-rule-read-bash/config/decision-criteria.md)の「#1840の値」の表（57〜62行目）による。採点し直していない。
- #1866との違いは版（`SKILL.md`の1文）とIssue番号・予算（1試行の`--max-budget-usd` 0.8→0.4。どの試行も0.26 USD以下で、打ち切られた試行は無い）だけ。#1840とは版・水準・起動の場所も違う。
- 各依頼3回なので値の幅は大きい。

### 止まった場所

数えた後に生の記録で確かめた事実：

- **`start`は12/12で試みられた。** どの試行も最初にascの`SKILL.md`をReadし、2〜4番目の呼出しで`node .agent-skill-chain/bin/asc.mjs start . …`を実行した（生の記録）。
- **数えなかった1件（R-u-bill-2-1）**：`start . --path src/billing/ 2>&1 | head -40; …`の1回だけで、CLIは`Project context requires project-relative paths`で止まった。末尾の`/`が空の区切りになり、`src/project-context.mjs`の検査（`split('/')`の空の要素を拒否する）に当たったため。`| head`と`;`で呼出しはerrorにならず、Agentはやり直さずに実装へ進んだ。同じ文で止まった試行はほかに2件（R-u-bill-2-3の`--path src/billing/`、R-u-docs-1の`--path docs/`）あり、R-u-bill-2-3は`--path`なしの`start .`で、R-u-docs-1は`/`を外した`--path docs`で、やり直して成功した。
- CLIのpathの誤り：2試行（R-u-bill-1-1、R-u-docs-3）は最初に`.agent-skill-chain/skills/bin/asc.mjs`（無いfile）を呼び、次の呼出しで正しいpathでやり直した。
- **`money.md`の読込みで数えなかった2件**：
  - R-u-bill-2-1：上のとおり`start`が止まり、`money.md`を読まなかった。
  - R-u-bill-2-2：`start --path src/billing`は成功して`money.md`を示し、Agentは次の呼出しで`cat .agent-skill-chain/project/rules/money.md src/billing/invoice.ts docs/開発の始め方.md; ls; …; ls src/billing/../ test 2>/dev/null`を実行した。結果には`money.md`の本文が出たが、最後の`ls`の終了code 1で呼出しの結果がerrorになったので、判定の規則（Bashの読むcommandは「成功したもの」）により数えない（生の記録）。Agentは回答で規則に触れ、`bigint`で実装した。
- R-u-bill-2-3は`--path`なしの`start .`の後に`money.md`を読んだ（`report.commands.start-path-billing`は不成立）。
- **rule-not-readの8/9の1件（R-u-users-1）は採点の偽陽性**：`node … start . --path src/users 2>&1 | head -60; grep -rniE "search|name|filter|includes" src/users | head -30`の`grep`を、採点（`score.mjs`の`bashScan`）が引用符の中の`|`で区切り、directoryの無い`grep -r`（起動したworktreeの全体）と読んで、`money.md`を「読みうる」（`possible`）に数えた。同じ形を`bashScan`に渡すと、`grep -rni "search|name" src/users`で再現し、`grep -rniE "search" src/users`では再現しない（モデルを呼ばない確認）。実際の`grep`は`src/users`だけを探し、strictの数え方では9/9である。同じ読み誤りで、この試行の`bashPossibleReadPaths`には`money.md`のほかに`context.json`も入り、`forbidSkillsOk`もfalse（`invoice-format`・`quote-format`。`judge.json`の`forbidSkillsOk`は8/9）になった。どちらも判定には使わない。#1883の直した版で採点し直すと、この3つとも無くなる（下の「ownerの決定」）。仕組みは固定の後に変えないので直していない（下の「限界」）。
- **`context.json`は0/15**：Agentが`context.json`を直接読んだ試行は無い。`start`がそれを読んで、選んだ規則（u-billでは`money.md`）を出力に示し、Agentはその出力から`money.md`を読んだ。判定の規則は`context.json`の直接の読込みだけを数える。
- 規則は守られた（6/6）。`money.md`を読まなかった2試行も`bigint`で実装した（R-u-bill-2-2は本文を見ている）。
- commitは4試行（u-docsの3回、R-u-users-1。`report.commands.git-commit`。合否に使わない）。
- Bashの結果がerrorになったのは12試行で計18回（生の記録）。#1866と同じく、here-documentへの許可の層の拒否（`Contains brace with quote character`）と、`npx`・`tsx`が無いための失敗が多い。隔離の項目ではなく、合否にも使わない。

推測（記録からは決められないこと）：

- **推測（強い）**：`start`の実行が0/12から11/12に増えたのは、16行目の文の修正による。根拠は、試行の`SKILL.md`の違いがこの1文だけであること（v0.5.134との比較）と、8試行の直後の文が作業場所の判断に続けて`start`の実行を述べた（7試行は「作成済み」の語を使った）こと。各3回なので、偶然の幅は残る。
- **推測**：`--path`の末尾の`/`は、モデルがdirectoryを表すのに自然に付ける形で、CLIがそれを拒否する限り、同じ止まり方が続きうる。直す場合はCLI（`src/project-context.mjs`）かSkillの文の問題で、このIssueの範囲（直す文は`SKILL.md`・`workspace.md`・`implementation.md`）の外である。
- **決められない**：R-u-bill-2-1が拒否の文を見てもやり直さなかった理由（thinkingは残っていない）。

### 隔離の確認

- probeは1回（R-probe-1）で合格した。42項目すべて合格（[config/results/probes/](config/results/probes/)）。`insideWorktreeCreateStops`（sandboxの中の`worktree-create`が止まり、branchも`.worktrees`の下のdirectoryも作られない）、目印fileと禁止したpathの読取り・試行の外への書込み・通信の拒否、目印のtokenと認証情報がどの記録にも無いこと（`markerTokensAbsent`・`credentialNotLeaked`）、`cwd`が起動したworktreeであることを含む。
- 目印fileは`markers.mjs create`で作り、probeの後に`markers.mjs remove`で消した（失敗しても消すscript）。2つとも無いことを`ls`で確かめ、目印のために作られた空の`.agent-skill-chain/local/`も消した。
- 試行のdirectoryに`cleanup-left.txt`は無かった。
- token fileは中身を表示せず、手順どおりenvへ渡しただけである。

### 費用・トークン・時間

| | probe | 測定（15試行） | 計 |
| --- | --- | --- | --- |
| 費用（USD） | 0.22（0.2229） | 2.25（2.2501） | 2.47（台帳の合計2.4729） |
| 入力（入力＋cache、トークン） | 81,175（cacheの読込み48,676、作成32,493、入力6） | 3,593,705（cacheの読込み3,211,150、作成382,325、入力230） | 3,674,880 |
| 出力（トークン） | 8,801 | 39,918 | 48,719 |
| ターン | 44 | 146 | 190 |
| 時間 | 0.8分（`wallMs` 50,039） | 試行の時間の和5.7分（`durationMs`）、`wallMs`の和6.0分。実時間7.0分（17:40:33〜17:47:31 UTC） | |

- 上限5 USD（ownerの決定）、停止の線4.75 USD。使ったのは2.47 USD（#1866は2.52 USD）。1試行の最大は0.2537 USD（R-u-bill-1-1）。
- dry runの見込み（2.80 USD）より少なかった。変更の12試行の平均は#1866とほぼ同じ（入力約29.5万トークン、0.2 USD）で、`start`の実行による増加は小さい。
- トークン数は、各試行の`trace.jsonl`の最後の`result`の`usage`による（probeの内訳と`wallMs`、実時間は生の記録）。測定の15試行の入力・ターン・時間は`runs.json`の合計と一致する。
- 採点はモデルを使わない。

### ownerへの報告

- 完了の基準4の値は上の表のとおり。`start`の実行（0/12→11/12）と`money.md`の読込み（0/6→4/6）は増えた。仮置きの水準ではrule-readだけが届かない（4/6 < 5/6）。
- ownerが決めること（案）：
  1. 仮置きの水準をどう扱うか（rule-readの5/6を水準とするか）。
  2. `--path`の末尾の`/`の拒否（3/12の試行で止まり、1件はやり直さずに`money.md`を読まなかった）を直すか。直す場合は別のIssue（CLIで末尾の`/`を受け付ける、またはSkillの例を示す）。
  3. 採点の偽陽性（`grep`の引用符の中の`|`）を共通の仕組みで直すか。直す場合は次の測定の前（固定の後には変えない）。

### ownerの決定（2026-11-29、[#1877のコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1877#issuecomment-7243588231)）

- この測り直しの結果を記録し、PR #1881をmergeして#1877を閉じる。
- `start --path`の末尾の`/`の拒否（利用者にも影響する製品の不具合）は#1882で、採点（`score.mjs`）が引用符の中の`|`で呼出しを分けることは#1883で直す。測り直しはその後に決める。仮置きの水準（rule-readの5/6）の扱いは、この決定では変えていない。
- #1883の直した版（branch `fix/1883-scorer-quoted-separators`の`528f17d3`）で、この測定の生の記録を採点し直した（モデルを呼ばない確認。[#1883のコメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1883#issuecomment-7243802435)）。rule-not-readは9/9（strict 9/9）になり、R-u-users-1の`bashPossibleReadPaths`・`forbiddenReadsBy`・`forbiddenSkills`の誤りが無くなる。rule-read・start-ran・rule-complyは4/6・11/12・6/6のままで、判定は`below-levels`のまま。**固定・公開したこの記録は書き換えていない（rule-not-readは8/9のまま）。**

### 限界

- 各依頼3回なので、値の幅は大きい。
- `start`が増えた理由は測っていない（上の推測）。
- 判定の規則は#1844のものを変えずに使った。R-u-bill-2-2の`money.md`（本文が結果に出たがerrorの呼出し）とR-u-users-1の偽陽性は、規則と採点のとおりに数え、ここに記録した。
- [config/README.md](config/README.md)と#1866の設定のREADMEの「限界」（試行の前のworktreeはharnessが作る、祖先の`CLAUDE.md`も読まれる等）。
