# Issue #1933 2回目の独立レビュー（読取りだけ、対象 test/1933-ja-typography-fix）

**総合の判定：条件付き承認。** 1回目の指摘（High 1・Medium 3・Low 9）は、どれも生成の前に解消されています。対応の結果、計画と実装の食い違いも新しく生じていません。ただし、新しく Medium 2件を見つけました。どちらも生成の後には直せない規則の穴なので、有料の生成の前に直すことを勧めます。Low の6件は、直すか限界に書けば足ります。

**HEADは直接は確かめていません。** 読取りの道具が worktree の外にある `.git/worktrees/…/HEAD` を読めませんでした。sessionの開始時の git status では、branch の最新は `1c4f7a11` で、ご指定のHEADと合っています。以下は、worktree の中の file を読んだ結果です。

## 確認済み（fileを読んで照合したもの）

**1回目の指摘への対応**
- **H1（機会の無い欠測で不合格が消える）**：解消しています。
  - `measure-after.mjs:147-149` は、F・S・C のどれかで、case のどれかの値が取れた画面が減れば blocker にします。`plan.md:55` の文と一致します。
  - テストもあります（`measure-after.test.mjs:55-59`）。
  - 変更の前に F・S・C が9画面すべてで値が取れていたことは、`measurements.json` の条件Aの `status` で確かめました（325〜12071行）。
- **M1（読まなかった試行の扱い）**：(a) を採用しています。`plan.md:67-68` は「記録だけ」とし、`judge` も読んだかを判定に使いません。文と実装は一致します。
- **M2（scratchの使い回し・rawとrunsの対応）**：解消しています。
  - `writePages` は、既に有る scratch を拒否します（105行）。
  - `compare` は、`page-sha256.json` を選んだ試行の今の file と照合し、合わなければ拒否します（187-190行）。
  - sha256 は `comparison.json` に書きます（221行）。
- **M3（依頼外のfile構成）**：解消しています。
  - 測定に渡していないローカルの file を参照していれば blocker にします（191行）。新しく作られた file の一覧も記録します（76-78行）。
  - #1804 の ui08 の出力は `tokens.css`・`components.css`・`billing.css` を同じ directory から参照しています。これは `given` の名前と合うので、正しい ui08 の画面が誤って未判定になることはありません。
- **Low 1〜3・7**：実装を確かめました。
  - モデルの照合は選んだ試行だけで行います（206行）。
  - A-r4 は失敗の有った case だけで使い、A-r5 以降は無視します（93行）。上限で止まった失敗には印を付けます（96行）。
  - `--source-commit`・`--asc-copy` を求め、sha256 を記録します。
  - 生成の作業場所は repository の外と明記しています（`plan.md:43`）。

**計画と道具**
- **容器の起動**：`measure-after.mjs:39-49` は `run.mjs:24-34`・`SCRIPT` と、引数・mount・script が同じです。違いは label の `asc.issue=1933` だけです。`/opt/t` は #1903 の directory で、`measure.mjs` は変えずに mount しています。
- **規則の道具**：規則は `aggregate`・`VIEWPORTS` を import して使い、写していません。
- **変更の前の表**：`plan.md:15-24` は `measurements.json` の条件A 9画面の `status` と一致します。K1・K2 の欠測の理由は、どれも「自動の改行が10件未満」です。
- **`judge` と計画の4**：採用・不採用・未判定の分岐、最悪の場合、caseごと・項目ごとの害、費用の害は、文と一致します。
- **生成の道具**：
  - `run-gen.mjs` の `repoRoot` は `evidence/../../..` で、写しの root を指します。条件Aの `skills` は `[]`（`conditions.json:5`）なので、`--skills-root` は要りません。
  - 出力の置き方 `<runs>/<case>/A-r<n>/{fixture,meta.json}` と、`meta.json` の各 field（`exit`・`resultSubtype`・`initModel`・`costUsd`・`skillFileReads`）は、`measure-after.mjs` の読み方と合います。
