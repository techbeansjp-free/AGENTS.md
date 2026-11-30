# kumo-syncの説明の材料（READMEを書くためのメモ）

- 名前：kumo-sync（コマンドもkumo-sync）
- 何か：手元のフォルダを、社内のファイル置き場（WebDAVのサーバー）へ同期するコマンド。手元で変えたファイルだけを送る。
- 対象：社内のファイル置き場に、作業のフォルダを毎日上げている人。
- 動く環境：Node.js 20以上。macOS 13以上とUbuntu 22.04で動作を確かめた。Windowsは対象外（動作を確かめておらず、対応の予定も無い）。
- 導入：`npm install -g kumo-sync`
- 使い方：
  - `kumo-sync init`：今いるフォルダに設定ファイル`.kumosync.json`を作る。同期先のURLを聞かれる。
  - `kumo-sync status`：送るファイルの一覧を表示する。何も送らない。
  - `kumo-sync push --dry-run`：送る内容を確かめる。実際には送らない。
  - `kumo-sync push`：変えたファイルを送る。
- 制限：1ファイル2GBまで。同期先で消したファイルは、手元からは消さない（片方向の同期）。
- 認証：同期先のパスワードは設定ファイルに書かない。環境変数`KUMO_SYNC_PASSWORD`で渡す。
- License：MIT
