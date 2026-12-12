'use strict';
/* specs/354-montage-autocut. Автонарезка исходника для «Монтажа» (шаг 1).
   По расшифровке whisper (JSON: segments[].start/end/text, необязательно words[].start/end/word, время в секундах)
   строит обычную разметку версии: отрезки подряд от 0 до конца ролика, по одному на фразу.
   Вырезанное — паузы/тишина длиннее порога и ранние дубли повторённой фразы (остаётся последний дубль) —
   помечается в подписи префиксом «✂ Пауза …» / «✂ Дубль: …». Сам отрезок остаётся «в ролике»: разметка описывает файл версии
   как есть, а предложение применяется в кабинете как исходное состояние переключателей «живого монтажа» (specs/232).
   Формат хранения, EDL и права не меняются. Расшифровка на сервере — только через команду из окружения. */
const {execFile}=require('node:child_process');
const {fail,object}=require('./company-information');

const CUT_MARK='✂ ';
const PAUSE_PREFIX=CUT_MARK+'Пауза ',DUPLICATE_PREFIX=CUT_MARK+'Дубль: ';
const MIN_MS=100,LABEL_MAX=200;
const DEFAULTS=Object.freeze({pauseMs:700,padMs:120,repeatWindow:3,similarity:0.8,minWords:2});
const RANGES=Object.freeze({pauseMs:[200,5000],padMs:[0,500],repeatWindow:[1,10],similarity:[0.5,1],minWords:[1,10]});
const LIMITS=Object.freeze({segments:2000,words:20000,text:1000});

function optionsOf(value){
  if(value===undefined||value===null)return {...DEFAULTS};
  object(value,Object.keys(DEFAULTS));
  const out={...DEFAULTS};
  for(const [key,[min,max]] of Object.entries(RANGES)){
    if(value[key]===undefined)continue;
    const n=value[key],integer=key!=='similarity';
    if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isInteger(n)))fail(400,`Автонарезка: ${key} от ${min} до ${max}`);
    out[key]=n;
  }
  if(out.padMs*2>=out.pauseMs)fail(400,'Автонарезка: запас у речи должен быть меньше половины порога паузы');
  return out;
}

const seconds=(value,label)=>{if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>36000)fail(400,`Расшифровка: ${label} — секунды от 0`);return Math.round(value*1000);};
/* Нормализация JSON whisper (openai-whisper, faster-whisper, whisper.cpp -oj в формате segments). */
function transcriptOf(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||!Array.isArray(value.segments))fail(400,'Нужна расшифровка whisper: объект с массивом segments','TRANSCRIPT_INVALID');
  if(value.segments.length>LIMITS.segments)fail(400,`Расшифровка: не больше ${LIMITS.segments} фраз`,'TRANSCRIPT_INVALID');
  let words=0;
  const phrases=value.segments.map((item,index)=>{
    if(!item||typeof item!=='object'||Array.isArray(item))fail(400,`Расшифровка: фраза ${index+1} — объект`,'TRANSCRIPT_INVALID');
    const startMs=seconds(item.start,`начало фразы ${index+1}`),endMs=seconds(item.end,`конец фразы ${index+1}`);
    if(endMs<startMs)fail(400,`Расшифровка: фраза ${index+1} кончается раньше начала`,'TRANSCRIPT_INVALID');
    if(item.text!==undefined&&typeof item.text!=='string')fail(400,`Расшифровка: текст фразы ${index+1} — строка`,'TRANSCRIPT_INVALID');
    const text=String(item.text||'').normalize('NFC').replace(/\s+/g,' ').trim().slice(0,LIMITS.text);
    let list=[];
    if(item.words!==undefined&&item.words!==null){
      if(!Array.isArray(item.words))fail(400,`Расшифровка: слова фразы ${index+1} — массив`,'TRANSCRIPT_INVALID');
      words+=item.words.length;if(words>LIMITS.words)fail(400,`Расшифровка: не больше ${LIMITS.words} слов`,'TRANSCRIPT_INVALID');
      list=item.words.map((word,n)=>{
        if(!word||typeof word!=='object')fail(400,`Расшифровка: слово ${n+1} фразы ${index+1} — объект`,'TRANSCRIPT_INVALID');
        const s=seconds(word.start,`начало слова ${n+1} фразы ${index+1}`),e=seconds(word.end,`конец слова ${n+1} фразы ${index+1}`);
        return {startMs:s,endMs:Math.max(s,e),text:typeof word.word==='string'?word.word.trim():''};
      }).sort((a,b)=>a.startMs-b.startMs);
    }
    return {startMs,endMs,text,words:list};
  }).filter(p=>p.endMs>p.startMs||p.words.length).sort((a,b)=>a.startMs-b.startMs);
  const durationMs=value.duration===undefined||value.duration===null?null:seconds(value.duration,'длительность');
  return {phrases,durationMs};
}

