# AS500 Production — Hetzner VPS

## Server Overview

- **Provider**: Hetzner VPS
- **OS**: Ubuntu (kernel 6.8.0-139-generic)
- **Domain**: https://adv.entence.se
- **Web server**: Caddy v2.8.4 (handles HTTPS + reverse proxy)
- **App runtime**: Docker 29.8.1
- **Node.js**: v20 (inside Docker container)
- **Network, firewall, VPN**: see **[Prod_network.md](Prod_network.md)** (open ports, nftables layers, WireGuard as static exit IP, safe change procedure, recovery)

---

## Architecture

```
Internet
    │ HTTPS (443)
    ▼
  Caddy                     ← /etc/caddy/Caddyfile
    │  adv.entence.se: /api, /mcp, OAuth → 127.0.0.1:3002, /world → :3006, rest → :3001
    │  vpn.entence.se: wireguard-ui [::1]:5000, VPN clients only
    ▼
  Docker: as500-app         ← Node.js (3001 web/WS, 3002 API+MCP, 3006 world)
    │  - Serves React SPA (static files from client/dist)
    │  - Handles WebSocket connections (terminal protocol)
    ├─► Docker: as500-postgres        ← PostgreSQL 16 (internal network only)
    ├─► Docker: as500-docs-api/worker ← document RAG (http://as500-docs:8080)
    └─► via WireGuard 172.30.0.5      ← Ollama + as500-agent on the GPU machine
```

Containers have no internet access; the only way out is to the VPN. Details
and the reasons in [Prod_network.md](Prod_network.md).

Caddy automatically manages the TLS certificate for `adv.entence.se`.

---

## Docker Setup

**File**: `docker-compose.prod.yml`  
**Dockerfile**: `Dockerfile.prod`

Two containers:
- `as500-postgres-1` — PostgreSQL 16 Alpine, data persisted in Docker volume `as500_postgres_data`
- `as500-app-1` — Node.js app, pre-built at image build time (client + server)

### Why Dockerfile.prod?

The VPS has IPv6 internet but Docker containers only have IPv4 routing. `npm install` at container start time fails (ETIMEDOUT). The Dockerfile uses `network: host` during build so `npm install` runs over the host's network, then the built image is self-contained — no network needed at runtime.

---

## Caddy Configuration

**File**: `/etc/caddy/Caddyfile`. Two sites:

