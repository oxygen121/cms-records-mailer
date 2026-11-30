# Эксплуатация CMS Records 1.2.0

Актуальная инструкция для стабильного релиза. Старые инструкции этапов RC больше не применяются.

## 1. Хост и хранилище

Установите Docker Engine + Compose v2, NFS client (AlmaLinux: nfs-utils), git и curl. Для CPU AI ориентир 16 vCPU, 32 ГиБ RAM, AVX2/AVX-512; проверьте фактическую скорость на своих записях. Docker volumes (MongoDB, логи, AI temp, кеш) желательно хранить на SSD.

~~~bash
sudo mkdir -p /mnt/cms-records
sudo mount -t nfs -o ro,hard,nosuid,nodev,noexec,vers=4.2 nas.example.org:/export/Recording /mnt/cms-records
findmnt -T /mnt/cms-records/spaces
~~~

Подставьте реальный экспорт. При NFS 4.1/3 используйте поддерживаемую версию. Системное монтирование должно быть готово до старта Docker. UID 1000 читает MP4; запись в NFS не нужна. SELinux оставляйте enforcing, при необходимости разрешите контейнерам NFS согласно политике ОС; не используйте :Z на общем NFS.

## 2. Конфигурация и TLS

Скопируйте .env.example только при первой установке. Настройте NFS_SPACES_PATH=/mnt/cms-records/spaces и RECORDER_STORAGE_PATH=/mnt/records/spaces/. В штатном Compose внутренние порты WEB_PORT=8443 и CDR_PORT=5000 фиксированы в mapping и healthcheck.

RECORDER_STORAGE_SERVER — внешний HTTPS host[:port], без пути: records.example.org:8443 при прямом подключении или records.example.org через proxy 443. Используется также в ссылках, Origin-проверке и OIDC callback. WEB_BIND_IP/CDR_BIND_IP — реальные IP хоста. CDR_ALLOWED_IPS — список реальных IP Call Bridge, а не адреса пользователя.

certs/server.crt — полная цепочка, certs/server.key — ключ, доступный UID 1000. Внутренние доверенные CA добавляются согласно src/utils/tlsDispatcher.js (certs/root-ca.pem, intermediate-1.pem, intermediate-2.pem); TLS-проверка должна оставаться включённой. SESSION_SECRET создайте openssl rand -hex 32; пароль администратора и MongoDB замените. Штатная MongoDB использует заданного root-пользователя в закрытой сети; для отдельной БД настройте отдельные права и проверяйте необходимые индексы/команды collMod.

~~~bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 app
~~~

## 3. CMS CDR и Events

Добавьте дополнительный HTTPS CDR Receiver на Call Bridge: https://<CDR-IP>:5000/. Не удаляйте действующие receiver. Ограничьте порт сетевым ACL. Настройте CMS_SEED_URL, CMS_API_PORT и CMS_ADMIN/PASS; используйте фактический Web Admin порт, например 444/445. Recorder продолжает писать на прежний NAS.

Для наблюдения говорящих:

~~~ini
CMS_EVENTS_ENABLED=true
CMS_EVENTS_NODES=https://cms-01.example.org:444,https://cms-02.example.org:444
CMS_EVENTS_OFFSET_MS=0
CMS_EXCLUDED_PARTICIPANTS=recorder@example.org
~~~

Узлы должны быть доверенными HTTPS origins. Синхронизируйте NTP. Проверяйте состояние подписок, roster и неизвестные форматы в диагностике. Наблюдаемое присутствие и Active Speaker не идентифицируют голос. Метки сопоставляются с покрытием 60% для коротких и 90% для длинных сегментов, без присвоения при конкурирующих говорящих. Без CDR-времени с timezone, надежного roster или точных меток имена могут отсутствовать. Поправку CMS_EVENTS_OFFSET_MS задавать только после замера.

## 4. Keycloak и Nginx

Confidential OIDC client, Standard flow, PKCE S256, redirect URI https://<RECORDER_STORAGE_SERVER>/auth/callback. Scopes openid email profile, подтверждённый email; multivalued UserInfo mapper client roles в claim roles. OIDC_ISSUER=https://keycloak.example.org/realms/example, OIDC_CLIENT_ID и OIDC_CLIENT_SECRET. OIDC_ROLES_CLAIM=roles, OIDC_ADMIN_ROLE=records-admin, OIDC_USER_ROLE=records-user. Сохраняйте отдельный локальный admin. Проверяйте обычного пользователя, администратора и отсутствие роли. Доступ к записи зависит от ACL; email без роли недостаточен.

