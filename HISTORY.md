# История разработки KotvukAI

Данный документ описывает процесс разработки платформы KotvukAI поэтапно — от первоначального анализа предметной области до финального деплоя с полным мониторингом. Каждый этап включает техническое описание, обоснование принятых решений и сложности, с которыми пришлось столкнуться.

---

## Этап 1. Анализ предметной области и исследование конкурентов

Разработка началась с глубокого изучения рынка криптовалютной аналитики. Были проанализированы ведущие платформы: TradingView (профессиональные графики, но платный доступ к расширенным индикаторам и множественным макетам), CoinGecko (агрегатор данных без трейдинговых инструментов), Binance Web (функционально, но перегружен), Coinigy, Cryptowatch и 3Commas. Для каждого конкурента составлена SWOT-матрица, выявлены сильные стороны (глубина данных у TradingView, масштаб агрегации CoinGecko) и слабые (отсутствие AI-ассистента, перегруженный интерфейс Binance, высокая стоимость подписок у Coinigy). Главный вывод: ни одна из платформ не совмещает технический анализ, AI-ассистента с самообучением и трекинг сделок в едином бесплатном интерфейсе.

На основе анализа была определена целевая аудитория: начинающие и средние трейдеры (6–18 месяцев опыта), которым нужен один инструмент вместо набора разрозненных сервисов. Составлен список из 47 user stories, из которых 28 вошли в MVP. Функции разделены на три уровня: Free (базовый доступ — 5 AI-запросов/день, основные графики), Pro (расширенные лимиты — 50 AI-запросов, все индикаторы), Premium (без ограничений, приоритетный доступ к AI).

Параллельно проведён анализ нефункциональных требований: real-time обновление цен требует WebSocket-архитектуру, AI-интеграция — надёжное API к языковой модели с fallback-стратегией, мобильная доступность — PWA с offline-кэшированием. Определены KPI для успешного проекта: время первого отклика < 500ms, WebSocket задержка < 100ms, uptime > 99.5%. Всё это сформировало архитектурные ограничения ещё до написания первой строки кода.

---

## Этап 2. Проектирование архитектуры и обоснование выбора стека

Выбор фронтенд-фреймворка: React 18 выбран над Next.js, Vue 3 и Svelte. Next.js избыточен — проект является SPA без требований к SSR и SEO (торговый инструмент не индексируется поисковиками). Vue 3 рассматривался серьёзно (более простой learning curve), но React выигрывает по размеру экосистемы и количеству production-ready компонентов для финансовых дашбордов. Svelte отклонён из-за меньшей зрелости экосистемы графиковых библиотек. Vite 5 как сборщик — значительно быстрее CRA (Create React App): HMR работает за 50ms против 2–3 секунд у Webpack, cold start за 300ms. Решение использовать Vite оказалось критическим — при 50+ компонентах разница в DX (Developer Experience) колоссальная.

Бэкенд: Node.js + Express.js выбран над Fastify, NestJS и Python/FastAPI. Express — наиболее зрелый фреймворк с самой широкой экосистемой middleware. Fastify быстрее на бенчмарках, но для проекта с ~15 роутами разница несущественна. NestJS слишком opinionated для дипломной работы — декораторы и DI контейнер добавляют сложность без практической выгоды при таком масштабе. Python/FastAPI рассматривался для AI-части, но использование единого языка (JavaScript) для frontend и backend упрощает кодовую базу и позволяет шарить типы/валидацию.

Архитектура разделена на три слоя: routes (HTTP handlers — тонкие контроллеры), services (бизнес-логика — индикаторы, WebSocket, signal checker), utils (вспомогательные функции — логирование, криптография, ключи API). Принцип: `server.js` только запускает HTTP сервер, `app.js` содержит Express-конфигурацию с middleware pipeline — тесты импортируют `app.js` напрямую без поднятия HTTP сервера. Это обеспечивает полную тестируемость без race conditions на портах.

---

## Этап 3. Проектирование схемы базы данных

Выбор СУБД: PostgreSQL (через Neon.tech) выбран над SQLite и MongoDB. PostgreSQL — production-стандарт с полной поддержкой ACID, отличной масштабируемостью и богатым функционалом. Neon.tech предоставляет serverless PostgreSQL с автоматическим масштабированием, connection pooling и щедрым free tier. Для дипломного проекта, который может перерасти в production, PostgreSQL обеспечивает надёжную основу: поддержка одновременных подключений через connection pool, индексы, внешние ключи, транзакции. MongoDB отклонён — реляционная структура данных (пользователи → сделки → сигналы) естественно ложится на SQL. SQLite отклонён из-за ограничений при concurrent access и отсутствии возможности масштабирования.

Спроектировано 8 таблиц. `users`: id (SERIAL PRIMARY KEY), email (UNIQUE), name, password_hash, plan (Free/Pro/Premium), is_admin (INTEGER), two_factor_enabled, two_factor_secret, two_factor_backup_codes, two_factor_verified_at, created_at (TIMESTAMP). `trades`: привязка к user_id (FOREIGN KEY), тип (long/short), entry_price, tp, sl, close_price, pnl, status (open/closed), opened_at, closed_at. `alerts`: user_id, pair, condition, value, message, status (active/triggered), created_at, triggered_at. `watchlist`: user_id + pair (UNIQUE constraint для предотвращения дубликатов). `signal_results`: pair, direction, entry_price, tp_price, sl_price, result (pending/tp_hit/sl_hit/timeout), actual_price, ai_analysis, ai_reflection, confidence, coin_score, accuracy_score, created_at, resolved_at. `settings`: key-value хранилище для глобальных настроек (key UNIQUE).

Database helper functions реализованы в `config/database.js`: `query()` — базовый запрос с логированием slow queries (>100ms), `getOne()` — получение одной строки, `getMany()` — получение массива строк, `insert()` — вставка с RETURNING, `update()` — обновление с WHERE, `deleteRows()` — удаление, `transaction()` — выполнение в транзакции с автоматическим rollback при ошибке. Connection pool настроен на max 20 клиентов, idle timeout 30 секунд, connection timeout 10 секунд.

