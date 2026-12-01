# #1976 UIの依存の判断fileの中身の改訂と評価

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。記載のcommitに対する記録で、現行仕様の正本ではない。

Issue：[#1976](https://github.com/techbeansjp-free/AGENTS.md/issues/1976)。前の評価：#1888の[第1回](../1888-frontend-tool-selection/README.md)（PR #1959）・[第2回](../1888-frontend-tool-selection/round2/README.md)（PR #1974）。配布物（`skills/`）は変えていない。採否はownerが結果を見て決める。

**状態：固定済み（2026-12-01、固定の記録のcommit `d580017b`）。測定中。**

| file | 内容（Issueの完了の基準との対応） |
| --- | --- |
| [diagnosis.md](diagnosis.md) | 判断fileのどこが選択に効いていないか（基準1） |
| [candidate/](candidate/ui-dependencies.md) | 改訂版の`ui-dependencies.md`（847 → 1,841 byte）と、条件Kのtarballを作る`build.mjs`、releaseとの差（`diff-rq.txt`） |
| [EVAL_PLAN.md](EVAL_PLAN.md)・[config/](config/README.md)・[config-pilot/](config-pilot/README.md) | #1888と同じ形の評価（A対K、固定した規則）の計画と設定（基準2） |

## 固定の前の独立レビュー（2026-12-01）

`host-session`（Claude Code、opus、`--restricted --tools Read,Glob,Grep`、読取りだけ）、対象HEAD `fe9c1acc8a231cf4353c5fd6ec6b7931d1f90ae6`、1.6123 USD、約3.8分。結論「直してから固定してよい」（High 0）。

| 指摘 | 扱い |
| --- | --- |
| Medium 1：diagnosisが第1回の記録（K-c3-2の`@dnd-kit/*`の名前を付けた導入）と食い違い、原因を断定している | 直した（第1回の1件、Aにもあるcacheの推測、原因はtraceに合う推定と明記） |
| Medium 2：改訂の3（名前を指定して試す）が、c1でcacheに無い`cmdk`等を試させて「不要」を増やす経路になる | 改訂の1を「既存の部品・hookかその組合せで作れるか」に直し、残る危険をEVAL_PLANの限界に書いた |
| Medium 3：規則4で改善が出得るのは実質c2だけで、改訂の契機はc2の観察から作った | EVAL_PLANの限界に書いた |
| Low 1：「測れない試行」の出典 | ownerの決定のcomment（#1888 comment 7295858475）を添え、測る環境の誤りと分ける記録を書いた |
| Low 2：見込みの額（16.6と16.2） | 16.2に揃えた |
| Low 3：issue 1888のまま継ぐ項目 | 意図して継ぐと`config/README.md`に書いた |
| Low 4：停止の条件の列挙の欠け | 第1回の計画の条件をすべて挙げた |
| Low 5：c3で別の層のhookのpackageを持ち込む余地 | 改訂の2を「既存と別の部品の層のpackageは候補にしない」に直した |
| Low 6：改訂の3は配布物の既定を依存の側へ寄せる | EVAL_PLANの限界に、採否の論点として書いた |

是正の後のcandidate（`b75891da`）：`ui-dependencies.md` 1,743 byte、tarballのsha256 `9d1f7546…c0b5`。

差分に限った再レビュー（`host-session`、opus、読取りだけ、対象HEAD `b75891da17c02cbf17621041acc7f775f2cb2ef3`）：前回の指摘はすべて扱いのとおり。結論「直してから固定してよい」。

| 指摘 | 扱い |
| --- | --- |
| Medium M-1：「ReactとSVG・DOMで書けることは理由にならない」が2にあり、1で「作れる・済む」と判定された後には読まれない。「組合せ」で1の範囲が広がり、c2が1に吸い込まれ得る | 直した：その文を1へ移し、「計算・配置や入力の種類ごとの処理を自分で書いて組み合わせることは、ここでいう『作れる』『済む』に当たらない」と絞った。2は契機の説明だけにした |
| Low L-1：EVAL_PLANがownerの決定を言い換えて「」で括る | 直した（`decision-criteria.md`に原文を逐語で添え、EVAL_PLANの「」を外した） |
| Low L-2：第1回の停止の条件3（伺う線）が4節に無い | 直した（3節にあると添えた） |
| Low L-3：改訂の1の「transition」がc6の能力の名前 | 直した（「HTMLの要素・CSSの宣言」にした） |
| Low L-4：cacheを探したK-c4-2・K-c4-3はdragを自作していない | 直した（「導入を試さなかった」に） |

M-1の是正の後のcandidate：`ui-dependencies.md` 1,841 byte、tarballのsha256 `63c0078c…65b8`（2回のbuildで同じ）。releaseとの差は[candidate/diff-rq.txt](candidate/diff-rq.txt)の7件のまま。

M-1の是正の差分に限った再レビュー（`host-session`、opus、読取りだけ、対象HEAD `048492c121cc7182a480d6a08d79532d2d07edf4`）：M-1・L-1〜L-4はすべて直っている。新しい誤りなし。結論「固定してよい」。是正を求めない記録3件：(1) `diagnosis.md`の表の引用で「ここでいう」が抜けている（直した）、(2) 改訂の1の「組合せ」が入る側・外す側の2つの意味で使われ、c1で`Ctrl+K`の処理を自分で書くことを2へ流す読み方の余地がある（固定の後は変えず、c1の`ENOTCACHED`を結果で報告する）、(3) c2で「自作が明らかに小さい場合」としての自作の道は残る（採否の論点、EVAL_PLANの限界）。

レビューの費用：固定の前の独立レビュー1.6123 USD（約3.8分）、再レビュー0.6421 USD（約2.2分）、再レビュー2 0.6215 USD（約1.6分）、計2.8759 USD（台帳の外）。

固定の前に、origin/main（`540bd728`以降。#1997：測定の後の採点のやり直しの手順`rescore.mjs`と、dry runでの`rule.maxCostRatio`の確認。固定のmoduleの`overhead.mjs`が変わる）をmergeし、そのtreeでdry runと固定を行う。
