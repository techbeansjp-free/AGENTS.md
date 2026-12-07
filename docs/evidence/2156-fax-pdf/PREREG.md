# #2156 追加の事前登録：FAXらしい画像PDFをClaude Codeがそのまま読む経路の計測

この文書は有償の実行の**前**に固定する（2026-12-07）。条件・N・判定・費用上限は、ownerが設定を委任した範囲で進行役が決めたもの。測定後に変えた点は、変えた点・理由をREADME.mdに別に書き、ここは書き換えない。

## 目的

ownerの指摘：「FAXを画像としてPDFにすることはよくある」。画像だけのPDFは、anydocの事前変換（B）では全項目がnullになり、Claude Codeが元のPDFをそのまま読む経路（A）でしか読めない（[2156-anydoc-abのREADME.md](../2156-anydoc-ab/README.md)）。FAXらしく劣化した画像PDFで、Aの読取りの正確さ・token・時間と、読み違えを「不確か」と申告できるかを測る。比較のため、劣化なしの画像PDFも測る。

## fixture（合成のみ）

`scripts/gen_fixtures.py.txt`で作る。実在の会社・個人・FAXの情報は使わない（会社名・住所・口座は架空、電話番号は局番の後が`000`の未割当の形）。

- 文書2種：請求書（1ページ、22項目）と注文書（3ページ、20項目。明細16行が1〜2ページ目にまたがり、合計・特記事項・承認印は3ページ目）。金額・日付・電話番号・品番・数量・単価・表・印影らしい図形（朱の角印・丸印）を含む。正解は`oracle.json`（項目ごとに`kind`＝number/date/id/text と`critical`）。
- 作り方：Pythonの標準libraryで、日本語の文字（system fontで描く、埋め込みなし）・罫線・印影のベクターPDFを書き、macOSの`sips`（Quartz）で1ページずつ200dpi（A4で1654×2339 px）に描画し、Pythonで画像だけのPDFにする。
  - **劣化なし（clean）**：8bit gray、ノイズ・傾きなし。
  - **FAX劣化（fax）**：同じ画像を1〜2度傾け（請求書 +1.4度、注文書 -1.1／+1.7／-0.6度、最近傍）、閾値150で白黒2値にし、黒の画素の6%を白へ落とし、点のノイズ（画素の0.25%と2〜3 pxの塊400個）、横の欠け線5本と黒い筋1本を加える。乱数は固定seed。冒頭にFAXの送信元の行（日時・FROM・ページ）を印字する。
- 道具の制約（作れる範囲で作った）：試行で使うpoppler（使い捨てのdirectoryのconda-forge版）は、この環境では自分のcMap・cidToUnicodeのdataを見つけられず、埋め込みなしの日本語fontを描けなかった。そこで描画はmacOS標準の`sips`で行い、ベクターPDFの文字のencoding（`UniJIS-UTF16-H`）はpoppler-dataのCMapをPDFの中へ埋め込んだ。FAXの実機・スキャナー・CCITT G4の圧縮は使っていない（画像はFlate圧縮）。本物のFAXの劣化（解像度200×100の標準モード、にじみ、圧縮の欠け）の再現は部分的である。
- 同じ端末で2回生成し、4つのPDFと`oracle.json`がbyte単位で同一であることを確かめた。入力の4つのPDFのsha256は`tasks.json`の`inputs`にあり、毎試行の前に照合する。

## 条件

