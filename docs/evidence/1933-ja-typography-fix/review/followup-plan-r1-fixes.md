# 追加の計画への1回目の独立レビューの指摘と対応（#1933）

開発時の検証資料であり、配布対象に含めない。

対象：`8c7706c7`。結果：要修正（Medium 1・Low 6）。[followup-plan-r1-result.md](followup-plan-r1-result.md)。

| 指摘 | 重大度 | 対応 |
| --- | --- | --- |
| M1 試行の欠け・番号の抜け・途中の停止を見つけられない、追加の費用の合計を照合しない | Medium | 計画の2・5に、番号が1から抜けなく続き数が3か6であること（費用の上限で止めた場合は`costUsd`から再現）と、合計3 USD以下を足した。`stageBlockers`に実装し、単体の確認を足した |
| L1 生成の条件（`model`・`budget`・Claude Codeの版）を道具で照合しない | Low | `meta.json`の`model`・`budget`と、`stream.jsonl`のinitの`claude_code_version`を照合する。`initTools`を記録する |
| L2 `compare`が`check-first`を中で行わない | Low | `compare`の始めで同じ照合をし、一致しなければ拒否する。`comparison.json`のsha256を記録する |
| L3 runsの取り違えを見つけられない | Low | 追加の画面のsha256が1回目の画面と一致すれば拒否する |
| L4 記録のimageが1回目の値の写し | Low | `IMAGE_ID`を記録し、Chromiumが1回目と違えば未判定にする |
| L5 段の判定の手順と測り直しでの変化 | Low | 手順（`compare`を`--write`なしで実行）と、変化したときに未判定で理由を書くことを計画に書いた |
| L6 Cの機会の無い画面の数が結論に関わらない | Low | `noCChanceCount`を出力し、結果に必ず書くと計画に書いた |
| 前提：HEADと差分を確かめられない | 記録 | reviewerの環境の制約（shellなし）。2回目の依頼で差分の要点を示す |
