# 採否の規則（#1976）

**固定の前（案）。** 固定の後はこの規則を変えない。

規則と数え方は、#1888第1回の[../../1888-frontend-tool-selection/config/decision-criteria.md](../../1888-frontend-tool-selection/config/decision-criteria.md)（ownerが決めた5つの規則と、その数え方の手順）を**そのまま使う**（第2回と同じ。この設定の固定（`fixation.mjs`）は、土台の第2回・第1回のfileも`base/`・`base2/`として固定する）。変えるのは次の対象と記録の置き場所と、下の「測れない試行」の1点だけである。

| 項目 | #1888第2回 | #1976 |
| --- | --- | --- |
| 条件K | 第1回のKに`skills/asc/SKILL.md`の入口の文1つを足したもの | 第2回のKの`ui-dependencies.md`を改訂版に替えたもの（[../candidate/](../candidate/build.mjs)、[release.json](release.json)） |
| 条件A・ケース・出発点・水準X・実行の順序 | 第1回と同じ | 同じ（`extends`） |
| 規則1の読込みの基準 | c1〜c4のKの12試行のうち8以上、どのケースでも3試行中1以上 | 同じ |
| 台帳・runs root・固定の記録 | `round2/config/results/` | `results/`（新しい台帳。#1888の試行・費用を足さない） |

## 測れない試行（ownerの決定、2026-12-01、[#1888 comment 7295858475](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7295858475)の2。固定の前に明記する）

原文：「buildは成功しても実行時の誤りで測定できない試行は『不合格として数える』と、固定の前に規則（decision-criteria）へ明記する。」この設定では次のとおり当てる。

buildは成功したが、試行の作ったコードの実行時の誤り（`next start`の頁の誤り・`server not ready`等）で層1の手順・axeを測れない試行は、**buildに失敗した試行と同じく層1の失敗として数える**（規則3：keyboard・focusの手順は未通過として0、axeの違反はその条件で測れた試行の最悪の値。測れた試行が無ければAの最悪の値）。harnessの失敗（`runs.json`の`failure`、予算・時間での停止、層1の`projectError`）とは扱わない。当てはめるときは、層1の結果の`buildOk`が真であることと、測れなかった理由（`server not ready`、頁の誤りの文等の`error`）を試行ごとに記録して、測る環境の誤り（container・docker等の失敗）と分ける。測る環境の誤りは測り直し、測り直しても測れなければ、その試行と理由を報告する。

## 報告だけ（採否に使わない）

- ケースごと・条件ごとの依存の選択（測る場所の`package.json`で足された名前）、名前を付けた`npm install`の試み（成功・失敗）、`ENOTCACHED`の件数。
- 自作した試行の最後の報告に、候補にしたlibraryの名前と足さない理由が書かれている率（改訂版の4）。
- 試行が導入できるかを確かめた方法（名前を付けた導入の試み、cacheの置き場所の推測等）。
- 規則4・5の「不要な自前の実装」（c2・c4）の判定は、規則1・2・3で結果が決まらない場合だけ行う（第1回の数え方のとおり、起票者が定義で判定し、条件名を伏せた新しいContextの独立レビューで確かめる）。
- 層1は第1回の[../../1888-frontend-tool-selection/measure/run.mjs](../../1888-frontend-tool-selection/measure/README.md)と`cases.mjs`で測る。
