# Допуск PR к main без метки владельца

С 10.12.2026 (решение Влада) статус `production-sites/path-approval` ставит доверенный
workflow `protect-prod-sites.yml` (код базовой ветки, PR не исполняется).

- Обычные файлы — допуск сразу.
- Чистовые сайты и сама защита (`.github/`, `caddy/`, compose, `tools/protect-prod-sites/`,
  выкладка) — допуск, только когда весь остальной CI на этом же коммите зелёный, а
  `guard-tests` и `process-check` завершились именно success. Красное, незавершённое,
  сломанный workflow или ожидание дольше 18 минут — отказ.
- Остаточный риск: PR, который правит `.github/` или тесты защиты, может ослабить свои же
  проверки. Для таких PR обязательно независимое ревью агентом до слияния.

Проверка: `python -m unittest discover -s tools/protect-prod-sites -p 'test_*.py'`.
Подробности: `docs/production-sites/PLAN.md`.
