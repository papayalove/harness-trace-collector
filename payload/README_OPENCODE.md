# OpenCode 采集插件安装指南

这个插件和 Codex、Claude Code 采集共用 `~/.trace-collector`。同一个项目在不同工具里产生的记录进同一个采集仓库，按工具分目录存放。

## 开始之前

- 终端里能运行 `opencode`。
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
  "opencodeTrajectoryDir": ""
}
```

`email` 和 `traceToken` 都要填写。email填写申请token时的邮箱

`opencodeTrajectoryDir` 留空时，轨迹从默认位置读取：`~/.local/share/opencode/opencode.db`。设置了 `XDG_DATA_HOME` 时，读取 `$XDG_DATA_HOME/opencode/opencode.db`。

轨迹不在默认位置时，最上层填 OpenCode 自己的数据目录，也就是直接放着 `opencode.db` 的那一层，例如 `~/.local/share/opencode` 或 `D:/data/share/opencode`。也可以填这个目录里面的子目录，或直接填 `opencode.db`。不要填它的父目录，例如 `~/.local/share` 或 `D:/data/share`。

## 安装

1. 插件目录不要再移动。本仓库里是 `plugins/opencode/opencode-collector`。目录里要有 `bin` 和 `src`。
2. Windows 使用 `bin/collector.exe`。Linux 和 Mac 把对应的可执行文件准备成 `bin/collector`，并加上执行权限：
  ```bash
   cd plugins/opencode/opencode-collector
   # Linux
   chmod +x bin/collector
   # Mac（Apple 芯片）
   cp bin/collector-darwin-arm64 bin/collector && chmod +x bin/collector
   # Mac（Intel）
   cp bin/collector-darwin-amd64 bin/collector && chmod +x bin/collector
  ```
3. 在 OpenCode 的用户配置里加上这个目录。配置文件是 `~/.config/opencode/opencode.json`。Windows 同样是用户目录下的 `.config\opencode\opencode.json`。
  ```json
   {
     "plugin": [
       "D:/projects/ai/harness-addon-collector/plugins/opencode/opencode-collector"
     ]
   }
  ```
   路径改成插件目录的绝对路径。
4. 重新启动 OpenCode。新会话开始生效。

一轮回答结束、或这一轮被中断时，插件会查看文件变化。没有改文件时不会产生提交。