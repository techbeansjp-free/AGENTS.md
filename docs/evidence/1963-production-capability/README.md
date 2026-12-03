<!-- evidence-summary: 制作能力（グラフィック・映像・Web3D・物理等）の再検証。Phase 0：20候補の版の固定・過去の調査との対応・関連Issueの決裁と再開条件の照合・評価の必要性と費用の見込み（有料の実行なし。候補を制作ツールとして実行した評価はPhase 0の時点で0件）。段1（`stage1/`）：P・D・SのA基線（v0.5.213、sonnet、8 fixture×3試行、層1だけ）の24試行を全て行い、層1の合格はP 7/9・D 9/9・S 6/6（不合格はP1の`reboundHeight` 2試行だけ）、台帳4.2339 USD。段2（`stage2/`、ownerの決定でPに絞る）：`reboundHeight`の評価器を反例29件と段1の3試行で妥当と判定し、PでA′・K・T・KTを36試行で比べた（P1の合格はA′ 4/5・K 2/5・T 5/5・KT 5/5、P2・P3は全条件4/4）。効果の候補はKT−K（依存を置く効果で、Kの案内の効果ではない）だけで、他の組は基準が天井で効果を測れず、K−A′は決めない。台帳12.097 USD。ownerの決定（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7361521774)）でKは採らず、ASCは変えない（知見「依存があれば実行して確かめる」だけを記録）。Issueを閉じる記録（ownerの決定 [comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7364106865)）：採用した候補は0（台帳の他の候補の位置付けは変えない）。追加の検証はせず、A′・K・T・KTの成果物の安全性・性能・アクセシビリティ・保守性は未確認として閉じる。配布物は変えない -->
# 制作能力の再検証のPhase 0：現行ASC・既存Evidence・20候補の棚卸し（#1963）

開発時の調査資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・取得日時に対する記録で、現行仕様の正本ではない。

