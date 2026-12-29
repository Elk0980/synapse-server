# План

Владелец: Claude. Файлы: `ops/tasks-mcp/server.js`, `limited-key.test.js`, `test-fixture.js`, `README.md`, `docker-compose.yml` (одна переменная), `.env.example`.

Используем готовые `agentCredentials` и `crmClient`. Обёртка `limitedCrm` стоит между инструментом и CRM: область CRM всегда включает общие проекты (`task-coordination.js`, `allowed`), менять её ради одного ключа рискованнее.

Проверки: синтетические тесты границ, сквозной тест с настоящей CRM на временной базе, весь набор tasks-mcp, gate.

Выпуск: копия `.env` и файлов, пересборка и перезапуск только `tasks-mcp`, проверка `/health`, прежнего ключа (200) и неверного (401). Откат: прежний образ и файлы.
