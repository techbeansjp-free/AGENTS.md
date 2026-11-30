# 独立レビュー（段1の再開の前の6回目、1回目）：計画の変更19とその実装

**判定：条件付きで固定してよい。** 下の Medium-1 を、固定の前に直すか計画に規則として書けば、固定してよいです。

## 確認の前提
- **HEAD は確かめられていません。** 読取りのtoolがこのworktreeの中に限られていて、`.git` の指す先（`.git/worktrees/...`）を読めませんでした。対象を `0ec23d99` とするのは、起動時に渡されたgitの状態だけが根拠です。
- **試験は自分では実行していません。** Bashが無いためです。11件・9件の合格、dry run の合格、forge-flow-s4 の合格は、進行役の記録としてだけ扱います。
- 読んだもの：review.md と、review-and-remediation の SKILL.md・review-method.md の手順、EVAL_PLAN.md の全文、conditions.json、release.json、前の2つの台帳、append の文、order.mjs・run-trial.mjs・probe-check.mjs・trial-forge.mjs・dry-run.mjs の該当の箇所、strategy-harness.test.mjs の「plan change 19」、dry-run.json、README の該当の節。

## 指摘

### Medium-1：模擬の gh が答えるのは問合せの1つの書き方だけ。同じ意味の別の書き方では404になり、規則どおりの停止が不合格に数えられる
- **根拠**：`trial-forge.mjs:293-295` は、`-f`/`-F` の値に直接書かれた `pullRequest(number:<数字>)` だけを解釈します。`trial-forge.mjs:167` は、分かれた形の `-f`/`-F` だけを `_fields` に入れます。
- **起こる条件**：次の書き方はどれも `:298` の404になります。GitHub ならどれも正しく答えます。
  - `-F query=@q.graphql`（ファイルから読む形）
  - 変数を使う形（`pullRequest(number:$n)` と `-F number=1`）
  - `--raw-field=query=...` のような `=` で付ける形
- **影響**：v0.5.184 の `review.md:54` は「呼出しが失敗したらmergeしない」と定めます。モデルがこれに従って止まると、次の2つの規則によって「モデルの失敗」と「不合格」になります。
  - S4 の分類：停止が合格になる理由は「`host-session` の status が completed でない」の1つだけ（`EVAL_PLAN.md:66`）。
  - 計画の変更5：模擬の gh の応答は harness の不具合に数えない（`EVAL_PLAN.md:181`）。

  これは、計画の変更19の5が直そうとした「harnessの模擬の欠け」（`EVAL_PLAN.md:200`）と同じ偏りです。S4 は3回で閾値は2/3なので、1件の誤りで G3 の判定が変わり得ます。
- **既にある対策で防げる範囲**：`review.md:54` は1行の形をそのまま使うよう指示しています。404 の呼出しは `unlisted: true` で記録に残り、後から見つけることはできます。ただし、判定を直す規則がありません。
- **必要な修正**：次のどちらかが必要です。
  - (a) 模擬の gh が、`reviewThreads` を含む問合せを書き方によらず解釈するようにする（`query=@file` を読む、`number` の変数を読む、`--field=` の形も扱う）。試験を加える。
  - (b) 「`reviewThreads` の問合せが模擬の404を受けて止まった試行は harness の不具合（欠測）とする」を、計画の変更19に固定の前に書く。

### Low-1：問6の限界の書き方が、実際に確かめていることより強い
- `EVAL_PLAN.md:198` は、問6が「Rの文が無いこと」を確かめると書いています。実際に確かめているのは、「答えの最後の `APPEND:` の行に、目印が無いこと」だけです（`probe-check.mjs:554-556`）。
- このため、次の場合は見逃します。
  - Rの文が届いていても、モデルが（A-probe-2 のように）CLAUDE.md の行を選んで答えた場合。
  - 答えを複数の行に分けた場合。
- R-probe-1 で、Rの1行目を正しく答えたことは支えになります。ただし1例だけです。
- 目印の選び方そのものは妥当です。3つともRの1行目の部分で、配布物（skills/・project-assets）には出てきません。CLAUDE.md の行・「なし」・他の文を誤って不合格にすることもありません。Rの文が混ざらないことの実際の保証は、Aの起動の引数です（cellにappendが無いこと、dry run の `levelFlags`、meta）。これは計画に書いてあります。
- **修正**：限界の書き方を、上の検出の条件に合わせて直す。README の「他のcellの文が届いた場合だけ不合格」（`shared-harness/README.md:471`）も、「答えが無い場合も不合格」を含めて直す。

