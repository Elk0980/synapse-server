'use strict';
// specs/354-montage-autocut: автонарезка по расшифровке whisper → разметка версии через существующий setSegments. Данные синтетические.
const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createReelMaterials}=require('./reel-materials');
const {createReelMaterialsHandler}=require('./reel-materials-http');
const {proposeCuts,cutReason,createCommandTranscriber,optionsOf}=require('./reel-materials-autocut');
const asset=(code,n='a')=>`https://synapse.synapsebusiness.ru/content/publishing-assets/${code}/${n.repeat(32)}.mp4`;
const editor={userId:7,userName:'Редактор',role:'editor',permissions:new Set(['autoposting.view','autoposting.edit']),companyCodes:new Set(['alpha'])};

/* Исходник 12 с: тишина в начале, оборванный дубль, полный дубль, последний удачный дубль, пауза, вторая фраза, тишина в конце. */
const transcript=()=>({language:'ru',segments:[
  {start:1.2,end:2.0,text:'Привет, я Лена'},
  {start:2.2,end:3.6,text:'Привет, я Лена из студии'},
  {start:3.8,end:5.2,text:'Привет! Я Лена из студии.'},
  {start:6.5,end:9.0,text:'Делаем массаж каждый день'},
]});

function contiguous(segments,durationMs){
  assert.equal(segments[0].startMs,0);
  segments.forEach((s,i)=>{assert.ok(s.endMs-s.startMs>=100,`отрезок ${i} не короче 0,1 с`);if(i)assert.equal(s.startMs,segments[i-1].endMs,'без пропусков');});
  assert.equal(segments.at(-1).endMs,durationMs);
}

test('паузы и тишина длиннее порога вырезаются, у дублей остаётся последний',()=>{
  const {segments,summary,cut}=proposeCuts(transcript(),{durationMs:12000});
  contiguous(segments,12000);
  const reasons=segments.map(s=>cutReason(s.label));
  assert.deepEqual(reasons,['pause','duplicate','duplicate','','pause','','pause']);
  assert.equal(segments[3].label,'Привет! Я Лена из студии.');
  assert.equal(segments[5].label,'Делаем массаж каждый день');
  assert.match(segments[0].label,/^✂ Пауза 1,1 с$/);
  assert.match(segments[1].label,/^✂ Дубль: Привет, я Лена$/);
  assert.equal(summary.kept,2);assert.equal(summary.cutPauses,3);assert.equal(summary.cutDuplicates,2);
  assert.equal(summary.sourceMs,12000);assert.equal(summary.resultMs+summary.cutMs,12000);
  assert.deepEqual(cut.map(c=>c.index),[0,1,2,4,6]);
  assert.ok(segments.every(s=>s.enabled===undefined&&s.sound===undefined),'формат отрезков не меняется: всё «в ролике»');
});

test('короткая пауза не режется, граница — посередине; запас у речи сохраняется',()=>{
  const {segments}=proposeCuts({segments:[{start:0.05,end:1.0,text:'Раз два три'},{start:1.3,end:2.0,text:'Четыре пять'}]},{durationMs:2000});
  assert.deepEqual(segments.map(s=>[s.startMs,s.endMs]),[[0,1150],[1150,2000]]);
  assert.ok(segments.every(s=>!cutReason(s.label)));
});

test('длинная пауза внутри фразы делится по словам',()=>{
  const words=[{word:'Мы',start:0.1,end:0.3},{word:'работаем',start:0.35,end:0.9},{word:'каждый',start:2.5,end:2.9},{word:'день',start:2.95,end:3.3}];
  const {segments}=proposeCuts({segments:[{start:0.1,end:3.3,text:'Мы работаем каждый день',words}]},{durationMs:3500});
  contiguous(segments,3500);
  assert.deepEqual(segments.map(s=>s.label),['Мы работаем','✂ Пауза 1,4 с','каждый день']);
});

test('разные фразы и одиночные слова не считаются дублями',()=>{
  const {segments}=proposeCuts({segments:[{start:0,end:1,text:'Да'},{start:1.1,end:2,text:'Да'},{start:2.1,end:3,text:'Приходите на массаж'},{start:3.1,end:4,text:'Приходите к нам завтра утром'}]},{durationMs:4000});
  assert.ok(segments.every(s=>!cutReason(s.label)),JSON.stringify(segments));
});

test('без длительности версии берётся длительность расшифровки; лимит отрезков соблюдается',()=>{
  const many={duration:40,segments:Array.from({length:30},(_,i)=>({start:i*1.3+0.1,end:i*1.3+0.5,text:`Фраза номер ${i} про ${i*7}`}))};
  const {segments,summary}=proposeCuts(many,{maxClips:20});
  assert.ok(segments.length<=20);contiguous(segments,40000);assert.equal(summary.sourceMs,40000);
});