const tokens=text=>text.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}\s]+/gu,' ').split(/\s+/).filter(Boolean);
function lcs(a,b){
  let prev=new Array(b.length+1).fill(0);
  for(let i=1;i<=a.length;i++){const row=[0];for(let j=1;j<=b.length;j++)row[j]=a[i-1]===b[j-1]?prev[j-1]+1:Math.max(prev[j],row[j-1]);prev=row;}
  return prev[b.length];
}
/* Дубль: та же фраза, её начало (оборванный дубль) или похожая не меньше порога по словам. */
function isRetake(a,b,{similarity,minWords}){
  if(a.length<minWords||!b.length)return false;
  if(a.length<=b.length&&a.every((word,i)=>word===b[i]))return true;
  return 2*lcs(a,b)/(a.length+b.length)>=similarity;
}
function duplicatesOf(phrases,options){
  const words=phrases.map(p=>tokens(p.text)),cut=new Set();
  for(let i=0;i<phrases.length;i++)
    for(let j=i+1;j<=Math.min(phrases.length-1,i+options.repeatWindow);j++)
      if(isRetake(words[i],words[j],options)){cut.add(i);break;}
  return cut;
}

const secondsLabel=ms=>(ms/1000).toFixed(1).replace('.',',');
const clip=text=>text.length>LABEL_MAX?text.slice(0,LABEL_MAX-1)+'…':text;
/* Речь фразы делится по внутренним паузам между словами: длинная пауза внутри фразы тоже вырезается. */
function unitsOf(phrase,duplicate,pauseMs){
  const base={duplicate,text:phrase.text};
  if(!phrase.words.length)return [{...base,startMs:phrase.startMs,endMs:phrase.endMs}];
  const units=[];let current=null;
  for(const word of phrase.words){
    if(current&&word.startMs-current.endMs<=pauseMs){current.endMs=Math.max(current.endMs,word.endMs);current.words.push(word.text);continue;}
    current={startMs:word.startMs,endMs:word.endMs,words:[word.text]};units.push(current);
  }
  return units.map(unit=>({...base,startMs:unit.startMs,endMs:unit.endMs,text:units.length>1?unit.words.join(' ').replace(/\s+/g,' ').trim():phrase.text}));
}

function mergeInto(target,source){
  target.startMs=Math.min(target.startMs,source.startMs);target.endMs=Math.max(target.endMs,source.endMs);
  if(target.kind==='speech'&&source.kind==='speech')target.text=[target.text,source.text].filter(Boolean).join(' ');
  if(target.kind==='pause'&&source.kind!=='pause')Object.assign(target,{kind:source.kind,text:source.text});
}
/* Короткие и лишние отрезки сливаются с соседом: сначала с тем же видом, иначе — с речью. */
function compact(list,maxClips){
  for(let i=0;i<list.length;){
    if(list.length>1&&list[i].endMs-list[i].startMs<MIN_MS){
      const left=list[i-1],right=list[i+1];
      const target=!left?right:!right?left:(left.kind===list[i].kind||right.kind!=='speech'&&left.kind==='speech'?left:right);
      mergeInto(target,list[i]);list.splice(i,1);i=Math.max(0,i-1);continue;
    }
    i++;
  }
  while(list.length>maxClips){
    let best=-1,length=Infinity;
    for(let i=0;i+1<list.length;i++){
      const same=list[i].kind===list[i+1].kind,size=list[i+1].endMs-list[i].startMs+(same?0:1e9);
      if(size<length){length=size;best=i;}
    }
    const [a,b]=[list[best],list[best+1]];
    const keep=a.kind==='speech'||b.kind!=='speech'?a:b;mergeInto(keep,keep===a?b:a);list.splice(best,2,keep);
  }
  return list;
}

