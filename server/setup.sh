#!/bin/bash
# Run on the server as root: installs Node 22 and starts the bots service.
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates ufw
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
id importex >/dev/null 2>&1 || useradd -r -m -d /opt/importex-core -s /usr/sbin/nologin importex
mkdir -p /opt/importex-core
cp bot.mjs .env /opt/importex-core/
chown -R importex:importex /opt/importex-core
chmod 600 /opt/importex-core/.env
cp importex-bots.service /etc/systemd/system/
ufw allow OpenSSH; ufw allow 8080/tcp; ufw --force enable
systemctl daemon-reload
systemctl enable importex-bots
systemctl restart importex-bots
sleep 4
systemctl --no-pager status importex-bots | head -20
journalctl -u importex-bots --no-pager -n 20
