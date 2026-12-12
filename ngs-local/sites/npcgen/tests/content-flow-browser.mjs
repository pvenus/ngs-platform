import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
const exec=promisify(execFile),chrome=process.env.CHROME_BIN;
function available(){try{accessSync(chrome);return true;}catch{return false;}}
test('one-story focus, accurate grouping, formal chapter request and published refresh without leaving the flow',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'flow-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css"><link rel="stylesheet" href="/content-flow-page.css"><section id="view"></section><p id="result">working</p><script type="module">
 import {mountContentFlow} from '/content-flow-ui.mjs';
 import {sha256Hex} from '/browser-sha256.mjs';
 const id=x=>'request.official.'+x.repeat(64),a=id('a'),b=id('b'),c=id('c');
 const script={roles:[{id:'character',label:'명선',description:'선대'}],beats:[{id:'opening',kind:'direction',roleId:null,text:'',direction:'태항아리'}]};
 const doc=(storyId,title,extra={})=>({schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId,title,officialRequestId:storyId,revision:1,intent:'문서를 생성',script,bindings:{actors:[],cinematics:[],tts:[]},...extra});
 const pin=(x)=>({id:x,officialRequestId:x,revision:1});
 const stories=[doc(a,'초반 이야기',{references:[{...pin(c),kind:'character-overview'}]}),doc(b,'후반 이야기')];
 const characters=[doc(c,'명선',{character:{kind:'overview',category:null,base:null,sourceNpcId:null}})];
 const sent=[],queueId='ngs.local.00000000-0000-4000-8000-000000000000';
 const resultId='request.official.'+await sha256Hex(new TextEncoder().encode(JSON.stringify(['request.official.v1','local','binari',queueId])));
 let created,showResult=false;
 const request=async path=>{
  const u=new URL(path,location.href);
  if(u.pathname==='/api/story-workspace'){
   if(u.searchParams.get('view')==='characters')return {characters,plans:[]};
   if(u.searchParams.get('view')==='directions')return {directions:[]};
   return {stories,variants:showResult&&created?[created]:[]};
  }
  return {items:[],results:[]};
 };
 function check(ok,label){if(!ok)throw Error(label);}
 const select=(s,v)=>{s.value=v;s.dispatchEvent(new Event('change',{bubbles:true}));};
 const btn=(s,root=document)=>[...root.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===s||b.textContent===s);
 const until=async fn=>{for(let i=0;i<60&&!fn();i++)await new Promise(r=>setTimeout(r,15));return fn();};
 const view=document.querySelector('#view'),flag=document.querySelector('#result'),ctrl=new AbortController();
 try{
  await mountContentFlow({detail:view,projectId:'binari',request,item:a,signal:ctrl.signal,
   navigate:p=>'/?'+new URLSearchParams({catalogArea:'content-flow',...p}),session:{storyEnabled:true},pollMs:50,
   submit:async cmd=>{sent.push(cmd);created=doc(resultId,cmd.payload.title,{design:cmd.payload.design});
    return Response.json({status:'queued',queueId},{status:202});}});
  check(view.querySelector('.flow-center h3').textContent==='초반 이야기','wrong starting story');
  check(view.querySelector('[data-relationship="참조·원본"]').textContent.includes('명선'),'exact character link absent');
  check([...view.querySelectorAll('.flow-story-frame .flow-story-subframe h4')].map(x=>x.textContent).join('/')==='챕터/대사/연출/등장인물','four groups must sit inside the story frame');
  check(!view.querySelector('.flow-story-frame .flow-character-frame')&&view.querySelector('.flow-character-frame h4').textContent==='캐릭터 설계','character frame must stay outside');
  check(await until(()=>view.querySelector('.flow-story-reference-wire path')?.hasAttribute('d')),'external character reference wire missing');
  const family=s=>getComputedStyle(view.querySelector(s)).getPropertyValue('--flow-family').trim();
  const fill=s=>getComputedStyle(view.querySelector(s)).backgroundColor;
  check(family('.flow-story-frame')!==family('.flow-character-frame'),'frames share the same color family');
  check(family('.flow-story-frame')===family('.flow-story-subframe')&&family('.flow-character-frame')===family('.flow-character-frame .flow-card'),'descendants lost the frame color family');
  check(fill('.flow-story-frame')!==fill('.flow-story-subframe')&&fill('.flow-character-frame')!==fill('.flow-character-frame .flow-card'),'same fill masks the hierarchy');
  check(btn('대사 추가').disabled&&btn('연출 이미지 추가').disabled,'chapter prerequisite was not enforced');
  view.querySelector('.flow-card-title').click();
  check(view.querySelector('.flow-center h3').textContent==='명선','focus did not change');
  btn('스토리로 돌아가기').click();
  select(view.querySelector('.flow-select'),b);
  check(!view.querySelector('[data-relationship="참조·원본"]'),'other story inherited character');
  select(view.querySelector('.flow-select'),a);
  btn('챕터 추가').click();
  check(await until(()=>document.querySelector('dialog.story-editor[open]')),'formal editor not opened');
  const dlg=document.querySelector('dialog.story-editor[open]');
  dlg.querySelector('input').value='아이의 집';
  dlg.querySelector('textarea').value='출산 자리부터 첫 울음까지';
  btn('생성 요청 보내기',dlg).click();
  check(await until(()=>sent.length===1&&view.textContent.includes('게시 반영 대기')),'queue acknowledgement missing');
  check(sent[0].requestType==='story.derive'&&sent[0].payload.design.story.id===a,'wrong formal story pin');
  check(await until(()=>!document.querySelector('dialog.flow-intake[open]')),'intake did not return to the flow after acceptance');
  showResult=true;
  check(await until(()=>view.querySelector('[data-relationship="하위 콘텐츠"]').textContent.includes('아이의 집')),'published chapter missing');
  check(!view.textContent.includes('게시 반영 대기'),'matching published receipt still pending');
  check(new URL(location.href).searchParams.get('catalogArea')==='content-flow','flow route changed');
  flag.textContent='PASS';
 }catch(e){flag.textContent='FAIL '+e.message;}finally{ctrl.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9.-]+\.(?:mjs|css)$/u.test(path)){res.writeHead(404).end();return;}
  const file=new URL('../build'+path,import.meta.url);
  res.setHeader('content-type',path.endsWith('.css')?'text/css':'text/javascript');
  const stream=createReadStream(file);stream.on('error',()=>res.end(''));stream.pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const {stdout}=await exec(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
  '--dump-dom','--virtual-time-budget=10000','http://127.0.0.1:'+server.address().port+'/?catalogArea=content-flow'],{timeout:25000,maxBuffer:2*1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/u,stdout.match(/<p id="result">[^<]*<\/p>/u)?.[0]);
});
