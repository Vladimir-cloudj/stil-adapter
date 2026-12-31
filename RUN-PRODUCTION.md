# Инструкции по запуску production-версии

## Быстрый старт

### 1. Сборка

```bash
npm run build
```

Соберёт сервер и клиент в production-режиме.

### 2. Запуск

```bash
npm start
```

Сервер запустится на http://localhost:3000

### 3. Проверка

Откройте в браузере: **http://localhost:3000**

Вы увидите экран логина с кнопкой «Попробовать без регистрации».

---

## Что проверить

### Гостевой режим

1. Нажмите **«Попробовать без регистрации»**
2. Введите текст (1-60 слов)
3. Выберите пресет и настройки
4. Нажмите **«Преобразовать»**
5. Повторите 5 раз — на 6-й раз появится сообщение о лимите

### Регистрация

Самостоятельная регистрация по умолчанию **закрыта** (`REGISTRATION_ENABLED=false`), кнопка «Зарегистрироваться» скрыта.
Чтобы включить её в `server/.env`:

```env
REGISTRATION_ENABLED=true
# опционально — регистрация только по инвайт-коду
REGISTRATION_INVITE_CODE=ваш-секретный-код
```

После включения: нажмите «Зарегистрироваться», создайте аккаунт (логин 3–32 символа, пароль 6+ символов; при заданном коде — введите инвайт-код), войдите. Лимит: 50 запросов в день.

### Тестовые пользователи

Для быстрой проверки:
- **Логин:** Max
- **Пароль:** Max12345

---

## Переменные окружения

Создайте файл `server/.env`:

```env
#JWT_SECRET=your-secret-here  # Обязательно для production!

# LLM провайдер
LLM_PROVIDER=mock  # или gigachat, или openai

# Для GigaChat (если выбран gigachat)
GIGACHAT_AUTH_KEY=your-key-here

# Для OpenAI (если выбран openai)
LLM_API_KEY=sk-...

# Регистрация (по умолчанию закрыта)
REGISTRATION_ENABLED=false
# REGISTRATION_INVITE_CODE=секретный-код

# Лимиты
DAILY_LIMIT=50
GUEST_DAILY_LIMIT=5
MAX_WORDS=60
```

---

## Production-деплой

### alwaysdata

Деплой на https://stil-adapter.alwaysdata.net выполняется скриптами из `deploy/alwaysdata/`:

1. Один раз создайте SSH-ключ и добавьте его в панель alwaysdata (Advanced → SSH keys):
   ```bash
   bash deploy/alwaysdata/01-ssh-key.sh ВАШ_АККАУНТ
   ```
2. Соберите проект и загрузите его:
   ```bash
   bash deploy/alwaysdata/02-deploy.sh
   ```
   Скрипт запускает `npm ci` и `npm run build`, загружает `server/dist`, `client/dist`, `server/certs`, манифест `package.json` + `package-lock.json` и `remote-setup.sh`, затем на сервере ставит только прод-зависимости (`npm ci --omit=dev`).
3. `remote-setup.sh` на сервере создаёт `server/.env` (с `JWT_SECRET`, сгенерированным на сервере) и перезапускает процесс. Секреты не печатаются и в репозиторий не попадают.
4. В панели alwaysdata: Web → Sites → редактировать сайт:
   - Type: Node.js
   - Command: `node /home/АККАУНТ/app/server/dist/index.js`
   - Working directory: `/home/АККАУНТ/app/server`
   - PORT: 8100 (остальные переменные уже в `server/.env`)

Аккаунт, SSH-алиас и путь к ключу можно переопределить:

```bash
ACCOUNT=stil-adapter \
SSH_ALIAS=stil-adapter@ssh-stil-adapter.alwaysdata.net \
SSH_KEY="$HOME/.ssh/alwaysdata_ed25519" \
bash deploy/alwaysdata/02-deploy.sh
```

Скрипт сохраняет существующий `server/.env` в `~/data` на время замены `~/app` и возвращает его
обратно. На сервере устанавливаются только прод-зависимости (~7 МБ), npm-кэш удаляется после
установки. Если `server/.env` ещё нет, он создаётся с `LLM_PROVIDER=` (авто-выбор: GigaChat при
наличии ключа в окружении панели, иначе mock).

### Другой хостинг

1. Собрать: `npm run build`
2. Запустить: `npm start`
3. Убедиться, что `NODE_ENV=production` и `JWT_SECRET` заданы

---

## Проверка работоспособности

### Health check

```bash
curl http://localhost:3000/api/health
```

Ожидаемый ответ:
```json
{
  "status": "ok",
  "provider": "mock",
  "mock": true,
  "limits": {
    "dailyLimit": 50,
    "maxWords": 60
  },
  "registration": {
    "enabled": false,
    "requiresInvite": false
  }
}
```

### Тесты

```bash
npm test
```

Должны пройти все 157 тестов.

Перед коммитом/пушем также проверяйте, что в репозиторий не попали секреты:

```bash
npm run check:secrets
```

---

## Логи

Сервер логирует в stdout в формате JSON:

```json
{
  "time": "2026-12-30T07:23:17.344Z",
  "level": "info",
  "event": "server_started",
  "port": 3000,
  "llmProvider": "mock",
  "dailyLimit": 50
}
```

Текст пользователя **не логируется** — только метаданные.

---

## Остановка

Нажмите **Ctrl+C** в терминале с сервером.

Сервер корректно завершится (graceful shutdown):
1. Остановит VK-бота
2. Закроет HTTP-сервер
3. Завершит процесс

---

## Проблемы?

### Порт 3000 занят

```bash
# Найти процесс
netstat -ano | findstr :3000  # Windows
lsof -i :3000                  # Linux/Mac

# Убить процесс
taskkill /PID <PID> /F  # Windows
kill -9 <PID>            # Linux/Mac
```

### JWT_SECRET не задан

В production сервер не запустится без `JWT_SECRET`. Создайте `server/.env`:

```env
JWT_SECRET=your-random-64-char-hex-string
```

Сгенерировать секрет:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

**Готово! Проект можно деплоить.**