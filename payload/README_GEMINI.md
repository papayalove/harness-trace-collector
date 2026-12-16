# Gemini CLI 采集插件安装指南

这个插件和 Codex、Claude Code 采集共用 `~/.trace-collector`。同一个项目在不同工具里产生的记录进同一个采集仓库，按工具分目录存放。

## 开始之前

- 终端里能运行 `gemini`。
- 电脑上已安装 Git。
- 还没有采集配置时，把仓库根目录的 `config.example.json` 复制为用户目录下的 `.trace-collector/config.json`，填好 `email` 和 `traceToken`。已经给 Codex 或 Claude Code 配过的，不用再写一份。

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

1. 插件目录不要再移动。本仓库里是 `plugins/gemini/gemini-collector`。
2. 钩子按系统选择可执行文件。Linux 和 Mac 给对应文件加上可执行权限：
  ```bash
   cd plugins/gemini/gemini-collector
   # Linux
   chmod +x bin/collector
   # Mac（Apple 芯片）
   chmod +x bin/collector-darwin-arm64
   # Mac（Intel）
   chmod +x bin/collector-darwin-amd64
  ```
3. 在终端执行，不要在 Gemini CLI 会话里执行：
  ```bat
  # 卸载历史安装（如有）
  gemini extensions uninstall gemini-collector
  # 安装
  gemini extensions install D:\projects\ai\harness-addon-collector\plugins\gemini\gemini-collector --consent
  ```
   把路径换成插件目录的实际位置。Gemini CLI 会把这个目录复制到自己的扩展目录。插件更新后执行 `gemini extensions update gemini-collector`。
4. 重新启动 Gemini CLI。扩展从新会话开始生效。

一轮回答结束时，`AfterAgent` 会记一次文件变化。会话退出时再记一次；没有新的文件或对话变化时不会多一次提交。