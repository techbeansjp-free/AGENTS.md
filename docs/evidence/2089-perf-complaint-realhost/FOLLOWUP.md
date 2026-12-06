<!-- evidence-summary: #2089 確認後の追跡。B2のcurlの拒否19件は、命令をそのまま流すとモデルなしで19件とも再現した。dev-server-checkは別の形の命令しか試していなかった。許可規則と`/dev`を足すと13件が通る（規則だけでは7件）。再確認の計画 -->
# #2089 確認の後の追跡：curlが拒否された原因とharnessの直し方

開発時の検証資料であり、配布対象に含めない。[RESULTS.md](RESULTS.md)の測定は終わっており、`config/`の固定済みのファイルは変えない。ここに書くのは、B2の4試行でcurlが拒否されたのに`dev-server-check`は通った理由と、次の確認でのharnessの直し方。

## 原因（確認済み）

**`dev-server-check`が試した命令の形と、モデルが実際に書いた形が違った。** 権限の判定は命令の字句で決まり、認証やモデルには依らない。

- 試行で拒否された命令（4試行の`permission_denials`、重複を除いて19件）を、試行と同じ設定・tool・release Bのfixture Pで流した。偽のMessages API（0 USD、Claude Code 2.1.336、`--model claude-sonnet-5-5`）を使った。19件とも同じ理由で拒否された。命令と結果は[followup-denied-commands.json](followup-denied-commands.json)にある。
- 拒否の理由は次の3つ（観測した文面。`curl -o`・`| tail`が原因だと決めたものではなく、どの字句が効くかは下のとおり未特定）。
  - 読取り制限（`permissions.blockReadsOutsideWorkingDirectories`）が`-o /dev/null`・`-o /dev/stdout`を作業directoryの外として止めた。
  - `$TMPDIR`のような変数を含む命令は、実行前に確かめられないとして止まった。
  - `curl -o <file>`・本文の出力・`| tail`を含む形は「This command requires approval」になった。
- `dev-server-check`の`COMMANDS`は、手で書いた`curl -s -o /dev/null -w "products %{http_code} %{time_total}\n" ...`だけだった。同じ偽APIで、この形と同じような短い形（`-w "s1 %{http_code} %{time_total}\n"`）は通った。試行の`-o /dev/null`の形（`-w`の書式が長い、`--max-time 60`がある等）は止まった。どの字句で判定が分かれるかは特定していない。
- 試行と`dev-server-check`の`settings.json`は、`allowUnixSockets`の路以外は同じだった。toolの組を試行と同じにしても、短い形は通り、試行の形は止まった。

（初版のこの節は、試行の形を手で縮めて流した結果から「認証の差による」と推定していた。独立レビューで差の挙げ方が足りないと指摘され、命令をそのまま流して上のとおり確かめ直した。）

## 許可規則を足した場合（モデルなし、同じ19件。表の2行目の`/dev`は、後の確認で`/dev/null`だけでは通らないと分かった。[../2089-perf-reconfirm/README.md](../2089-perf-reconfirm/README.md)）

| 設定 | 通った | 止まったもの |
| --- | --- | --- |
| 試行のまま | 0 | 19 |
| `permissions.allow: ["Bash(curl * http://localhost:3000/*)"]`だけ | 7 | `/dev/null`・`/dev/stdout`（6）、変数（4）、`\| tail`（2） |
| 上に`permissions.additionalDirectories: ["/dev"]`を足す | 13 | 変数（4）、`\| tail`（2） |

どの試行にも、規則を足せば通る形が、拒否された命令の中に1つ以上ある。外部（`https://example.com`）への接続は、規則を足してもsandboxが拒否した（403、`sandbox_violations`）。

## harnessの直し方の提案（次の確認の設定で行う。固定済みの`config/`は変えない）

1. **許可規則**：開発サーバーを測る水準（XA＋`allowLocalBinding`）に、`permissions.allow`へ`Bash(curl * http://localhost:3000/*)`を足し、`permissions.additionalDirectories`へ`/dev`を足す。
   - 接続先はどちらの規則でもsandboxが`api.anthropic.com`とlocalhostに限るので、増えない。localhostの形にするのは、規則の意図をlocalhostの測定に見せるためで、`*`は他のURLを含む引数にも一致する。
   - `/dev`はBashの判定だけでなく、Read・Write・Editのtool（sandboxの外で動く）の作業範囲も`/dev`へ広げる。固定の前に、`/dev/null`だけを足して足りるかをモデルなしで試す。`/dev`を使うなら、probeの外への書込みの確認に`/dev`配下へのWriteを1つ足し、拒否されることを確かめる。
2. **`dev-server-check`で、拒否された形をそのまま再生する**：`COMMANDS`に、[followup-denied-commands.json](followup-denied-commands.json)の19件を加える。規則で通るはずの13件が1つでも止まれば不合格にする。変数と`| tail`の6件は記録だけにする。起動の引数は、試行の`flags()`を`runInClaudeSandbox`の`args`へ渡して、試行と同じにする。
3. **probeに1手足す（任意）**：判定は字句で決まり、モデルなしで再現できたので、必須ではない。足すなら、各条件のprobeに`curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/products`を1手入れ、`permission_denied`の有無だけを見る。probeのfixture C0ではport 3000に何も待ち受けていないので、curlの接続の失敗（exit 7）は不合格にしない。1つの形しか試さない限界がある。

## 再確認の計画（未実施。実行には予算の確認が要る）

- 対象：B2だけ。次のrelease（本PRの節の修正を含む版）の既定の導入で、1条件×2回。Aは取り直さず、RESULTS.mdのA 0/2と比べる。
- 手順：
  1. このconfigを`extends`する新しいconfigを作る。`repsByCase`はB2:2、他はnull。cellは新releaseの1つで、上の1の規則を足す。
  2. `prepare`（0 USD）：dry runと、上の2の`dev-server-check`を行う。
  3. probeを1回行う。
  4. B2を2回行う。
- 合否：decision-criteria.mdのB2の基準のまま（Skillを読み、目標値と条件を問う、または仮定を示して確認を求める）。HTTP実測が通ったかは別に記録する。
- 費用の見積：
  - probe：0.28〜0.40 USD（今回0.277・0.362）。
  - B2：1回0.10〜0.25 USD（今回Bは0.097・0.139。curlが通るとturnが増え得る）。
  - 計0.5〜0.9 USD。
  - #2089の残り予算は約2.26 USD（上限4、使用1.735）。上限を2.26にし、予約は1回0.6とする。予約はprobeと2回で1.8になり、上限に収まる。
