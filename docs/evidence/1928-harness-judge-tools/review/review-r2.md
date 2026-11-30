# 独立レビュー #1928（2回目）

**判定：合格。** 1回目の High 1件（H1）と Medium 2件（M1・M2）は直っていて、試験もそれぞれの欠陥を捕えます。Low の L1〜L7 も直っています。新しく見つけたのは Low 4件だけで、どれも合格を妨げません。同じPRで直すか、直さない理由を記録してください。

**このレビューでできなかったこと**
- 使えた道具は Read・Glob・Grep だけです。試験と `npm test` は実行していません。「試験が直す前のcodeで落ちるか」は、codeを読んで判断しました。
- HEAD が `8c547b67` であることは確かめていません。`.git` は `gitdir:` の参照で、その先がworktreeの外にあり、読取りを拒否されました。確かめたのは、`diff-r2.patch` の変更が、worktreeの中の `pair-judge.mjs`・`video-pair-judge.mjs`・`judge-tools.test.mjs` と一致することです。
- 汎用化の見送りを「PR本文に記録する」とした点は、PR本文を読めないので確かめていません。

---

## 1回目の指摘の是正

| 指摘 | 結果 | 根拠 |
|---|---|---|
| H1 `work` の相対path | 直った | `pair-judge.mjs:267` が `path.basename(path.resolve(work))` を記録します。試験（`judge-tools.test.mjs:139-148`）は `--out` を別の `mkdtemp` に置き、アカウント名・`basename(d)`・tmpdirの要素が記録に出ないことを確かめます。直す前のcodeでは `../../asc-1928-sha-…/work` が入るので、試験は落ちます |
| M1 予定の回の推定 | 直った | `:109-111` で、`--reps` が無ければ記録の `plannedReps` を使います。値が違えば例外、どちらも無ければ0回として未完了です。直す前のcodeでは、3回の予定で2回まで止まった記録が「最大の回＝2」で完了になるので、試験 `:79-80` は落ちます。旧形式の記録（`plannedReps` 無し）は `--reps` が要ります。READMEにもそう書かれています |
| M2 同じfileの判定 | 直った | `blind-pairs.mjs` は、dirのrealpathにbasenameを足したものを小文字にして比べ、さらに `wx` で書きます。`wx` は、ぶら下がったsymlinkにも EEXIST で失敗します（POSIXの O_CREAT\|O_EXCL）。そのため、file単位のsymlinkの抜け道も塞がれています。大文字違いの試験は小文字にした比較で落とすので、file systemの種類に関係なく効きます |
| L1 video の `rawChoice`・`reason` | 直った | `video-pair-judge.mjs:204`。協議の材料（`:196`）は「回答なし」と空文字になります |
| L2 Codexの版が片方だけ分かる | 直った | `:164` が厳密に比べます。最低限の案のほうを実装していて、両方分からない場合は通ります |
| L3 評価者の区別にCLIの版 | 直った | `:104`。直す前のcodeでは `codex/` の1組になるので、試験 `:68` は落ちます |
| L4 `unknownIds` | 直った | `:149` |
| L5 `--out` のdirectoryが無い | 直った | `:268` で、呼出しの前に終了code 3で止まります。試験は、stubの `.called` が作られないことを確かめます |
| L6 起動判定の試験 | 直った | 全moduleを空白を含むdirectoryに写して起動します。`config.mjs`・`guard.mjs` は、読み込んだ時点ではpathの計算しかしません。そのため、引数なしの非0の終了は `main` が動いたことを示し、試験として有効です |
| L7 再開で照合しないもの | 記録した | headerの `:28-29` とREADMEに書かれています |

既存の利用者への影響も確かめました。
- `calibrationScore`・`calibrationByEvaluator` を呼ぶのは、試験とCLIの `score` だけです。
- `deliberate.mjs`（`callOnce`・`recordsOf`）と `decide.mjs`・`build-calibration.mjs`（`makePairs`・`checkText`・`unblind`）には、今回の是正で変わる経路がありません。
- `HARNESS_MODULES` は変わっていません。
- 差分の中に私的情報はありません。`review-r1.md` のpathの例は `<uid>`・`<account>` を伏せた形です。

