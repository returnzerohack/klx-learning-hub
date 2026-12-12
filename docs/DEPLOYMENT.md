# Deploying to a server with GitHub Actions

`.github/workflows/deploy.yml` deploys on every push to `main`, or on demand from **Actions → deploy → Run workflow**.

What it does:

1. **Checks**: backend compiles, frontend typechecks. A failure stops the deploy.
2. **Upload**: copies the repository to the server over SSH with `rsync`. Server-owned files are never overwritten or deleted: `.env` files, `data/`, `outputs/`, `backend/var/`.
3. **Restart**: `docker compose up -d --build --remove-orphans` in the deploy folder. The Postgres volume persists, and the backend only initialises an empty database.
4. **Health check**: waits for `http://127.0.0.1:8000/api/meta` and `http://127.0.0.1:3000/login` on the server, and prints the container logs if they don't come up.

Deploys never overlap: a new push waits for the running deploy.

## One-time server setup

On the server (Ubuntu shown; any Linux with Docker works):

```bash
# Docker Engine with the compose plugin
curl -fsSL https://get.docker.com | sh

# a dedicated deploy user that may run docker
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy

# the app folder
sudo mkdir -p /opt/klx-learning-hub && sudo chown deploy: /opt/klx-learning-hub
```

Put the server-only files in the app folder (they are not in git and the deploy never touches them):

- `/opt/klx-learning-hub/.env`: values for `docker-compose.yml`, for example

  ```dotenv
  KLX_SECRET_KEY=<a long random string>
  KLX_DATA_HOST_DIR=/opt/klx-data/Participants
  OPENROUTER_API_KEY=<optional>
  # For real users (see docs/SECURITY.md): HTTPS in front, then
  # KLX_ENV=production, KLX_PUBLIC_URL / KLX_CORS_ORIGINS = your https address, KLX_DB_PASSWORD
  ```

  With `KLX_ENV=production`, demo sign-in is off. Create the first administrator's password link on the server with
  `docker compose exec backend python -m app.cli setup-link <email>`.

- the participant datasets, in the folder `KLX_DATA_HOST_DIR` points to.

## SSH key for GitHub

On your own machine, create a key used only for deploys:

```bash
ssh-keygen -t ed25519 -N "" -C "github-deploy" -f klx_deploy_key
```

Add the public half to the server:

```bash
ssh-copy-id -i klx_deploy_key.pub deploy@<server>
```

Get the server's host key, to pin it:

```bash
ssh-keyscan -p 22 <server>
```

## Secrets

In GitHub: **Settings → Environments → New environment → `production`**, then add these environment secrets. Repository secrets also work. With an environment you can require a reviewer before each deploy.

| Secret | Value |
| --- | --- |
| `SSH_HOST` | server address |
| `SSH_USER` | `deploy` |
| `SSH_PRIVATE_KEY` | contents of `klx_deploy_key` (the private half) |
| `SSH_PORT` | optional, default `22` |
| `SSH_KNOWN_HOSTS` | output of `ssh-keyscan` above (recommended; without it the key is trusted on first sight) |
| `DEPLOY_PATH` | `/opt/klx-learning-hub` |

Then delete the local `klx_deploy_key` files, or store them in your password manager.

## Notes

- The UI listens on port 3000 and the API on 8000. Put a reverse proxy (Caddy, nginx) in front for HTTPS, and close 5432/8000 in the firewall if only the UI should be public.
- Roll back by re-running the workflow for an older commit, from the run list of that commit, or by reverting on `main`.
- `REVISION` in the app folder holds the deployed commit.
