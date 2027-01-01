# Стиль-Адаптер

[Демо](https://stil-adapter.alwaysdata.net/) • [API](API.md) • [ТЗ](Documents/ТЗ.txt) • [Решения](DECISIONS.md)

![Результат](docs/screenshots/06-result.png)

Веб-приложение для переписывания русского текста под нужный стиль с сохранением имён, чисел и фактов.

## Что умеет

- **3 пресета**: друзьям, начальству, соцсети
- **Гостевой режим**: 5 преобразований без регистрации на mock-провайдере
- **Проверка сущностей**: имена, числа и факты не теряются при переписывании
- **Два варианта** за один запрос с бейджами сохранности
- **GigaChat и OpenAI**: подключение через переменные окружения
- **Демо-режим**: работает без ключей через mock-провайдер
- **VK-бот**: `/stats` со сводкой запросов, токенов и p95 задержки ответа
- **Персистентность**: пользователи, лимиты и статистика переживают рестарт (JSON-файлы)
- **Приватность**: текст не логируется и не сохраняется

## Архитектура

```mermaid
graph LR
    A[Клиент React] -->|API| B[Express сервер]
    B --> C[Лимиты]
    C --> D[Промпт]
    D --> E[LLM провайдер]
    E --> F[Проверка сущностей]
    F -->|Ответ| A
```

**Стек**: TypeScript (строгий режим), React 18, Express 5, Vitest, Zod.

## Как запустить

```bash
npm install
npm run dev
```

Открыть http://localhost:5173

Для продакшена:

```bash
npm run build
npm start
```

### Docker

```bash
docker build -t stil-adapter .
docker run -p 3000:3000 \
  -e JWT_SECRET="$(openssl rand -hex 32)" \
  -v stil-data:/data \
  stil-adapter
```

Образ работает от непривилегированного пользователя; пользователи, лимиты и статистика хранятся
в томе `/data`. В production `JWT_SECRET` обязателен, без него контейнер не стартует.

## Настройка LLM

Создайте `server/.env`:

```env
# Демо-режим (без ключей)
LLM_PROVIDER=mock

# Или GigaChat
LLM_PROVIDER=gigachat
GIGACHAT_AUTH_KEY=your-key-here

# Или OpenAI
LLM_PROVIDER=openai
LLM_API_KEY=sk-...
```

Подробности: [API.md](API.md)

## Проверка

- **162 теста** (Vitest): конфиг, авторизация, лимиты, LLM, VK-бот, клиент
- **TypeScript strict mode**: типы на клиенте и сервере
- **CI/CD**: GitHub Actions — check:secrets, lint, typecheck, test, build

```bash
npm test              # запустить тесты
npm run typecheck     # проверить типы
npm run lint          # проверить стиль кода
npm run check:secrets # проверить, что секреты не попали в git
```

## Документация

- [API.md](API.md) — справочник API и настройки
- [DECISIONS.md](DECISIONS.md) — архитектурные решения
- [ASSUMPTIONS.md](ASSUMPTIONS.md) — принятые допущения
- [RUN-PRODUCTION.md](RUN-PRODUCTION.md) — production-запуск и деплой на alwaysdata
- [DEPLOY.md](DEPLOY.md) — заметки по деплою

## Ограничения учебного проекта

- Лимиты и статистика в JSON-файлах (`server/data/`, переживают рестарт; рассчитаны на один инстанс)
- Нет CSRF-защиты (JWT в localStorage)
- Нет rate limiting на уровне провайдера LLM
- Регистрация закрыта по умолчанию (`REGISTRATION_ENABLED=true` + опциональный `REGISTRATION_INVITE_CODE`)

Полный список: [ASSUMPTIONS.md](ASSUMPTIONS.md)

## Лицензия

[MIT](LICENSE)

---

**Автор**: Владимир  
**GitHub**: [Vladimir-cloudj/stil-adapter](https://github.com/Vladimir-cloudj/stil-adapter)