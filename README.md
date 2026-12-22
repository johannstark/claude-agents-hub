# agents-hub

A Claude Code sidebar, **Agents Hub**, to keep track of the agents your session starts without leaving the chat.

**[What's new in v0.4.1](https://github.com/johannstark/claude-agents-hub/releases/tag/v0.4.1)** · [All releases](https://github.com/johannstark/claude-agents-hub/releases)

![The Agents Hub sidebar with three working agents, one in Live view, the quota viewer, and the progress band above the prompt](docs/screenshot.png)

- **Subagent management with [Herdr](https://herdr.dev) or Claude Desktop**: track Herdr's Claude Code and Gemini agents alongside Claude's own subagents in Claude Code and the desktop app's Code tab.
- **Live view of spawned agents**: watch live output, tool calls, and Herdr terminals right in the sidebar.
- **Quota viewer for Claude and Antigravity**: view your Claude limits and optional Antigravity quota pinned at the bottom.
- **Built-in `agents-hub` skill**: installed with the plugin to guide Claude on spawning named Herdr agents, relying on sidebar notes and auto-wake instead of polling, and cleaning up finished agents.

Open it with `/agents-hub`.

![Two agents waiting for folder trust, with answer buttons on their cards and an amber band](docs/screenshot-needs-you.png)

![All four agents done: idle and finished cards in the sidebar and a green "4 of 4 done" band](docs/screenshot-done.png)

## When it fits

- **Good fit**: independent parallel workers, cross-provider or quota arbitrage (Claude plus Gemini/Antigravity), and seeing all your agents in one place across Claude Code CLI and Desktop.
- **Not the best fit**: multi-round agent-to-agent collaboration (coder → reviewer → tester loops). `hc run` routes every handoff through the lead session, so native Claude subagents (the `Agent` tool) suit those better; the hub tracks them too.

## Requirements

- **Required**: Claude Code with mod support.
- **Optional**: Herdr (`hc`/`herdr-app`), for Herdr agents.
- **Optional**: Antigravity (`agy` 1.5.22+), for the Antigravity quota.

## Install

Install it at the **user scope** so it loads in every session: terminal sessions and the Claude desktop app's
Code tab alike. From a shell:

```sh
claude plugin install agents-hub --marketplace johannstark/claude-agents-hub --scope user
```

Or at the prompt of a terminal Claude Code session:

```sh
/plugin install agents-hub --marketplace johannstark/claude-agents-hub
```

and pick the **user** scope when asked. In the Claude desktop app: click **+** next to the prompt box, then
**Plugins**, **Add marketplace** with `johannstark/claude-agents-hub`, then **Add plugin**.

New sessions load it; open the sidebar with `/agents-hub`.

From a local clone instead of GitHub:

```sh
claude plugin marketplace add /path/to/claude-agents-hub
claude plugin install agents-hub@claude-agents-hub --scope user
```

## Update

```
claude plugin marketplace update claude-agents-hub
claude plugin update agents-hub@claude-agents-hub
```

Then restart Claude Code, or start a new session in the desktop app: sessions already open keep the version they
started with. Installed from a local clone? `git pull` in the clone and start a new session.

## Privacy

agents-hub reads only local state: Herdr's event stream, the session's own rate-limit figures and
`agy usage --json`. It sends nothing anywhere, and never reads or stores credentials.

***

Made in Colombia 🇨🇴 with Love ❤️ - MIT License
