# Canonical secrets manifest - 1Password secret references only, SAFE to commit.
# Every var is a field of the ONE "Agent Email ENV" item in the project vault.

# This project's own Google OAuth client and read-only Gmail login (scripts/google-oauth.py)
GOOGLE_CLIENT_ID=op://Agent Email/Agent Email ENV/GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET=op://Agent Email/Agent Email ENV/GOOGLE_CLIENT_SECRET
GOOGLE_REFRESH_TOKEN=op://Agent Email/Agent Email ENV/GOOGLE_REFRESH_TOKEN

# Healthchecks.io ping URL, hit after every successful hourly check
HEALTHCHECK_URL=op://Agent Email/Agent Email ENV/HEALTHCHECK_URL