Пример Nginx: [deploy/nginx.conf.example](../deploy/nginx.conf.example). Установите TRUST_PROXY=true только за доверенным proxy и закройте прямой доступ к Web UI от недоверенных сетей. Передавайте Host, X-Forwarded-Proto, Socket.IO upgrade. Проверяйте TLS upstream. Не логируйте гостевые токены на proxy. Гостевые ссылки выключены по умолчанию, включение GUEST_LINKS_ENABLED=true требует оценки риска.

## 5. SMTP

Relay без AUTH:

~~~ini
SMTP_HOST=mail.example.org
SMTP_PORT=25
SMTP_TLS_MODE=none
SMTP_USER=
SMTP_PASS=
SMTP_FROM=records@example.org
SMTP_ADMINS=admin@example.org
~~~

Для AUTH используйте SMTP_TLS_MODE=starttls (обычно 587) или tls (обычно 465), SMTP_USER и SMTP_PASS вместе. При необходимости SMTP_CA_FILE и SMTP_TLS_SERVERNAME. Не отключайте проверку сертификата. AI_EMAIL_ENABLED=false отключает второе письмо; AI_EMAIL_TRANSCRIPT=false отключает TXT-вложение.

~~~bash
docker compose exec app node scripts/check-smtp.js
~~~

Диагностика также позволяет проверить SMTP и отправить тестовое письмо. При 535 проверяйте настройки relay, SMTP AUTH, формат логина и экранирование специальных символов .env. Не выводите пароль.

## 6. AI

Подготовьте отдельный каталог AI_MODELS_PATH. Скачайте ggml-large-v3-q5_0.bin из https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-q5_0.bin (опубликованный ранее SHA1 e6e2ed78495d403bef4b7cff42ef4aaadcfea8de), Silero из https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin и совместимую GGUF модель Llama, например Gemma 2 9B Instruct Q4_K_M, под именем llama.gguf. Проверьте контрольные суммы у источников и лицензию моделей. Том моделей RO.

Используйте .env настройки из README. Удалите дубли переменных. AI_CHUNK_DURATION_SEC=180, таймауты 900000 мс; при медленной обработке корректируйте по измерениям. Один CPU-профиль без GPU. Закрепите проверенные версии образов.

~~~bash
docker compose -f compose.yaml -f compose.ai.yaml up -d --build
docker compose -f compose.yaml -f compose.ai.yaml logs --tail=100 whisper
docker inspect "$(docker compose -f compose.yaml -f compose.ai.yaml ps -q whisper)" --format '{{json .Config.Cmd}}'
~~~

Настройки AI в UI: словарь до 1500 символов, VAD и порог, опциональный редактор пунктуации/регистра. Сохранённая конфигурация MongoDB имеет приоритет над .env. Пауза/отмена происходят после текущего запроса/этапа; продолжение использует checkpoints. Полное повторное ASR начинает новую ревизию. Старые записи без CMS Events не получат имена. Повторная атрибуция доступна при сохранённых сегментах; протокол может потребовать повторной генерации без ASR.

## 7. Видео и кеш

~~~ini
FASTSTART_ENABLED=true
FASTSTART_DIR=/app/optimized
FASTSTART_CACHE_MAX_GB=30
FASTSTART_MIN_FREE_GB=20
MEDIA_DEBUG=false
~~~

Один фоновый remux fMP4/late-moov без перекодирования. Готовые обычные MP4 пропускаются. Новые записи ставятся в очередь после архивации, старые — при открытии страницы. До готовности проигрывается оригинал; обновление страницы переключает на кеш. URL варианта сохраняет согласованность HTTP Range. При вытеснении варианта обновите страницу. Скачать — оригинал. Гостевые прямые ссылки — оригинал. Кеш имеет LRU и защиту активных/недавно использованных файлов, но не жёсткую квоту. Диагностика показывает 206, обрывы и реальные ошибки отдельно; время до заголовков измеряется на сервере.

## 8. Хранение и удаление

Система → Хранение данных. Сроки отсчитываются от даты записи. Автоочистка выключена, новые записи защищены. При включении автоматизации ранее накопленные незаблокированные записи тоже могут стать кандидатами. Сначала смотрите предварительный список. 0 — бессрочно для архива, AI и аудита; checkpoints и CMS Events имеют положительный TTL независимо от очистки архива.

Удаление AI сохраняет видео. Полное удаление убирает конференцию из портала, не меняя исходный файл NFS. Сохраняется минимальный ID/хеш для предотвращения повторного импорта. Требуются снятый замок и подтверждение. Активные задания блокируют удаление. Старые непривязанные checkpoints, общие CMS-события, письма, логи и бэкапы имеют отдельное хранение.

