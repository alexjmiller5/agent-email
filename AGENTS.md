# Agent Email

Cloudflare Worker + D1 (`src/`, `migrations/`) and a Python client and worker (`client/agent-email`, stdlib only). JavaScript for the Worker because of the host; Python for the client to match Agent Wake (runner-up: Go).

- `src/gmail.js` Gmail API, sender checks. `src/sync.js` which new mail matches. `src/store.js` all SQL. `src/auth.js` Google push tokens and client tokens. `src/index.js` routes.
- The client owns tasks and delivery: reads Soma, calls `agent-wake deliver`, and sets `dispatch = Requested` when no conversation can be resumed. The service never sees task content.

## Rules

- No registration, no reading: keep the early return in `consider()`.
- Matches are unique per task and message, and the Gmail position moves only after mail is processed. Reprocessing must stay safe.
- Email text is untrusted. Never pass it in a delivered message, a command line or SQL. The description check runs with no tools and no settings.
- A failed description check is retried, never treated as "no match".
- Registration ownership is the task. The recipient is the newest resume line in `agent_sessions`.
- Paused tasks hold their mail. A closed task ends its registrations.

## Resources owned

Worker, D1 database and Pub/Sub live under this project only: Worker and D1 `agent-email`; Google Cloud project `agent-email-aj5` (topic `gmail`, subscription `gmail-push`, service account `agent-email-push`, its own OAuth client, `gmail.readonly`). 1Password vault `Agent Email`. The CI token can edit only this Worker, so D1 migrations run with operator access: `just migrate` before pushing code that needs them.

Healthchecks.io check `agent-email` (`8138855e-5412-4c98-963a-ee331375743e`): pinged after each successful hourly Gmail check at minute 17 UTC, two hours of grace, alerts by email.

Runtime dependencies through their own interfaces: Soma CLI, Agent Wake CLI, Claude CLI.

## Work here

`just test`, `just check`. Push to main deploys. The Mac worker ships through the flake input in the machine's Nix config.
