'use strict';
// Редактор сайта сообщает версию, от которой правил (X-Doc-Version): запись поверх более новой версии отклоняется.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {hashPassword} = require('./passwords');

test('документ сайта: сохранение от устаревшей версии — 409, без заголовка — как раньше', async () => {
  const dir = fs.mkdtempSync('/tmp/site-doc-version-');
  const ownerSecret = crypto.randomBytes(24).toString('hex');
  const listener = net.createServer(); listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
  const port = listener.address().port; await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: {...process.env, PORT: String(port), DATABASE_PATH: dir + '/db.sqlite', ASSETS_DIR: dir + '/assets',
      SEED_DIR: path.join(__dirname, 'seed'), API_KEY: '',
      AUTH_USERS: `owner:owner:${hashPassword(ownerSecret)}`, SESSION_SECRET: crypto.randomBytes(32).toString('hex')}, stdio: 'ignore'
  });
  const base = 'http://127.0.0.1:' + port;
  const req = (url, session, method = 'GET', body, extra = {}) => fetch(base + url, {method,
    headers: {...(session ? {cookie: session.cookie, 'X-CSRF-Token': session.csrf} : {}), ...(body ? {'Content-Type':'application/json'} : {}), ...extra},
    ...(body ? {body: JSON.stringify(body)} : {})});
  try {
    let ready = false;
    for (let i=0; i<150; i++) { try {if ((await req('/health')).ok) {ready=true;break;}} catch {}
      await new Promise(resolve=>setTimeout(resolve,20)); }
    assert.ok(ready, 'server starts');
    const r = await req('/content/login', null, 'POST', {login: 'owner', password: ownerSecret});
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const owner = {cookie, csrf: (await (await req('/content/whoami', {cookie})).json()).csrfToken};
    const doc = (text) => ({sections: [{id: 's1', title: 's1', fields: [{key: 's1.p-1', label: 'Текст', value: text, orig: 'Исходный'}]}]});
    const put = (text, v) => req('/content/nebo/site', owner, 'PUT', doc(text), v === undefined ? {} : {'X-Doc-Version': String(v)});
    const first = await put('Первая', 0); assert.equal(first.status, 200);
    const v1 = (await first.json()).version;
    assert.equal((await put('Вторая', v1)).status, 200, 'правка от актуальной версии проходит');
    const stale = await put('Из старого окна', v1);
    assert.equal(stale.status, 409, 'правка от устаревшей версии отклонена');
    assert.match((await stale.json()).error, /изменён в другом окне/);
    assert.equal((await put('Мусор', 'abc')).status, 409);
    const latest = await (await req('/content/nebo/site', owner)).json();
    assert.equal(latest.sections[0].fields[0].value, 'Вторая', 'новая версия не затёрта');
    assert.equal((await put('Без заголовка')).status, 200, 'старые клиенты без заголовка работают как раньше');
  } finally { child.kill(); fs.rmSync(dir, {recursive: true, force: true}); }
});
