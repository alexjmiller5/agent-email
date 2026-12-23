# Agent Email

Email that a coding agent is waiting for goes to that agent. The agent registers what it expects on its task. When a matching email arrives, Agent Email messages the agent's conversation, reopening it if it was closed. Email that no registration covers is left alone.

```sh
agent-email register TASK_ID --about 'Reply about the records request sent on December 20' \
  --search 'from:records.example.com' --search 'thread:1a2b3c4d5e6f7a8b' --until 2027-01-31
agent-email inbox TASK_ID
agent-email done TASK_ID 12
```

`--about` is required and catches a reply from an unexpected sender. Each `--search` uses Gmail search syntax and must name a sender or a thread. A registration can hold several searches and a date range, and ends when its task closes.

## How it works

```mermaid
flowchart LR
  Gmail -->|push| Google[Google Pub/Sub] -->|push| Service[Cloudflare Worker]
  Agent -->|registers on its task| Service
  Service -->|matches and description checks| Worker[Worker on the Mac]
  Worker -->|existing conversation| Wake[Agent Wake]
  Worker -->|none to resume| Dispatch[Agent Dispatch]
```

- Gmail pushes a notice for each new email, so nothing polls the inbox. An hourly job renews the Gmail watch and picks up anything a notice missed.
- The service runs each registration's searches. If none match, a small Claude model with no tools compares the sender, subject and preview with the descriptions. That check runs on the Mac with its Claude login.
- Mail that fails Gmail's sender checks never matches.
- Several emails for one task reach the same conversation as one message while it is busy.

It needs [Soma](https://github.com/alexjmiller5/soma) for tasks and [Agent Wake](https://github.com/alexjmiller5/agent-wake) for delivery. [Agent Dispatch](https://github.com/alexjmiller5/agent-dispatch) starts a new agent when there is no conversation to resume.

## Install

Import `homeManagerModules.default` and set:

```nix
services.agent-email = {
  enable = true;
  url = "https://agent-email.example.workers.dev";
  tokenCommand = [ "security" "find-generic-password" "-s" "agent-email" "-w" ];
  worker.enable = true; # on the one Mac that runs the agents
};
```

Get a token for each machine from whoever runs the service.

## Run the service

1. Create a Google Cloud project with the Gmail and Pub/Sub APIs on. Create a Pub/Sub topic and let `gmail-api-push@system.gserviceaccount.com` publish to it.
2. Create a service account for pushes, then a push subscription to `https://<worker>/gmail/push` that signs with that account and uses the same address as its audience.
3. Set up Google sign-in for the project, publish it to production (a login from an app in testing expires after 7 days) and create a **Desktop** client. Run `scripts/google-oauth.py client.json` and approve read-only Gmail access.
4. Put your names in `wrangler.jsonc`, create the D1 database, then run `just migrate`.
5. Put the values in `.env.tpl` in your secret store and deploy.
6. Mint a token for each machine with `scripts/client-token.py NAME`.

If `agent-email status` shows `invalid_grant`, repeat the Google approval in step 3 and deploy the new login.
