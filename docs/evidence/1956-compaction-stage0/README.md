<!-- evidence-summary: #1956の段0：#1967と同じ範囲・方法でセッション記録（2026-11-23〜12-01、35,765応答、推定2,698 USD）のcompactionを集計。16件（自動15・手動1、すべてメインのセッション）、発生時の中央値32.9万token、直後の10応答の作り直し（input＋cache write）は6.90 USDで期間全体の0.26%。ownerが確定した基準（10件以上かつ2%以上）を下回り、保留として閉じる判定。欠落・誤った許可の使用は未測定。新しいモデルの実行なし -->
# #1956 段0：実作業のセッション記録で見たcompactionの件数と作り直しの量

[#1956](https://github.com/techbeansjp-free/AGENTS.md/issues/1956)のownerの決定（2026-12-02、Issueのcomment）に従い、[#1967](../1967-real-usage/)と同じ範囲・方法でClaude Codeのローカルのセッション記録を集計し、compactionの件数・発生時のContextの大きさ・直後にContextを作り直した量だけを出した。モデルの実行はしていない（0 USD）。Phase 0の調査と計画は[PR #2004](https://github.com/techbeansjp-free/AGENTS.md/pull/2004)にある（この記録の作成時点で未merge）。

## 判定

**基準を下回る。#1956は保留として閉じる判定とする。**

| 基準（ownerが確定。集計の前に`compaction.mjs`の`CRITERION`へ固定） | 値 | 満たすか |
| --- | ---: | --- |
| compactionが10件以上 | 16件 | 満たす |
| 作り直しの量のUSDが期間全体のUSDの2%以上 | 6.90 USD ÷ 2,697.54 USD = **0.26%** | **満たさない** |
| 両方を満たせば段1へ進む | — | **満たさない（保留として閉じる）** |

- 基準は後から変えていない。参考の上限（作り直しの10応答の全USD。cache read・outputを含む）で数えても10.88 USD・0.40%で、2%に届かない。
- #1967と同じ期間（〜2026-11-30 20:50 UTC）に限っても、件数16件・0.28%で、判定は同じ（下記「#1967の期間での値」）。
- **段0で測れないもの（未測定。実害がないとは記録しない）**：compactionの後の要求・制約・許可の欠落、取消し済みの許可の使用、誤った状態への追従、未完了事項の消失、重複作業。件数とtokenの集計では観測できない。Phase 0の再開の条件の2（これらが1件以上観測される）で扱う。

## 方法

- 範囲：#1967と同じ。Claude Codeの`projects`の記録のうち、このrepoのdirectory、`.worktrees/`のdirectory（独立レビューのセッション）、scratchpadのdirectory（評価の試行）。読取りだけで、記録は変更しない。
- 期間：#1967と同じ決め方で、記録が残る全期間から段0の開始より前まで（`--until 2026-12-01T22:45:00Z`）。実際の範囲は2026-11-23 01:07〜2026-12-01 22:44（UTC）。
- 対象：メインのセッション10、サブエージェント551（作業444・レビュー39・起票の読み手確認68）、独立レビューのセッション431、評価の試行のセッション301。応答（API応答）は合わせて35,765件。
- compaction：記録の`system`の`compact_boundary`（`compactMetadata`の`trigger`・`preTokens`・`postTokens`）を数える。同じ`uuid`の記録が別のfileにあれば1回だけ数える。
- 発生時の大きさ：`preTokens`（圧縮の直前のContextのtoken数）。圧縮の後は`postTokens`。
- 作り直しの量（Phase 0の計画案の定義）：compactionの後の最初の10応答のinputとcache writeのtoken。同じセッションの次のcompactionより前で切る。USDはそのtokenだけの推定（#1967と同じ単価。1時間のcache writeはinputの2倍）。
- 期間全体のUSD：同じ範囲のすべての応答の推定USD（#1967の`usdOf`）。単価のない`claude-fable-5-2`の48応答は、分母にも分子にも入れない。
- 再利用：記録の範囲・読込み・単価は`../1967-real-usage/aggregate.mjs`の`sourcesOf`・`readSession`・`usdOf`をそのまま使う。足したのは境界の読取りと作り直しの集計だけの薄いscript（[`compaction.mjs`](compaction.mjs)）と、その試験（[`compaction.test.mjs`](compaction.test.mjs)。合成の記録だけを使う）。
- 同じ方法である確認：#1967の期間で実行すると、応答31,910件・2,422.75 USDで、#1967の`summary.json`の`totals.all`（31,910件・2,422.75 USD）と一致した。
- 公開するもの：[`summary.json`](summary.json)。集計の値、日付（日単位）、役割、`trigger`、Claude Codeの版、モデルIDだけを含む。会話の本文、path、session id、名前は含まない（#1935の伏字の方針）。
- 再現：

  ```sh
  node docs/evidence/1956-compaction-stage0/compaction.mjs --projects <Claude Codeのprojectsのdirectory> \
    --until 2026-12-01T22:45:00Z --out docs/evidence/1956-compaction-stage0/summary.json
  node --test docs/evidence/1956-compaction-stage0/compaction.test.mjs
  ```

## 値

### compaction（実測）

| 項目 | 値 |
| --- | ---: |
| 件数 | 16（自動15・手動1） |
| 発生したセッション | すべてメインのセッション（サブエージェント・独立レビュー・評価の試行は0件） |
| 発生時の大きさ（`preTokens`） | 最小21.8万・中央値32.9万・最大96.7万token |
| 圧縮の後（`postTokens`） | 最小1.26万・中央値1.52万・最大2.15万token |
| 記録のClaude Codeの版 | 2.1.330（1件）・2.1.331（3件）・2.1.332（12件） |
| 作り直しの10応答のモデル | `claude-opus-5-5`（15件）・`claude-sonnet-5-5`（1件） |

### 作り直しの量（tokenは実測、USDは推定）

| 項目 | 値 |
| --- | ---: |
| 作り直しのtoken（16件の合計。input＋cache write） | 89.2万 |
| 同上のUSD | 6.90（1件あたり0.24〜0.99、平均0.43） |
| 期間全体のUSD | 2,697.54（35,765応答） |
| 比 | **0.26%** |
| 参考：作り直しの10応答の全USD（cache read・outputを含む） | 10.88（0.40%） |
| 参考：圧縮の直後の1応答のcache write | 2.4万〜4.5万token |

### #1967の期間での値

| 項目 | 値 |
| --- | ---: |
| 期間 | 2026-11-23 01:07〜2026-11-30 20:49（UTC） |
| 件数 | 16（同じ16件。段0の期間に足された1日余りにcompactionはない） |
| 作り直しのUSD／期間全体のUSD | 6.90 ÷ 2,422.75 = 0.28% |

## 解釈（推論）

- 作り直しの量が小さいのは、圧縮の後のContextが1.3万〜2.1万tokenと小さく、その作り直しのcache writeが1回あたり数万tokenで済むためである。費用の大部分は、#1967のとおり大きいContextのcache readで、compactionの直後の作り直しではない。
- 作り直しの量には、圧縮がなくても起きる通常のcache writeも入る（全役割の平均で、input＋cache writeは10応答あたり0.25 USD。期間全体で905.57 USD）。compactionが起きたのはメインのセッションだけで、その平均は出していないため、compactionに固有の分の大きさは推定していない。いずれにしても作り直しの量の全体で2%に届かない。
- 自動の15件のうち9件は35万token以下で起きた。観測した最大値（96.7万token。Phase 0の調べでは1M windowのモデルの既定は約96.7万token、手元の設定で既定かは未確認）より早く、200K windowの設定のセッションか、別の理由かは記録から分からない（未確認）。件数の判定には影響しない。
- ownerが定義した作り直しの量（直後の10応答のinput＋cache write）に限れば、同じsession内の選択的圧縮でそれを避けても、減らせるのは期間全体の0.3%程度である。圧縮の方式を変えたときの、後に続く応答のcache readの変化と、要約の呼出しそのものの費用は測っていないため、方式全体の削減効果の上限ではない。論文の方式の品質面の効果（欠落・誤追従の減少）も、この集計では測れない。

## 測った・推定・測れないもの

- 実測：compactionの件数・`trigger`・`preTokens`・`postTokens`、応答のtoken。
- 推定：USD（単価からの計算。請求額ではない）。
- 測れない（未測定）：compactionの後の欠落・取消し済み許可の使用・誤追従・重複作業（上記）。圧縮の方式を変えたときの、後に続く応答のcache readの変化。compactionの要約の呼出しそのものの費用（記録に応答として残るかを確かめていない）。Codex等の他のHost、別の機械の記録。単価のないモデルの応答。Phase 0の計画案にあった「compactionの前後のfile読取りの重複件数」は、ownerの決定の指標（件数・大きさ・作り直しの量）に含まれないため出していない。

## 評価時点

| 項目 | 値 |
| --- | --- |
| base | main `d05f53767c5f4face32912e514f630742c7ba856`（release `v0.5.209`が指すcommit） |
| 集計の実行 | 2026-12-02（JST）、macOS、Node v20.12.2、手元の`claude --version`は2.1.323（記録の版は上記） |
| モデルの実行 | なし（0 USD） |

## 見直しの条件

- Claude Codeのcompactionの既定・閾値・圧縮の後のContextの大きさが変わったとき、または主に使うモデル・Hostが変わったとき。
- 作業の形が変わり、メインのセッションのcompactionが大きく増えたとき（例：1日に数件以上）。
- Phase 0の再開の条件（PR #2004の「ownerへの問い」(a)）のいずれかを満たしたとき。
