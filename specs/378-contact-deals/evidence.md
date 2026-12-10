# Свидетельства 378

- 10.12.2026 `node --test ops/crm/contact-deals-http.test.js` — pass 1/1.
- 10.12.2026 `node --check ops/crm/server.js`, `node --check sites/synapse/cabinet/clients.js` — ok.
- 10.12.2026 `node --test sites/synapse/cabinet/{workspace,company-links,deal-orders}.test.cjs` — pass 18/18.
- `node ops/crm/smoke-test.js` падает «201 !== 200» и на main без этой правки (не связано).
- Живая проверка — после выпуска.
