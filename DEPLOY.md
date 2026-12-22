# Deploying boxit.pk

Merging to `main` builds and restarts the site on the VPS, via
[.github/workflows/deploy.yml](.github/workflows/deploy.yml). It can also be run
by hand from the repo's **Actions** tab (*Deploy boxit.pk* → *Run workflow*).

## How the server is laid out

The VPS (`91.230.110.175`, hostname `mail`) uses a release-based layout:

```
/var/www/boxit/current                -> symlink to the live release
/var/www/boxit/releases/<timestamp>/   one directory per deploy
/var/www/boxit/shared/.env.production  production secrets (mode 600)
```

The app runs under **pm2** as `boxit`, serving `127.0.0.1:3002`, proxied by the
nginx vhost `/etc/nginx/sites-available/boxit.pk`. Release directories are plain
folders, not git checkouts — `.env.production` is symlinked in from `shared/`.

> **This box also hosts pack4u, careerbridgeai and Mailcow.**
> [scripts/deploy-remote.sh](scripts/deploy-remote.sh) touches `/var/www/boxit`
> and nothing else, and aborts if that path isn't the expected structure.

## What a deploy does

1. Clones `main` into a **new** `releases/<timestamp>` directory
2. Symlinks `shared/.env.production` into it
3. `npm ci && npm run build` — **in the new release**, so a failed build leaves
   the running site completely untouched and the half-built directory is removed
4. Flips `current` to the new release (atomic `ln -sfnT`)
5. Restarts pm2
6. Health-checks `http://127.0.0.1:3002/` for up to 45s — **and rolls the
   symlink back automatically** if the new release won't serve
7. Prunes all but the 5 newest releases, never the live one

## One-time setup

### 1. Make a deploy key (on your PC)

Separate from your personal key, used only by GitHub Actions:

```bash
ssh-keygen -t ed25519 -C "github-actions-deploy-boxit" -f ~/.ssh/boxit_deploy -N ""
```

### 2. Authorise it on the VPS

```bash
ssh-copy-id -i ~/.ssh/boxit_deploy.pub root@91.230.110.175
```

Check it works the way Actions will use it — on its own, non-interactively:

```bash
ssh -i ~/.ssh/boxit_deploy -o IdentitiesOnly=yes -o BatchMode=yes root@91.230.110.175 whoami
```

### 3. Capture the host fingerprint

```bash
ssh-keyscan -H 91.230.110.175 | grep -v '^#' > ~/.ssh/boxit_known_hosts
```

### 4. Add four secrets

Repo → **Settings → Secrets and variables → Actions → Secrets**:

| Secret | Value |
| --- | --- |
| `VPS_SSH_KEY` | The **private** key from step 1 — `cat ~/.ssh/boxit_deploy`, `BEGIN`/`END` lines included |
| `VPS_KNOWN_HOSTS` | The file from step 3 |
| `VPS_HOST` | `91.230.110.175` |
| `VPS_USER` | `root` |

Everything else already defaults correctly for this server. Override under the
**Variables** tab only if the setup changes:

| Variable | Default |
| --- | --- |
| `VPS_APP_ROOT` | `/var/www/boxit` |
| `VPS_RESTART_CMD` | `pm2 restart boxit --update-env` |
| `VPS_HEALTH_URL` | `http://127.0.0.1:3002/` |
| `VPS_REPO_URL` | this repo's HTTPS URL |
| `VPS_PORT` | `22` |

The repo is public, so the server clones over HTTPS with no credentials — the
Actions key is only used to reach the VPS, never forwarded to GitHub.

## Rollback

Releases are kept, so rollback is a symlink flip:

```bash
ln -sfnT /var/www/boxit/releases/<previous-timestamp> /var/www/boxit/current && pm2 restart boxit --update-env
```

## Leads

Every form submission is appended to `/var/www/boxit/shared/leads.jsonl`
(one JSON object per line, owner-only), as well as emailed to the team inbox, so
a lead survives a mail outage. Set `LEADS_FILE` in `.env.production` to store it
elsewhere.

```bash
ssh root@91.230.110.175 "tail -n 20 /var/www/boxit/shared/leads.jsonl"
```

## Online orders

Only the products flagged `orderable: true` in `src/content/products.ts` (the
Sample Kit and Seed Paper Sheets — Bulk today) can be bought online, and only
once **all** of these are true. Until then every page shows its normal quote
flow, exactly as before.

1. `COMMERCE_ENABLED=true` in `.env.production`
2. `ORDER_LINK_SECRET` is set (32+ random characters)
3. `/var/www/boxit/shared/commerce.json` exists and gives the product a price

Cash on Delivery additionally needs `COD_ENABLED=true` **and**
`"cod": { "enabled": true }` in the settings file. With no payment method
switched on, checkout shows a WhatsApp link instead of a Place order button.
Online card/Raast payments (MCB) are not built yet; `ONLINE_PAYMENTS_ENABLED`
does nothing.

### Set it up (once)

