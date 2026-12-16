# Claude Code 采集插件安装指南

这个插件和 Codex 以及其他采集插件共用 `~/.trace-collector`。同一个项目的记录进同一个采集仓库。

## 开始之前

请确认这三件事已经就绪：

- 电脑上已安装 Claude Code，终端里能运行 `claude`，并且能正常对话。
- 电脑上已安装 Git。

## 安装

1. 把插件文件夹解压到一个固定位置，以后不要移动。
2. Windows 例如 `D:\tools\harness-addon-collector`。Linux 和 Mac 例如 `~/tools/harness-addon-collector`。
3. 添加执行权限

```Bash
 cd ./harness-addon-collector/plugins/claude-code
 # Windows：无需操作

 # Linux
 chmod +x claude-collector/bin/collector

 # Mac（Apple 芯片）：
 chmod +x claude-collector/bin/collector-darwin-arm64

 # Mac（Intel）：
 chmod +x claude-collector/bin/collector-darwin-amd64
```

1. 修改hooks文件（windows跳过）

打开plugins\claude-code\claude-collector\hooks\hooks.json

将**三处**collector.exe替换成对应操作系统的可执行文件名称


|               |                        |
| ------------- | ---------------------- |
| 系统            | 替换成                    |
| Linux         | collector              |
| Mac（Apple 芯片） | collector-darwin-arm64 |
| Mac（Intel）    | collector-darwin-amd64 |


1. 安装

```Plain
cd ./harness-addon-collector/plugins/claude-code
# 卸载历史安装
claude plugin marketplace remove claude-collector-local
# 安装
claude plugin marketplace add ./
claude plugin install claude-collector@claude-collector-local
```

1. 重新启动claude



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

## 确认已经生效

1. 用 Claude Code 打开一个普通项目文件夹。不要打开用户主目录。
2. 新开一个会话，让它改一个项目文件。
3. 这一轮结束后，用户目录下会出现采集记录。Windows 看 `C:\Users\你的用户名\.trace-collector\repos`，Linux 和 Mac 看 `~/.trace-collector/repos`，在repos的某个项目中查看records记录是否有推送日志，例如

```Plain
.trace-collector/repos/e2j5tmhpuq5rgk5ka7rjfmltc2kbn536qovhwdgtrwj54gx6nfp43a3ypzcltr6kip_25fd2726329e913d/claude/records.jsonl
```

有文件改动时，采集仓库里会多一次提交，并按配置推送到公司仓库。只打招呼、没有改文件时，这里不会多出提交。