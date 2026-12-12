#!/bin/bash
# Importex AI office installer. Run on the server as root. Never pipe this script into bash: take the exact commit of
# main from the GitHub API (not cached), download the script by that commit to a file, check it, then run it:
#   SHA=$(curl -fsSL -H 'Accept: application/vnd.github.sha' https://api.github.com/repos/NXPAYHUB/importex-city-site/commits/main) \
#     && printf '%s' "$SHA" | grep -Eq '^[0-9a-f]{40}$' && echo "main=$SHA" \
#     && rm -f /root/importex-install.sh \
#     && curl -fsSL -o /root/importex-install.sh "https://raw.githubusercontent.com/NXPAYHUB/importex-city-site/$SHA/server/install.sh" \
#     && [ -s /root/importex-install.sh ] && grep -q IMPORTEX_REF /root/importex-install.sh && bash -n /root/importex-install.sh \
#     && IMPORTEX_REF=$SHA bash /root/importex-install.sh
# (the same command is in docs/BOTS_AUDIT.md, section 9.0, step 4; server/test/install.mjs runs it against stubs).
# Run without IMPORTEX_REF, the script asks the API for the commit of main itself.
# Every file is downloaded by the commit id (an address that never changes) and checked BEFORE the service is touched;
# on any API or download error the script stops and the running bots stay as they are.
set -e
REPO=NXPAYHUB/importex-city-site
CORE=${IMPORTEX_HOME:-/opt/importex-core}   # IMPORTEX_HOME / IMPORTEX_WORK: only for the offline test
WORK=${IMPORTEX_WORK:-/root/importex-install}
fail() { echo "ОСТАНОВЛЕНО: $1. Сервис и данные не тронуты." >&2; exit 1; }
SHA=${IMPORTEX_REF:-}
if [ -z "$SHA" ]; then
  SHA=$(curl -fsS --max-time 20 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$REPO/commits/main") || fail "GitHub API не ответил (нет коммита main)"
fi
SHA=$(printf '%s' "$SHA" | tr -d '[:space:]')
printf '%s' "$SHA" | grep -Eq '^[0-9a-f]{40}$' || fail "это не номер коммита: «$(printf '%s' "$SHA" | head -c 60)»"
BASE="https://raw.githubusercontent.com/$REPO/$SHA/server"
echo "Устанавливаю коммит $SHA"
mkdir -p "$WORK" && cd "$WORK"
rm -f bot.mjs setup.sh importex-bots.service VERSION
for f in bot.mjs setup.sh importex-bots.service; do
  curl -fsS --max-time 60 "$BASE/$f" -o "$f" || fail "не скачался $f для коммита $SHA"
  [ -s "$f" ] || fail "пустой файл $f"
done
grep -q 'Importex AI office' bot.mjs || fail "bot.mjs не похож на код офиса"
grep -q 'systemctl restart importex-bots' setup.sh || fail "setup.sh не похож на установщик"
grep -q 'ExecStart' importex-bots.service || fail "importex-bots.service не похож на службу"
if command -v node >/dev/null; then node --check bot.mjs || fail "в bot.mjs синтаксическая ошибка"; fi
printf '%s\n' "$SHA" > VERSION
if [ ! -f "$CORE/.env" ]; then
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
  cp "$CORE/.env" .env
fi
# re-enter only the Claude key:  IMPORTEX_REF=$SHA bash /root/importex-install.sh key  (after the download and checks above)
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
# add or replace the OpenAI key (ChatGPT cross-check):  IMPORTEX_REF=$SHA bash /root/importex-install.sh openai  (after the download and checks above)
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
# add or replace the GitHub read token for the daily history-book pull:  IMPORTEX_REF=$SHA bash /root/importex-install.sh book  (after the download and checks above)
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
cp VERSION "$CORE/VERSION" 2>/dev/null || true
rm -f "$WORK/.env"
echo "Установлена версия: $SHA"
echo "Проверка: cat $CORE/VERSION"
echo
echo "ГОТОВО. Откройте @importex_office_bot в Telegram и отправьте /start"
