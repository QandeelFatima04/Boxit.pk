#!/bin/bash
# Boxit on the VPS. Run as root. Touches only boxit's own account, folders,
# service and nginx site.
#   server.sh setup              create the account, folders, service and daily enquiry backup
#   server.sh release <bundle>   build a git bundle's HEAD, switch to it, undo if it fails its check
#   server.sh rollback           go back to the previous release
#   server.sh email              ask for the Resend key and inbox (the key is never shown)
#   server.sh site-on            certificate + nginx site for boxit.pk
#   server.sh site-off           take boxit.pk's nginx site away again
set -euo pipefail
H=$(cd "$(dirname "$0")" && pwd); B=/srv/boxit; PORT=4200
healthy() { for _ in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:$PORT/ 2>/dev/null && return 0; sleep 1; done; return 1; }
reload_nginx() { nginx -t && systemctl reload nginx; }
case ${1:-} in
setup)
  id boxit >/dev/null 2>&1 || useradd --system --create-home --home-dir $B --shell /usr/sbin/nologin boxit
  chmod 750 $B
  install -d -m 750 -o boxit -g boxit $B/releases
  install -d -m 700 -o boxit -g boxit $B/shared
  install -d -m 750 -o root -g boxit /etc/boxit
  [ -e /etc/boxit/env ] || install -m 640 -o root -g boxit /dev/null /etc/boxit/env
  install -m 644 "$H/boxit.service" /etc/systemd/system/boxit.service
  install -d -m 700 /var/backups/boxit
  cat > /etc/cron.daily/boxit-enquiries <<'C'
#!/bin/sh
# Daily copy of saved enquiries, readable by root only, kept 60 days.
f=/srv/boxit/shared/leads.jsonl; d=/var/backups/boxit; umask 077
[ -s "$f" ] || exit 0
gzip -c "$f" > "$d/leads-$(date +%F).jsonl.gz"
find "$d" -name 'leads-*.jsonl.gz' -mtime +60 -delete
C
  chmod 755 /etc/cron.daily/boxit-enquiries
  systemctl daemon-reload; echo SETUP-OK;;
release)
  R=$B/releases/$(date +%Y%m%d%H%M%S)
  install -m 600 -o boxit -g boxit "$2" $B/src.bundle
  # The build runs as boxit, with capped CPU and memory so other sites keep theirs.
  systemd-run --quiet --wait --pipe --collect --uid=boxit --gid=boxit -p MemoryMax=3G -p CPUQuota=200% -p Nice=10 \
    -p NoNewPrivileges=yes -p ProtectSystem=strict -p PrivateTmp=yes -p ReadWritePaths=$B -p "InaccessiblePaths=-/srv/pack4u -/etc/pack4u" \
    -E HOME=$B -E NEXT_TELEMETRY_DISABLED=1 /bin/bash -euc \
    "umask 027; git clone -q $B/src.bundle $R; cd $R; npm ci --no-audit --no-fund >$B/npm.log 2>&1 || { tail -20 $B/npm.log; exit 1; }; npm run build >$B/build.log 2>&1 || { tail -30 $B/build.log; exit 1; }; rm -rf $B/.npm"
  rm -f $B/src.bundle
  OLD=$(readlink $B/current || true)
  ln -sfnT "$R" $B/current
  systemctl enable --quiet boxit; systemctl restart boxit
  if healthy; then [ -z "$OLD" ] || ln -sfnT "$OLD" $B/previous; echo "RELEASE-OK $R"
  else
    journalctl -u boxit -n 20 --no-pager
    if [ -n "$OLD" ]; then ln -sfnT "$OLD" $B/current; systemctl restart boxit; echo "FAILED, went back to $OLD"; else systemctl disable --now boxit; echo "FAILED, service stopped"; fi
    exit 1
  fi;;
rollback)
  P=$(readlink $B/previous) || { echo "no previous release"; exit 1; }
  C=$(readlink $B/current); ln -sfnT "$P" $B/current; ln -sfnT "$C" $B/previous
  systemctl restart boxit; healthy && echo "ROLLED-BACK to $P";;
email)
  umask 077
  read -rsp "Paste Boxit's new Resend API key (nothing will show), then press Enter: " K; echo; K=$(printf %s "$K" | tr -d '[:space:]')
  [[ $K =~ ^re_[A-Za-z0-9_]{16,}$ ]] || { echo "That does not look like a Resend key (it starts with re_). Nothing was changed."; exit 1; }
  read -rp "Email address that should receive Boxit enquiries: " M; M=$(printf %s "$M" | tr -d '[:space:]')
  [[ $M =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "That is not a valid email address. Nothing was changed."; exit 1; }
  T=$(mktemp /etc/boxit/.env.XXXXXX)
  { grep -vE '^(RESEND_API_KEY|LEADS_NOTIFY_EMAIL)=' /etc/boxit/env || true; printf 'RESEND_API_KEY=%s\nLEADS_NOTIFY_EMAIL=%s\n' "$K" "$M"; } > "$T"
  unset K; chown root:boxit "$T"; chmod 640 "$T"; mv "$T" /etc/boxit/env
  systemctl restart boxit; healthy && echo "EMAIL-SETTINGS-SAVED  Boxit enquiries will go to: $M";;
site-on)
  A=/etc/nginx/sites-available/boxit.pk; L=/etc/nginx/sites-enabled/zz-boxit.pk
  if [ ! -e /etc/letsencrypt/live/boxit.pk/fullchain.pem ]; then
    awk '/^server \{/{n++} n<2' "$H/nginx-boxit.conf" | sed 's#location / {.*#location / { return 503; }#' > $A
    ln -sfn ../sites-available/boxit.pk $L
    reload_nginx || { rm -f $L; exit 1; }
    certbot certonly --non-interactive --webroot -w /var/www/acme --cert-name boxit.pk -d boxit.pk -d www.boxit.pk \
      || { rm -f $L; reload_nginx; exit 1; }
  fi
  install -m 644 "$H/nginx-boxit.conf" $A; ln -sfn ../sites-available/boxit.pk $L
  reload_nginx || { rm -f $L; reload_nginx; exit 1; }
  echo SITE-ON;;
site-off) rm -f /etc/nginx/sites-enabled/zz-boxit.pk; reload_nginx; echo SITE-OFF;;
*) sed -n 2,11p "$0"; exit 2;;
esac