```bash
# 1. Prices, delivery charges and COD rules. Start from the example and fill in
#    every null; anything left null simply can't be ordered.
scp config/commerce.example.json root@91.230.110.175:/var/www/boxit/shared/commerce.json
ssh root@91.230.110.175 "chmod 600 /var/www/boxit/shared/commerce.json && nano /var/www/boxit/shared/commerce.json"

# 2. Make the dashboard password hash on your PC (it asks for the password).
node scripts/hash-admin-password.mjs

# 3. Add to /var/www/boxit/shared/.env.production (never NEXT_PUBLIC_ anything):
#      COMMERCE_ENABLED=true
#      COD_ENABLED=true
#      ORDER_LINK_SECRET=<node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))">
#      ORDERS_NOTIFY_EMAIL=info@boxit.pk
#      ADMIN_USERNAME=<pick one>
#      ADMIN_PASSWORD_HASH=<the line from step 2>
#      COMMERCE_CONFIG_FILE=/var/www/boxit/shared/commerce.json
#      BOXIT_DB_FILE=/var/www/boxit/shared/boxit.db
ssh root@91.230.110.175 "pm2 restart boxit --update-env"
```

Price edits in `commerce.json` take effect on the next request; no restart.
Env changes need the restart. Changing `ORDER_LINK_SECRET` breaks every order
link already emailed to customers, so set it once.

Settings file rules: prices are whole rupees **per unit** (per sheet, per kit).
`minQty` is the minimum order per size (300 for sheets). `maxQty` caps one line
(1,000,000 is the hard ceiling; bigger orders are quoted). A city listed under
`delivery.cities` uses its own fee; any other city uses `flatRate`, or is
refused if `flatRate` is null. `freeDeliveryOver` makes delivery free at or
above that subtotal. `cod.maxOrderValue` refuses COD above that total.

### Day to day

- **Dashboard:** `https://boxit.pk/admin`. Sessions last 8 hours. Five wrong
  passwords from one address lock it for 15 minutes. Order status and payment
  status are separate: a delivered COD order stays "Pending collection" until
  you mark it Paid, and courier remittance is recorded on its own. Every change
  is kept in the order's history with who made it.
- **Customer link:** each customer gets a private link (`/order/BX-…?t=…`) by
  email, if they gave one. Without the `t=` part the page is a 404, so order
  numbers can't be guessed.
- **Emails:** the team gets every order at `ORDERS_NOTIFY_EMAIL`. Customers get a
  confirmation with the link. If mail is down the order is still saved; check the
  dashboard.

### Data, backups and rollback

Orders live in SQLite at `/var/www/boxit/shared/boxit.db`, outside the releases,
so deploys and rollbacks never touch them. Schema changes only ever add things.
Back it up nightly (safe while the site runs):

```bash
ssh root@91.230.110.175 'mkdir -p /var/backups/boxit && chmod 700 /var/backups/boxit && \
  (crontab -l 2>/dev/null; echo "15 3 * * * sqlite3 /var/www/boxit/shared/boxit.db \".backup /var/backups/boxit/boxit-\$(date +\%F).db\" && find /var/backups/boxit -name \"boxit-*.db\" -mtime +30 -delete") | crontab -'
```

(`apt install sqlite3` first if the command is missing.) To switch online ordering
off instantly, set `COMMERCE_ENABLED=false` and restart; existing orders stay in
the dashboard. A normal rollback (above) is safe too: older releases ignore the
database.

Optional hardening: restrict `/admin` and `/api/admin/` to your own IP in nginx
(`allow <ip>; deny all;` in a `location ^~ /admin` block).

## Notes

- **The server runs Node 20.20.2**; Next 16 needs ≥20.9, so it is fine. The
  build needs ~1–2 GB RAM — there was 4.3 GB free and 86 GB disk at last check.
- **The first page load after a deploy is slow.** `minimumCacheTTL` is a year,
  so every AVIF derivative re-encodes once on a cold cache. It settles after
  that; this is not a regression.
- A deploy takes a few minutes, almost all of it `npm ci` and `next build`. The
  live site keeps serving the old release throughout.

## When a deploy fails at "Build and restart on the VPS"

That step is the SSH connection. The workflow checks the key before it dials
out, so read the top of the step first — it says outright if `VPS_SSH_KEY` or
`VPS_KNOWN_HOSTS` is unusable.

If the key is fine and the connection is still refused, the public half is not
authorised on the box. The deploy key's fingerprint is printed by that step;
compare it against the server:

```bash
ssh root@91.230.110.175 "ssh-keygen -lf /root/.ssh/authorized_keys"
```

The server's own log is the deciding evidence — a rejected deploy shows up as
`Connection closed by authenticating user root <runner-ip> [preauth]`:

```bash
ssh root@91.230.110.175 "grep -a sshd /var/log/auth.log | tail -50"
```

**Deploying by hand** (while CI is broken, or to skip the queue) runs the same
script the workflow does:

```bash
tr -d '\r' < scripts/deploy-remote.sh | ssh -i ~/.ssh/id_ed25519 root@91.230.110.175 \
  "bash -s -- /var/www/boxit 'pm2 restart boxit --update-env' \
   https://github.com/QandeelFatima04/Boxit.pk.git main http://127.0.0.1:3002/"
```

`tr -d '\r'` matters on Windows: the checkout carries CRLF, and the remote bash
dies on `set: pipefail: invalid option name` without it.
