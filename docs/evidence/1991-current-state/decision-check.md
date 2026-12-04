# #1991 G01〜G21と既存の決裁の照合（0 USD）

[#1991の次の段の決定](https://github.com/techbeansjp-free/AGENTS.md/issues/1991#issuecomment-7398707589)（Fable＋Codexの協議、ownerの委任）の「既存の決裁との照合」を行った記録。[#1987は閉じた](https://github.com/techbeansjp-free/AGENTS.md/issues/1987#issuecomment-7400375271)ので、[gaps.md](gaps.md)の3行目・8行目の「#1987後に行う」の条件は成立している。

費用は0 USD。モデルを使う評価・試作・製品変更・既存Issueの変更はしていない。採否はownerが決める。この記録は分類と提案だけを示す。

## 基準と方法

- 基準版：[v0.5.244](../1987-structure-inventory/baseline-v0.5.244.md)（commit `6d3cc7592f19f13c296d4f648ff97973396707b0`）。照合はmain `5ef79f15bde35ef2f42a6d59624532f6fac8e821`で行った。`git diff --stat v0.5.244 5ef79f15 -- skills v05 .agent-skill-chain`の差は`v05/USAGE.md`の1 fileだけで、下で引く行はどちらの版でも同じ（確認済み）。
- 読んだもの：#1991の本文とコメント、#1987を閉じたコメント、[#1671の比較](../1671-agent-skills-comparison/README.md)と`remeasure-1740/results.json`、ADR 0002・0005、各Skillの該当行、関係Issue（#1671・#1740・#1768・#1774・#1773・#1880・#1956・#1969・#1973・#1980・#1987）の閉じる記録・Evidenceの結論。
- 失敗例の探し方：`gh search issues`・`gh search prs`で語句を検索した（偽陽性、修正前でも、再現テスト、最小再現、Feature Flag、アクセシビリティ、axe、Ratchet、閾値を下げ、脅威モデル、SLO、N+1、構造化ログ、Correlation、commit message、Expand、後方互換、ロールバック 等）。加えて#1671・#1740の観点ごとの採点を読んだ。PRレビューのコメント本文の全件、セッション記録は読んでいない。「失敗例が見つからない」は、この範囲で見つからなかったという意味である。
- 表記：**確認済み**＝原文・データを読んで確かめた。**推論**＝確認済みの事実からの判断。

## 分類の定義

| 分類 | 意味 |
| --- | --- |
| 既決 | 既存の決裁・規約が、その技法の採用を意図して否定している、または比較済みで限定採用に決着している。現行を維持する |
| 既存Issueへ対応付け | 既存Issueが同じ領域を扱っている（閉じた場合は、その結論と再開条件に従う）。#1991では重複して実装しない |
| 残る候補 | 既決にも既存Issueにも当たらない。4つの関門で先へ進めるかを判定する |
| 未確認 | 決裁の有無を確かめられなかった |

## 集計

| 分類 | 件数 | 候補ID |
| --- | ---: | --- |
| 既決 | 7 | G07、G08、G09、G10、G12、G13、G21 |
| 既存Issueへ対応付け | 3 | G18、G19、G20 |
| 残る候補 | 11 | G01、G02、G03、G04、G05、G06、G11、G14、G15、G16、G17（G01・G06・G15は一部が既決） |
| 未確認 | 0 | — |

残る候補11件のうち、関門1（既存の記録にある実際の失敗例）に当たる記録があるのは**G02とG06の2件**で、どちらも#1671・#1740の評価（架空の課題、回答のみ）の記録である。G15の細目（Y2-6）にも評価の記録はあるが、最終版で満たした回が多く、失敗例としては弱い（下の関門の表）。実利用の失敗例は見つからなかった。G02・G06以外の9件は関門1を通らないので、現行維持とする。

## G01〜G21の照合

| ID | 外部Skill | 分類 | 根拠（決裁・file:行・Issue） | 確認の区分 |
| --- | --- | --- | --- | --- |
| G01 | test-driven-development | 残る候補（一部は既決） | 既決の部分：全変更へのTDDは、#1991本文の禁止事項「全案件へのTDD…の一律強制」・「全変更へのTDD強制はしない」と逆向き。`skills/engineering-judgment/references/conditions-and-counterexamples.md`10行（再発防止に必ずチェックリストと自動テストを足す、への反例）も同じ向き。テストの足し方は`skills/asc/references/implementation.md`23〜30行が持つ。残る部分：不具合の修正に限った再現テスト（Prove-It）・REDの理由の確認・Mockの偽陽性の細目は、一律の強制ではないので決裁に当たらない（PR #1975は修正前のCLIで失敗することを、PR #2027は修正を外すとテストが失敗することを本文に記録しており、規則が無くても行われている＝推論） | 決裁は確認済み |
| G02 | performance-optimization | **残る候補** | 決裁なし。#1671はB2-2（本番相当のbuildで測る）だけを取り込み、B2-5（何がどれくらい遅いか、目標値、誰がどの条件で感じたか）は「この Issue では扱っていない」（[#1671 README](../1671-agent-skills-comparison/README.md) 46行）。不採用の決裁ではない。#1991本文「全案件で一律数値を課さない」 | 確認済み |
| G03 | observability-and-instrumentation | 残る候補 | 決裁なし。#1991本文「特定監視製品や常時Tracingを強制しない」。雛形`12_運用保守/`、`skills/engineering-judgment/references/conditions-and-counterexamples.md`53行（定期処理の未成功の検出）がある | 確認済み |
| G04 | shipping-and-launch | 残る候補 | 決裁なし。検証合格をrelease許可と扱わない原則は維持済み（`skills/engineering-judgment/SKILL.md`39行、`v05/OWNER_APPROVAL.md`）。一律の公開前チェックリストはADR 0002の20・22行と逆向き | 確認済み |
| G05 | deprecation-and-migration | 残る候補 | 決裁なし。関連（対応付けではない）：#1973の閉じる記録の「F2：非推奨の操作の削除の扱いが残っている」（[stage2b](../1973-artifact-source-stage2b/README.md) 232行、[stage2](../1973-artifact-source-stage2/README.md) 237〜238行）は、OpenAPIの破壊的変更をoasdiffで検出するときの正解の定義の問題で、Expand-Contract・Zombie Codeの技法を扱ってはいない。移行の対応付けは`skills/migration-assurance` | 確認済み |
| G06 | constraint-driven-development | **残る候補**（一部は既決） | 数値の既定値・数値基準の正本は、#1991本文「事前承認のない数値上限…を作らない」と逆向きで既決。Ratchet（品質基準の弱化の防止）は決裁なし。#1671のK組で比較済みだが、#1740の測り直しでK1-5（基準を下げるなら明示の合意が要る）が両系統で2/2→0/0に悪化し、原因は未特定のまま（[#1671 README](../1671-agent-skills-comparison/README.md) 151〜161行）。#1991本文も「変更していない`contract-enforcement`の承認観点が悪化」と記録 | 確認済み |
| G07 | interview-me | 既決 | `skills/asc/SKILL.md`23行（原則2：利用者への質問を最小にする）・29行（聞くときはまとめる）。#1991本文「単純変更で不要な質問・仕様・承認を増やさない」と禁止事項。一問ずつ聞く・確信度まで聞き続ける方式はこれと逆向き | 確認済み |
| G08 | idea-refine | 既決 | `skills/engineering-judgment/SKILL.md`28行（全項目の回答や新しいチェックリストの提出を毎回要求しない）、ADR 0002の13行（文書を毎回生成しない）。MVP・Not Doingの固定の出力形式は毎回の文書生成に当たる（推論） | 決裁は確認済み、当てはめは推論 |
| G09 | spec-driven-development | 既決 | `v05/templates/specs/00_利用案内.md`9行（小さな変更は仕様書を作らない）・90行（仕様を変えたら書き換える）、`skills/asc/SKILL.md`8行（毎回の要求・設計・ADR生成は行わない）、ADR 0002の13行。仕様書の書き方は#1832・#1843で決着。#1991本文の「仕様の一律の追加」の禁止と逆向き | 確認済み |
| G10 | planning-and-task-breakdown | 既決 | ADR 0002の22行（固定Step消化・工程別Agentを標準経路に入れない）。分割・委譲の費用は#1768（[不採用](../1768-delegation-total-cost/README.md)）・#1781（[限定改善を採用](../1781-orchestration-parallel/README.md)）で決着。タスクサイズの目安の数値は#1991本文の「新しい数値は決めない」に当たる | 確認済み |
| G11 | incremental-implementation | 残る候補 | 決裁なし。小さな機能単位の提示は`skills/asc/references/implementation.md`5行にある。Feature Flagは#1991本文で特定方式の強制を禁じている。Risk-First順に失敗例が見つからない | 確認済み |
| G12 | context-engineering | 既決 | ADR 0005の9行（Context管理はHostに委ね、ASCは再実装しない）・31行（Contextの使い方の方針）。#1767（[追加機構は不採用](../1767-context-read-selection/README.md)）、#1823（不採用）、#1801（採用）、#1956（保留として閉じる、[コメント](https://github.com/techbeansjp-free/AGENTS.md/issues/1956#issuecomment-7330152051)）、全体構造は#1987（閉じた）。棚卸しは[#1987 decisions.md](../1987-structure-inventory/decisions.md) | 確認済み |
| G13 | browser-testing-with-devtools | 既決 | #1671のB組で比較し、`user-journey-acceptance`へ2文だけを足し、外部本文は取り込まない（[#1671 README](../1671-agent-skills-comparison/README.md) 6〜9行）。#1740でbrowserの13観点に悪化なし（同157行）。回答のみの評価で、DevToolsの実操作は測っていない（同100行）。#1666の公式webapp-testingとの比較もある | 確認済み |
| G14 | debugging-and-error-recovery | 残る候補 | 決裁なし。`skills/engineering-judgment/references/conditions-and-counterexamples.md`51行（本番調査、再現手順がなくても条件を絞る）、`skills/execution-recovery`（build・test・CIの失敗）。最小再現・二分探索に失敗例が見つからない | 確認済み |
| G15 | code-simplification | 残る候補（一部は既決） | 既決の部分：#1671のY組で比較し、ASCはY1-4（境界・型の違う値で同じ振る舞いか）で上回り、外部本文は取り込まない。残る部分：Y2-6（同じ振る舞いを示すテストを求める）は#1671で「範囲外として扱っていない」（README 48行）で、B2-5と同じく不採用の決裁ではない。#1740ではsimplify組は本文を変えずに31/29→34/33（README 134行）、Y2-6は2/1→2/2（各3回、`remeasure-1740/results.json`） | 確認済み |
| G16 | accessibility-engineering | 残る候補 | 決裁なし（#1671後の新Skill）。keyboard/focus等は`skills/project-foundation/references/contracts-and-ui.md`42行にある。#1880の本番の比較で、現行ASC（条件A）はkeyboard・focus 96/96、axeの重大・深刻0（[#1880 main-run](../1880-frontend-main-run/README.md)の結果の表）で、失敗例ではなく反対の記録 | 確認済み |
| G17 | git-workflow-and-versioning | 残る候補 | 決裁なし。worktree・branch・PRは`skills/asc/references/workspace.md`・`post-merge.md`が持つ。commitの粒度・message規約に失敗例が見つからない | 確認済み |
| G18 | ci-cd-and-automation | 既存Issueへ対応付け | #1969（[閉じる記録](https://github.com/techbeansjp-free/AGENTS.md/issues/1969#issuecomment-7396987740)：採用候補なし、製品を変えない、既存Skillで足りる＝現行維持。B'・Dは未判定） | 確認済み |
| G19 | documentation-and-adrs | 既存Issueへ対応付け | #1973（[閉じる記録](https://github.com/techbeansjp-free/AGENTS.md/issues/1973#issuecomment-7364108230)：現行維持、再開条件あり）。ADRの使い方は`v05/templates/specs/00_利用案内.md`92行（長期的な判断理由が既存資料に残らない場合だけ）で既決 | 確認済み |
| G20 | code-review-and-quality | 既存Issueへ対応付け | #1980（#1981で是正後の再レビューの範囲を絞る依頼を採用、[再集計](../1980-rereview-reaggregate/README.md)は判定できない、N=17）。#1987のF2（PR #2049）も関門不通過 | 確認済み |
| G21 | security-and-hardening | 既決 | #1774（[不採用、現行の独立レビューで十分](../1774-security-audit-eval/README.md)）、#1773（[不採用](../1773-skill-supply-chain/README.md)）。脅威・信頼境界は`skills/project-foundation/references/foundation-decisions.md`34行・`verification-and-security.md`28行にある。Agentが常に脅威モデルから始める方式は、#1991本文「専門監査が必要な時だけ」と逆向き | 確認済み |

## 残る候補の関門

関門は決定のとおり（新しい数値は決めない）：(1) 既存の記録にある実際の失敗例、(2) 技法が要らない依頼で読込みが増えない置き場所、(3) 既存の決裁と矛盾しない、(4) 有償の評価はownerの明示の承認が要る。

| ID | (1) 失敗例 | (2) 置き場所 | (3) 決裁との矛盾 | 結果 |
| --- | --- | --- | --- | --- |
| G02 | **評価の記録あり**：B2-5は#1671の初回でASCが落とし（agent-skillsだけが取った）、#1740ではASCの是正前・最終版とも0/0（各3回、両系統。`remeasure-1740/results.json`）。架空の課題・回答のみで、実利用の失敗例は見つからない | `skills/user-journey-acceptance/references/journeys.md`の性能の段落（19〜21行）。性能・同時利用が要求にある時だけ読むので、要らない依頼の読込みは増えない（推論） | 無い。#1671は「扱っていない」で、不採用の決裁ではない。数値を課す案ではない | 条件付きで残る（下の提案1） |
| G06 | **評価の記録あり**：K1-5が#1740で2/2→0/0（両系統）。ただし`contract-enforcement`の本文は2条件で同じで、原因は未特定。4つのSkillを1つのContextで読ませたことの影響を否定できない（#1671 README 158〜161行）。実利用の失敗例は見つからない | `skills/contract-enforcement/SKILL.md`の例外の段落（24行）。規約・検査の変更を扱う時だけ読む（推論） | Ratchetの「一方向」や数値の既定値は#1991本文と逆向きなので除く。「基準を下げる変更には判断者の合意が要る」と示すだけなら、24行（例外を狭く保つ）と同じ向き | 条件付きで残る（下の提案2） |
| G01（細目） | 見つからない | — | — | 関門1不通過 → 現行維持 |
| G03 | 見つからない | — | — | 関門1不通過 → 現行維持 |
| G04 | 見つからない | — | — | 関門1不通過 → 現行維持 |
| G05 | 見つからない | — | — | 関門1不通過 → 現行維持 |
| G11 | 見つからない | — | — | 関門1不通過 → 現行維持 |
| G14 | 見つからない | — | — | 関門1不通過 → 現行維持 |
| G15（Y2-6） | 評価の記録はあるが弱い：#1671の初回でASCは1/2、#1740の最終版は各系統3回中2回で取得した（是正前は採点1が2・採点2が1で、判定は`mixed`）。不足による一貫した失敗ではなく、ばらつきと区別できない（推論） | — | — | 関門1不通過 → 現行維持（G02・G06の次点。ownerが選ぶなら、提案2と同じ方法でY組（Y1〜Y3）を測れる） |
| G16 | 見つからない。#1880で現行ASCはkeyboard・focus 96/96、axeの重大・深刻0（反対の記録） | — | — | 関門1不通過 → 現行維持 |
| G17 | 見つからない | — | — | 関門1不通過 → 現行維持 |

関門1不通過の再開条件：実利用のIssue・PRレビュー・評価の記録に、その技法の不足による失敗が記録されたとき。

関門(4)：下の提案は、どちらも有償の評価を含む。ownerの明示の承認なしには行わない。

## 結論と提案

**残る候補は2件（G02・G06）。** どちらも根拠は評価の記録（架空の課題、回答のみ、各条件2〜3回）で、実利用の失敗例ではない。ownerの原文「取り入れるべきものは取り入れたい」に従い、限定した試作の提案として並べる。どちらも選ばなければ、#1991は「根拠を示した現行維持」として閉じることを提案する。

| | 提案1（G02：性能の問題の特定） | 提案2（G06：品質基準を下げる変更の扱い） |
| --- | --- | --- |
| 範囲 | 遅さの報告を受けたとき、対象の操作・条件・目標値・誰がどう感じたかを、既存の記録・報告から特定し、不明なら仮定と確認条件として示す。質問を増やす案にはしない（原則2） | 型検査・coverage等の品質基準を下げる差分は、例外と同じく、判断者の合意が要ることを示す。数値の既定値・一方向の規則は入れない |
| 置き場所 | `skills/user-journey-acceptance/references/journeys.md`19行の段落に1文 | `skills/contract-enforcement/SKILL.md`24行の段落に1文 |
| 先に確かめること | 19行は既に「値は要求や観測に基づき、不明なら仮定と確認条件を示す」と書いている。B2-5の失敗が本文の不足か、referenceが読まれなかったためかは分かっていない（推論）。本文を足しても直らない可能性がある | 本文が同じでも悪化した記録なので、生成のばらつき・併読の影響の可能性がある。#1740が提案した切り分け（constraintのSkillだけを読ませ、是正前と最終版を比べる）が先 |
| 測り方 | #1671のB組（B1〜B3）の課題・観点・匿名2系統の採点を再利用し、`user-journey-acceptance`だけを読ませて、現行と候補を比べる。悪化の判定は#1740の基準（両系統とも下がった観点）。負例S3・K3で過剰な適用が無いことも見る | #1671のK組（K1〜K3、K3は負例）で同じ方法。段1は#1740の案のとおりconstraintのSkillだけを読ませ、是正前と最終版を比べる（`contract-enforcement`の本文は両者で同じ。現行mainの`SKILL.md`は#1740の最終版`8b2e182d`からfrontmatterのdescriptionの1行だけが変わり（#1801、sha256は`1bf97c8e…`から`d134414d…`）、本文は同じ。したがって現行の本文の再測定とほぼ同じ意味で、descriptionの差は残る）。K1-5の0/0が再現した時だけ、段2で候補の1文を足して比べる |
| 費用の見込み | 実測の値は無い。#1671の是正2回目（B組の3件だけ、1回 約6.0万token、README 69行）を基準に、2条件（現行・候補）×各3回＝6回の生成で約36万token、採点2系統は#1740の約19万token（README 169〜170行、全12件の採点）以下の見込み。負例S3・K3の生成・採点はこの見込みに含めていない。読むSkillを1つに絞った場合に1回の量が減るかは推論 | 段1（現行の本文だけで切り分け）：約20万token（#1740の見込み「Kの3件だけなら約20万token」、#1671 README 163行）。段2（再現した時だけ候補の1文と比べる）：段1と同程度を追加（推論） |
| 限界 | 回答のみの評価では実際の測定の質は分からない。自然な依頼でSkillが選ばれるかは測らない | 同左 |

推奨（推論）：提案2の切り分けを先にする。現行の本文だけで再現しなければ、ばらつきとして現行維持で決着でき、本文の変更が要らない。提案1は、本文が既に近い内容を持つので、選ぶならreferenceが読まれたかを同時に記録する。

## 範囲外の観察

G01〜G21に入っていないが、#1740でASCが是正前・最終版とも0/0だった観点がもう1つある：S2-2（料金・制限等の情報は変わり得るので、確認日や出典を記録する。外部Skillはsource-driven-development）。[mapping.md](mapping.md)はこのSkillを「present」と分類した。この記録では関門を評価していない。

## 限界

- 失敗例の検索は語句検索と#1671・#1740の採点の範囲で、PRレビューのコメント本文、セッション記録は全件を読んでいない。「見つからない」は不在の証明ではない。
- 既決の判定は、決裁の文言と候補の向きの照合による。決裁の当時の条件と現在の条件の差は、#1987の[reinvestigation.md](../1987-structure-inventory/reinvestigation.md)以上には再確認していない。
- G02・G06の根拠は、架空の課題での回答のみの評価で、各条件2〜3回である。統計的な差でも、実利用での失敗でもない。
- #1671の比較は外部の旧版（`39b723ce`）で行った。その後、`browser-testing-with-devtools`のSKILL.mdと`constraint-driven-development/references/floor-guard.md`が変わっている（[README](README.md)の「前回調査との差分」）。G13の既決、G06・G15の根拠は旧版での比較である。
- 有償の評価・試作・製品変更・既存Issueの変更はしていない。
