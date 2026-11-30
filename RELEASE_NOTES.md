# CMS Records 1.0.0-rc.2

Первый тестовый выпуск fork. Не для продуктивной эксплуатации до проверки на целевой инфраструктуре.

- Docker Compose, read-only NFS, MongoDB, постоянные очереди и импорт.
- Постоянные ссылки, Keycloak, роли, фотографии и ACL.
- Личный кабинет, плеер, TXT/DOCX, SMTP AUTH/STARTTLS/TLS, диагностика и повтор задач.
- Опциональные CPU AI, гостевые ссылки и FastStart cache (оба отключены по умолчанию).
- Локальные UI зависимости в Docker, пример Nginx.

Ограничения: один экземпляр app; SMTP at-least-once; гостевые ссылки — bearer token, только видео; FastStart cache требует ручного контроля места; реальные CMS, Exchange, Keycloak и AI не проверены. Удаление NFS отключено. Не публиковать до проверки безопасности. Инструкция: docs/docker-ru.md.

## RC2
- GitHub Actions use native Node.js 24 runtime.
- Includes all previously implemented RC1 features.
- CMS participant collection and active-speaker attribution are not implemented yet; transcripts remain unnamed.
- Integration testing against real CMS, NFS, Exchange, Keycloak and inference services remains required.
