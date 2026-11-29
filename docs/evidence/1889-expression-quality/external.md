# 参考repositoryの静的な調査（#1889）

2026-11-29にshallow cloneを読んだだけで、script・test・Hook・評価は実行していない。外部への送信も無い。cloneは作業者のscratchにあり、repositoryには置かない。本文・画像は写さず、要点だけを記録する。行番号は下の版のものである。

| repository | commit | 日付 | license |
| --- | --- | --- | --- |
| [heydamir/unslop](https://github.com/heydamir/unslop) | `620163eedb3529d9cd23a3994ed8d287d06f760d` | 2026-11-15 | CC BY 4.0（`LICENSE`、SKILL.mdの`license: CC-BY-4.0`） |
| [Nutlope/hallmark](https://github.com/Nutlope/hallmark) | `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` | 2026-11-11 | MIT（`LICENSE`、「Copyright (c) 2026 Hallmark contributors」。`skills/hallmark/LICENSE`も同じ文面） |

## 結論

- **どちらもWeb UIのデザインに限られる。** 文章は画面の文言（見出し・ボタン・誇張語）だけを扱う。一般の文章・イラストの技法・動画（unslopの紹介動画を除く）・発表資料・日本語の組版と文体は扱わない。日本語・CJKの記述は見つからなかった（unslopの`rtl.md`は右から左の言語だけ）。
- **効果の証拠は、repositoryの中に見つからなかった。** unslopのtestはscriptの引数とpathの安全性だけを試し、AIらしさの低減は測っていない。hallmarkの評価（`eval/`）は、自身のlinter（`sloplint.mjs`）への適合と、同系統のLLM judgeの点数（`judge.py`、`JUDGE_MODEL = "claude-fable-5"`、6軸1〜5と総合1〜10）で測る。盲検・一対比較・人の評価は無く、judgeの基準はSkill自身の自己批評と同じ軸である。生の出力（`runs/`・`_shots/`）は`eval/.gitignore`で除かれ、repositoryには無い。結果は「規則に従うか」を示し、「AIらしく見えなくなるか」は示さない。
- **一律の禁止を多く含む。** 両者とも、特定の配色（紫から青のグラデーション等）・絵文字のアイコン・字間を広げた大文字のラベル・特定の記号（em dash等）・特定の語を禁じる。これはIssueの禁止事項（特定の文体・フォント・配色・構図・装飾を一律に禁止すること）に当たり、そのまま取り込めない。
- **方法の単位には、取り込む候補がある。** 方向の宣言・題材の入替えテスト・直さない選択・理由つきの例外・試行間の回転・正本の優先である（[plan.md](plan.md)の「外部の着想の振り分け」）。どれも効果は未判定である。

## unslop

| 観点 | 内容 |
| --- | --- |
| 対象 | Web UI（dashboard・app・LP）を「作り直す」Skill。`skills/unslop/SKILL.md` 32,059 byte。手順は、見る→監査→どれだけ直すか決める→方向→9段の修正（余白・色・icon・文言・文字・layout・細部・画像・動き）→確認→報告 |
| 読込み | SKILL.mdは常に読む。`references/signs.md`（8,711 byte）は監査で、`rtl.md`は右から左の画面だけ、`visuals.md`・`refs.md`は画像の段の前に読む |
| 規則 | `signs.md`に、兆候と直し方の対が78行（`- `で始まる行の数）。面と色・文字・icon・余白・文言・部品・LP・画像・動き・RTL・「Template look」に分かれる |
| 文脈に応じる規則 | 「直さない」を選べる3段（大きく・軽く・兆候なしならそう言う。SKILL.md 40〜44行）。方向の5行（Product・Character・World・Moments・Signature）で、どの型にも当てはまる形容（clean・modern・sleek・minimal・premium）を方向の語に使わない（54〜66行、59行）。実在のブランドの色・書体・logoは保つ（66・85・117行）。「除いた装飾を別の流行で埋めない」（213行）。`signs.md`の「Template look」の節（111行〜）は、直した結果の既定値（灰色の背景・Inter・入れ替えの効く見出し）自体が型になると警告する。確認できない実績の主張は依頼者に確かめる（SKILL.md 111行、`signs.md` 71行）。名前を替えても成り立つ見出しを兆候とする（`signs.md` 116行） |
| 一律の規則 | 紫から青のグラデーション・グラデーションの文字・glow、UIの絵文字、字間を広げた大文字のラベル、太さ800〜900、感嘆符、parallax、4pxの余白の尺度、太さ400〜600と1色のaccent |
| script | `scripts/snapshot.mjs`（Playwrightで頁を開き、stylesheet・画像を`fetch`で取得してHTMLとPNGを書く）、`scripts/story.mjs`（127.0.0.1でserverを立て、Chromiumで描画し、`ffmpeg`でmp4を書く）、`scripts/story-path.mjs`（path traversalの防止）。依存は同梱せず、利用者のprojectのPlaywrightを読む。Hook・CIは無い。`.claude-plugin/`はmanifestだけ |
| 画像生成 | 外部サービス（fal・Replicate等）の利用を指示する文だけで、コード・鍵は無い。有料の生成の前に依頼者へ確かめる手順がある |
| license | CC BY 4.0。本文を写す・翻案する場合は、作者の帰属表示とlicenseへのlinkが要る（SKILL.md 13行が求める）。紹介動画には帰属の表示を入れる手順がある（207行）。同梱の参照画像の権利の出所は書かれていない |

## hallmark

| 観点 | 内容 |
| --- | --- |
| 対象 | Web頁（LP・site、部品・app画面も）のデザインSkill。50のthemeから「配る」ことで、続けて作っても似ないようにする。`skills/hallmark/SKILL.md` 18,239 byte。手順は、16の譲れない規則（Floor）→事前確認→1回だけ尋ねる→形→方向→読込み→選択の記録→作成→点検 |
| 読込み | SKILL.mdは常に読む。`references/`は27項目（約5.9 MB、theme・構成・genreのdirectoryを含む）。作成の段で、layout・部品・画像・craft・genre 1つ・theme 1つ・`gates.md`の1〜4節だけを読み、「多く読むことが最大の避けられる費用」とする |
| 規則 | `gates.md`の表に90行の門。Floor（譲れない）・Reflex（モデルの既定。その成果物に固有の理由を記録すれば外れてよい）・Finish（仕上げ。止めない）・Ledger（繰返しの記録）の段に分かれる |
| 文脈に応じる規則 | Reflexの例外は、門・guardの根拠・理由の3つの記録を求める。理由はその頁についてのもので頁と語を共有し、24字未満・定型文・同じ文の使い回しは認めない。guardは`sloplint`が導き直す（`gates.md` 20〜28行）。前の作成の選択を`.hallmark/log.json`に記録し、構造の軸で重ならないようにする。固定した`design.md`がすべてに優先し、ブランドは記憶ではなく実在の資料から取る（`brand-truth.md`）。数値・証言・logoを創作しない。新しいContextのReviewerによる確認がある |
| 一律の規則 | Floorに、紫から青・桃のグラデーション、純粋な`#000`・`#fff`、絵文字のicon、字間を広げた大文字のラベル、中黒・矢印の定型の記号、em dash・en dashと特定の語（seamless・robust・empower・unlock等。門19）、見出しの中の斜体の1語、1画面あたり約80語の上限、card in card |
| script | `sloplint.mjs`（231,740 byte）・`sloplint-render.mjs`（99,965 byte。puppeteer-coreと手元のChromeで8幅を撮る）、`theme.mjs`、`capture.mjs`・`picture.mjs`（puppeteerで撮影。DevTools portへの接続、`npm root -g`の実行がある）、`imagegen.mjs`（`api.together.xyz`への画像生成の要求。任意）、`install.mjs`（Skillを複製）、`install-hook.mjs`（`.claude/settings.json`にPostToolUseのHookを足し、書込みのたびに`lint-hook.mjs`を走らせる。利用者が実行した場合だけ） |
| CI | `.github/workflows/verify.yml`（参照の整合・themeの検査・`node --test`。actionはtagで指定し、SHAで固定していない） |
| 評価 | 上の結論のとおり。`eval/index.html`は2026-07-24に作った一覧で、生の出力へのlinkはcommitされていない |
| license | MIT。写す場合は著作権表示とlicenseの文を残す。写真は`scripts/photos.json`（メタデータだけ）がWikimedia Commonsの素材を指し、素材ごとのlicense（CC0・CC BY・CC BY-SA等）に従う |

## ASCの契約との照合

| 観点 | unslop | hallmark | ASCでの扱い |
| --- | --- | --- | --- |
| 一律の禁止 | 多い | Floorに多い | 取り込まない（Issueの禁止事項） |
| 正本の優先（統一の保護） | 実在のブランドを保つ | `design.md`・実在の資料が優先 | 既存の契約と同じ。判定の手順1（[framework.md](framework.md#統一と画一の区別)） |
| 単一のLLMの点数 | 無い | judgeの点数を評価に使う | 取り込まない（#1835・#1852） |
| Hostの設定の書換え・Hook | 無い | `install-hook.mjs`（利用者が実行した場合） | 取り込まない（#1874のImpeccableと同じ判断） |
| 外部通信 | `snapshot.mjs`の`fetch`、画像生成の指示 | `imagegen.mjs`、`brand-truth.md`によるWeb頁の取得 | 取り込まない。必要なら各子Issueで承認を得て隔離した環境で使う |
| 日本語 | 無い | 無い | 英語の文の規則（em dash・語の一覧・語数の上限）は日本語へ移らない |
| license | CC BY 4.0（帰属の義務） | MIT | 本文を写さない。着想をASCの言葉で書き直し、出典としてURLとcommitを記録する |
