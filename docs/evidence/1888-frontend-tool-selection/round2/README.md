# #1888 第2回：入口の文を加えた再測定

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1888](https://github.com/techbeansjp-free/AGENTS.md/issues/1888)。第1回は[../README.md](../README.md)（PR #1959、未判定・規則1）。ownerの決定（2026-12-01、会話「全て推奨で」、[comment 7288914721](https://github.com/techbeansjp-free/AGENTS.md/issues/1888#issuecomment-7288914721)）により、条件Kの入口を設計し直して測り直す。計画は[EVAL_PLAN.md](EVAL_PLAN.md)、設定は[config/](config/README.md)・[config-pilot/](config-pilot/README.md)、candidateは[candidate/](candidate/build.mjs)。配布物（`skills/`）は変えていない。

**状態：計画（固定の前）。**

## 入口の設計（条件Kの変更）

`skills/asc/SKILL.md`の「業務操作を単位にした実装と完了」の末尾に1文（[candidate/entry-skill.txt](candidate/entry-skill.txt)）：

> 画面の部品・操作を新しく作る前に[UIの依存の判断](../project-foundation/references/ui-dependencies.md)を読み、自作か依存の追加かを決める。

- 毎回読む`skills/asc/SKILL.md`：34,566 byte → 34,745 byte（**+179 byte**。文177 byteと改行2 byte）。
- 第1回の`ui-dependencies.md`（847 byte）と2つの1文（`implementation.md` +156 byte、`contracts-and-ui.md` +120 byte）は変えない。
- Kのtarball：sha256 `d46d96b0600ae9ca596277deeb48ad1c4ffbbaf7331c054a2a36cec717f73044`（別のdirectoryへの2回のbuildで同じ）。releaseとの差は[candidate/diff-rq.txt](candidate/diff-rq.txt)の7件だけ。
- 理由・採らなかった案は[EVAL_PLAN.md](EVAL_PLAN.md)の2・3節。

## 固定の前の独立レビュー（2026-12-01）

`host-session`（Claude Code、opus、`--restricted --tools Read,Glob,Grep`、読取りだけ）、対象HEAD `5582bf2147d81a8fec0051666a15a2eb4afe4a12`、1.8247 USD、約5.1分。結論「直してから固定してよい」。入口の文の設計、規則・数え方の不変、`extends`の重ね方、release.jsonとdiff-rq.txtの一致、build.mjsは問題なし。

| 指摘 | 扱い |
| --- | --- |
| Medium 1：設定のdirectoryにREADMEが無く、runs rootが決まっていない | 直した（`config/README.md`・`config-pilot/README.md`・このREADME。runs root `/var/tmp/r1888r2`・`/var/tmp/r1888r2p`） |
| Medium 2：pilotが第1回で読まれなかったケース（c3・c4）を確かめない | 直した（pilotの順序をc2・c4から始め、K-c2-1・K-c4-1を試す。どちらでも読まれなければ本番を始めない） |
| Medium 3：1試行の上限を2 USDに下げると切られる危険 | 直した（3 USDに戻し、本番の上限22・停止の線21、伺う線18のまま） |
| Medium 4：「約16 USD」にpilotが入るかが書かれていない | 直した（本番の台帳の規模と読み、pilotとレビューは別に数えることをEVAL_PLANの5節に書いた） |
| Medium 5：probeの承認の記録が元の範囲を越える | 記録を直した。元の承認（comment 7261173377）は「この評価で」目印とtoken fileを使う承認で、回数の限りは無い（「各1回」は第1回の設定のharnessの制限の説明）。2026-12-01の決定の記録（comment 7288914721）が第1回の承認をそのまま使うと明記している。`probe-approval.json`にその根拠を書いた |
| Low 1：byteの内訳 | 直した（文177 byte＋改行2 byte） |
| Low 2：第1回のpilotの実測の二重計上 | 直した（3.03 USD＝probe 0.42＋4試行2.61） |
| Low 3：短い入口の案の記録、linkの名前 | 採らなかった案に足し、linkの名前は採る場合に揃えると記録した |
| Low 4：「操作」と「業務操作」の取り違え | 文は変えない。c5の読込み（規則2）を本番で見る |
| Low 5：pilotが本番のnotesを継ぐ | 直した（pilotに自分の`priorSpendNote`・`perTrialNote`） |
| Low 6：2節の根拠がrepositoryの外だけ | 直した（公開した`runs.json`の`bodyRead`・`ascReferencesRead`・`expectReadsAll`を根拠に挙げ、第2回で経路を報告すると6節に書いた） |
| Low 7：`requiredDiff`だけでは文の中身を確かめない | dry runの導入先を文で検索して確かめる（下の「固定の前の確認」） |
| Low 8・9：時間・probeの余裕、第2回も未判定の場合 | 限界（EVAL_PLANの7節）に書いた |

再レビューはしていない（計画のレビューは1回）。

## 固定の前の確認（モデルを呼ばない）

| 項目 | 結果 |
| --- | --- |
| candidateの再現 | 2回のbuildで同じsha256 `d46d96b0…3044` |
| dry run（是正の前、runs root `/var/tmp/r1888r2`・`/var/tmp/r1888r2p`） | 本番・pilotとも`pass: true`。本番の計画17.2 USD（停止の線20のとき）、見込み15.9 USD |
| 入口の文が導入先に入るか | dry runの導入先のSKILL.md（`.agent-skill-chain/skills/asc/`と`managed-runtime/`、起動するworktreeの中を含む）を文で検索し、Kの3つのfixture・3つのcopyで18件、Aで0件 |
| 共通の仕組みの試験（Node 24.11.0） | 下の表に結果を書く |
