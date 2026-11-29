# Развёртывание Docker (этап 1)

Тестовая ветка. Не публикуйте сервис в интернет до реализации защищённых ссылок, SSO и проверки безопасности. Сейчас ссылки на MP4 требуют входа администратора; получатели писем без доступа администратора не смогут открыть видео.

1. Смонтируйте существующий экспорт NFS на Docker-хосте в режиме ro. Например: `mount -t nfs -o ro,hard NAS:/export /mnt/cms-records`. Не меняйте экспорт CMS Recorder. Убедитесь, что каталог spaces содержит UUID комнат и MP4, а UID 1000 может читать файлы.
2. Скопируйте .env.example в .env, замените все примеры адресов и пароли. SESSION_SECRET: openssl rand -hex 32. chmod 600 .env. CMS_ADMIN — отдельная учётная запись API. WEB_ADMIN_USER/PASS — локальный администратор. MongoDB пока использует root внутри приватной сети.
3. Создайте certs/server.crt (полная цепочка) и certs/server.key. Приватный ключ должен быть доступен UID 1000, но не другим пользователям. Дополнительные CA certs/root-ca.pem, intermediate-1.pem и intermediate-2.pem опциональны. TLS-проверка CMS API включена.
4. Проверьте mountpoint -q /mnt/cms-records, затем docker compose config --quiet и docker compose up -d --build. Docker-хост должен монтировать NFS до старта контейнера, в том числе после перезагрузки. Проверяйте docker compose logs -f app.
5. CDR_BIND_IP — IP интерфейса Docker-хоста, CDR_ALLOWED_IPS — фактические IP Call Bridge через запятую. Ограничьте TCP 5000 сетевым ACL; добавьте дополнительный HTTPS CDR Receiver, не удаляя существующие. При NAT проверьте реальный адрес источника.
6. WEB_BIND_IP по умолчанию localhost. Если Nginx расположен на другом сервере, укажите внутренний IP и ограничьте доступ ACL. Proxy_pass https://HOST:8443; проверяйте сертификат upstream, передавайте Host, X-Forwarded-Proto и Upgrade/Connection для Socket.IO. RECORDER_STORAGE_SERVER — внешний DNS без схемы. SMTP — доверенный внутренний relay TCP 25 без аутентификации/TLS.
7. AI_ENABLED=false по умолчанию. При true укажите доступные HTTP endpoint Whisper и Llama. Аудио извлекается в отдельный volume, оригиналы не переписываются.

Автоматическая очистка отключена; NFS смонтирован read-only. FastStart пока не выполняется, возможна задержка начала воспроизведения. Существующие записи не импортируются автоматически. Активные CDR и AI-очередь пока находятся в памяти. Не меняйте main до интеграционного теста.