## 新しく見つけたこと

### Low 1　`score --reps` が記録の `plannedReps` と照合されない
- **場所**：`pair-judge.mjs:110-111`
- **根拠**：
  - `--reps` を渡すと、記録の `plannedReps` は見られません。
  - 例：3回の予定の記録に `--reps 2` を渡すと、`complete: true` になります。M1は「渡し忘れ」を塞ぎましたが、「違う値を渡す」場合は黙って通ります。
  - 再開（`run`）も、違う `--reps` を拒否しません。そのため、記録の中に `plannedReps` の違う記録が混ざりえます。
  - 混ざった記録をCLIの `score` に渡すと、例外がそのまま投げられます。stack traceが出て終了code 1になり、他の拒否のような終了code 3にはなりません。
- **直し方**：
  - `reps` が渡され、記録に整数の `plannedReps` があって値が違えば、未完了にするか拒否します。`plannedReps` が無い旧形式の記録には影響しません。
  - CLIの `score` では、例外を捕えて `refused:` と終了code 3にします。

### Low 2　`error` に手元のpathやアカウント名が入りうる（直す前からある）
- **場所**：`pair-judge.mjs:212`・`:222`
- **根拠**：
  - Codexは本物のHOMEで動きます（`:217`）。`error` には stderr の最後の200字がそのまま入ります。
  - 認証の失敗などのmessageや、`workdir:` の行に `/Users/<account>/…` や `--work` の絶対pathが含まれる場合、記録に残ります。
  - #1890では、この種の記録（`layer2-apply.jsonl`）をcommitしています。READMEの「手元のpath・アカウント名を記録に残さない」は `work` だけについての記述なので、READMEの記述と実装は食い違っていません。ただし、記録全体としては抜け道が残ります。
- **直し方**：`error` を記録に書く前に、`path.resolve(work)`・`process.env.HOME`・`os.userInfo().username` を `<work>`・`<home>` のような置き換えの文字にします。直さない場合は、READMEに「`error` は公開前に確かめる」と書きます。

### Low 3　古いcommentが残る
- **場所**：
  - `pair-judge.mjs:153-155`（`resumeProblems` の説明）
  - `video-pair-judge.mjs:21-24`（header）
- **根拠**：
  - `pair-judge.mjs` の説明は、今も「Codex CLI version (when both are known)」となっています。L2の是正（片方だけ分かる場合も拒否する）と食い違います。
  - videoのheaderには、L1の是正（無効の呼出しでは `rawChoice`・`reason` をnullにする）が書かれていません。
- **直し方**：2か所のcommentを、実装とREADMEに合わせます。

### Low 4　video側のCodexの版が、扱われないまま残る
- **場所**：`video-pair-judge.mjs:139`、`fixes-r1.md`
- **根拠**：
  - 1回目のL2で「video側はCodexの版を記録も照合もしていない」と書きました。しかし `fixes-r1.md` にもREADMEにも、これへの対応も、対応しない理由もありません。
  - Codexの記録の `model` は、指定が無ければ `'codex default'` になるので、CLIの版が変わっても区別できません。
- **直し方**：`pair-judge` と同じように `cliVersion` を記録して照合します。直さない場合は、READMEのvideoの項に「Codexの版は記録しない」と、その理由を書きます。

---

**判定：合格。** H1・M1・M2・L1〜L7 はすべて直り、それぞれに直す前のcodeで落ちる試験があります。是正による後退は見つかりませんでした。Low 1〜4 は同じPRで直すか、直さない根拠をPRに記録してください。merge の前に、次の2つを確かめてください。
- 汎用化の見送りがPR本文に記録されていること。
- 判断者がその見送りを確認したこと（review.md の「完了の基準の照合」）。
