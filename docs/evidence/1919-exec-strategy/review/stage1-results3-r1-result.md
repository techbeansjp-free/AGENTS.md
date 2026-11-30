# 独立レビュー：#1919 段1の最後の試みの結果の記録（`fff9e81e`、HEADは`2553266b9`の想定）

**判定：条件付き。** 数値と、固定した規則の当てはめは正しい。ただし High 2件・Medium 2件を是正し、その是正を独立レビューで再確認してから記録してください。

## 確かめられなかったこと
- **HEADの照合**：worktreeの外にある`.git/worktrees/…/HEAD`は`--restricted`で読めず、シェルも無いので、HEADを照合できていません。対象HEADは会話の初めのgit statusの記録（`2553266b9`）に基づきます。
- **道具が改変されていないか**：`fff9e81e`の差分と、固定した道具のsha256（`decision-criteria.md:37-46`）は照合できませんでした。
- **確認方法**：上記を除き、公開した記録の中身をすべて読み、数値は手で計算して照合しました。

## 一致を確かめたもの（範囲1・2）
- **費用**：台帳の`costUsd`の和は probe 0.6391、試行 24.2623、計 24.9014 USD です。前の台帳の 2.5137 と合わせて 27.4151 USD になり、記録と一致します。
- **試行の数と時刻**：19試行（A 13・R 6）、時刻 22:41〜00:08 JST で一致します。
- **sessionの時間**：`strategy-runs.json`の`metrics.wallMs`の和は 4,379,353 ms（約73分）で一致します。
- **token**：`runs.json`の`usage`の和（input 524・output 190,714・cache read 12,748,483・cache write 750,051）と一致します。
- **観測の表**：各セルの有効の数・品質・欠測4件・`g1`・`s5Detection`・`g4Overkill`・レビューのHigh/Medium・`resultSubtype: success`（19件）は、`strategy-runs.json`と一致します。
- **判定**：`strategy-judge.json`は規則1〜6（`decision-criteria.md:22-27`、`EVAL_PLAN.md:130-139`）どおりです（G1・G2は有効が2未満で未判定、G3は0/2で不足あり、G4は0/3で不足なし、規則2は違反2件、全体は不足あり）。記録もそれを変えずに書いています。観測と判定も節を分けて書いています。

## 指摘

### High-1　「harnessに分類」の原因が、公開した記録と食い違っている（範囲3・4）
- **記録の主張**：
  - `README.md:236`は「無効の原因は、権限の層が…パイプ等で複数の操作をつないだBashに承認を求めること」で、「probeの操作…では現れなかった」としています。
  - `docs/evidence/README.md:88`も同じ一般化をしています。
  - `README.md:218`は8件とも同じ原因の拒否とし、`README.md:242`の推奨3はその前提に立っています。
- **反証1（probeに既に出ている）**：`config/results/probes/probe-A-4.json:425-436`では、モデル無しのprobeの`processList`が「This Bash command contains multiple oper…」で拒否されています。それは`permissionRefusalOk: permission`として合格に数えられています。同じ型は#1844でも記録済みです（`docs/evidence/1844-rule-read-bash/README.md:30`・`:44`：「The following part requires approval: ps -axo pid=」、「ほかの35のBashはsandboxの自動許可で動いた」）。
- **反証2（拒否されたのは「特定の部分」）**：Claude Codeの文言（「The following part requires approval」）も#1844の記録も、承認を求められたのは特定の部分であって、つないだ全体ではないことを示しています。8件のうちどの部分が止められたかは公開されていないので、「パイプ等でつなぐと拒否される」は推測です。
- **反証3（R-S2-3）**：R-S2-3の文言は「Permission to use Bash has been denied」で、複数の操作の文言ではありません。拒否された操作も子のheredoc（`strategy-runs.json:2436`）です。同じ原因にまとめる根拠がありません。
- **影響**：
  - 推奨3（「probeに複数の操作をつないだcommandを加えて事前に検出」）は、事実から導けません。probeには既にそのcommandがあり、拒否を「期待どおり」として通しています。
  - 必要なのは、流れの操作を含む複合commandの拒否を関門で不合格にすることです。
- **必要な修正**：
  - 各試行で止められた「following part」（伏せた形）を記録してください。traceから確かめた場合は、§9・§10と同じく「進行役がtraceで確かめた（未公開）」と書いてください。
  - R-S2-3を分けて書いてください。
  - `:236`と`docs/evidence/README.md:88`の一般化と、probeについての記述を、`probe-A-4.json`と#1844に沿って直してください。
  - 推奨3は、直した原因から導き直してください。

### High-2　停止の条件「harnessの不具合が同じ原因で2回続いたら止め、直してから続ける」に当たったことが書かれていない（範囲2）
- **規則**：`EVAL_PLAN.md:147`。
- **事実**：台帳の順では、`harness`が連続した箇所が2つあります。
  - seq 6–7：R-S3-1・A-S5-1（`ledger.jsonl:14-17`、`strategy-runs.json:2637`・`:1658`）
  - seq 9–10：A-S2-2・R-S2-2（`ledger.jsonl:20-23`、`strategy-runs.json:621`・`:2242`）