Issue：[#1963](https://github.com/techbeansjp-free/AGENTS.md/issues/1963)。範囲はIssue本文「依存と未決」が最初の作業とするPhase 0だけである。次は行っていない：モデルの呼出し・有料の実行、候補のコード・CLI・Skillの実行、依存の導入、素材の取得、`git clone`、外部への送信（公開資料を読む`gh api`のGETだけ）、Fable・Codex等の評価者の利用、配布物（`skills/`・`src/`等）の変更、既存決裁・Project順序の変更、Issueの起票。

記述の区別：**確認済み**＝この作業でコマンド・原文で確かめた事実（所在を付ける）。**推論**＝確認済みの事実から導いた判断・見込み。**未確認**＝確かめていない事項。表の「位置付け」はPhase 0での整理であり、採否の決定ではない。

## 結論（Phase 0）

1. **20候補はどれも採否を決めない。** 制作ツールとして実行して評価した候補は0件である（確認済み）。実機での評価は、C19の検出エンジン（#1874）とC20の`frontend-design`（#1804）の部分だけである。静的調査済みは6件（C01・C02（monorepoとして）・C04・C05・C11・C12）。版が過去の調査と同じなのはC11・C12・C20の3件だけである。12件（C03・C06〜C10・C13〜C18）は、ASCの記録に評価・調査の記録がない（C18はharnessの道具として使用のみ）。
2. **既存の評価の条件は、主に知識（reference）の追加（K）と現行（A/B）の比較である。** 内訳は次のとおり（確認済み）。
   - Kの有無の比較：#1876・#1888・#1891・#1892・#1976
   - 構成の比較：#1880
   - 検出の結果を返す条件（D）：#1874
   - 依頼文で手順を指示し、閲覧の道具も使える条件（AP）：#1807

   本Issueの候補（C01〜C20）を制作ツールとして使える条件（T）にした実験は、記録に無い。ただし、次の再開条件は「道具・環境を渡す」こと自体を条件にしている。
   - #1880：生成側にbuild・検査の道具を渡す再測定（ownerの決定で、条件の記録にとどめた）
   - #1804のArt Direction：閲覧とscreenshotを許す環境
   - #1807：手順が動く条件

   これらの領域（フロントエンドのbuild・検査、閲覧・screenshot）でのTは、各Issueの再開に当たり、ownerの判断が要る（推論）。それ以外の領域（Web3D・物理・映像の書出し・数理の可視化等）での本Issueの候補のTは、既存決裁の「同一条件の再評価」には当たらない見込みである（推論）。Kだけの再評価（モーション・動画・グラフィック・デザイン検証）は、各Issueの再開条件が満たされていないので推奨しない（推論。下の照合表）。
3. **Web3D・物理シミュレーション・技術や数学の可視化は、現行ASC（条件A）の能力が一度も測られていない**（確認済み。#1892は評価からWebGL・three.jsを外した。#1888はcatalogで3Dを「未調査」とした。`docs/evidence`を候補名と「物理・WebGL・three.js・Manim・数理」の語で探した範囲で、これらを測った評価の記録は見つからなかった。`v05/evaluation/`は候補名でだけ探した）。「既存ASCで十分な能力に新しい仕組みを足さない」（Issueの完了の基準）を判定するには、まずAの基線が要る。
4. **評価の必要性と可能性**（推論）。
   - 決定論的なoracleを作れて、GPUと外部通信が要らない領域は、評価できる見込みが高い。物理（解析解との比較）、映像の書出しの仕様（`ffprobe`）、seedを固定した2D生成がこれに当たる。
   - Web3Dは、手元の評価用container（Intel CPU、GPUなし）ではソフトウェア描画になり、時間と決定性が未知である。
   - Blender MCPは評価環境を用意できない。Blenderは未導入で、任意のPythonの実行・GPL-3.0（今回の版）・既定のtelemetry（過去の版`3b8cb5d0`で確認。今回の版は未確認）がある。
   - Remotion系（C02・C16）は、組織の規模で有料のlicenseがかかる。
   - HyperFrames（C01）は、既定のtelemetryに加え、Skillが利用記録の送信を指示する（過去の版`8b44c9d2`で確認。今回の版は未確認）。
   - 以上の権利と通信の制約は、ownerの判断なしには解けない。
5. **費用の見込み**（推論。過去の実績からの外挿で、実測ではない）。
   - Issueの全計画（7領域×約6 fixture×A・K・T・KT×3試行の約500試行のPilot）は、生成だけで約150〜600 USDになる。本評価はその数倍になり得る。
   - 推奨は、段階を分けて最初の有料の段を上限25 USD（停止の線22 USD）に限ることである（下の「評価実験の必要性・評価可能性・費用の見込み」）。
6. **記録の食い違いを4件見つけた。** そのうち#1888（Issue本文は「未判定」だが、第2回は「不採用（害）」）と#1976（評価記録は「不採用（害）」だが、ownerの決定で採用済み）は、本Issueの前提に関わる（下の「食い違い」）。既存の記録は変更していない。
7. 次の段の進め方は、Issue本文の未決事項（owner判断）に当たるので確定しない。推奨案付きの問いを1つにまとめた（末尾の「ownerへの問い」）。

## 固定点

| 対象 | 値 |
| --- | --- |
| ASC | `main` `d05f53767c5f4face32912e514f630742c7ba856`。`git rev-list -n1 v0.5.209`が同じcommitを返す。最新release `v0.5.209`（2026-12-01T21:36:14Z、`gh release view`）。`package.json`のversionは配布版を区別しない（[#1925](../1925-knowledge-reuse/)） |
| 毎回読む`skills/asc/SKILL.md` | 34,981 byte（変更なし） |
| Host | Claude Code 2.1.323（この作業の実行環境。評価の実行ではない） |
| モデル | この作業の担当Agentは`claude-opus-5-5`、既存Evidenceの読取りを分担したサブエージェントは`sonnet`の指定（Explore、読取り専用。解決したモデルIDは未確認）。独立レビューは`opus`の指定（`host-session claude`。解決したモデルIDは未確認）。評価の生成・採点には使っていない |
| 実行環境 | macOS 26.7.3、Intel Core i7-1068NG7（8 thread）、RAM 32 GiB、Node 20.12.2。PATHに`ffmpeg`・`ffprobe`・`blender`・`cargo`は無い。`/Applications`にGoogle Chromeがある。評価用imageとして`asc-1892-video:1`（`e337c09a7d00`、Ubuntuのffmpeg 6.1.1を含む。[#1892のEVAL_PLAN](../1892-motion-video-eval/EVAL_PLAN.md)）と`asc-1807-tools:1`（`03213dc6d4b2`）がlocalにある（`docker images`で確認。起動はしていない） |
| 外部資料の取得 | 2026-12-01T21:49:07Z（UTC）に`gh api`で取得した。repositoryのmetadata、default branchのHEAD、最新release、rootのfile名、README・package.json・LICENSEの一部が対象（下の「方法」） |
| 担当の作業時間 | 2026-12-02 06:42 JST開始（終了時刻はPRに記録） |

## 方法

機械的に集めたもの（コマンド）：

- 20候補の版：各`repos/<owner>/<repo>`、`repos/<r>/commits/<default branch>`、`repos/<r>/releases/latest`、`repos/<r>/contents`を`gh api`で取得した。SPDXはGitHubの判定であり、`none`・`NOASSERTION`の候補は原文を別に見た。
- 関連Issue・PRの状態：`gh issue view <n> --json state,stateReason,closedAt`（#1766〜#1932、#1964、#1976）。
- 既存Evidenceの該当：`grep -rliE '<候補名の正規表現>' docs/evidence skills v05 src bin`。結果を候補ごとに数えた。
- 現行の配布物の制作系の記述：`grep -rniE 'animation|アニメ|動画|映像|字幕|webgl|three|3d|物理|reduced.motion|canvas|svg' skills`。

推論に使ったもの：既存Evidenceの結論・再開条件の読取り（読取り専用のサブエージェントに分担させ、要点は進行役が原文の行で確かめた）。候補の分類、評価可能性、費用の見込み。

## 現行ASCの能力と評価専用資産の区別

| 区分 | 内容 | 所在 |
| --- | --- | --- |
| 配布物（利用者へ届く） | 制作専用のSkill・referenceは無い（確認済み）。制作に関係する記述は次だけである。reduced motion・contrastの確認項目（`project-foundation`の`contracts-and-ui.md`42行・`foundation-decisions.md`44行）。UIの依存の判断（`project-foundation/references/ui-dependencies.md`、#1976で採用）。保守範囲の確認項目のアニメーション（`warranty-scope/references/check-items.md`32行） | `skills/` |
| Hostの能力（ASCではない） | コードを書き、shellで道具を実行する。道具が利用者の環境にある場合に限る | [#1892のinventory](../1892-motion-video-expression/inventory.md) 40行 |
| 評価専用資産（配布しない） | shared-harnessの判定道具：`video-render.mjs`（時刻ごとの描画とPNG・DOMの観測）、`video-pair-judge`、SVGの層1の検査（#1891）、`pair-judge`・`blind-pairs`・`text-check`（#1928で是正）。評価用image：`asc-1892-video:1`（ffmpeg、`--network none`で使用） | [shared-harness](../shared-harness/README.md)、[#1928](../1928-harness-judge-tools/) |
| 過去の静的調査（開発資料） | 候補9 repository（#1891）、制作基盤4件（#1892）、フロントエンド17技術（#1888）、Impeccable（#1874） | 各Evidence |

## 関連Issueの決裁と再開条件の照合

状態は2026-12-02に`gh issue view`で確認した（すべてCLOSED。#1815だけNOT_PLANNED、#1964はOPEN）。「再開条件の充足」は、この作業の時点で条件が観測されたかの判断（推論）である。

| Issue | 最終の結論（判断者・所在） | 失敗・未判定の原因の区分（記録の語） | 再開・見直しの条件（要旨） | 充足 |
| --- | --- | --- | --- | --- |
| #1766 | 不採用（実験なし）。`v05/evaluation/AUTORESEARCH_1766_ASSESSMENT.md`3・50〜58行 | 実験なし（必要性の根拠なし） | 同68〜74行（条件は72〜74行）：組比較で採否を下せない実例、決定論的oracleだけの評価の実在、Hostの公式機能 | 未充足 |
| #1785 | 不採用（規則）。[README](../1785-eval-preflight/README.md) 7行 | 評価器の欠陥（空・欠落の誤集計）、収集の失敗 | 同223〜229行：準備が再実行より安い、基盤不備の再発等 | 未充足（本Issueは評価器の事前検証を自ら計画する。標準工程化の再開ではない） |
| #1804 | 5候補とも採用しない。ただし中心の手順は「判定していない」と訂正（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1804#issuecomment-7147108117)） | 読込み不足、環境不足（閲覧・screenshotなし）、上限効果 | [README](../1804-design-judgment/README.md) 283〜292行：候補ごと（Motion Atlasは「状態変化の伝達に動きが必要な受入条件のケースが出たとき」） | 未充足 |
| #1807 | そのままの形では採用しない（owner、2026-11-25） | 適用不足（Skill tool 0回）、環境制約 | [README](../1807-design-eval-browser/README.md) 135〜141行：ASCのSkillが読まれる状態、手順が動く条件等 | 未充足 |
| #1815 | 効果なし（owner、2026-11-27） | 読込み不足（段階1・2）→段階3で効果なし | Issueのcomment：画面品質の問題の報告 | 未充足 |
| #1835・#1852 | F不採用、Sはこの形で不採用、Pは良い案どうしに使わない（owner） | 評価器の揺れ、同点 | [#1835 README](../1835-design-eval-layers/README.md) 372〜378行：評価者のmodel・版・層1の道具が変わったら校正をやり直す等。#1852は記録なし | 本Issueが評価者を使う場合は校正のやり直しが要る（推論） |
| #1874 | 未判定（規模）。旧「不採用（害）」はownerが撤回（PR #1926） | 規模不足（8組＜12） | 記録なし | 該当なし。Impeccableのengineは0.1.32→0.1.34に更新（C19） |
| #1876 | 不採用（非劣化の失敗）（owner、2026-11-30、幅1） | 読込み不足（m04ではMの3試行ともreferenceを読まなかった。原因は入口の文の不到達と推測、[README](../1876-motion-eval/README.md) 41〜42行）、設定の欠陥（negativeの依頼なし） | [README](../1876-motion-eval/README.md) 84〜86行：①m04で入口の文が届くか確かめる、②negativeの依頼を設定に含める | 未充足 |
| #1878 | 現行維持（案A）（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1878#issuecomment-7266453953)） | 実証ではない（能力の地図） | 記録なし | 該当なし |
| #1880 | 不採用（owner、2026-11-30） | ツール不足（生成側にbuild・検査の道具なし）でbuild失敗6/14 | [README](../1880-frontend-main-run/README.md) 84行：道具を渡した再測定を条件として記録 | 未充足。ただし「道具を渡す」はTの考え方と同じ型（推論） |
| #1888 | 第1回は未判定（読込み2/12）。第2回は**不採用（害）**（規則3）。第2回の結論は[round2](../1888-frontend-tool-selection/round2/README.md) 7行。ownerが第2回で閉じた（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7295858475)） | 読込み不足（第1回）、小差の害（第2回） | 記録なし。依存の選び方は#1976へ | #1976で扱い済み |
| #1976 | 規則は不採用（害）。**ownerの決定で採用**（[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1976#issuecomment-7320635243)、commit `b00365ab12fb98e7a1721c6b33fba7190245488a`） | 依存の選択と無関係な1件のaxe違反 | 採用後に実利用で依存の追加が増えすぎていないか確かめる | — |
| #1889 | 枠組みだけ。配布しない | — | 2領域以上で効果が示されたら置き場をownerが決める | 未充足（#1891不採用・#1892未達） |
| #1891 | 不採用（害、規則3。層3はFableとCodexの協議） | 読込み12/12、害のケースg3・g4 | 記録なし | 該当なし |
| #1892 | 採用にならない（効果の規則2を満たせない。害は未判定） | 適用不足（適用の証拠0/12）、評価器の限界（同期・再現）、Host権限（Fableの呼出しの拒否） | 記録なし（層3を行う場合はFableの明示許可、見込み4〜6 USD） | 該当なし |
| #1924 | 有料の比較を見送り、作例の参照は未判定 | 未実施 | [README](../1924-design-reference/README.md) 144〜151行：probeで適用を確認、またはownerが資料を用意し、層3の判断者と盲検の数え方を固定 | 未充足 |
| #1925 | 既存の記録で足りる。機構なし | — | 記録なし | — |
| #1927 | G1は足りる。B-G2を採用 | — | [README](../1927-assurance-scope/README.md) 364〜369行 | 本Issueに無関係 |
| #1928 | 判定道具の欠陥を是正（評価ではない） | 評価器の欠陥 | — | 是正済みの版を使う。固定した測定は固定commitの版で照合する |
| #1932 | D3「見合わない」（直した採点を使うことをownerが決定。[comment](https://github.com/techbeansjp-free/AGENTS.md/issues/1932#issuecomment-7288885517)。READMEは「ownerの受入れ待ち」のまま） | 評価器の欠陥（`Task`と`Agent`の名の違い） | 記録なし | 費用の見込みにだけ使う |

### 食い違い（既存の記録は変えていない）

#1874の`1874-impeccable-stage2/config/README.md`85行には旧結論「不採用（害）」が残る。ただし同159行が撤回を明記しているので、食い違いには数えない。

1. **#1888**：Issue #1963の本文（「既存の検討結果」の表と「決まっていること」）は「未判定」と書くが、これは第1回（PR #1959）の結果である。第2回（PR #1974、[round2](../1888-frontend-tool-selection/round2/README.md) 7行）は「不採用（害）」で、ownerはそこで閉じた。
2. **#1976**：[評価記録](../1976-ui-dependencies-choice/README.md) 7・150行と[一覧](../README.md)の行は「不採用（害）」のままである。一方、ownerの決定（2026-12-02）で配布物に採用され、`v0.5.209`に入っている（commit `b00365ab1`）。一覧の行の更新は#1976の側の作業である。
3. **#1804**：Issue #1963の表は「不採用」と書く。しかしIssueのcommentは、中心の手順を「判定していない」と訂正している。「不採用」は「標準配布にしない」の範囲でだけ成り立つ。
4. **#1878**：[README](../1878-design-capability-map/README.md)は「#1867採用なら案C」と書き、Issueの完了commentの「案A（現行維持）」と揃っていない。

## 全20候補の台帳

版はすべて2026-12-01T21:49:07Zに`gh api`で取得した（確認済み）。「過去の版」は既存Evidenceの固定点である。licenseはGitHubのSPDXの判定で、括弧内は原文の確認。

| ID | repository | branch | HEAD（今回） | HEADの日時 | 最新release | SPDX |
| --- | --- | --- | --- | --- | --- | --- |
| C01 | `heygen-com/hyperframes` | main | `840af88636d0e32d404b1c5710ee4d7793fbc7b4` | 2026-12-01 | v0.10.6（2026-12-01） | Apache-2.0 |
| C02 | `remotion-dev/skills` | main | `10b5cd071dbddba63e0cf14f651a0dea529eae53` | 2026-11-30 | なし | none |
| C03 | `greensock/gsap-skills` | main | `aed9cfd3277740755f6bfc1155c7aa645403b760` | 2026-04-21 | なし | MIT |
| C04 | `ahujasid/mcp-for-blender` | main | `76da658ff1de1aa11549df8dcd4975b192b15a30` | 2026-12-01 | なし | GPL-3.0 |
| C05 | `mrdoob/three.js` | dev | `8c808ac855be78ef06f37f28f4ef5465254e03c9` | 2026-12-01 | r187（2026-10-30） | MIT |
| C06 | `pmndrs/react-three-fiber` | master | `d74622ea8ed717f7212d7e19d65ff3e325508389` | 2026-10-14 | v9.8.2（2026-10-15） | MIT |
| C07 | `theatre-js/theatre` | main | `6ea82b938ea49609489f6377ded693ccc6ee8f5b` | 2024-04-11 | なし | Apache-2.0 |
| C08 | `juliangarnier/anime` | master | `7c07a1fe1c6d434164261cfc54ba78f809b9f9f5` | 2026-12-01 | v5.0.0（2026-12-01） | MIT |
| C09 | `motion-canvas/motion-canvas` | main | `7b91435c301d530351dcf5ebb91dd139c002e405` | 2026-07-02 | v3.17.2（2024-12-14） | MIT |
| C10 | `ManimCommunity/manim` | main | `637c86fd63af247eee6adde55fb9280a8e2ac422` | 2026-11-30 | v0.22.1（2026-10-27） | MIT |
| C11 | `airbnb/lottie-web` | master | `bede03d25d232826e0c9dca1733d542d8a7754fb` | 2024-11-19 | なし | MIT |
| C12 | `motiondivision/motion` | main | `6390e6d2ddde40128258aaa0499587505f008f1e` | 2026-11-26 | なし | MIT |
| C13 | `liabru/matter-js` | master | `b8ee71cd7f9b49f53639ddaedd6254f1929bcbe5` | 2026-09-30 | なし | MIT |
| C14 | `dimforge/rapier` | master | `475caa3ff4646fd9a796b67d14116256f4962bc7` | 2026-10-10 | なし | Apache-2.0 |
| C15 | `tsparticles/tsparticles` | main | `814efd3b661df2e0594168430926331ff753a0e6` | 2026-11-18 | v4.4.0（2026-08-31） | MIT |
| C16 | `Vincentwei1021/video-shotcraft` | main | `28c4648da7ad101cfdce7dd0576d646dca8dc439` | 2026-11-29 | showcase-media（2026-09-01） | Apache-2.0 |
| C17 | `processing/p5.js` | main | `b2cd41bb55e27c829aa28239b47c3fce0973ba08` | 2026-12-01 | v2.4.0（2026-11-12） | LGPL-2.1 |
| C18 | `FFmpeg/FFmpeg` | master | `f8ca77096a71636003d8a38a6857d5401336aedb` | 2026-12-01 | なし | NOASSERTION |
| C19 | `pbakaus/impeccable` | main | `e07e9f2b3eab54707a90a5d9c6af9feabfbf44ad` | 2026-12-01 | engine-v0.1.34（2026-12-01） | Apache-2.0 |
| C20 | `anthropics/skills` | main | `e4bb5d960d87126ff3b3a8af1a104b7db67560ba` | 2026-11-16 | なし | none |

「最新release」は`releases/latest`の応答である。releaseを作らずtagだけのrepositoryは「なし」と表示した（C11は`v5.13.0`、C13は`0.20.0`のtagがある）。C06・C10・C12には、より新しいalpha版のtagがある（`v10.0.0-alpha.6`・`v0.30.0a1`・`v15.0.0-alpha.0`）。

### 過去の調査との対応と現時点の位置付け

状態の語：**未検討**（ASCの記録に調査なし）、**静的調査済み**（公開資料を読んだだけ）、**実機評価済み**（ASCの評価で実行した）、**採用**・**不採用**・**未判定**（候補そのものへの決定）。位置付けの語はIssueのPhase 8の判定の語を使う。今回は「評価保留」とその理由の区分だけを置き、採否は決めない。

| ID | 責務 | 過去の状態（所在・過去の版） | 版の変化 | 今回確認した主な事実 | 現時点の位置付け（推論）と再検討の条件 |
| --- | --- | --- | --- | --- | --- |
| C01 HyperFrames | 制作基盤＋Skill（HTML→動画） | 静的調査済み・導入しない（[#1892 candidates](../1892-motion-video-expression/candidates.md) 17・35〜46行、導入しないは[#1892 README](../1892-motion-video-expression/README.md) 12行、`8b44c9d2a3b8e90bdf7f2bac650f4fab14d124e7`） | あり（v0.10.6） | Apache-2.0。同梱のGSAPは別license（#1892）。`skills/`・`skills-manifest.json`がある | 評価保留（通信）。既定のtelemetryとSkillの利用記録の送信の指示（#1892で確認）が、新しい版で変わったかは未確認。変わっていれば、Tの候補として再検討する |
| C02 Remotion Skills | Skill（Remotionの使い方） | 静的調査済み（monorepo `remotion-dev/remotion` `6a07b170703343c8707e57ed82f01c2244a3cf19`として。#1892 candidates 18・22〜33行）・導入しない（#1892 README 12行） | このrepositoryは別に未調査。`package.json`がmonorepoの`packages/skills`を示す（4.0.548） | rootにLICENSE fileが無い（`contents`で確認）。Skillに`remotion-license`があり、購入の案内を持つ。Remotion本体は独自のlicenseで、従業員4人以上の営利組織は有料（#1892） | 評価保留（権利）。Skill単体（K）の効果はRemotion本体（T）なしには測れない。Remotionの利用の可否はownerの権利判断が要る |
| C03 GSAP Skills | Skill（GSAPの使い方8件） | 未検討（GSAPはHyperFramesの同梱として言及だけ） | — | MIT（Skill）。READMEは「GSAPは100%無料」と書く。GSAP本体のlicense条項は未確認（#1892はGSAP Standard License、OSI外と記録） | 評価保留。UIモーションのTの候補になり得る。ただしモーション（#1876）は不採用で、Kの再評価は再開条件が未充足。T（GSAPの利用）だけを独立に測るかはowner判断 |
| C04 Blender MCP | 制作（Blenderの操作） | 静的調査済み・導入しない（[#1891 candidates](../1891-graphic-expression/candidates.md) 25・115〜124行、導入しないは[#1891 README](../1891-graphic-expression/README.md) 12行、`3b8cb5d047408a1cc0d5430deea6d2d85ec67073`） | あり | GPL-3.0（2.4.0以降）。`execute_blender_code`で任意のPythonを実行する。既定の匿名telemetry（#1891） | 評価対象外を推奨（現時点）。Blenderは未導入で、権限の分離ができない。再検討の条件：許可したBlender CLI（`--background`のscript）での代替を、ownerが環境として認めた場合 |
| C05 Three.js | 描画library（WebGL・WebGPU） | 静的調査済み（#1891 candidates 24・105行、`064d0510baa2df97aed6efbfb496c6c09e3ae131`）。#1892は評価から外した（headlessの描画時間が読めない） | あり（r187） | MIT。examplesの素材の一部は非商用（#1891） | 評価保留（環境）。Web3DのA基線とTの中心候補。条件：containerでのソフトウェア描画の時間と決定性を、モデルなしのprobeで確かめる |
| C06 React Three Fiber | Three.jsのReact連携 | 未検討 | — | MIT。v9.8.2。v10はalpha | 評価保留。C05に依存する組合せの候補。C05のprobeの後 |
| C07 Theatre.js | キーフレーム編集 | 未検討 | — | READMEは、coreがApache-2.0、studioがAGPL-3.0と書く。開発を一時privateへ移したとREADMEに記載がある。最後のcommitは2024-04-11 | 評価保留（権利・保守）。studioのAGPL-3.0と更新停止が先に判断を要する |
| C08 Anime.js | DOM・SVGのアニメーション | 未検討 | 2026-12-01にv5.0.0 | MIT | 評価保留。UIモーションの候補だが、#1876の再開条件が未充足。v5は出たばかりで、破壊的変更は未確認 |
| C09 Motion Canvas | 技術図解の動画 | 未検討 | — | MIT。最新releaseは2024-12-14、最後のcommitは2026-07-02 | 評価保留。数理・図解の可視化の候補（C10と比べる） |
| C10 Manim | 数学の可視化 | 未検討 | — | MIT（`LICENSE`・`LICENSE.community`）。Python。実行に要る依存（Cairo・Pango・LaTeX等）は未確認 | 評価保留。可視化のA基線とTの候補。Pythonの依存の導入の許可が要る。#1964との境界は下の節 |
| C11 Lottie | 再生library | 静的調査済み・導入しない（#1892 candidates 16・61〜66行、導入しないは#1892 README 12行、同じ`bede03d2`） | **なし** | 最後のcommitは2024-11-19。制作にはAfter Effectsが要る（#1892） | 既存の静的調査を再利用する（同じ版）。評価保留。制作の手段を持たないので、Tとしては評価できない（推論） |
| C12 Motion | UIのアニメーション | 静的調査済み（[#1888 README](../1888-frontend-tool-selection/README.md) 38行、catalog 96行、同じ`6390e6d2`）。#1888・#1976の評価で依存の候補として観測された | **なし** | MIT。rootに`skills-lock.json`がある（内容は未確認） | 既存の静的調査を再利用する。評価保留。モーションのTの候補。#1876の再開条件は未充足 |
| C13 Matter.js | 2D物理 | 未検討 | — | MIT。tagは0.20.0 | 評価保留（優先の候補）。解析解のoracleを作れ、GPU・通信が要らない |
| C14 Rapier | 2D・3D物理（Rust/WASM） | 未検討 | — | Apache-2.0。JSのbinding（`@dimforge/rapier2d`等）の版は未確認 | 評価保留（優先の候補）。C13と同じ。決定性の主張は未確認 |
| C15 tsParticles | 粒子表現 | 未検討 | — | MIT。v4.4.0 | 評価保留。生成的グラフィックスの候補だが、#1891（グラフィック）は不採用で、Kの再評価は再開条件が未充足 |
| C16 Video Shotcraft | Skill（実画面の撮影→絵コンテ→Remotion→MP4） | 未検討 | — | Apache-2.0。READMEとSKILL.mdはRemotionでの制作を前提にし、Remotion独自のlicenseに触れている。任意の投稿機能は`UPLOAD_POST_API_KEY`を要する | 評価保留（権利・通信）。C02と同じRemotionの権利判断に依存する。実画面の撮影は利用者の画面の取得になる |
| C17 p5.js | 生成的表現 | 未検討。C20の`algorithmic-art`はp5.jsを使うSkill（推論、本文は未読） | — | LGPL-2.1（`license.txt`） | 評価保留。seedを固定した描画の決定的なoracleを作りやすい。#1891の再開条件は未充足 |
| C18 FFmpeg | 書出し・検査 | 未検討（候補として）。#1892の評価用imageに評価器として導入済み（承認済み） | — | NOASSERTION（`COPYING.*`にGPL・LGPLの各版。構成で変わる） | 評価器として既に使える（`ffprobe`）。制作のTとしての効果は、Issueのとおり評価器と分けて測る |
| C19 Impeccable | 検証 | 静的調査と段階1・2を実施（#1874、`89dd7ea1627fa5a68fc528212293fa9e46ee8972`、engine 0.1.32）。未判定（規模） | あり（engine-v0.1.34、skill-v4.12.1） | Apache-2.0。NOTICEあり | 評価保留。#1874の決裁を維持し、本Issueでの再評価は推奨しない（再開条件の記録なし。評価対象はownerの判断で、問いの1に含める）。評価器の候補にする場合は、版の差分の確認が先 |
| C20 Anthropic Skills | Skill集 | `frontend-design`は#1804で実機評価済み・採用しない（同じ`e4bb5d96`）。#1666は別のcommit `b9e19e6f`で比較 | **なし** | rootにLICENSE fileは無い。READMEは「多くはApache 2.0」と書き、確かめた6件（`algorithmic-art`・`canvas-design`・`slack-gif-creator`・`frontend-design`・`web-artifacts-builder`・`theme-factory`）は各`LICENSE.txt`がApache License | `frontend-design`は既存の評価を再利用する。制作系の他のSkill（`algorithmic-art`・`canvas-design`・`slack-gif-creator`）は未検討で、評価保留。Skill別に分けて扱う |

集計（確認済みの区分）：未検討12（C03・C06〜C10・C13〜C18）、静的調査済み6（C01・C02（monorepoとして）・C04・C05・C11・C12）、実機評価済み2（C19は検出エンジンだけ、C20は`frontend-design`だけ）。採用0、不採用1（C20の`frontend-design`だけ。#1804の評価の結論で、範囲は「標準配布にしない」。食い違い3のとおり中心の手順は判定していない）、未判定1（C19）。ほかの「導入しない」（C01・C02・C04・C05・C11）はPhase 0の推奨で、評価の結論ではない。

## 実行されなかった原因と、実行して効果がなかった原因の区別

既存の記録から読み取れる区分である（各行の所在は上の照合表）。

| 区分 | 該当 | 本Issueでの扱い（推論） |
| --- | --- | --- |
| 候補を実行していない（制作ツールは静的調査だけ） | C01・C02・C04・C05・C11（#1891・#1892）、C12（#1888） | 効果が無いという証拠ではない。Tで初めて測る |
| 評価の範囲外として除外 | WebGL・three.js・生成AI・TTS・外部の音楽（#1892）、3D・地図等（#1888 catalog） | A基線が無い。最初に測る対象 |
| 知識の読込み不足 | #1804・#1815の段階1〜2、#1888の第1回、#1876のm04（Mの3試行とも読まず） | 入口の文で解消した実績がある（#1888の第2回は10/12） |
| 読込みはあるが適用なし | #1892（適用の証拠0/12） | 知識の追加だけでは効果が出ない例。T・KTで区別する |
| 評価器の欠陥・限界 | #1785（誤集計）、#1892（同期・再現の検出の限界）、#1932（`Task`の誤採点）、#1928で是正 | Phase 1で反例fixtureにより先に検証する |
| Hostの権限 | #1892（Fableの呼出しの拒否） | 層3を使う場合は事前に許可が要る |
| 規模不足 | #1874（8組＜12） | 試行数を予算と一緒に固定する |
| 害・非劣化の失敗（効果ありでも不採用） | #1891（g3・g4、害）、#1888の第2回（害）、#1876のm04（非劣化の失敗。原文はreferenceの内容の害ではない可能性が高いと推測） | 非劣化のケース（M06・V06・G04・Q05・Q06）を必ず含める |

## 評価実験の必要性・評価可能性・費用の見込み

### 必要性（推論）

- **必要性が高い**：Web3D（D）・物理（P）・数理可視化（S）。Aの能力が未測定で、「既存で十分」かどうかも言えない。まずAだけの基線で欠陥の有無を測る。欠陥が無ければ、K・Tを足す実験は不要になる。
- **再開条件が満たされるまで不要**：UIモーション（M）・映像（V）・生成的グラフィックス（G）・デザイン検証（Q）のKの再評価（#1876・#1892・#1891・#1874・#1924の決裁）。
- **Tとして新たに測る価値がある**：これらの領域のT（ツールを使える条件）。本Issueの候補をツールとして測った記録は無い。ただし、道具・環境を渡すこと自体が既存の再開条件である領域（#1880・#1804・#1807。結論2）は、各Issueの再開としてownerの判断が要る。権利・通信の判断も先に要る（C01・C02・C16・C07）。
- **評価器として扱う**：C18・C19は、制作の効果と分けて測る（Issueの方針）。

### 評価可能性（推論。確認済みの環境の事実に基づく）

| 領域 | oracle | 環境 | 可能性 |
| --- | --- | --- | --- |
| P 物理 | 解析解（落下・反発・摩擦）、NaN・貫通の検査、seedでの再実行 | Node（＋WASM）。GPU・通信なし | 高い。npm依存の導入（offlineのcache）の許可が要る |
| V 書出しの仕様 | `ffprobe`の解像度・fps・尺・codec、フレームの数 | `asc-1892-video:1`にffmpegがある | 高い（既存の資産）。表現品質の層3は別 |
| G seed固定の生成 | 同じseedで画素が一致、粒子の数・時間 | Chromium（ソフトウェア描画） | 中〜高 |
| S 数理可視化 | ラベル・数値の文字列、座標の検査 | Manim（Python・Cairo等）は未導入 | 中。依存の導入の許可と時間が要る |
| D Web3D | 既知の形状・カメラの参照画像との差、コンテキスト喪失の処理 | containerにGPUなし。SwiftShader等のソフトウェア描画になる見込み（未確認） | 未知。probe（モデルなし）で描画時間と決定性を先に測る |
| Blender（C04） | sceneの数値の検査 | Blender未導入。任意のPythonの実行 | 現時点では不可 |

### 費用の見込み（推論。実測ではない）

過去の生成1試行あたりの費用（Hostの計算値、台帳）は次のとおりである。

| 評価 | 1試行あたりの費用 | 所在 |
| --- | --- | --- |
| #1876（動き） | 約0.14 USD（36試行で4.89 USD） | [README](../1876-motion-eval/README.md) |
| #1891（SVGのグラフィック） | 約0.21 USD（24試行で4.96 USD） | [README](../1891-graphic-eval/README.md) |
| #1892（動画のK） | 約0.33 USD（15試行で4.91 USD） | [README](../1892-motion-video-eval/README.md) |
| #1880（フロントエンドの本番） | 約0.39 USD（36回で13.94 USD） | [README](../1880-frontend-main-run/README.md) |
| #1976 | 約0.42 USD（本番の台帳15.24 USD） | [README](../1976-ui-dependencies-choice/README.md) |
| #1888 | 約0.44 USD（本番の台帳15.8083 USD÷36試行。Kの平均0.4372、Aの平均0.4255。有料の実行の合計20.67 USDはpilot・probe・レビューを含む） | [README](../1888-frontend-tool-selection/README.md) 164・172・199行 |

ツールを使い、描画・buildを繰り返すTの試行は、これより長くなる見込みである。そこで1試行0.3〜1.2 USDと置く。Aだけの基線は、過去の1試行の範囲（0.14〜0.44 USD）に、Web3D等の描画の重さを見込んで1試行0.15〜0.7 USDと置く。独立レビューは1回約2 USD（#1888の第2回は1.82 USD）である。層3（FableとCodexの協議）は、組の数×1起動の費用で決まり、1評価で約4〜30 USDの幅がある。実績・見込みは次のとおり。

- #1892の見込み：v3・v4の18組で4〜6 USD、36組なら8〜11 USD（[README](../1892-motion-video-eval/README.md) 67行）
- #1891の実費：Fable 14.29 USD（[README](../1891-graphic-eval/README.md) 28・86行）
- #1874の見込み：約30 USD（`1874-impeccable-stage2/config/README.md` 199行）

| 段 | 内容 | 試行の数 | 見込みの費用 | 時間の見込み |
| --- | --- | --- | --- | --- |
| Phase 1 | 評価器の反例fixtureでの検証（モデルなし） | 0 | 0 USD（依存の導入とcontainerの実行の許可が要る） | 数時間 |
| 推奨の最初の有料の段 | P・D・SでのAだけの基線（各領域3 fixture×3試行）＋probe | 約27＋probe 2〜3 | 約5〜20 USD（Aの単価。＋レビュー約2〜4 USD） | 約2〜4時間（#1976は36試行で約2.3時間） |
| 1領域のA・K・T・KTのPilot | 1領域4 fixture×4条件×3試行 | 48 | 約15〜60 USD | 約3〜6時間 |
| Issueの全計画のPilot | 7領域×約6 fixture×4条件×3試行 | 約500 | 約150〜600 USD＋層3 | 数日 |
| 本評価 | 検出力0.8・Holm補正等による試行の数 | Pilotの分散で決まる | Pilotの数倍になり得る | — |

全計画は、Issue本文の「必要な試行数を予算内で確保できない場合は未判定」に当たる可能性が高い（推論）。

## #1964との境界

[#1964](https://github.com/techbeansjp-free/AGENTS.md/issues/1964)（OPEN）は、数学・幾何学・視覚認知・タイポグラフィ等の計算可能なデザイン品質を扱い、本文の対象外に「#1963が所有する20件の制作ツールの全面的な再評価」を挙げる。本Issueで扱うのは、領域S（技術・科学・数学の可視化）での制作ツール（C09・C10・C17）の能力と、成果物の数値・ラベルの正確性である。#1964は次を扱う。

- 数理モデルによるレイアウト・形状の品質（ピル型ボタンの中心など）
- タイポグラフィと日本語組版
- データ可視化の正確性の数理

境界は記録だけにとどめ、本作業ではどちらの計画も変えていない。可視化の正確性のoracleを作る段では、#1964の成果と重複しないように照合する（推論）。

## 見直しの条件

次のどれかに当たれば、この棚卸し（版の表・位置付け・照合表・費用の見込み）を該当する範囲で更新する。結論は記載のcommit・取得日時に対するものである。

- 候補の版・license・通信の既定が変わった。最初の有料の段の前には、版の表を取り直す。
- Issue #1963の本文、または関連Issueの決裁・再開条件が変わった。
- Host（Claude Code 2.1.323）・モデルが変わった。費用の見込みは過去のモデル・Hostでの単価なので、変わったら見直す。棚卸しの事実（版・license・記録の引用）はモデルに依らない。
- 評価環境（container・GPUの有無・導入した道具）が変わった。評価可能性の表を見直す。

## 未確認

- 候補のrepositoryは、README・package.json・LICENSEの一部だけを読んだ。ソースコード・依存の全体・lockfileは読んでいない。依存とlockfile、実行環境の要件、安全性（通信・権限）は、C01・C02・C04・C05・C11・C19（過去の調査の版）を除いて未確認である。
- 過去の調査の版から今回の版までの差分（特にC01のtelemetry・Skillの指示、C19のengine 0.1.32→0.1.34）は読んでいない。
- C02のSkill群、C03のGSAP本体のlicense条項、C17・C18のlicenseの適用の詳細、C20の他のSkillのlicenseは未確認である。
- 過去の記録からの判定の再計算（Issueの完了の基準「再現可能な判定を再計算し」）は行っていない。Phase 1で、固定した評価器と公開した採点結果から行う。
- 費用の見込みは過去の実績からの外挿で、Tの試行は1回も測っていない。

## ownerへの問い

**問い：Phase 1以降をどの範囲で進めるか。** 1〜9はIssue本文の未決事項の表の9項目に対応し、10はIssue本文の記述の扱いである。推奨案と理由は次のとおり。

1. **評価対象（候補・組合せ）**：推奨は、最初の段をP（C13・C14）・D（C05、組合せでC06）・S（C10・C09）でのA基線に限ることである。
   - 権利・通信の判断が先に要る候補（C01・C02・C07・C16）と、評価環境を用意できない候補（C04）は、評価保留のままにする。
   - C19（Impeccable）は#1874の決裁を維持し、本Issueでは再評価しない。
   - M・V・G・QのKの再評価は、各再開条件が満たされるまで行わない。
   - 理由：Aが未測定の領域だけが、既存決裁に触れずに「既存で十分か」を判定できる。
2. **fixture・主要評価指標・採否閾値**：推奨は、層1（決定論的なoracle）だけで最初の段を判定することである。閾値は次の段の前に評価担当が提案し、ownerが固定する。理由：層3には評価者の校正（#1835）が要り、費用も大きい。
3. **試行数・統計解析**：推奨は、最初の段を各fixture3試行の記述統計に限り、有意性を主張しないことである。理由：Pilotだけでは改善を宣言しない（Issue本文）。
4. **有料評価の費用上限**：推奨は、最初の段を上限25 USD・停止の線22 USD（見込みの上端20 USDの上）とし、独立レビューを別に数えることである。
5. **外部ツールの実行・依存の導入**：推奨は、評価用container（`--network none`）の中で、版を固定したnpm（matter-js・rapier・three・@react-three/fiber）とpip（manim）を導入して実行する許可である。imageの作成時だけ通信する（#1892と同じ扱い）。配布物には入れない。
6. **外部通信・素材の取得**：推奨は、imageの作成時の依存の取得だけを許可し、素材（画像・音楽・3Dモデル）は取得しないことである。fixtureは自作の幾何・数値だけにする。
7. **Fable・Codex等の評価者**：推奨は、最初の段では使わないことである（層1だけ）。
8. **過去の不採用判断の変更**：推奨は、変更しないことである。本Issueの計画は、既存の不採用を取り消さない範囲で組む。
9. **ASCへの正式組込み**：推奨は、判断しないことである。最初の段の結果で欠陥が見つかった領域だけ、K・Tの計画を作り、改めて問う。
10. **Issue本文の古い記述（食い違い1の#1888）**：推奨は、本文を変えず、このEvidenceを参照する1行のcommentを残すことである（未実施。commentの投稿も外部への書込みなので、許可を得てから行う）。

回答を待つ間も、モデルを呼ばない作業は依存なしに進められる。候補の差分の静的な読取りと、fixture・oracleの設計の下書きがこれに当たる（containerでの実行は5の許可の後）。

## Issueを閉じる記録（2026-12-03）

ownerの決定：[comment 7364106865](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7364106865)（2026-12-03T01:13:57Z。ownerの指示「fable codex と協議して推奨で進めて。」に対する、Fable・Codexで一致した推奨）。**追加の検証はせず、「未確認」と明記して閉じる。「対象外」とは書かない。**

理由（決定の原文）：

- 採用した候補は0で、配布するASCは変えていない。
- これから測っても、採否は変わらない。
- Issueの本文は「不採用・現行維持・未判定も、根拠を示せば正常な完了」としている。

閉じる記録の区分（決定の原文）：

| 区分 | 内容 | 所在 |
| --- | --- | --- |
| 満たした | P・D・Sの成果物の層1による機能・事実性、候補の採否、実装計画（ASCを変えない） | 層1：[stage1/README.md](stage1/README.md)・[stage2/README.md](stage2/README.md)。採否：採用した候補は0（決定の理由の1つ目）。段2で比べたKは採らない（[stage2/README.md](stage2/README.md)の「ownerの決定（段2の結果を受けて、2026-12-03）」） |
| 変更が無いことで成り立つ | 配布ASCの非劣化 | 配布物（`skills/`・`src/`等）を変えていない |
| 未確認 | A′・K・T・KTの成果物について、安全性・性能・アクセシビリティ・保守性は測っていない | ― |

「対象外」の区分は置かない（決定のとおり）。この文書の「全20候補の台帳」の各候補の位置付け（評価保留等）と再検討の条件は変えず、Phase 0の時点の整理のまま、再開のときの入力として残す（台帳は採否を決めていない）。

再開の条件（決定の原文）：この領域の候補を配布ASCへ採ろうとするときに、必要な非劣化の検証を新しく定める。あわせて、段2の決定（[comment 7361521774](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7361521774)）のとおり、基準のA′が天井で差が見えない問題は、より難しい課題が必要になったときに改めて検討する。上の「見直しの条件」も引き続き適用する。
