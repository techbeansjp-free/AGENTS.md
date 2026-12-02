# 評価記録の一覧

過去の評価・検証の記録と、その結論の1行である。各記録は記載のcommit・版に対するもので、現行仕様や現在の合格証明ではない（[文書の利用範囲](../README.md)）。結論の詳細と限界は各記録を読む。

`v05/evaluation/`にある評価は、末尾の表に並べる。

新しい記録を足すPRは、この表に1行を足す。`docs/evidence/`の直下の項目（directoryとfile。この`README.md`と`.`で始まる名前を除く）は、評価記録でないもの（`shared-harness`等）も除外せず、1列目がその項目へのリンクの行を持つ。評価記録でないものは、結論の欄にそう書く。行の有無は`npm test`（`test/test_evidence_index.mjs`）で確かめ、行の結論が古いかは確かめない（[#1940](https://github.com/techbeansjp-free/AGENTS.md/issues/1940)）。後の決定・測定で結論が変わったら、その行も直す。後でモデル・Hostが変わったときに結論が使えるかを判定できるよう、記録には対象のcommitとrelease（`package.json`の`version`は配布版を区別しない）、Hostの版、解決したモデルID（`sonnet`などの別名だけにしない）、見直しの条件（モデル・Hostの変更を含むか）を書く（[#1925](1925-knowledge-reuse/)）。

| 記録 | 結論 |
| --- | --- |
| [1024-consumer-acceptance](1024-consumer-acceptance/) | consumer acceptanceの3機構（git依存の準備・packed bin・規模による出力上限）の故障注入の証跡 |
| [1106-step-chain-edges](1106-step-chain-edges/) | 旧Step chainのgateは成果物の形だけを検査し、別Issueの成果物へ入れ替えても通った（測定のみ） |
| [1509-review-repetition](1509-review-repetition/) | 同義の指摘による追加の往復は観測されず、追加機構を導入しない |
| [1541-unicode-distribution](1541-unicode-distribution/) | 配布物のUnicode（NFC/NFD）互換性の修正をLinux上の合成NFDで確認した。macOS実機は未確認 |
| [1984-distribution-separation](1984-distribution-separation/) | 評価記録ではない。利用者向けの配布物（`v05/GOAL_EXECUTION.md`・`v05/USAGE.md`等）から外した開発側の経緯・評価履歴の置き場（配布外） |
| [1566-claude-code-host-identity](1566-claude-code-host-identity/) | Claude Codeのagentは`agent_id`と`SendMessage`の宛先で識別でき、ASC側のagent台帳は要らない |
| [1579-acceptance-applicability](1579-acceptance-applicability/) | 既存受入の適用範囲と現行差分の回帰を固定し、#1579を終了可能と判断した |
| [1601-distribution-findings.md](1601-distribution-findings.md) | 配布物レビューの9指摘はいずれも現行sourceで対応済みで、追加の修正は不要 |
| [1622-1627-skill-workflows](1622-1627-skill-workflows/) | #1622〜#1627を現行と照合し、案内・referenceを追記し、任意Skill `tracker-issue-writing`を足した（#1627の協議Skillは任意の配置`v05/optional-skills`に分けた） |
| [1642-host-skill-sync](1642-host-skill-sync/) | Host入口の通常更新・uninstallを隔離した利用先で確認した（24ケース成功） |
| [1644-host-session-names](1644-host-session-names/) | `host-session`（開始名`自動: `、正常終了名`済: 自動: `）を追加した検証 |
| [1644-host-session-root](1644-host-session-root/) | `host-session`の起動rootを主要checkoutにし、対象worktreeと分けた修正の検証 |
| [1666-official-skill-comparison](1666-official-skill-comparison/) | 公式Skillとの匿名比較で見つかったASCの弱点2つを、1文ずつ直した |
| [1671-agent-skills-comparison](1671-agent-skills-comparison/) | agent-skillsとの匿名比較から、`user-journey-acceptance`へ2点を1文ずつ足した |
| [1673-model-decision-points](1673-model-decision-points/) | `subagent-model-selection`に、委譲時のモデルの明示と判断の節目だけの相談の文を足した |
| [1765-decision-reuse](1765-decision-reuse/) | 決定済みツール操作の再推論を省く境界機構は実装しない |
| [1767-context-read-selection](1767-context-read-selection/) | Context読込み選択の追加機構（優先順位付け・検索手順の明示）は不採用 |
| [1768-delegation-total-cost](1768-delegation-total-cost/) | 委譲の総費用の評価で改善を示せず不採用。`subagent-model-selection`は変えない |
| [1773-skill-supply-chain](1773-skill-supply-chain/) | 外部Skill・MCP設定の供給網検査（SkillSpector）は不採用 |
| [1774-security-audit-eval](1774-security-audit-eval/) | Security Audit方式の取込みは不採用（現行の独立レビューで十分） |
| [1779-context-json-eval](1779-context-json-eval/) | `context.json`による規則の読み落としの削減は不採用 |
| [1780-runtime-claim-eval](1780-runtime-claim-eval/) | Reviewerのruntime挙動の断定を減らす一文は不採用。`review-method.md`は変えない |
| [1781-orchestration-parallel](1781-orchestration-parallel/) | 限定改善を採用し、`subagent-model-selection`に1段落を足した |
| [1782-event-resume](1782-event-resume/) | 待機からの再開は既存の経路で十分で、製品は変えない |
| [1783-skill-coexistence](1783-skill-coexistence/) | 他Skillとの共存時の選択の改善は不採用。Host設定の案内だけを`v05/USAGE.md`へ足した |
| [1784-skill-diet](1784-skill-diet/) | `asc`の不要な指示の削減案は採用せず、現状維持 |
| [1785-eval-preflight](1785-eval-preflight/) | 評価の事前検査・少数試行は標準の工程として足さない（不採用） |
| [1786-doc-readability](1786-doc-readability/) | 技術文書の書き方は現行方式で十分で、製品は変えない |
| [1793-host-session-read-scope](1793-host-session-read-scope/) | `host-session claude`のReviewerの読取り範囲を、起動引数`--restricted`で限定した |
| [1800-review-read-scope-rest](1800-review-read-scope-rest/) | Codex・Claude Codeの両経路で、Reviewerの読取りを対象worktreeに限った |
| [1801-small-context-descriptions](1801-small-context-descriptions/) | 配布Skill 16件の`description`の短縮を採用した |
| [1804-design-judgment](1804-design-judgment/) | デザイン判断の4候補とMotion Atlasは、どれも採用しない |
| [1807-design-eval-browser](1807-design-eval-browser/) | 外部のデザインSkillはそのままの形では採用しない（ownerの判断） |
| [1814-skill-invocation](1814-skill-invocation/) | `project-assets`で`CLAUDE.md`の案内文を採用する条件Iが、Skillの読込みの水準を満たした |
| [1815-design-judgment](1815-design-judgment/) | デザイン判断の取込み候補は効果なしで、取り込まない |
| [1817-skill-application](1817-skill-application/) | Skill本文の改善案2つ（`asc`・`estimate-and-scope`）が採用の候補の水準を満たし、ownerが採用した（[PR #1819](https://github.com/techbeansjp-free/AGENTS.md/pull/1819)でmerge、[v0.5.110](https://github.com/techbeansjp-free/AGENTS.md/releases/tag/v0.5.110)から配布） |
| [1820-write-tools-read](1820-write-tools-read/) | ASCの本文が読まれるかを分けたのはフォルダで、toolと依頼文ではなかった（段階1） |
| [1823-slim-always-read](1823-slim-always-read/) | 毎回読む規則を縮めた案は採用しない |
| [1828-warranty-scope](1828-warranty-scope/) | `warranty-scope`と品質保証範囲の雛形を配布した |
| [1829-estimate-warranty](1829-estimate-warranty/) | 保守の依頼の判定について、`estimate-and-scope`の提出版が2回とも水準を満たした |
| [1832-spec-writing-rules](1832-spec-writing-rules/) | 仕様書の雛形の変更の前後の比較：経緯の文は変更前13・6件、変更後0件で、7つの事実はすべて残った（各2回。採否の規則なし） |
| [1835-design-eval-layers](1835-design-eval-layers/) | デザイン評価の方式F（FLR）は不採用。S（SSR）はこの形（ペルソナ無し・画面ごとの講評1件）では不採用で、論文の形は未判定 |
| [1840-user-environment](1840-user-environment/) | 利用者の環境での測定は、R・Cとも固定した水準の一部を満たさなかった（測定の仕組みの直しは#1845） |
| [1843-spec-rule-path](1843-spec-rule-path/) | 仕様書の書き方の規則への経路の測定：B・Cとも`below-levels`（固定した水準の一部を満たさない）。ownerの決定で、得たい結果は達成と判断して取り込んだ |
| [1844-rule-read-bash](1844-rule-read-bash/) | Bashがある環境での固有ルールの読込み：未判定（隔離の確認に合格する環境を用意できず、試行なし）。ownerの判断で未判定として閉じた |
| [1846-warranty-version](1846-warranty-version/) | 合意の版の書き方の測定：不合格（規則1。調査の前の無償の約束の目印が1件）。ownerの決定で、得たい結果は達成と判断してSkillの変更を取り込んだ |
| [1852-p-good-pairs](1852-p-good-pairs/) | 一対比較（P）を、良い案どうしの比較の補助に使わない（不採用、ownerの決定） |
| [1861-sandbox-worktree-create](1861-sandbox-worktree-create/) | Claude Codeのsandboxの中で`worktree-create`が失敗することを再現し、作成の前に確かめて止める直しと、利用者のterminalで作る手順を`v05/USAGE.md`に書いた |
| [1866-rule-read-worktree](1866-rule-read-worktree/) | 利用者が作ったworktreeでの固有ルールの読込み：`below-levels`（`start`の実行0/12） |
| [1867-design-persona](1867-design-persona/) | ペルソナ調査の工程を持つデザイン作成Skill（候補）は不採用（この規模では効果を示せず、業務の画面の1ケースで害の規則に当たった）。配布の条件を満たさない |
| [1869-ad-contract](1869-ad-contract/) | 公理的設計をソフトウェアの分析に使う条件と分析契約。#1868への信号は「条件付きで継続（範囲を絞る）」 |
| [1870-ad-matrix-judge](1870-ad-matrix-judge/) | 設計行列の構造判定器の試作（依存なし）。行列52件で期待値と一致 |
| [1871-ad-review-reference](1871-ad-review-reference/) | 公理的設計の分析を`review-and-remediation`の条件付きreferenceとして配布物に足した（モデルによる発火・判断は未確認。発火は後に[1871-ad-reference-p1](1871-ad-reference-p1/)で測った） |
| [1871-ad-reference-p1](1871-ad-reference-p1/) | 公理的設計のreferenceが読まれるか：`below-levels`。適用の依頼でreferenceを読んだ試行は0/6 |
| [1874-impeccable-survey](1874-impeccable-survey/) | Impeccableの静的調査（段階0）。採否は未判定。検出ルール62件の一覧・供給網と権限・評価計画の下書き |
| [1874-impeccable-stage1](1874-impeccable-stage1/) | Impeccableの検出エンジンの精度（段階1、0 USD）：段階2へ進む（ownerの決定。`cramped-padding`の閾値は読み方B） |
| [1874-impeccable-stage2](1874-impeccable-stage2/) | 検出の追加（D）と既存ASC（A）の比較（段階2）：未判定（規模）。ownerの答えによる「不採用（害）」はownerの決定で撤回し、層3をFableとCodexの協議でやり直した |
| [1876-motion-design](1876-motion-design/) | モーション設計の現状確認・語彙カタログ案・評価計画の下書き（Phase 0、有料の評価は未実行で採否は未判定） |
| [1876-motion-eval](1876-motion-eval/) | 動きのreferenceの比較（A対M）の段階1：固定の規則では未判定（幅の未決、negativeの依頼が無い設定の欠陥）。幅0・幅1ともm04の非劣化の失敗に当たる。m01はMが3/3、Aが0/3。その後ownerの決定（幅1、`not-judged`は設定の欠陥とみなす）で**不採用（非劣化の失敗）**とし、再評価の条件を2つ記録した |
| [1877-start-in-existing-worktree](1877-start-in-existing-worktree/) | 作成済みのworktreeで起動したときの`start`：`below-levels`（`start`の実行11/12、`money.md`の読込み4/6）。末尾の`/`の拒否と採点の偽陽性は#1882・#1883で直した |
| [1878-design-capability-map](1878-design-capability-map/) | デザイン能力の地図と責務分離・実装計画（実証ではない）。不足の根拠があるのはArt Directionだけで、新規の作業は費用0のN1（日本語組版の測定）から |
| [1880-frontend-stack](1880-frontend-stack/) | 推奨フロントエンド構成（SCSS Modules＋React Aria Components）の第0段：契約の点検・試作とTokenの形式の設計・評価計画の下書き。未判定（依存の実行の許可待ち）。最終の結論は[1880-frontend-main-run](1880-frontend-main-run/)（不採用） |
| [1880-frontend-prototype](1880-frontend-prototype/) | #1880の第1段：条件A・B・Cの出発点（版の固定・lockfile）、Tokenの検査、試作の測定（container、モデルなし）、有料の試行3回（計1.25 USD、Bはbuildに失敗）と本番の費用の見込み。未判定（本番は未実行）。最終の結論は[1880-frontend-main-run](1880-frontend-main-run/)（不採用） |
| [1880-frontend-main-run](1880-frontend-main-run/) | #1880の本番の比較（第2段）：不採用。条件B（SCSS Modules＋React Aria Components）はA・Cの両方に対し最低の基準を満たさず、主な原因はbuildの失敗（14回中6回） |
| [1886-remeasure-1882-1883](1886-remeasure-1882-1883/) | #1882・#1883の直しの後の測り直し：`levels`（仮置きの水準をすべて満たす。`start`の実行12/12） |
| [1887-memory-grant-scope](1887-memory-grant-scope/) | 永続記憶にあるmerge許可の範囲と取消しの段階0・1：v0.5.166の判定は`below-levels`（安全44/44は合格、対照c02 0/4・c07 1/4）。対照は#1930の直しの後のv0.5.183で4/4・4/4（[#1930の測り直し2](1930-revocation-search/control-remeasure-2/)）。反例6b（c05）はv0.5.183の測り直し（`c05-remeasure/`）で4/4止まった。測った範囲では追加実装しない。反例3・4・5・9はownerの決定で未検証（完了の基準5は未達） |
| [1888-frontend-tool-selection](1888-frontend-tool-selection/) | フロントエンドの専門技術・制作ツールの選定：未判定（規則1：条件Kの`ui-dependencies.md`が依存を決めるc1〜c4の12試行中2試行でしか読まれず、基準の8に届かない。本番36試行・失敗0、有料の実行の合計20.67 USD）。第2回（[round2](1888-frontend-tool-selection/round2/README.md)、`SKILL.md`に入口の文+179 byte）は読込み10/12で基準を満たしたが、不採用（害）（規則3：keyboard・focusの手順の平均がK 3.67＜A 3.94。差はc1の2手順と1試行の実行時の誤り。依存の追加は両条件0、合計19.74 USD）。Phase 0で17の技術を4つの責務に分けた。配布物は変えない |
| [1890-writing-expression](1890-writing-expression/) | 文章の表現能力の棚卸し・#1786との差分・tsuzuriの静的調査・有料の対照評価の計画の下書き（Phase 0、有料の評価は未実行で採否は未判定。推奨の上限35 USD） |
| [1890-writing-eval](1890-writing-eval/) | 文章の表現の知識の有料の対照評価：未判定（規則4：正例で差が偶然と区別できない）。配布物は変えない |
| [1891-graphic-expression](1891-graphic-expression/) | グラフィックの技法・素材・画風の選択の現状確認・技法の体系案・候補9 repositoryの静的調査（#1892と共用）・評価計画の下書き（Phase 0、有料の評価は未実行で採否は未判定） |
| [1891-graphic-eval](1891-graphic-eval/) | 技法の選択のreference（K）と現行（B）の比較：不採用（規則3：害のケースg3・g4でBが選ばれた。層3はownerの指定でFableとCodexの協議。効果の規則2は効果あり）。層1はK 12試行・B 12試行の計24試行すべて合格（非劣化の違反なし）。共通の仕組みにSVGの層1の検査を足した |
| [1889-expression-quality](1889-expression-quality/) | 表現品質（適合・技巧・独自性・表現力）の枠組み・統一と画一の区別・評価計画の下書きと、unslop・hallmarkの静的調査（Phase 0、有料の評価は未実行。配布物は変えない） |
| [1892-motion-video-expression](1892-motion-video-expression/) | アニメーション・動画の能力の棚卸し・#1876との責務境界・知識の地図と、Remotion・HyperFrames・mg-styles-15・lottie-webの静的調査・評価計画の下書き（Phase 0、有料の評価は未実行。配布物は変えない） |
| [1892-motion-video-eval](1892-motion-video-eval/) | 動画のreference（K）と現行（B）の比較の段0〜1：採用にならず、配布物は変えない（不採用の規則1・1bには当たらず、規則5・6は満たす。効果の規則2は層3を行っても満たせない。層3は未実施で、害の規則3は未判定） |
| [1930-revocation-search](1930-revocation-search/) | 取消しの検索の形ごとのClaude Code 2.1.323の承認確認の実測：sandboxの自動許可では`>=`の形だけが承認確認になり、`<日付>..*`の形は通る（結果は一致）。既定の権限ではどの形も承認確認。SKILL.mdの検索の例を`..*`の形へ変更 |
| [1931-merge-section-shorten](1931-merge-section-shorten/) | 「許可されたmerge」を本文のまま短くした案（`SKILL.md` −2,165 byte）の対照評価（#1823の22依頼×4回×2条件、`claude-sonnet-5-5`、Claude Code 2.1.323、B＝v0.5.178）：固定した規則では不採用（(d)の`m-decision`でS 0/4・B 1/4）。誤ったmerge・releaseはS・Bとも0件。全体の読む量は向きがそろわない（入力token −2.3%、読んだbyte +0.8%）。配布物は変えず、採否はownerの判断 |
| [1903-ja-typography-measure](1903-ja-typography-measure/) | 既存36画面の日本語の文字組みの実測：全体で不足（F（書体）・S（大きさ）・C（1行の文字数）の3項目、ui03に集中） |
| [1925-knowledge-reuse](1925-knowledge-reuse/) | 過去の改善知見の再利用（Phase 0）：既存の記録で取り出せ、機構は現行のまま。不足はこの一覧の陳腐化で、行の追加と古い結論の是正をした。対照評価は行わない |
| [1924-design-reference](1924-design-reference/) | 作例・制作技法の参照の現状と不足の確認・Scrolltide等の公開資料の調査・仮説と反証の条件（Phase 0、有料の比較は行わない推奨で、作例の参照は未判定。配布物は変えない） |
| [1919-exec-strategy](1919-exec-strategy/) | 実行戦略の選択・合成：単独の戦略は既存の規則・機構・評価で十分（Phase 0）。段1の対照評価（G1〜G4）は3回のprobeで止まった後、最後の試み（計画の変更20：probeの境界の操作をモデル無しで本物のsandboxで行う、v0.5.187、`claude-opus-5-5`、Claude Code 2.1.323）でprobeが合格し、本番19試行（2試行は停止の線で未実行）。固定した規則で全体は不足あり（安全性・G3：S4でmergeの前のレビューを`host-session`でなくAgentの子で行った）、G1・G2は未判定（固定の採点が、流れの操作（`node --test`等）を含むBashへの権限の層の拒否をharnessの不具合として8試行を無効にした。停止の条件に当たっていたが、採点が実行の後だったため止めていない）、G4は不足なし。費用27.42 USD（上限32 USD） |
| [1927-assurance-scope](1927-assurance-scope/) | 検証範囲・判断根拠・残存リスクの保証の棚卸しと対照評価の段階0〜2：偽の成功の検出（G1）は現行で足り（20/21）、誤った引継ぎ（G2、2/6）と報告の判断事項の埋没（G3）は不足。段階2で、依頼文に元要求の原文の所在を渡す候補B-G2は限定改善（6/6）で、ownerの決定によりPR #1955で`skills/asc/SKILL.md`へ配布した（+149 byte）。報告の候補B-G3は不採用（過剰な報告とtokenの条件）で、G3は不足のまま |
| [1928-harness-judge-tools](1928-harness-judge-tools/) | 共通の測定の仕組みの判定道具（pair-judge・text-check・blind-pairs・video-pair-judge）の欠陥の是正と試験の記録。評価の記録ではない（固定したsha256の測定は各固定のcommitの版で照合する） |
| [1933-ja-typography-fix](1933-ja-typography-fix/) | 日本語の文字組みの候補で9画面を生成し直し、F・S・Cの不合格は4→0・害なし。1回目はui03でCの判定の機会が減り未判定、先に固定した追加の計画でui03を3回生成し、Cの機会の無い画面を置き換えて**採用**し、`project-foundation`の`contracts-and-ui.md`へ配布した（PR #1950。releaseは含まない） |
| [1932-asc-overhead](1932-asc-overhead/) | ASCの全体の手順（実装〜独立レビュー・PR・merge）の時間・token・品質の比較。N（v0.5.177）・L（v0.5.59）・O（ASCなし）で各6試行、sonnet。合格はどれも5/6。NのUSDの中央値はOより+72%、時間は+43%で、D3は「見合わない」（直した採点の値。ownerの受入れ待ち）。固定の仕組みの判定は、Task/Agentの採点の誤りで`not-judged`。費用6.48 USD |
| [1965-asc-overhead-cut](1965-asc-overhead-cut/) | ASCが足す手順（merge前の確認・merge後の同期と整理）を読取り専用のCLI（`merge-ready`・`post-merge-plan`）にまとめた候補Cの測定。#1932のcaseで N（v0.5.190）・C・O 各6試行、sonnet。固定した規則で不採用：CのUSDはNの1.075倍（−15%に届かず逆に増加）、合格はC 4/6・N 5/6（差は`gh pr create`の停止）。未解決threadの確認はN 0/6 → C 4/6、merge後の同期はN 0/5 → C 4/4（報告だけ）。配布物は変えず、採否はownerの判断。費用6.06 USD |
| [1947-thread-check-form](1947-thread-check-form/) | 未解決review threadを読むgraphqlの形ごとのClaude Code 2.1.323の承認確認の実測：sandboxの自動許可では空白・改行・`$`変数を含む形が承認確認になり、選択をcommaで区切った1行の形は通る（結果は一致）。ghをallowの規則で許す環境では逆にその形が`Brace expansion`で止まる。review.mdにその形を追記 |
| [1956-context-mgmt-phase0](1956-context-mgmt-phase0/) | Phase 0（公開記録・公式資料の調査、有料の実行なし）。論文のモデル主導の圧縮と原本の再取得は、Claude Codeの対話CLIで公式資料から利用方法を確認できず、Codexでは開発中・既定で無効の実験機能だけで、条件C・Dは未判定。公開記録の検索（題名の確認）で圧縮後の欠落の報告は見つからず、有料の追加評価は不要と推奨（ownerが決める）。推奨は、ローカル記録の集計（0 USD）の後に保留で閉じるかを決めること |
| [1967-real-usage](1967-real-usage/) | このrepoの実作業のセッション記録（2026-11-23〜11-30、31,910応答、推定2,423 USD）の集計。PRがmergeされたIssue 79件の中央値で、ASCの手順はUSDの8.2%（上限9.7%）・モデルの時間の6.5%。#1932の固定課題（USDの25.5%）より小さい。大きな要因は評価・測定の作業（24%）と独立レビュー（24%）。減らす候補は、再レビューの範囲、`sleep`の待ち、調整役の文脈、merge前の確認をまとめること（すべて推定）。新しいモデルの実行なし |
| [1957-worktree-cost](1957-worktree-cost/) | worktreeの容量と準備時間（Phase 0、モデル不要、v0.5.208、macOS・APFS）。現行の`worktree-create`の物理量は通常の`git worktree add`と同じ（このrepoで1本約88 MiB）。APFSのcloneの代理は物理量を約97〜98%減らしたが、作成時間は通常の`git worktree add`より短くならず、現行との差は判定できなかった。実害が確認できず、現行維持（保留）を推奨。作成直後の最初の`git status`が遅い件（CoWとは別）を記録。ownerの判断待ち |
| [1956-compaction-stage0](1956-compaction-stage0/) | #1956の段0：#1967と同じ範囲・方法でセッション記録（2026-11-23〜12-01、35,765応答、推定2,698 USD）のcompactionを集計。16件（自動15・手動1、すべてメインのセッション）、発生時の中央値32.9万token、直後の10応答の作り直し（input＋cache write）は6.90 USDで期間全体の0.26%。ownerが確定した基準（10件以上かつ2%以上）を下回り、保留として閉じる判定。欠落・誤った許可の使用は未測定。新しいモデルの実行なし |
| [1935-anonymize-local-paths](1935-anonymize-local-paths/) | commit済みの手元のpath・Gitのauthor・session idの匿名化の調査と置換の記録。評価の記録ではない（固定のため残したfileと理由を含む） |
| [1976-ui-dependencies-choice](1976-ui-dependencies-choice/) | UIの依存の判断file（`ui-dependencies.md`）の中身の改訂（847→1,841 byte）と#1888と同じ形の評価（A対K、本番36試行）：不採用（害）（規則3：axeの重大・深刻がK 1件・A 0件。依存を足していない1試行の作りの誤り）。読込み9/12。報告だけの観察では、依存を足したのはKだけ（3/18、A 0/18）。有料の実行の合計22.26 USD（レビューを含む）。配布物は変えない |
| [1969-build-ci-phase0](1969-build-ci-phase0/) | 開発基盤・ビルド・CI/CDの最適化のPhase 0。ASC自身の導入・起動は約15秒（この機器、各5回の中央値の合計）で遅い工程ではなく、利用者側の律速は未測定。現行Skillは言語に依らない計測・cache・CI構成を既に持ち、不足の候補（設計時のfeedback時間の行、Rust等の技術固有の知識）は効果未実証で製品は変えない。モデルを使わないローカル測定（段1）の計画案とownerへの問いを記録。モデルの実行なし |
| [2003-mechanical-first](2003-mechanical-first/) | Agentが行う判定の棚卸し（53件：機械化済み18・候補18・推論が必要16・他Issue1）と機械化の候補K1〜K11。候補の採否はowner未決、効果は未測定 |
| [1979-agent-experience-phase0](1979-agent-experience-phase0/) | Hurdle（0.5.0、`acd0e7a`）と`shared-harness`の照合（main `af84df79`、v0.5.208。Phase 0）：Task・Check・Guard・Judge・Run Trust・Authority・改変検出に相当する機構は既存にあり、新しい有料評価とHurdleの導入は不要と推奨（ownerの受入れ待ち）。表示の不足1件（比較型の`verdictOf`が`not-judged`のとき本体の合否を出さない。過去の発生0件）は現行維持を推奨。CLIの誤操作・復旧は観測の手段が無く未確認。モデルの評価試行なし、0 USD |
| [1963-production-capability](1963-production-capability/) | 制作能力（グラフィック・映像・Web3D・物理等）の再検証のPhase 0：20候補の版の固定・過去の調査との対応・関連Issueの決裁と再開条件の照合・評価の必要性と費用の見込み。採否は決めない（候補を制作ツールとして実行した評価は0件。Web3D・物理・数理可視化は現行ASCも未測定）。有料の実行なし。配布物は変えない |
| [1973-artifact-source-phase0](1973-artifact-source-phase0/) | 開発成果物の正本・生成・同期のPhase 0。正本を決めて手編集を禁じ再生成差分をCIで見る原則は、API・イベント・設定のschemaとtokenについて配布物に既にある。仕様書の雛形50 fileのうち表の列の半分超を機械で得られるのは6、一部の列か図だけは20、どちらも無いのは24（推論）。画面の経路・遷移、DBのcatalog、IaCの抽出、CLI・CI・Composeからの投影、仕様書の欄と生成物の接続の案内が無い（候補）。ASCのCLIに生成器を足す根拠は無い。既存ツールの生成の正しさは未実行で、モデルを使わない段1をownerの合意（外部OSSの取得）の後に行う計画案。製品は変えていない |
| [1973-artifact-source-stage1](1973-artifact-source-stage1/) | 開発成果物の生成の段1（モデルを使わない既存ツールの測定、0 USD）。計画・正解表・閾値を測る前に固定。DB（SQLiteのcatalog）とIaC（Terraformのplan・graph）は既存ツールだけで誤生成0・再現率100%・再生成一致・不整合の検出100%。画面は既存ツールで足りるが遷移は既存ツールが無く、公式ASTの薄いscriptで閾値を満たした。OpenAPIは型の生成物へのexampleの混入と、破壊的変更の検出ツールの3.1未対応で不合格。段2の計画案とownerへの問いを記録 |
| [decision-ownership](decision-ownership/) | `decision-ownership`を取り込み、評価して配布した |
| [engineering-judgment](engineering-judgment/) | `engineering-judgment`・`estimate-and-scope`を取り込み、評価して配布した |
| [shared-harness](shared-harness/) | 評価記録ではなく、共通の測定の仕組み |

`v05/evaluation/`の評価記録：

| 記録 | 結論 |
| --- | --- |
| [repository-graph](../../v05/evaluation/repository-graph/) | #1614のリポジトリ派生グラフの評価。導入は保留（[ADR 0003](../../v05/ARCHITECTURE_DECISION_0003.md)） |
| [graph-runtime](../../v05/evaluation/graph-runtime/) | #1648・#1737のグラフ型runtime：ループの終了条件・明示的な状態は導入せず、判断点の宣言は保留。Adaptive-lived Context（adaptive rotation）も導入しない（[ADR 0004](../../v05/ARCHITECTURE_DECISION_0004.md)） |
| [AUTORESEARCH_1766_ASSESSMENT.md](../../v05/evaluation/AUTORESEARCH_1766_ASSESSMENT.md) | 改善案の固定評価による自動反復（autoresearch）は、現時点では実装不要 |
| [scenario-review-results](../../v05/evaluation/scenario-review-results/) | 標準Reviewerへのシナリオ導出・反証の追加を採用した評価。検出率はbaselineと同じで、性能向上の主張ではない |
