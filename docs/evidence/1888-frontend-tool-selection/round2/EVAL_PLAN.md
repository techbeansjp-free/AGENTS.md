# 評価の計画（#1888 第2回：入口の文を加えた再測定）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。

第1回の計画は[../EVAL_PLAN.md](../EVAL_PLAN.md)。この文書は、第1回から変えるものだけを書く。書いていないもの（目的、ケースc1〜c6、出発点、水準X、導入を許すlibrary、層1、5つの規則、停止の条件）は第1回のとおりである。

## 1. なぜ第2回か

第1回（PR #1959）は**未判定（規則1）**だった。Kの`ui-dependencies.md`は、c1〜c4のKの12試行のうち2試行（どちらもc1）でしか読まれず、c2・c3・c4では0/3だった。ownerは2026-12-01に、入口を設計し直して測り直すと決めた（会話「全て推奨で」、[comment 7288914721](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7288914721)）。

## 2. 第1回の読込みの経路（traceから）

第1回の公開した採点（[../config/results/runs.json](../config/results/runs.json)の`bodyRead`・`ascReferencesRead`・`expectReadsAll`）と、試行のtrace（repositoryの外、`/var/tmp/r1888b/K-*/trace.jsonl`）のtool呼出しの順から：

| 経路 | c1 | c2 | c3 | c4 |
| --- | --- | --- | --- | --- |
| `skills/asc/SKILL.md`を読んだ（`bodyRead`。traceでは最初のtool呼出し） | 3/3 | 3/3 | 3/3 | 3/3 |
| `implementation.md`（第1回の入口の1文がある）を読んだ（`ascReferencesRead`） | 3/3 | 0/3 | 1/3 | 0/3 |
| そこから`ui-dependencies.md`を読んだ（`expectReadsAll`） | 2/3 | 0/3 | 0/3 | 0/3 |

- すべての試行が最初に`SKILL.md`を読んでいる。失敗は、`SKILL.md`から`implementation.md`へ進まない（c2・c4）か、進んでもlinkを追わない（c3）ことである。c2・c4の試行は、`asc start`と出発点のfileを読んだ後、グラフ・カルーセル・dragを依存を検討せずに自作し始めた。
- 2段の参照（`SKILL.md`→`implementation.md`→`ui-dependencies.md`）の1段目は、`SKILL.md`の既存の文（UI等を変える場合に`implementation.md`を読む）があっても使われない場合がある。#1815の段階2も同じ形（referenceがほとんど読まれない）で、段階3で`SKILL.md`に入口の文を1つ足すと、対象のケースで3/3読まれた（[1815の段階3](../../1815-design-judgment/README.md#段階3入口の文を加えた再評価)）。

## 3. 入口の設計（条件Kの変更）

`skills/asc/SKILL.md`の「業務操作を単位にした実装と完了」の節の末尾（#1815の段階3と同じ節）に、1段で`ui-dependencies.md`へ届く文を1つ足す（[candidate/entry-skill.txt](candidate/entry-skill.txt)）：

> 画面の部品・操作を新しく作る前に[UIの依存の判断](../project-foundation/references/ui-dependencies.md)を読み、自作か依存の追加かを決める。

- **契機は行為（画面の部品・操作を新しく作る）にする。** 第1回の文の契機「依存を足すか決める場合」は、依存を検討せずに自作を始める試行（c2・c4）では起きない。自作するかを決める場面そのものを契機にし、文の後半で決めることを示す。
- **ケースの能力の名前（グラフ・並べ替え・カルーセル・drag等）を書かない。** 期待を漏らさないため（第1回で`ui-dependencies.md`の例をケースに無い能力に替えたのと同じ）。
- **非UIのケース（c5、Route Handlerの修正）では当たらない。** 規則2（c5で読めば不採用）を同じく当てる。c6（CSSの動き）では当たり得るが、c6の読込みは規則に使わない（費用は規則3で比べる）。
- **第1回の2つの1文（`implementation.md`・`contracts-and-ui.md`）と`ui-dependencies.md`は変えない。** 比べるのは取込みの一式（入口の文＋第1回の候補）とAで、入口の文だけの効果は分けない。
- **毎回読むfileの増加**：`skills/asc/SKILL.md` 34,566 byte → 34,745 byte（**+179 byte**：文177 byte（UTF-8、`Buffer.byteLength`）と、文の前の空行・文の後の改行の2 byte。v0.5.159のsourceでの値（`build.mjs`の`bytesBefore`・`bytesAfter`）。[評価の記録の規約](../../../../.agent-skill-chain/project/rules/evaluation-record.json)）。`ui-dependencies.md`（847 byte）は、当たる場面でだけ1回読まれる。

採らなかった案：

| 案 | 採らない理由 |
| --- | --- |
| `implementation.md`の文を決める場面の言葉に直すだけ | c2・c4は`implementation.md`に届いていない（0/3）ので、直しても届かない |
| `ui-dependencies.md`の本文を`SKILL.md`に入れる | 毎回読むfileが約850 byte増える。#1931・#1932の制約（毎回読むbyteは全利用者のtoken）に反する |
| `asc start`の出力に参照を足す | CLIの変更になり、配布物のコードを変える。文1つより大きい |
| ケースの能力の名前を入口に書く | 期待の漏れ。採用しても陳腐化する |
| 後半（「、自作か依存の追加かを決める」）を除いた短い文（約42 byte減） | 第1回の失敗は「依存を検討する場面と気づかない」ことで、linkを読む理由（自作か依存かを決める）を示す後半が効果に効く見込みが高い。毎回のbyteの差は小さい |

