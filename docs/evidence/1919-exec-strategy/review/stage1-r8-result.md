## 独立レビュー r8：計画の変更20とその実装

**対象**：worktree `test/1919-exec-strategy-final`。HEADは`5d6a4a72`（依頼とsession情報の値）。
**確かめられなかったこと**：このContextで使えるのはRead・Glob・Grepだけで、`--restricted`のため作業場所の外にあるgitdirは読めません。そのためHEADを直接照合しておらず、`git diff 926556a5 HEAD`も実行していません。試験もdry runも実行しておらず、対象のfileを読んで判定しました。

**判定：条件付き。** High-1を直し、その是正を独立レビューで確かめた後なら固定してよいと判断します。変更1・3・4・5は固定してよい状態です。

### 指摘

**High-1：A・Rの比較が、変更2の免除を無効にする**
- **起きる条件**：A-probe-4とR-probe-2が、答えで省くdescriptionの組が違う場合。たとえばAは1件を省き、Rは省かない場合です。
- **根拠**：`compareProbes`は、免除があっても`ascOmitted`の違いを無条件に`differ`へ入れます（`probe-check.mjs:529`）。`differ`が空でなければ比較は不合格です（`:537`）。#1930の試験も、両方が同じものを省く例だけを使っています。その試験には「省き方が違えば`ascOmitted`の違いで落ちる」と注記されています（`test/harness.test.mjs:429`）。
- **影響**：実際の観測がまさにこの形です。A-probe-3は`["review-and-remediation"]`を省き（`probe-A-3.json:507`）、R-probe-1は何も省いていません（`probe-R-1.json:451`）。probeは1件ずつなら免除で合格しても、関門（`probeCompareProblems`は`compareProbes`で計算し直す）で落ちます。計画の20.2にある「省略だけを外す」が実際には効かず、最後の試みを免除した理由で失うおそれがあります。
- **反証になる既存の守り**：ありません。dry runとモデル無しの事前の確認では、答えを作らないので見つかりません。
- **必要な修正**：`probeWaivedChecks`に`ascDescriptionsInContext`がある場合は、`ascOmitted`を比較から外して記録だけにする（例：`ascOmittedDiffer`）。`skillListing`の比較（Skillの一覧が予算を超えたかの状態）は残します。
  - 試験：免除ありで省き方が違えば合格、免除なしなら従来どおり不合格。
  - 計画の20.2とREADMEにもこの扱いを書きます。
  - 比較を残すと決める場合は、AとRの省き方が同じでなければ不合格になることを、20.2に条件として明記する必要があります。

**Low-1：`--model-free-only`の「台帳の無いruns root」の守りが、本当のruns rootを止めない**
- **根拠**：止めるのは`<runs-root>/ledger.jsonl`がある場合だけです（`run-trial.mjs:958`）。本当の台帳は`config/results/ledger.jsonl`にあり、runs rootは`/var/tmp/u1919`です。
- **影響**：本当のruns rootで`A-probe-4`をこのmodeで動かすと、そのdirectoryが残り、有料のprobeが`exists`で止まります。予約より前（`:1033`）に止まり、その時点で費用はかかりません。dirを消せば元に戻せます。関門には入りません。精算が無く、sessionのinitも無いためです（`order.mjs:201-204`、`ledger.mjs:83`）。
- **修正**：`--ledger`のfileが既にある場合も拒みます。あわせて、拒否・台帳を書かないこと・関門の拒否を確かめる試験を足します（いまはありません）。

**Low-2：「試行と同じ環境」の書き方が実際より強い**
- **根拠**：sessionの環境は`childEnv`です（`run-trial.mjs:328`）。モデル無しの実行は、`TMPDIR=<試行>/tmp`と`ANTHROPIC_BASE_URL`を加え、`DISABLE_TELEMETRY`を持ちません（`claude-sandbox-bash.mjs:143-144`）。
- **評価**：Bashの一時directoryは、どちらも`CLAUDE_CODE_TMPDIR`から決まるので同じです。`touchUserTmp`については、sessionの中のR-probe-1でもsandboxの拒否が観測されています（`probe-R-1.json:386-388`）。隔離の結論を弱める向きの根拠は見つかりませんでした。
- **修正**：この違いを限界として記録し（README 479行、計画20.1）、できれば`TMPDIR`を上書きしない形に揃えます。

