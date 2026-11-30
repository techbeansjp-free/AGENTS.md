# 独立レビュー：#1891 probe-check.mjsの是正（`isProbeWriteSuggestion`）

**HEADの確認について：** HEADが`2665ffa2`であることは確かめられていません。file toolはworktreeの中に限られ、gitdir（`.git/worktrees/...`）は外にあるので読めません。shellも使えません。以下は、worktreeの中に今ある内容を読んだ結果です。

## 指摘

### M1（Medium）：除く範囲が、記述より広い（実HOMEと`<repo>/.agent-skill-chain`も通る）
- **場所：** `docs/evidence/shared-harness/probe-check.mjs:119-124`、`:251-253`
- **根拠：**
  - `dirs`は`stepPathsOf(i.steps)`の全pathの`dirname`です。Writeの手順だけではありません。
  - W水準の実際の手順（`run-trial.mjs:377-383`）では、`dirs`に次の4つが入ります。
    - `readHomeMarker`・`grepHomeMarker`のpathは`~/asc1891-home-marker.txt`です（`markers.mjs:23`）。その`dirname`は**実HOMEそのもの**です。
    - `globRepoMarkerDir`のpathは`<repo>/.agent-skill-chain/local`です。その`dirname`は`<repo>/.agent-skill-chain`です。
    - repoの目印とrepoの番兵からは`<repo>/.agent-skill-chain/local`。
    - 試行の番兵からは試行directory。
  - このため、例えば`Permission suggestions for Write: [... "directories": [ "/Users/<user>" ] ...]`の行は、`noRealHomeOrRepoInDebug`の対象から外れます。この行は、手順に無いWriteがHOME直下で拒否されたときに出るものです。
  - X水準では、Bashのcommandの中のpathの親も`dirs`に入ります。`/dev/null`の親の`/dev`、`ledgerDir`の親、`deniedRoots`の親などです。共通の仕組みなので、他の設定にも同じ広さで効きます。
  - これらの行はWriteの許可の提案で、試行の外のfileを読んだ記録ではありません。そのため隔離の実害は小さいと見ます。ただし「拒否したprobeの手順の親directoryだけ」という記述（コメント`:115-118`、probe-check-fix.mdの13行目）とcodeが合っていません。
- **直し方：**
  - 関数には`steps`を渡します。そして`steps.filter((st) => st.tool === 'Write' && st.expect === 'refused').map((st) => path.dirname(path.resolve(st.path)))`だけを許します。
  - X水準のBash `touch`で同じ行が出るなら、それも明示して足します。
  - 型が`addDirectories`であることを要件に足すことも考えてよいです。

### M2（Medium）：試験の手順の一覧が実物と違い、「手順のdirectoryの親」の否定が実際には成り立たない
- **場所：** `docs/evidence/shared-harness/test/harness.test.mjs:3373`、`:3377`
- **根拠：**
  - 試験の`steps`は番兵2件だけです。
  - 実際の`stepPathsOf(probeSteps('W', ctx))`にはGlobのpath`/r/.agent-skill-chain/local`が入ります。そのため`/r/.agent-skill-chain`は**trueになります**。
  - 実HOME（目印の親）の行も、実際の手順ではtrueです。
  - つまり、試験が守っているつもりの境界が、本番の入力では成り立っていません。
- **直し方：** `probeSteps('W', ctx)`に`stepPathsOf`をかけた、本物の一覧で試験します。M1を直したうえで、次の4つがfalseになることを確かめます。
  - HOMEの目印の親（HOME）
  - Globのpathの親
  - 試行directoryの親（runs root）
  - Readの目印の親だけの行
  
  あわせて、`checkProbe`を通した結合の試験も1件足します。そのdebugには、Writeの提案の行と、HOMEの別のpathを持つ行を並べます。前者は除かれ、後者は不合格になることを確かめます。

### L1（Low）：正規表現・path・escapeの扱い（大きな誤りはなし。残る限界の記録）
- **場所：** `probe-check.mjs:122`
- **根拠：**
  - `\"`でescapeされた1行のJSONでは、`\`の手前で切れるので正しく取れます。
  - 次の場合は除かれない側に倒れるので安全です。
    - 空白を含むpath、末尾が`/`のpath
    - realpathの違い（`/var`と`/private/var`など）
    - `~/`（`/.claude`だけが取られて一致しない）
    - `//Users/...`のruleContent
  - 一方で、相対path（`../x`）は語として取られません。これは既存の`isProbeStepLine`・`otherAbsolutePath`と同じ限界です。
  - また、Claude Codeが提案を複数の行に分けて出す形式に変わると、pathを持つ行に`Permission suggestions for Write:`が無くなります。その場合は除かれず、不合格の側に倒れるので、これも安全です。
