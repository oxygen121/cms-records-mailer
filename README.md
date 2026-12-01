# CMS Records

[![Release](https://img.shields.io/github/v/release/oxygen121/cms-records-mailer)](https://github.com/oxygen121/cms-records-mailer/releases)
[![CI](https://github.com/oxygen121/cms-records-mailer/actions/workflows/docker-ci.yml/badge.svg)](https://github.com/oxygen121/cms-records-mailer/actions/workflows/docker-ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache_2.0-blue.svg)](LICENSE)

**CMS Records** — локальный портал записей Cisco Meeting Server (CMS), автоматической транскрипции и подготовки протоколов совещаний. Развёртывается в собственной инфраструктуре; аудио и текст не требуется передавать облачным AI-сервисам.

Стабильный релиз — [v1.2.1](https://github.com/oxygen121/cms-records-mailer/releases/tag/v1.2.1). Для установки используйте тег релиза.

Проект основан на [ssv1907/cms-records-mailer](https://github.com/ssv1907/cms-records-mailer) (Sergey Sergeev), Apache-2.0. Исходная лицензия и уведомления об авторстве сохранены.

## Возможности

- Приём HTTPS CDR от Cisco CMS, мониторинг инфраструктуры и архив завершённых конференций.
- Постоянные защищённые ссылки, личный кабинет, Keycloak OIDC с PKCE, локальная учётная запись администратора, роли и доступ по подтверждённому email; выдача/отзыв доступа и опциональные гостевые ссылки.
- Просмотр и скачивание MP4, перемотка HTTP Range, локальный кеш оптимизированных MP4 с ограничением объёма и LRU. Оригинал всегда остаётся на NFS только для чтения.
- Локальная транскрипция whisper.cpp, временные метки, словарь терминов, Silero VAD и опциональный редактор пунктуации; отдельные исходная и нормализованная версии.
- CMS Events/CDR: наблюдаемое присутствие, активный говорящий, группировка подключений при известном URI, исключение служебного recorder, приблизительная атрибуция текста. Это не биометрическая идентификация по голосу.
- Протоколы llama.cpp, решения и поручения, выгрузка TXT/DOCX.
- Устойчивые очереди в MongoDB, промежуточные результаты, повторные попытки, прогресс, пауза, отмена, приоритет и повторная атрибуция без повторного ASR.
- Два уведомления по SMTP: готовность записи и AI-протокол (опционально). Адаптивные HTML-шаблоны с поддержкой Outlook, TLS/STARTTLS и AUTH.
- Русскоязычный адаптивный интерфейс, светлая/тёмная тема, журнал доступа, диагностика компонентов, SMTP, медиапотоков, AI, кеша и логов.
- Настраиваемое хранение, защита замком, ручное и массовое удаление данных **только из портала**, предварительный просмотр и аудит.

## Архитектура

~~~mermaid
flowchart LR
    CMS["Cisco CMS Call Bridge"] -->|"HTTPS CDR :5000"| APP["CMS Records / Node.js"]
    CMS <-->|"API + Events"| APP
    REC["Cisco Recorder"] -->|"Запись MP4"| NAS["NAS / NFS"]
    NAS -->|"Read-only"| APP
    APP <--> DB["MongoDB 8"]
    APP -->|"Локальный WAV"| ASR["whisper.cpp CPU"]
    APP -->|"Текст"| LLM["llama.cpp CPU"]
    APP --> CACHE["Локальный MP4-кеш"]
    APP --> SMTP["SMTP"]
    USER["Браузер"] <-->|"HTTPS :8443 / proxy :443"| APP
    USER <-->|"SSO"| KC["Keycloak"]
~~~

| Компонент | Назначение |
|---|---|
| app | Node.js 24, Express 5, Eta, Socket.IO, FFmpeg |
| mongodb | Данные, настройки, очереди и checkpoints |
| whisper | Опциональный локальный ASR, CPU |
| llama | Опциональный локальный LLM, CPU |
| NFS | Внешнее хранилище Cisco Recorder, RO |
| Keycloak / SMTP / Nginx | Внешние интеграции, Nginx опционален |

MongoDB и AI-порты не публикуются наружу в штатном Compose. Сервис физического удаления NFS отсутствует. Поддерживается один экземпляр приложения; сессии пока хранятся в памяти.

## Быстрый запуск

Требования: Linux (например AlmaLinux 9 или Ubuntu), Docker Engine и Compose v2+, NFS-клиент, HTTPS-сертификат, учётная запись CMS API, доступ к SMTP. Для локального CPU AI рекомендуем начать с 16 vCPU с AVX2 (AVX-512 полезен), 32 ГиБ RAM и достаточного локального SSD. Это ориентир, а не гарантия производительности.

~~~bash
git clone https://github.com/oxygen121/cms-records-mailer.git
cd cms-records-mailer
git switch --detach v1.2.1
cp .env.example .env
chmod 600 .env
openssl rand -hex 32
~~~

1. Смонтируйте существующий NFS-экспорт на хосте в режиме ro; каталог spaces должен содержать UUID комнат и MP4. UID 1000 должен читать файлы. Не форматируйте диски и не изменяйте экспорт Recorder.
2. Заполните .env по [.env.example](.env.example), замените все примеры и секреты. Укажите SESSION_SECRET длиной от 32 символов.
3. Поместите полную цепочку TLS в certs/server.crt и ключ в certs/server.key, доступный UID 1000. Настройте корпоративные CA при необходимости.
4. Настройте CDR Receiver на CMS: https://<адрес Docker-хоста>:5000/; ограничьте порт ACL и заполните CDR_ALLOWED_IPS реальными адресами Call Bridge.
5. Для прямого Web UI укажите RECORDER_STORAGE_SERVER=records.example.org:8443. Для внешнего HTTPS reverse proxy на 443 — records.example.org без порта. WEB_BIND_IP и CDR_BIND_IP должны соответствовать интерфейсам хоста.

~~~bash
findmnt -T /mnt/cms-records/spaces
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 app
~~~

По умолчанию AI выключен. Подробная инструкция: [Развёртывание и эксплуатация](docs/docker-ru.md).

## Локальный AI

Рекомендуемая CPU-конфигурация для русского языка:

| Модель | Файл / формат |
|---|---|
| Whisper Large V3 | ggml-large-v3-q5_0.bin, Q5_0 |
| Silero VAD | ggml-silero-v5.1.2.bin |
| Gemma 2 9B Instruct | llama.gguf, например Q4_K_M |

Модели скачиваются отдельно, лицензии моделей действуют независимо от Apache-2.0 проекта. Ссылки: [Whisper](https://huggingface.co/ggerganov/whisper.cpp), [Silero VAD](https://huggingface.co/ggml-org/whisper-vad), [Gemma 2](https://huggingface.co/google/gemma-2-9b-it).

~~~ini
AI_ENABLED=true
AI_MODELS_PATH=/var/lib/docker/cms-models
WHISPER_MODEL_FILE=ggml-large-v3-q5_0.bin
WHISPER_MODEL_NAME=large-v3-q5_0
WHISPER_THREADS=12
WHISPER_LANGUAGE=ru
WHISPER_VAD_ARGS="--vad-model /models/ggml-silero-v5.1.2.bin"
WHISPER_VAD_ENABLED=true
WHISPER_VAD_THRESHOLD=0.5
LLAMA_THREADS=12
LLAMA_CONTEXT=8192
AI_CHUNK_DURATION_SEC=180
WHISPER_TIMEOUT_MS=900000
LLAMA_TIMEOUT_MS=900000
~~~

~~~bash
docker compose -f compose.yaml -f compose.ai.yaml up -d --build
docker compose -f compose.yaml -f compose.ai.yaml ps
~~~

Образы whisper.cpp и llama.cpp задаются в .env. Плавающие теги main/server закрепляйте на проверенные digest для воспроизводимости. GPU не входит в штатный профиль. Настройки VAD, словаря и редактирования в MongoDB имеют приоритет над значениями по умолчанию из .env. Для смены модели завершите текущие задачи, пересоздайте соответствующий AI-контейнер и приложение; для сравнения результатов используйте полное повторное распознавание.

Whisper diagnostics показывает настроенный файл, а не подтверждённую идентичность загруженной модели. Проверяйте startup logs и команду контейнера. Для Llama при доступности используется /v1/models.

## Определение говорящих

Отдельный CPU-сервис Pyannote Community-1 с локальной моделью, без доступа к NFS, MongoDB и интернету. Анализирует полное аудио (до 4 часов), сопоставляет голосовые группы с наблюдениями CMS, использует анонимные номера при недостаточной уверенности. Никаких постоянных голосовых профилей. Выключен по умолчанию. [Инструкция](docs/pyannote.md).

## Хранение и безопасность

**NFS никогда не изменяется штатным приложением.** Fast Start включается отдельно и создаёт локальные копии. При удалении конференции удаляются содержимое архива, права, гостевые ссылки и связанные AI-данные; исходный MP4 остаётся неизменным. Минимальная отметка ID и хеш пути предотвращают повторный импорт.

| Настройка хранения | По умолчанию |
|---|---|
| Автоочистка архива и AI | Выключена |
| Защита новых записей | Включена |
| Архив и AI-данные | 365 дней при включённой очистке |
| Служебные TTL | 30 дней независимо от очистки архива |
| Аудит | 180 дней при включённой очистке |
| Кеш видео | 30 ГиБ, резерв 20 ГиБ (если включён) |

Новые записи защищены замком. Для удаления снимите защиту и дождитесь окончания AI/почты/передачи. Уже отправленные письма, бэкапы, старые непривязанные checkpoints и общие CMS-события не удаляются выборочно. Ограничения кеша не являются файловой квотой.

Перед внешней публикацией проверьте сертификаты, правила доступа, SSO, резервное копирование и безопасность. Используйте отдельную сеть, не публикуйте AI/MongoDB, не подключайте Docker socket. Роль Keycloak, а не просто совпадение email, необходима для входа. SMTP AUTH только через TLS. Сессии в MemoryStore, масштабирование и HA не заявлены.

## Обновление

**Если Pyannote уже включён**, используйте [обновление с тремя Compose-файлами](docs/pyannote.md#обновление-с-беты). Следующие команды предназначены для установки без Pyannote.

Если в RC8 был запущен старый сервис retention, сначала остановите и удалите **только этот контейнер**. Не запускайте старый compose.retention.yaml. Не заменяйте рабочий .env и не удаляйте volumes.

~~~bash
git fetch origin --tags && \
git switch --detach v1.2.1 && \
docker compose -f compose.yaml -f compose.ai.yaml up -d --build --force-recreate --no-deps app
docker compose exec app node -p "require('./package.json').version"
~~~

Перед обновлением завершите/приостановите AI-задачи и сделайте резервную копию MongoDB, .env и сертификатов. При использовании базового Compose без AI уберите -f compose.ai.yaml. Никаких миграций оригиналов на NFS не требуется.

## Документация и тесты

- [Полный список отличий от исходного форка](CHANGELOG.md)
- [Развёртывание, интеграции и эксплуатация](docs/docker-ru.md)
- [Изменения в 1.2.1](RELEASE_NOTES.md)
- [Пример Nginx](deploy/nginx.conf.example)

~~~bash
node --test tests/*.test.js
~~~

CI проверяет синтаксис, модульные тесты, Compose, запуск MongoDB и приложения, аутентифицированные страницы, почтовые шаблоны, мок AI API, реальные тестовые MP4/FFmpeg и HTTP Range, кеш, удаление данных портала без изменения исходного файла и доступ к логам. scripts/ci-smoke.sh перезаписывает .env и сертификаты, уничтожает тестовые volumes — запускать **только на изолированном CI runner**, не на рабочем сервере.

Реальные Keycloak/SMTP/CMS/NFS, качество атрибуции говорящих, разные версии Outlook и браузеры требуют отдельной приёмки. AI-протоколы могут содержать ошибки; проверяйте решения и поручения по записи.

## Лицензия

[Apache License 2.0](LICENSE). Форк [Sergey Sergeev / CMS Recording Manager](https://github.com/ssv1907/cms-records-mailer). Авторские уведомления исходного проекта сохранены. Cisco, Whisper, Llama и Gemma являются отдельными продуктами/проектами их правообладателей.

## Производительность AI

После успешной обработки карточка показывает время последней попытки и выполненных этапов. Диагностика показывает среднее время по видам задач для последних 20 измеренных записей. В библиотеке кнопка «Протокол» открывает готовый документ.