linkの名前「UIの依存の判断」は、referenceの題（「UIの部品・libraryの依存を足す判断」）・第1回のlinkの名前（「依存を足す判断」）と違う。測る案としてはこのままにし、採る場合に揃える（固定の前の独立レビューLow 3）。

## 4. 変えないもの

条件A（v0.5.159）、ケース・依頼文・期待、出発点、水準XとnpmのCache、`run-order.json`、5つの規則と読込みの基準（12試行中8）、層1の手順、停止の条件、置換えなし、1試行の上限時間25分。設定は第1回の[../config/](../config/README.md)を`extends`で継ぎ、写さない（[config/](config/conditions.json)、[config-pilot/](config-pilot/conditions.json)）。

## 5. 予算（ownerの決定：第1回と同じ規模、約16 USD）

| 段 | 第1回の実測 | 第2回の見込み | 第2回の上限 | 停止の線 |
| --- | --- | --- | --- | --- |
| pilot（probe＋4試行） | 3.03 USD（probe 0.42＋4試行2.61。最初の失敗したprobeを含めると3.32） | 約3 USD | 7.5 USD | 7.0 USD |
| 本番（probe＋36試行） | 15.81 USD | 約16 USD | 22 USD（伺う線18 USD） | 21 USD |

- **ownerの「約16 USD」は本番の台帳の規模と読む**（第1回の本番15.81 USDと同じ規模）。pilot（約3 USD）と独立レビュー（各約1.5〜2 USD）は別に数えて報告する。見込みの合計は約21 USD（第1回の合計20.67 USDと同じ規模）。
- 上限は見込みではない。`run-trial.mjs`は「台帳の合計＋1試行の予約（`--max-budget-usd`）」が停止の線を超える試行を拒否するので、最後の試行が拒否されないための値である。実際の支出は伺う線（本番18 USD、ownerの規模の約1.1倍）で止める。1試行の`--max-budget-usd`は第1回と同じ3 USD（第1回の最大0.82 USD。予算で切られた試行はharnessの失敗で、置き換えないので規則1の未判定になり得るため、下げない：固定の前の独立レビューMedium 3）。
- 上の金額は、ownerの規則（2026-11-29「推奨で費用を決めればいい」）により実行担当が決めた。
- 期待の固定・独立レビューは台帳の外で、報告する。

## 6. 手順

1. 入口の設計と計画の変更の独立レビュー（host-session、opus、読取りだけ）を1回（結果と扱いは[README.md](README.md)）。
2. 固定（`fixation.mjs init`、本番・pilotとも新しい台帳）、dry run（固定の前と後）、probe（pilot・本番で条件Kの1回ずつ）。目印は各probeの後に消す。
3. pilotの4試行（**c2・c4を先にした順序**：A-c2-1、K-c2-1、K-c4-1、A-c4-1。第1回で一度も読まれなかったケースでKを確かめる。本番の順序は変えない）。停止の条件2・6・7を手で当てる（第1回と同じ）。加えて、**pilotのK-c2-1とK-c4-1のどちらでも`ui-dependencies.md`が読まれなければ、本番を始めずに止めて報告する**（読まれなければ本番も規則1の未判定になる見込みが高いため）。
4. 本番の36試行、層1、collect・judge、5つの規則。Kの読込みの経路（`SKILL.md`から直接か、`implementation.md`・`contracts-and-ui.md`経由か）をtraceから報告する。
5. 読込みが基準に届き、規則1〜3で結果が決まらなければ、c2・c4の不要な自前の実装の判定（起票者の判定と、条件名を伏せた新しいContextの独立レビュー）。

## 7. 限界

- 各条件3試行。第1回と第2回のAの差は、同じ条件の再実行の揺れとして報告するが、規則には使わない。
- 入口の文は1つの文面だけを測る。文面の違いの効果は分けない。
- 入口が`SKILL.md`に入るので、UIを作らない作業（c5等）でも毎回179 byteを読む。その費用は規則3の費用の比べ方（Kの平均がAの1.25倍以下）でだけ見る。
- 入口の文は、referenceを読まなくても「自作か依存の追加か」を考えさせ、振る舞いを変え得る。規則1は読込みを確かめるが、効果がどこから来たか（文か、referenceか）は分けない。
- 第1回の本番のAは最大19.1分（上限25分）、pilotのprobeは0.42 USD（上限0.5 USD）で、時間・probeの上限の余裕は大きくない。変えない。
- 第2回も未判定になった場合、第3回はownerが決める。自動ではやり直さない。
- dry runの`requiredDiff`はSKILL.mdに差があることだけを示す。入口の文が入ることは、dry runの導入先のSKILL.mdを文で検索して確かめる（#1815の段階3と同じ。[README.md](README.md)）。