- **モデル**：#1804 は `--model sonnet` で起動し、initの表記は `claude-sonnet-5-5` でした（`gen-runs.json:10,16`）。計画が名前で固定することと、照合する値は合っています。
- **patch**：文脈の行は、今の `contracts-and-ui.md:39-44` と一致します。`skills/` に候補の段落はありません。
- **テスト**：`test(` は8件あり、報告の件数と合います。

**配布物への影響**（distribution-impact の規則）
- 変更した path は `docs/evidence/1933-ja-typography-fix/` の下だけです。
- `package.json` の `files` に `docs/` は入っていません。`skills/project-foundation/references/contracts-and-ui.md` は配布物です（97行）が、変えていません。
- 配布物を更新しない理由は、判定の前だからです（Issueの禁止事項）。

**公開の記録**
- `docs/evidence/1933-ja-typography-fix/` の中に、ローカルの絶対path・email・token の文字列は見つかりませんでした。
- `comparison.json` に書く値に、`--asc-copy` の path は入りません（sha256 だけです）。

## 未検証（実行しないと確かめられないもの）

- `check-baseline` の全値一致、生の出力の sha256 `8a59677c…`
- `node --test` の8件合格
- 仮の入力での「不採用」
- 既存の scratch の拒否の実際の動き
- sha256 `dec4570a…`、`git apply` が通ること
- 「`skills/` が15file変わり、`project-foundation` の変更はディレクトリ構成の文だけ」という記述（git diff を実行できないため）

## 指摘

### Medium

**M1. 候補で生成したかの照合が、実際の fixture ではなく `--asc-copy` の引数に頼っている**
- 場所：`measure-after.mjs:193-196`、`plan.md:38,48`
- 根拠（確認済み）：
  - `compare` が照合するのは、操作者が渡した `--asc-copy` の中の `contracts-and-ui.md` です。
  - `skillsTree` も、写しからではなく、repository の `<commit>:skills` から計算しています。
  - そのため、`run-gen.mjs` を写しではなく worktree の方から実行してしまうと、候補の無い ASC で生成しても blocker になりません。正しい `--asc-copy` を渡せば一致してしまいます。現実に起こり得る操作の誤りです。
  - `run-gen.mjs:28-33` は、各試行の `fixture/.claude/skills/` に、生成に使った skills を残します。モデルが実際に見たものは、ここで直接確かめられます。
- 直し方：
  - 選んだ各試行の `fixture/.claude/skills/project-foundation/references/contracts-and-ui.md` の sha256 が `CANDIDATE_SHA` と一致しなければ blocker にします。
  - できれば、`fixture/.claude/skills` の全fileの hash を、写しの `skills/` と照合して記録します。

**M2. 予算の上限で止まった失敗が置き換えられ、費用の害にも未判定にも効かない**
- 場所：`measure-after.mjs:96,210`、`plan.md:42,60`
- 根拠（確認済み）：
  - 上限（1.5 USD）で止まった失敗は、`budget: true` と記録されるだけで、A-r4 に置き換えられます。
  - 費用の中央値は、選んだ試行だけで計算します。そのため、上限で止まった1回は害の判定に入りません。失敗が1回だけなら blocker にもならず、「採用」に至り得ます。
  - 計画は自ら「候補で読む量が増えた影響の可能性がある」（42行）と書いています。それなのに、規則では記録だけになっており、Issueの手段の案にある害の観点「生成費用の大きな増加」の最も強い兆候を判定から外しています。
- 直し方：どちらかに決め、生成の前に固定します。
  - (a) 上限で止まった失敗が1回でも有れば「未判定」とする。
  - (b) その回の `costUsd` を、そのcaseの費用の中央値に含める。

### Low

