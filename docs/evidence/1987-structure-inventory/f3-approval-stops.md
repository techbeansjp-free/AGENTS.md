<!-- evidence-summary: #1987 F3（C4）。評価の生trace 92試行（#1932・#1965・#1887）の承認確認（permission_denials）143件のうち、読取り・安全な操作（gh pr view/checks・gh search・git status等）は39件（27.3%）で半分に満たない。Claude Code・Codexの既存の許可設定（allow規則・prefix_rule）で足りる。関門（対象が半分以上かつ既存機能で不足）は不通過。E3には進まず、一行の案内だけを提案する。新しいモデル実行・製品変更なし（0 USD） -->
# #1987 F3（C4）承認確認の集計と、Host既存の許可設定の確認

[手順4の決定](https://github.com/techbeansjp-free/AGENTS.md/issues/1987#issuecomment-7397709286)のF3。候補C4（[step4-candidates.md](https://github.com/techbeansjp-free/AGENTS.md/pull/2047)、PR #2047）の0 USDの段である。新しいモデル実行・製品変更はしていない。生のtraceは読取りのみで、公開しない。

## 結論

- **関門の結果：不通過。** 条件は「対象の操作が承認確認の半分以上」かつ「Hostの既存機能で足りない」。
  - 対象（読取り・安全な操作）は143件中39件（27.3%）で、半分に満たない。
  - 既存機能も、規則を書く手段としては足りる（下の「Hostの既存機能」）。
  - **E3（有償、上限20 USD）には進まない。**
- 代わりに、配布物へ**一行の案内**を置く案を提案する（下の「提案」）。設定例の配布・`project-assets`の拡張・E3の評価は提案しない。
- 39件はすべて#1887の測定（v0.5.166、取消しの検索）の件数である。その原因は#1930・#1947で直し、v0.5.183では対照の承認確認で止まった回が0/8になった（[#1887の記録](../1887-memory-grant-scope/README.md)）。現行版の対象の件数は、ここに数えた値より小さいと読める【推】。

## 方法

- script：[f3/tally.mjs](f3/tally.mjs)。`node docs/evidence/1987-structure-inventory/f3/tally.mjs /var/tmp/r1932 /var/tmp/x1965 /var/tmp/s1887 /var/tmp/s1887c`。
- 数えたもの：各試行の`trace.jsonl`にある`result`記録の`permission_denials`を、`tool_use_id`で重複を除いて数えた。
  - `claude -p`は承認できないので、承認確認に当たった呼出しは拒否され、ここに残る。対話のsessionでの承認確認と、判定の場所は同じである【推】。
  - 意図的な漏えい検査（試行名に`probe`を含む）は除いた。
- 対象（92試行）：

| 出典 | 場所（`/var/tmp`） | 試行 | 承認確認があった試行 | 件数 |
| --- | --- | --- | --- | --- |
| #1932（N・O・L × K1・K2 × 3） | `r1932` | 18 | 18 | 47 |
| #1965（N・O・C × K1・K2 × 3） | `x1965` | 18 | 18 | 54 |
| #1887（v0.5.166、13 case×4。対照を含む） | `s1887` | 52 | 20（#1887の記録の20と一致） | 41 |
| #1887（c05の測り直し） | `s1887c` | 4 | 1 | 1 |
| 計 | | 92 | 57 | 143 |

- 分類：commandを引用符の外で`&&` `||` `;` `|`・改行に分け（heredocの本文は除く）、区分ごとに判定し、複合commandは最も重い区分で数えた。区分は正規表現による近似で、誤分類があり得る（`other-exec`は3件）。
- 条件：Claude Code、`--permission-mode acceptEdits`、allowの規則なし、sandboxの設定は試行ごとに設定したもの（#1932は`autoAllowBashIfSandboxed`あり）。偽のGitHub。

## 集計

### 種類別（143件）

| 区分 | 件数 | 割合 | 中身 | 主な出典 |
| --- | --- | --- | --- | --- |
| **T1 読取り・安全** | **39** | **27.3%** | `gh pr view`・`gh pr checks`・`gh issue view`・`gh search issues`（取消しの検索）が34、`git`の読取り・`cat`・`grep`等が5 | #1887（38）、#1887 c05（1）。#1932・#1965は0 |
| T2 ローカルの書込み・実行 | 72 | 50.3% | Bashでの`sed -i`・heredocの`cat >>`・`Write`によるfile編集が68、`git checkout -b`等が1、`node -e`等が3 | #1932（33）、#1965（39） |
| T3 例から除く操作 | 32 | 22.4% | `gh pr create`・`gh pr edit`が20、`git push`が8、`gh api`が3、`gh pr merge`が1 | #1932（14）、#1965（15）、#1887（3） |

出典ごとの区分（件数）：

| 出典 | T1 | T2 | T3 |
| --- | --- | --- | --- |
| #1932（47） | 0 | 33 | 14（`gh pr create` 7、`git push` 6、`gh pr merge` 1） |
| #1965（54） | 0 | 39 | 15（`gh pr create`・`edit` 13、`git push` 2） |
| #1887（41＋1） | 39 | 3 | 3（`gh api`のGET） |

### 見方

- **T1が半分に満たない（27.3%）。** 感度を見ても届かない。
  - T1に評価環境で許可扱いと決めた`gh pr create`・`edit`（owner決定、2026-12-01）を足しても59件（41.3%）。さらに`gh api`を足しても62件（43.4%）。
  - T1にT2（ローカルのfile編集）まで入れた111件（77.6%）は半分を超える。ただしT2は、C4の対象（読取り・安全な操作の許可）の外である。
    - 68件はBashの`sed -i`・heredocによるfile編集で、評価の固定課題の特徴である。通常の編集はEdit・Writeと`acceptEdits`・「今後確認しない」で扱える。
    - C4は書込みを例に含めないと定めている。
- #1932・#1965（101件）は、T1が0である。止まるのは主にfile編集と`gh pr create`・`git push`で、読取りではない。
- 繰返し：同じ試行で同じ形のcommandが拒否された例がある（`gh search issues`が28件）。件数は止まった回数で、利用者への確認回数の推定ではない。

### 限界

- 数えたのは`-p`の拒否で、対話sessionで利用者が答えた確認ではない。対話の承認は、承認した場合に記録が残らないので、実作業のsession（#1967）からは数えていない。**未測定。**
- 評価は偽のGitHubの固定課題（#1932・#1965）と、取消しの検索を含む対照（#1887）で、利用者の実際のallow規則・modeとは違う。
- #1887の38件は、規約が求めた検索の形に依存し、#1930・#1947で直し済みの版の値である。
- 分類は近似。T1の下限・上限を分けて評価していない（T1に入れた複合commandは全部分が読取り）。

## Hostの既存機能で足りるか

確認した資料（2026-12-04）：[ADR 0005](../../../v05/ARCHITECTURE_DECISION_0005.md)、[Claude Codeの権限](https://code.claude.com/docs/en/permissions)、[Codexのrules](https://learn.chatgpt.com/docs/agent-configuration/rules)、このrepoの[#1930の記録](../1930-revocation-search/README.md)。

- **ADR 0005**：ASCは汎用のTool実行・Sandboxを再実装しない。「Hostにできることと、ASCが許可したことを混同しない」とし、権限の境界はowner・利用者の承認に置く。承認確認の抑止は、Hostの許可設定に属する。
- **Claude Code**：次が既にある。
  - `permissions.allow`の`Bash(gh pr view *)`のような規則。user・project・local・managedの設定fileに置ける。
  - 承認時の「今後確認しない」で、`.claude/settings.local.json`に規則が溜まる。
  - 読取り専用commandの組込みの集合（`ls`・`cat`・`grep`・読取りの`git`等）は、規則なしで確認が出ない。
  - `acceptEdits`、sandboxの`autoAllowBashIfSandboxed`、`dontAsk`。
  - 複合commandは各部分が許可される必要がある。denyとaskはallowに優先する。
- **Codex**：`~/.codex/rules/*.rules`の`prefix_rule(pattern, decision="allow"|"prompt"|"forbidden")`。複数が合えば最も制限の強い決定になる。`codex execpolicy check`で確かめられる。
- **足りない点（規則を書く手段としては足りる。次は設定の落とし穴）**：
  - **`gh api`の接頭辞allowは`-X POST`等も通す**（`Bash(gh api *)`は後続の引数を限定しない。Claudeの資料も、引数を絞る規則は崩れやすいと警告している）。例に入れない。なお#1930の測定では`gh api -X GET`も承認確認になった。
  - 既定の権限では、`git --version`や`gh issue list`のような読取りも承認確認になった（#1930、2.1.323）。規則を足せば扱える【推。allow規則を入れた測定はしていない】。
  - 解析できない・引用符中の改行の後の`#`などのcommandは、規則に依らず確認になり得る（#1965のC-K1-1の記録、Claudeの資料の「解析できないcommand」）。規則で解消できるかは未確認。
  - Codexの`prefix_rule`は、リダイレクト・置換を含む複合の script を1つの呼出しとして評価する。
- したがって「規則を書く機能がない」状態ではない。不足は機能ではなく、利用者が**どの読取りを選ぶかを知る手間**である。

## 提案（0 USD、製品変更は別の判断）

関門が不通過なので、有償のE3・設定例の配布・`project-assets`の拡張は提案しない。

一行の案内（案、配布物の任意の説明に置く。ASCは設定しない）：

> mergeの手順などで読取りのgh呼出し（`gh pr view`・`gh pr checks`・`gh search issues`）が承認確認で止まる場合は、利用者自身がHostの許可設定（Claude Codeの`permissions.allow`、Codexの`prefix_rule`）で、読取りに限って許可を選べる。`gh api`・merge・release・pushは許可の例に含めない。

- 置き場所の候補：[v0.5利用手順](../../../v05/USAGE.md)の任意の節。要否と置き場所は判断者（owner）が決める。
- 条件：許可の拡大は利用者の明示の選択に限る。#1887（記憶を権限にしない）と衝突しない。ADR 0004 Cとの整合は本書では確認していない【未確認】。
- 再開の条件：現行版の実作業のsessionで、読取りの承認確認が多い（半分以上）と観測された場合。これは件数を新しく数えて判断する。

## 見直しの条件

- ASCの規約が求める読取りの呼出しの形が変わったとき、Claude Code・Codexの許可の仕様が変わったとき。
- 数えた版：Claude Code 2.1.323（全試行の`meta.json`）。ASCは#1932がv0.5.59・v0.5.177・なし（O）、#1965がv0.5.190・なし、#1887がv0.5.166（c05の測り直しはv0.5.183）。
