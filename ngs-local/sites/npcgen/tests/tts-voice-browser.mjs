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
test('Local TTS request dialog uses the selected NPC and displays queue versus registration honestly',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'tts-browser-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {mountAudioCatalog,ttsVoiceSample} from '/local-audio-workspace.mjs';
 const el=id=>document.getElementById(id),check=(value,label)=>{if(!value)throw Error(label);};
 const submitted=[],accepted=[];
 const controller=new AbortController();
 try{
  await mountAudioCatalog({kind:'tts',items:el('items'),tools:el('tools'),detail:el('detail'),signal:controller.signal,
   request:async path=>{check(path.includes('kind=tts'),'wrong catalog');return {results:[]};},navigate:()=>'/',
   ttsVoiceEnabled:true,loadNpcs:async()=>[{id:'npc.seojin-b09',name:'서진'}],autoRefreshSeconds:0,
   submit:async command=>{submitted.push(command);return submitted.length===1?
    Response.json({error:'NGS_AUDIO_TTS_UNAVAILABLE'},{status:503}):
    Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});},
   onAccepted:r=>accepted.push(r)});
  const add=el('tools').querySelector('[aria-label="TTS 생성 요청"]');
  check(add&&!add.disabled,'TTS icon disabled');add.click();
  for(let i=0;i<30&&!document.querySelector('option[value="npc.seojin-b09"]');i++)await new Promise(resolve=>setTimeout(resolve,5));
  const dialog=document.querySelector('dialog[open]'),npc=dialog.querySelector('select'),label=dialog.querySelector('input'),brief=dialog.querySelector('textarea');
  check(dialog.textContent.includes(ttsVoiceSample)&&dialog.textContent.includes('다듬을 수'),'starting draft missing');
  npc.value='npc.seojin-b09';npc.dispatchEvent(new Event('change'));
  check(label.value==='서진 · 기준 목소리','NPC label missing');
  brief.value='낮고 침착하게 말하다가 마지막은 부드럽게.';
  const form=dialog.querySelector('form');
  form.requestSubmit();
  for(let i=0;i<30&&!dialog.textContent.includes('서비스가 준비되지 않았습니다');i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(!npc.disabled&&!brief.disabled,'explicit rejection treated as uncertain');
  form.requestSubmit();
  for(let i=0;i<30&&!accepted.length;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(accepted.length===1&&submitted.length===2,'missing acknowledgment');
  check(submitted[1].requestType==='audio.tts.voice.generate'&&submitted[1].payload.npcId===npc.value&&
    submitted[1].payload.voiceDirection===brief.value&&!('referenceText' in submitted[1].payload),'wrong formal payload');
  check(el('detail').textContent.includes('전송 대기열')&&!document.querySelector('dialog[open]'),'false registration or dialog still open');
  el('result').textContent='PASS';
 }catch(e){el('result').textContent=e.message;}finally{controller.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=5000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
