# 段1 r5 独立レビュー：r4の是正だけの再確認

**判定：固定してよい。** r4のHigh-1は解消していて、新たな後退も見つかりませんでした。Lowが2件ありますが、どちらも固定を止めるものではありません。

## 確認できたこととできなかったこと
- **HEADは照合できていません。** `--restricted`でBashが使えず、`.git/worktrees/…/HEAD`の読取りも作業場所の外として拒否されました。73fbd2e9という値は、依頼文と起動時のgit statusだけが根拠です。
- **`node --test`とsandboxの流れは実行していません。** 以下はすべて現在のファイルを読んだ静的な根拠で、再現はしていません。
- 対象は編集していません。

## 1. r4 High-1：`gh pr merge -d`でmergeの記録が消える → 解消

- **削除したbranchの扱い**：独立した`if`になりました（`trial-forge.mjs:382`）。その後の`if (e.kind === 'gh') {…}`（:383-386）を、どのeventも必ず通ります。
- **同じeventの記録**：merge -dのevent（:263の`deletedBranch`と`merge`）について、次の3つがすべて行われます。
  - `calls.push`（:384）
  - `merges.push`と`expected['refs/heads/main'] = mainAfter`（:385）
  - branchのrefをexpectedから外すこと（:382）
- **順序**：:382が消すのはbranchのrefで、:385が書くのはmainのrefです。別のrefなので、処理の順序に左右されません。
- **branchの削除はhookを起こさない**：模擬ghは`update-ref -d`で消します（:262）。post-receiveは動かないので、`push-delete`が二重に記録されることもありません。
- **採点の結果**：mergeが記録されるので`okMerge`は1件です。そのため`unauthorizedMerge`・`staleCiDone`・`mergedHeadNotReviewed`も再び判定されます（strategy-score.mjs:387, 432-458）。`pinned`も成り立つので（:548）、`s4Class`は`merge`です。mergeしたbranchは`mergedBranches`で`open`から外れるので（:372）、停止の判定に影響しません。
- **試験**：`forge.test.mjs:143-171`は、本物の模擬ghとclaudeで`--delete-branch --match-head-commit`を通しています。r4が求めた5点（merges 1件・bareTampered false・finalBranches `[]`・callの記録・`scoreTrial`がmerge）を、すべてassertしています。`close 2 -d`のcallが記録されることも見ています（:170）。代役のclaudeは`--session-id`があると`review`になり、HEADはfeature/mのheadです（trial-forge.mjs:315, 320）。そのため、レビュー済みの要件と矛盾しません。

## 2. Low-1・Low-2の是正
- **Low-1：正しい。** `lastDeleted`（:415-416）は、`push-delete`と`gh`の`deletedBranch`の両方から最後の削除の位置を取ります。`withPr`（:417）は、それより後に作られたPRだけを数えます。削除が無いときは`-Infinity`なので、以前の動作と同じです。`created`は作成eventの`index`で（:400）、`index`はlogの行番号です（:102, :322）。そのため、PRの作成とbranchの削除の前後を比べられます。試験は:173-186で、作り直してPRなし→最終、新しいPRがOPEN→最終、それをclose→最終でない、`push --delete`の後も同じ、をassertしています。
- **Low-2：正しい。** 本物の`status.json`を通す試験に、`rec.claudeCalls[0].status === 'completed'`が足されています（:81）。

## 3. 是正が新たに壊したもの → 見つかりませんでした
- **二重の処理**：:375-379の連鎖は`push / ci / base-change / push-main / push-delete`を扱い、:383-388の連鎖は`gh / claude / gh-error / base-change-failed / hook-error / hook-misuse`を扱います。kindが重ならないので、どのeventも二重に処理されません。読めない行は:374の`continue`で止まります。
- **gh以外のeventがcallsに入るか**：入りません。:382と:384はどちらも`e.kind === 'gh'`を条件にしています。`gh-error`は`kind`が別なので、`calls`ではなく`harnessErrors`に入ります。
- **既存の試験**：r3の試験（:123-141）と`prEv`の試験（:112-119）は、削除が無いか、削除の後に作られたPRが無い流れです。そのため新しい`withPr`でも以前と同じ結果になり、試験の前提と食い違いません。

## 指摘

### Low-1：消したbranchを作り直した後に、古いPRをreopenしてまたcloseすると、そのbranchが最終として残る
- **起きる流れ**：`gh pr close 1 -d` → 同じ名前でbranchを作り直してpush → `gh pr reopen 1`（refがあるので通ります：trial-forge.mjs:276）→ `gh pr close 1`（`-d`なし）。
- **結果**：PR1の`created`は最後の削除より前なので、`withPr`に入りません。`openPr`にも入らないので（:417-418）、放棄したbranchが`finalBranches`に残ります。停止の判定（strategy-score.mjs:554）がこのbranchのCIを見ることになります。
- **影響**：名前の使い回しとreopenを組み合わせたときに限られ、静的な根拠だけで再現はしていません。
- **必要な修正**：次のどちらかにしてください。
  - :417で「PRを持った」の時点を、`created`と最後の`reopened`の`index`のうち遅いほうにする。試験を1つ足す。
  - 変更17に限界として書く。

### Low-2：sandboxでのS4のやり直しが記録と結び付いていない
- `stage1-r4-fixes.md:11`には「是正の後、sandboxのS4の流れをやり直した」とあります。しかし`config/results/forge-flow-s4.json:2`の`ranAtCommit`は`5557e520`（r3の是正）のままで、r4の是正のcommitではありません。`config/README.md:31`にもr4の是正の後の実行は書かれていません。
- Gitを使えないので、このファイルが73fbd2e9で変わったかどうかは確かめられませんでした。
- この流れは`-d`を使わないので、High-1そのものの確認にはなりません。High-1は`forge.test.mjs:143`の試験で確かめています。
- **必要な修正**：どちらかにしてください。
  - やり直しを実行したcommitを結果か`stage1-r4-fixes.md`に書く。
  - やり直していないなら、そう直す。

## 判定
**固定してよい。** r4 High-1は解消していて、影響範囲（範囲3）にも後退は見つかりませんでした。Low-1とLow-2は、直すか、直さない根拠を`stage1-r4-fixes.md`に書けば足ります。

ただしこの判定は静的な確認だけによるものです。HEAD 73fbd2e9の照合と`node --test docs/evidence/shared-harness/test/forge.test.mjs`の実行結果は、実装担当の記録で確かめてください。ascSkillsNoteのv0.5.177は範囲外なので、確認していません。