/* Чистая функция. Возвращает отрезки для setSegments и сводку «вырезано / оставлено». */
function proposeCuts(input,{durationMs=null,maxClips=100,maxMs=10*60*1000,...rest}={}){
  const options=optionsOf(Object.keys(rest).length?rest:undefined);
  const {phrases,durationMs:transcriptMs}=transcriptOf(input);
  if(!phrases.length)fail(422,'В расшифровке нет речи — предложить нарезку нельзя','TRANSCRIPT_EMPTY');
  const duplicate=duplicatesOf(phrases,options);
  const units=phrases.flatMap((phrase,index)=>unitsOf(phrase,duplicate.has(index),options.pauseMs)).sort((a,b)=>a.startMs-b.startMs);
  const lastMs=Math.max(...units.map(u=>u.endMs));
  const total=durationMs||Math.min(maxMs,Math.max(transcriptMs||0,lastMs));
  const {pauseMs,padMs}=options,list=[];let prevEnd=0;
  const close=at=>{if(list.length)list.at(-1).endMs=at;};
  for(const unit of units){
    const startMs=Math.min(unit.startMs,total),endMs=Math.min(Math.max(unit.endMs,startMs),total);
    if(list.length&&startMs>=total)break;
    const gap=startMs-prevEnd;
    if(gap>pauseMs){
      const cutStart=list.length?Math.min(prevEnd+padMs,startMs):0,cutEnd=Math.max(cutStart,startMs-padMs);
      close(cutStart);
      if(cutEnd>cutStart)list.push({kind:'pause',startMs:cutStart,endMs:cutEnd});
    }else close(list.length?Math.max(list.at(-1).startMs,Math.round((prevEnd+startMs)/2)):0);
    list.push({kind:unit.duplicate?'duplicate':'speech',text:unit.text,startMs:list.length?list.at(-1).endMs:0,endMs:null});
    prevEnd=Math.max(prevEnd,endMs);
  }
  if(total-prevEnd>pauseMs){const at=Math.min(total,prevEnd+padMs);close(at);if(total>at)list.push({kind:'pause',startMs:at,endMs:total});}
  else close(total);
  const final=compact(list.filter(item=>item.endMs>item.startMs),maxClips);
  const segments=final.map(item=>({startMs:item.startMs,endMs:item.endMs,...(labelOf(item)?{label:labelOf(item)}:{})}));
  const kept=final.filter(item=>item.kind==='speech'),cut=final.filter(item=>item.kind!=='speech');
  const sum=items=>items.reduce((n,item)=>n+item.endMs-item.startMs,0);
  return {segments,cut:final.map((item,index)=>item.kind==='speech'?null:{index,reason:item.kind}).filter(Boolean),
    summary:{segments:segments.length,kept:kept.length,cutPauses:cut.filter(i=>i.kind==='pause').length,
      cutDuplicates:cut.filter(i=>i.kind==='duplicate').length,sourceMs:total,resultMs:sum(kept),cutMs:sum(cut),options}};
}
function labelOf(item){
  if(item.kind==='pause')return clip(`${PAUSE_PREFIX}${secondsLabel(item.endMs-item.startMs)} с`);
  if(item.kind==='duplicate')return clip(DUPLICATE_PREFIX+(item.text||'повтор фразы'));
  return clip(item.text||'');
}
/* Причина вырезки по подписи отрезка: 'pause' | 'duplicate' | ''. Используется кабинетом и тестами. */
const cutReason=label=>typeof label!=='string'?'':label.startsWith(PAUSE_PREFIX)?'pause':label.startsWith(DUPLICATE_PREFIX)?'duplicate':'';

/* Серверная расшифровка: исполняемый файл из REEL_WHISPER_COMMAND получает адрес файла версии первым аргументом
   и печатает JSON whisper в stdout. Без команды — null: маршрут отвечает 503 и принимает готовую расшифровку. */
function createCommandTranscriber(command=process.env.REEL_WHISPER_COMMAND,{timeoutMs=10*60*1000,maxBytes=8*1024*1024,run=execFile}={}){
  if(!command)return null;
  return ({mediaUrl})=>new Promise((resolve,reject)=>run(command,[mediaUrl],{timeout:timeoutMs,killSignal:'SIGKILL',maxBuffer:maxBytes,windowsHide:true},
    (error,stdout)=>{if(error)return reject(Error('WHISPER_FAILED'));try{resolve(JSON.parse(stdout));}catch{reject(Error('WHISPER_INVALID_JSON'));}}));
}

module.exports={proposeCuts,transcriptOf,optionsOf,cutReason,createCommandTranscriber,CUT_MARK,PAUSE_PREFIX,DUPLICATE_PREFIX,DEFAULTS};
