# 科研工作台互联接口

工作台经 HTTPS 接收经授权的报告工件。可以查询对端当前发布版本，按页查看可交换工件，并按 SHA-256 下载、登记或在两个站点之间复制单个文件。每次传输使用显式指定的源、目标和工件编号。既有归档和数值作业继续使用现有工作台界面。

## 1.3.0 的归档与交换

普通上传和本地数值作业的输出保存在当前课题工作区。交换列表、元数据与交换下载只读取通过 `POST /api/v1/exchange/artifacts` 登记的内容。旧版有七类可列出的文件，迁移后投入交换前须重新提交原字节。相同字节在本地与交换区使用同一 SHA-256，重复提交不会复制文件。当前工作区内的站点账号共用归档，跨课题隔离使用各自的实例、账号与卷。

| 交换类型 | 提交前核对 |
| --- | --- |
| `predictions-csv`、`paired-csv` | 沿用工作台的 case、source_group、feature、version，分别标识记录、批次或来源组、读出名称和版本。两类都要求有效单位、有限数值及唯一组合键。配对表另需 source_kind 列。相同读出、版本的单位须一致。带模拟来源标记的配对表留在项目归档。 |
| `numeric-run` | 模型版本、单位、输入和各输出的 SHA-256、预测行数。 |
| `compute-probe` | 设备、精度和探测结果。成功记录须含实际设备、有限输出及正的计时。 |
| `dependency-review`、`research-iteration` | 唯一记录编号、时间、人工评审状态，后者另有任务和轮次。 |
| `validation-report` | 当前正式通道接收通过本版双输入实测核验的报告。校验来源和阈值指纹字段、四格样本与批次覆盖、单位、L1/L2 等级及污染标记。旧版、演示和其他类型报告可保存在普通归档。 |

语义校验失败返回 HTTP 422，错误正文含 `error`，语义错误另有 `code`。查 `ERR_UNIT_MISSING` 可定位 CSV 单位问题，`ERR_EVIDENCE_NOT_ADMITTED` 表示验证报告尚未达到正式交换条件。各签收方仍需核查原始记录、课题授权及实际测量来源。

## 连接与凭据

访问站点的 HTTPS 域名，例如 `https://workbench.example.org`。默认 Caddy 网关使用 HTTP Basic Auth。浏览器用站点账号登录后，可在同源打开下表链接。CLI 的源和目标凭据分别由 `WORKBENCH_SOURCE_USER` 与 `WORKBENCH_SOURCE_PASSWORD`、`WORKBENCH_TARGET_USER` 与 `WORKBENCH_TARGET_PASSWORD` 提供。第三方若已搭建兼容的 Bearer 网关，可分别使用 `WORKBENCH_SOURCE_TOKEN` 或 `WORKBENCH_TARGET_TOKEN`，同一侧使用一种认证方式。生产应用与 Caddy 之间的内部密钥由管理员保管。

如需给第三方接入，使用仅包含双方获准共享资料的工作区，给对方提供其 HTTPS 域名与站点凭据。当前部署的站点账号可访问整个工作区的现有浏览和归档接口，交换类型表约束交换接口本身。不同项目有独立权限要求时，可使用单独域名和 Compose 项目以及数据卷，或接入组织自己的分权网关。

## HTTP 契约

同源机器可读契约位于 `GET /api/v1/openapi.json`。识别标志为 `service=research-workbench`、`api_version=1` 和 `platform.contract=workbench.exchange/v1`。

| 接口 | 请求及返回 |
| --- | --- |
| `GET /api/v1/platform` | 返回 `service`、`api_version`、`platform`、`release`。能力包含 `artifact.list`、`artifact.download`、`artifact.upload`，并提供交换入口、OpenAPI 路径、类型和大小限制。 |
| `GET /api/v1/openapi.json` | 返回 OpenAPI 3.1 格式的交换接口说明。 |
| `GET /api/v1/exchange/artifacts?limit=100&offset=0` | 返回 `{"artifacts":[…]}`。`limit` 为 1–100，`offset` 为 0–1000000。按归档时间倒序与 SHA-256 排序，先筛选已通过交换准入的工件再分页。 |
| `GET /api/v1/exchange/artifacts/{sha}` | 返回 `{"artifact":{…}}`。每项包含 `id`、`name`、`kind`、`size`、`created_at`，没有内部文件路径。 |
| `GET /api/v1/exchange/artifacts/{sha}/download` | 返回 `application/octet-stream` 原始字节与附件文件名。获取方应校验大小和 SHA-256。 |
| `POST /api/v1/exchange/artifacts` | 发送单文件原始字节及下文三个请求头。HTTP 201 返回 `{"artifact":{…}}`。重复提交相同已登记字节返回原工件记录。 |

`release` 由服务器读取当前 `html/index.html` 的头部清单，包含 `schema`、`schema_version`、`version`、`released_at`、`notes` 和 `source_sha256`。没有可用清单时，`release` 返回 `null`。发布器的 `source_sha256` 是内嵌清单前生成的完整 HTML 哈希，发布归档中的 `artifact_sha256` 是实际发布文件哈希。

上传请求使用 `Content-Type: application/octet-stream` 和 `Content-Length`，并设置以下请求头。

- `X-Artifact-Name` 为经过 UTF-8 百分号编码的文件名。
- `X-Artifact-Kind` 为发现接口公布且双方均支持的类型。
- `X-Artifact-SHA256` 为请求内容的 64 位小写十六进制 SHA-256。

