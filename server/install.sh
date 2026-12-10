#!/bin/bash
# Importex AI office installer. Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/NXPAYHUB/importex-city-site/main/server/install.sh | bash
set -e
BASE=https://raw.githubusercontent.com/NXPAYHUB/importex-city-site/main/server
WORK=/root/importex-install
mkdir -p "$WORK" && cd "$WORK"
for f in bot.mjs setup.sh importex-bots.service; do curl -fsSL "$BASE/$f" -o "$f"; done
if [ ! -f /opt/importex-core/.env ]; then
  echo "Вставьте ключи по очереди (вставка: правая кнопка мыши или Cmd+V), после каждого нажмите Enter."
  read -rp "Токен бота @importex_office_bot: " TG_OFFICE < /dev/tty
  read -rp "Токен бота @importex_ships_bot: " TG_SHIPS < /dev/tty
  read -rp "Токен бота @equit_supply_bot: " TG_EQUIT < /dev/tty
  read -rp "Ключ API Claude (sk-ant-...): " ANTHROPIC_API_KEY < /dev/tty
  printf 'TG_OFFICE=%s\nTG_SHIPS=%s\nTG_EQUIT=%s\nANTHROPIC_API_KEY=%s\n' "$TG_OFFICE" "$TG_SHIPS" "$TG_EQUIT" "$ANTHROPIC_API_KEY" > .env
else
  cp /opt/importex-core/.env .env
fi
bash setup.sh
rm -f "$WORK/.env"
echo
echo "ГОТОВО. Откройте @importex_office_bot в Telegram и отправьте /start"
