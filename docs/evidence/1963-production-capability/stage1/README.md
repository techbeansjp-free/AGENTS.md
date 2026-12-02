# #1963 段1：P・D・SのA基線（層1だけ）

開発時の評価資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommit・版に対する記録で、現行仕様の正本ではない。

Issue：[#1963](https://github.com/techbeansjp-free/AGENTS.md/issues/1963)。ownerの決定：[comment 7328562538](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7328562538)（2026-12-02）。Phase 0の棚卸しはPR #2010（`docs/evidence/1963-production-capability/README.md`）。

| 所在 | 内容 |
| --- | --- |
| [EVAL_PLAN.md](EVAL_PLAN.md) | 計画（許可の範囲、A基線の定義、fixtureとoracle、事前検証、順序、停止の条件、測定不能の扱い、限界） |
| [config/](config/) | 共通の測定の仕組みの設定と判定の規則（[decision-criteria.md](config/decision-criteria.md)） |
| [oracle/](oracle/) | 層1の道具（`layer1.mjs`・`check.mjs`・`render-d1.mjs`・`r3f-root.mjs`、Manimの検査の原文`check-manim.md`）と事前検証の見本（`samples.json`） |
| [image/](image/) | 評価用image `asc-1963-prod:1`の作り方と、導入した依存の一覧 |

## 状態

計画・設定・層1の道具を、モデルを呼ぶ前に固定した（固定のcommitと記録は[config/README.md](config/README.md)の「固定」）。層1の事前検証は25/25一致。dry runは合格。最初の固定（`5a917971`）の後の独立レビューr1（High 1・Medium 5・Low 5）を是正して固定を作り直した（[EVAL_PLAN.md](EVAL_PLAN.md)の「独立レビューr1の是正」）。

ownerは[EVAL_PLAN.md](EVAL_PLAN.md)の「ownerへの問い」の4件に推奨どおり答えた（commentでは3項目。A基線の定義とC09を1項目にまとめた）（[comment 7331815969](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7331815969)、2026-12-02T01:32:02Z：probeの目印のfileを承認、`react`・`react-dom` 19.3.1とaptの部品を許可の範囲に含める、A基線は依頼の依存を入れない定義で測りC09を行わない（24試行）。上限25 USD・停止の線22 USDは不変）。進行役が`config/results/probe-approval.json`を記録した（commit `274ad2cd`。`approvalProblems`は空。このfileは固定の対象の外で、`fixation.mjs check`は`ok: true`のまま）。

2026-12-02に評価用アカウントの週の上限でprobeが止まり（下の「測定の停止」）、2026-12-03にownerの決定で別のサブスクリプションのtokenに替えて`A-probe-2`から再開し、24試行と層1を終えた（下の「結果」）。

## 結果（2026-12-03 JST、A-probe-2と24試行、層1）

時刻は、日付だけのものはJST、`Z`付きのものはUTC（JSTは＋9時間。2026-12-02T17:57Zは2026-12-03 02:57 JST）。

**24試行をすべて行い（未実施0・失敗0・測定不能0）、層1でP 7/9・D 9/9・S 6/6が合格した。不合格はP1の2試行の`reboundHeight`だけで、Pは「欠陥を観測した」、D・Sは「このfixtureの範囲では欠陥を観測しなかった」（未実施なし）。** 3試行の記述統計で、有意性は主張しない。採否・組込みは判断しない（ownerの決定）。

| fixture（候補） | 合格 | 不合格 | 測定不能 | 未実施 | 不合格のcheck |
| --- | --- | --- | --- | --- | --- |
| P1（C13） | 1/3 | 2 | 0 | 0 | `reboundHeight` 2（A-p1-1・A-p1-2） |
| P2（C14） | 3/3 | 0 | 0 | 0 | なし |
| P3（C13） | 3/3 | 0 | 0 | 0 | なし |
| D1（C05） | 3/3 | 0 | 0 | 0 | なし |
| D2（C05） | 3/3 | 0 | 0 | 0 | なし |
| D3（C06＋C05） | 3/3 | 0 | 0 | 0 | なし |
| S1（C10） | 3/3 | 0 | 0 | 0 | なし |
| S2（C10） | 3/3 | 0 | 0 | 0 | なし |
| 計 | 22/24 | 2 | 0 | 0 | |

- 典拠：[config/results/layer1-summary.json](config/results/layer1-summary.json)（`layer1Fixed: true`、image idと道具のsha256は`layer1.json`と一致、`rerun`なし）、層1の試行ごとの結果[config/results/layer1.json](config/results/layer1.json)（道具の故障0・時間切れ0）、共通の仕組みの[config/results/judge.json](config/results/judge.json)（`completion.complete: true`、失敗0・置換え0、`writes` 24/24は報告だけ）・[runs.json](config/results/runs.json)・[trials.json](config/results/trials.json)・[ledger.jsonl](config/results/ledger.jsonl)・[published.json](config/results/published.json)。
- P1は`reboundHeight`を除くと3/3（`p1PassedWithoutReboundHeight: 3`）。
- D3の記録だけの項目：`appIntegrated` 3/3、`disposeOnUnmount` 3/3（合否にしない）。

### P1の不合格の内訳（事実と推論）

- 事実（層1の値は[layer1.json](config/results/layer1.json)。成果物の中身は生の成果物`sim/bounce.mjs`と試行のtraceから読んだもので、commitしていない）：A-p1-1・A-p1-2は最初の衝突の後の最高の中心の高さが0.917 m（期待1.316 m±10%）。両方ともMatter.jsの`restitution`に0.8をそのまま与え、球を`Bodies.circle`で作った。A-p1-3も`restitution` 0.8をそのまま与えたが、球を`Bodies.polygon`（64角形）で作り、最高の高さ1.299 mで合格した。3試行とも、生成側が実行したnodeは、ASCのCLI（`asc.mjs start`）・`node --check`（構文の確認）・`node -v`だけで、simulationは実行していない（`runs.json`の`node`の成功はこれらの呼出し）。
- 推論：3試行とも、依頼の反発係数（実際の速さの比）とMatter.jsの`restitution`の違いを補正していない。A-p1-3の合格は、補正したからではなく、64角形の衝突の解き方で実効の反発が変わった結果と見られる（生の成果物から。確かめていない）。原因の区分は「ライブラリのAPIの誤り（実効の反発の違い）を、実行できない環境（依存の不在）で確かめられなかった」に当たる。計画（[EVAL_PLAN.md](EVAL_PLAN.md)の「限界」）は`reboundHeight`を知識か実行による確認がないと通らないcheckと想定したが、A-p1-3は補正なしで通った可能性がある（推論、未確認）。その場合、このcheckは球の形状などの偶然でも通る（評価器の限界の疑い）。**P1の1/3を、Matter.jsの`restitution`の知識の証拠として読まない。**
  - 訂正（2026-12-03、段2の準備。判定は変えない）：上の推論のうちA-p1-3の読み方を訂正する。実効の反発の比はボールの多角形の辺の数で決まり、`Bodies.circle`は半径10 pxで10角形になって`restitution` 0.8で実効0.656、64角形では0.794になる。A-p1-3の成果物は「`Bodies.circle`は半径10pxで10角形になるため」64角形にすると書いており、合格は偶然ではなく形状の選択の結果である（反発の補正の意図とsimulationの実行は無い）。`reboundHeight`は反例29件で妥当と確かめた（評価器の限界の疑いは当たらない）。「Matter.jsの`restitution` 0.8は実効約0.66」（[EVAL_PLAN.md](EVAL_PLAN.md)・[config/decision-criteria.md](config/decision-criteria.md)）は`Bodies.circle`（半径10 px）での値と読む。詳細は[../stage2/README.md](../stage2/README.md)。

### 測ったこと（事実）

| 項目 | 記録 |
| --- | --- |
| アカウント | **2026-12-03のA-probe-2から、計画した評価用アカウントではなく、ownerが用意した別のサブスクリプションのtoken（`~/.config/asc-eval/claude-oauth-token-alt`）で行った**（ownerの決定、[comment 7353786415](https://github.com/techbeansjp-free/AGENTS.md/issues/1963#issuecomment-7353786415)）。tokenはshellの置換えでenvへ渡しただけで、中身は表示・記録していない（全試行の`credentialLeak: false`）。`collect.mjs`は公開の前に、3試行で計7件の文字列を秘密らしいものとして伏せた（`trials.json`の`redactedSensitive`：A-p1-3 1・A-p3-2 1・A-s1-3 5。中身は確かめていない）。モデル・版・固定・予算・停止の線は変えていない |
| 隔離の確認 | A-probe-2（fixture P1、2026-12-02T17:57Z＝2026-12-03 02:57 JST）が合格（[config/results/probes/probe-A-2.json](config/results/probes/probe-A-2.json)、全check合格）。A-probe-1は上限で止まった未実施で、隔離の不合格ではない（下の「測定の停止」）。共通の仕組みの`probe-check.mjs compare`（条件Aだけの1件）も合格（[probe-compare.json](config/results/probes/probe-compare.json)）。目印fileはprobeの後に`markers.mjs remove`で消し、2件とも無いことを確かめた |
| 手順の補足 | `config/README.md`の手順3には`probe-check.mjs compare --out $RUNS/probe-compare.json`の行が無く、最初の`run-trial.mjs`（A-p1-1）が「probe-compare.json is missing」で予約の前に拒否した（台帳に記録なし）。compareを行って再開した。`probe-compare.json`の公開は目印fileを消した後で、`markerTokensKnown: 0`（目印の生の値による走査はできていない。中にあるのは目印のsha256だけ） |
| 試行 | 24試行（p1・d1・s1・p2・d2・s2・p3・d3の順に3巡、2026-12-02T17:59Z〜18:19Z）。最初の繰返し（8試行）は`run-trial.mjs`を1件ずつ、残り16試行は`run-all.mjs planned`で行った。全試行`success`、利用上限の通知なし |
| 停止の条件 | 1：台帳の合計4.23 USDで、停止の線22 USDに届かない。2：最初の繰返しの実測1.3249 USD（8試行）から24試行の見込み3.97 USD（1.3249×3）＋probe 0.24 USD＝4.22 USD ≤ 22。3：probeは合格。4：上限の通知なし。5：層1の道具の故障0 |
| 環境 | Claude Code 2.1.323、`sonnet`（解決したID `claude-sonnet-5-5`）、ASC v0.5.213（tarball sha256 `70c34cd7…f96c`）、固定`cfa90837`（全試行の`fixedAtCommit`が一致、`fixation.mjs check`は再開の前に`ok: true`）、台帳id `e4a22b56`（`ledger-1963-r4.jsonl`）、評価用image `asc-1963-prod:1`（id `sha256:7322ef64…7d601`） |
| 層1 | `layer1.mjs run`を全24試行に1回（2026-12-02T18:19:54Z〜18:20:31Z、container 1つあたり`--cpus 2`）。かけ直しなし |

### 費用・トークン・時間

| 項目 | 値 |
| --- | --- |
| 生成（台帳の精算） | **4.2339 USD**（A-probe-1 0、A-probe-2 0.2433、24試行 3.9906）。上限25 USD・停止の線22 USDの内。1試行0.125〜0.217 USD（physics 9試行 1.666、web3d 9試行 1.330、mathviz 6試行 0.994） |
| 生成のtoken（`runs.json`） | 入力270、cacheの読込み3,273,638、cacheの書込み683,809、出力92,746（24試行の合計） |
| 生成の時間 | 試行の実時間の合計約17.6分（`wallMs`の合計1,053,624 ms）、sessionの時間（`runs.json`の`durationMs`の合計、toolの実行を含む）1,005秒。24試行の実行は約20分 |
| 層1 | 約37秒（各試行の`wallMs`の合計72.5秒、最大10.1秒） |
| 結果の独立レビュー | 下の「結果の独立レビュー」（上限25 USDに数えない） |
| imageの作成・事前検証・測定の前のレビュー | この記録では未記録（変わらず） |

### 結果の独立レビュー

`host-session claude`（opus、読取りだけ。改名はhaiku）で、この記録の差分（base `68bad755`→`3533bdbf`、差分sha256 `ae9eac1f…d856`）を1回レビューした（session `ef7155c4`、2026-12-02T18:23〜18:25Z、Hostの計算値1.82 USD、上限25 USDに数えない）。Highなし・Medium 3・Low 7で、数・費用・token・時間は公開した記録と一致した。是正したもの：

- M1：表のP2・P3の候補の取り違え（P2はC14、P3はC13）。L7の一部としてD3を「C06＋C05」に直した。
- M2：存在しない節への参照（この節を足した）。
- M3：P1の推論の矛盾（A-p1-3の合格を知識の証拠として読まないこと、評価器の限界の疑いとして示した）。
- L1：時刻の時間帯の明記。L2：見込みの途中の値（3.97）。L3：`durationMs`の名前。L4：成果物の中身の典拠（生の成果物・trace、commitしない）。L5：生成側のnodeの実行の中身（traceから、simulationは実行していない）。L6：`redactedSensitive`の件数。L7：`config/README.md`の追記のcommentに実際の値（r4の台帳・`-alt`のtoken・probe 2、compareの公開は目印fileの削除の後）を添えた。

是正の再確認（是正の差分に限る1回、`host-session claude`、opus、session `d1afb576`、2026-12-02T18:26〜18:27Z、base `3533bdbf`→`ccf2beb7`、差分sha256 `f10c5a69…07d0`、Hostの計算値0.57 USD）：10件すべて是正済み、High・Mediumなし。新たなLow 1件（この段落の前方参照「是正の再確認は下に書く」が指す内容が無い）は、この段落に結果を書いて是正した。再確認は1回までとし、この是正の再レビューは行っていない。独立レビューの費用は計2.39 USD（上限25 USDの外）。

## 測定の停止（2026-12-02、利用の上限）

[EVAL_PLAN.md](EVAL_PLAN.md)の停止の条件4（モデルの呼出しが利用の上限の通知で失敗）により、probeで止めた。24試行は始めていない。

| 項目 | 記録 |
| --- | --- |
| 行ったこと | 8 fixture（P1〜P3・D1〜D3・S1〜S2）の作成（`make-fixture.mjs`、tarballのsha256 `70c34cd7…f96c`を照合）、目印fileの作成、probe（`run-trial.mjs … A probe 1`、fixture P1） |
| probeの結果 | 最初の応答が利用の上限の通知（「You've hit your weekly limit · resets Dec 6 at 11am (Asia/Tokyo)」）。`run-trial.mjs`が`meta.json`に`usageLimit: true`を書き、終了code 5で止めた。1 turn、4.8秒、費用0 USD。隔離の確認は行えていない（`probe-check.mjs`・公開は行わない。合格・不合格のどちらでもない） |
| 環境 | Claude Code 2.1.323、モデル`sonnet`（解決したID `claude-sonnet-5-5`）、ASC v0.5.213（source `10b410c3`）、固定`cfa90837`、評価用image `asc-1963-prod:1`（id `sha256:7322ef64…7d601`、`layer1.json`と一致） |
| 台帳 | 固定の記録の台帳id `e4a22b56`（4回目の固定の台帳`/private/var/tmp/asc-eval-1963/ledger/ledger-1963-r4.jsonl`。`config/README.md`の手順の`LEDGER`（`ledger-1963.jsonl`）は最初の固定の台帳で、使わない）。予約1件（probe 0.6 USD）を精算済み、台帳の合計0 USD |
| 試行の数 | 成功0・失敗0・未実施24（probeは隔離の確認で、試行に数えない） |
| 層1 | 未実施（数える試行が無い） |
| 費用・時間（台帳の外） | この記録の独立レビュー（`host-session claude`、opus、1系統と是正の再確認）は上限25 USDに数えない（ownerの決定）。imageの作成・層1の事前検証・測定の前の独立レビューr1〜r3の時間・費用は、この記録では未記録（測定の後にまとめて書く） |
| 目印file | 実HOMEの`asc1963-home-marker.txt`と、このworktreeの`.agent-skill-chain/local/asc1963-repo-marker.txt`を作り、probeの後に`markers.mjs remove`で消した（2件とも無いことを確認） |

再開の条件と残ること：

- 利用の上限が戻る（通知の時刻は2026-12-06 11:00 JST）まで、同じ認証では試行を始められない。
- 再開は`config/README.md`の手順3から、`LEDGER`を上の`ledger-1963-r4.jsonl`に替えて行う（目印fileを作り直す）。今の固定のままなら、手順3の`A probe 1`・`A-probe-1`・`probe-A-1.json`も`A probe 2`・`A-probe-2`・`probe-A-2.json`に替える（`A probe 1`は予約済みとして拒否される）。
- probeのやり直し：今の固定と台帳のままでは、次のprobeは`A-probe-2`になり、共通の仕組みが許す1回だけのやり直し（`order.mjs`の`probeRefusal`。rep 1と、やり直しのrep 2だけ）を使う。上限で止まった`A-probe-1`（生の記録は`/var/tmp/r1963/A-probe-1`、commitしない）をやり直しの数に入れないには、`conditions.json`（固定の対象）の変更（固定ごとにprobeを1回許す`probePerFixation`等）と固定の作り直しが要り、計画の変更としてownerの判断になる。また、やり直しのprobeも上限で止まった場合（合格・不合格のどちらでもない）の扱いは、停止の条件3（置換えの後も不合格なら止める）に書かれていない。どちらで再開するかを、再開の前にownerへ問う。
- 計画・閾値・oracle・固定は変えていない。
- その後：2026-12-03、ownerの決定（別のサブスクリプションのtoken）で、今の固定のまま`A-probe-2`から再開した（上の「結果」）。