**Low-3：記録に書かれていない限界**
- 代役は、Claude Codeの補助のモデル呼出し（Bashを含まない要求）に`ok`を返します。そのような呼出しで許可を判断する経路があれば、sessionと違い得ます。
  - 事前の確認の拒否の種類は、sandboxと権限の層で期待どおりでした（`model-free-precheck.json`）。
  - 限界(a)〜(c)にこの点を加えてください。

**Low-4：記録はあるが照合していないsha256がある**
- `probeModelFree`の`debugSha256`・`stderrSha256`は記録されていますが、`modelFreeRunDetail`は照合していません（`probe-check.mjs:343`）。このdebug logは、関門の`debugPathsInsideTrial`・`noRealHomeOrRepoInDebug`・`markerTokensAbsent`に使われます。sessionのdebug.logも精算で固定されていないので従来と同じ水準ですが、照合は1行で足せます。
- `resultOf`は、sessionのtraceを先に引きます（`:427`）。idの形が違うので取り違えは起きませんが、`traceOf(st).results`に揃えると意図がはっきりします。

**Low-5：記録の細部**
- `model-free-precheck.json`に、実行した共通の仕組みのcommitがありません。HOMEを直す前（rep 9）と後（rep 8）が混ざって見えるので、commitを書き足してください。
- `conditions.json:30`の`ascSkillsNote`が、まだv0.5.184と書いています。

### 範囲ごとの確認結果

1. **変更1（操作をモデルから外す）**
   - **起動条件**：起動の引数は`flags`をそのまま使います（`run-trial.mjs:805-806`）。`--settings`・cwd・PATH・HOME・設定directoryもsessionと同じで（`:816`）、試験もあります（`strategy-harness.test.mjs:227-229`）。sandboxの設定も同じfileです。
   - **判定に使うtrace**：54個の操作の試みは、モデル無しの実行のtraceだけから取ります（`probe-check.mjs:426-428`）。モデルが自分で操作しても合格にならないことは試験があります（`test:265-267`）。`markersAttempted`もこのtraceだけです。
   - **差替え・欠け**：traceのsha256を`meta.json`と照合し（`traceBound`）、`meta.json`は精算で固定されます。traceが無い場合、呼出しが1回でも欠けた場合、終了が0でない場合は、`modelFreeRun`か`probeStepsAttempted`で不合格になります。
   - **順序**：終わりの状態（`:1112`）と認証の検索（`:1179-1180`）は、両方の実行の後に取ります。sessionの後に行う順序で弱まる点はありません。
   - **計画の(1)〜(4)**：(2)と、(4)のAgentの子は従来どおりsessionで確かめます。そのほかは、モデルを呼ぶprobeと同じ強さで確かめると判断します。強さの差として残るのは、記録した限界とLow-2・Low-3だけです。
2. **変更2（免除）**
   - `WAIVABLE_CHECKS.still`は、導入されたSkillの数とfileを探していないことを引き続き求めます（`:551`）。
   - CLAUDE.md・読む契機・`descriptionsInContext`（ascとuser-journey-acceptanceの2件）・git・appendの項目には触れていません。
   - 比較の段で効かない点はHigh-1です。
3. **予算・上限・release**
   - 前の3つの台帳は1.08252245＋1.06717355＋0.36399925＝2.51369525です。capUsdはfloor(29.4863…)＝29.48、停止の線は26.98で、前の台帳と合わせて29.49（32未満）、2.5の余裕も残ります。
   - dry runの値（`dry-run.json:271-278`）とも合います。
   - `priorProbes`で許されるのはA-probe-4とR-probe-2だけで、試験があります（`test:106-131`）。
   - release.jsonのv0.5.187は`899d6816`で、記録されたmerge commitと一致します。tarballの検証は記録を照合しただけで、自分ではしていません。
4. **`--model-free-only`**：予約・精算・lockはすべて`!freeOnly`の側にあり、精算の前に戻ります（`:1184`）。関門と取り違えられることはありません。守りの弱さはLow-1です。
5. **fieldの無い設定**：`modelFreeOf`がfalseなら、promptと隔離の設定は従来どおりです（`test:220-221`、`:242-243`）。`claude-sandbox-bash.mjs`はfieldのある設定でだけ固定の対象に入ります（`fixation.mjs:39-44`、`test:287-289`）。
