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
test('browser confirms and submits exactly one selected story direction',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'story-direction-delete-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {mountStoryWorkspace} from '/story-workspace-ui.mjs';
 import {storyFolderDeletePayload} from '/prop-folder-delete-contract.mjs';
 const get=id=>document.getElementById(id),oid=c=>'request.official.'+c.repeat(64);
 const owner=oid('a'),one=oid('b'),two=oid('c'),sha='a'.repeat(64);
 const detail=get('detail'),sent=[];
 const narrative={storyId:owner,officialRequestId:owner,revision:1,title:'선대',intent:'서사를 연출합니다.',schemaVersion:'ngs.story-metadata.v1',projectId:'binari',script:{roles:[{id:'hero',label:'선대',description:'무당'}],beats:[{id:'begin',kind:'cinematic',roleId:null,text:'',direction:'방울'}]},bindings:{actors:[],cinematics:[],tts:[]}};
 const directions=[{storyOwnerId:owner,officialRequestId:one,sha256:sha,title:'기존 1장'},{storyOwnerId:owner,officialRequestId:two,sha256:sha,title:'새 마마'}];
 const check=(ok,why)=>{if(!ok)throw Error(why);};
 try{
  await mountStoryWorkspace({items:get('items'),detail,tools:get('tools'),projectId:'binari',
   item:owner,storyTab:'direction',signal:new AbortController().signal,navigate:()=>'/',
   request:async path=>path.includes('view=directions')?{directions}:path.includes('view=characters')?{characters:[]}:{stories:[narrative],variants:[]},
   deleteStory:async row=>{sent.push(storyFolderDeletePayload(row));return {status:202};}});
  check(detail.querySelector('.catalog-roster-edit-trigger'),'direction edit control missing');
  detail.querySelector('.catalog-roster-edit-trigger').click();
  detail.querySelector('input[aria-label="기존 1장 선택"]').click();
  detail.querySelector('button.prop-animation-delete:not([hidden])').click();
  const dialog=detail.querySelector('dialog[aria-labelledby="catalog-delete-title"]');
  check(dialog?.textContent.includes('기존 1장')&&!dialog.textContent.includes('새 마마'),'wrong confirmation scope');
  dialog.querySelector('button.prop-animation-delete').click();
  for(let i=0;i<30&&!sent.length;i++)await new Promise(r=>setTimeout(r,10));
  check(sent.length===1&&sent[0].target.path===owner+'/directions/'+one&&sent[0].expected.officialRequestId===one&&sent[0].expected.sha256===sha,'wrong submitted pin');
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
