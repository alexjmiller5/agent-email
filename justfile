default:
    @just --list

dev:
    bunx wrangler d1 migrations apply agent-email --local
    op run --env-file=.env.tpl -- bunx wrangler dev

test:
    bun run test
    python3 client/test_agent_email.py

check:
    bun run lint
    nix flake check

fmt:
    bun run format

build:
    nix build

logs:
    bunx wrangler tail

sync-secrets:
    ./scripts/sync-secrets.sh

# CI deploys on every push to main; this is the fallback.
deploy: test
    bunx wrangler deploy

# --- project-specific ---

# Apply schema changes with operator access, before pushing code that needs them.
migrate:
    wrangler d1 migrations apply agent-email --remote