test('неверная расшифровка и параметры отклоняются',()=>{
  for(const bad of [null,[],{},{segments:{}},{segments:[{start:-1,end:1}]},{segments:[{start:2,end:1}]},{segments:[{start:0,end:1,text:5}]},{segments:[{start:0,end:1,words:{}}]}])
    assert.throws(()=>proposeCuts(bad,{durationMs:5000}),{status:400},JSON.stringify(bad));
  assert.throws(()=>proposeCuts({segments:[]},{durationMs:5000}),{status:422});
  for(const bad of [{pauseMs:50},{pauseMs:'700'},{similarity:2},{repeatWindow:0},{padMs:400,pauseMs:700},{unknown:1}])
    assert.throws(()=>optionsOf(bad),{status:400},JSON.stringify(bad));
  assert.equal(optionsOf({pauseMs:1000}).pauseMs,1000);
});

function fixture({transcriber=null}={}){
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE companies(id INTEGER PRIMARY KEY,code TEXT,is_deleted INTEGER DEFAULT 0);
    INSERT INTO companies(id,code) VALUES(1,'alpha'),(2,'beta');
    CREATE TABLE tasks(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at TEXT,updated_at TEXT,is_deleted INTEGER DEFAULT 0,title TEXT,description TEXT,company_code TEXT,
      assignee_role TEXT,assignee_name TEXT,status TEXT,priority TEXT DEFAULT 'normal',due_date TEXT DEFAULT '',source TEXT,source_ref TEXT,source_author TEXT,created_by TEXT);`);
  const autoposting={list:()=>({posts:[]}),get:()=>{throw Object.assign(Error('nf'),{status:404});},create:()=>({id:1})};
  const materials=createReelMaterials(db,{autoposting,information:{get:()=>({revision:1})},transcriber});
  const reel=materials.create('alpha',{title:'Исходник',releaseDate:'2026-12-10',platforms:['instagram'],mediaUrl:asset('alpha'),durationMs:12000},editor);
  return {db,materials,reel};
}

test('autocut сохраняет разметку версии; повтор, замена, конфликт и чужая компания',async()=>{
  const f=fixture(),id=f.reel.id;
  const out=await f.materials.autocut('alpha',id,1,{transcript:transcript()});
  assert.equal(out.segments.length,7);assert.equal(out.autocut.kept,2);assert.equal(out.autocut.cutDuplicates,2);
  assert.deepEqual(f.materials.getSegments('alpha',id,1).segments,out.segments);
  await assert.rejects(f.materials.autocut('alpha',id,1,{transcript:transcript()}),e=>e.status===409&&e.details.code==='SEGMENTS_EXIST');
  await assert.rejects(f.materials.autocut('alpha',id,1,{transcript:transcript(),replace:true}),e=>e.status===400&&e.details.code==='SEGMENTS_REVISION_REQUIRED');
  await assert.rejects(f.materials.autocut('alpha',id,1,{transcript:transcript(),replace:true,expectedRevision:'0'.repeat(64),options:{pauseMs:2000}}),e=>e.status===409&&e.details.code==='SEGMENTS_CONFLICT');
  const before=f.materials.getSegments('alpha',id,1);
  const replaced=await f.materials.autocut('alpha',id,1,{transcript:transcript(),replace:true,expectedRevision:before.revision,options:{pauseMs:2000}});
  assert.ok(replaced.segments.length<out.segments.length,'с большим порогом пауз меньше');
  await assert.rejects(f.materials.autocut('beta',id,1,{transcript:transcript()}),{status:404});
  await assert.rejects(f.materials.autocut('alpha',id,9,{transcript:transcript()}),{status:404});
  await assert.rejects(f.materials.autocut('alpha',id,1,{transcript:transcript(),extra:1}),{status:400});
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reel_versions').get().n,1,'новая версия не создаётся');
});

test('предложение отправляется обычным «живым монтажом»: вырезанные отрезки выключены, EDL без них',async()=>{
  const f=fixture(),id=f.reel.id;
  const {segments}=await f.materials.autocut('alpha',id,1,{transcript:transcript()});
  const toggles=segments.map(s=>({startMs:s.startMs,endMs:s.endMs,enabled:!cutReason(s.label),sound:true}));
  const made=f.materials.liveEdit('alpha',id,{clientRequestId:'ac1',baseVersion:1,segments:toggles},editor);
  assert.equal(made.duplicate,false);
  const edl=made.edit.edl;
  assert.deepEqual(edl.video,segments.filter(s=>!cutReason(s.label)).map(s=>({inMs:s.startMs,outMs:s.endMs})));
});

test('расшифровка на сервере: без команды 503, ошибка 502 без изменений, успешная — сохраняется',async()=>{
  const none=fixture();
  await assert.rejects(none.materials.autocut('alpha',none.reel.id,1,{}),e=>e.status===503&&e.details.code==='TRANSCRIBER_UNAVAILABLE');
  const broken=fixture({transcriber:async()=>{throw Error('boom');}});
  await assert.rejects(broken.materials.autocut('alpha',broken.reel.id,1,{}),e=>e.status===502&&e.details.code==='TRANSCRIBE_FAILED');
  assert.deepEqual(broken.materials.getSegments('alpha',broken.reel.id,1).segments,[]);
  const calls=[];
  const ok=fixture({transcriber:async input=>{calls.push(input);return transcript();}});
  const out=await ok.materials.autocut('alpha',ok.reel.id,1,{});
  assert.equal(out.segments.length,7);assert.equal(calls[0].mediaUrl,asset('alpha'));assert.equal(calls[0].version,1);
});

test('команда whisper из окружения: аргумент — адрес файла, вывод — JSON; без команды транскрибера нет',async()=>{
  assert.equal(createCommandTranscriber(''),null);
  const seen=[];
  const run=(command,args,options,callback)=>{seen.push({command,args,options});callback(null,JSON.stringify(transcript()));};
  const transcribe=createCommandTranscriber('/opt/whisper-json',{run});
  assert.equal((await transcribe({mediaUrl:asset('alpha')})).segments.length,4);
  assert.deepEqual(seen[0].args,[asset('alpha')]);assert.ok(seen[0].options.timeout>0&&seen[0].options.maxBuffer>0);
  await assert.rejects(createCommandTranscriber('/x',{run:(c,a,o,cb)=>cb(null,'not json')})({mediaUrl:'u'}),/WHISPER_INVALID_JSON/);
  await assert.rejects(createCommandTranscriber('/x',{run:(c,a,o,cb)=>cb(Error('exit 1'))})({mediaUrl:'u'}),/WHISPER_FAILED/);
});

test('HTTP: кабинет и служебный маршрут автонарезки с теми же правами, что запись разметки',async()=>{
  const f=fixture(),id=f.reel.id,permissions=[];
  const companyModuleContext=(req,code,permission)=>{permissions.push(permission);const a=req.identity;
    if(!a||a.role!=='owner'&&!a.permissions.has(permission))throw Object.assign(Error('forbidden'),{status:403});
    if(a.role!=='owner'&&!a.companyCodes.has(String(code).toLowerCase()))throw Object.assign(Error('forbidden'),{status:403});return {identity:a,company:{code}};};
  const handle=createReelMaterialsHandler({materials:f.materials,companyModuleContext,readJson:async req=>req.body,send:(res,status,body)=>Object.assign(res,{status,body}),trustedService:req=>!req.identity});
  const call=async(path,{identity=editor,body,code='alpha',method='POST'}={})=>{const res={},url=new URL('http://crm'+path);if(code)url.searchParams.set('companyCode',code);
    await handle({method,body,identity,headers:{}},res,url);return res;};
  const viewer={...editor,permissions:new Set(['autoposting.view'])};
  await assert.rejects(call(`/autoposting/reels/${id}/versions/1/autocut`,{identity:viewer,body:{transcript:transcript()}}),{status:403});
  await assert.rejects(call(`/autoposting/reels/${id}/versions/1/autocut`,{code:'beta',body:{transcript:transcript()}}),{status:403});
  await assert.rejects(call(`/autoposting/reels/${id}/versions/1/autocut`,{method:'GET'}),{status:405});
  const res=await call(`/autoposting/reels/${id}/versions/1/autocut`,{body:{transcript:transcript()}});
  assert.equal(res.status,200);assert.equal(res.body.autocut.kept,2);
  assert.equal(permissions.at(-1),'autoposting.edit');
  await assert.rejects(call(`/internal/reel-materials/reels/${id}/versions/1/autocut`,{body:{transcript:transcript()}}),{status:403});
  const before=f.materials.getSegments('alpha',id,1);
  const agent=await call(`/internal/reel-materials/reels/${id}/versions/1/autocut`,{identity:null,body:{transcript:transcript(),replace:true,expectedRevision:before.revision,options:{pauseMs:1500}}});
  assert.equal(agent.status,200);assert.equal(agent.body.companyCode,'alpha');
});
