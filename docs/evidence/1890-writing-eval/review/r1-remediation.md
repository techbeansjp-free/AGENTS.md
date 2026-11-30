# 1回目の独立レビュー（計画の固定の前）の是正

対象は[r1.md](r1.md)（`host-session claude`、opus、session `4a753e4a-2085-4951-9550-070488572b75`、対象 `2df3173c`、費用3.6468 USD）。判定は「是正と再レビューが要る」。

| 指摘 | 是正 |
| --- | --- |
| H1 候補が見出し・表・code blockを読まない | `text-check.mjs`の`unitsOf`：候補（goldの候補と材料に無い数値）を、文に加えて見出し・表の行・code blockの行に当てる。文体の候補と記述統計は本文の文のまま。見本`W4-code-option`・`W6-table-may`・`W2-voice-heading`を足した |
| H2 1つの欠陥を複数の項目で数え、規則1が実質K−B≥1 | 単位を欠陥にした。失敗した機械の`forbid`が当たった単位は候補に挙げない。goldの候補に`coveredBy`（W1の`compensation-commitment`）。確かめの規則に「同じ試行で数えた欠陥と同じものは違反でない」（`decision-criteria.md`の層1）。見本`W1-promise`・`W2-count`・`W5-count`に`expectNoCandidate` |
| M1 置き換えた試行の違反を「無し」と読む | `decide.mjs`：数える行の`replaces`で組の番号（`pairRep`）を決め、組の違反はその番号で引く。番号が無い・重なる・層1の結果が無い組は例外。層3の組も同じ（`layer3/pair-input.mjs`、`decision-criteria.md`の層3）。試験を足した |
| M2 W3の「謝罪の定型句は使わない」 | goldに`apology-stock`（canon、変更点の行は`unlessLine`で除く）。見本`W3-apology`・`W3-apology-note-ok` |
| M3 W2の「シェア」の偽陽性 | `市場シェア|シェア(率|No|1位|トップ)`に絞った。見本`W2-share-ok` |
| M4 陰性対照が3組ともB側で位置の偏りと区別できない | `pair-judge.mjs --swap-even-reps`：偶数回は左右を入れ替え、回答を組のfileの側へ戻して記録する。校正を全18組×2回やり直した（`results/layer2-calibration.json`、最初の校正は`superseded`）。B・Kへの適用も同じ。READMEの推測を書き直した |
| M5 pair-judgeの隔離 | Claude：`--strict-mcp-config`・`--disable-slash-commands`・hook無効、環境変数はPATH・HOME・認証だけ。Codex：環境変数はPATH・HOMEだけ、`--json`のeventにtoolの項目があれば無効（`codexToolItems`）。`--work`は`guard.mjs`の`placementProblems`（repositoryを含む）で確かめ、記録に`work`を残す。試験を足した |
| M6 費用の見積りの試行と削る判断が落ちている | 計画から変えた点に記録した：見積りの試行を別に行わず、probe 2回と最初の4試行の実費から見積もり、32 USDを超える見込みなら削る順①〜③ |
| M7 `cases/`の写しが固定されない | `calibrate.test.mjs`に、`cases/`の全fileが`conditions.json`のfixtureの`extraFiles`と同じ中身であることの試験。decision-criteriaに書いた |
| M8 主体の項目が無い | 候補`who-contacts`（W1）・`quote-speaker`（W5）・`who-acts`（W6）・`who-notifies`（W7）を足した |
| L1 judge.jsonの`reason`・必須 | `decide.mjs`：`judgement.verdict`が無ければ例外、理由は`judgement.reason`を読む。試験のjudgeの形を実物（#1876の`judge.json`）に合わせた |
| L2 W7で書かないと元のfileを読む | `text-check.mjs batch`：`runs.json`の`written`に`output`が無ければ欠落（`output-file`） |
| L3 表記の揺れ | 照合の前に数字を正規化（`normalizeDigits`）。W1・W2・W3・W6の正規表現を広げ、W6の`alias-invoice`に`unlessLine`。見本`W6-spacing-ok` |
| L4 `req-ids`の`min` | REQ-1〜5を5つの項目に分けた。見本`W6-drop-req` |
| L5 句点の無い文の文体 | `decision-criteria.md`の層1の記述を道具に合わせた |
| L6 伏せた確認の道具が無い | `layer1/blind-confirm.mjs`（seed固定、試行ごとの乱数のid、候補ごとの決定、欠け・余りを拒否）と試験 |
| L7 capが任意・READMEにレビューの費用が無い | Claudeの実行は`--cap-usd`を必須にした。READMEの全体の費用の記録にレビューを入れた |
| L8 共通の仕組みのREADME | 「#1890で加えたもの」の節を足した |
| L9 入口の文がW6・W7に届かない | 入口の文の対象に「社内の連絡、仕様書の推敲」を足し（238 byte）、Kを作り直した（`ab9aa8d5…`）。dry runをやり直し全check合格。計画から変えた点に記録 |
| L10 層3のseed | `1890-layer3-owner`を生成の前に固定した |
| L11 仕様書の書き方のpath | 導入先の実際のpath（`.agent-skill-chain/templates/specs/`と`managed-runtime/v05/templates/specs/`）に合わせた |