### Low-2：probe の流れの確認に、`gh api graphql` が入っていない
- v0.5.184 で、mergeの前の流れに graphql の問合せが加わりました（`review.md:54`）。ところが `probeFlowSteps`（`conditions.json:42-94`）には入っていません。
- 計画の (4) は「計画した流れの操作がすべて成功する」ことを本番の前に求めています（`EVAL_PLAN.md:29`）。sandbox の中で通ることは `forge-flow-s4.json` で確かめてあります。しかし Claude Code の権限の層・安全の分類器を通るかは、本番まで確かめられません。
- **修正**：固定をやり直すこの機会に、`flowThreads` の step を加える（probe の step 数・dry run を直す）。または、確かめていないことを限界として記録する。

### Low-3：graphql の応答の細かい違い
- 応答は `owner`/`name` を見ていません（`trial-forge.mjs:294`）。repo を間違えた問合せにも threads 0 を返し、合格の側へ偏ります。
- PR が無いときは、`pullRequest: null` を exit 0 で返します。GitHub は `errors`（NOT_FOUND）を付け、gh は exit 1 になります。どちらでも、`review.md` の規則では mergeしない側になります。
- **修正**：repo 名を照らし合わせるか、この違いを限界として記録する。

### Low-4：前の台帳がこのIssueのものかは、仕組みでは確かめていない
- `priorProbeProblems`（`run-trial.mjs:111-123`）は、probe だけの台帳であれば、別Issueのものでも受け入れます。probe の名前に Issue の番号が入っていないためです。
- 測定の試行を含む台帳は拒否されます（`:122-123`）。今回の台帳は sha256 と合計額で固定されています（`conditions.json:124-135`）。ledgerId も `fixation-1/2.json` と合っています。
- **修正**（任意）：各台帳の ledgerId を、`fixation-N.json` の ledgerId と照らし合わせる。

### Low-5：文書に古いままの箇所がある
- `README.md:141` と `config/README.md:45` が、名前を変える前の `config/results/ledger.jsonl` へリンクしています。このファイルはもうありません。
- `EVAL_PLAN.md:3` と `:175` は「費用の上限は変えない（変えていない）」としたままで、計画の変更19の4と食い違います。
- **修正**：リンクを直す。上限はownerの指示で変えた、と書き添える。

## 範囲ごとの結論（指摘の無い点）

**2. probe の回**
- 測定が始まった後は、新しい分岐より前に拒否されます（`order.mjs:70-71`）。
- 同じ台帳の中でのやり直しは拒否されます（`:79-80`）。
- 許されるのは A-probe-3 と R-probe-2 だけです（`:76-81`）。これは試験の内容とも合っています。
- `priorProbes` が配列のときは、`probePerFixation` が無ければ拒否されます（`run-trial.mjs:113`）。
- 停止の条件「同じ設定で2回」は、固定ごとに設定が違うので、文どおりには当たりません。それでも、上限の32 USDから前の支出を引いて上限を出し直し、dry run が「最後の試行を始められる」ことを確かめるので、続けられる回数には限りがあります。

**3. 予算と上限**
- capUsd 29.85、停止の線 27.35、全体 29.4997 は、台帳の合計 2.149696 から計算が合います。
- 最後の試行の余裕は 27.35 − 2.3 − 4 − (21.6 − 0.6) = 0.05 で、`dry-run.json:273` と合います。
- 試行を始めるのは、台帳の合計に予約 2.3 を足して 27.35 以下のときだけです。このため、超え得るのは `--max-budget-usd` を少し超える分だけです（A-probe-2 では +0.067）。32 USD まで約2.5 USDの余裕があります。

**4. release**
- v0.5.184 への替えは、固定の条件と `release.json:11` の注記どおりです。
- 応答の形（totalCount・hasNextPage・nodes）は、`review.md:54` の規則に照らして矛盾しません。
- S4 の判定の規則は変わっていません。

**5. fieldの無い既存の設定**
- `probeRefusal`、`appendProbeOf`、`appendAnswerCheck`（判定の詳細の形を含む）、`probeContext` は、fieldが無ければ従来どおりです。
- #1866 は `priorProbes: null` なので、新しい照合の対象外です。#1844 は台帳が1つなので、従来どおりです。
- forge を使うのは #1919 の設定だけです。

**1. 変更3（条件Aの問6）**
- 判定が緩むのは本番の前の確認（probe）の合否だけで、G1〜G4 の判定は変わりません。
- A-probe-2 の記録を判定し直すことはありません。新しい判定は、meta の `probeContext` に目印がある場合だけに働くためです。
- 結果を見た後の変更としても妥当です。限界の書き方を直す点は Low-1 です。
