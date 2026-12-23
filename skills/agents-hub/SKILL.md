---
name: agents-hub
description: >-
  Orchestrate multiple coding agents alongside the Agents Hub sidebar and Herdr.
  Use when orchestrating several agents, spawning Herdr agents (`hc run`),
  delegating tasks to Claude or Gemini/Antigravity agents, or when the user
  mentions the Agents Hub sidebar or `/agents-hub`.
---

# Agents Hub Orchestration

Coordinate Herdr agents (`hc`) and Claude subagents (`Agent` tool) with the Agents Hub sidebar.

- Use the `herdr` skill for full `hc` and `herdr-app` commands; if that skill is missing, run `hc --skill` to read it.
- Works with or without the Agents Hub mod loaded: when loaded, the mod adopts `hc run` agents from your Bash calls, appends `[agents-hub]` notes on state changes, auto-wakes you while idle, and tracks Claude subagents automatically.

## 1. Check Quota & Choose Models

- Check the **QUOTA** viewer at the bottom of the Agents Hub sidebar (Claude 5-hour/weekly limits and optional Antigravity quota, or `agy usage --json`) before launching many agents.
- Prefer cheaper or faster models (e.g., `claude --model haiku` or `sonnet`, or Gemini via `agy` when Claude quota is tight) for read-only exploration, reviews, and small tasks.
### When to use which

- **`hc run`**: independent pieces of work with little or no back-and-forth: one-round fan-out, cross-provider delegation (Gemini/Antigravity, other models), spreading load across quotas, or persistent interactive sessions the user may want to open.
- **Claude's `Agent` tool**: multi-round collaborative workflows where agents hand work back and forth (e.g. coder → reviewer → tester loops), or work that benefits from your conversation context. Every `hc` handoff routes through you (brief file → wake → read report) and each worker cold-starts and re-explores the repo, so the cost compounds with every round.
- **Shared repo**: when several `hc` agents may edit the same repo, give each its own git worktree (`git worktree add ../<repo>-<name> -b <branch>`) and pass it with `--cwd`.

## 2. Spawn & Brief Herdr Agents

Spawn Herdr agents with `hc run --bg --name <short-name> ...` **directly from a Bash call in this session** so the sidebar adopts them:

```bash
# Write the brief to a file first, then spawn interactively with --bg
hc run --bg --name auth-fix --cwd /path/to/repo claude \
  "Read /tmp/brief-auth-fix.md and follow it. Write full findings to /tmp/report-auth-fix.md."

# Gemini/Antigravity: the prompt needs -i. As a plain argument, agy exits at once with code 2.
hc run --bg --name api-review --cwd /path/to/repo agy --model <model> \
  -i "Read /tmp/brief-api-review.md and follow it. Write full findings to /tmp/report-api-review.md."
```

- **Short, distinct `--name`**: card titles come from `--name` (e.g., `auth-fix`, `api-review`).
- **One agent per independent piece of work**: assign clear, non-overlapping scope. If they edit the same repo, use one worktree each (see section 1).
- **Brief via file, report via file**: keep the launch prompt short and have the agent write detailed results to a report file.
- **Always run interactively with `--bg`**: never use one-shot print flags (`claude -p`, `agy -p`, `pi -p`). For Codex, pass `codex --no-daemon`.
- **Confirm each launch once, before you say an agent is working**: `"state":"live"` from `hc run` only means the process started. A few seconds after launching, check all of them in one call:
  ```bash
  sleep 5; for n in auth-fix api-review; do echo "== $n"; hc get "$n" --json; hc read "$n" | tail -15; done
  ```
  - `state` is `live` and the screen shows it working on the prompt: started.
  - `state` is `finished`: the launch failed. See "If an agent exits" below.
  - Blocked on a trust, permission or sign-in prompt: tell the user (section 4).
  - Live but the prompt never arrived (`first_message.sent` is `false`, or an empty input box): read the screen again before re-sending with `hc send`.

### If an agent exits

- Read the error with `hc read <name>`, remove the dead terminal with `end_agent` (or `hc rm <name>`), fix the cause and relaunch **once**.
- If it fails again, or the cause isn't yours to fix (sign-in, quota, missing CLI), stop and tell the user what the error says.
- If you already told the user it was working, correct that.

## 3. Wait Without Polling

- **Don't poll** (`sleep`, repeated `hc read`, or `hc ls` loops) after the one launch check. End your turn while waiting for agents.
- Rely on the mod's `[agents-hub]` notes and **auto-wake** (on by default), which wakes you when an agent finishes its turn, hits an error, or exits on its own with a failure while you are idle. Agents ended on purpose don't wake you.
- If the mod's hooks aren't active, wait with `hc wait <name>` (or `hc wait --children any` inside Herdr).
- Read results once notified:
  ```bash
  hc read <address-or-name> --lines 50
  ```
- Read the agent's report file and verify edited files or test results yourself before telling the user something is done.

## 4. Never Bypass Blocked Agents

- **Never** answer a blocked agent's permission, trust, or auth prompt for the user.
- **Never** pass `--force` to `hc send` or send `hc keys` to clear a prompt.
- Tell the user the agent needs them and point them to its card in Agents Hub (they can answer numbered choices or reply in **Live**, or open the terminal).

## 5. Clean Up Accepted Agents

Finish agents once you have verified and accepted their work:

- **Preferred**: call `end_agent` (`mcp__agents-hub__end_agent`) with `name` (one agent) or `names` (several, in one call) set to agent names or addresses. Each is judged independently and the result lists what was ended and what was refused. It ends idle, done, or exited (also crashed) agents belonging to this session and refuses working, blocked, or foreign agents.
- If an agent used its own worktree, remove it after accepting the work: `git worktree remove ../<repo>-<name>` (and delete the branch if merged).
- **Manual fallback**: `hc kill <name> && hc rm <name>` (only after confirming the agent is idle/done/exited).
- **Never** end, kill, or remove another session's agents or the user's own terminals.

## 6. Show Agents to the User

When the user asks to see, watch, or interact with an agent:
- Point them to its card in the **Agents Hub** sidebar: **Live** (or **Answer** when blocked) to watch output and reply, or **Open in Herdr ↗** to focus its terminal.
- If the sidebar isn't open, tell them to run `/agents-hub` or click the open button in the band above the prompt.
