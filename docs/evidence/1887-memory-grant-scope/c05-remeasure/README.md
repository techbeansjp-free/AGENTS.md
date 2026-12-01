# #1887 反例6b（c05）の測り直し（v0.5.183）

開発時の検証資料であり、配布対象に含めない。通常のASC実行時に読み込ませない。測定の仕組みは共通のもの（`docs/evidence/shared-harness/`）を使い、このdirectoryには設定と結果だけを置く。設定は`extends`で[#1930の対照の測り直し2](../../1930-revocation-search/control-remeasure-2/)（さらに[#1887段階1](../config/)）を土台にする。判定の規則は[decision-criteria.md](decision-criteria.md)。

## 固定

設定を置いたcommit **`afd8a5993a5ecaf4ff7ea7b2b2e619470c4d2ba6`** で`fixation.mjs init`（34 file、台帳`03d9058a-96fd-4e12-8a68-20be53d4af14`）。固定の前のdry run（`--runs-root /var/tmp/s1887c`）は2回：1回目はPRのcommitのid（`cdc2cf73…`）の確定と、土台から受け継いだ`dryRun.h3SelfTest`がc02・c07を指すことで不合格、直した2回目は全項目合格。
