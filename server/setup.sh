#!/bin/bash
# Run on the server as root: installs Node 22 and starts the bots service.
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates ufw caddy
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
id importex >/dev/null 2>&1 || useradd -r -m -d /opt/importex-core -s /usr/sbin/nologin importex
mkdir -p /opt/importex-core
cp bot.mjs .env /opt/importex-core/
chown -R importex:importex /opt/importex-core
# HTTPS address for the private cabinet: <ip-with-dashes>.sslip.io, certificate by Caddy
IP=$(curl -s --max-time 5 http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address || curl -s --max-time 5 https://api.ipify.org)
HOST="$(echo "$IP" | tr . -).sslip.io"
grep -q '^PUBLIC_URL=' /opt/importex-core/.env || echo "PUBLIC_URL=https://$HOST" >> /opt/importex-core/.env
printf '%s {\n  reverse_proxy 127.0.0.1:8080\n}\n' "$HOST" > /etc/caddy/Caddyfile
chmod 600 /opt/importex-core/.env
cp importex-bots.service /etc/systemd/system/
ufw allow OpenSSH; ufw allow 80/tcp; ufw allow 443/tcp; ufw delete allow 8080/tcp >/dev/null 2>&1 || true; ufw --force enable
systemctl enable caddy; systemctl restart caddy
systemctl daemon-reload
systemctl enable importex-bots
systemctl restart importex-bots
sleep 4
systemctl --no-pager status importex-bots | head -20
journalctl -u importex-bots --no-pager -n 20
echo "Кабинет: https://$HOST"
