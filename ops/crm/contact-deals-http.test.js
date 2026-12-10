'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {randomBytes} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');

test('contact card lists the contact\'s deals of the selected working company only', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'contact-deals-api-'));
  const database = path.join(directory, 'crm.sqlite');
  const key = randomBytes(24).toString('hex');
  const probe = http.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  let child, db;
  t.after(async () => {
    if (db) db.close();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    await fs.rm(directory, {recursive:true, force:true});
  });
  let output = '';
  child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env:{SystemRoot:process.env.SystemRoot || '', PATH:process.env.PATH || '',
      PORT:String(port), DATABASE_PATH:database, API_KEY:key},
    stdio:['ignore','pipe','ignore'], windowsHide:true,
  });
  child.stdout.on('data', chunk => {output += chunk;});
  for (let attempt = 0; attempt < 200 && !output.includes('слушает'); attempt++) {
    if (child.exitCode !== null) throw Error('Fixture CRM failed to start');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.match(output, /слушает/);

  const identity = Buffer.from(JSON.stringify({v:1,userId:1,role:'owner',permissions:[],companyCodes:[]})).toString('base64url');
  async function request(method, url, body) {
    const response = await fetch(`http://127.0.0.1:${port}${url}`, {
      method, headers:{'x-api-key':key, 'x-synapse-crm-identity':identity,
        ...(body ? {'content-type':'application/json'} : {})},
      body:body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(5000),
    });
    return {status:response.status, body:await response.json()};
  }
  const companies = {};
  for (const code of ['qa','other']) {
    const created = await request('POST','/companies',{code,name:code,timezone:'UTC'});
    assert.equal(created.status,201);
    companies[code] = created.body.id;
  }
  const contact = await request('POST','/contacts?companyCode=qa',
    {name:'Пабло', notes:'Покупатель 2BR', companyLink:{companyId:companies.qa, role:'Покупатель'}});
  assert.equal(contact.status,201,JSON.stringify(contact.body));
  assert.deepEqual(contact.body.deals,[]);

  const first = await request('POST','/deals?companyCode=qa',{companyId:companies.qa,title:'Покупка 2BR до 4 млн',contactId:contact.body.id});
  assert.equal(first.status,201,JSON.stringify(first.body));
  const patched = await request('PATCH',`/deals/${first.body.id}?companyCode=qa`,
    {version:first.body.version,data:{nextAction:'Получить варианты от Инны',nextDate:'2026-12-12'}});
  assert.equal(patched.status,200,JSON.stringify(patched.body));
  const second = await request('POST','/deals?companyCode=qa',{companyId:companies.qa,title:'Аренда на время показа',contactId:contact.body.id});
  assert.equal(second.status,201);

  // A deal of a neighbouring working company must not appear in this company's card.
  db = new DatabaseSync(database);
  const foreign = await request('POST','/deals?companyCode=other',{companyId:companies.other,title:'Чужая сделка'});
  assert.equal(foreign.status,201);
  db.prepare("INSERT INTO deal_participants VALUES (?,?,?,'client')").run(foreign.body.id,contact.body.id,'Клиент');

  const card = await request('GET',`/contacts/${contact.body.id}?companyCode=qa`);
  assert.equal(card.status,200);
  assert.equal(card.body.deals.length,2);
  const purchase = card.body.deals.find(d=>d.id===first.body.id);
  assert.equal(purchase.title,'Покупка 2BR до 4 млн');
  assert.equal(purchase.nextAction,'Получить варианты от Инны');
  assert.equal(purchase.nextDate,'2026-12-12');
  assert.equal(purchase.relation.role,'Представитель клиента');
  assert.ok(purchase.stage);
  assert.ok(purchase.stageLabel);
  assert.ok(!card.body.deals.some(d=>d.title==='Чужая сделка'));
});