**Если ранее запускался RC8 retention, остановите и удалите только этот контейнер до обновления.** Параметры RETENTION_PHYSICAL_DELETE и RETENTION_RW_SPACES_PATH не используются; отдельного RW mount больше не требуется. Не запускайте старый worker. Старые незавершённые физические задания в RC9+ не выполняются, отмените их в UI.

## 9. Импорт и резервное копирование

~~~bash
docker compose exec app node scripts/import-recordings.js
docker compose exec app node scripts/import-recordings.js --apply
~~~

Первая команда — dry run. Импортирует только стабильные файлы старше суток в UUID-каталогах; записи без установленного владельца доступны администратору, письма/AI не запускаются автоматически. Перед apply проверьте список и права.

Регулярно сохраняйте MongoDB логическим бэкапом (mongodump совместимой версии, с аутентификацией), .env, TLS и конфигурацию proxy. Храните секреты и бэкапы в защищённом хранилище; проверяйте восстановление на отдельном окружении. NFS бэкапится отдельно владельцем NAS. Кеш и временные WAV не являются первичным хранилищем.

## 10. Обновление, диагностика и откат

Для установки с Pyannote используйте [отдельный порядок обновления](pyannote.md#обновление-с-беты). Команды ниже относятся к установке без Pyannote.

Остановите/приостановите AI, сделайте бэкап, убедитесь в наличии опубликованного тега. Не используйте docker compose down -v на рабочем сервере.

~~~bash
git fetch origin --tags && git switch --detach v1.2.0 && \
docker compose -f compose.yaml -f compose.ai.yaml up -d --build --force-recreate --no-deps app
docker compose exec app node -p "require('./package.json').version"
docker compose logs --tail=50 app
~~~

Если AI не используется — базовый Compose без overlay. Старые сообщения с двойными портами в файлах логов исчезнут только после ротации. Новые URL формируются отдельно для Web и CDR. Журнал UI читает до 512 КиБ ротационных app.log, маскирует известные секреты, доступен администраторам; это не полный stdout всех контейнеров.

Для отката RC9 можно переключиться на его тег и пересобрать app после проверки совместимости настроек и бэкапа. Не откатывайтесь на RC8 с физическим worker. Сессии памяти сбрасываются после рестарта. Поддерживается один app instance, без HA. Проверяйте реальные интеграции, браузер и Outlook отдельно от CI.

## 11. Просмотр протокола
Форматирование применяется при отображении сохранённого протокола; не требуется повторять AI. Кнопки DOCX/TXT в шапке, «Документ / Исходный текст», копирование и разворачивание. Разделы формируются только по существующим заголовкам, содержимое не переписывается. Сырой HTML и активные ссылки не выполняются. Форматы экспорта остаются прежними.

## 12. Мониторинг CMS
Группировка по адресам API и DNS, без предположений по номеру в имени Call Bridge. По умолчанию опрашиваются CMS_SEED_URL и CMS_EVENTS_NODES при CMS_EVENTS_ENABLED=true. При необходимости задайте CMS_HEALTH_NODES=https://cms-01.example.org:444,https://cms-02.example.org:444 (только доверенные HTTPS origins с реальным Web Admin портом). Неоднозначные компоненты не считаются узлами. Проверка system/status подтверждает ответ API, не медиатракт. Если компоненты не сопоставляются, проверьте DNS и адреса callBridges/<id>, webBridges и system/database. Статусы обновляются каждые 30 секунд; кнопка обновления перечитывает последний снимок. MongoDB не входит в счётчик CMS.

## 13. Временные конференции и транскрипция
Метаданные сохраняются из callStart и coSpace при начале записи. Если объект удалён, используется сохранённый снимок; ownerName из CDR только информационный. Администратор может изменить название и назначить владельца по подтверждённому email (старые ACL отзываются отдельно). Стандартные TXT/DOCX содержат те же имена, что Web UI. Raw TXT без имён. Внутренние разрывы до 2 секунд между одинаковыми наблюдениями обозначаются «по непрерывности»; конфликты и длинные пробелы не заполняются. Для уже обработанной записи нажмите «Переопределить говорящих»; полный ASR не требуется при наличии сегментов. При необходимости повторно сформируйте протокол без полного распознавания. Отсутствующие события прошлого восстановить нельзя.

## 14. Определение говорящих на CPU
См. [инструкцию](pyannote.md) для v1.2.0. По умолчанию отключён.
