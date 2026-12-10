# План 378

Владелец: Claude (тред «Завести клиентов ТайСабай в CRM»). Разрешённые файлы: `ops/crm/server.js` (функция `contactDeals`, поле `deals` в `relationRows('contacts')`), `sites/synapse/cabinet/clients.js` (блок «Сделки» в карточке контакта), `sites/synapse/cabinet/deal-orders.js` (функция `nextStep`), новый тест `ops/crm/contact-deals-http.test.js`, эта папка.

Переиспользуем: `deal_participants`, `deal_orders`, `dealOrders.rules()` для названий этапов, маршрут кабинета `#deals/new?companyId&contactId`. Миграций нет.

Проверки: `node --test ops/crm/contact-deals-http.test.js`; `node --check`; тесты кабинета `workspace`, `company-links`, `deal-orders` (jsdom из ops/content).

Выпуск: managed-release с ПК Влада (ключ выпусков разрешает ops/crm и кабинет), бэкап БД до выпуска, health после.
