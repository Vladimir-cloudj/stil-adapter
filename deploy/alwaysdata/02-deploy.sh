#!/usr/bin/env bash
set -euo pipefail

# ---------- НАСТРОЙКИ (можно переопределить переменными окружения) ----------
ACCOUNT="${ACCOUNT:-stil-adapter}"
# Host из ~/.ssh/config, который создаёт 01-ssh-key.sh, или user@host.
SSH_ALIAS="${SSH_ALIAS:-alwaysdata}"
# Необязательный путь к приватному ключу (например, ~/.ssh/alwaysdata_ed25519).
SSH_KEY="${SSH_KEY:-}"
REMOTE_APP="/home/${ACCOUNT}/app"
REMOTE_DATA="/home/${ACCOUNT}/data"
# ---------------------------------------------------------------------------

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$REPO_ROOT"

SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=20)
if [ -n "$SSH_KEY" ]; then
  SSH_OPTS+=(-i "$SSH_KEY" -o IdentitiesOnly=yes)
fi

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }

say "1/6 Локальная сборка"
npm ci
npm run build

[ -d "server/dist" ] || { echo "ОШИБКА: нет server/dist"; exit 1; }
[ -d "client/dist" ] || { echo "ОШИБКА: нет client/dist"; exit 1; }
[ -f "client/dist/index.html" ] || { echo "ОШИБКА: нет client/dist/index.html"; exit 1; }

say "2/6 Проверка SSH (ключ настраивается deploy/alwaysdata/01-ssh-key.sh)"
ssh "${SSH_OPTS[@]}" "$SSH_ALIAS" 'echo connected' >/dev/null

say "3/6 Папка для данных users.json"
ssh "${SSH_OPTS[@]}" "$SSH_ALIAS" "mkdir -p '$REMOTE_DATA' && chmod 700 '$REMOTE_DATA'"

say "4/6 Загрузка кода"
# Сохраняем существующий server/.env вне $REMOTE_APP, чтобы не потерять
# настроенные на сервере секреты (файл не читается и не печатается).
ssh "${SSH_OPTS[@]}" "$SSH_ALIAS" \
    "if [ -f '$REMOTE_APP/server/.env' ]; then cp -p '$REMOTE_APP/server/.env' '$REMOTE_DATA/server.env.bak' && chmod 600 '$REMOTE_DATA/server.env.bak'; fi; rm -rf '$REMOTE_APP' && mkdir -p '$REMOTE_APP'"

tar -czf - \
    server/dist \
    client/dist \
    server/certs | ssh "${SSH_OPTS[@]}" "$SSH_ALIAS" "tar -xzf - -C '$REMOTE_APP'"

ssh "${SSH_OPTS[@]}" "$SSH_ALIAS" \
    "if [ -f '$REMOTE_DATA/server.env.bak' ]; then cp -p '$REMOTE_DATA/server.env.bak' '$REMOTE_APP/server/.env' && chmod 600 '$REMOTE_APP/server/.env' && rm -f '$REMOTE_DATA/server.env.bak'; fi"

say "5/6 Манифест и установка прод-зависимостей"
# package.json + package-lock.json кладём в корень приложения: node server/dist/index.js
# находит node_modules в $REMOTE_APP/node_modules.
scp "${SSH_OPTS[@]}" \
    "$SCRIPT_DIR/package.json" \
    "$SCRIPT_DIR/package-lock.json" \
    "$SCRIPT_DIR/remote-setup.sh" \
    "$SSH_ALIAS:$REMOTE_APP/"
ssh "${SSH_OPTS[@]}" "$SSH_ALIAS" "sh '$REMOTE_APP/remote-setup.sh'"

say "6/6 Готово!"
echo
echo "Скрипт remote-setup.sh создал server/.env (JWT_SECRET генерируется на сервере,"
echo "секрет не печатается и не хранится в репозитории)."
echo
echo "В панели alwaysdata: Web → Sites → редактировать сайт →"
echo "  Type: Node.js"
echo "  Command: node /home/$ACCOUNT/app/server/dist/index.js"
echo "  Working directory: /home/$ACCOUNT/app/server"
echo "  PORT=8100 (остальные переменные уже в server/.env)"
echo
echo "Нажми Restart."
echo "Сайт: https://${ACCOUNT}.alwaysdata.net"
