# Software Factory

## Commands

- `npm ci && npm test`: Node tests. One file: `node --test lib/tasks.test.mjs`
- `python3 -m unittest discover -s runner`: runner tests. One file: `python3 -m unittest discover -s runner -p test_triage.py`

Run both before you finish. CI runs both. Neither needs network access, T3, or an agent CLI.

## Gotchas

- Tasks live in local SQLite (`FACTORY_LOCAL=1`) or hosted PostgreSQL (`FACTORY_TASK_BACKEND=postgres`). Linear was removed in December 2026, so don't reintroduce it. A hosted runner stops with an error unless its backend is `postgres`. Status names such as `Needs Input` and `In Review` (approved and waiting for CI) are the Factory's own. Migrated tasks keep IDs like `SPA-11`.
- The installed runner and local Control Room run from a copy under `~/.software-factory/`, not from this repo. A change reaches the Mac only after `python3 runner/install.py --t3` (hosted) or `--local`. The installer copies over the old files and never deletes removed ones. Say so in the PR.
- The operator's project registry is `~/.software-factory/config.json`, outside the repo. `runner/config.example.json` is the template.
- Don't read or change `~/.software-factory/` unless asked. It holds live task state and credentials.
- The front end has no build step. Keep code compact and dependency-light, like the surrounding files.
- The Control Room is mobile first. For a UI change, include screenshots at desktop and phone width.
- The README demo (`docs/assets/demo.*` and screenshots) is recorded from the real UI with mock data. After a visible UI change, re-record it: `cd docs/demo && npm install && npm run record`.
- Installing Factory for a user is covered in [SETUP.md](SETUP.md).
- Write code, comments, docs, and UI text in English.

## Merge safety

Don't weaken these. Call out any change that touches them in the PR.

- Merge only the commit the operator approved, after required CI passes, while it's still the open PR head.
- Only the authenticated operator approves, and a new review round needs a fresh approval.
- Save a command's receipt with the task before acknowledging delivery.
- Keep proof and task content private.
- Leave commits, pushes, and merges to the runner.
