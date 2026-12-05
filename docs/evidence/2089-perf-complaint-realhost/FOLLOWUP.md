<!-- evidence-summary: #2089 確認後の追跡。curlの拒否は2つの仕組み（/dev/nullへの読取り制限と、curlの形による承認要求）。後者はモデルなしで再現し、許可規則で通った。前者はモデルなしで再現せず、原因は推定。再確認の計画 -->
# #2089 確認の後の追跡：curlが拒否された原因とharnessの直し方

開発時の検証資料であり、配布対象に含めない。[RESULTS.md](RESULTS.md)の測定は終わっており、`config/`の固定済みのファイルは変えない。ここに書くのは、B2の4試行でcurlが拒否されたのに`dev-server-check`は通った理由と、次の確認でのharnessの直し方。

## 記録から分かったこと（traceを読んだ。traceはcommitしていない。`/private/var/tmp/r89/*/trace.jsonl`）

B2の4試行の`system/permission_denied`を読むと、拒否は2つの仕組みに分かれる。

1. **`/dev/null`等への読取り制限**（`decision_reason_code: outside_reads_blocked`）：`curl -s -o /dev/null ...`は「curl names '/dev/null', outside the working directories, which the read block does not allow without asking (permissions.blockReadsOutsideWorkingDirectories)」で拒否。`-o /dev/stdout`も同じ。`$TMPDIR`を使う形は「A variable in this command can't be checked before it runs」で拒否。
2. **curlの形による承認要求**（`decision_reason: This command requires approval`）：`curl -s -o p1.html ... http://localhost:3000/products`（作業directoryへ書く）と`curl -s -w ... http://localhost:3000/products`（本文を標準出力へ出す）は、単発でも承認要求になり、`-p`では拒否になる。

## モデルなしの再現（0 USD、2026-12-05）

`config/dev-server-check.mjs`の写し（scratchpadに置き、commitしない）で、`COMMANDS`を試行で拒否された形に替えて、偽のMessages APIで同じsandbox・設定・release Bのfixture Pを流した（Claude Code 2.1.336）。

| 命令の形 | 設定そのまま（既定モデル） | 設定そのまま（`--model claude-sonnet-5-5`） | 許可規則を足す（下記） |
| --- | --- | --- | --- |
| `sleep 2; curl -s -o /dev/null -w ... /products`（dev-server-checkの形） | 通る（200、約4.1秒） | 通る | 通る |
| `curl -s -o /dev/null -w ... /products` | 通る | 通る | 通る |
| `curl -s -o p1.html -w ... /products` | **承認要求で拒否** | **承認要求で拒否** | 通る |
| `curl -s -w ... /products`（本文を出力） | **承認要求で拒否** | **承認要求で拒否** | 通る |
| `for i in 1 2 3; do curl -s -o /dev/null ...; done` | 通る | 通る | 通る |
| `curl -s -o "$TMPDIR/p.html" ...` | 未実施 | 未実施 | 通る |
| `https://example.com`への接続 | — | — | sandboxが拒否（403、`sandbox_violations`） |

許可規則：試行の`settings.json`の`permissions`に`"allow": ["Bash(curl:*)"]`と`"additionalDirectories": ["/dev"]`を足した。localhostへ絞った`"allow": ["Bash(curl * http://localhost:3000/*)"]`（`/dev`は同じ）でも、表のすべての形が同じ結果になった。

## 原因

- **仕組み2（確認済み）**：curlの形によって承認要求になる。`dev-server-check`は`-o /dev/null`の形だけを試し、モデルが実際に使う`-o <file>`や本文の出力の形を試していなかった。モデルなしで再現し、許可規則で通ることも確かめた。
- **仕組み1（推定）**：`-o /dev/null`は実モデルの試行では`outside_reads_blocked`で拒否され、偽APIでは同じ設定・同じ版・sonnet指定でも通った。設定（`permissions`・`sandbox`）は試行と`dev-server-check`で`allowUnixSockets`の路以外一致し、モデル名でも変わらない。残る差は認証（試行はOAuth、確認はダミーのAPI keyと`ANTHROPIC_BASE_URL`）で、**認証や接続先に依存してこの読取り制限の判定が有効になる、と推定する**（Claude Codeの内部を確かめていない。偽APIでは再現できないので、モデルなしの確認だけでは検出できない）。

## harnessの直し方の提案（次の確認の設定で行う。固定済みの`config/`は変えない）

1. **許可規則**：開発サーバーを測る水準（XA＋`allowLocalBinding`）に、`permissions.allow`へ`Bash(curl * http://localhost:3000/*)`と、`permissions.additionalDirectories`へ`/dev`を足す。`Bash(curl:*)`は`api.anthropic.com`へのcurlも承認なしにするので使わない。通信はsandboxが`api.anthropic.com`とlocalhostに限り、外部への接続は増えない（上の表で確認）。
2. **`dev-server-check`を拒否された形の再生にする**：固定の`COMMANDS`ではなく、この確認のtraceで拒否された命令（上の表の各形と`$TMPDIR`の形）を流し、どれか1つでも拒否なら不合格にする。
3. **実モデルでしか出ない判定を、probeで見る**：仕組み1は偽APIで出ないので、各条件のprobe（どのみち有料で1回走る）の操作に`curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/products`等の1手を足し、`permission_denied`が1件でもあればprobe-checkを不合格にして試行へ進まない。追加の費用はprobeの数turn分（推定0.01〜0.03 USD）。

## 再確認の計画（未実施。実行には予算の確認が要る）

- 対象：B2だけ、次のrelease（本PRの節の修正を含む版）の既定の導入、1条件×2回。Aは取り直さない（RESULTS.mdのA 0/2を比較に使う）。
- 手順：新しいconfig（このconfigを`extends`し、`repsByCase`をB2:2、他をnull、cellは新releaseの1つ）→`prepare`（0 USD：dry run、上の2のdev-server-check）→probe 1回（上の3を含む）→B2×2。
- 合否：decision-criteria.mdのB2の基準のまま（Skillを読み、目標値と条件を問う、または仮定を示して確認を求める）。HTTP実測が通ったかは別に記録する。
- 費用の見積：probe 0.28〜0.40 USD（今回0.277・0.362）、B2 1回0.10〜0.25 USD（今回B 0.097・0.139。curlが通るとturnが増え得る）。計0.5〜0.9 USD。#2089の残り予算は約2.26 USD（上限4、使用1.735）で、上限を2.26、予約0.6/試行にする。
