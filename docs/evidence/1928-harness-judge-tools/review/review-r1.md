# 独立レビュー #1928（branch `fix/1928-harness-judge-tools`）

**判定：条件付き。** High 1件とMedium 2件を直し、再レビューを受ければ合格にできます。

**このレビューでできなかったこと**
- 使える道具は Read・Glob・Grep だけでした。試験と `npm test` は実行していません。試験が直す前のcodeで落ちるかどうかは、codeを読んで判断したものです。
- HEADが `88f8fcc0` であることは確かめていません。`.git` の実体が対象のworktreeの外にあり、読取りを拒否されたためです。差分 `diff-r1.patch` とworktreeの中のfileが一致することは確かめました。
- 実装者の再現の確認（decision.jsonとbyte一致、layer1.jsonと一致）はやり直していません。codeを読む限り、`decide.mjs` は変更した関数を経由していません。

---

## High

### H1　記録の `work` を相対pathにしても、アカウント名と手元のpathが残る
- **場所**：`docs/evidence/shared-harness/pair-judge.mjs:258`、`shared-harness/README.md`（diffの34行目「手元の絶対path・アカウント名を記録に残さない」）
- **根拠**：
  - `placementProblems`（`guard.mjs:22-23`）は、`--work` が本物のHOMEの下にあることも、repoの下にあることも拒否します。
  - 一方、`--out` は普通、repoの中の `config/results/…` です（#1890の `layer2-apply.jsonl` がそうでした）。
  - その結果、共通の親は `/` になり、`path.relative` の結果は `../../../../../../../../../private/tmp/claude-<uid>/-Users-<account>-…/<session>/scratchpad/work` のような形になります。
  - これは絶対pathを `../` で書き直しただけです。#1890で匿名化を必要としたアカウント名とsession idがそのまま残ります。
  - 試験（`judge-tools.test.mjs:442`）は、`work` が `--out` の隣にある場合（`../work`）しか試していません。
- **直し方**：
  - 記録にpathを残さないようにします。たとえば `work: path.basename(work)`、固定の `'<work>'`、または解決したpathのsha256にします。
  - 試験では、`--out` と `--work` を別々の `mkdtemp` に置きます。そして、記録の中に `os.tmpdir()` の要素や `os.userInfo().username` が出ないことを確かめます。

## Medium

### M1　`score` の予定の回が、記録から推定されたままになっている
- **場所**：`pair-judge.mjs:104`・`:228-229`、README（diffの28行目）
- **根拠**：
  - `--reps` を省くと、予定の回は「記録の中の最大の回」になります。
  - 例：`--reps 3` で始めた実行が、2回目の後に上限（exit 4）や利用の制限（exit 5）で止まったとします。全組で3回目が欠けていても、予定は2回と推定され、`complete: true` になります。この状態で `meets` が通りえます。
  - 予定の回はどの記録にも残らないので、後から照合する方法がありません。
  - つまり完了の基準2の「試行の欠けの通過」は、`--reps` を渡し忘れたときにまだ起こります。
- **直し方**：次のどちらかにし、試験を足します。
  - `score` で `--reps` を必須にする。
  - `run` の記録に `plannedReps` を残し、`score` はそれを使う。値が記録ごとに違えば拒否する。

### M2　`--pairs` と `--key` が同じfileかどうかの判定が `path.resolve` の比較だけ
- **場所**：`blind-pairs.mjs:80`・`:84-85`
- **根拠**：
  - macOSの既定のfile systemは大文字と小文字を区別しません。`--pairs out/P.json --key out/p.json` は `path.resolve` では別のpathに見えますが、同じfileです。symlinkのdirectoryを通しても同じことが起こります。
  - この場合、存在の確認を両方とも通り抜けます。その後、対応表（条件名を含む）が組のfileを上書きします。
  - 評価者に渡すfileに条件名が入るので、盲検が壊れます。
  - 試験は `d/./x.json` の場合しか見ていません。
- **直し方**：
  - 2つの書込みを `fs.writeFileSync(f, …, {flag: 'wx'})` にします。同じfileなら2つ目の書込みが失敗し、対応表は書かれません。
  - 加えて、`fs.realpathSync(path.dirname(f))` に `path.basename` を足したもので比べます。
  - 大文字と小文字だけが違う場合の試験を足します。

## Low

1. **video：失敗した呼出しの `rawChoice`・`reason` が残る**（`video-pair-judge.mjs:204`）
   - 終了codeが0以外で `isError` でも、`rawChoice` と `reason` には答えから読んだ値が入ります。
   - `deliberate` は `mine?.rawChoice` と `reason`（`:196`）を「先の判断」として評価者に見せます。無効な票が協議の材料になります。`pair-judge` は `rawChoice` をnullにしているので、2つの道具の扱いも違います。
   - 直し方：`isError` のとき `rawChoice` と `reason` をnullにします。

2. **Codexの版が分からないときの照合**（`pair-judge.mjs:155`）
   - 照合は、版が両方分かるときだけです。今回の `codexVersion()` がnullで、記録には版があるとき、照合なしで再開します。その後の記録には版が残りません。
   - 直し方：Codexでは、今回の版が分からなければ再開を拒否します。少なくとも、片方だけ分かる場合は拒否します。
   - なお、video側はCodexの版を記録も照合もしていません。

