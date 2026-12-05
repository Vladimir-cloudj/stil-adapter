#!/bin/sh
# Выполняется на сервере alwaysdata после распаковки приложения.
# Создаёт постоянный каталог данных и server/.env (секрет генерируется на сервере).
set -eu

APP_DIR="$HOME/app"
DATA_DIR="$HOME/data"
ENV_FILE="$APP_DIR/server/.env"

mkdir -p "$DATA_DIR"

cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund

if [ ! -f "$ENV_FILE" ]; then
  umask 077
  JWT_SECRET_VALUE=$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")
  {
    echo "NODE_ENV=production"
    echo "JWT_SECRET=$JWT_SECRET_VALUE"
    echo "JWT_EXPIRES_IN=12h"
    echo "USERS_FILE=$DATA_DIR/users.json"
    echo "LLM_PROVIDER=mock"
    echo "VK_BOT_ENABLED=false"
    echo "DAILY_LIMIT=50"
    echo "MAX_WORDS=60"
    echo "MOCK_DELAY_MS=700"
  } > "$ENV_FILE"
  echo "created $ENV_FILE"
else
  echo "kept existing $ENV_FILE"
fi

# Перезапуск Node-процесса: сайт поднимется при следующем запросе.
pkill -f "$APP_DIR/server/dist/index.js" 2>/dev/null || true

echo "SETUP_OK"
