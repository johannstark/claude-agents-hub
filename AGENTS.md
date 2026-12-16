# AGENTS.md

Notes for coding agents working on this repo (the `agents-hub` Claude Code plugin).

## Git

The maintainer is the only one who stages, commits, pushes, tags or creates releases. Agents edit files and
leave every change unstaged. Read-only git (`status`, `diff`, `log`, `show`) is fine. When work is ready, list
the changed files and suggest the exact commands for the maintainer to run.

## Tests

Run the whole suite from the repo root before handing work back:

```
claude plugin test .
```

There is no `package.json` or typecheck step. Tests live next to the code in `hooks/*.test.tsx`.

## Releasing a new version

Versions follow semver: a bug fix bumps the patch (0.3.0 → 0.3.1), a new feature or behavior change bumps the
minor (0.3.0 → 0.4.0). `claude plugin update` only picks up a change when the version number changes, so every
change meant for users needs a bump.

An agent prepares steps 1–3; the maintainer runs steps 4–5.

1. **Bump the version** in `.claude-plugin/plugin.json`.
2. **Update the README link** near the top: `What's new in vX.Y.Z` and its URL
   `https://github.com/johannstark/claude-agents-hub/releases/tag/vX.Y.Z` must name the new version.
3. **Write the release notes** to a file outside the repo (for example the session's scratchpad), using this shape:
   - one heading `## What's new in X.Y.Z` with a bullet per user-facing change: bold summary, then one or two
     plain sentences on what changed for the user. Leave out internal refactors and test-only changes.
   - credit for outside reports or contributions (`Thanks to @user for #N`), only for real GitHub logins.
   - an `## Update` section with the update commands from the README.
4. **Commit and push** (maintainer):
   ```
   git add .claude-plugin/plugin.json README.md <other changed files>
   git commit -m "Release X.Y.Z: <short summary>"
   git push
   ```
5. **Create the release** (maintainer). This also creates the `vX.Y.Z` tag on GitHub at the tip of `main`, so push
   first:
   ```
   gh release create vX.Y.Z --title "vX.Y.Z" --target main --notes-file <path-to-notes>
   ```

After the release, check that the tag points at the release commit and carries the new version:

```
git fetch --tags
git show vX.Y.Z:.claude-plugin/plugin.json | grep version
```

Then link the release from any issue it resolves.
