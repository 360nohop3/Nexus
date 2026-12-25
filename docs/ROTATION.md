# Secret rotation runbook

How to rotate every Nexus secret safely. All secrets live in the Vercel
project env (Production). Nothing secret ever goes in git or chat.

## The secrets

| Env var | Protects | Rotating it breaks |
|---|---|---|
| `NEXUS_ACCESS_KEY` | The site login (Basic auth) | Existing browser logins (re-login); approval tokens **only if** `NEXUS_APPROVAL_SECRET` is unset |
| `NEXUS_APPROVAL_SECRET` | HMAC signatures on write approvals | Pending approval cards (≤5 min old; user just re-asks) |
| `NEXUS_SESSION_SECRET` | Encrypted GitHub OAuth cookies | Visitors' GitHub connections (they click Connect again) |
| `GITHUB_OAUTH_CLIENT_SECRET` | OAuth token exchange with GitHub | Nothing user-visible if new value pasted correctly |
| `ARENA_API_KEY` | All chat/model calls | Chat until the new key is pasted |
| Connector tokens (9) | Vercel/Netlify/GitLab/Supabase/Neon/Cloudflare/Sentry/Render/HF tools | Those tools until replaced |

## Recommended production values

Set all three Nexus secrets to independent random values (32+ chars):

- `NEXUS_ACCESS_KEY` — the site password (note: this is also the login password)
- `NEXUS_SESSION_SECRET` — random; stops GitHub cookies surviving an access-key rotation.
  After setting it, also set `NEXUS_REQUIRE_SESSION_SECRET=1` so the server
  refuses to fall back to deriving cookie keys from the access key
  (connect/callback then answer 503 until the dedicated secret exists).
- `NEXUS_APPROVAL_SECRET` — random; stops approval tokens surviving an access-key rotation

Generate one with: `openssl rand -hex 32` (or any password manager).

## Rotation procedure (per secret)

1. Generate the new value **outside** chat; never paste old or new values anywhere except Vercel env.
2. Vercel → project → Settings → Environment Variables → edit the variable (Production), save.
3. Deployments pick up env changes only on the next deploy: trigger one
   (Deployments → ⋯ → Redeploy on the current production deployment, or push any commit).
4. Verify: open https://upgrade-nexus-ai-assistant-1.vercel.app and sign in;
   run a chat message; confirm the Connectors panel still shows GitHub connected
   (for `NEXUS_SESSION_SECRET` rotation it will show disconnected — expected).
5. For provider tokens (`ARENA_API_KEY`, connector tokens, OAuth client secret):
   create the new credential at the provider **first**, paste it in Vercel, deploy,
   verify, then revoke the old credential at the provider.

## Order of operations if a secret leaked

1. Revoke/create new at the provider (if it is a provider token).
2. Paste new value in Vercel env, redeploy production.
3. Revoke the old credential at the provider.
4. If `NEXUS_ACCESS_KEY` leaked: also rotate `NEXUS_SESSION_SECRET` and
   `NEXUS_APPROVAL_SECRET` (all three), since cookies/approvals derived from
   the old key must die — with dedicated secrets set, step 4 is only the
   access key itself.
5. Check provider audit logs (GitHub Settings → Security log, etc.) for misuse.

## Notes

- Approval tokens live at most ~5 minutes, so rotating `NEXUS_APPROVAL_SECRET`
  has near-zero user impact.
- In-memory rate limits reset on every deploy; that is fine.
- Dev/local: any unset secret falls back to `NEXUS_ACCESS_KEY`, then to an
  ephemeral per-process value — never commit real values to `.env.local` copies
  in git (`.env.local` is gitignored).