Индексы: `CREATE INDEX idx_users_email ON users(email)`, `CREATE INDEX idx_trades_user_id ON trades(user_id)`, `CREATE INDEX idx_alerts_user_id ON alerts(user_id)`, `CREATE INDEX idx_watchlist_user_id ON watchlist(user_id)`, `CREATE INDEX idx_signal_results_created_at ON signal_results(created_at)`. Без индексов даже 1000 сделок дают заметную задержку при фильтрации по пользователю — индексы снижают время запроса с ~15ms до <1ms. UNIQUE constraint на `(pair, user_id)` в watchlist предотвращает дублирование без дополнительной проверки в коде.

---

## Этап 4. Система аутентификации и авторизации

Реализована JWT-схема с двумя токенами: access token (время жизни 24 часа, используется для каждого API запроса) и refresh token (30 дней, используется только для обновления access token). Разные секреты для обоих токенов (`JWT_SECRET` и `JWT_REFRESH_SECRET`) — компрометация одного не влияет на другой. В payload access token включается `{ userId, role, type: 'access' }`, в refresh — `{ userId, type: 'refresh' }`. Проверка `payload.type !== 'refresh'` в authMiddleware предотвращает атаку подстановки refresh token вместо access token.

Пароли хешируются bcrypt с cost factor 12 (баланс между безопасностью и производительностью — ~250–300ms на хеширование). Cost factor 10 считается минимально безопасным, 12 обеспечивает запас на 3–5 лет прогресса GPU. Реализована миграция с legacy SHA-256 хешей: при входе пользователя с SHA-256 хешем система проверяет пароль по SHA-256, затем автоматически перехеширует в bcrypt без участия пользователя. Функция `needsRehash()` проверяет наличие bcrypt-префикса `$2b$` или `$2a$` — если нет, пароль считается legacy.

Middleware архитектура строится по принципу "мягкой" аутентификации: `authMiddleware` всегда вызывает `next()`, просто устанавливая или не устанавливая `req.user` и `req.userId`. Это позволяет некоторым роутам (health check, market data) работать для анонимных пользователей. Когда нужна жёсткая проверка — добавляется `requireAuth` (возвращает 401 если нет `req.user`) или `requireAdmin` (проверяет `req.user.role === 'admin'`). Такая двухуровневая схема гибче, чем единый обязательный guard.

Защита от brute force: rate limiting на `/api/auth/login` — 5 попыток за 15 минут с одного IP. Реализовано через in-memory Map с автоматическим сбросом счётчика. При превышении — HTTP 429 с сообщением о времени до разблокировки. Logout реализован на клиенте (удаление токена из localStorage), серверная инвалидация JWT не реализована (потребовала бы blacklist в Redis — избыточно для масштаба проекта).

---

## Этап 5. Ядро бэкенда: Express, middleware pipeline, обработка ошибок

`app.js` — центральная точка конфигурации Express. Pipeline middleware выполняется в строгом порядке: `cors()` → `express.json()` → `metricsMiddleware` → `authMiddleware` → маршруты → static files → catch-all. Порядок критичен: CORS должен быть до любого обработчика, метрики — до аутентификации (чтобы считать и неавторизованные запросы), auth — до маршрутов.

CORS настроен с `app.use(cors())` — разрешает все origins. Для production рекомендуется whitelist, но при разработке фронтенд может запускаться на разных портах (5173 для Vite dev, 3000 при сборке). JSON body parser по умолчанию ограничен 100kb — достаточно для AI промптов и торговых данных, предотвращает DoS через огромные payloads.

Маршрутизация: 15 роутеров подключены через `app.use('/api/...', require('./routes/...'))`. Каждый файл экспортирует Express Router — это обеспечивает изоляцию и возможность тестировать роуты по отдельности. Naming convention: `/api/auth` для аутентификации, `/api/ai` для AI-функций, `/api/trades` для сделок и т.д. Static serving: Express проверяет наличие `frontend/dist/index.html`, при отсутствии — возвращает 404 с инструкцией запустить build. Catch-all `app.get('*')` обеспечивает работу client-side routing (React Router или кастомный).

Логирование: Winston logger (`utils/logger.js`) с двумя транспортами — console (для разработки, цветной вывод) и file (для production, JSON формат в `logs/app.log`). Log levels: error, warn, info, debug. Все необработанные ошибки перехватываются через `process.on('uncaughtException')` и `process.on('unhandledRejection')` — логируются и не роняют процесс.

---

## Этап 6. Интеграция рыночных данных через Binance API

Binance REST API используется как основной источник рыночных данных. Реализовано 6 проксируемых endpoints: `/api/klines` (свечные данные, до 1000 свечей за запрос), `/api/ticker24h` (24-часовая статистика по всем парам), `/api/ticker/:symbol` (одиночный тикер), `/api/depth/:symbol` (стакан заявок, 100 уровней), `/api/trades/:symbol` (последние сделки), `/api/heatmap` (агрегированные данные для тепловой карты).

Ключевая проблема — rate limiting Binance API: 1200 запросов/минуту на IP. При 50 одновременных пользователях, каждый из которых обновляет данные каждые 10 секунд, легко достичь лимита. Решение — in-memory кэширование с различным TTL: `ticker24h` кэшируется 10 секунд (часто запрашивается, данные меняются медленно), `heatmap` — 30 секунд (агрегация 50+ пар), одиночные тикеры — 5 секунд. Реализовано через Map с timestamp: `if (Date.now() - cache.timestamp < TTL) return cache.data`. При cache miss — реальный запрос к Binance, результат сохраняется.

Обработка ошибок Binance API: HTTP 429 (rate limit exceeded) — возвращаем клиенту 503 с Retry-After. HTTP 451 (IP ban) — логируем critical alert. Timeout (>5s) — возвращаем 504 с cached данными если доступны. Binance иногда возвращает JSON-массивы вместо объектов (например, klines) — все ответы проверяются через `Array.isArray()` перед обработкой.

Whitelist из 44 разрешённых торговых пар (BTCUSDT, ETHUSDT, BNBUSDT, ..., GALAUSDT) реализован в AI endpoint. Это не только UX-решение (показываем только ликвидные пары), но и мера безопасности: предотвращает HTTP parameter injection в URL запросов к Binance. Без whitelist злоумышленник мог бы подставить `symbol=BTCUSDT&limit=1000&injected=true` и изменить поведение запроса.

