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
  while true; do
    read -rp "Ключ API Claude (начинается с sk-ant-): " ANTHROPIC_API_KEY < /dev/tty
    ANTHROPIC_API_KEY=$(printf '%s' "$ANTHROPIC_API_KEY" | tr -d '[:space:]')
    case "$ANTHROPIC_API_KEY" in sk-ant-*) break;; *) echo "Ключ должен начинаться с sk-ant-. Вставьте ещё раз.";; esac
  done
  printf 'TG_OFFICE=%s\nTG_SHIPS=%s\nTG_EQUIT=%s\nANTHROPIC_API_KEY=%s\n' "$TG_OFFICE" "$TG_SHIPS" "$TG_EQUIT" "$ANTHROPIC_API_KEY" > .env
else
  cp /opt/importex-core/.env .env
fi
# re-enter only the Claude key:  curl ... | bash -s key
if [ "$1" = "key" ]; then
  while true; do
    read -rp "Ключ API Claude (начинается с sk-ant-): " K < /dev/tty
    K=$(printf '%s' "$K" | tr -d '[:space:]')
    case "$K" in sk-ant-*) break;; *) echo "Это не ключ: он должен начинаться с sk-ant-. Скопируйте ключ целиком и вставьте ещё раз.";; esac
  done
  grep -v '^ANTHROPIC_API_KEY=' .env > .env.new || true
  printf 'ANTHROPIC_API_KEY=%s\n' "$K" >> .env.new && mv .env.new .env
  echo "Ключ обновлён."
fi
# add or replace the OpenAI key (ChatGPT cross-check):  curl ... | bash -s openai
if [ "$1" = "openai" ]; then
  while true; do
    read -rp "Ключ API OpenAI (начинается с sk-): " K < /dev/tty
    K=$(printf '%s' "$K" | tr -d '[:space:]')
    case "$K" in sk-ant-*) echo "Это ключ Claude, а нужен ключ OpenAI (platform.openai.com).";; sk-*) break;; *) echo "Это не ключ OpenAI: он должен начинаться с sk-. Скопируйте ключ целиком и вставьте ещё раз.";; esac
  done
  grep -v '^OPENAI_API_KEY=' .env > .env.new || true
  printf 'OPENAI_API_KEY=%s\n' "$K" >> .env.new && mv .env.new .env
  echo "Ключ OpenAI сохранён."
fi
# add or replace the GitHub read token for the daily history-book pull:  curl ... | bash -s book
if [ "$1" = "book" ]; then
  while true; do
    read -rp "Токен GitHub (начинается с github_pat_): " K < /dev/tty
    K=$(printf '%s' "$K" | tr -d '[:space:]')
    case "$K" in github_pat_*|ghp_*) break;; *) echo "Это не токен GitHub: он начинается с github_pat_. Скопируйте его целиком и вставьте ещё раз.";; esac
  done
  grep -v '^BOOK_GITHUB_TOKEN=' .env > .env.new || true
  printf 'BOOK_GITHUB_TOKEN=%s\n' "$K" >> .env.new && mv .env.new .env
  echo "Токен сохранён. База будет подтягиваться каждые 3 часа."
fi
bash setup.sh
rm -f "$WORK/.env"
echo
echo "ГОТОВО. Откройте @importex_office_bot в Telegram и отправьте /start"
