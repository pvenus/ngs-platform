import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,existsSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
const chrome=process.env.CHROME_BIN;
test('new scene graph adds authored states, directed arrow, and keeps a missing reference when saving',{skip:!chrome||!existsSync(chrome)},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'assembly-chrome-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><aside><ul id="items"></ul></aside><div id="tools"></div><main id="detail"></main><p id="result">working</p><script type="module">
 import {mountAssemblySceneEditor} from '/assembly-scene-editor.mjs';
 import {sha256Hex} from '/browser-sha256.mjs';
 const find=(text,root=document)=>[...root.querySelectorAll('button')].find(x=>x.textContent===text);
 const expect=(v,m)=>{if(!v)throw Error(m);};
 const wait=async fn=>{for(let i=0;i<30;i++){if(fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('timeout');};
 let sent,stored;
 const queueId='ngs.space.00000000-0000-4000-8000-000000000000';
 const sha=await sha256Hex(new TextEncoder().encode(JSON.stringify(['request.official.v1','space','binari',queueId])));
 const oid='request.official.'+sha,id='assembly.scene.'+sha;
 try {
  await mountAssemblySceneEditor({items:document.querySelector('#items'),tools:document.querySelector('#tools'),detail:document.querySelector('#detail'),
    projectId:'binari',navigate:({item})=>item?'/?item='+item:'/',signal:new AbortController().signal,
    request:async path=>{
     const url=new URL(path,location.href);
     if(url.pathname==='/api/prop-workspace')return {props:[]};
     if(url.searchParams.has('item')){expect(url.searchParams.get('item')===id,'Wrong published ID');return {assembly:stored};}
     return {assemblies:stored?[{id,title:stored.content.title}]:[]};
    },
    submit:async ({payload})=>{
      sent=payload;stored={id,revision:1,officialRequestId:oid,content:payload.content};
      return Response.json({queueId,status:'queued'},{status:202});
    },
  });
  find('상태 추가').click();
  const first=document.querySelector('.scene-editor-card').dataset.stateId;
  find('상태 추가').click();
  const second=document.querySelectorAll('.scene-editor-card')[1].dataset.stateId;
  document.querySelector('[data-state-id="'+first+'"]').click();
  const inspector=document.querySelector('.scene-editor-inspector');
  inspector.querySelector('select').value=second;find('화살표 연결',inspector).click();
  const edge=document.querySelector('path[data-from]');
  expect(edge.dataset.from===first&&edge.dataset.to===second&&!!edge.getAttribute('marker-end'),'No directed arrow');
  inspector.querySelectorAll('select')[1].value='prop';
  inspector.querySelectorAll('input')[1].value='missing.prop';
  find('참조 연결',inspector).click();
  await wait(()=>inspector.textContent.includes('참조 없음'));
  expect(!find('저장').disabled,'Broken reference blocks save');
  find('저장').click();
  await wait(()=>document.querySelector('.flow-status').textContent==='저장 완료');
  expect(sent.target.kind==='scene-graph'&&sent.target.path==='new'&&sent.content.references[0].id==='missing.prop','Wrong save envelope');
  expect(new URL(location.href).searchParams.get('item')===id,'Missing backend ID after save');
  document.querySelector('#result').textContent='PASS';
 }catch(e){document.querySelector('#result').textContent='FAIL '+e.message;}
 </script>`;
 const server=createServer((req,res)=>{
  if(req.url==='/')return res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(html);
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(!/^\/[a-z0-9.-]+\.(?:m?js|css)$/u.test(pathname))return res.writeHead(404).end();
  res.setHeader('content-type',pathname.endsWith('.css')?'text/css':'text/javascript');
  const stream=createReadStream(new URL('../build'+pathname,import.meta.url));stream.on('error',()=>res.end(''));stream.pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const {stdout}=await promisify(execFile)(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,
 '--window-size=1440,900','--dump-dom','--virtual-time-budget=12000','http://127.0.0.1:'+server.address().port+'/'],{timeout:26000,maxBuffer:2*1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/u,stdout.match(/<p id="result">[^<]*<\/p>/u)?.[0]);
});