- `adv.entence.se`: the app. Path-based routing to ports 3001/3002/3006;
  the matched routes must stay above the catch-all. Full route table in
  [Prod_network.md §6](Prod_network.md#6-caddy-routing-etccaddycaddyfile).
- `vpn.entence.se`: wireguard-ui, **VPN clients only** (`remote_ip` matcher,
  others get 403). Fallback when the VPN is down:
  `ssh -L 5000:[::1]:5000 root@95.217.239.227` → `http://localhost:5000`.

Change it safely: back up, then `caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`,
then `systemctl reload caddy`.

Caddy auto-renews the TLS cert via Let's Encrypt.

---

## Common Commands

### Deploy a code update

```bash
cd /var/www/AS500

# Pull latest code
git pull

# Rebuild image and restart app container (postgres keeps running)
docker compose -f docker-compose.prod.yml build app
docker compose -f docker-compose.prod.yml up -d app
```

Pending database migrations are applied automatically when the app container starts. No manual migration step is needed unless you want to run them before the app comes up:

```bash
# Optional: run migrations before starting the app
docker compose -f docker-compose.prod.yml run --rm app npm run db:migrate
docker compose -f docker-compose.prod.yml up -d app
```

### View logs

```bash
# App logs (live)
docker compose -f docker-compose.prod.yml logs -f app

# Postgres logs
docker compose -f docker-compose.prod.yml logs postgres

# Caddy logs
journalctl -u caddy -f
```

### Restart services

```bash
# Restart app only
docker compose -f docker-compose.prod.yml restart app

# Restart everything
docker compose -f docker-compose.prod.yml down && docker compose -f docker-compose.prod.yml up -d
```

### Stop everything

```bash
docker compose -f docker-compose.prod.yml down
```

### Seed the database (first-time setup or reset)

```bash
docker compose -f docker-compose.prod.yml exec app npm run seed
```

Creates users: `FREDRIC` / `fredric` and `KALLE` / `password`

### Reset the database (destroys all data)

```bash
docker compose -f docker-compose.prod.yml down -v
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml exec app npm run seed
```

### Backup the database

```bash
docker compose -f docker-compose.prod.yml exec app npm run backup-db
# Output saved to server/backups/as500-backup-TIMESTAMP.sql
```

### Restore from backup

```bash
docker compose -f docker-compose.prod.yml exec app npm run restore-db as500-backup-TIMESTAMP.sql
```

---

## as500-docs (document RAG) — shared key `DOCS_INGEST_KEY`

as500-docs is a separate service (repo `as500-docs`, deployed at `/var/www/as500-docs`,
`docker-compose.prod.yml`) that ingests My Documents files and serves search for the
agent's `knowledge_*` MCP tools. It shares AS500's Postgres and joins AS500's Docker
network as `as500-docs:8080`.

**Why the key is required:** as500-docs trusts the `user_id` in each request. The
only thing proving a request came from AS500 is the `X-Docs-Ingest-Key` header,
checked against `DOCS_INGEST_KEY`. With the key empty, **any container on the AS500
Docker network (or anything on the VPS) can read every user's documents.** It must
be set in production.

| Where | File | Variable |
|---|---|---|
| as500-docs API | `/var/www/as500-docs/.env` | `DOCS_INGEST_KEY=<key>` |
| AS500 app | `/var/www/AS500/.env` (interpolated by `docker-compose.prod.yml`) | `DOCS_INGEST_KEY=<same key>` |

Both values must be identical. Use a production-only key, never the dev one:
`openssl rand -hex 32`. The ingest monitor runs inside the AS500 app and reads the
same variable.

### First-time setup / rollout (follow this order)

The order matters: if as500-docs starts requiring the key before AS500 sends it,
every document search returns 401 and the agent answers from nothing.

```bash
# 0. Back up first: as500-docs 0.2.0's migration 0004 drops the old manual_* tables.
cd /var/www/AS500 && docker compose -f docker-compose.prod.yml exec app npm run backup-db

# 1. Deploy as500-docs >= 0.2.0 with the key still EMPTY. It serves /v1 plus the
#    old unversioned paths, so the AS500 already running keeps working.
cd /var/www/as500-docs && git pull
docker compose -f docker-compose.prod.yml up -d --build api
curl -s http://127.0.0.1:8080/healthz          # "version":"0.2.0" or later

# 2. Generate the key; set it in AS500 and deploy AS500 (it now sends the key,
#    which as500-docs doesn't check yet).
KEY=$(openssl rand -hex 32)
echo "DOCS_INGEST_KEY=$KEY" >> /var/www/AS500/.env
cd /var/www/AS500 && git pull
docker compose -f docker-compose.prod.yml build app
docker compose -f docker-compose.prod.yml up -d app

# 3. Turn enforcement on: same key in as500-docs, recreate the API.
echo "DOCS_INGEST_KEY=$KEY" >> /var/www/as500-docs/.env
cd /var/www/as500-docs && docker compose -f docker-compose.prod.yml up -d --force-recreate api
unset KEY
```

Make sure each `.env` has exactly one `DOCS_INGEST_KEY=` line; if one was already
there (for example empty), edit it instead of appending.

### Verify

```bash
# Without the key: must be 401
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:8080/v1/search/documents \
  -H 'Content-Type: application/json' -d '{"query":"x","user_id":1}'

# With the key (read from as500-docs/.env): health, auth check and one real search
cd /var/www/as500-docs && ./test_prod.sh <user_id> "invoice"

# AS500 → as500-docs: calls must be /v1/... with 200, never 401
docker compose -f docker-compose.prod.yml logs api --since 10m | grep -E '"(GET|POST) /'
```

Then ask the AI chat a question about an uploaded document; the answer should cite it.

### Rotating the key / rollback

- **Rotate:** set the new key in AS500 first and redeploy the app (`up -d app`), then
  set it in as500-docs and run `up -d --force-recreate api`. Searches fail with 401
  between the two steps, so do them back to back.
- **Rollback** (document search broken by a key mismatch): blank
  `DOCS_INGEST_KEY=` in `/var/www/as500-docs/.env` and
  `docker compose -f docker-compose.prod.yml up -d --force-recreate api`. That
  turns enforcement off again, which is insecure, so fix the mismatch promptly.

---

## Container Status Check

```bash
docker compose -f docker-compose.prod.yml ps
```

Both containers should show `healthy` / `running`. If `as500-app-1` is restarting repeatedly, check logs — the most likely cause is a database connection issue (postgres not ready yet).

---

## Troubleshooting

**App not reachable**
1. `docker compose -f docker-compose.prod.yml ps` — check containers are running
2. `curl http://localhost:3001/` — test app bypassing Caddy
3. `systemctl status caddy` — check Caddy is running

**TLS certificate issues**
- `caddy reload --config /etc/caddy/Caddyfile` — reload Caddy config
- Cert is stored and auto-renewed by Caddy; check `journalctl -u caddy`

**AI chat can't find documents / `as500-docs ... returned 401`**
- `DOCS_INGEST_KEY` differs between `/var/www/AS500/.env` and `/var/www/as500-docs/.env`,
  or is set in only one of them. See "as500-docs — shared key" above.
- After editing either `.env`, the container must be recreated (`up -d app` /
  `up -d --force-recreate api`); a plain `restart` keeps the old environment.

**AI chat document search returns 404**
- as500-docs is older than 0.2.0 (no `/v1` routes). Update it (step 1 above).

**Can't reach the server / VPN down / locked out by the firewall**
- See [Prod_network.md §8](Prod_network.md#8-recovery--access-paths): SSH over the
  internet, SSH tunnel to wireguard-ui, or the Hetzner Cloud Console.
- Never `nft -f /etc/nftables.conf` on a running server: it wipes Docker's
  isolation rules. See [Prod_network.md §4.4 and §7](Prod_network.md#7-changing-the-firewall-safely).

**Database connection refused**
- Postgres health check must pass before app starts (`depends_on: condition: service_healthy`)
- `docker compose -f docker-compose.prod.yml logs postgres`
