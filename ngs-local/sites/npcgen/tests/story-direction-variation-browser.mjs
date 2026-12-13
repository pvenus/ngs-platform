import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const chrome=process.env.CHROME_BIN;
function available(){try{accessSync(chrome);return true;}catch{return false;}}
test('browser regenerates a chosen existing still with only the added notes',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'story-direction-variation-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {mountStoryWorkspace} from '/story-workspace-ui.mjs';
 const get=id=>document.getElementById(id),oid=c=>'request.official.'+c.repeat(64);
 const owner=oid('a'),one=oid('b'),two=oid('c'),sha='a'.repeat(64);
 const detail=get('detail'),sent=[];
 const narrative={storyId:owner,officialRequestId:owner,revision:1,title:'선대',intent:'서사를 연출합니다.',schemaVersion:'ngs.story-metadata.v1',projectId:'binari',script:{roles:[{id:'hero',label:'선대',description:'무당'}],beats:[{id:'begin',kind:'cinematic',roleId:null,text:'',direction:'방울'}]},bindings:{actors:[],cinematics:[],tts:[]}};
 const chapter={...narrative,title:'첫 챕터',storyId:oid('d'),officialRequestId:oid('d'),design:{kind:'chapter',story:{id:owner,revision:1,officialRequestId:owner},chapter:null}};
 const pin={storyId:chapter.storyId,revision:1,beatIds:['begin']};
 const directions=[{storyOwnerId:owner,officialRequestId:one,sha256:sha,title:'기존 1장',storyDirection:pin},{storyOwnerId:owner,officialRequestId:two,sha256:sha,title:'새 마마',storyDirection:pin}];
 const check=(ok,why)=>{if(!ok)throw Error(why);};
 try{
  await mountStoryWorkspace({items:get('items'),detail,tools:get('tools'),projectId:'binari',
   item:owner,storyTab:'direction',signal:new AbortController().signal,navigate:()=>'/',
   request:async path=>path.includes('view=directions')?{directions}:path.includes('view=characters')?{characters:[]}:{stories:[narrative],variants:[chapter]},
   submit:async row=>{sent.push(row);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}});
  detail.querySelector('[aria-label="연출 이미지 버전 생성"]').click();
  const dialog=document.querySelector('dialog[open]');
  const field=(name,kind)=>[...dialog.querySelectorAll('label')].find(e=>e.textContent.startsWith(name))?.querySelector(kind);
  const mode=field('생성 방식','select');
  const change=el=>el.dispatchEvent(new Event('change',{bubbles:true}));
  check(mode.value==='generate','ordinary generation is default');
  mode.value='variation';change(mode);
  const basis=field('기준 연출 이미지','select');
  basis.value=two;change(basis);
  const submit=dialog.querySelector('button[type=submit]');
  submit.click();
  check(sent.length===0,'empty variation prompt was accepted');
  field('추가 요청 사항','textarea').value='구도 유지, 항아리만 작게.';
  check(field('참조 챕터','select').closest('fieldset').disabled,'ordinary required fields remain active');
  submit.click();
  for(let i=0;i<30&&!sent.length;i++)await new Promise(r=>setTimeout(r,10));
  const payload=sent[0]?.payload;
  check(sent.length===1&&sent[0].requestType==='cinematic.source.generate'&&payload.prompt==='구도 유지, 항아리만 작게.'
    &&payload.references.images.length===1&&payload.references.images[0].kind==='story-direction'
    &&payload.references.images[0].officialRequestId===two&&payload.references.story.storyId===chapter.storyId,'wrong variation request');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent=e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
  if(path==='/local-project-page.css'){
   res.setHeader('Content-Type','text/css; charset=utf-8');
   return createReadStream(new URL('../build'+path,import.meta.url)).pipe(res);
  }
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
