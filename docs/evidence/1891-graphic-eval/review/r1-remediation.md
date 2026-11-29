# 計画のレビュー1回目の是正

レビュー：[r1.md](r1.md)（`host-session claude`、opus、対象HEAD `0ed539fc`。結論「固定してはいけない」）。

| 指摘 | 是正 |
| --- | --- |
| H1 模写の印・Artifactが固定されていない | `tools/owner-artifact.mjs`（`owner-page.html`→Artifact。各側の印、答えの形式`{answers, flags}`）を足し、sha256を`layer1-fixed`に入れた。形式は`decision-criteria.md`の層3に書いた。`#1835`の`owner-page.mjs`は変えていない |
| H2 判定の無い場所を規則1で不合格に数える | 判定の無い場所（実行されない・共通の仕組みで失敗し置き換えも無い）を、検査失敗と同じく両方に数える（片方だけで当たれば未判定）。その場所の組はnから除く。試験を足した |
| H3 使う側の代替の取りこぼし | 使う側のfileが名前（g3は`status-`も）を含み、同じfileのどこかに`alt`属性・codeでの`alt`の代入・空でない文のMarkdownの画像（参照式を含む）があれば合格（寛い方向、両条件で同じ）。校正の見本（JSの対応表、`createElement`、Markdownの参照式）と試験を足した。限界を規則の文に書いた |
| H4 `tspan`の大きさ・色 | 文字を直接持つ要素（`text`・`tspan`・`textPath`）ごとに箱・大きさ・塗りを測る。見本（大きい`tspan`の題名、小さい曜日、薄い色の`tspan`、classの色）を足した |
| M1 装飾の文字にもcontrastの門 | `aria-hidden`の中の文字は測らない。g1は`textScope: required`（依頼の文字を持つ`text`だけ）。「100」は資料に無い数として不合格のまま（規則の文に書いた）。見本を足した |
| M2 規則5が「効果を示せず」に効かない | 規則5を満たさなければ、規則2より先に未判定。試験を足した |
| M3 judge.jsonのnot-judged | `verdict`に`--judge`を必須にし、`not-judged`なら未判定。試験を足した |
| M4 劣化版の層1 | `screens`が劣化版に層1を当て（元のfileのspecと基の試行の使う側）、`variant-layer1.json`を書く |
| M5 置き換えの場所 | `runs.json`の`replaces`から場所を決める。試験を足した |
| M6 検査失敗の後の扱い | 見えない文字・画像の外の文字は不合格（検査失敗にしない）。検査失敗は道具の側だけ。停止の条件6に、やり直してよい場合（基盤の障害だけ）と、道具を直す場合の固定のやり直し・元の結果の公開を書いた |
| M7 `use`の文字・SMIL | SMILは時刻0で止めて描く（見本で合格を確かめる）。`defs`の`text`を`use`で使う図は`textMatch`で不合格（限界として規則の文に書き、見本を足した） |
| L1 Fableの扱いの理由 | `decision-criteria.md`の層2に1文を足した |
| L2 語の照合 | 「意図(?!し)」「タッチ(?!操作|パネル|スクリーン)」にした |
| L3 tokensの穴 | `style`要素の内側の宣言（`@media`の中）も照合。`rx`/`ry`は`rect`だけ（`rect@rx`の形）。見本を足した |
| L4 Markdownの空の文 | そのまま（Markdownには装飾の宣言の書き方が無い）。規則の文に「空でない文」と書いた |
| L5 `textMatch` | 依頼の文字は、1つの`text`の中か、全部を連ねたものの中にあればよい。見えない`text`の合格は限界として書いた |
| L6 見る観点 | 各`briefs/`に「見る観点」を足し、Artifactのページの説明にも書いた |
| L7 referenceと層1の重なり | 検査ごとのK・Bの不合格の数を報告すると規則の文に書いた |
| L8 containerの日本語の書体 | `asc-1807-tools:1`に`Noto Sans CJK JP`・`Noto Serif CJK JP`があることを`fc-list`で確かめた（2026-11-30） |
