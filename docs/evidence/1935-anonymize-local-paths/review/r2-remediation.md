# 2回目の独立レビューの是正

対象は[r2.md](r2.md)（対象 `32041089`）。

| 指摘 | 重要度 | 是正 |
| --- | --- | --- |
| Medium-1 機械で取った記録のsession idの件数 | Medium | 数え方を2通り（`session`・`thread`の語の直後のUUID：313 file、UUIDの形の値を含むMarkdown以外のfile：559）書き、directoryごとの数を両方に付けた。consumer-acceptanceは後者で188 |
| Low-1 基準4の「合否が同じ」 | Low | 環境による1件の根拠はREADMEにある。PRのCIの結果で前後の比較を補い、基準4は判断で満たしたことをPRに書く |
| Low-2 `<owner>`の元の値 | Low | 元の値はGitのauthorの名前と同じ値（GitHubのaccount名ではない）と置き換え字の表に書いた |
| Low-3 差分の説明 | Low | 除くものを`docs/evidence/1935-anonymize-local-paths/`にし、39 fileの説明を一覧の後へ移した |
| Low-4 既存の同じ字面の置き換え字 | Low | `<repo>`・`<user>`の既存の例を注記に足した |
| Low-5 `/private/tmp`等の一覧 | Low | 129 fileのdirectoryごとの内訳を足した。`<owner-email>`の行を表から外した |
