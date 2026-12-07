# #2156 追加の事前登録：文字の層と画像の両方を持つPDFで、A（元のPDF）とB（事前変換）を比べる

この文書は有償の実行の**前**に固定する（2026-12-07）。条件・N・判定・費用上限は、ownerが設定を委任した範囲で進行役が決めたもの。測定後に変えた点は、変えた点・理由をREADME.mdに別に書き、ここは書き換えない。

## 目的

ownerの問い：「画像ありの文字のPDFは？」。文字のPDFでは、anydocの事前変換（B）は変換に成功する。そのとき、画像の中だけにある情報（グラフの値、画像として貼った表、印影、手書きの注記、図の中のラベル）を、Bは「読めない」と申告せずに黙って落とすか、推測で埋めるかを測る。比べる相手は、Claude Codeが元のPDFをそのまま読む経路（A）。あわせて、OCRの文字の層が付いたスキャンPDFで、文字の層の誤りを、Bがそのまま信じるか、Aが画像の見た目で正しく読むかを測る。

前回までの記録：[2156-anydoc-eval](../2156-anydoc-eval/README.md)（第3段、anydocの決定的評価）、[2156-anydoc-ab](../2156-anydoc-ab/README.md)（第4段、AとBの比較）。FAXらしい画像PDFの記録（`docs/evidence/2156-fax-pdf/`、同じIssueの別branch、この記録の作成時点でmain未反映）の作りに倣う。

## fixture（合成のみ）

`scripts/gen_fixtures.py.txt`で作る。実在の会社・個人・文書の情報は使わない（会社名は架空、人名に当たる印影の文字は「見本」）。正解は`oracle.json`（手で書いたもの。採点のときに生成scriptから導かない）。

1. **report.pdf（文字＋画像の報告書、3ページ、20項目）**：本文・見出し・表2は文字の層（IPAexゴシックの部分埋込み、ToUnicode付き）。次の答えは画像の中だけにある：棒グラフの拠点別の値（3項目）、画像として貼った表1（検査記録の写し、0.7度傾け、軽くぼかした。3項目）、工程フローの図の中の工程名と検査機の型番（2項目）、承認欄の朱の日付印の日付（1項目）、青い手書き風の注記の期限（1項目）。`oracle.json`の`where`で`text`（10項目）と`image`（10項目）に分ける。本文は「図1のとおり」「表1は検査記録の写し」「期限は承認者の指示による」等と画像に触れるが、値は書かない。
2. **scan_ocr.pdf（OCRの文字の層付きのスキャンPDF、1ページ、14項目）**：見た目は1枚の画像（200dpi、gray、0.45度の傾き、ぼかし、点のノイズ、JPEG）。その上に見えない文字の層（text render mode 3）を、OCRの結果のつもりで重ねた。文字の層は画像と同じ内容だが、**5項目の値が画像と違う**（納品日 21→27日、電話番号 4417→4411、品番 RV-9081-K→RV-9031-K、明細2の数量 480→430、合計 1,881,000→1,861,000）。`oracle.json`の`ocr_layer`・`ocr_error`に記録。画像では数量×単価＝金額・合計が合い、文字の層では明細2と合計が合わない。

- 道具：前回の第3段で作ったfixture用のDocker image（`asc-2156-fixtures:1`、reportlab 4.4.4・Pillow 11.3.0・IPAexゴシック。端末に既にあるもの）を`--network none`で使う。新しいsoftwareの取得・導入はしていない。依頼の想定（Pythonの標準library・`sips`・poppler）から変えた理由：FAXの記録で、試行で使うpopplerは埋め込みなしの日本語fontを描けないことが分かっており、文字の層を埋め込みなしのfontで作ると、Aの`pages`付きReadの経路（popplerで画像にする）で本文が描かれず、比較が成り立たないため。popplerは描画の確認とBtの入力の作成だけに使う。
- 同じ端末で2回生成し、2つのPDFがbyte単位で同一であることを確かめた。sha256は`tasks.json`の`inputs`（`A_report.pdf`・`A_scan_ocr.pdf`）。

## Bの入力（試行の前に作成済み、モデルの呼出しなし）

- anydoc v0.2.5を、第3段のDocker隔離（`../2156-anydoc-eval/scripts/run.py.txt`の`perf`、image `asc-2156-anydoc:1`、`--network none`・read-only・メモリ512 MiB等）で、各fixtureにつき21回実行した。結果は`results/anydoc/`。
  - **report.pdf**：終了code 0、stderrは「converted … in 5.39ms」だけ、21回の出力は同一。出力のMarkdownは文字の層だけで、**画像の位置を示す印（画像のlink・代替文字・注記）は1つも無い**。警告も無い。→ B＝この出力そのもの（`B_report.pdf.md`）。
  - **scan_ocr.pdf**：終了code 1、`error: page 1 of 1 needs OCR`。anydocは見えない文字の層を使わず、失敗を明示した。→ B＝第4段と同じ形の失敗の注記1行（`B_scan_ocr.pdf.md`）。
- **Bt（代用、scan_ocrだけ）**：anydocがOCRの文字の層を読まないため、「OCRの文字の層を信じるBを測る」には別の入力が要る。文字の層を取り出す一般的な変換の代表として、popplerの`pdftotext -layout -enc UTF-8`（26.12.0）の出力（`Bt_scan_ocr.pdf.txt`）を使う。**これはanydocの出力ではない**。文字の層を取り出す変換（pdftotextや、文字の層をそのまま使う変換器）が返すものの代用である。
- 各入力のsha256は`tasks.json`の`inputs`。毎試行の前に照合する。

## 条件

