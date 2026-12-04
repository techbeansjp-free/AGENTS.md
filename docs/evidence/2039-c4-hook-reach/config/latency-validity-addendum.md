# 遅延（合格線5）の測定の有効性の規則（事後の追補）

**この規則は、有償の測定の結果と、遅延の4回の計測（負荷の高い3回を含む）を見た後、出荷するcodeの有効な実行（下のrun1）を測る前に加えた。固定した規則（`decision-criteria.md`の固定した本文）は変えていない。** ownerから委ねられたFable+Codexの協議が、この追補を例外として認めた。事前に固定した規則ではないので、判定は「事後の追補による」と書く。

1. 有効な計測は、計測の前と後の1分のload averageが**どちらもCPU数（8）以下**のものだけとする。
2. 同じ実行で、空のNodeの起動（`node -e 0`）を対照として測る（`latency.mjs`の`baselineNodeEmpty`）。
3. 測ったcodeのhash（`latency.mjs`の`code.sha256`、commit、未commitの変更の有無）を記録する。
4. 出荷するcode（PRのHEAD）について、**時間順で最初の有効な300起動以上の実行**を採る。値の良い実行を選ばない。
5. 無効な実行も消さずに残す。
6. 最初の有効な実行のp95が100 msを超えれば、そのcodeは合格線5を満たさない。同じcodeを測り直して良い値を採らず、そのまま報告する。

## 適用の結果

| 実行 | code | load（前→後、1分） | 全体p50 / p95 | 空のNode p50 / p95 | 有効 |
| --- | --- | --- | --- | --- | --- |
| [latency-2026-12-03-loaded.json](results/latency-2026-12-03-loaded.json)（固定の前） | 候補 | 約556 | 390.1 / 600.4 ms | 281.1 / 410.6 ms | 無効（load） |
| [latency.json](results/latency.json)（固定の後、有償の試行の前） | 候補と同じcode | 3.3→4.0 | 79.5 / 91.8 ms | 54.1 / 62.4 ms | 有効だが、出荷するcodeではない |
| [latency-shipped.json](results/latency-shipped.json)（`f69e583a6`） | 直し後 | 33.9〜38.1 | 122.5 / 229.4 ms | 116.9 / 130.6 ms | 無効（load） |
| [latency-shipped-head-6aee891.json](results/latency-shipped-head-6aee891.json)（`6aee89107`） | 直し後 | 144.2→89.7 | 191.2 / 434.4 ms | 95.1 / 124.2 ms | 無効（load） |
| [latency-shipped-addendum-run1.json](results/latency-shipped-addendum-run1.json)（`27e961303`、出荷するcodeの最初の有効な実行） | 出荷するcode | 4.1→3.8 | **88.5 / 93.9 ms** | 64.1 / 69.4 ms | **有効（採用）** |

**判定：出荷するcodeはp95 93.9 ms（300起動）で、合格線5（100 ms以下）を満たす。** 限界は、Nodeの版（この実行は20.12.2、`latency.json`は24.11.0）、macOS 1台、余裕が約6 msであること。後のcommitで`src/`が変わった場合、この結果は引き継がない（`code.sha256`で照合する）。
