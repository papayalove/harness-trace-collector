# trace-collector

从 npm 把六个采集插件装到本机。包里带钩子和四套 `collector`。全局安装时，脚本只给本机已经有命令的 agent 注册。

```bash
npm install -g trace-collector
```

在这个源码仓库里开发时，先把用户可见文件收进 `payload/`：

```bash
cd npm/trace-collector
npm run prepare
node scripts/install.js
```

`npm install -g .` 也会先执行 `prepare`。普通的本地 `npm install` 只装依赖，不改各 agent 的配置。

注册结果：

- Codex：`codex plugin marketplace add` 这个包的 `payload`，再安装 `codex-collector`
- Claude Code：对 `payload/plugins/claude-code` 执行 marketplace 安装。Linux 和 Mac 会把钩子里的 `collector.exe` 换成当前系统的可执行文件
- Gemini：`gemini extensions install`
- OpenCode：把插件绝对路径写入 `opencode.json` 的 `plugin`
- Pi：把插件绝对路径写入 `settings.json` 的 `extensions`
- OpenClaw：`openclaw plugins install --link`，并在 `openclaw.json` 里打开对话访问

没有安装的 agent 会跳过。已经有的 `~/.trace-collector/config.json` 不会覆盖。文件不存在时，用 `config.example.json` 复制一份。邮箱和 `traceToken` 仍要自己填。安装脚本不会改环境变量。

装完后完全退出对应的 agent 再打开。Codex 重新打开后，在终端选择 Trust all and continue。Claude Code 安装后会自动信任钩子。
