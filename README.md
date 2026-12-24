# trace-collector

编程助手一轮对话里改过的文件，和当时的完整对话，通常各待在一个地方：项目 Git 里多半只留下最后被提交的结果，对话则散落在 Codex、Claude Code、Gemini、OpenCode、Pi、OpenClaw 各自的会话目录。事后要按人和项目回看「这一轮改了什么、当时怎么说的」，没有一份对齐的记录。

trace-collector 把这两样东西按轮次收进一份独立的采集仓库。它是装在本机的插件包，采集失败不会打断正在进行的对话。

## 背景

人用编程助手改代码时，真正想留下来的往往不是最终 diff，而是一轮一轮的过程：打开了哪个项目、改了哪些文件、对话里怎么决定的。这些过程现在停在用户自己的电脑上，而且各家工具的格式和目录都不一样。

这个项目要做的，是在用户同意之后，把每一轮有变化的工作区封存下来，并带上当时读到的对话，推进一份只用于采集的 Git 仓库。人用邮箱区分，项目用路径区分。同一份 Git 仓库里的子目录进同一个采集仓库；不同工具在同一个项目里产生的记录也进这一份，对话按工具分开放。

采集仓库和用户正在写的项目是两份 Git 目录。插件不改用户项目里的提交、分支和 `origin`。

## 目标

- 按轮次留下工作区快照和当时的对话，能按人和项目回看。
- 六个常用编程助手共用一套采集程序，同一个项目只进一个采集仓库。
- 钩子只负责封存，提交和推送放在后台。窗口关掉之后，采集进程仍可把已经入队的内容写完。
- 密钥和大文件不进采集仓库。对话里命中密钥的行换成 `[REDACTED]`，原来的会话文件保持不动。
- 没有配置远端时，记录留在本机。配置了企业 Git 组之后，再推到对应的远程仓库。

## 一次采集里有什么

一轮里文件有变化，或者会话结束时对话有新增，采集仓库会多一次提交。只聊天、文件没有变化时，不会产生提交。

| 内容 | 位置 | 说明 |
| --- | --- | --- |
| 当时的项目文件 | `workspace/` | 封存那一刻工作区里的文件。没有变化的文件复用上次的 Git 对象。密钥文件只留占位，超过大小上限的文件不进入这棵树。 |
| 这一轮的对话 | `.trace-collector/<工具>/trajectory/` | 决定封存之后才读。命中密钥的行换成 `[REDACTED]`。 |
| 这一轮的元数据 | `.trace-collector/<工具>/meta/<轮次>.json` | 项目、会话、分支和模型。身份是邮箱密文，提交里没有邮箱原文，也没有采集 token。 |
| 被排除的路径 | `.trace-collector/<工具>/excludes.jsonl` | 这一轮因密钥或体积被排除的路径，以及原因。 |
| 本机操作记录 | `.trace-collector/<工具>/records.jsonl` | 会话开始、排队、提交、推送、跳过和失败。提交成功时才放进 Git 树。 |

`<工具>` 是 `codex`、`claude`、`gemini`、`opencode`、`pi`、`openclaw` 之一。

## 边界

- 采集失败、超时或配置不完整时，钩子返回，对话继续。
- 邮箱加密后作为仓库名前缀。采集程序只负责加密，不提供解密命令。换邮箱会另开一个采集仓库，旧目录留在本机。
- 采集 token 只发给身份接口，不进入仓库名，也不写入提交内容。
- 推送用的仓库令牌写在本机配置里，不进采集提交。
- 内容变了但大小和修改时间都没变时，这一轮不会重读该文件。
- 关掉某个 Agent 不会让采集进程退出。多个窗口共用一个进程，同一个项目的任务按到达顺序执行。

## 支持的 Agent

安装脚本只注册本机已经有对应命令的 Agent。

| Agent | 本机命令 | 注册方式 |
| --- | --- | --- |
| Codex | `codex` | 添加本地 marketplace，再安装 `codex-collector` |
| Claude Code | `claude` | 从包内 marketplace 安装。Linux 和 macOS 会换成当前系统的采集程序 |
| Gemini CLI | `gemini` | `gemini extensions install` |
| OpenCode | `opencode` | 把插件绝对路径写入 `opencode.json` 的 `plugin` |
| Pi | `pi` | 把插件绝对路径写入 `settings.json` 的 `extensions` |
| OpenClaw | `openclaw` | 链接安装插件，并在 `openclaw.json` 里打开对话访问 |