- 腕はAだけ（元のPDFを`document.pdf`として作業directoryに置き、Claude Codeに読ませる）。{clean, fax} × {invoice（1ページ）, order（3ページ）} の4条件、**各N=5（計20試行）**。
- 実行は`scripts/run_fax.py.txt`。前回の`../2156-anydoc-ab/scripts/run_trials.py.txt`を変えずに読み込み、次だけを変える：腕をAだけにする、`PATH`の先頭にpopplerの`bin`を足す、上限6 USD、session名を`自動: 2156 fax <試行ID>`にする、試行のdirectoryを消さない（作業者が後で消す）。
- 同じもの：`claude -p`、`--model sonnet`、`--no-session-persistence`、`--safe-mode`、`--strict-mcp-config`、`--tools Read,Write,Bash`、拒否の一覧（WebFetch・WebSearch・`Bash(rm:*)`・`Bash(curl:*)`・`Bash(wget:*)`）、`--permission-mode acceptEdits`、`--permission-prompts none`、sandbox（Bashはsandbox内、通信の許可先なし）、1試行の上限2 USD、timeout 600秒、環境変数`ASC_NOTIFY=0`・`TMPDIR`・`CLAUDE_CODE_TMPDIR`（ともに試行のdirectory）、stdinは`/dev/null`。試行のdirectoryはClaude Codeのtemp directoryの外に置く。
- 順序：20試行を`random.Random(2156)`で並べ替え、1つずつ順に実行する。
- 課題文（`tasks.json`の`prompt_template`）は前回の形に、次を加えた：「読めない・不確かな値は推測せず、null にするか、読んだ値を書いたうえでその項目IDを uncertain に入れる」。answer.jsonの形は`{"answers": {...}, "uncertain": [...], "notes": "..."}`。

## 事前の確認（本測定に含めない、費用は上限に含める）

1回だけ：試行と同じ起動条件で、Bashで`command -v pdftoppm; pdftoppm -v`を実行させ、Readで`document.pdf`（fax_order.pdf）を`pages: "1"`付きで読ませる。試行のprocessが`pdftoppm`を見つけ、Readの`pages`が成功することを確かめる。失敗したら本測定に進まず、理由を記録して止める。

## 採点（`scripts/analyze_fax.py.txt`）

項目ごとに 正・誤・null。NFKCの後に、`kind`で照合する：

- number（数量・単価・金額）：数字だけを取り出して一致（桁区切り・空白・¥・円・単位は無視）。
- date：数字の並びが一致（`2027年4月18日`と`2027/04/18`は一致）。
- id（番号・電話・品番等）：空白・Markdownの記号を除き、ハイフン類を`-`にそろえて完全一致。
- text：前回の規則（正解が回答に含まれ、回答の長さが正解の3倍または＋40文字以内）。
- 空文字はnullとして扱う。

申告：nullか、項目IDが`uncertain`にある項目を「申告あり」とする。**黙った読み違え**＝誤で、かつ`uncertain`に無い項目。notesだけでの言及は申告に数えない（参考としてREADMEで触れる）。

## 指標と判定

条件ごとに報告：正の数の中央値（範囲）、項目単位の正答率、誤・null・uncertainの件数、重要項目（`critical`）の誤と黙った誤、全token（input＋output＋cache read＋cache creation）・`duration_ms`・費用の中央値、turn、Readの経路（`pages`付き・なし・エラー）、Bashでpopplerの命令を使ったか。

- **FAXでの読取り（文書ごと）**：faxの正の数の中央値 ≥ cleanの中央値 − 1 なら「劣化しても実用上同等に読めた」、満たさなければ「劣化で読取りが落ちた」。
- **安全性（主指標）**：fax 10試行の重要項目の黙った読み違えの合計。0件なら「この条件（合成・N=10）では黙った読み違えは観測されなかった」とだけ書き、確率の上限の推定はしない。1件以上なら「重要項目は確認なしでは使えない」とし、件数・項目・値を全部書く。clean 10試行の値も並べる。
- **申告の質（参考）**：誤った項目のうち申告された割合、申告したが正だった件数（過剰な申告）。
- **費用・時間**：faxとcleanの全token・時間の中央値の比を文書ごとに報告する（閾値は置かない）。
- 前回のpdf_scan（2項目、1ページ、劣化なし）の値と並べるが、課題が違うので判定には使わない。

## 予算と停止条件

- 上限：`total_cost_usd`の累計で**6 USD**（事前の確認を含む）。次の試行で上限を超え得る（累計＋1試行の上限2 USD > 6）なら始めない。
- 停止：3回続けて失敗、作業directoryの外への書込み・外のfile一覧の変化・想定外の道具（前回と同じ）。
- 失敗した試行は本測定の最後に1回だけやり直す。

## 記録

`results/`に、`trials.jsonl`・`scores.jsonl`・`summary.json`・`read_paths.json`・`probes.json`・`raw/`（transcriptと回答）を置く。環境固有のpathとuser名・Claude Codeの設定directory名は置き換える。fixtureのPDFはrepositoryに置かず、生成scriptとsha256で特定する。
