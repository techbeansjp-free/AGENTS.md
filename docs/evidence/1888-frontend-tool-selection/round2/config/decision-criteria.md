# 採否の規則（#1888 第2回）

**固定の前（案）。** 固定の後はこの規則を変えない。

規則と数え方は、第1回の[../../config/decision-criteria.md](../../config/decision-criteria.md)（ownerが決めたEVAL_PLAN.mdの5つの規則と、その数え方の手順）を**そのまま使う**。この設定の固定（`fixation.mjs`）は、このfileと並べて土台のそのfileも固定する（`base/decision-criteria.md`）。変えたのは次の対象と記録の置き場所だけで、規則・閾値・数え方は変えていない（ownerの決定、2026-12-01、[comment 7288914721](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7288914721)）。

| 項目 | 第1回 | 第2回 |
| --- | --- | --- |
| 条件K | v0.5.159＋`ui-dependencies.md`＋2か所の1文のlink | 第1回のKに、`skills/asc/SKILL.md`の入口の文1つを足したもの（[../candidate/](../candidate/build.mjs)、[release.json](release.json)） |
| 条件A・ケース・出発点・水準X・実行の順序 | — | 第1回と同じ（`extends`） |
| 規則1の読込みの基準 | c1〜c4のKの12試行のうち8以上、どのケースでも3試行中1以上 | 同じ |
| 台帳・runs root・固定の記録 | `../../config/results/` | `results/`（新しい台帳。第1回の試行・費用を足さない） |

- 第2回の結果は第1回の結果と合わせない（Kの中身が違う）。比べるのは**取込みの一式（入口の文＋第1回の候補）とA**で、入口の文だけの効果と候補だけの効果は分けない（#1815の段階3と同じ）。
- 規則4・5の「不要な自前の実装」（c2・c4）の判定は、規則1・2・3で結果が決まらない場合だけ行う。判定は第1回の数え方のとおり、起票者が定義で行い、条件名を伏せた新しいContextの独立レビューで確かめる。
- 層1は第1回の[../../measure/run.mjs](../../measure/README.md)と`cases.mjs`（`casesSha256` `e2737e16…09cb8`）で測る。