3. **評価者の区別にCodexの版が入っていない**（`pair-judge.mjs:99`）
   - `evaluatorOf` は `evaluator/model` だけで分けます。`--codex-model` を指定しない（model null）2つの実行で、CLIの版が違う記録は、1人の評価者として採点されます。
   - 直し方：`cliVersion` を区別に足します。

4. **key に無い id の記録を黙って捨てる**（`calibrationScore` と `calibrationByEvaluator`）
   - 別の組のfileの記録が混ざっても、何も示しません。
   - 直し方：`unknownIds` として出力します。

5. **`--out` のdirectoryが無いと、有料の呼出しを1回無駄にする**（`pair-judge.mjs:266-269`）
   - `callOnce` の後の `appendFileSync` で初めてENOENTになります。直す前からある欠陥ですが、事前の検査に足すのは簡単です。
   - 直し方：呼出しの前に `fs.existsSync(path.dirname(out))` を確かめます。

6. **pair-judge本体の起動判定を試験していない**（`judge-tools.test.mjs:203-206`）
   - 試験は、空のfileで `isMain` 関数を呼ぶだけです。空白を含むpathから `pair-judge.mjs` を実際に起動してはいません。
   - 他の3つの道具は実際に起動しているので、実害は小さいです。
   - `1890/layer3/deliberate.mjs:179` と `build-calibration.mjs:40` には古い起動判定が残ります。どちらも固定の道具として変えない方針で、READMEにそう書かれているので、指摘ではなく記録として残します。

7. **`--record-answer` と `--fable-designation` の違いを再開で照合しない**
   - たとえば答えの文を残さない再開ができてしまいます。その場合、後の `deliberate.mjs run` で拒否されるので、記録が壊れはしません。
   - 直し方：`resumeProblems` に `!!r.answer === recordAnswer` を足すか、照合しないことをREADMEに書きます。

## 確かめた結果、問題が無かったこと

- **評価者の混在**：`calibrationScore` は混在した記録を拒否し、`calibrationByEvaluator` が評価者ごとに分けて採点します。CLIの `score` の出力の形が変わりますが、`deliberate.mjs:130` が読む `layer2-calibration.json` は手で組んだ `evaluators.codex` の形なので、影響はありません。`decide.mjs` は `calibrationScore` を使っていません。
- **欠けた試行**：記録の無いkeyは `missingTrials` に、`rep` が0・範囲外・非整数の記録は `extraTrials` に入ります。予定が0回なら `complete: false` です。`--reps` は `0`・`1.5`・`abc`・空白を拒否します。
- **終了codeが0以外**：Claude・Codexとも選択がnullになります。直す前のcodeなら、stub（Claudeは正しいJSONを出してexit 1、Codexはexit 2）でそれぞれ `A`・`B` になるので、試験は欠陥を捕えます。
- **再開の照合**：sha・モデル・swap・重複を照合します。旧形式の記録は次のとおりです。
  - pair-judgeの旧記録は `pairsSha256` と `swapped` を持っているので、一致すれば再開できます。
  - videoの旧記録は `pairsSha256` を持たないので拒否されます。安全な側に倒れています。
- **text-check**：出力が無い場合は、元のfileの検査より前に `missing` を返します。`keepOriginalLines` を持つのはW7だけで、`build-calibration.mjs` の劣化はW1・W2・W6だけなので、`checkText` が例外を投げる経路は通りません。
- **unblind**：直す前のcodeでは、`constructor` が継承propertyなので「未知」と扱われませんでした。試験はこれを捕えます。
- **9,000件の上限**：idは `P1000`〜`P9999` の9,000通りなので、上限の値は正しいです。ちょうど9,000件でも、idの選び直しは終わります。
- **起動判定**：videoとtext-checkは、引数なしで起動すると0以外で終わるので、空白を含むpathでの試験として有効です。
- **既存の利用者**：`deliberate.mjs` の `callOnce` は、最後の行だけを読む変更の影響を受けます。協議の問いも「最後の行に1つだけ」なので、問いと矛盾しません。`recordsOf`・`makePairs`・`checkText`・`unblind` の挙動は変わっていません。
- **固定のmodule**：`HARNESS_MODULES` は変わっていません（`harness.test.mjs:49` の `NOT_FIXED` に含まれています）。
- **私的情報**：差分 `diff-r1.patch` に、絶対path・アカウント名・メールは見つかりませんでした。ただしH1のとおり、道具が今後書く記録には残ります。
- **汎用化を見送った判断**：妥当です。`decide.mjs` と `deliberate.mjs` は `tools-fixed` などでsha256を固定しているので、変えると再現の照合ができなくなります。次にそれを使う評価も無く、Issueの完了の基準1〜3にも含まれていません。ただし、見送りはIssueに対象として挙がっていたので、READMEだけでなくPR本文かIssueにも記録し、判断者の確認を得てください（review.mdの「完了の基準の照合」）。

---

**判定：条件付き。** H1（相対pathでもアカウント名が残る）、M1（予定の回を推定する）、M2（同じfileの判定が弱い）を直し、試験を足して再レビューを受ければ合格にできます。Lowは同じPRで直すか、直さない根拠を記録してください。
