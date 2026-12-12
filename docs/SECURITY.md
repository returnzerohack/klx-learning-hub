# Security

This page explains how KLX Learning Hub protects sign-in, sessions and data, and how to run it safely on a server.

## Sign-in and sessions

**Passwords**
- Passwords are hashed with scrypt, each with its own salt. They are never stored or logged in plain text.
- A password needs at least 12 characters, must not be the same few characters repeated, must not contain the person's name or email, and must not be a common password.
- After 5 wrong attempts the account is locked for 15 minutes.
- A wrong email and a wrong password give the same message and take the same time, so the sign-in page can't be used to find out which emails have accounts.

**Getting a first password**
- A Training administrator opens **Access and approvers → Sign-in accounts** and creates a one-time setup link for the person (valid 48 hours).
- For the very first administrator, run this on the server:
  ```bash
  docker compose exec backend python -m app.cli setup-link someone@company.com
  ```
- Setting a password signs the account out of every other session.

**Roles**
- Roles are never chosen freely. They are worked out at sign-in from the HR data and the approver lists:
  - everyone is an Employee;
  - Manager requires active direct reports;
  - Training or Finance requires being a configured approver.
- People with several roles pick one at sign-in, and can switch from the account menu.
- Each session holds exactly one role.
- The role is checked again on every request. Someone who leaves, loses their reports or loses approver rights loses access straight away.

**Sessions**
- A session is a random 256-bit token. The database keeps only its SHA-256, so a database leak gives no usable sessions.
- Sessions end after 2 hours without activity and after 12 hours in any case. "Keep me signed in" extends this to 7 days.
- **Account and security** lists every device where you are signed in and can end any of them. Signing out ends the session on the server, not only in the browser.

**How the token reaches the server**
- The web app keeps the token in an httpOnly, SameSite=Lax cookie (Secure in production), so page scripts can't read it.
- The browser keeps only the person's display profile. Signing out also removes the assistant chat history stored in that browser.
- The Chrome extension and scripts ask for `client: "api"` and receive a bearer token instead.

**Protection against forged requests (CSRF)**
- Requests that change data with the cookie must also carry an `X-KLX-CSRF: 1` header.
- Another website can't add that header without a CORS preflight, and CORS only allows the hub's own origins.

## API protections

- **Rate limits.** Sign-in is limited per IP address and per account, and the assistant per user. When the limit is hit, the API answers 429 with Retry-After.
- **Uploads.**
  - Files are capped at 10 MB, and requests above that size are refused before they are read.
  - Only CSV and Excel files are accepted.
  - Excel files are checked for zip bombs before they are opened, and XML entity attacks are blocked by defusedxml.
- **Security headers.**
  - Both the API and the web app send: X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy and Permissions-Policy.
  - The web app also sends a Content-Security-Policy, plus HSTS in production.
  - API responses are never cached (`Cache-Control: no-store`).
- **No public data.** Every data endpoint needs a session, including meta, lookups and AI status.
- **Audit log.** Sign-ins, failed sign-ins, sign-outs, password changes, setup links and account changes are recorded in the audit log.
- **WhatsApp.** Webhook calls must carry Meta's signature. See [WHATSAPP.md](WHATSAPP.md).

## Running in production

Set these in the server's `.env` (next to `docker-compose.yml`):

```dotenv
KLX_ENV=production
KLX_SECRET_KEY=<python -c "import secrets; print(secrets.token_urlsafe(48))">
KLX_PUBLIC_URL=https://hub.example.com
KLX_CORS_ORIGINS=https://hub.example.com
KLX_DB_PASSWORD=<a long random value, set before the database is first created>
```

What changes with `KLX_ENV=production`:
- The backend refuses to start if the secret is weak, if demo sign-in is on, or if CORS allows `*`.
- Cookies are sent over HTTPS only.
- The API docs (`/docs`) are turned off.

Serve the hub over HTTPS through a reverse proxy, such as Caddy, nginx or Traefik. Expose only port 3000 through that proxy: the compose file binds the database and the API to 127.0.0.1.

**Containers**
- The backend runs as an unprivileged user on a read-only filesystem. Only `/outputs` and `/tmp` are writable.
- The web app runs as the `node` user.
- Both run with `no-new-privileges`.

## Tests

- **Backend:** `pytest` in `backend/` runs the security tests and the acceptance suite. Without the participant data, only the unit tests run.
  - `tests/test_security_unit.py`: hashing, password rules, rate limits, zip bombs, production checks, forwarded IPs.
  - `tests/test_security.py`: end to end. Covers setup links, the role choice, cookies, CSRF, lockout, rate limits, revocation, idle timeout, disabled accounts, role switching, headers, CORS and uploads.
- **Frontend:** `npm test` in `frontend/` (Vitest). Covers the HTTP client (CSRF header, expired session, open-redirect guard), the sign-in flow, password rules, the assistant's Markdown renderer (no HTML injection), screen matching and the panel toggle.
- **CI:** the deploy workflow runs both test suites plus `pip-audit` and `npm audit` before deploying.

## Known limits

- Rate limits are kept in memory, per backend process. If you run several backend replicas, move them to Redis.
- There is no email sending, so setup links are shared by the administrator. Send them through a channel you trust: anyone holding a link can set that account's password until it expires.
- Single sign-on (SAML / OIDC) and two-factor authentication are not built in yet. They are the next steps if the hub is opened to a whole company.
