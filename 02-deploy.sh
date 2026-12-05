#!/usr/bin/env bash
set -euo pipefail

# ---------- НАСТРОЙКИ ----------
ACCOUNT="stil-adapter"
SSH_ALIAS="stil-adapter@ssh-stil-adapter.alwaysdata.net"
REMOTE_APP="/home/${ACCOUNT}/app"
REMOTE_DATA="/home/${ACCOUNT}/data"
# --------------------------------

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }

say "1/5 Локальная сборка"
npm ci
npm run build

[ -d "server/dist" ] || { echo "ОШИБКА: нет server/dist"; exit 1; }
[ -d "client/dist" ] || { echo "ОШИБКА: нет client/dist"; exit 1; }
[ -f "client/dist/index.html" ] || { echo "ОШИБКА: нет client/dist/index.html"; exit 1; }

say "2/5 Проверка SSH"
ssh -o BatchMode=yes "$SSH_ALIAS" 'echo connected' >/dev/null

say "3/5 Папка для users.json"
ssh "$SSH_ALIAS" "mkdir -p '$REMOTE_DATA' && chmod 700 '$REMOTE_DATA'"

say "4/5 Загрузка кода"
ssh "$SSH_ALIAS" "rm -rf '$REMOTE_APP' && mkdir -p '$REMOTE_APP'"

tar -czf - \
    server/dist \
    client/dist \
    server/package.json \
    server/package-lock.json \
    server/certs \
    2>/dev/null | ssh "$SSH_ALIAS" "tar -xzf - -C '$REMOTE_APP'"

say "5/5 Установка прод-зависимостей"
ssh "$SSH_ALIAS" "cd '$REMOTE_APP/server' && \
  npm ci --omit=dev --no-audit --no-fund && \
  du -sh ."

say "✅ Готово!"
echo
echo "Теперь зайди в панель: Web → Sites → редактировать сайт"
echo
echo "Заполни:"
echo "  Type: Node.js"
echo "  Command: node /home/$ACCOUNT/app/server/dist/index.js"
echo "  Working directory: /home/$ACCOUNT/app/server"
echo
echo "Environment:"
echo "  NODE_ENV=production"
echo "  PORT=8100"
echo "  USERS_FILE=/home/$ACCOUNT/data/users.json"
echo "  DAILY_LIMIT=50"
echo "  MAX_WORDS=60"
echo "  LLM_PROVIDER=mock"
echo "  VK_BOT_ENABLED=false"
echo "  JWT_SECRET=$(openssl rand -hex 32)"
echo
echo "Нажми Restart."
echo "Сайт: https://${ACCOUNT}.alwaysdata.net"