# IaCの依存

このfileは生成物。手で編集しない。生成元：`terraform graph`（resource単位）。

IaCの依存graphであり、ネットワークの通信経路ではない。

| 依存する側 | 依存される側 |
| --- | --- |
| local_file.manifest | module.files.local_file.config |
| local_file.manifest | null_resource.bootstrap |
| local_file.readme | data.local_file.template |
| null_resource.after_files | module.files.local_file.config |
| null_resource.bootstrap | terraform_data.version |

## 図

```mermaid
flowchart LR
  r0["data.local_file.template"]
  r1["local_file.manifest"]
  r2["local_file.readme"]
  r3["module.files.local_file.config"]
  r4["null_resource.after_files"]
  r5["null_resource.bootstrap"]
  r6["terraform_data.version"]
  r1 --> r3
  r1 --> r5
  r2 --> r0
  r4 --> r3
  r5 --> r6
```