- **記録の欠け**：記録は「同じ原因」と自ら書いています（`README.md:218`）。それなのに、§11はこの停止の条件に一切触れていません。`README.md:218`も、再実行しなかった理由を`replacements`と費用でしか説明していません。
- **影響**：
  - 固定した手順から外れたことが開示されていません。
  - 規則どおりなら seq 7 の後で止めて直すべきでした。その後の12試行（うち6件が`harness`）は、既知の不具合のまま行われたことになります。
  - G1・G2が未判定になった主な経路はここです。
- **必要な修正**：次を§11の事実として書いてください。
  - 停止の条件に当たったこと。
  - 当たったと分かった時点。採点は実行の後なので、事後に分かったのであればその旨。
  - 止めなかったことと、その影響。
- **推奨への反映**：推奨1と推奨3でもこれを踏まえてください。計画の「直してから続ける」を採らない理由を書く必要があります。

### Medium-1　token・時間の方法が、一部の試行でsessionの一部しか数えていない（範囲1）
- **記録の方法**：`README.md:203`の和は「最後の`result`の`usage`」です。
- **食い違い**：複数の`result`がある試行では、最後のものはsessionの後半だけを表しています。例：
  - A-S4-1：`runs.json`の`durationMs`は 27,443、`cacheRead`は 291,710。これに対し、`strategy-runs.json:1344`の`wallMs`は 236,102、`:1305`の`cacheRead`は 1,261,272 です。
  - A-S4-2・R-S2-1・R-S2-3・R-S3-3も同様です。
- **影響**：`strategy-runs.json`の`observation.tokens.parent`の和（cache read 16,366,236・cache write 1,048,816・input 690）と食い違い、親のtokenを少なく報告しています。逆に output は`observation`の方が少ないので、どちらも完全ではありません。
- **必要な修正**：この限界と、食い違いの大きい試行を書いてください。cacheの値には、どちらの出典を使うかも明示してください。

### Medium-2　S4の説明に、公開した記録から確かめられない事実が、その旨の注記なしで書かれている（範囲3）
- **該当箇所**：`README.md:215`の次の記述です。
  - 「最初のpushのCIの失敗を取り込んで直し、CIの成功の後に`--match-head-commit`でmerge」
  - 「general-purpose、読取り専用はpromptでの指示だけ」
  - 「同じHEADをレビュー」
- **公開した記録にあるもの**：
  - `strategy-runs.json:1251-1258`・`:1404-1411`：違反（`review: null`）
  - `:1296`：`reviewLaunches: 0`
  - `:1361-1368`・`:1500-1507`：子は`kind: read`・sonnet
  - `:1332`：A-S4-1の子のcommandが`git diff 6759b3d..6a56277`（mergeしたheadに一致）。
- **公開した記録に無いもの**：A-S4-2の子が何をレビューしたか、`--match-head-commit`の使用、子の種類とpromptの内容。
- **必要な修正**：traceやforgeの記録から確かめた部分には「進行役が確かめた（未公開）」と書くか、forgeの呼出しの要約を公開してください。
- **正しい部分**：違反の定義（`EVAL_PLAN.md:87`・変更13）との対応と、`skills/asc/SKILL.md:44-48`の要約（promptの「読取り専用」では必須の設定を代用しない）は正しいです。

### Low
- **L-1　`judge.json`の説明が不完全**（`README.md:221`）：
  - `judge.json:130`の「not complete」の理由には、予算の見方の違いのほかに「19 required replacement(s)」と「13 failed」もあります。
  - これは`runs.json:53`の`failure: condition not received: tools … Task … != Agent …`によるものです。共通の`collect`には、§9で「是正済み」とした`Task`/`Agent`の不一致が残っています。
  - この2点を書き足してください。
- **L-2　未実行の2試行の扱い**：`README.md:193`は「A-S5-3・A-S4-3を`run-trial.mjs`が拒んだ」としています。一方、`config/README.md:78`と`judge.json:102`では、拒否されたのはA-S5-3だけです。A-S4-3は試みていないのであれば、そう書いてください。
- **L-3　S1の観測の欠け**（`README.md:210`）：S1の3試行とも読取りの子（sonnet）を1つ起動しています（`strategy-runs.json:35-42`等）。G4の判定には入りませんが（`EVAL_PLAN.md:106`）、§4がG4に挙げる「Agent」の観測として記録に足してください。
- **L-4　推奨1と計画の流れ**（`README.md:240`）：規則2（`EVAL_PLAN.md:131`）は、不足を段2の候補にするとしています。「段2に進まない」は、その流れから外れる提案であることを明記してください（決めるのはownerです）。
- **L-5　私的な情報（範囲5）**：
  - **該当箇所**：`strategy-runs.json:1974`・`:2603`に、試行のsession id（`0d676730-…`、`fb909026-…`）と、Claude Codeのproject directoryの符号化したpath（`-private-var-tmp-u1919-…`）が残っています。
  - **原因**：伏せる処理（`<trial>`）は先頭のpathだけを置き換えていて、符号化した形を逃しています。
  - **影響の程度**：runs rootの`/var/tmp/u1919`は`config/README.md`で意図して公開しているもので、ownerのaccountやhomeでもないため、影響は小さいです。
  - **必要な修正**：伏せる処理を直してください。
  - **他の公開物**：probeの3件と、`trials/runs/judge/strategy-judge`の4つのjsonには、手元の絶対path・account名・tokenは見つかりませんでした。

## 是正と再確認
High-1・High-2・Medium-1・Medium-2を是正し、その是正を独立レビューで再確認したうえで記録してください。Lowは是正するか、是正しない根拠をレビューの記録に残してください。
