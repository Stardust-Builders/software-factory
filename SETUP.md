# Setup guide for agents

Instructions for coding agents that set up, operate, or change Software Factory for a user. Humans should start with the [README](README.md). To change the code itself, follow [AGENTS.md](AGENTS.md).

## Ground rules

- Factory supports macOS and GitHub only. Stop and tell the user if either is missing.
- Never merge, approve, or push to the user's default branch yourself. Approval belongs to the user in the control room.
- Never print, copy, or commit `~/.software-factory/local/local-token` or any credential.
- Ask before you run a command that signs the user in (`gh auth login`, Codex or Claude Code login). Those are interactive and belong to the user.
- New installs keep tasks in local SQLite on the Mac.
- The local Control Room opens only on the Mac. If the user wants to use Factory from a phone, follow [docs/hosting.md](docs/hosting.md) instead.

## Set up

1. **Check prerequisites.** Run each of these and fix what's missing:

   ```sh
   sw_vers                      # macOS
   python3 --version            # 3.9 or newer
   node --version               # 22.13 or newer
   node -e 'require("node:sqlite")'
   git --version
   gh auth status               # must be signed in
   t3 --version                 # tested with v0.1.13
   which codex claude           # at least one, signed in
   ```

   Factory runs each agent session inside [T3 Code](https://github.com/pingdotgg/t3code), which runs as a background service. If `t3` is missing, install it with `npm install -g t3`. You don't need the T3 Code desktop app.

   If `gh` is signed in, also run `gh auth setup-git`. Make sure `git config --global user.name` and `user.email` are set.

2. **Check the target repo.** Ask the user for `OWNER/REPO` if they didn't give one. Then confirm:

   ```sh
   gh repo view OWNER/REPO --json viewerPermission,squashMergeAllowed,defaultBranchRef
   ```

   It needs `WRITE`, `MAINTAIN`, or `ADMIN` permission, `squashMergeAllowed: true`, and a default branch. Find the name of the CI job that runs on pull requests (look in `.github/workflows/`). The default is `test`.

3. **Install.** From a clone of this repository:

   ```sh
   python3 runner/install.py --repo OWNER/REPO                         # CI job named "test"
   python3 runner/install.py --repo OWNER/REPO --required-check "ci"   # any other name, repeatable
   ```

   The installer validates everything again, starts three background services, and opens the control room at `http://127.0.0.1:4180`.

4. **Hand off to the user.** Tell them to add a small first task, wait for **Needs you**, review the proof, and approve.

## Operate

| Task | Command or path |
| :-- | :-- |
| Open the control room | `python3 runner/install.py --open` |
| Apply config changes or an update | `git pull && python3 runner/install.py --local` |
| Add a repo or change models | Edit `~/.software-factory/local/config.json`, then `--local` |
| Back up | `python3 runner/export.py ./factory-backup.sqlite` |
| Logs | `~/.software-factory/local/{runner,dashboard,t3}.{log,err}` |
| Task database | `~/.software-factory/local/factory.sqlite` |

Config format: [`runner/config.example.json`](runner/config.example.json). Each entry in `projects` maps a name to `repo`, `branch`, a local `check` command, and `requiredChecks` (GitHub job names). `providers` picks the default model for `codex` and `claudeAgent`. Per-project and routing options are documented in [docs/architecture.md](docs/architecture.md).

Services are per-user LaunchAgents:

```sh
launchctl print gui/$(id -u)/local.software-factory.local-runner      # or -dashboard, -t3
launchctl kickstart -k gui/$(id -u)/local.software-factory.local-runner
```

## Troubleshoot

| Symptom | Check |
| :-- | :-- |
| Installer prints `Factory setup: ...` | The message names the missing prerequisite. Fix it and rerun. |
| "The local dashboard did not start" | `~/.software-factory/local/dashboard.err` |
| A task stays in **Queued** | `runner.err`, then confirm the agent CLI is still signed in |
| A task stays in **Merging** | The required check names in config must match the GitHub job names exactly |
| Workflows disabled error | Set `"workflowsEnabled": true` in `~/.software-factory/local/t3/userdata/settings.json` |

## Uninstall

```sh
for s in runner dashboard t3; do
  launchctl bootout gui/$(id -u)/local.software-factory.local-$s
  rm ~/Library/LaunchAgents/local.software-factory.local-$s.plist
done
```

This stops Factory and leaves its data. Back up first, then ask the user before you delete `~/.software-factory/local`.

## Change this repository

Follow [AGENTS.md](AGENTS.md).