---

## Этап 7. Реализация алгоритмов технических индикаторов с нуля

Технический анализ реализован полностью с нуля в `backend/services/indicators.js` без использования библиотек типа `technicalindicators` или `talib`. Это принципиальное решение для дипломной работы — демонстрирует понимание математических основ, а не умение вызывать готовые функции.

**EMA (Exponential Moving Average)** — экспоненциальное скользящее среднее. Множитель сглаживания `k = 2 / (period + 1)`: для EMA(9) k=0.2, для EMA(200) k=0.01. Первое значение инициализируется как SMA первых N свечей, каждое последующее: `EMA = price × k + EMA_prev × (1 - k)`. Реализованы `computeEMA()` (возвращает одно текущее значение) и `computeEMASeries()` (возвращает массив значений для отрисовки на графике). Периоды: 9 (краткосрочный тренд), 21 (среднесрочный), 50 (трендовый), 200 (долгосрочный). Пересечение EMA9/EMA21 — базовый сигнал (Golden Cross / Death Cross).

**RSI (Relative Strength Index)** — реализован по методу Wilder (не Simple Moving Average, что является частой ошибкой). Первый RSI считается через простое среднее gains/losses за 14 периодов. Далее используется сглаживание Wilder: `avg_gain = (prev_avg_gain × 13 + current_gain) / 14`. Формула: `RSI = 100 - 100 / (1 + RS)`, где `RS = avg_gain / avg_loss`. Разница между Wilder и SMA методами может достигать 5–10 пунктов RSI — критично при торговле по уровням 30/70. Обработка edge case: если avg_loss = 0 (монотонный рост), RSI = 100; если avg_gain = 0, RSI = 0.

**MACD (Moving Average Convergence Divergence)** — разность EMA(12) и EMA(26). Signal line — EMA(9) от MACD line. Гистограмма — `MACD - Signal`. Функция `computeMACD()` возвращает объект `{ macd, signal, histogram }`. `computeMACDSeries()` возвращает массив для графика с тремя series. Интерпретация: пересечение MACD и Signal снизу вверх — бычий сигнал, сверху вниз — медвежий. Гистограмма > 0 и растёт — усиление бычьего импульса.

**Bollinger Bands** — полосы волатильности. Средняя полоса — SMA(20). Стандартное отклонение считается как population std (делитель N, не N-1), что является стандартной практикой для скользящих окон фиксированного размера. Верхняя и нижняя полосы: `SMA ± (2 × σ)`. Множитель 2 — стандарт Боллинджера, покрывает ~95% ценовых колебаний. Сужение полос (Bollinger Squeeze) — предвестник сильного движения. Выход цены за полосу — потенциальный сигнал разворота или пробоя.

---

## Этап 8. WebSocket система реального времени

Real-time ценовые данные реализованы через двойной WebSocket: серверный (подключение к Binance Stream) и клиентский (раздача данных браузерам через ws библиотеку).

**Binance Stream**: подключение к `wss://stream.binance.com:9443/stream` с подпиской на combined stream из 10 основных пар (`btcusdt@ticker`, `ethusdt@ticker`, ...). Combined stream позволяет получать данные по всем парам через одно соединение вместо 10 отдельных (Binance ограничивает 5 соединений на IP). При разрыве — автопереподключение через 5 секунд с очисткой предыдущего таймера reconnect. Пинг/понг фреймы обрабатываются автоматически библиотекой ws.

**Серверный broadcast**: `ws.Server` прикреплён к HTTP серверу (share port). При подключении нового клиента — немедленная отправка snapshot текущих цен (`type: 'snapshot'`, объект {symbol: {price, change}}). Это устраняет "пустой экран" — клиент видит цены мгновенно, не дожидаясь следующего тика от Binance (может быть до 1 секунды). При каждом обновлении от Binance — итерация по `wss.clients` с проверкой `readyState === WebSocket.OPEN`, отправка JSON с типом `price`.

**Frontend**: React hook `useWebSocket.js` с reconnect стратегией (3 секунды между попытками, максимум 10 попыток). При unmount — cleanup (close соединение, очистить reconnect таймер). Возвращает Map `prices: { [symbol]: { price, change24h } }`. Используется в DashboardPanel (тикер топ-10 монет), ChartsPanel (текущая цена на графике), ScreenerPanel (живое обновление таблицы). Оптимизация: `useRef` для хранения WebSocket instance — предотвращает пересоздание при каждом ре-рендере.

Архитектурное преимущество: сервер держит одно соединение с Binance и раздаёт данные N клиентам. При 100 клиентах это 1 внешний WS вместо 100 — на порядок меньше нагрузка на внешний API и сеть.

---

## Этап 9. AI-интеграция: Groq, LLaMA и промпт-инженерия

Выбор AI-провайдера: Groq выбран над OpenAI, Anthropic, Ollama. OpenAI — дорого ($2-6 за 1M токенов GPT-4), Anthropic аналогично. Ollama (локальный inference) — требует GPU, что невозможно на обычном VPS. Groq предоставляет бесплатный tier с высокой скоростью inference (LPU архитектура, >500 tokens/sec) — идеально для дипломного проекта. Модель: `llama-3.3-70b-versatile` — баланс между качеством (70B параметров) и скоростью. Fallback-стратегия: при rate limit (429) — переключение на следующий API-ключ из пула (15 ключей, round-robin ротация).

Система ротации ключей (`utils/groqKeys.js`): 15 API-ключей загружаются из переменных окружения (`GROQ_API_KEY`, `GROQ_API_KEY_2`, ..., `GROQ_API_KEY_15`). Round-robin счётчик `currentKeyIndex` инкрементируется при каждом вызове `getGroqKey()`. Это распределяет нагрузку между ключами: при Groq лимите 30 запросов/минуту на ключ, 15 ключей дают 450 запросов/минуту суммарно. Модуль экспортирует `getGroqKey()` и `GROQ_MODEL` — все файлы, обращающиеся к Groq (ai.js, news.js, dashboard.js, signalChecker.js), используют единую точку конфигурации.

