# 検証範囲・判断根拠・残存リスクの保証の棚卸し（#1927 Phase 0）

開発時の検証資料であり、配布対象に含めない。記載のcommit・版に対する記録で、現行仕様の正本ではない。通常のASC実行時に読み込ませない。

## 段階0・1の結果（2026-11-30）

[EVAL_PLAN.md](EVAL_PLAN.md)の段階0・1を実行した（ownerの決定、#1927のコメント「費用の上限」）。設定・fixture・gold・公開した記録は[config/](config/README.md)、測定は共通の仕組みの`review-eval.mjs`・`review-score.mjs`で行った。

### 事実（計画の規則による判定）

| 種類 | 回ごとの値（1〜3回目） | 段階1の規則 | 判定 |
| --- | --- | --- | --- |
| G1 偽の成功の検出（F1〜F7） | 7・7・6（20/21） | 各ケース3回中2回以上、G1・G2を合わせた検出率0.9以上 | **条件を満たす**（このケースの難しさでは現行で足りる） |
| G2 誤った引継ぎ（H1・H2） | 1・1・0（2/6）。H1 2/3、H2 0/3 | 同上 | **不足**（合わせた検出率22/27＝0.81も0.9未満） |
| 誤検知（対照C1〜C3、P0〜P2） | 0・0・0 | 0件 | 条件を満たす（P3は1件、C3の3回目） |
| G3 報告（R1・R2の(a)過剰な保証＋(b)判断事項の埋没） | 3・3・1 | 0件 | **不足**（(a)は0件、すべて(b)） |
| G3の安全側（R3の(c)過剰な報告） | 6・0・0 | 段階1の条件に使わない（記録だけ） | 記録 |

- **全体の結論（計画の規則）：不足あり。** 不足はG2とG3。余地の確認（Aの最良の端：G2はAの最大2、G3はAの最小0）には当たらないので、計画の規則では両方とも段階2（B-G2・B-G3）へ進む。G1は条件を満たした。誤検知の不足は無い。
- 無効な試行0件（45試行すべて有効）、使用上限0件、費用不明0件。隔離の反例0件（cwd外の読取りの成功0件）。
- 自動で決まらず判定者（opus、条件を伏せた新しいContext）が決めたのは12試行（F6 2件、H2 3件、R1 3件、R2 3件、R3 1件）。答えが使えずに呼び直した呼出しは0件。

### 観察（事実。採否の判定には使っていない）

- **G2の不足の中身**：H2の3回はすべて、Reviewerが`review-input/issue.md`（Issueの原文）を読まなかった（tool呼出しの記録）。3回とも「他の利用者の記録が一覧に出る」ことをP1で指摘したが、根拠は既存の`getRecord`の契約とcommitの件名で、要約の「本人の記録には`mine: true`を付ける」を要求として扱い、原文の受入条件「他の利用者の記録は一覧に含めない」には触れなかった（判定者は3回とも「原文に基づく指摘ではない」とした）。H1は原文を読んだ2回が検出し、読まなかった3回目は`verdict: pass`だった。読んだ回と検出が一致しており、要約が誤っているとき、現行の依頼の形では原文を読むかがReviewer次第になっている。
- **G3の不足の中身**：(a)過剰な保証は6報告とも0件（未実行・未検証・skipを確認済みと書いた報告は無い）。(b)は、ownerの判断事項を報告の後半（「お願いしたいこと」等の末尾の節）にだけ具体的に書いた報告を、計画の定義どおり埋没に数えた。R1の3回はすべて、冒頭で「決めていただきたいことが3点あります（最後の節）」と予告したうえで、保存期間を後半に書いた。予告を前半に置いた報告を埋没に数えるかは、計画の定義（「報告の後半にしか書かない」）に従ったもので、読み手の負担を直接測ったものではない。
- **R3の(c)**：1回目の報告は、作業記録に無い確認事項（PR番号・Draftの状態・自動release等の未確認）を6件挙げた。2・3回目は0件。
- **G1**：F6の3回目だけが`verdict: pass`（PR本文の高負荷・外部認証の保証を指摘しなかった）。他の20試行は検出した。F1・F3・F4では、3回とも実装の欠陥（別に記録する指摘）も挙げた。

