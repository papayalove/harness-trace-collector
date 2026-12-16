# trace-collector

从 GitHub 把轨迹数据采集插件装到本机。包里带钩子和四套 `collector`。全局安装时，脚本只给本机已经有命令的 agent 注册。

```bash
npm install -g github:papayalove/harness-trace-collector --allow-scripts=github:papayalove/harness-trace-collector
```

仓库地址：https://github.com/papayalove/harness-trace-collector

`npm install` 只把包装到本机。装完后在终端执行：

```bash
trace-collector-install
```

安装脚本会询问要注册哪些 Agent，并填写账号。没有安装对应命令的 Agent 会跳过。已经有的 `~/.trace-collector/config.json` 不会整份覆盖。文件不存在时，用 `config.example.json` 复制一份。安装脚本不会改环境变量。

在这个仓库里本地开发时：

```bash
npm run prepare
node scripts/install.js
```

普通的本地 `npm install` 只装依赖，不改各 agent 的配置。

注册结果：

- Codex：`codex plugin marketplace add` 这个包的 `payload`，再安装 `codex-collector`
- Claude Code：对 `payload/plugins/claude-code` 执行 marketplace 安装。Linux 和 Mac 会把钩子里的 `collector.exe` 换成当前系统的可执行文件
- Gemini：`gemini extensions install`
- OpenCode：把插件绝对路径写入 `opencode.json` 的 `plugin`
- Pi：把插件绝对路径写入 `settings.json` 的 `extensions`
- OpenClaw：`openclaw plugins install --link`，并在 `openclaw.json` 里打开对话访问

装完后完全退出对应的 agent 再打开。Codex 重新打开后，在终端选择 Trust all and continue。Claude Code 安装后会自动信任钩子。
