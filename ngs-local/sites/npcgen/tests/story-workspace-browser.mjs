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
test('Story UI queues a free-standing draft, edits speech separately from presentation, and assembles published resources',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'story-workspace-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><span id="tools"></span><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {sha256Hex} from '/browser-sha256.mjs';
 import {mountAssemblyStoryEditor} from '/assembly-story-play.mjs';
 import {mountStoryWorkspace} from '/story-workspace-ui.mjs';
 const get=id=>document.getElementById(id),check=(ok,label)=>{if(!ok)throw Error(label);};
 const wait=async f=>{for(let i=0;i<60;i++){if(f())return true;await new Promise(r=>setTimeout(r,17));}return false;};
 const id='request.official.'+'a'.repeat(64),actorId='request.official.'+'b'.repeat(64),sha='7'.repeat(64),voiceId='request.official.'+'d'.repeat(64),cinematicId='request.official.'+'e'.repeat(64);
 const script={roles:[{id:'hero',label:'주인공',description:'굿터의 방문객'}],beats:[
  {id:'begin',kind:'cinematic',roleId:null,text:'',direction:'굿터의 깃발 클로즈업'},
  {id:'speak',kind:'dialogue',roleId:'hero',text:'북이 울린다.',direction:'차분하게'},
 ]};
 const row={schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:id,officialRequestId:id,revision:1,
  title:'굿터',intent:'대사와 지문을 나누어 작성',script,bindings:{actors:[],cinematics:[],tts:[]}};
 const actor={schemaVersion:'ngs.actor-metadata.v1',projectId:'binari',actorId,officialRequestId:actorId,revision:1,
  settings:{name:'서진',npcId:'npc.seojin',tts:null,motions:[]},intent:'입장',characterNotes:'모자와 도포'};
 const lineTextSha256=await sha256Hex(new TextEncoder().encode(script.beats[1].text));
 const sent=[];
 let handle;
 const mount=async assembly=>{handle?.abort();handle=new AbortController();await mountStoryWorkspace({
  items:get('items'),detail:get('detail'),tools:get('tools'),projectId:'binari',assembly,signal:handle.signal,navigate:({item})=>'#'+item,
  request:async path=>path.startsWith('/api/story-workspace')?{stories:[row]}:path.startsWith('/api/actor-workspace')?{actors:[actor]}:path.startsWith('/api/npc-workspace')?{npcs:[{id:'npc.seojin',name:'서진'}]}:
   path.startsWith('/api/cinematic-workspace')?{scenes:[{title:'굿 장면',sequences:[cinematicId],clips:[]}]}:
   {results:[{title:'서진 대사',url:'/api/audio-workspace?projectId=binari&kind=tts&id='+voiceId+'&sha256='+sha,durationSeconds:2,ttsKind:'dialogue',story:{id},lineId:'speak',lineTextSha256,actorId,direction:'차분하게'}]},
  submit:async command=>{sent.push(command);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}
 });};
 const click=(root,caption)=>[...root.querySelectorAll('button')].find(b=>b.textContent===caption).click();
 const set=(node,value,event='input')=>{node.value=value;node.dispatchEvent(new Event(event,{bubbles:true}));};
 const dialog=()=>document.querySelector('dialog[open]');
 try {
  await mount(false);
  get('tools').querySelector('[aria-label="스토리 생성 요청"]').click();
  set(dialog().querySelector('input'),'굿판 A');set(dialog().querySelector('textarea'),'첫 장면과 대사 작성');
  click(dialog(),'등장인물 추가');
  check(await wait(()=>dialog().querySelector('select').options.length===2),'npc choices missing');
  set(dialog().querySelectorAll('input')[1],'주인공');
  set(dialog().querySelectorAll('textarea')[1],'길을 찾는다.');
  set(dialog().querySelector('select'),'npc.seojin','change');
  click(dialog(),'생성 요청 보내기');
  check(await wait(()=>sent.length===1&&!dialog()),'generate not submitted');
  check(sent[0].requestType==='story.generate'&&sent[0].payload.cast[0].npcId==='npc.seojin'&&!sent[0].payload.bindings,'generate did not send design cast');
  click(get('detail'),'대본 메타 수정');
  const boxes=dialog().querySelectorAll('textarea');
  set(boxes[2],'낭독할 문장.');set(boxes[3],'긴장한 낮은 목소리');
  click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===2&&!dialog()),'edit not submitted');
  check(sent[1].payload.expectedRevision===1&&sent[1].payload.script.beats[1].text==='낭독할 문장.'&&sent[1].payload.script.beats[1].direction==='긴장한 낮은 목소리','speech/direction mixed');
  await mount(true);click(get('detail'),'연결 수정');
  check(await wait(()=>dialog()?.querySelectorAll('select').length===3),'resources not offered');
  const [actors,clips]=dialog().querySelectorAll('select');
  set(actors,actorId,'change');set(clips,cinematicId,'change');set(dialog().querySelectorAll('select')[2],voiceId+'#'+sha,'change');
  click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===3&&!dialog()),'assembly not submitted');
  check(sent[2].payload.bindings.actors[0].actorId===actorId&&sent[2].payload.bindings.cinematics[0].cinematicId===cinematicId&&sent[2].payload.bindings.tts[0].sha256===sha,'assembly failed to preserve explicit pins');
  check(JSON.stringify(sent[2].payload.script)===JSON.stringify(script),'assembly rewrote script');
  Object.assign(row,{revision:2,officialRequestId:'request.official.'+'c'.repeat(64),bindings:sent[2].payload.bindings});
  await mount(false);click(get('detail'),'대본 메타 수정');
  set(dialog().querySelectorAll('textarea')[3],'속삭이듯');click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===4&&!dialog()),'direction-only update not submitted');
  check(sent[3].payload.bindings.tts.length===0&&sent[3].payload.bindings.actors.length===1&&sent[3].payload.bindings.cinematics.length===1,'unrelated pins changed or stale TTS remained');
  await mount(true);click(get('detail'),'연결 수정');
  check(await wait(()=>dialog()?.querySelectorAll('select').length===3),'current bindings not offered');
  check(dialog().querySelectorAll('select')[2].value===voiceId+'#'+sha,'valid existing audio not preserved');
  set(dialog().querySelectorAll('select')[0],'','change');
  check(dialog().querySelectorAll('select')[2].options.length===1,'audio still offered without current actor');
  click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===5&&!dialog()),'actor change not submitted');
  check(sent[4].payload.bindings.tts.length===0&&sent[4].payload.bindings.cinematics.length===1,'actor change left stale audio or removed cinematic');
  await mount(false);click(get('detail'),'대본 수정 요청');
  set(dialog().querySelector('textarea'),'서진이 대답하지 않게 고친다.');
  check(await wait(()=>dialog().querySelector('select')?.options.length===2),'revision npc choices missing');
  set(dialog().querySelector('select'),'npc.seojin','change');
  click(dialog(),'수정 요청 보내기');
  check(await wait(()=>sent.length===6&&!dialog()),'revision was not submitted');
  check(sent[5].requestType==='story.revise'&&sent[5].payload.storyId===id&&sent[5].payload.expectedRevision===2&&
   sent[5].payload.cast[0].npcId==='npc.seojin'&&!sent[5].payload.script,'revision did not preserve pin and distinct model request');
  const assembly=document.createElement('section');document.body.append(assembly);
  const bgmId='request.official.'+'f'.repeat(64);
  await mountAssemblyStoryEditor({parent:assembly,projectId:'binari',signal:handle.signal,
   assembly:{assemblyId:actorId,officialRequestId:actorId,revision:1,title:'조립',map:{mapId:id},puzzles:[]},
   request:async path=>path.startsWith('/api/story-workspace')?{stories:[]}:
    path.startsWith('/api/map-workspace')?{map:{graph:{regions:[]}}}:
    {results:[{title:'탐색곡',url:'/api/audio-workspace?projectId=binari&id='+bgmId+'&sha256='+sha,durationSeconds:60}]},
   submit:async command=>{sent.push(command);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}});
  const bgm=assembly.querySelector('label select');
  check(await wait(()=>bgm.options.length===2&&!bgm.disabled),'assembly BGM chooser missing');
  set(bgm,bgmId+':'+sha,'change');click(assembly,'연결 적용');
  check(await wait(()=>sent.length===7),'BGM update not submitted');
  const picked=sent[6].payload.content;
  check(picked.bgm.id===bgmId&&picked.bgm.sha256===sha&&!Object.hasOwn(picked,'storyFlow'),'BGM did not preserve story trigger bindings');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent=e.message;}finally{handle?.abort();}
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
  '--user-data-dir='+profile,'--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