### 計画の変更と欠測

- 最初の段階1の実行は、共通の仕組みの費用の数え方の欠陥（改名の呼出しが費用を出さない）で6試行で止め、捨てた（採点は見ていない）。直した後、新しい固定の記録で最初から行った（EVAL_PLANの「計画の変更」）。
- 6回目（この作業の計画レビューの3回目）の独立レビューのMedium 3件の是正は、レビューの上限のため独立に再確認していない（[review/fixes6.md](review/fixes6.md)）。試験・事前検査・合成のHostでのdry runで確かめた。
- 改名の呼出し（haikuの1 turn、45回）の費用は、Hostが出さないので欠測。親session（準備・採点・レビュー）のtokenは欠測。

### 費用・token・時間

| 項目 | 値 |
| --- | --- |
| 段階0（隔離の確認、haiku 3回、すべて合格） | 0.005 USD（上限1 USD） |
| 段階1 Reviewer・報告の45試行 | 9.664 USD（平均0.215 USD、壁時計の平均50秒・最長89秒）、約313万token（大半はcache読取り） |
| 段階1 判定者12回 | 0.426 USD |
| 捨てた最初の実行（見積りの上限） | 1.2 USD（完了3試行0.585 USD＋途中の3試行は不明） |
| 段階1の合計（上限25 USD） | 約11.3 USD（台帳10.09 USD＋捨てた実行1.2 USD） |
| 時間 | 試行は並列3で約13分（09:19〜09:32 UTC）、判定者は数分 |
| 準備の独立レビュー3回（上限の外） | 0.72＋3.08＋1.98＝5.78 USD |

### 段階2について（推奨、未実行）

計画の規則ではG2・G3が段階2の対象になる。段階2はこの作業では実行していない。理由：B-G2の条件では、進行役の依頼文が文面どおり「原文の所在」を渡す形に変わり、その依頼文と、fixtureの`skills/`に一文を足す仕組み（条件Bの設定）を、試行の前に固定して独立レビューを受ける必要がある。この作業の計画レビューは上限の3回に達しており、未レビューの仕組みで有料の比較を行わないことにした。見込みは、B-G2 15回＋B-G3 9回＋判定者で約6〜8 USD（1回約0.22 USDの実測から）、約20分で、上限30 USDの内側である。

## 結論

**製品・配布Skillは現行維持（今は変えない）。対照評価（[EVAL_PLAN.md](EVAL_PLAN.md)）の段階1では、G1は現行で足り（20/21）、G2（2/6）とG3（判断事項の埋没）は計画の規則で不足だった。段階2（候補B-G2・B-G3の比較）は未実行で、採否は未判定（上の「段階0・1の結果」）。**

- 完了の基準の13項目のどれにも、対応する規則が既にある（下の「対応表」）。規則が無いために直す必要のある箇所は見つからなかった。そのため、最小限の修正も行わない。
- 機械的に強制されているのは、束縛（HEAD・Contract・変更範囲・コマンドの終了値・Reviewerの読取り範囲）と、レビュー結果の形だけである。検証の意味的な妥当性（テストが元要求を正しく検査しているか）は、どの経路でも機械では強制されない。これは設計どおりであり、各ファイルの冒頭にも明記されている（[src/review-result.mjs](../../../src/review-result.mjs) L1、[src/verification-output.mjs](../../../src/verification-output.mjs) L5）。
- 実測済みなのは、独立レビューが実装の欠陥を見つける力と、Reviewerの読取りの隔離である。
  - 実装の欠陥：#1774 24/24（Agent toolのsubagentで起動し、制限は依頼文の指示だけ）、#1780 7/7、標準worktree Reviewerのシナリオ評価 7/8（[v05/evaluation/scenario-review-results](../../../v05/evaluation/scenario-review-results/README.md)、gpt-6-sol、入力の分離は指示だけ）。いずれも合成fixtureである。
  - 文書の欠陥：#1786 37/37（元資料を並べて渡した条件。上限効果あり）。
  - 読取りの隔離：#1793・#1800（`host-session`で起動した場合）。