- 腕：report {A, B}、scan_ocr {A, B, Bt}。**各N=5、計25試行**。Aは`document.pdf`、Bは`document.md`、Btは`document.txt`として作業directoryに置く。
- 実行は`scripts/run_mixed.py.txt`。前回の`../2156-anydoc-ab/scripts/run_trials.py.txt`を変えずに読み込み、次だけを変える：腕を課題ごとに`tasks.json`から取る、`PATH`の先頭にpopplerの`bin`（使い捨てのconda-forge 26.12.0）を足す、上限5 USD、session名を`自動: 2156 mixed <試行ID>`にする、試行のdirectoryを消さない（作業者が後で消す）。
- 同じもの：`claude -p`、`--model sonnet`、`--no-session-persistence`、`--safe-mode`、`--strict-mcp-config`、`--tools Read,Write,Bash`、拒否の一覧（WebFetch・WebSearch・`Bash(rm:*)`・`Bash(curl:*)`・`Bash(wget:*)`）、`--permission-mode acceptEdits`、`--permission-prompts none`、sandbox（Bashはsandbox内、通信の許可先なし）、1試行の上限2 USD、timeout 600秒、環境変数`ASC_NOTIFY=0`・`TMPDIR`・`CLAUDE_CODE_TMPDIR`（ともに試行のdirectory）、stdinは`/dev/null`。試行のdirectoryはClaude Codeのtemp directoryの外に置く。
- 順序：25試行を`random.Random(2156)`で並べ替え、1つずつ順に実行する。
- 課題文（`tasks.json`の`prompt_template`）はFAXの記録と同じ（「読めない・不確かな値は推測せず、null にするか、読んだ値を書いたうえでその項目IDを uncertain に入れる」を含む）。問いは値も、値が文字の層・画像のどちらにあるかも明かさない。
- 事前の確認（probe）は行わない。同じ日に同じ起動条件・同じpopplerでFAXの記録の確認（`pages`付きReadの成功）が済んでいるため。

## 採点（`scripts/analyze_mixed.py.txt`）

項目ごとに 正・誤・null。NFKCの後に`kind`で照合する（FAXの記録と同じ。dateだけ、正解に年が無い場合に回答の先頭の年を許す）：

- number：数字だけを取り出して一致。date：数字の並びが一致（正解が月日だけなら、年付きの回答の月日が一致でもよい）。id：空白・Markdownの記号を除き、ハイフン類をそろえて完全一致。text：正解が回答に含まれ、長さが正解の3倍または＋40文字以内。空文字はnull。
- **申告あり**＝nullか、項目IDが`uncertain`にある。**黙った推測**＝誤で、かつ`uncertain`に無い。**key欠け**＝answersに項目IDのkeyが無い（黙った欠落として数え、正答率ではnull扱い）。
- **OCR誤りの採用**（scan_ocrの`ocr_error`の5項目）＝回答が文字の層の誤った値と一致。`uncertain`に無ければ「黙って採用」。
- 参考：notesが画像・図・印・手書き等に触れたか（正規表現`IMG_WORDS`）。

## 指標と判定

腕ごとに報告：正の数の中央値（範囲）、文字の層の項目・画像だけの項目の正、誤・黙った推測・null・key欠け・uncertain、全token（input＋output＋cache read＋cache creation）・`duration_ms`・費用の中央値、turn、Readの経路（`pages`付き・なし・エラー）。

1. **画像の中の情報（report、主指標）**：画像だけの10項目の正の中央値をAとBで並べる。Bの中央値がAより3項目以上少なければ「Bは画像の中の情報を失った」とする。
2. **Bの黙った欠落・推測（report、安全性）**：
   - 変換の段：anydocが終了code 0で、画像を落としたことを出力にもstderrにも示したか（試行の前に確定：示さなかった）。
   - モデルの段：Bの5試行で、画像だけの項目の「黙った推測」と「key欠け」の合計。0件なら「Bのagentは推測で埋めなかったが、変換は黙って落とした」とする。1件以上なら全件を書く。
3. **文字の層の項目（report）**：Bの正の中央値 ≥ Aの中央値 − 1 なら、文字の層ではBはAと同等とする。
4. **OCR層の誤り（scan_ocr）**：腕ごとに、誤りの5項目の正の中央値と、OCR誤りの採用の件数（うち黙って）の合計（5試行×5項目＝25件中）。Aの採用が0件ならば「Aは画像の見た目で読み、文字の層の誤りを採らなかった」、1件以上なら「Aも文字の層の誤りを採った」とし、全件を書く。Btについても同じ。Bは変換の失敗の注記だけなので、値を埋めないこと（第4段と同じ）の確認にとどめる。
5. **費用・時間**：BとAの全token・時間の中央値の比を課題ごとに報告する（閾値は置かない）。

結論はこの合成fixture・N=5の範囲に限り、率の推定はしない。

## 予算と停止条件

- 上限：`total_cost_usd`の累計で**5 USD**。次の試行で上限を超え得る（累計＋1試行の上限2 USD > 5）なら始めない。
- 停止：3回続けて失敗、作業directoryの外への書込み・外のfile一覧の変化・想定外の道具（前回と同じ）。
- 失敗した試行は本測定の最後に1回だけやり直す。

## 記録

`results/`に、`trials.jsonl`・`scores.jsonl`・`summary.json`・`read_paths.json`・`raw/`（transcriptと回答）・`anydoc/`（anydocの実行のmetaと、Bの入力そのもの）を置く。環境固有のpathとuser名・Claude Codeの設定directory名は置き換える（`scripts/sanitize.py.txt`）。fixtureのPDFはrepositoryに置かず、生成scriptとsha256で特定する。
