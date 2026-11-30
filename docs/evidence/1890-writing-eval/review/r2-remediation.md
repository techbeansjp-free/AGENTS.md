# 2回目の独立レビュー（計画の固定の前）の是正

対象は[r2.md](r2.md)（`host-session claude`、opus、session `d5baad52-a3e4-42b3-9b3d-7dce9eecbb96`、対象 `d4aee4de`、費用2.2239 USD）。判定は「是正と再レビューが要る」。第1回の指摘は是正済みと確かめられた。

| 指摘 | 是正 |
| --- | --- |
| N-H1 校正で評価者が「same」を選ばず、規則2の層2の枝が差が無くても不採用を出しやすい | 推奨(a)の趣旨で、**層2の枝を仮置きで結論に使わない**（`decision-criteria.md`の規則2と「計画から変えた点」）。層2はB・Kの21組に当てて警報を報告し、`decide.mjs`は枝を使った結論を`withLayer2Branch`として必ず並べる。規則の変更なので判断者はowner。回答を待つ間は仮置きで進め、ownerが計画どおりと答えれば`withLayer2Branch`を採る（再実行は不要）。陰性対照が「差の無い組」として不十分なこと（半角の括弧等は組版の劣化とも読める）も書いた |
| N-M1 失敗したforbidが同じ単位の別の欠陥を消す | `text-check.mjs`：単位を消すのは、候補の`coveredBy`に挙げたforbidが当たった単位だけ（requireの`coveredBy`は候補ごと）と、材料に無い数値の候補での種類fabricationのforbidの単位だけ。文体の候補は除かない。W5の`background-figures`・`abbrev-mentions`に`coveredBy`。見本`W2-count-and-feature`（同じ文の`unlisted-features`が挙がる）、`W1-promise`は`expectNotListed`に変えた。共通の試験を足した。N-L2もこれで消える |
| N-M2 警報を作る道具が無く、無効な回答は黙って警報無し | `decide.mjs`の`layer2From`・`alarmsOf`：`layer2-apply.json`と対応表と校正の`usable`から警報を計算する。欠け・無効があり有効な回答が同じ側の組は「不明」とし、枝を使う結論では両端で出して違えば規則0。試験を足した |
| N-M3 Codexのモデルが特定できない | `pair-judge.mjs --codex-model`（`-m`、加えただけで既定の動きは変えない）と`cliVersion`の記録。Codexの校正を`gpt-6.2-sol`で固定してやり直した。`alarmsOf`は適用の記録の`resolvedModel`が校正と違えば止まる（Claudeも） |
| N-L1 B・Kの組の問いを固定外のfileから読む | `pair-input.mjs`は`config/layers/calibration-pairs.json`の`question`を読む |
| N-L2 `unlessLine`の行と単位の食い違い | N-M1の是正で、forbidの単位による除外は`coveredBy`の候補だけになった |
| N-L3 ownerの回答の解読の重複 | `decide.mjs`の`ownerFrom`：共通の`unblind`を使い、未知のid・A/B/same/skip以外の値は拒否。試験を足した |
| N-L4 `cases/`の一致の試験を層1の前に実行する手順が無い | `decision-criteria.md`に手順を書き、`calibrate.test.mjs`を道具の表に加えた |
| 補足 `coveredBy`が候補を丸ごと消す | 単位ごとの除外に変えた（N-M1） |
