# 独立レビュー結果：#1933 配布（HEAD 12bdca6f9、base 53f5a8503）

## 判定：**承認**

High・Mediumの指摘はありません。Lowが2件あります。どちらも記録の書き方の問題で、配布物の中身や試験には関係しません。

対象HEADは依頼の値をそのまま使いました。Gitが使えないので、worktreeのHEADが 12bdca6f9 かどうかは自分で確かめていません。

## 指摘

| 重大度 | file:行 | 根拠 | 直し方 |
| --- | --- | --- | --- |
| Low | `docs/evidence/1933-ja-typography-fix/README.md:9` と `:13` | 13行は「この記録の**他の節**は、評価の時点（配布の前）の状態を書いている」と断っています。しかし9行の「是正の候補（candidate/。配布物には入れていない）」は、同じ「状態」の節の中にあるので、この断りが届きません。同じ節の中で、9行は「入れていない」、13行は「当てた」と書いていて、読む人には食い違って見えます。 | 9行は書き換えずに、13行の断りを「この記録の他の箇所（『状態』の『配布物には入れていない』、`candidate/README.md`を含む）は評価の時点の状態」のように広げます。 |
| Low | `docs/evidence/1933-ja-typography-fix/candidate/README.md:5` | 「この候補はまだ配布物に入れていない（`skills/`は変えていない）…別の提出で配布物へ入れる」が、このPRの後は事実と合いません。13行の断りは同じREADMEの中のことしか指していないので、このfileは断りの外にあります。 | 評価の記録なので、このfileは書き換えないのが良いです。上の行の直し方で、13行の断りの対象に入れれば足ります。直さない場合は、PR本文に理由を残してください。 |

## 確かめた結果（依頼の1〜4）

**1. 段落の同一性と位置：問題なし**
- 配布物の42行は、`candidate/contracts-and-ui.patch:7` の追加の行とも、`candidate/README.md:9` の「足す段落」とも、文字が一致します。目で照合しました。
- 位置も同じです。「UI部品とトークン」の最後の段落（40行の「semantic要素…」）の後に空行を挟んで入り、その後に空行と「## 保存・グラフ・ベクトルが必要な場合」が続きます。patchの文脈（`@@ -39,6 +39,8 @@`）とも合います。
- 差分の `skills/` の変更は、この1段落と空行1行だけです。言い換えや他の追加はありません。

**2. byteを固定する試験と、他に更新が要るもの：漏れなし**
- `test/helpers/foundation-skill.mjs:10` の値は `dec4570a…6b`（完全な値）で、`measure-after.mjs:30` の `CANDIDATE_SHA`、`candidate/README.md:42` の値と一致します。
- 古いsha256 `b7725978…` は、`results/` を除いたrepository全体でどこにも残っていません。
- `contracts-and-ui.md` の写しはrepository内に1つだけです（Globの結果）。`.claude/`・`.agents/` に写しはありません。
- `package.json:97` と `src/runtime-files.json:129` は、もとからこのpathを載せています。既存のfileの中身が変わるだけなので、更新は要りません。
- `test/test_project_assets.mjs:250-254` は、package側のsourceと動的に比べるので、期待値の更新は要りません。
- `test_package.mjs` は `foundationHashes` を通して使っているので、これも更新は要りません。
- `skills/` 全体のtree hash（`ddca813c`・`f8d89f40`）を固定している試験・script・srcもありません。

**3. 記録の更新：問題なし（Low 2件を除く）**
- `docs/evidence/README.md` の1933の行は、評価の要約（4→0、害なし、1回目は未判定、追加の測り直しで採用）を変えていません。変えたのは、配布したことの追記と、古くなった「このPRでは配布物は変えていない」を外したことだけです。
- 1933のREADMEも、「結果」「追加の測り直しの結果」などの評価の節は書き換えていません。書き換えたのは「状態」の2行だけです。
- 「release（版の発行）は含まない」は、完了の範囲（releaseを含まない）と合います。
- `PR #__PR__` は依頼のとおり指摘していません。

**4. 規約への適合：問題なし**
- distribution-boundary：変えた `test/helpers/` と `docs/evidence/` は、どちらも `package.json` の `files` に入っていません。
- evaluation-record：生の実行記録は足していません。毎回読む `skills/asc/SKILL.md` も変えていません。ただしこの規則は、PRの記録に「`skills/asc/SKILL.md` の毎回読む部分のbyte数の前後（このPRでは変わらない）」を書くことを求めています。PR本文に入れてください。
- japanese-docs：変えた文書はすべて日本語です。この規則の対象のpath（docs/specs等）は、このPRでは変えていません。
- Issueの禁止事項：新しい必須の検査や依存は足していません。書体名も書いていません（候補のとおり）。
- 完了の基準4（採用と判定した場合だけ配布する）に合います。完了の基準のほかの項目は、Issueの本文を読めなかったので照合していません。PRに閉じるkeywordを付ける前に、`review.md` の「完了の基準の照合」を行ってください。

## 配布物影響

配布境界（`package.json` の `files`、`src/runtime-files.json`）に入る変更pathは、全部で1件です。

- `skills/project-foundation/references/contracts-and-ui.md`
  - 配布物を**更新した**：採用した候補の1段落を足しました。sha256は `b7725978…` から `dec4570a…` に変わります。
  - 利用者のprojectには、release後の資産の更新で `.agent-skill-chain/skills/project-foundation/references/contracts-and-ui.md` として届きます。このPRにreleaseは含まれません。

配布境界の外の変更pathは次の3件です。

- `test/helpers/foundation-skill.mjs`：`test/` は配布境界の除外に入っています。
- `docs/evidence/README.md`：`files` に入っていません。
- `docs/evidence/1933-ja-typography-fix/README.md`：同じく `files` に入っていません。

## 確かめた範囲と、確かめられなかった範囲

**確かめた範囲：**
- 差分の4 fileすべてを、対象worktreeの実物で読みました。
- 候補の2 file（patch と `candidate/README.md`）を読みました。
- 規則のjson（distribution-impact・distribution-boundary・evaluation-record・japanese-docs）を読みました。
- `AGENTS.md` と `skills/asc/references/review.md` を読みました。
- 次の参照をGrepで探しました：古いsha256と新しいsha256、`contracts-and-ui` を参照する箇所、`project-foundation` を参照する箇所、tree hashの参照。

**確かめられなかった範囲：**
- sha256の値（`dec4570a…`）と、byte数（7,774→8,387）。計算できる道具が無いので、実装者の測定の値です。Readでは、行末の空白・改行コード・Unicodeの正規化の違いまでは確かめられません。
- `npm test`・`npm run lint` などの実行。読取りだけの権限なので、実装者の実行の記録で確かめてください。
- worktreeのHEADが 12bdca6f9 かどうか（Gitが使えないため）。
- Issue #1933の本文と、完了の基準4以外の項目。
- `.agent-skill-chain/00_利用案内.md` から参照される `docs/02_品質基準.md` は読んでいません。
