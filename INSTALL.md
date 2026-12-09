# Install

This fork runs in Claude Code (CLI, desktop app or web). Its lifecycle hooks are small Node.js scripts, so `node` needs to be on your PATH. If it isn't, the skills still work, but every hook call shows a harmless `node: command not found` error.

## Claude Code

```
/plugin marketplace add capybaraonadventure/alex-ponytail
```
```
/plugin install alex-ponytail@alex-ponytail
```
(You have to send two separate prompts for the install to work)

Same steps in the Claude Code Desktop app's Code tab: type the two `/plugin` commands above into the prompt box, or click the **+** button next to it, choose **Plugins** → **Add plugin** to browse your configured marketplaces, and manage marketplaces from **Customize** in the sidebar.

## Update

`/plugin marketplace update alex-ponytail`, then `/reload-plugins`. To update automatically, open `/plugin`, go to Marketplaces, pick alex-ponytail and enable auto-update.

## Settings

New chats start with ponytail on. To start them off instead, set the `PONYTAIL_DEFAULT_MODE` env var to `off`, or put `{ "defaultMode": "off" }` in `~/.config/ponytail/config.json` (`%APPDATA%\ponytail\config.json` on Windows). The env var wins over the file. Turn it on in a chat with `/ponytail`.

With [alex-plugins-home](https://github.com/capybaraonadventure/alex-plugins-home) installed and enabled, a fresh chat starts off unless you set a default yourself: the ring asks you before the first coding reply, and its yes loads ponytail (subagents included). `/ponytail` works as always.

Each chat (session) keeps its own on/off: a switch, "stop ponytail" or the ring's yes in one chat leaves your other chats as they are, also in the same project.

While on, the ruleset is also injected into every subagent spawned via the Agent tool.

## Uninstall

```
/plugin remove alex-ponytail
```

That removes the plugin's own files. Ponytail also keeps a little state outside the plugin folder: one on/off record per chat in `~/.claude/ponytail-sessions/`, the fallbacks `~/.claude/ponytail-modes/` and `~/.claude/.ponytail-active`, and, if you made one, `~/.config/ponytail/config.json` (`%APPDATA%\ponytail\config.json` on Windows). To remove those too, run the uninstall script from a fresh checkout, before or after the command above:

```bash
git clone --depth 1 https://github.com/capybaraonadventure/alex-ponytail ponytail-uninstall
node ponytail-uninstall/scripts/uninstall.js
```

Then delete the `ponytail-uninstall` folder.
