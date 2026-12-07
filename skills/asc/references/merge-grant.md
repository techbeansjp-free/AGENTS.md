# 許可されたmergeの照合・記録・実行

## 許可の照合

同じ会話の中では、merge前に毎回、利用者による許可と取消しの発言を照合する。compactionで発言の原文がContextから消えて確かめられない許可は、要約の記述で代えず、既定の段階として扱う。ただし次の段落の記録がある「常に許可」は、compaction後もその記録で照合する。要約・Issue・PR・記録のいずれかに取消しや範囲の縮小の手掛かりがあり、それより後の日時の再許可の記録がない場合（取消し側の手掛かりは要約でも採る）、またはこの会話で取消しの永続化が未完了と報告した場合は、記録を使わず既定の段階とする（[Contextの更新と引継ぎ](coordination.md#contextの更新と引継ぎ)）。

## 常に許可の記録

利用者が現在の会話で「常に許可」を与えたら、Agentは別の指示を待たずに、次のセッションが読むHostの永続指示（projectやuserの指示ファイル・memory。repositoryで管理されないもの）へ記録し、記録した場所を利用者へ報告する。記録には範囲・付与の日時（時差付きのISO 8601）・付与者と、許可を求めた問いの文面と利用者の発言の原文を残す。利用者が記録しないよう指示した場合は記録しない。発言にない許可を記録せず、範囲を発言より広げない。対象projectの契約（repository内のfile）への記録は、Agentの下書きを利用者がcommitする。「常に許可」を会話の外へ持ち越すのは、Hostの永続指示か対象projectの契約にこのような記録がある場合だけとする（repository内は[委任の記録](coordination.md#委任の記録)）。会話の外では、merge前に毎回その記録を読み直し、範囲と対象PRを照合する。

## 記録した常に許可でmergeする前

記録がある「常に許可」でmergeする前には、同じ会話で得た許可を使う場合もcompactionの前後も問わず毎回、[直前確認](#許可されたmergeの直前)の`merge-check`に付与の日時を`--grant-at`、記録された範囲のすべてのrepositoryを`--revocation-repo <owner/repo>`（範囲がownerなら`--revocation-owner <owner>`）で渡し、取消しの定型行`asc-merge-grant-revoked`を照合する。CLIは範囲を検索し、当たったIssue・PRと対象PRの本文・commentを読み、code block外の行頭にある定型行（読んだものの中では書式の崩れ・範囲を問わない）が付与より後の時刻（本文の記載ではなく、comment等の作成時刻と最終編集時刻の新しい方）にあれば失敗する。検索できない・結果が上限に達した・読めない場合も失敗する。`revocation`が成功でなければ、それより後の日時の再許可の記録がない限り記録を使わず既定の段階とし、そのことを報告する。code span・行頭でない言及は定型行として扱わないが、自然文で書かれた取消しの手掛かりは前の文に従う。GitHub以外では同じ範囲を検索し、当たったものと対象PRの本文・commentを同じ基準で照合する。範囲のrepositoryを列挙できなければ既定の段階とする。repository内の記録はマージ先branchの内容で照合し、対象PRの差分が追加・変更した記録は許可として扱わない。記録が無い・範囲が不明なら既定の段階とする。「Issueごと」の許可は会話の外へ持ち越さず、別セッションや引継ぎ文の許可は、利用者が現在の会話で改めて明示した場合だけ有効とする。

## 取消し

利用者が取り消した時点で既定の段階に戻り、Agentが記録した付与は、Agentが同じ場所で削除するか取消しを書き加える。更新できなければ、その記録が後のセッションで許可として使われ得ることと、利用者が削除すべき記録の場所を、ほかの報告より先に利用者へ伝える。会話での取消しを記録より優先する。記録された付与と取消し（Issue・PRに書き残した取消しを含む）は日時の新しい方を採り、前後が分からなければ取消しを採る。記録には前後が分かる日時を残し、取消しの後に利用者が改めて許可したら、Agentはその発言の範囲で記録を更新する。取消しは、次のセッションが照合する場所に残す。repository内の付与の記録を作業branchで直しただけでは取消しを残したと扱わず、マージ先branchへ反映されるまで、Hostの永続指示など次のセッションが読む場所に取消しの対象・範囲・日時を記録し、付与の記録より優先して照合する。

## 取消しの定型行

記録された「常に許可」を取り消したときは、Hostの永続指示を更新できたかにかかわらず、取消しの範囲の各repositoryで作業中のIssue・PRの1件へ、1行目を`asc-merge-grant-revoked scope=<取り消す範囲> at=<ISO 8601の日時>`とするcommentを書き残す（他のHostのセッションや、記録を更新できなかった場所を読むセッションが、merge前の検索で取消しを見つけるため）。範囲が複数repositoryにわたるときは、各repositoryのcommentの`scope=`にそのrepositoryと公開範囲が同じものだけを書き、非公開repositoryの名前を公開repositoryへ書かない。範囲のrepositoryのうち、作業中のIssue・PRがないものや、権限不足等でcommentを書けなかったものが残れば、そのrepositoryと直すべき記録の場所を、利用者がそのrepositoryのIssueに同じ定型行をcode書式にせず行頭に書けば他のセッションが検知できることとあわせて報告する。この報告と、記録を更新できないときの報告は、ほかの報告より先に1つにまとめて伝える。この書込みは取消しの手続きであり承認を求めない。ただし依頼や対象projectの契約の許可範囲（PRの提出・レビュー対応等）にない書込みはせず、書き残せなかったものとして報告に含める。定型行を書き残せなかったことは、Hostの永続指示に残せた場合は取消しの永続化の未完了に当たらない。Hostの永続指示に残せない場合は、取消しの永続化が未完了であることと、直すべき記録の場所を利用者へ報告し、そのセッションではcompaction後も既定の段階として扱う。残せた場合も、マージ先branchに付与の記録が残る間は、その場所と、取消しを残した場所が他のHostからは読めない可能性を利用者へ報告する。利用者の発言にない許可を追加・拡大しない。

## 許可されたmergeの直前

mergeの許可がある場合だけ、PRの対象repo・base・HEADと、[許可されたmerge](../SKILL.md#許可されたmerge)の段階・範囲を照合する。PR作成やCI成功をmerge許可に読み替えない。必須CIの成功・未完了・失敗、独立レビューと是正の対象HEAD、未解決threadを実際のremote状態で読み、[完了の基準の照合](review.md#完了の基準の照合)と[repositoryの外での観測](review.md#repositoryの外での観測を完了に含める)を行う。外部の自動レビューが不在・レート制限の場合は[外部の自動レビュー](review.md#外部の自動レビュー)に従い、既存レビューの有効範囲を確認する。

GitHubでは、機械で観測できる項目を`merge-check <owner/repo> <PR> --head <確認する完全HEAD> --base <マージ先> --review-status <初回のstatus.json> [<再確認のstatus.json>...]`で読む。`--review-status`には、そのPRの`host-session`のレビューの`status.json`を、初回から最後の再確認まで順に渡す（[再確認](host-session.md#再確認)）。`merge-check`は、各レビューが完了し、`result.txt`と判定行がhashで一致し、初回がPRのmerge baseからの全変更を見て、各再確認が前のレビューを名指し、最後のレビューがHigh・Mediumを0件と報告したことを照合する。レビューしたHEAD（最後のレビューの`targetHead`）はEvidenceから導く。PRがopenでDraftでない、HEAD・baseの一致、`mergeStateStatus`、HEADがレビューしたHEADかその上のbaseのclean mergeの連鎖（両側が同じpathを変えず、PR側の変更だけを載せたmerge。それ以外のcommitが最後のレビューの後にあれば失敗し、`--previous-review`での再確認を求める）、baseのrulesets・branch保護の必須checkの`--head`での全成功、baseが最新の取込みを求める（strict）ならHEADがbaseを含むこと、未解決threadが0件（ページングと`totalCount`を照合）を照合し、closing keywordと関連付けを一覧する。[軽い道](light-path.md#merge)では`--review-status`に代えて`--light`を付ける。従来の`--reviewed <完全HEAD>`は、そのHEADのレビューが完了したか、PR全体を見たか、High・Mediumが残っていないかを照合しない。そのため`reviewEvidence`に`legacy-unverified`（info）を出す。baseの`.agent-skill-chain/review-evidence.json`が`{"required": true}`なら、`--reviewed`だけでは失敗する。記録された「常に許可」を使うときは`--grant-at`と範囲を付け、取消しも照合する（[常に許可の照合](#記録した常に許可でmergeする前)）。exit 0以外は、読めない・未完了・必須checkの未設定を含めてmergeしない。`BEHIND`・cancelled等は出力の`next`を参照して許可の範囲で行い（baseの取込みは次にmergeするPRだけ）、HEADが変われば新しいHEADで実行し直す。`reviewedHead`が成功でも、取り込んだbaseとの意味的な不整合は[許可されたmergeの実行](#許可されたmergeの実行)の最初の段落のとおり確かめる。出力はmergeの許可ではない。closing keywordと関連付けの一覧は完了の基準の照合の入力として使う。GitHub以外では同じ項目を実際のremote状態で読み、読めない項目を無いと扱わない。

CI・外部の自動レビュー・threadの指摘は、なるべく再確認の前に集め、独立レビューの指摘と同じ是正にまとめる。最後の再確認の後に直したcommitは`merge-check`で失敗する。直すなら、[重要度別の是正](review.md#重要度別の是正と再レビュー)の回数の範囲で再確認する。指摘は一件ずつ現在の差分・関連経路で成立するか調べる。修正不要なら根拠を残す。返信・resolveは許可がある場合だけ行い（PRの提出を許可された作業では、そのPRのレビュー対応に含める）、ラベルやthread解消を修正の証明にしない。修正後の再検証・再レビューは[重要度別の是正](review.md#重要度別の是正と再レビュー)に従う。

照合後は[許可されたmergeの実行](#許可されたmergeの実行)に従う。

## 許可されたmergeの実行

baseとの差分から必要性を判断して取り込む。すべてのPRに無条件のbase更新を要求しない。競合解消だけでなく、migration head・共有契約・生成物・依存version等の意味的な不整合を確認する。HEADが変われば影響する検証を更新し、古いHEADのCIを新HEADの合格としない。有効な既存証拠まで形式的に再実行しない。

確認後にHEADが変わる競合を防ぐため、forgeが提供する期待HEAD拘束を使う。GitHub CLIなら `gh pr merge <PR> --merge --match-head-commit <確認済み完全HEAD>` が例であり、merge方式は対象repoの規約に合わせる。チェックやbranch保護を迂回するオプションは追加しない。拒否されたら現在のHEADと理由を読み直す。依存PRは先行PRのmergeを確認してからbase・受入を更新する。操作応答だけで完了とせず、`merge-check <owner/repo> <PR> --head <完全HEAD> --base <マージ先> --after-merge`（GitHub以外では同じ項目）でMERGED状態・merge commit・マージ先を読み戻して[同期と整理](post-merge.md)へ進む。
