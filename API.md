# API

Базовый префикс: `/api`. Все ответы — JSON. Авторизация — `Authorization: Bearer <token>`.

## Ошибки

Единый формат:

```json
{ "error": "код", "message": "текст для пользователя" }
```

| HTTP | `error` | Когда |
|------|---------|-------|
| 400 | `validation` | неверные параметры запроса |
| 400 | `invalid_json` | тело запроса — некорректный JSON |
| 400 | `empty_input` | пустой текст или только пробелы |
| 400 | `too_long` | больше `MAX_WORDS` слов |
| 413 | `payload_too_large` | тело запроса больше лимита (32 КБ) |
| 401 | `invalid_credentials` | неверный логин или пароль |
| 401 | `unauthorized` | нет/просрочен токен |
| 409 | `username_taken` | логин уже занят при регистрации |
| 429 | `limit_exceeded` | исчерпан дневной лимит |
| 502 | `provider_error` | сбой LLM-провайдера / невалидный ответ |
| 504 | `timeout` | превышен таймаут LLM |
| 500 | `internal` | внутренняя ошибка |

Тексты пользователя в ответах об ошибках не повторяются.

---

## GET /api/health

Публичный. Статус сервера и активный LLM-провайдер.

```json
{
  "status": "ok",
  "provider": "gigachat:GigaChat-2",
  "mock": false,
  "limits": { "dailyLimit": 50, "maxWords": 60 }
}
```

`provider` принимает значения:

| Значение | Провайдер |
|---|---|
| `mock` | встроенный демо-провайдер (`mock: true`) |
| `gigachat:<модель>` | GigaChat API |
| `openai-compatible:<модель>` | любой OpenAI-совместимый API |

`mock: true` — клиент показывает пометку о демо-режиме.

---

## POST /api/auth/register

Регистрация нового пользователя. Токен не выдаётся: после успеха клиент возвращает на экран входа.

```json
{ "username": "Anna", "password": "anna12345" }
```

Успех `201`:

```json
{ "user": { "username": "Anna" } }
```

Правила:

- логин — 3–32 символа: буквы, цифры, точка, дефис, подчёркивание;
- логин уникален без учёта регистра;
- пароль — от 6 до 128 символов.

Ошибки:

- `400 validation` — неверный формат логина или пароля;
- `409 username_taken` — логин уже занят.

Зарегистрированные пользователи сохраняются в `server/data/users.json` в виде bcrypt-хешей.

---

## POST /api/auth/login

```json
{ "username": "Max", "password": "Max12345" }
```

Успех `200`:

```json
{
  "token": "eyJhbGciOi...",
  "user": { "username": "Max" },
  "limit": { "limit": 50, "used": 0, "remaining": 50, "resetAt": "2026-12-03T00:00:00.000Z" }
}
```

Логин без учёта регистра. Неверная пара → `401 invalid_credentials`.

---

## GET /api/auth/me

Требует токен. Восстановление сессии на клиенте.

```json
{
  "user": { "username": "Max" },
  "limit": { "limit": 50, "used": 3, "remaining": 47, "resetAt": "2026-12-03T00:00:00.000Z" }
}
```

---

## GET /api/limit

Требует токен. Текущий счётчик.

```json
{ "limit": { "limit": 50, "used": 3, "remaining": 47, "resetAt": "2026-12-03T00:00:00.000Z" } }
```

---

## POST /api/transform

Требует токен. Основная операция: 2 варианта текста.

Запрос:

```json
{
  "text": "Встреча с Анной в 15:00, бюджет 500 ₽.",
  "preset": "friends",
  "tone": "friendly",
  "lengthMode": "same",
  "formality": 40,
  "factsMode": "preserve"
}
```

| Поле | Значения |
|------|----------|
| `text` | 1–60 слов (иначе `400`) |
| `preset` | `friends` \| `boss` \| `social` \| `diary` |
| `tone` | `friendly` \| `neutral` \| `strict` |
| `lengthMode` | `shorter` \| `same` \| `longer` |
| `formality` | целое 0–100 |
| `factsMode` | `preserve` \| `reformat` |

Успех `200`:

```json
{
  "variants": [
    {
      "id": 1,
      "text": "Привет! Встреча с Анной в 15:00, бюджет 500 ₽.",
      "entities": [
        { "type": "number", "value": "15:00", "preserved": true },
        { "type": "number", "value": "500 ₽", "preserved": true },
        { "type": "name", "value": "Анной", "preserved": true },
        { "type": "fact", "value": "Встреча с Анной в 15:00", "preserved": true }
      ]
    },
    { "id": 2, "text": "...", "entities": [] }
  ],
  "limit": { "limit": 50, "used": 1, "remaining": 49, "resetAt": "2026-12-03T00:00:00.000Z" }
}
```

Поведение:

- попытка списывается **до** вызова LLM;
- при `504`/`502` попытка возвращается (`limit.used` не растёт);
- `429` возвращает текущий `limit` и время сброса;
- повторная генерация — это новый запрос и новая попытка.

Для GigaChat причины `502` в логе (`reason`) различаются:
`oauth_401`, `tls_certificate`, `rate_limited`, `payment_required`, `forbidden`,
`invalid_params`, `invalid_format`, `truncated_response`, `network`.
Ключ авторизации и токен в лог не попадают.

---

## Переменные окружения

См. `.env.example`. Ключи LLM и `JWT_SECRET` используются только на сервере.
