<!-- evidence-summary: 人向けの1枚（v05/OVERVIEW.md）だけを渡した新しいContextの読み手確認。1回目は10問中9問が実装と一致し、問い7は1枚の単純化に沿って実装と食い違った（cb96cc50c）、書き足した後の2回目12/12（ccceac67b） -->
# 人向けの1枚の読み手確認（#2117の基準3）

**結論**：前提を持たない新しいContext（Claude Code、sonnet、toolなし、hookなし）に`v05/OVERVIEW.md`（cb96cc50c）の本文だけを渡し、10問に答えさせた。9問は、答えが実装・規則と食い違わなかった。問い7（丸ごと外す）は、当時の1枚が条件を省いていたため、答えも条件なしに「hookの項目が取り除かれる」となり、実装と食い違った（下の限界。1枚に条件を書き足した後、2回目の問い12で条件を答えられることを確かめた）。

## 条件
- 問いと渡した本文：[questions.md](questions.md)。本文はcb96cc50cの`v05/OVERVIEW.md`。
- 答え：[answers.md](answers.md)。1回だけで、選び直していない。
- 実行：repositoryの根で`Q="$PWD/docs/evidence/2117-overview-reader/questions.md"`とした後、`cd /tmp && claude -p --model sonnet -n '自動: 2117 1枚の読み手確認' --tools '' --permission-mode dontAsk --strict-mcp-config --settings '{"disableAllHooks":true}' < "$Q"`（2回目は`questions-2.md`）。repositoryの外（`/tmp`）で起動したため、このrepositoryのhookは掛かっていない。終了後にsessionの名前を「済: 自動: 2117 1枚の読み手確認」へ改めた。
- 採点：進行役が、各答えを実装（`src/project-assets.mjs`の`SETTINGS_HOOKS`、`src/external-change-guard.mjs`）と規則（`skills/asc/SKILL.md`）に照らした。

## 採点

| 問い | 基準2の項目 | 判定 | 根拠 |
|---|---|---|---|
| 1 何をするか | ASCがすること | 正 | 冒頭の説明と一致 |
| 2 しないこと | ASCがすること | 正 | 固定工程を強制しない。Hostの権限設定を書き換えない |
| 3 既定のhook | 既定で入るもの | 正 | 3つのhookのevent・matcherが`SETTINGS_HOOKS`と一致 |
| 4 spec hookだけ外す | 外し方 | 正 | `--no-spec-hook`、採用後は手で消す |
| 5 外部変更の確認を止める | 外し方 | 正 | `ASC_EXTERNAL_CHANGE_ASK=0`、削除の判定は残る |
| 6 既定で入らないもの | 既定で入るもの | 正 | notify・secret-guard・Hostの許可設定（この版の時点） |
| 7 丸ごと外す | 外し方 | 1枚とは一致、実装とは食い違い | `uninstall`→`--apply`、CLAUDE.mdの塊は残る、までは正しい。取り除かない条件（settingsの形の変化等）を答えなかった。当時の1枚が省いていたため |
| 8 merge・release | 利用者が判断すること | 正 | 許可なしのmergeは不可。releaseは別の許可 |
| 9 承認が要る操作 | 利用者が判断すること | 正 | SKILL.mdの5種と一致 |
| 10 詳しい手順 | 詳しい手順への参照 | 正 | USAGE・SKILL.md・coordination.md・OWNER_APPROVAL.md |

## 限界
- N=1、モデルはsonnetの1種だけである。人の読み手では確かめていない。
- 採点者は進行役1人で、独立の採点ではない。
- 既定で入るものは、この版の時点のものである。既定の登録が変われば、1枚と問い6の正答も変わる。
- 問い7は、撤去がhookの項目を条件なしに取り除くという、cb96cc50cの単純化した説明に沿った答えだった。読み手は1枚どおりに読めたが、1枚の省略のため実装と食い違ったので、上の採点では正としない。実装は、settingsのfileの形が変わっていれば取り除かず一覧に示し、`.claude/settings.local.json`に手で書いた項目も取り除かない。1枚はその後この条件を書き足したが、書き足した本文では読み手確認をしていない。
- `delegation-check`が判定するのは「（聞かずに行う）」の起票の行だけで、merge等の委任は判定しない。cb96cc50cの1枚はどの委任も確かめられるように読め、10問はこの点を問うていなかったため、この確認では検知できなかった。1枚はその後書き直したが、読み手確認はしていない。
- 同じ時に書き足した他の点（「ユーザー全体の設定を書き換えない」を`project-assets`に限ったこと、「常に許可」の記録先、release・本番反映を起動するmergeの扱い、承認の例外）も、読み手確認をしていない。

## 2回目（書き足した後の本文、ccceac67b）

上の限界を受けて、書き足した後の本文で読み手確認をやり直した。条件は1回目と同じで、問い11・12を足した。
- 問い11：mergeの委任だけを書いた記録を、`delegation-check`で確かめられるか。
- 問い12：撤去で、hookの項目が取り除かれない場合はあるか。

問いと渡した本文は[questions-2.md](questions-2.md)、答えは[answers-2.md](answers-2.md)にある。sessionの名前は「自動: 2117 1枚の読み手確認2」で、終了後に「済: …」へ改めた。

**結果**：12問すべてで、答えは本文と実装・規則に食い違わなかった。
- 問い11：「確かめられない。起票の行だけを判定し、mergeは操作の直前に規則と照合する」と答えた。正しい。
- 問い12：「fileの形が変わっていれば取り除かない」と答えた。ccceac67bの本文に沿っている。

**その後の変更（読み手確認なし）**：再レビューの指摘を受けて、本文を次のとおり変えた。この変更の後では読み手確認をしていない。
- 撤去の条件：「足した項目が欠けていれば、どれも取り除かない」を足した。
- mergeの扱い：mergeがreleaseを起動するか確かめられない場合も、起動する構成として扱うと足した。
- 文の短縮：大きさの上限に収めるため、意味を変えずに文を短くした。
- 既定のhookの追従（fc3f33511以降）：mainで既定のhookが5件（`edit-context`・`spec-check`・`resume-context`・`secret-guard`・`notify`）になったため、表に`secret-guard`・`notify`の行を足し、撤去で取り除くhookの数を5にし、`ASC_SECRET_GUARD=0`・`ASC_NOTIFY=0`を足した。既定で入らないものは、Slackへの送信とHostの許可設定だけになった。
- その後の独立レビューの指摘への対応：`secret-guard`が完全ではないこと（sessionの名前の生成への送信等。本物の値は発行し直す）、外部変更の確認の例（`terraform apply`）とリンク、Slackの有効化（環境変数`ASC_NOTIFY_SLACK_WEBHOOK`。URLは秘密で共有のsettingsに書かない）、共有と個人の設定fileの対、「別セッションの起動の拒否」「専用branchへのpush」を書き戻した。大きさの上限に収めるため、他の文を短くした。
- この版では読み手確認をしていない。問い3（既定のhook）・問い6（既定で入らないもの）・問い7（丸ごと外す。取り除くhookの数）は、上の採点の正答が現行の本文では正答でなくなっている。
- 置き場所の確定後の更新（7115cacf2）：通知をopt-inとして「既定で入らないもの」へ移し、`delegation-stop`を既定の表に足し、`edit-context`の独立レビューの起動の拒否と`ASC_REVIEW_WAIT=0`・`ASC_DELEGATION_STOP=0`を足した。撤去は、採用を記録したhookだけを取り除き、1つでも形が違えばどれも取り除かないと書いた。この版でも読み手確認はしていない。
