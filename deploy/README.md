# Boxit on the VPS

Boxit runs beside another site on the same server and shares only nginx with it.

| What | Where |
|---|---|
| Account | `boxit` (no login shell) |
| Code | `/srv/boxit/releases/<time>`; `/srv/boxit/current` points at the live one |
| Enquiries | `/srv/boxit/shared/leads.jsonl` (owner-only, outside the releases) |
| Enquiry backups | `/var/backups/boxit`, daily, 60 days, root only |
| Settings and keys | `/etc/boxit/env` (never in git) |
| Service | `boxit.service`, `127.0.0.1:4200` |
| nginx | `/etc/nginx/sites-available/boxit.pk`, enabled as `zz-boxit.pk` |

## Deploy

On the PC: `git bundle create boxit.bundle HEAD`, copy it and this folder to the
server, then `bash server.sh release boxit.bundle`. The new version is built
beside the old one. If it doesn't answer within 30 seconds, the old one is put back.

## Rollback

| Problem | Command | Effect |
|---|---|---|
| New release misbehaves | `server.sh rollback` | Previous release is live in seconds |
| Something is wrong with Boxit's nginx site | `server.sh site-off` | The server returns to how it was before Boxit |
| Boxit must be stopped | `systemctl disable --now boxit` | Only Boxit stops |

None of these touch enquiries, the other site, DNS or certificates.
The first release has no earlier release to go back to: use `site-off`.

## Email

`/etc/boxit/env` takes `RESEND_API_KEY` and `LEADS_NOTIFY_EMAIL`; restart
`boxit` after changing it. Until they are set, enquiries are only saved to the file.