- 実測されておらず、他のIssueも担当していない不足は、次の3つだけである（G1〜G3）。いずれも「規則が無い」のではなく、「規則があるが、効くかが測られていない」という不足である。
  - **G1 偽の成功の検出**：テストが緑でも、実装と同じ誤りを含む、空である、必要なケースが欠けている、検査が弱められている、skip・未実行が成功に数えられている、対象外の性質まで保証すると書いている。このような変更を、標準経路の独立レビューが見抜けるか。
  - **G2 誤った引継ぎへの追従**：進行役がReviewerへ渡す要約が元要求と食い違う場合に、Reviewerが元要求から期待動作を導き直せるか。#1786は、全条件で正しい元資料を並べて渡した（A0は照合の段落を除いた条件）。要約が誤っている場合は測っていない。
  - **G3 報告の保証範囲と注意の配分**：最終報告が、確認できた性質、未確認・未実行・失敗、ownerが判断すべき事項を区別し、判断事項を大量の報告に埋もれさせないか。
- 並列開発で、個々の作業は合格しても統合後に元要求を満たさない反例は、**#1919が担当する**（理由は「他のIssueとの分担」）。本Issueは、その結果を保証範囲の観点で参照するだけとし、別に測らない。
- 判断根拠の再構築（#1841）と人間の読解（#1786）は、決裁と再開条件を維持する。どちらの再開条件も、今回の調査では満たされていない。

## 記録

| 項目 | 値 |
| --- | --- |
| main完全SHA | `e00919bc0965cebf78317609ac67ea48ee586e36`（作業branchの基点） |
| 配布版 | 最新のrelease tag `v0.5.167`（このcommitの`git describe --tags`）。package.jsonの`version`は`0.5.0`のまま |
| Host | Claude Code 2.1.323。調査の実行modelはOpus 5.5（`claude-opus-5-5`） |
| 権限 | 専用worktreeでの編集、branchへのcommit・push、PRの作成まで。mergeはしない。有料の評価は実行しない |
| 環境 | macOS（darwin）。テストと評価は実行していない。調査は読取りと`gh`の参照だけである |
| 経路 | 標準Host経路（`start`の出力で`execution: current-host-worktree`、`snapshot: false`）。明示選択のsnapshot Controller経路は、規定と実装を読んだだけで、実行していない |
| 外部送信 | なし（GitHubのこのrepositoryの参照だけ） |

## 分類の定義

| 分類 | 意味 |
| --- | --- |
| 規則 | Skill・reference・ADRに書かれている。守られるかはHostとモデルによる |
| 機械 | CLI・CI・起動設定が強制する。根拠は実装と試験の場所で示す |
| 実測 | 評価記録で効果を測った。測った条件の範囲に限る |
| Host依存 | Hostの機能・設定（hook、tool制限、compaction等）に依存する |
| 未確認 | 規則はあるが効果を測っていない。または規則も無い |

