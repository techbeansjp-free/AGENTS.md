# 6回目の独立レビューのLowの扱い

対象は[r6.md](r6.md)（対象 `49a08a8c`）。判定は「固定してよい（条件付き）」で、High・Mediumは無い。Lowは次のとおり1 commitで扱った。`run.mjs`は変えていない（校正の対象の道具は不変）。

| 指摘 | 扱い |
| --- | --- |
| L-1 `docker ps`のname filter | 実際の版（Docker 29.8.0、client・server）で、名前の付いた止まったcontainerを`docker ps -aq --filter 'name=^asc1876-filtertest$'`が拾い、消した後は0件になることを確かめた。`run.mjs`は変えない |
| L-2 「層1は1回だけ」を機械で確かめられない | `marginChoice.at`は時差付きのISO 8601を要求した。規則に、進行役が`at`をownerの回答のcommentの作成時刻と照合し、層1の`startedAt`は層1の後に`layer1.json`を公開するcommitで残すと書いた。層1を再実行しないことは規則の文言で防ぐ（機械の照合は無い。限界） |
| L-3 `verdict.mjs`のCLIが自分自身を照合しない | `verdict.mjs`・`tally.mjs`のCLIは、現在の道具（`currentFixed()`）も`layer1-fixed`の表と比べる |
| L-4 件数・規則3の0件 | 件数を直し、規則1に「Mの側を判断した組が0の場合を含む」を足した |
| L-5 鍵と生成物の置き場 | 計画に、ページ・動画・対応表はrepositoryの外に置き、対応表はownerの回答の記録の後にだけ公開すると書いた |
