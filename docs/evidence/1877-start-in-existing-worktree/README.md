# 作成済みのworktreeで起動したときの`start`の実行（#1877）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

**状態：記録の確認、文の修正、測り直しの設定まで（2026-11-29）。測り直しは未実施**（直した版を含むreleaseの後に行う。「測り直しの前に残ること」）。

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
- 配布への影響：`skills/asc/SKILL.md`は配布されるSkillの本文で、次のreleaseに入る。測り直しの条件（直した版を含むリリース版）はこのreleaseが要る。

## 3. 測り直しの設定（完了の基準3。未固定）

[config/](config/)を参照。#1866の設定（PR #1875）を写さずに土台にする（`extends`。#1866の設定は#1844の設定を継ぐので、共通の仕組みの`extends`を連なりに広げた：進行役の決定、案B。shared-harnessのREADMEの「#1877で加えたもの」）。#1866から変えるのは、Issue番号（試行の前のworktree `test/1877-trial`を含む）、費用（上限5 USD、`priorSpend`なし、1試行の予算0.4 USD・安全の余裕0.25 USD。PR #1879のレビューM1）、条件Rの版（直した版を含むrelease。`release.json`はそれまで仮の値）だけ。

## 4. 測り直しの前に残ること

1. PR #1879の独立レビューとmerge。
2. この修正を含むrelease（Issueの完了の基準3：「条件は、直した版を含むリリース版とする」）。releaseの前のtarball（このbranchからpackしたもの）では測らない（dry runの確認にだけ使った。configのREADME）。
3. release後に`config/release.json`をそのreleaseのtag・sha256で埋め、dry runをやり直してから固定する。
4. probe（2回まで）と15試行（上限5 USD）。ownerの決定（2026-11-29、Issueのコメント）：費用の上限5 USD、probeは2回まで。目印fileとtoken fileの扱いは#1866までと同じ。