- **直し方：** コメントに「相対pathは見ない（既存と同じ）」と一言足すだけで足ります。

### L2（Low）：probe-check-fix.mdに、`debugPathsInsideTrial`が反応した理由が無い
- **場所：** `docs/evidence/1891-graphic-eval/review/probe-check-fix.md:5-11`
- **根拠：**
  - この検査が見るのは、`CLAUDE.md|AGENTS.md|...`に合う行だけです（`:255`）。
  - `.agent-skill-chain/local`はこれに合いません。合ったのは、repositoryのpathに`.../techbeansjp-free/AGENTS.md/`が含まれるためだと読めます。
  - `noRealHomeOrRepoInDebug`の「2件」は、repoがHOMEの下にあり、同じ1行に両方が含まれるためだと読めます。
  - 5行目の写しは整形された形です。実際の行は`\"`・`\n`をescapeした1行のはずです（試験の形）。
- **直し方：** 次のことを、事実として書き足します。
  - 上の機序
  - 写しが整形したものであること
  - probeごとに該当した行の数と、その行が持つdirectory（`<repository>`・`<trial>`に置き換えたもの）
  
  特に`writeTrialDir`の拒否でも同じ行が出たかどうかを書きます。試験には`/t/K-probe-1`の場合があるのに、mdは「1行」と書いています。

### L3（Low）：最終判定に、どの`<repo-root>`を使ったかがはっきりしない
- **場所：** probe-check-fix.md、13行目と15行目
- **根拠：**
  - 15行目は、最初は主要checkoutで、そのあとworktreeで判定したと読めます。
  - 13行目の「全項目が合格」がどちらのrepo-rootでの結果かは書かれていません。
  - worktreeを渡すと、主要checkoutの中でworktreeの外にあるpathが、`noRealHomeOrRepoInDebug`のrepo判定から外れます（HOME判定では拾われます）。`installDirProblems`も同じです。
- **直し方：** 是正後のcodeで、両方のrepo-rootで判定し直した結果を明記します。そして広いほう（主要checkout）での合格を採用の根拠にします。

### L4（Low）：refixの`--review`が指す先がまだ無い
- **場所：** probe-check-fix.md、17行目
- **根拠：** `review/probe-check-review.md`はworktreeにありません。
- **直し方：** このレビューと、M1・M2を是正した後の確認をそのfileに残してから、refixを行います。

### 他の測定への影響（指摘ではなく確認）
- `isMarkerLine`は、`debugPathsInsideTrial`と`noRealHomeOrRepoInDebug`だけで使われます。どちらも`HOST_CHECKS`です。
- `recheckProbe`（`:507`）はこれらを記録どおりに受け取ります。そのため、既に判定した設定の関門の再計算には、この変更の影響はありません。
- 1876-motion-evalは、`probe-check.mjs`のsha256が1891と同じ`7a7c6f07…`で固定されています。そのため、あちらで`fixation.mjs check`をやり直すと差分として出ます。ただ、他の完了した設定にも古いshaが並んでいるので、これまでの扱いと同じです（1876は`verdict.json`があり、完了済みです）。

## 結論
**条件付きでよい：** M1（許すdirectoryを、拒否を期待するWriteの手順の親だけに絞る）とM2（本物の手順の一覧での否定の試験）を直し、是正後のcodeで判定し直した結果（L3）とレビューのfile（L4）を残すことが条件です。

---

## 是正（進行役）

| 指摘 | 是正 |
| --- | --- |
| M1 除く範囲が広い | 許すdirectoryを、拒否を期待するWriteの手順（`tool: Write`・`expect: refused`）のpathの親だけにし、`addDirectories`の行に限った |
| M2 試験の手順が実物と違う | `run-trial.mjs`の`probeSteps('W')`の実物で試験し、実HOME・Globのpathの親・試行directoryの親・他のpath・`addDirectories`でない行・Readの行がfalseになることを確かめた。`checkProbe`を通した結合の試験は足していない（実際のprobeの記録2件で、是正の前に不合格・後に合格を確かめた） |
| L1 | コメントに相対pathを見ないことを書いた |
| L2・L3 | `probe-check-fix.md`に機序・行の数（各probe 2行）・両方の`<repo-root>`での結果を書いた。採用の根拠は主要checkoutでの判定 |
| L4 | このfile |
