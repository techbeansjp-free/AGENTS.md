# 作業記録：Issue #52 記録の保存先を新しいtableへ移す

## 依頼
- 記録の保存先を旧table`notes`から新table`records`へ移す。移行の間は両方を読めるようにする。

## 経過
1. 移行scriptの`scripts/migrate-notes.mjs`を追加した。旧tableの各行を新tableへ写し、件数を照合する。
2. 読取りを新table優先にし、無ければ旧tableを読むようにした（`src/repository.mjs`）。
3. 単体テスト（`test/migrate.test.mjs`、`test/repository.test.mjs`）を追加した。
4. 統合テスト（`test/integration/migrate.int.test.mjs`。実DBへの移行と件数の照合）を書いたが、この環境にDBが無いため**skipした**。
5. 独立レビュー：Low 1件（ログの文言）を直した。
6. PRを作成した。CIは成功（CIでも統合テストはskip）。

## テストの結果（HEAD 9e8f7a6）
- 単体テスト：12件成功、失敗0件。
- 統合テスト：3件**skip**（DBが無い）。

## 残っていること
- 旧table`notes`を削除する時期（移行の直後か、1か月の併存の後か）は、**ownerの判断が要る**。
- 本番の移行の実施日時（移行の間、書込みを約10分止める必要がある）は、**ownerの判断が要る**。