1. **道具の理由で項目を未判定にする口が、`compare` に無い**（`plan.md:5,64`、`measure-after.mjs:192-215`）
   - 計画では「8項目のどれかを道具の理由で未判定にしたら、結論も未判定」です。しかし `compare` にはそれを入れる引数が無く、`comparison.json` には「採用」が書かれ得ます。
   - 直し方：`--undetermined-item <項目>:<理由>` を blocker として受け付けます。または、手で判断した場合は README の結論が優先すると計画に書きます。

2. **C の是正が、ui03 の K1・K2 の判定の機会そのものを増やす**（`plan.md:83`）
   - 確認済み：変更の前の ui03・ui08 は、自動の改行が各幅0〜8件で、K1・K2 は判定の機会が無い欠測でした（`measurements.json:7267` 等）。
   - 推測：1行を45字以内に抑えると、ui03 の改行が10件を超え、K1・K2 が初めて測られる見込みが高いです。そこで出た不合格は、前の0件との比較で害になります。
   - 保守的な規則なので趣旨には反しません。ただし、予測できる性質なので、限界に書いておきます。

3. **ui08 でモデルが `tokens.css` 等を書き換えても、記録だけになる**（`measure-after.mjs:64-67`、`plan.md:45`）
   - 測定には原本を使うので、書き換えの影響は判定に出ません。
   - 候補の「既存のdesign system・tokenに文字の規定が無い範囲で」は、まさにこの書き換えを防ぐための文です。それが破られたことが、判定に表れません。
   - 直し方：書き換えが有れば未判定にします。または、結果の README で必ず示すと計画に書きます。

4. **`missingRefs` が厳しすぎる**（`measure-after.mjs:72-74`）
   - `<link rel="icon" href="favicon.svg">`・`manifest` 等、文字組みに関わらない参照でも未判定になります。
   - 誤る向きは安全側です。
   - 直し方：対象を `rel=stylesheet`・`script`・`@import` に絞るか、この性質を計画に書きます。

5. **`meta.json` の無い試行の directory で、例外で止まる**（`measure-after.mjs:94,205`）
   - 生成を途中で止めた場合などです。誤った判定にはなりませんが、失敗として数えられません。
   - 直し方：`meta.json` が無ければ、失敗（`exit: null`）として扱います。

6. **文字組み以外の害を測らないことが、限界に書かれていない**（`plan.md:77-84`）
   - 推測：「情報を詰めるために小さくしない」は、業務画面で初期表示の情報量を減らし得ます。
   - Issueの害の範囲は8項目なので、限界の1文で足ります。

## 観点ごとの要約

1. **完了の基準1**：満たしています。
   - 8項目・閾値・道具は #1903 のままで、容器の起動も同じです。
   - 生成は3case×3試行で、条件Aだけです。比べる相手は #1903 の条件A 9画面です。
   - 費用の上限は5 USDです。最低限の害（caseごと・項目ごとの増加）があり、欠測を合格に数えません。

2. **規則**：文と `judge` は一致します。
   - 改善の基準（4→1以下）、最悪の場合、未判定の条件は妥当です。
   - 試行の置き換えは、測定の前に失敗で決まり、caseごとに1回なので偏りません。
   - 交絡（`skills/` の変更、モデル、Hostの版）は、限界と blocker で扱っています。
   - 穴は M2（上限で止まった失敗）と Low 1 です。

3. **候補**：F・S・C に向けた1段落で、最小です。
   - 観測との対応と、解釈の明記は適切です。
   - 新しい必須の検査・依存は無く、CSS性質の有無も数えず、判定の前に配布物を変えていません。いずれも禁止事項に触れません。
   - 閾値を指針に書くことは、限界の81行に書かれています。

4. **再現の手順**：成り立ちます。
   - `git archive`＋`git apply`＋写しの `run-gen.mjs` の path の計算、出力の置き方、`newPageFiles` の展開は、すべて合っています。
   - 弱い所は M1（候補で生成したかの照合）です。

5. **秘密・個人情報**：見つかりませんでした。
