# Pi 采集插件安装指南

装好之后，你在 Pi 里改项目文件，插件会把当时的文件和这段对话记到一个单独的采集仓库。你自己项目里的 Git 记录不会被改动。

只聊天、没有改文件时，不会产生提交。

这个插件和 Codex、Claude Code 采集共用 `~/.trace-collector`。同一个项目在不同工具里产生的记录进同一个采集仓库，按工具分目录存放。多个窗口、多个 agent 进同一个采集进程，事件在这个进程里排队。

## 开始之前

- 终端里能运行 `pi`。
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
  "repoWarnRatio": 0.9
}
```

`email` 和 `traceToken` 都要填写。email填写申请token时的邮箱

## 安装

在 Pi 的 `settings.json` 里把本目录加进 `extensions`。文件已经有其他配置时，只加入这个字段，保留原有内容。

- Windows：`C:\Users\你的用户名\.pi\agent\settings.json`
- Linux 和 Mac：`~/.pi/agent/settings.json`
- 设置了 `PI_CODING_AGENT_DIR` 时，改那个目录下的 `settings.json`

`extensions` 写插件目录。插件按操作系统调用目录里对应的采集程序：


| 系统            | 可执行文件                        |
| ------------- | ---------------------------- |
| Windows       | `bin/collector.exe`          |
| Linux         | `bin/collector`              |
| Mac（Apple 芯片） | `bin/collector-darwin-arm64` |
| Mac（Intel）    | `bin/collector-darwin-amd64` |


Linux 和 Mac 给上表里的那个文件加上执行权限，windows无需操作，例如：

```bash
chmod +x plugins/pi/pi-collector/bin/collector-darwin-arm64
```

Windows 的 `settings.json`：

```json
{
  "extensions": [
    "D:/projects/ai/harness-addon-collector/plugins/pi/pi-collector"
  ]
}
```

路径换成这台电脑上 `plugins/pi/pi-collector` 的实际位置。改完后重新启动 Pi，或在 Pi 里执行 `/reload`。

一轮回答完全结束时记一次文件变化。退出、新开会话或切换会话时再记一次；没有新的文件或对话变化时不会多一次提交。