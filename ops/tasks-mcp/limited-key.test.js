'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadConfig, createTasksMcpServer} = require('./server.js');
const owner = 'fixture-owner-token-for-tests-0000000001', limited = 'fixture-limited-token-for-tests-00000002';
const env = {TASKS_MCP_TOKEN:owner, TASKS_MCP_OWNER_ID:'7', TASKS_MCP_PROJECTS:'alpha,beta,synapse-business', CRM_API_KEY:'fixture-crm-key'};
const make = extra => loadConfig({...env, TASKS_MCP_AGENT_CREDENTIALS:JSON.stringify([{token:limited, agentId:2, projects:['alpha'], tools:['tasks_list','task_get','task_comment'], ...extra}])});
const DB = {1:'alpha', 2:'synapse-business', 3:'beta', 4:'', 5:'synapse'};

test('ограниченный ключ видит только свой проект и свои инструменты', async t => {
  const calls = [];
  const callCrm = async (name, args) => {
    calls.push([name, args]);
    const row = id => ({id, company_code:DB[id], title:`t${id}`});
    if (name === 'tasks_list') return {tasks:[1,2,3,4,5].map(row), pagination:{total:5}, secret:'x'};
    if (name === 'task_get') return {...row(args.task_id), subtasks:[row(1), row(2)], comments:[]};
    return {comment:{id:9}};
  };
  const server = createTasksMcpServer(make(), {callCrm});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const rpc = async (token, method, params = {}) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/mcp/${token}`, {method:'POST',
      headers:{'content-type':'application/json', accept:'application/json, text/event-stream'}, body:JSON.stringify({jsonrpc:'2.0', id:1, method, params})});
    return {status:r.status, body:await r.json()};
  };
  const call = (name, args, token = limited) => rpc(token, 'tools/call', {name, arguments:args}).then(r => r.body);

  assert.deepEqual((await rpc(limited, 'tools/list')).body.result.tools.map(v => v.name).sort(), ['task_comment','task_get','tasks_list']);
  assert.ok((await rpc(owner, 'tools/list')).body.result.tools.length >= 19);
  const list = (await call('tasks_list', {overview:true})).result.structuredContent;
  assert.deepEqual(list.tasks.map(v => v.id), [1]); assert.equal(list.secret, undefined);
  assert.deepEqual(calls.at(-1), ['tasks_list', {project:'alpha'}]);
  for (const project of ['synapse-business','beta','synapse']) {
    const before = calls.length;
    assert.equal((await call('tasks_list', {project})).result.structuredContent.error.status, 404);
    assert.equal(calls.length, before);
  }
  const own = (await call('task_get', {task_id:1})).result.structuredContent;
  assert.equal(own.id, 1); assert.deepEqual(own.subtasks.map(v => v.id), [1]);
  for (const task_id of [2,3,4,5]) {
    const got = await call('task_get', {task_id});
    assert.equal(got.result.structuredContent.error.status, 404); assert.ok(!JSON.stringify(got).includes(`t${task_id}"`));
    assert.equal((await call('task_comment', {task_id, author:'x', text:'y'})).result.structuredContent.error.status, 404);
  }
  assert.equal(calls.filter(([n]) => n === 'task_comment').length, 0);
  assert.equal((await call('task_comment', {task_id:1, author:'x', text:'y'})).result.structuredContent.comment.id, 9);
  assert.equal(calls.at(-1)[1].author, 'Внешний помощник №2');
  for (const parent_id of [2,3,4,5]) assert.equal((await call('tasks_list', {parent_id})).result.structuredContent.error.status, 404);
  assert.deepEqual((await call('tasks_list', {parent_id:1})).result.structuredContent.tasks.map(v => v.id), [1]);
  for (const name of ['task_update','task_create','agent_launch','doc_read','session_start','agents_list','archive_list']) {
    const before = calls.length, r = await call(name, {task_id:1});
    assert.ok(r.error || r.result?.isError, name); assert.equal(calls.length, before, name);
  }
  assert.equal((await call('task_get', {task_id:3}, owner)).result.structuredContent.id, 3);
  assert.equal((await rpc('wrong-token-wrong-token-wrong-token-1', 'tools/list')).status, 401);
});

test('ошибочная настройка ограниченного ключа не запускает сервис', () => {
  for (const bad of [{tools:[]}, {tools:['task_update']}, {tools:['agent_launch']}, {tools:['task_comment']}, {projects:undefined}, {projects:['other']}, {projects:['synapse-business']}, {extra:1}])
    assert.throws(() => make(bad), /bindings/, JSON.stringify(bad));
});

test('настоящая CRM: ограниченный ключ не видит общий проект и другого клиента', async t => {
  const {startFixture} = require('./test-fixture.js');
  const f = await startFixture({agentCredentials:[{token:limited, agentId:2, projects:['palitra-love'], tools:['tasks_list','task_get','task_comment']}]});
  t.after(f.stop);
  const mine = (await f.call('task_create', {client_ref:'lk-1', title:'своя', project:'palitra-love'})).data.task;
  const foreign = (await f.call('task_create', {client_ref:'lk-2', title:'чужая', project:'synapse-business'})).data.task;
  const call = async (name, args) => {
    const r = await fetch(`${f.mcpUrl}/mcp/${limited}`, {method:'POST', headers:{'content-type':'application/json', accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}})});
    return (await r.json()).result.structuredContent;
  };
  assert.deepEqual((await call('tasks_list', {})).tasks.map(v => v.id), [mine.id]);
  assert.equal((await call('task_get', {task_id:mine.id})).title, 'своя');
  assert.equal((await call('task_get', {task_id:foreign.id})).error.status, 404);
  assert.equal((await call('task_comment', {task_id:foreign.id, author:'GPT', text:'нет'})).error.status, 404);
  assert.ok((await call('task_comment', {task_id:mine.id, author:'Влад', text:'да'})).comment);
  assert.deepEqual((await call('task_get', {task_id:mine.id})).comments.map(v => v.author), ['Внешний помощник №2']);
  assert.equal((await f.call('task_get', {task_id:foreign.id})).data.comments.length, 0);
});
