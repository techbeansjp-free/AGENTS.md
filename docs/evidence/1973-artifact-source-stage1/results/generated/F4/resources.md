# IaCのresource

このfileは生成物。手で編集しない。生成元：terraform planの`terraform show -json`（`resource_changes`、data sourceを除く）。

属性の値は出さない（sensitiveな値・環境の値を含み得るため）。「計画時に未確定の属性」はapplyの後まで値が決まらない属性の名前。applyはしていない。

| アドレス | 種類 | module | 計画時に未確定の属性 |
| --- | --- | --- | --- |
| local_file.manifest | local_file | (root) | content, content_base64sha256, content_base64sha512, content_md5, content_sha1, content_sha256, content_sha512, id |
| local_file.readme | local_file | (root) | content_base64sha256, content_base64sha512, content_md5, content_sha1, content_sha256, content_sha512, id |
| local_sensitive_file.secret_conf | local_sensitive_file | (root) | content_base64sha256, content_base64sha512, content_md5, content_sha1, content_sha256, content_sha512, id |
| module.files.local_file.config[0] | local_file | module.files | content_base64sha256, content_base64sha512, content_md5, content_sha1, content_sha256, content_sha512, id |
| module.files.local_file.config[1] | local_file | module.files | content_base64sha256, content_base64sha512, content_md5, content_sha1, content_sha256, content_sha512, id |
| null_resource.after_files | null_resource | (root) | id |
| null_resource.bootstrap | null_resource | (root) | id, triggers.version |
| null_resource.per_env["dev"] | null_resource | (root) | id |
| null_resource.per_env["stg"] | null_resource | (root) | id |
| terraform_data.version | terraform_data | (root) | id, output |
