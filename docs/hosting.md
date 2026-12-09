# Hosted setup

Hosted mode puts the Control Room on your own web address, so you can queue tasks, review proof and approve from your phone. Agents still build on your Mac, so keep it on and online.

Local mode is simpler. Start there if you only work at your Mac. See [SETUP.md](../SETUP.md).

## What you need

- Everything local mode needs (see [SETUP.md](../SETUP.md)).
- A [Vercel](https://vercel.com) account for the Control Room.
- A PostgreSQL database for tasks and proof. A [Neon](https://neon.com) free database works.
- A Google Cloud project for sign-in. Only the owner's Google account can open the Control Room and approve.

For personal use, this can cost nothing within the free tiers. Vercel's Hobby plan is for personal, non-commercial use. Check each provider's current limits.

## 1. Create the database

Create a PostgreSQL database and copy its connection string. Factory creates its tables on first use.

## 2. Create the Google sign-in client

In Google Cloud, create an OAuth client of type **Web application**.

- Authorized JavaScript origin: `https://YOUR-DOMAIN`
- Authorized redirect URI: `https://YOUR-DOMAIN/api/auth/callback`

`YOUR-DOMAIN` is the address you'll use for the Control Room, such as `factory.example.com` or your `*.vercel.app` domain.

## 3. Deploy the Control Room

Fork this repository and import it as a Vercel project. There's no build step.

Set these environment variables in Vercel. [.env.example](../.env.example) describes each one.

| Variable | Value |
| :-- | :-- |
| `FACTORY_TASK_BACKEND` | `postgres` |
| `FACTORY_DATABASE_URL` | The database connection string |
| `FACTORY_PROJECTS_JSON` | The `projects` object from your runner config (step 4) |
| `FACTORY_ORIGINS` | `https://YOUR-DOMAIN` |
| `FACTORY_TIME_ZONE` | Your time zone, such as `Europe/London` |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | From the Google OAuth client |
| `FACTORY_OWNER_EMAIL` | The Google account that may sign in and approve |
| `FACTORY_SESSION_SECRET` | A long random value: `openssl rand -base64 32` |
| `INGEST_TOKEN` | Another long random value. The Mac uses it in step 4. |

Deploy, then open `https://YOUR-DOMAIN` and sign in. The board stays empty until the runner connects.

## 4. Connect the Mac

From a clone of this repository on the Mac:

1. Create `~/.software-factory/config.json` from [runner/config.example.json](../runner/config.example.json). Use the same `projects` as `FACTORY_PROJECTS_JSON`.
2. Create `~/.software-factory/cloud.json`:

   ```json
   {"endpoint": "https://YOUR-DOMAIN/api/snapshot", "taskBackend": "postgres"}
   ```

3. Store the ingest token in the Keychain. The command asks for the value:

   ```sh
   security add-generic-password -a "$USER" -s software-factory-ingest -w
   ```

4. Turn on T3 workflows in `~/.software-factory/t3/userdata/settings.json`:

   ```json
   {"workflowsEnabled": true}
   ```

5. Install the services:

   ```sh
   python3 runner/install.py --t3
   ```

## 5. Check it from your phone

Turn off Wi-Fi on your phone and open `https://YOUR-DOMAIN`. Sign in, add a small task, wait for **Needs you**, review the proof and approve. Add the page to your home screen to use it like an app.

To release later changes automatically, see the [release runbook](../.github/release.md). Hosted details are in [How it works](architecture.md#hosted-control-room).