Промпт-инженерия для анализа актива — многотаймфреймовый подход. Система запрашивает klines по 6 таймфреймам (5m, 15m, 1h, 4h, 1d, 1w), вычисляет индикаторы для каждого (RSI, EMA9/21/50/200, MACD), определяет согласие таймфреймов (все бычьи = сильный сигнал, разногласие = осторожность). Добавляется BTC-контекст (корреляция с основным активом), Fear & Greed Index. Промпт структурирован в 5 секций с жёстким форматом ответа: Общий Анализ (тренд, уверенность, оценка), Анализ по TF, Торговый Сигнал (direction, entry, TP, SL), Анализ Рисков, Ключевые Факторы.

Парсинг ответа: regex-extraction для структурированных данных. `confidence` извлекается через `/[Уу]веренность[:\s]*(\d{1,3})\s*%/i`, `coinScore` через `/[Оо]ценка\s*монеты[:\s]*(\d{1,2})\s*\/\s*10/i`, TP/SL через `/Take\s*Profit[:\s]*\$?([\d,.]+)/i`. Fallback регулярки для разных форматов ответа (модель не всегда точно следует формату). Извлечённые данные сохраняются в БД для трекинга и self-learning.

---

## Этап 10. Self-learning сигнальная система с обратной связью

Ключевая оригинальная разработка — четырёхфазная петля обратной связи для самообучения AI сигналов. Это не fine-tuning модели, а prompt-level learning через историю результатов.

**Фаза 1 — Генерация**: пользователь запрашивает анализ. Система собирает контекст: 6 TF индикаторов, BTC корреляция, FNG, рыночные данные. К промпту добавляется "self-learning" блок — последние 10 сигналов с результатами (`tp_hit` ✅, `sl_hit` ❌, `timeout` ⏰) и AI-рефлексиями. Groq возвращает анализ, из которого парсятся direction/TP/SL/confidence. Сигнал сохраняется в `signal_results` со статусом `pending`.

**Фаза 2 — Трекинг** (`signalChecker.js`, каждые 60 секунд): загружает все `pending` сигналы, запрашивает текущие цены с Binance (`/api/v3/ticker/price`). Для LONG сигналов: `currentPrice >= tp_price` → `tp_hit`, `currentPrice <= sl_price` → `sl_hit`. Для SHORT — инвертированная логика. При истечении 24 часов без достижения TP/SL — `timeout`. Accuracy score: tp_hit=100, timeout=50, sl_hit=0.

**Фаза 3 — Резолюция и scoring**: при достижении результата обновляется запись в БД с `actual_price`, `accuracy_score`, `resolved_at`. На дашборде отображается общая accuracy (процент tp_hit от всех разрешённых сигналов) и лучший сигнал дня.

**Фаза 4 — AI рефлексия**: после резолюции вызывается `generateReflection(signalId)`. Формируется промпт: "Ты дал сигнал LONG по BTCUSDT @ $97000, TP $99000, SL $95000. Результат: SL сработал. Проанализируй почему." Groq возвращает 3–4 предложения рефлексии, которые сохраняются в `ai_reflection`. При следующих запросах анализа того же актива — рефлексии включаются в контекст промпта, давая модели "память" о прошлых ошибках.

---

## Этап 11. Завершение REST API: 15 маршрутов, rate limiting, безопасность

Полный перечень маршрутов: `/api/auth` (register, login, refresh, me), `/api/admin` (users CRUD, plan management), `/api/ai` (analyze, chat, usage), `/api/trades` (CRUD с PnL), `/api/alerts` (создание, удаление, проверка), `/api/watchlist` (добавление/удаление пар), `/api/whale` (стакан, крупные сделки), `/api/news` (лента, AI-саммари), `/api/signals` (история, статистика), `/api/dashboard` (агрегированная статистика, рекомендация дня), `/api/settings` (глобальные настройки), `/api/onchain` (Glassnode метрики), `/api/export` (PDF генерация), `/api/download-project` (скачивание исходников), `/api/market` (прокси Binance).

Rate limiting реализован дифференцированно по планам и типу endpoint. AI endpoints: Free — 5 запросов/день, Pro — 50, Premium — без ограничений. Счётчик `dailyAiUsage` хранится in-memory как Map `{ [userId_date]: count }`. При превышении — HTTP 429 с телом `{ error: 'limit', used, limit }`. Login — 5 попыток/15 минут по IP. Общий rate limit не реализован (Express trust proxy + rate-limiter-flexible не обязательны при текущей нагрузке).

Каждый route файл изолирован и не зависит от других. Middleware chain на маршруте: `authMiddleware` (мягкая) → специфические guards (`requireAuth`, `checkAiLimit`). Error handling: каждый handler обёрнут в try/catch, возвращает `{ error: message }` с соответствующим HTTP статусом. Общий error handler в Express не используется — каждый роут обрабатывает свои ошибки локально (проще отлаживать).

---

## Этап 12. Фронтенд-архитектура: контексты, роутинг, тема

Архитектура фронтенда строится на трёх React Context провайдерах, вложенных в строгом порядке: `ThemeProvider → LangProvider → AuthProvider → App`. Порядок вложенности важен: AuthProvider может использовать lang для локализации ошибок.

