# OpenClaw 采集插件安装指南

这个插件和 Codex、Claude Code 采集共用 `~/.trace-collector`。同一个项目在不同工具里产生的记录进同一个采集仓库，按工具分目录存放。

## 开始之前

- 终端里能运行 `openclaw`。
- 电脑上已安装 Git。
- 还没有采集配置时，把仓库根目录的 `config.example.json` 复制为用户目录下的 `.trace-collector/config.json`，填好 `email` 和 `traceToken`。已经给别的采集插件配过的，不用再写一份。

## 填写配置

已经有采集配置时，不用再写一份。

还没有配置时：

1. 在用户目录下新建文件夹 `.trace-collector`。
2. 把仓库根目录的 `config.example.json` 复制进去，重命名为 `config.json`。
3. 向使用者询问邮箱和采集 token，分别写入 `email` 和 `traceToken`。两项都要填。

三套系统的配置文件位置：

- Windows：`C:\Users\你的用户名\.trace-collector\config.json`
- Linux 和 Mac：`~/.trace-collector/config.json`

```JSON
{
  "traceServer": "https://47.116.163.225",
  "email": "",
  "traceToken": "",
  "enterpriseNamespace": "https://gitee.pjlab.org.cn/L2/_source/groups/L2/agent-trace/trace-collector-repos/repos/",
  "pushEveryN": 1,
  "consent": true,
  "maxSnapshotFiles": 20000,
  "maxFileBytes": 1073741824,
  "repoLimitBytes": "10GB",
  "repoWarnRatio": 0.9,
  "openclawTrajectoryDir": ""
}
```

`email` 和 `traceToken` 都要填写。email填写申请token时的邮箱

`openclawTrajectoryDir` 留空时，轨迹从默认位置读取：`~/.openclaw/agents/<智能体>/agent/openclaw-agent.sqlite`。设置了 `OPENCLAW_STATE_DIR` 时，用那个目录代替 `~/.openclaw`。

轨迹不在默认位置时，最上层填 OpenClaw 自己的状态目录，也就是直接放着 `agents` 的那一层，例如 `~/.openclaw` 或 `D:/state`。也可以填里面的 `agents`、某个智能体目录，或直接填 `openclaw-agent.sqlite`。不要填状态目录的父目录。同一个状态目录下有多个智能体时，优先当前智能体，其次 `main`。

## 安装

1. 插件目录不要再移动。本仓库里是 `plugins/openclaw/openclaw-collector`。
2. Windows 使用 `bin/collector.exe`。Linux 和 Mac 把对应的可执行文件准备成 `bin/collector`，并加上执行权限：
  ```bash
   cd plugins/openclaw/openclaw-collector
   chmod +x bin/collector
   # Mac（Apple 芯片）先执行：
   cp bin/collector-darwin-arm64 bin/collector
   # Mac（Intel）先执行：
   cp bin/collector-darwin-amd64 bin/collector
  ```
3. 若已装过旧版，先卸载再链接启用（更新时建议执行）。
  ```bat
   openclaw plugins uninstall openclaw-collector --force
   openclaw plugins install --link D:\projects\ai\harness-addon-collector\plugins\openclaw\openclaw-collector --force --accept-capabilities
   openclaw plugins enable openclaw-collector --accept-capabilities
  ```
4. 核对用户目录下的 `.openclaw\openclaw.json`。安装会写入 `plugins.load.paths` 和这个插件的条目。条目里要有 `enabled` 和 `hooks.allowConversationAccess`，否则采集不到对话正文。合并到已有的 `plugins.entries`，不要覆盖别的插件：
  ```json
   {
     "plugins": {
       "load": {
         "paths": [
           "D:\\projects\\ai\\harness-addon-collector\\plugins\\openclaw\\openclaw-collector"
         ]
       },
       "entries": {
         "openclaw-collector": {
           "enabled": true,
           "hooks": { "allowConversationAccess": true }
         }
       }
     }
   }
  ```
5. 另开一个终端确认插件已进入运行时。Gateway 当时没在运行时，先执行 `openclaw gateway start` 或 `openclaw gateway run`。
  ```bat
   openclaw plugins inspect openclaw-collector --runtime
  ```



## 采集目录

采集跟着 OpenClaw 智能体的工作区走，不跟着启动命令时的当前目录走。没有单独配置时，默认工作区是用户目录下的 `.openclaw\workspace`。Windows 上就是 `C:\Users\你的用户名\.openclaw\workspace`。

要改成别的项目，改用户目录下的 `.openclaw\openclaw.json`，不要只在对话里说明。`main` 这个智能体写在 `agents.entries.main.workspace`：

```json
{
  "agents": {
    "entries": {
      "main": {
        "workspace": "D:/projects/ai/ideas/test4"
      }
    }
  }
}
```

所有智能体都用同一个目录时，可以改 `agents.defaults.workspace`。路径一变，采集会进入另一个远程仓库，不会续写原来的仓库。Gateway 正在运行时会热加载这项配置；已经打开的会话可能仍用旧工作区，新开一轮或重启 Gateway 后再改文件，才会记到新路径。

一轮代理运行结束时记一次文件变化。会话结束时再记一次；没有新的文件或对话变化时不会多一次提交。