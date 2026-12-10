# research/ (ASC研究モード 先行部品)

Issue #2220 の研究モードのうち、設計の未決に依存しない部品を先に置く場所。
**配布物（package.jsonの"files"）にも、CLI・skillにも接続していない。** `src/`には置かない（`src/`は丸ごと配布されるため）。

出典: 研究モード仕様 ASC-Research-Mode-Spec-v0.2.0.zip（SHA-256 6672d5f7…ec96）の design/data-model.md、design/backup-recovery.md、standards/evidence.md。

## 部品
- `lib/uuidv7.mjs`: RFC 9562 UUIDv7。単調性はsection 6.2のMethod 2（74bitのrand_a+rand_bを増分）。時計が戻ったら直前の時刻を保って増分する。UUIDの時刻は時系列・因果・真正性の証明に使わない。
- `lib/cas.mjs`: `<root>/artifacts/sha256/<先頭2文字>/<hash>`の内容アドレス保存。tmp書込み→fsync→再読込でhash確認→link（上書きしない）→tmp削除→親directoryのfsync。読出し時にhash再検証。symlink・不正hashを拒否。`inspectStore`は欠損・不一致・一覧外・残tmpを返すだけで削除しない。

## 未決
- ID の格納形式（BLOB 16byte かTEXTか）: 両方への変換（`uuidv7Bytes`/`bytesToString`/`stringToBytes`）を用意し、どちらにも決めていない。
- CAS の root directory（O-03）: 既定値を持たず、引数で受ける。
- GC・削除・バックアップとの連携は未実装。