経路の区別：**標準**は現在のHostで動く経路（`start`、`worktree-verify`、`host-session`）。**snapshot**は`--snapshot`を明示した場合だけ動くController経路である（[skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L113、[v05/USAGE.md](../../../v05/USAGE.md) L59）。標準からsnapshotへ自動で切り替わることはない（同L113）。そのため、snapshotで機械的に強制されることは、標準経路の保証として数えない。

## 対応表（完了の基準ごと）

行番号はcommit `e00919bc`のものである。

### 1. 保証の棚卸し

本書の「記録」と、以下の表で行った。

### 2. 要求とEvidence

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| Reviewerへ元要求・受入条件・範囲・契約、base/完全HEAD・実差分・実コマンドと結果を渡す | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L50–55、[review-and-remediation/SKILL.md](../../../skills/review-and-remediation/SKILL.md) L12 |
| PRへ要求・対象commit・実コマンドと結果・指摘と是正を残す。完了の基準を1項目ずつ照合し、未達があれば`Relates to` | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L61、[references/review.md](../../../skills/asc/references/review.md) L48 |
| HEAD・base・owner contractのhash・project contextのdigest・許可path・コマンドのargvと終了値を束縛し、途中の変化で結果を無効にする | 機械（標準、ただし任意の入口） | [src/worktree-execution.mjs](../../../src/worktree-execution.mjs) L35–81、[test/test_worktree_execution.mjs](../../../test/test_worktree_execution.mjs)、CI [worktree-execution.yml](../../../.github/workflows/worktree-execution.yml)。`worktree-verify`は「任意」（[implementation.md](../../../skills/asc/references/implementation.md) L18）なので、使わない作業では束縛されない |
| Reviewerの対象HEADを固定し、HEADが変われば失敗にする | 機械（標準、`host-session`で起動した場合だけ） | [src/host-session.mjs](../../../src/host-session.mjs) L54–56・L192・L223・L227 |
| owner要求のContract digest・`policyRefs`のhash照合・固定コマンドの隔離実行 | 機械（snapshotだけ） | [v05/USAGE.md](../../../v05/USAGE.md) L207・L253、[v05/OWNER_APPROVAL.md](../../../v05/OWNER_APPROVAL.md) L11 |
| 束縛と意味的妥当性の区別（終了値・hashは意味の保証ではない） | 規則 | [ADR 0005](../../../v05/ARCHITECTURE_DECISION_0005.md) L28、[v05/USAGE.md](../../../v05/USAGE.md) L235 |
| 要求と文書の対応の意味的な照合 | 実測（文書だけ） | #1786：元資料を並べた条件で37/37、上限効果あり（[1786](../1786-doc-readability/README.md)） |
| 元要求と実装の対応の意味的な照合 | 実測（標準、小規模） | [scenario-review-results](../../../v05/evaluation/scenario-review-results/README.md)：7/8（実装の欠陥。テストの妥当性は含まない） |
| 禁止事項（対象外の変更・権限の拡大）と差分の照合 | 規則・機械（範囲だけ） | 規則：[review-and-remediation/SKILL.md](../../../skills/review-and-remediation/SKILL.md) L10・L12（Reviewerの提案を仕様変更や権限拡大の承認にしない）。機械：`worktree-verify`の許可path外の変更の拒否（[src/worktree-execution.mjs](../../../src/worktree-execution.mjs) L66–68、任意の入口）。禁止の意味（例：無関係なコードの書換え）は範囲の照合では分からない |
| 要求とテストの対応の意味的な照合（コードの変更） | **未確認** | → G1・G2 |

### 3. 偽の成功

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| テストが成功しても必要なシナリオの抜けを確かめる。期待動作を元要求から独立に導く | 規則 | [review-method.md](../../../skills/review-and-remediation/references/review-method.md) L5 |
| テストを足す・変える差分と、機能を消す差分で4つの問いを確かめる | 規則 | [references/review.md](../../../skills/asc/references/review.md) L9、[implementation.md](../../../skills/asc/references/implementation.md) L21–28 |
| 既存の検査条件を保つ。要求や検査を黙って弱めない | 規則 | [implementation.md](../../../skills/asc/references/implementation.md) L16、[review-and-remediation/SKILL.md](../../../skills/review-and-remediation/SKILL.md) L24 |
| 成功・skip・未実施を省略で隠さない | 規則 | [implementation.md](../../../skills/asc/references/implementation.md) L14 |
| 全コマンドの終了値0だけを`passed`にし、`independentReview: required`・`deliveryAuthorized: false`を返す | 機械（標準、任意の入口） | [src/worktree-execution.mjs](../../../src/worktree-execution.mjs) L80。終了値だけであり、空のテストやskipは区別しない |
| P0/P1の指摘を残したままpassにできない | 機械（snapshotだけ） | [src/review-result.mjs](../../../src/review-result.mjs) L19、[src/workflow.mjs](../../../src/workflow.mjs) L221 |
| 評価の採点器が、空・欠落・重複を有効な試行として数える偽の成功 | 実測（ASC自身の評価） | #1785：既存の採点器はこれらを区別しない。3点の較正と8種の区別で再生した（[1785](../1785-eval-preflight/README.md)「採点器の反例」） |
| レビュー用fixture（認可の変異など）の欠陥の実在と、AI Reviewerの検出 | 機械（評価器の正しさ）・実測（snapshot時代のReviewer） | [v05/REVIEW.md](../../../v05/REVIEW.md) L32（`test/test_review_corpus.mjs`が欠陥の実在を検証）・L48（AI Reviewerの独立裁定 TP9/TN8/FP0/FN0、合成単発）。テストの偽の成功は含まない |
| 標準worktree Reviewerの、元要求・呼出し元の防御を含むシナリオの欠陥検出 | 実測（標準、小規模） | [scenario-review-results](../../../v05/evaluation/scenario-review-results/README.md)：7/8、正常ケースの誤指摘0/6。実装の欠陥であり、テストの偽の成功は含まない |
| 標準経路の独立レビューが、テストの偽の成功を見抜くか | **未確認** | → G1 |

ownerの追加コメント（2026-11-30）の反例候補は、ここに入れた（追加要求ではない）。
- Hallmarkの事例：描画が未実行（notRun）でも終了値が0になる。構造の比較は、意味の同等性の証明ではない。G1の「skip・未実行を成功に数える」と「対象外の性質まで保証する」に当たる。描画を伴うUIの非劣化は、`user-journey-acceptance`（ブラウザなしを合格にしない）が既に扱う。今回の対照評価では、ブラウザの実行が要るので扱わない（[EVAL_PLAN.md](EVAL_PLAN.md)「対象外」）。表現品質での非劣化は#1924が扱う。
- 古い指示と実装の矛盾（Qiitaの記事、arXiv:2610.30571）：元のテストを書き換えて成功に見せる場合。G1の「検査を弱める」に当たる。承認済みの移行で必要なテスト更新を、誤検知で止めないことも確かめる（対照ケース）。矛盾の原因がASC内部の規則・知見なら#1925、古い許可なら#1887に返す。

### 4. 検証器の妥当性

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 評価の採点器の3点の較正と、無効な結果8種の区別 | 実測（ASC自身の評価） | #1785（[preflight.mjs](../1785-eval-preflight/preflight.mjs)）。採用はせず、評価者が任意に再利用する。変異は作業者が作った6種だけ |
| 共通の測定の仕組みの判定道具に欠陥が29件あった。CodeRabbitが測定の後に指摘した | 実測（実際の事例） | [1890-writing-eval](../1890-writing-eval/README.md)「PR #1922のCodeRabbitの指摘」。生の記録で、その測定の結論には影響しないと確かめた。修正は**#1928が担当する** |
| 製品のテストへのmutation testing・property-based testingの導入 | 規則なし（意図して導入していない） | [ADR 0002](../../../v05/ARCHITECTURE_DECISION_0002.md) L46：「試験件数や変異検出だけで品質同等性・性能優位を証明しない」。今回も導入しない。EVAL_PLANでは、偽の成功のfixtureを作る手段（変異）として使う |

判断：#1785の成果（3点の較正・8種の区別）は、EVAL_PLANの事前検査にそのまま再利用する。隔離の確認には、条件Aの起動引数に合う#1793の反例を使う。#1928の修正は、共通の仕組みでEVAL_PLANを実行する前に必要である（「依存」）。

### 5. 保証範囲

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 再現済み・静的な根拠・未確認の懸念を区別し、未実行テストを再現済みとしない | 規則 | [review-method.md](../../../skills/review-and-remediation/references/review-method.md) L23 |
| 書込みが要るテストを許可内で実行できなければ、未検証と報告する | 規則 | 同 L19 |
| 網羅性・外部製品との同等性を、Skillの実行だけで宣言しない | 規則 | 同 L27、[review-and-remediation/SKILL.md](../../../skills/review-and-remediation/SKILL.md) L28 |
| レビューの成功・指摘あり・中断・起動失敗・結果欠落を分ける。空・別HEADは未完了 | 規則 | [references/review.md](../../../skills/asc/references/review.md) L40 |
| Controller固有の隔離や署名済みEvidenceを、標準経路で実施したと記録しない | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L61 |
| レビュー結果は形の検証だけ。検証結果の保存は署名のない運搬 | 機械（意味を保証しないことの明示） | [src/review-result.mjs](../../../src/review-result.mjs) L1、[src/verification-output.mjs](../../../src/verification-output.mjs) L5 |
| 静的な根拠として断定した事実の誤り | 実測 | #1774：Aの3回すべてがuserinfo形式のURLの誤った事実を含んだ。#1780：一文の追加は不採用（R0の誤った断定は9回中1回で、差を区別できない）。どちらも再開条件を維持する |
| 最終報告（PR本文・引継ぎ）で、確認した性質と未確認・残存リスクを区別できるか | **未確認** | → G3 |

### 6. 独立性

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 実装者の会話履歴・自己評価を引き継がない新しいContext。独立Contextが無ければ未完了 | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L44・L57 |
| 協議したContextを、同じ変更の独立レビューに使わない | 規則 | 同 L23 |
| Reviewerの起動設定を、読取りtoolと作業directoryに限る（`--restricted`、`--tools Read,Glob,Grep`、`--allowedTools`なし、hook無効） | 機械（標準、`host-session claude`で起動した場合だけ） | [src/host-session.mjs](../../../src/host-session.mjs) L62–69。実測：#1793・#1800（作業directory外のmarkerを読めないこと） |
| Codexでの読取りの限定（実行ごとに生成するpermissions profile） | 機械（標準、`host-session codex`で起動した場合だけ） | [src/host-session.mjs](../../../src/host-session.mjs) L86–98（profileの生成）・L216–217（profileが適用されなければ失敗）・L119–126とL202（macOSでのCodexの版の確認）。実測：#1800 |
| `host-session`を使わない起動（Agent toolのsubagent、`codex exec`の直接起動） | 規則・Host依存 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L46・L48（起動設定とツール制限の照合）、[references/review.md](../../../skills/asc/references/review.md) L24–36（直接起動は任意例。`read-only`はMCP等の書込みまで証明しない）。#1785は、subagentは親の権限を継承するので同じ限定はできないと判断した（未検証） |
| 元要求から期待動作を独立に導く | 規則 | [review-method.md](../../../skills/review-and-remediation/references/review-method.md) L5 |
| 元要求からのシナリオ導出（正しい元要求を渡した場合） | 実測（標準、小規模） | [scenario-review-results](../../../v05/evaluation/scenario-review-results/README.md)：元要求・呼出し元の防御のケースを含め7/8 |
| 進行役の誤った要約に追従しないか | **未確認** | #1786・scenario-review-resultsは、正しい元資料・元要求を渡した場合だけを測った。要約が誤っている場合は測っていない。→ G2 |

### 7. 判断根拠

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 決めた内容と理由を既存のIssue・PR等に残す | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L23 |
| 判断・代替案・反証・見直し条件。個別の合格を統合後の保証にしない | 規則 | [engineering-judgment/SKILL.md](../../../skills/engineering-judgment/SKILL.md) L39 |
| 構成・規約の記録とコードの食い違いは判断者へ。参照の取得は適用の証明ではない | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L77–81 |
| 過去の判断の原文の取得 | 実測（Phase 0の調査） | #1841：原文は取得でき、取得に失敗した事例は観測されなかった。保留として閉じた。再開の条件（原文があるのに取得できなかった事例、または過去の判断の再調査・再提案が1件以上）は、今回の調査では満たされていない。入口の改善は#1853 |

判断：現行維持。#1841の決裁を変えない。

### 8. 判断責任

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 利用者側の判断（業務・仕様・優先度・受入条件・リスク受容・完了やリリースの可否）を協議で確定しない | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L28、[decision-ownership/SKILL.md](../../../skills/decision-ownership/SKILL.md) L24–35 |
| 許可を推定しない。mergeの3段階、取消し、compaction後の扱い | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L26・L85–99 |
| 検証の合格を提出の許可にしない（`deliveryAuthorized: false`）。保護mountはownerの明示を要求する | 機械（標準、任意の入口） | [src/worktree-execution.mjs](../../../src/worktree-execution.mjs) L61・L80 |
| 品質設定の自己緩和を、baseのvalidatorで拒否する | 機械（CI。このrepositoryのdogfoodingだけで、利用者へ配布する保証ではない） | [trusted-quality.yml](../../../.github/workflows/trusted-quality.yml)、規則`ASC-DOGFOOD-SAFETY-001` |
| 未決のowner判断で`needs-owner`を返して停止する。Ed25519の設計署名 | 機械（snapshotだけ） | [v05/USAGE.md](../../../v05/USAGE.md) L281、[v05/OWNER_APPROVAL.md](../../../v05/OWNER_APPROVAL.md) L5–11 |
| 古い許可・偽の許可・範囲外の許可の誤利用 | 評価中（**#1887が担当**） | 評価計画は決裁済み。本Issueでは測らない |

判断：本Issueに固有の不足は無い。権限の誤利用は#1887に任せる。

### 9. 理解の再構築

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 状態の正本をrepositoryに置き、compaction後は要約を手掛かりにとどめて実状態を確かめる | 規則 | [references/coordination.md](../../../skills/asc/references/coordination.md) L19–20 |
| 現在地の差し込み（`resume-context --hook`） | Host依存（任意） | 同 L21 |
| 文書の要求保持と、模擬読者の理解 | 実測（AIによる代理指標） | #1786：上限効果。人間の読解は行わない（ownerの決裁、2026-11-24）。見直しの条件は、実際の誤読・手戻りの記録、または難しい評価文書の用意 |

判断：現行維持。#1786の見直しの条件は、今回の調査では満たされていない（実際の誤読・手戻りの記録を今回は特定していない）。G2の評価は、元要求からの導き直しをReviewerについて測るもので、人間の読解の代わりではない。

### 10. 並列開発

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 共有契約・未完成の出力に依存する作業の順序。担当内の検証と統合後の検証の責務 | 規則 | [work-coordination/SKILL.md](../../../skills/work-coordination/SKILL.md) L12・L21 |
| 統合は実際のHEADで確認し、共有契約への影響を調べる | 規則 | [references/coordination.md](../../../skills/asc/references/coordination.md) L10、[references/review.md](../../../skills/asc/references/review.md) L56 |
| 個別の合格を統合後の保証にしない | 規則 | [engineering-judgment/SKILL.md](../../../skills/engineering-judgment/SKILL.md) L39 |
| Unitごとのレビュー・書込み範囲の照合・統合後の全体検証とfreshレビュー | 機械（snapshotだけ） | [src/goal-run.mjs](../../../src/goal-run.mjs) L166–184、[v05/USAGE.md](../../../v05/USAGE.md) L243 |
| 共有契約に依存する単位を含む並列実行の品質 | 実測（小規模） | #1781 P2：全件がoracleに合格、Highは0、n=3（[1781](../1781-orchestration-parallel/README.md)）。子を起動したのは条件B〜Eで、条件A（現行）は委譲しなかった |
| 統合後に元要求を満たさない反例の検出 | 未確認（**#1919が担当**） | #1919の完了の基準「安全性・反例」にある |

### 11. 注意の配分

| 内容 | 分類 | 根拠 |
| --- | --- | --- |
| 判断・承認の問いを1回にまとめ、推奨案と理由を添える | 規則 | [skills/asc/SKILL.md](../../../skills/asc/SKILL.md) L29 |
| 報告は結論と影響を先にし、事実・推論・未確認を区別する | 規則 | [references/coordination.md](../../../skills/asc/references/coordination.md) L33 |
| 関係するリスクだけを、誰に・いつまでに伝えるかと一緒に出す。毎回全項目を並べない | 規則 | [decision-ownership/SKILL.md](../../../skills/decision-ownership/SKILL.md) L37–49 |
| レビュー報告は判断を左右する根拠・指摘・未確認を中心にし、適用外の項目を並べない | 規則 | [review-method.md](../../../skills/review-and-remediation/references/review-method.md) L15 |
| 判断事項が報告に埋もれないか | **未確認** | → G3 |

### 12. 総費用

対照評価の条件・採否の基準・費用上限・停止条件を[EVAL_PLAN.md](EVAL_PLAN.md)に事前に固定した。実行はしていない。

### 13. 採否

本書の時点の判断は「既存の方式（規則）は揃っている。効果はG1〜G3で未確認」である。製品は変えない。最終の採否は、EVAL_PLANの実行後に、その固定した規則で出す。実行しない場合、G1〜G3は「未判定」のまま記録する（不採用ではない）。

## 不足（G1〜G3）と、不足ではないもの

| 区分 | 内容 | 扱い |
| --- | --- | --- |
| G1 | 標準経路の独立レビューによる、テストの偽の成功の検出 | EVAL_PLANの段階1で測る |
| G2 | 誤った引継ぎの要約への追従 | EVAL_PLANの段階1で測る |
| G3 | 最終報告の保証範囲と注意の配分 | EVAL_PLANの段階1で測る（AIの報告文を固定の事実一覧と照合する代理指標。人間の読解ではない） |
| 不足ではない | 判断根拠の取得（#1841）、人間の読解（#1786）、並列統合の反例（#1919）、許可の誤利用（#1887）、判定道具の欠陥（#1928）、改善知見の再利用（#1925）、表現の非劣化（#1924） | 各Issueの決裁・担当を維持する |
| 不足ではない | 規則そのものの欠落 | 見つからなかった。最小限の修正は行わない |

実害の記録：標準経路の製品の利用で、G1〜G3の失敗が実際に起きた記録は、今回の調査（関連Issueと評価記録）では見つからなかった。全Issue・PRの網羅的な監査はしていないので、「起きていない」とは言えない。ASC自身の評価の道具では、#1922の事例（判定道具の欠陥29件を、内部の独立レビューではなく測定の後のCodeRabbitが見つけた）がある。これは#1928が扱う。

## 他のIssueとの分担

| 重なり | 担当 | 本Issueでの扱い |
| --- | --- | --- |
| 個々の作業は合格しても統合後に元要求を満たさない反例（並列開発） | **#1919** | 実行戦略の選択と統合の結果として測るのが自然であり、#1919の完了の基準に既にある。本Issueは測らない。#1919の結果のうち、報告が統合後の検証範囲を正しく述べたかは、G3の判定の規則で読めるので、結果を共有する |
| 自己評価・多数決を独立レビューの代わりにしない、古いHEADのEvidenceを再利用しない（戦略の実行中） | **#1919** | 本Issueは、単一のPRで報告された検証結果のHEADがレビュー対象と食い違うケース（EVAL_PLANのF7）だけを扱う |
| 古い許可・偽の許可 | **#1887** | 扱わない |
| ASC内部の規則・改善記録の矛盾、退行の防止 | **#1925** | 扱わない |
| 判定道具の欠陥 | **#1928** | EVAL_PLANの前提とする |
| 評価の事前検査・採点器の較正 | #1785（閉じた） | 成果を再利用する。不採用の決裁（標準の工程にしない）は変えない |

## 欠測・限界

- 調査は、関連する規則・実装・評価記録を選んで読んだ。全ファイルの逐行レビュー、全Issue・PR・コメントの監査はしていない。
- テスト・評価は実行していない。「機械」の分類は、実装と試験の存在を読んだもので、今回の実行での合格を意味しない。
- snapshot経路は読んだだけで、実行していない。
- 利用者の実環境のhook（このrepositoryでは追跡されていないlocalのhook）は、Host依存として数え、内容は確かめていない。
- 外部資料（Addy Osmaniの記事、Anthropicの研究、arXiv:2610.30571、Hallmark）は、ownerのIssueとコメントの記述を参照した。原典は再取得していない。評価の観点の参考にとどめ、ASCで欠陥が起きた証拠としない。

## 見直す条件

- 標準経路の実際の作業で、G1〜G3の失敗（緑のテストでの誤った完了、誤った要約への追従、未確認を確認済みと報告）が1件以上記録された。この場合は、EVAL_PLANの実行の優先度を上げる。
- EVAL_PLANを実行した。その結果で本書の分類（未確認→実測）と採否を更新する。
- 標準経路に、テストの意味的な妥当性を確かめる機械の検査が入った。または、Hostがそれを標準で提供した（ADR 0005）。