当前每件上限 32 MiB。应用层错误为 `{"error":"…"}`。网关可返回 HTTP 401 质询。HTTP 403 表示认证入口或来源校验失败，404 表示工件在此接口不可用，413 表示超过大小上限，422 表示类型或哈希校验失败，503 表示暂时繁忙。服务器在登记前核对哈希和文件内容类别。收到 201 后可对照编号、大小与类型。再传同一内容不会生成新的归档记录。

### 异常恢复和远程读取

交换命令行工具在连接超时、连接中断、响应提前结束或 HTTP 408、429、502、503、504 时，最多再请求两次，默认分别等待 0.5 和 1.5 秒。对端返回 `Retry-After` 时，按秒数或 HTTP 日期等待至少指定时间。若等待超过 10 秒或格式无法解析，命令结束并提示稍后再试。自动重试限于读取和携带内容指纹的交换上传。认证、内容校验、哈希与签收不匹配等错误直接报告给调用者。

归档服务在返回已有工件前校验文件大小和 SHA-256。内容缺失或损坏时，获取请求返回 503。维护者可以把原始文件通过原归档入口重新提交。相同指纹、大小和类型的有效文件会原子修复对应对象，保留原始名称、登记时间和工件编号。普通归档的修复沿用原有交换权限。首次向交换区登记仍须通过交换上传及内容校验。

服务器提供的 `/assets/cas/` 资源支持单个字节区间请求，适用于视频拖动、PDF 分段阅读及中断后的局部读取。客户端可先用 `HEAD` 取得 `Content-Length`、`ETag` 和 `Accept-Ranges`。在后续 `GET` 中带上 `Range: bytes=0-65535` 及对应的 `If-Range`，匹配时返回 206 和 `Content-Range`。区间超出文件时返回 416。版本不匹配、多区间或格式不支持时返回完整文件。缓存复核可用 `If-None-Match`，命中时返回 304。资源请求仍需站点认证。

### 首批交换类型

| 类型 | 用途 |
| --- | --- |
| `predictions-csv` | 已生成的数值模型预测表 |
| `paired-csv` | 实测与预测配对表 |
| `numeric-run` | 数值作业结果清单 |
| `compute-probe` | 算力环境探测报告 |
| `dependency-review` | 依赖与许可评审表 |
| `validation-report` | 数据验证报告 |
| `research-iteration` | 研究迭代记录 |

报告可能包含设备、样本或项目标识。选择要传的单个工件前，请核对文件内数据和适用的授权范围。

## 使用命令行

从部署包根目录运行 Python 3.11 或更新版本。以下为 Linux Bash 示例。按提示输入源站和目标站的密码。

~~~bash
export WORKBENCH_SOURCE_USER='source-account'
read -r -s -p '源站密码 ' WORKBENCH_SOURCE_PASSWORD
printf '\n'
export WORKBENCH_SOURCE_PASSWORD
export WORKBENCH_TARGET_USER='target-account'
read -r -s -p '目标站密码 ' WORKBENCH_TARGET_PASSWORD
printf '\n'
export WORKBENCH_TARGET_PASSWORD

source_site='https://workbench-a.example.org'
target_site='https://workbench-b.example.org'
python3 tools/exchange.py manifest --source "$source_site"
python3 tools/exchange.py manifest --source "$source_site" --openapi
python3 tools/exchange.py list --source "$source_site" --limit 25
~~~

从列表选取要交换的工件编号。以下命令依次演示下载、上传另一个已生成的报告，以及两个站点间复制同一个工件。下载需要一个尚不存在的路径。

~~~bash
read -r -p '要交换的工件 SHA-256 ' artifact_id
python3 tools/exchange.py pull --source "$source_site" --id "$artifact_id" --output verified-report.bin
python3 tools/exchange.py push --target "$target_site" --kind validation-report --file validation-report.json
python3 tools/exchange.py transfer --source "$source_site" --target "$target_site" --id "$artifact_id"
unset WORKBENCH_SOURCE_PASSWORD WORKBENCH_TARGET_PASSWORD
~~~

反向复制时，对调站点和两套凭据，使 `SOURCE` 属于发出站，`TARGET` 属于接收站，并在发出站重新选择工件编号。CLI 验证服务器证书和文件哈希，直接连接显式给出的站点，命令默认不使用代理或跟随跳转。自身组织的证书由管理员配置到命令所用系统信任链。接收后可用目标站的列表和浏览器归档核对同一个工件编号。

## 第三方程序接入

从同一个 HTTPS 根地址请求发现接口和 OpenAPI 文档，检查契约版本、双方能力、工件类型和大小上限。读列表后按用户选定的编号获取元数据和原始字节，校验大小与 SHA-256，再按上述三个请求头发送到目标站。程序应保留发送结果和工件编号供操作者核对。第三方使用自己的网络客户端完成传递，工作台服务处理本站提供和接收的工件。

兼容维护入口为 `workbench/platform_contract.py`。`SHAREABLE_KINDS` 同时驱动发现、OpenAPI、服务端过滤和 CLI。增加一种可交换工件时，先核对 `workbench/workbench_store.py` 中已有的文件归类和校验，再更新类型表、文档和往返测试。另有不兼容的字段、路由或权限变化时，先为现有客户端保留 v1，再发布新契约版本。

## 已验证范围

`tools/verify-exchange.py --engine waitress` 使用独立临时资料目录和两个本机监听端口，在实际 Waitress 应用上验证双向复制、身份与同源校验、类型过滤、哈希核对、下载防覆盖和活动版本热更新。本机验证使用临时网关认证适配器与模拟 CSV 数据。生产 HTTPS 证书、目标站点账号及真实第三方互通应在目标环境上按同样契约验收。

~~~bash
python3 -B tools/verify-exchange.py --active-html html/index.html
~~~
