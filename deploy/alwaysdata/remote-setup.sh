#!/bin/sh
# Выполняется на сервере alwaysdata после распаковки приложения.
# Настраивает прод-зависимости и создаёт server/.env с секретом на сервере
# (секрет не печатается и не хранится в репозитории).
set -eu

APP_DIR="$HOME/app"
DATA_DIR="$HOME/data"
ENV_FILE="$APP_DIR/server/.env"

mkdir -p "$DATA_DIR"
chmod 700 "$DATA_DIR"

cd "$APP_DIR"
# Временный кэш npm: после установки удаляем, чтобы не занимать квоту хостинга.
NPM_CACHE="$HOME/.npm-deploy-cache"
if [ -f package-lock.json ]; then
  npm ci --omit=dev --no-audit --no-fund --cache "$NPM_CACHE"
else
  npm install --omit=dev --no-audit --no-fund --cache "$NPM_CACHE"
fi
rm -rf "$NPM_CACHE"

if [ ! -f "$ENV_FILE" ]; then
  umask 077
  JWT_SECRET_VALUE=$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")
  {
    echo "NODE_ENV=production"
    echo "JWT_SECRET=$JWT_SECRET_VALUE"
    echo "JWT_EXPIRES_IN=1h"
    echo "USERS_FILE=$DATA_DIR/users.json"
    echo "LIMIT_FILE=$DATA_DIR/limits.json"
    echo "USAGE_FILE=$DATA_DIR/usage.json"
    echo "REGISTRATION_ENABLED=false"
    # Авто-выбор: при наличии ключа GigaChat в окружении панели будет GigaChat, иначе mock.
    echo "LLM_PROVIDER="
    echo "VK_BOT_ENABLED=false"
    echo "DAILY_LIMIT=50"
    echo "GUEST_DAILY_LIMIT=5"
    echo "MAX_WORDS=60"
    echo "MOCK_DELAY_MS=700"
  } > "$ENV_FILE"
  echo "created $ENV_FILE"
else
  echo "kept existing $ENV_FILE"
fi
# В файле секреты: доступ только владельцу, даже если файл уже существовал.
chmod 600 "$ENV_FILE"

# Перезапуск Node-процесса: менеджер alwaysdata поднимет его заново.
pkill -f "$APP_DIR/server/dist/index.js" 2>/dev/null || true

echo "SETUP_OK"
