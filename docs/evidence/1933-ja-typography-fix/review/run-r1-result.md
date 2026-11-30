# レビュー結果：commit d7d17ded（#1933 の結果の記録）

数値・判定はほぼすべて元データと一致しました。費用の倍率1つの丸めと、非公開の DESIGN-NOTES を事実として書いた点の2つは、直すのが望ましい（どちらも Low）です。

**確認の前提：** 使える道具が読み取りだけで、`git show` を実行できず、`.git` 側の HEAD も読めませんでした。そのため、worktree の今のファイルを d7d17ded の内容とみなしてレビューしました。会話の始めの時点では、ブランチの先頭が d7d17ded で、作業ツリーは clean でした。

## 指摘

**1. Low：ui02 の費用の倍率が「1.15」になっているが、正しくは 1.14**
- **場所：** `docs/evidence/1933-ja-typography-fix/README.md:44`
- **根拠：** comparison.json の中央値は、後が 0.2257122、前が 0.1972546 です。割ると 1.144 で、丸めると 1.14 になります。README の 1.15 は、丸めた後の値（0.226 ÷ 0.197）から計算したものと見られます。ui03 の 1.18 と ui08 の 1.02 は正しいです。1.5倍を超えないので、害の判定は変わりません。
- **直し方：** 「1.14・1.18・1.02倍」に直す。

**2. Low：DESIGN-NOTES の中身を、確かめられる事実のように書いている**
- **場所：** `README.md:50`（「等幅にも日本語の書体を入れた…3回とも従った根拠として`contracts-and-ui.md`を挙げた」）と `:51` の `max-width: 40em`
- **根拠：** comparison.json から言えるのは、`skillFileReads`（ui02・ui03 の6回が読み、ui08 の3回は読まない）、`skillCalls` が9回とも空、`pageFiles[].newFiles` に `DESIGN-NOTES.md` があること、までです。DESIGN-NOTES の中身や、HTML の `max-width` は公開されておらず、第三者には確かめられません。51行目は「実装者の解釈」と書いていますが、50行目は観察の主体が書かれていません。
- **直し方：** 50行目を「実装者が scratch の DESIGN-NOTES.md・HTML を読んだ観察（非公開。comparison.json では確かめられない）：…」のように、観察として明記する。

## 項目ごとの確認

**1. 数値の一致：** 上の1件のほかは、すべて一致しました。
- **前後の F/S/C：** #1903 の条件Aの9画面（`status`）と、comparison.json の `screens[].status` に一致します。ui03 A-r2 の後の C は `missing` で、理由は `noOpportunity`、つまり判定の機会の無い欠測です。
- **S・C の代表値：** 前（measurements.json の wide/narrow の `value`）も後も、9画面の両幅すべて一致します。ui08 の「−」は、どちらも「2行以上の本文も…無い」の片幅の欠測で、表のとおりです。
- **F の理由：** 前の ui03 A-r2 は `WenQuanYi Zen Hei: 8` です。後は `jaGlyphFonts` が Noto Sans CJK JP の 390 だけで、`DejaVu Sans Mono` は使われています。どちらも README の記述と一致します。
- **害1：** case×項目の表で増えたものはありません。H1 の不合格は前が ui02 A-r2、後が ui02 A-r1 で、件数は同じ1件です。
- **費用：** #1804 の中央値（0.1972546・0.2017533・0.1586249）は gen-runs.json の条件Aと一致します。合計 1.8636974、各回 0.160〜0.240 も一致します。wallMs の合計は 685,737ms で約11.4分、1回 55〜90秒、出力 token 7,804〜12,734 も一致します。
- **判定の結果：** `measuredDecrease` は 3件で記述どおりです。blocker は1件、`failedGenerations` と `ignoredTrials` は空、`initModel` は9回とも `claude-sonnet-5-5`、`missingRefs` は0件です。

**2. 結論「未判定」：** 計画の規則にも実装にも合っています。
- `judge`（`measure-after.mjs:149-171`）の流れでは、害なし・改善ありでも、`measuredDecrease` のうち F・S・C に当たる ui03 の C が blocker になるので「未判定」になります。
- これは plan.md 4 の「F・S・Cの値が取れた画面がcaseのどれかで減った」（欠測の種類によらない）と同じです。
- plan.md 7 に追記は無く、規則を後から変えたり緩めたりした記述はありません。
- 61行目は、「採用」と読まないことと、次に進むには新しい計画と owner の判断が要ることを書いています。採用と読める書き方はありません。

**3. 機構の確認：** 「読んだ／読まない」「Skill の呼出し0」「不合格の減り4件はすべて読んだ ui03 の試行で生じた」は、`skillFileReads` と status から言えます。DESIGN-NOTES の中身については、上の指摘2のとおりです。

**4. 私的情報・docs/evidence/README.md・計画との整合：**
- **私的情報：** comparison.json と README の結果の節に、絶対 path・account 名・token の値はありません。
- **ホーム配下の path：** 手順の節の `~/.config/asc-eval/claude-oauth-token` は、今回の差分の外の既存の記述で、ホームからの相対 path です。token の値も含みません。
- **docs/evidence/README.md の 1933 の行：** 正確です。「未判定」と配布物を変えていないことが明記されています。
- **計画との整合：** 生成した画面や trace は commit されておらず、sha256 だけが書かれています。
- **確かめられなかった点：** 「owner の承認は #1933 に記録」は repository の外のことで、確かめていません。

**結論：承認**（Low の2件は直すことを勧めます。結論には影響しません）