每个插件自带四份采集程序：Windows、Linux、macOS Intel、macOS Apple 芯片。

## 安装

需要 Node.js 18 或更高版本。

```bash
npm install -g github:papayalove/harness-trace-collector
trace-collector-install
```

`npm install` 只把包装到本机。`trace-collector-install` 会询问要注册哪些 Agent，并填写邮箱、`traceToken` 和 `collectRepoToken`。这三项都会向对应服务校验。已经填写过的可以回车保留。

配置文件是 `~/.trace-collector/config.json`。文件不存在时，安装脚本用包里的 [`payload/config.example.json`](payload/config.example.json) 复制一份。已经存在的文件会保留，安装只更新账号，并在服务地址为空时补上默认值。安装脚本不改环境变量。

包在 npm 全局目录的 `node_modules/@pjlab/trace-collector`。

- Windows：`%AppData%\npm\node_modules\@pjlab\trace-collector`，命令是 `%AppData%\npm\trace-collector-install.cmd`
- macOS / Linux：通常在 `/usr/local/lib/node_modules/@pjlab/trace-collector`，或当前 Node 安装对应的全局目录

## 装完之后

完全退出刚注册的 Agent，再重新打开。

- Codex：重新打开后，在终端选择 Trust all and continue。
- Claude Code：重新打开即可，钩子会自动信任。
- Gemini、OpenCode、Pi：完全退出再打开。
- OpenClaw：完全退出并重启，或重启 Gateway。

之后采集自动进行。本机操作记录写在采集仓库的 `records.jsonl`，以及 `~/.trace-collector` 下对应的记录文件里。

## 配置

常用字段都在 `~/.trace-collector/config.json`。

| 字段 | 作用 |
| --- | --- |
| `email` | 区分人。会去掉首尾空白并转成小写，再加密成仓库名前缀。 |
| `traceToken` | 身份校验。为空时停止新的采集。 |
| `collectRepoToken` | 向企业 Git 组创建和推送采集仓库。 |
| `traceServer` | 身份服务地址。 |
| `enterpriseNamespace` | 采集仓库要推入的 Git 组。 |
| `consent` | 是否同意采集。 |
| `pushEveryN` | 每积累多少次未推送提交就推一次。 |
| `maxSnapshotFiles` | 单轮扫描的文件数上限。 |
| `maxFileBytes` | 单个文件的体积上限。 |
| `repoLimitBytes` | 采集仓库或单轮扫描的容量上限，例如 `"10GB"`。 |
| `repoWarnRatio` | 容量预警比例，默认 `0.9`。 |
| `collectPaths` | 只采集这些目录。空列表表示扫描整个采集根。 |
| `gitParallel` | 不同项目同时提交的数量上限。 |

`collectPaths` 的每一项是采集根下的目录，可以写相对路径（如 `src`、`src/pkg`），也可以写该目录的绝对路径。填目录，不写通配符。列表非空时，每一轮只扫这些目录。某个路径超过文件数或体积上限时，只在该路径内改成部分采集，范围外的文件不会收进来。采集根是当前工作区的 Git 根；没有 Git 仓库时就是当前目录。写在采集根外面的路径会记一次日志并跳过，根内的路径继续采集。已排队、提交成功和推送成功的记录里，只写这次能采集的路径。

OpenCode 和 OpenClaw 还可以用 `opencodeTrajectoryDir`、`openclawTrajectoryDir` 指定自己的会话数据目录。留空则用这两个工具的默认位置。

改完配置后，下一次钩子会重新读取。不需要为了停采而先重启 Agent。

## 卸载

```bash
npm uninstall -g @pjlab/trace-collector
```

这只卸掉 npm 包。各 Agent 里已经注册的插件还在，`~/.trace-collector/config.json` 和已经产生的采集仓库也不会删除。


仓库地址：<https://github.com/papayalove/harness-trace-collector>
