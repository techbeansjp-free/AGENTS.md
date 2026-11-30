# 独立レビュー r9：r8の是正の再確認

**判定：固定してよい。** High-1の是正は正しく、計画20.2の免除が比較の段でも効くようになりました。Low-1・Low-4の是正にも新しい欠陥は見つかりませんでした。Low-2・Low-3・Low-5の記録は事実どおりです。新しい指摘は、固定を妨げないLow 1件だけです。

## 確かめられなかったこと
- **HEADを照合していません。** このContextで使えるのはRead・Glob・Grepだけです。gitdirは作業場所の外にあり、`--restricted`のため読めません（`.git`のfileは`.git/worktrees/20261130_214346-1919-exec-strategy-final`を指しています）。そのため`git diff 5d6a4a72 cbafd9f5`も実行していません。作業場所にある現在のfileを読んで判定しました。
- 試験も実行していません。進行役の記録（strategy-harness 19件合格、#1930の3件合格）に頼っています。

## 範囲1：High-1（`compareProbes`）
- **免除のある設定**：`ascDescriptionsInContext`が免除されていれば、`ascOmitted`の違いは`differ`に入らず、`ascOmittedDiffer`に記録されるだけです（`probe-check.mjs:536-539`、`:547`）。A-probe-3とR-probe-1のように省き方が違うだけなら、比較は落ちません。試験もあります（`strategy-harness.test.mjs:300-302`）。
- **他の事実の比較**：`skillListing`（`:532`）と、`nonAscSkills`・`builtinPlugins`・`gitLine`・`model`（`:528-530`）は従来どおり比べています。`skillListing`の試験は`:310`です。
- **免除の残りの条件**：各probeの合否は`probePass`で決まり、`WAIVABLE_CHECKS.still`がSkillの数（`entries === expected`）とfile探索なし（`lookedUp === 0`）を引き続き求めます（`:544`、`:560`、`:578`）。fileを探したprobeが落ちる試験は`test:307-308`です。弱まった点はありません。
- **`order.mjs`の`probeCompareProblems`との整合**：関門は、設定の`conds`を使って計算し直します（`order.mjs:211`）。比べるのは`pass`と`differ`で、どちらも同じ規則で計算されるので食い違いません（`:213`）。`ascOmittedDiffer`自体は照合していませんが、元になるprobeごとの`ascOmitted`は`FACT_KEYS`で照合されています（`order.mjs:232`、`probe-check.mjs:598`）。そのため記録だけの値として足ります。
- **免除の無い設定**：従来どおり`differ`に`ascOmitted`が入り、`ascOmittedDiffer`は出力されません（`test:303-305`）。
- **#1930の設定**：両方のprobeが同じものを省くので、`pass`と`differ`は変わりません。出力に`ascOmittedDiffer: false`が1つ増えるだけで、関門はこれを見ません。

## 範囲2：Low-1・Low-4
- **Low-1**（`run-trial.mjs:960`）：既にある`--ledger`のfileと`--run`を拒みます。この判定は、directoryを作るより前（`:1035`以降）にあります。試験は`test:314-325`で、拒否されること、何も作られないこと、終了コード3を確かめています。
  - 新しい台帳のpathを渡して本物のruns rootで実行すると、`<runs root>/ledger.jsonl`が無いので、この守りは止めません。
  - ただしそれは計画20.1の手順（「台帳を持たない別のruns root」、`EVAL_PLAN.md:209`）で禁じられています。止まっても費用はかからず、directoryを消せば元に戻せます。r8で求めた修正の範囲は満たしているので、指摘にはしません。
- **Low-4**：
  - `debugBound`は、記録の値がnullでなく、fileのsha256と一致することを求めます（`probe-check.mjs:345`）。
  - `stderrBound`は、nullどうしなら一致として扱います。記録（`run-trial.mjs:818-820`）と読み取り（`probe-check.mjs:640`）は、fileが無ければどちらもnullになる同じ規則なので、矛盾はありません。
  - この2つは`modelFreeRunOk`の条件に入っています（`:351`）。試験は`test:275-280`です。
  - `resultOf`は、呼出しの出たtraceから結果を引くようになりました（`:430-431`）。idが重なった場合はモデル無しの実行のtraceが先に選ばれますが、idの形が違う（`toolu_fake<n>`）ので実害はありません。

## 範囲3：Low-2・Low-3・Low-5の記録
- **Low-2・Low-3**：計画20.1の(d)・(e)（`EVAL_PLAN.md:208`）とREADME（`README.md:484`）が、r8の根拠どおりに書かれています。
- **Low-5**：
  - `ascSkillsNote`はv0.5.187になっています（`conditions.json:30`）。
  - `harnessCommit`（`model-free-precheck.json:314`）は、`note`（`:5`）のrep 9とrep 8の説明、およびcommitの履歴（5d6a4a72でHOMEを直した）と矛盾しません。
  - rep 8を実行したのがcommit前の作業ツリーだった点は、記録の文言に頼っています。gitで照合はしていません。

## 指摘

**Low-1：#1930の試験の注記が古い**
- **根拠**：`test/harness.test.mjs:429`に「省き方が違えば`ascOmitted`の違いで落ちる」とあります。しかしHigh-1の是正の後は、免除のある設定では落ちません。
- **影響**：コメントだけで、振る舞いや合否は変わりません。
- **修正**：「免除が無ければ」と限定するか、r8のHigh-1の試験（`strategy-harness.test.mjs:296`）への参照に替えます。固定の前でも後でもかまいません。