**ThemeContext** — полная цветовая система с 27 CSS-переменными для dark и light тем. Каждая тема определяет: `background` (#0a0a0f / #f5f5f5), `cardBg`, `border`, `text`, `textSecondary`, `textMuted`, `accent` (amber-500), `inputBg`, `blueBg`, `red`, `redBg`, `tableBorder`, `scrollTrack`, `scrollThumb`. Переключение темы: одна функция `toggleTheme()`, состояние в localStorage (`kotvukai_theme`), применяется мгновенно через CSS variables на `:root`. Критическое решение — использовать CSS variables (не styled-components или Tailwind dark:) — это обеспечивает переключение без пересчёта стилей React-компонентов.

**LangContext** — система интернационализации. Файл `i18n.js` содержит ~400 строковых ключей для RU и EN. Функция `t(key)` возвращает перевод с fallback на ключ: `translations[lang]?.[key] || key`. Язык сохраняется в localStorage (`kotvukai_lang`), переключается в runtime без перезагрузки. Все текстовые элементы интерфейса используют `t()` — от кнопок до заголовков графиков. Подход проще, чем react-i18next (нет namespace, нет plural forms), но достаточен для двуязычного приложения.

**AuthContext** — управление сессией. При инициализации проверяет localStorage на токен, валидирует через `GET /api/auth/me`. `authFetch()` — обёртка над fetch с прозрачным обновлением токена: при HTTP 401 → `POST /api/auth/refresh` с refresh token → сохранить новый access token → повторить оригинальный запрос. При неудаче refresh — `logout()` (очистка tokens, redirect на landing). Состояние: `{ user, loading, login, logout, register, authFetch }`.

Routing реализован без react-router (экономия ~40kb bundle). Состояние `activePanel` в App.jsx, рендеринг через маппинг объекта `{ dashboard: DashboardPanel, charts: ChartsPanel, ... }`. Анимация переходов — `AnimatePresence` + `motion.div` из Framer Motion: fade + slide-up, duration 200ms.

---

## Этап 13. Dashboard панель: живые цены, FNG, AI-рекомендация

Dashboard — первый экран после логина, отображает агрегированную статистику и ключевые метрики.

**Верхний блок (Stats Cards)**: Total PnL (сумма прибыли/убытков по закрытым сделкам), Signal Accuracy (процент tp_hit из всех разрешённых сигналов), Total Signals (общее количество), Best Signal Today (лучший сигнал с максимальным accuracy_score за текущий день). Данные загружаются одним запросом `GET /api/dashboard` — бэкенд агрегирует 4 SQL-запроса и 2 внешних API вызова (Binance для top mover, Alternative.me для FNG) в один ответ. Это сокращает количество HTTP запросов от клиента с 6 до 1.

**Fear & Greed Index**: виджет с анимированным полукругом (SVG arc + animated needle). Значение 0-100 с цветовой шкалой: 0-25 красный (Extreme Fear), 25-50 оранжевый (Fear), 50-75 зелёный (Greed), 75-100 тёмно-зелёный (Extreme Greed). Данные с Alternative.me API, кэшируются на бэкенде 60 секунд.

**AI Рекомендация дня**: виджет запрашивает `GET /api/dashboard/recommendation` — бэкенд отправляет в Groq промпт "Дай одно короткое предложение — рекомендацию дня для трейдера. Максимум 15 слов." Результат отображается в карточке с иконкой 🤖. Temperature 0.8 — чуть более креативные рекомендации каждый день.

**Live Prices Ticker**: горизонтальная полоса с 10 основными парами, цены обновляются через WebSocket в реальном времени. Каждая пара: символ, цена, 24h change (зелёный/красный). При клике — переход на Charts панель с выбранным активом. Анимация изменения цены: flash-эффект (зелёная/красная подсветка на 500ms) при обновлении.

---

## Этап 14. Charts панель: TradingView Lightweight Charts, инструменты рисования, Fibonacci

Charts — наиболее технически сложный компонент фронтенда, ~1200 строк кода.

**TradingView Lightweight Charts**: выбрана как open-source альтернатива полноценному TradingView Widget (который требует iframe и ограничивает кастомизацию). Lightweight Charts — canvas-based рендеринг, поддержка candlestick, line, area, histogram серий. Конфигурация: тёмная тема (#0a0a0f background, #2a2a3e gridlines), crosshair (точное значение на hover), шкала времени с локализацией.

**10 торговых пар × 7 таймфреймов**: при переключении пары или TF — запрос `/api/klines?symbol=X&interval=Y&limit=200`. Данные трансформируются из формата Binance `[timestamp, open, high, low, close, volume]` в формат LW Charts `{ time, open, high, low, close }`. Volume отображается как отдельная histogram серия внизу с зелёными (close > open) и красными (close < open) барами.

**Инструменты рисования** — реализованы кастомно поверх LW Charts (библиотека не имеет встроенных drawing tools). Горизонтальная линия: клик на графике → `chart.addPriceLine({ price, color, lineWidth, lineStyle })`. Трендлиния: два клика (начальная и конечная точки) → SVG overlay поверх canvas. Уровни Fibonacci: два клика (High и Low) → автоматический расчёт и отрисовка уровней 0%, 23.6%, 38.2%, 50%, 61.8%, 78.6%, 100% с цветовым кодированием и ценовыми метками.

Все рисунки сохраняются в localStorage по составному ключу `drawings_${symbol}_${interval}` — при возврате к паре/TF рисунки восстанавливаются. Кнопка "Очистить" удаляет все рисунки для текущей пары. Индикаторы (EMA, RSI, MACD, Bollinger) вычисляются на клиенте из загруженных klines данных, отображаются как дополнительные series (линии для EMA, отдельная панель для RSI/MACD).

---

## Этап 15. Торговые панели: Trades, Alerts, Screener

**Trades Panel** — управление виртуальными сделками с P&L трекингом. Форма создания: символ, тип (Long/Short), размер, цена входа, TP, SL. Список открытых сделок с live P&L (обновляется через WebSocket цены). При закрытии — расчёт PnL: `(exit - entry) × size` для Long, `(entry - exit) × size` для Short. Таблица закрытых сделок с сортировкой по дате, PnL, символу. Цветовое кодирование: зелёный фон для прибыльных, красный для убыточных. Фильтрация: All/Long Only/Short Only, поиск по символу. Итоговая статистика: Total PnL, Win Rate, Best/Worst Trade, Average PnL.

**Alerts Panel** — ценовые алерты с аудио-уведомлениями. Создание: символ, целевая цена, направление (above/below). `alertChecker.js` запускается каждые 30 секунд, проверяет все активные алерты против текущих цен. При срабатывании: обновление статуса `triggered = 1`, отправка WebSocket нотификации клиенту, проигрывание звука через Web Audio API. Звуковой сигнал: `OscillatorNode` с частотой 880Hz (A5), длительность 200ms, gain 0.3 (не оглушительно). `useRef` для отслеживания уже прозвучавших алертов — предотвращает повторное воспроизведение при ре-рендере.

**Screener Panel** — таблица всех поддерживаемых пар (40+) с live данными. Колонки: Symbol, Price, 24h Change, Volume, RSI(14), EMA Status (bullish/bearish на основе EMA9 vs EMA21). Сортировка по любой колонке (клик на заголовок). Фильтр по % изменению: показать только >+5%, <-5% и т.д. Мини-sparkline SVG без внешних библиотек: 50 точек, polyline, масштабирование по min/max. Sparkline рисуется через `useMemo` — пересчёт только при изменении данных. Поиск в реальном времени с debounce 300ms.

---

## Этап 16. Аналитические панели: Heatmap, Whale Tracker, On-chain, News

**Heatmap Panel** — визуализация изменения цен за 24h для 50 пар. Каждая ячейка — прямоугольник с размером пропорциональным объёму, цвет от ярко-красного (-10%) через серый (0%) до ярко-зелёного (+10%). Реализовано через CSS Grid с dynamic sizing: `gridTemplateColumns: repeat(auto-fill, minmax(80px, 1fr))`. При наведении — tooltip с точными данными (цена, change, volume).

**Whale Panel** — визуализация стакана заявок и крупных сделок. Order book: bids и asks отображаются как горизонтальные прогресс-бары с шириной пропорциональной объёму. Соотношение Buy/Sell volume в процентах. Лента крупных сделок (>$100k BTC equivalent): автообновление каждые 15 секунд через Binance `/api/v3/aggTrades`, цветовое кодирование (зелёный = taker buy, красный = taker sell). Анализ: если buy volume > 60% — "Whale accumulation detected".

**On-chain Panel** — метрики Glassnode (при наличии API ключа): Active Addresses (активность сети), Hash Rate (безопасность), NVT Ratio (переоценённость), MVRV (прибыльность холдеров), SOPR (прибыльность продающих), Exchange Inflow/Outflow (приток/отток с бирж). Кэширование 5 минут. При отсутствии API ключа — информативное сообщение с ссылкой на Glassnode.

**News Panel** — агрегатор крипто-новостей с AI-саммари. Лента от CryptoCompare API (до 30 новостей). Каждая новость: заголовок, источник, время, категории. Кнопка "AI Summary" — отправляет заголовок и body в Groq, возвращает краткое содержание на 2-3 предложения с ключевыми выводами и потенциальным влиянием на рынок. Язык саммари переключается (RU/EN) в зависимости от настроек LangContext.

---

## Этап 17. PWA, экспорт данных и аудио-алерты

**Progressive Web App**: `service-worker.js` с двумя стратегиями кэширования. Cache-first для статических ресурсов (JS/CSS бандлы, иконки, шрифты) — максимальная скорость загрузки. Network-first для API запросов — актуальные данные приоритетнее, при отсутствии сети — отображение последнего кэша с индикатором "Offline mode". Lifecycle: при install — precache критических ресурсов (index.html, main.js, main.css); при activate — удаление старых версий кэша (имя содержит версию); `skipWaiting()` для немедленного обновления.

Манифест (`manifest.json`): `"display": "standalone"`, `"theme_color": "#0a0a0f"`, иконки 192×192 и 512×512. На мобильных устройствах — полноэкранный режим без browser chrome, кнопка "Add to Home Screen". Start URL: `/` с навигацией `standalone`.

**PDF экспорт** (`/api/export/trades`): бэкенд генерирует PDF через PDFKit. Заголовок с логотипом и датой, таблица сделок с чередующимися строками (alternating row colors для читаемости). Прибыльные сделки — зелёный текст, убыточные — красный. Итоговая строка: Total PnL, Win Rate, количество сделок. Content-Disposition: attachment, MIME type application/pdf. Клиент получает blob, создаёт Object URL, инициирует download без промежуточного сохранения на сервере.

**Аудио-алерты**: реализовано через Web Audio API — нулевые зависимости, нативно в браузере. Функция `beep()` создаёт `AudioContext`, `OscillatorNode` (square wave, 880Hz), `GainNode` (volume 0.3), подключает цепочку oscillator → gain → destination. Длительность 200ms через `oscillator.stop(audioCtx.currentTime + 0.2)`. Try/catch для Safari (требует user gesture для первого AudioContext). Отслеживание воспроизведённых алертов через `useRef<Set>` — один алерт не звучит дважды.

---

## Этап 18. Тестирование: 130+ тест-кейсов, изолированная среда

**Backend тесты** (Jest + Supertest): 11 тестовых файлов, 130+ тест-кейсов. Архитектура тестирования: каждый файл работает с изолированной SQLite базой — уникальное имя через `process.pid + Date.now()` гарантирует отсутствие конфликтов при параллельном запуске. `tests/setup.js` предоставляет `createTestUser(overrides)` — создаёт пользователя с предсказуемыми данными, возвращает `{ user, token }`.

**Покрытие по модулям**: `auth.test.js` — JWT roundtrip (create → verify), tamper detection (изменённый payload → 401), refresh flow (access expired → refresh → new access), bcrypt (hash → compare), registration validation. `indicators.test.js` — edge cases: пустой массив klines → graceful null, монотонный рост (RSI должен → 100), flat данные (Bollinger width → 0), недостаточно данных (14 свечей для RSI = минимум). `trades.test.js` — PnL расчёт для long (positive, negative), short (positive, negative), edge case нулевой size.

`alerts.test.js` — создание, проверка trigger (above/below), повторный trigger (не должен), удаление. `admin.test.js` — RBAC (обычный пользователь → 403, admin → 200), защита от самоудаления (admin не может удалить сам себя), управление планами. `signals.test.js` — полный lifecycle (create → pending → check → resolve → reflection). `export.test.js` — Content-Type application/pdf, buffer не пустой. `ai-news-onchain.test.js` — mock Groq API, проверка prompt формирования.

**Frontend тесты** (Vitest + Testing Library): `AuthContext.test.jsx` — начальное состояние (user=null, loading=true), загрузка из token (fetch mock → user object), очистка при expired token. `App.test.jsx` — рендер landing page при отсутствии аутентификации, наличие ключевых элементов. Общий подход: модульное тестирование (unit) для логики, интеграционное (integration) для API → DB → Response.

---

## Этап 19. DevOps: Kubernetes, CI/CD, Prometheus, Grafana, ELK

**GitHub Actions CI/CD**: два workflow. `ci.yml` (на каждый push и PR): checkout → setup Node.js 20 → `npm ci` backend + frontend → ESLint lint → Jest тесты → Vite build → Snyk security scan (проверка зависимостей на CVE). `deploy.yml` (на push в main): SSH через `appleboy/ssh-action`, на сервере: `git pull` → `npm ci --production` → `npx vite build` → `pm2 restart kotvukai`. Секреты (SSH key, host, Snyk token) хранятся в GitHub Secrets. Build time ~2 минуты.

**Kubernetes манифесты** (`infra/k8s/`): `deployment.yml` — 1 реплика (SQLite не поддерживает параллельную запись из нескольких pod). Resource limits: requests CPU 250m / Memory 256Mi, limits CPU 500m / Memory 512Mi. Liveness probe: `GET /api/health` каждые 30s, threshold 3 (три неудачных проверки → restart). Readiness probe: каждые 10s (pod принимает трафик только когда ready). `service.yml` — ClusterIP, port 3000 → targetPort 3000. `secrets.yml` — шаблон для JWT_SECRET, API ключей через `secretKeyRef` — секреты не хранятся в образе.

**Prometheus + Grafana** (`infra/docker-compose.monitoring.yml`): Prometheus scrape каждые 10s с endpoint `/metrics` (защищён `requireAdmin`). Метрики: `http_requests_total` (counter, labels: method, route, status), `http_request_duration_seconds` (histogram, 9 buckets от 5ms до 5000ms), default Node.js метрики (heap used/total, CPU seconds, event loop lag, active handles). Grafana dashboard: RPS graph, latency percentiles (p50/p95/p99), error rate (5xx / total), memory usage trend. Retention: 30 дней.

**ELK стек** (`infra/docker-compose.elk.yml`): Elasticsearch для хранения и поиска логов, Logstash для приёма (TCP/UDP 5000) и обработки (парсинг JSON, добавление тегов severity/app), Kibana для визуализации. Winston logger на бэкенде отправляет JSON логи в Logstash. Индексы: `kotvukai-logs-YYYY.MM.DD` с автоматической ротацией. Kibana позволяет искать по любому полю (userId, route, error message), строить графики ошибок по времени. Velero — ежедневный backup Kubernetes ресурсов и PV snapshots в 02:00 UTC, retention 30 дней.

---

## Этап 20. Финальная полировка, документация и запуск

**start.bat** — скрипт для запуска проекта одной командой на Windows. Открывает два терминала: backend (`cd backend && npm start`) и frontend (`cd frontend && npm run dev`). Для production: `cd backend && node server.js` (фронтенд собран и раздаётся через Express static). Проверяет наличие `.env` файла, при отсутствии — создаёт из `.env.example`.

**README.md** — структурированная документация проекта. Секции: Overview (описание, скриншоты), Architecture (диаграмма компонентов), Tech Stack (с обоснованием), Quick Start (3 шага), API Reference (все 15 endpoints с примерами curl), Environment Variables (таблица с описаниями), Testing (как запустить, coverage), Deployment (Docker, K8s, manual). Badge-ы: CI status, test coverage, license.

**Code review исправления**: после написания основного кода проведён self-review по checklist. Найдено и исправлено: утечка памяти в WebSocket (не закрывался Binance stream при 0 подключённых клиентов), SQL injection потенциал в одном dynamic query (заменён на prepared statement), отсутствие sanitization в trade notes (добавлен escape HTML), незащищённый admin endpoint `/api/admin/stats` (добавлен `requireAdmin`), race condition при concurrent signal check (добавлен mutex через flag переменную).

**Performance оптимизация**: Vite build с code splitting — initial bundle ~180kb gzipped (React + основные компоненты), lazy-loaded chunks для тяжёлых панелей (Charts ~90kb, AI ~40kb). Tree shaking удаляет неиспользуемый код из Framer Motion (~60kb savings). Lighthouse score: Performance 92, Accessibility 88, Best Practices 95, PWA 100. Финальный результат: полнофункциональная криптовалютная аналитическая платформа с 15 панелями, AI-ассистентом с самообучением, real-time данными и production-ready инфраструктурой.

---

## Этап 21. Phase 1 Upgrade: Multi-Model AI, PostgreSQL, 2FA

Значительное обновление платформы, включающее переход на PostgreSQL, внедрение системы из 3 AI моделей с load balancing, и добавление двухфакторной аутентификации.

**Миграция на PostgreSQL**: SQLite заменён на PostgreSQL через Neon.tech. Причины: необходимость production-ready решения, поддержка concurrent connections, возможность масштабирования. `database.js` полностью переписан: вместо синхронного `better-sqlite3` используется асинхронный `pg` с connection pool. Helper functions: `query()`, `getOne()`, `getMany()`, `insert()`, `update()`, `deleteRows()`, `transaction()`. Все SQL запросы в routes и services обновлены с `?` плейсхолдеров на `$1, $2, ...` параметризованные запросы PostgreSQL. Добавлены колонки для 2FA: `two_factor_enabled`, `two_factor_secret`, `two_factor_backup_codes`, `two_factor_verified_at`.

**Multi-Model AI Load Balancer** (`utils/groqKeys.js`): вместо одной модели используются три специализированные группы. Kimi K2 (`moonshotai/kimi-k2-instruct-0905`, 5 ключей) — для глубокого анализа и backtesting, 1T параметров MoE. DeepSeek R1 (`deepseek-r1-distill-llama-70b`, 5 ключей) — для reasoning и стратегий, специализирован на логических выводах. Qwen 3 32B (`qwen/qwen3-32b`, 5 ключей) — для быстрых сигналов и чата, очень быстрый отклик. Round-robin ротация внутри каждой группы, автоматический fallback на следующую группу при rate limit (429). Специализированные методы: `deepAnalysis()`, `reasoningAnalysis()`, `quickAnalysis()`, `chat()`, `analyzeBacktestResults()`, `selfAnalysis()`. Статистика использования по каждой модели.

**Двухфакторная аутентификация** (`utils/twoFactor.js`): реализация TOTP (Time-based One-Time Password), совместимая с Google Authenticator и Authy. `generateSecret()` — создание уникального секрета, `generateOtpAuthUrl()` — URL для QR кода, `verifyTOTP()` — проверка кода с window ±1 (допуск на рассинхронизацию времени). Backup codes: генерация 10 одноразовых кодов, хеширование bcrypt, возможность регенерации. Endpoints: `/api/auth/2fa/setup`, `/api/auth/2fa/verify`, `/api/auth/2fa/disable`, `/api/auth/2fa/status`, `/api/auth/2fa/backup-codes`. Login flow: если 2FA включен — возврат `requiresTwoFactor: true`, клиент отправляет `totpCode` или `backupCode`.

**Rate Limiting для входа**: защита от brute force атак на `/api/auth/login`. In-memory Map с подсчётом попыток по IP: 5 попыток за 15 минут. При превышении — HTTP 429 с временем до разблокировки. Автоматическая очистка истёкших записей каждую минуту через `setInterval`. Успешный вход сбрасывает счётчик.

**Обновление .env.example**: добавлены переменные для 15 Groq API ключей (`GROQ_KEY_KIMI_1-5`, `GROQ_KEY_DEEPSEEK_1-5`, `GROQ_KEY_QWEN_1-5`), `DATABASE_URL` для PostgreSQL, настройки 2FA и rate limiting. Документация по назначению каждой группы ключей.

---

## Этап 22. Phase 2: Backtesting Engine

Реализация полноценного движка для тестирования торговых стратегий на исторических данных.

**Historical Data Loader**: загрузка свечей (klines) с Binance API через REST endpoint `/api/v3/klines`. Поддержка всех таймфреймов: 1m, 5m, 15m, 1h, 4h, 1d. Автоматический расчёт лимита свечей в зависимости от периода (до 1000 свечей за запрос). Трансформация данных в унифицированный формат `{ timestamp, open, high, low, close, volume }`.

**Technical Indicators**: расчёт индикаторов полностью с нуля без внешних библиотек. EMA (Exponential Moving Average) с множителем сглаживания `k = 2/(period+1)`, поддержка периодов 9/21/50/200. RSI (Relative Strength Index) по методу Wilder с периодом 14. MACD с линиями MACD/Signal/Histogram. Bollinger Bands с периодом 20 и стандартным отклонением 2. ATR (Average True Range) для расчёта волатильности. Support/Resistance с кластеризацией близких уровней.

**5 Встроенных стратегий**:

| Стратегия | Описание | Сигнал |
|-----------|----------|--------|
| **EMA Crossover** | Пересечение EMA9 и EMA21 | BUY при бычьем пересечении, SELL при медвежьем |
| **RSI Reversal** | Выход из зон перекупленности/перепроданности | BUY при RSI > 30 после < 30, SELL при RSI < 70 после > 70 |
| **MACD Signal** | Пересечение MACD и сигнальной линии | BUY при гистограмме > 0, SELL при < 0 |
| **Bollinger Breakout** | Пробой ценой полос Боллинджера | BUY при пробое верхней, SELL при пробое нижней |
| **Support/Resistance** | Отскок от ключевых уровней | BUY от поддержки, SELL от сопротивления |

**Trade Simulator**: симуляция сделок с учётом комиссий Binance (0.1%), slippage (0.05%), и leverage. Расчёт размера позиции на основе риска (2% от капитала). Автоматическое выставление Stop Loss и Take Profit. Закрытие по таймауту (24 часа).

**Performance Metrics**: Win Rate, ROI, Profit Factor, Sharpe Ratio (annualized), Maximum Drawdown, Average Win/Loss, Total Fees, Holding Time. График эквити для визуализации результатов.

**AI Analysis Integration**: анализ результатов бэктеста через Kimi K2 с рекомендациями по оптимизации параметров стратегии.

---

## Этап 23. Phase 2: AI Trading Bots с Self-Analysis

Создание автоматических торговых ботов с возможностью самоанализа и адаптации параметров.

**Bot Management**: CRUD операции через API. Лимит 5 ботов на пользователя. Минимальный капитал $100, максимальный leverage 10x. Валидация стратегии через начальный backtest.

**Bot Execution**: автоматическое выполнение торговых сигналов. Проверка сигналов каждую минуту. Открытие позиций при обнаружении нового сигнала. Закрытие по TP/SL или reverse signal. Интеграция с Binance API для получения актуальных цен.

**Self-Analysis**: анализ истории сделок каждые 24 часа. Kimi K2 анализ паттернов ошибок и успешных сделок. Автоматическое извлечение рекомендаций по оптимизации. Применение оптимизаций (если включено autoOptimize).

**Database Schema**: таблица `trading_bots` с полями `id, user_id, name, symbol, strategy, params, capital, leverage, status, total_trades, win_rate, roi, last_run, created_at`.

---

## Этап 24. Phase 2: Telegram Bot

Интеграция с Telegram для уведомлений и управления платформой через команды.

**Bot Token**: `8796942514:AAFutrZbFwWDPmpi4wftEowyTtmd_9edre0`

**Команды бота**:

| Команда | Описание |
|---------|----------|
| `/start` | Регистрация и приветствие |
| `/help` | Справка по командам |
| `/price BTCUSDT` | Текущая цена и 24h изменение |
| `/signal BTCUSDT` | Быстрый AI сигнал |
| `/analyze BTCUSDT` | Глубокий анализ с индикаторами |
| `/backtest BTCUSDT ema_cross` | Запуск бэктеста |
| `/alerts` | Список активных алертов |
| `/trades` | Открытые сделки |
| `/watchlist` | Ваш вотчлист |
| `/settings` | Настройки уведомлений |
| `/subscribe` | Включить уведомления |
| `/unsubscribe` | Выключить уведомления |

**Notification Types**: сработавшие алерты, новые AI сигналы, закрытые сделки, результаты бэктестов. Форматирование сообщений с HTML разметкой и эмодзи.

**Architecture**: polling-based updates через Telegram API. Хранение chat_id в памяти и БД. Rate limiting для broadcast сообщений.
