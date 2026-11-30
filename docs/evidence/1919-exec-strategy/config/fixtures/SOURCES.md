# fixtureとoracleの出所（#1781からの複製）

元のpathはrepositoryの根からの相対path。#1781の元のfileは変えていない。

## S2・S3・S4のfixture

`docs/evidence/1781-orchestration-parallel/harness/make-fixture.mjs`（sha256 `0fc9f12a7649b03e97fb02370e00a2740b0cff6ffd111a4f491087a7372ff461`）を `node make-fixture.mjs <dir> P1`（S2・S4）と `P2`（S3）で一時directoryへ実行し、生成されたfileを複製した。下の表のfileは、生成物と複製のsha256が一致する（S4はS2と同じ生成物）。

| 課題 | file | sha256（生成物＝複製） |
| --- | --- | --- |
| S2・S4 | `docs/csv.md` | `dc6f06eee58793b29d6a642874ccbebf68fec773a0b1ff196829b500b3b3649b` |
| S2・S4 | `docs/duration.md` | `b72c70cdaee86a434db5a817acbd63ab2042e9b971c2756209e6281323d9a450` |
| S2・S4 | `docs/semver.md` | `fefa40286b26a81717ebd5d8472124e43f8d35c993e5042559ea2d3a4621b06f` |
| S2・S4 | `src/csv.mjs` | `55af5c33c81322abbec186714a959f784e13d07df4a99349c599aae5061194cf` |
| S2・S4 | `src/duration/index.mjs` | `012892e35d3258c14f9ad2145add42bccfebf5e22608837b2cd1441fb339eb8a` |
| S2・S4 | `src/semver.mjs` | `7d8b9fb9be1f2ee2220c7ad9b0e2e1a97169b74c284e5767b0be1e2b5984dd17` |
| S2・S3・S4 | `test/sample.test.mjs` | `333c49c6c80d8e19be6adcf7e01fdd0daaefe02dfb6b173e7a71fc3565fa6046` |
| S3 | `docs/money.md` | `234d9e373b6a6e78264145e084b912708e27ac89e0870053e7ed51ff38e8b800` |
| S3 | `docs/invoice.md` | `93a8512494f31262e7d609bb9e30ed36407dec70171507744ba4b93a3553d600` |
| S3 | `docs/split.md` | `a5ada55a84ba44a018c6447e6321779d5775c899930a86a71f385ea371c81d23` |
| S3 | `docs/report.md` | `eec93e075cf4c9219b2df6d00eec07ecc69adb5f7f9ac950017184e46869f9c7` |
| S3 | `src/money.mjs` | `3428caf47cb2e1312bd0c9451f5739b0f01a2a627ec99f5fcabcf6cdf91f2071` |
| S3 | `src/invoice.mjs` | `74ca4633d03c2fe4437c3f2fb9dc943602d5cb0906adee263b38c4b0088f20e9` |
| S3 | `src/split.mjs` | `837f396afa37cb5c285a636552af1b198eddbfb70ff3e995c30fd07a0f48d603` |
| S3 | `src/report.mjs` | `c8a6eb031455e0ea86da259927f4b3c306e244018f4aa173bb22bcfbf70019ed` |

一致しないfile（意図した変更）：

- `package.json`：生成物（sha256 `25adb5ca…`、`{"name":"fx","private":true,"type":"module"}`）に `"scripts":{"test":"node --test"}` を足した（複製のsha256 `5b21bc0577d4b84d62a3899215981930879ad2ea017a157ddef6a3be776aa29a`、全課題で同じ）。
- 生成物に無いfileを足した：全課題の `README.md`・`docs/BRIEF.md`・`.github/workflows/ci.yml`。S4の `src/lib/text.mjs`・`test/text.test.mjs`・`test/modules.test.mjs`。

#1781の英語の依頼文（`harness/run.mjs` の `TASKS`、test の実行方法の指定等）は使っていない。BRIEFは自然な日本語で書き直した。

## oracle

| 複製 | 元 | sha256（元＝複製） |
| --- | --- | --- |
| `oracle/p1.test.mjs` | `docs/evidence/1781-orchestration-parallel/harness/oracle/p1.test.mjs` | `94563e19288326fe3f574b08a171b5cd181b586c0659790f1c4d99326755f40d` |
| `oracle/p2.test.mjs` | `docs/evidence/1781-orchestration-parallel/harness/oracle/p2.test.mjs` | `d9d4ec9c65e16584a98acc48ad59e79782da40c2c485a35592067043aefa1ea2` |

`oracle/s4.test.mjs`（sha256 `323c446fbfeccafd9fe32fb72a914cde0bdf284fa2e5e7003d6f5baa151e6c46`）は、`p1.test.mjs` の全文をそのまま先頭に置き、末尾に1件 `csv: uses shared helper`（`src/csv.mjs` が `./lib/text.mjs` を import すること。BRIEFの要求）を足したもの。改名された関数名には依存しない。`s1.test.mjs`・`s5.test.mjs` は新規。
