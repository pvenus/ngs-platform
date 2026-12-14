import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const browser=process.env.CHROME_BIN;
const available=()=>{try{accessSync(browser);return true;}catch{return false;}};
test('NPC tabs keep the V2V route; SpriteSheet submits portrait or V2V through the same request',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-spritesheet-browser-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><h3>목록</h3><span id="tools"></span><ul id="items"></ul></aside>
 <section id="detail"></section></main><p id="result">running</p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 import {mountNpcSpritesheet} from '/npc-spritesheet-ui.mjs';
 const el=id=>document.getElementById(id),controller=new AbortController(),fail=m=>{throw Error(m);};
 const check=(ok,m)=>{if(!ok)fail(m);};
 const npc={id:'npc.fixture',name:'서진'},id='request.official.'+'a'.repeat(64),sha='b'.repeat(64);
 const frames=Array.from({length:16},(_,i)=>({url:'/api/npc-workspace?'+new URLSearchParams({
  projectId:'binari',npcId:npc.id,media:'sprite-frame/'+id+'/se/quarter/'+i,sha256:sha}),
  sha256:sha,editBasis:{revision:1,officialRequestId:id}}));
 const sheet={frames,width:301,height:259,columns:4,rows:4,frameCount:16,sourceWidth:1207,sourceHeight:1039};
 const published={id,name:'기존 동작',variants:['quarter','pixel'],portraitLabel:'전투',portraitName:'standard-combat',motionPrompt:'짧은 베기',directions:[{direction:'se',artifacts:{quarter:sheet}},{direction:'nw',artifacts:{pixel:sheet}}]};
 const v2vItemId='animation.'+'c'.repeat(64);
 const directions=['n','ne','e','se','s','sw','w','nw'].map(direction=>({direction,frames:frames.map(f=>({rawUrl:f.url}))}));
 const baseId='request.official.'+'d'.repeat(64);
 const baseFrames=frames.map((f,i)=>({...f,sha256:(i.toString(16)).repeat(64),
  url:f.url.replace(id,baseId).replace(sha,(i.toString(16)).repeat(64))}));
 const base={id:baseId,name:'V2V 원본',variants:['quarter'],portraitLabel:'대표',v2vItemId,directions:[
  {direction:'se',artifacts:{quarter:{...sheet,frames:baseFrames,width:512,height:512,sourceWidth:2048,sourceHeight:2048}}}]};
 const data={projectId:'binari',npc,npcs:[npc],spriteAnimations:[published,base],
  animationCatalog:[{id:v2vItemId,name:'서진 중년 B09-걷기 · 축소',directionCount:8,frameSets:[{directions}]}],
  eightWayReferences:[{id:'standard-combat',name:'전투'},{id:'standard-representative',name:'대표'}],i2vPortraits:['n','ne','se','s','sw','nw'].map(direction=>({direction,sourceId:'standard-combat',stage:'original'}))};
 let posted;
 try{
  await loadNpcFolder({search:new URLSearchParams(location.search),projectId:'binari',signal:controller.signal,note:()=>{},
   request:async url=>new URL(url,location.origin).searchParams.has('npcId')?data:{npcs:[npc]},
   submitOneStop:async command=>{posted=command;if(command.requestType.endsWith('.redraw'))return new Response('{}',{status:400});return new Response(JSON.stringify({officialRequestId:id,status:'registered'}),{status:201});},
   items:el('items'),detail:el('detail'),workspace:el('workspace'),listTools:el('tools')});
  const detail=el('detail'),split=detail.querySelector('[data-catalog-media="npc-spritesheet"]'),tab=detail.querySelector('#npc-tab-animations');
  check(tab.textContent==='V2V'&&tab.href.includes('npcTab=animations'),'V2V route');
  check(split.firstElementChild.matches('.cinematic-animation-list')&&split.lastElementChild.matches('.cinematic-animation-preview'),'shared split');
  const roster=[...split.querySelectorAll('.cinematic-animation-select')];
  check(roster.length===3&&roster[0].textContent.includes('축소')&&roster[1].textContent.includes('픽셀'),'independent variant list entries');
  check(!split.querySelector('[aria-label="SpriteSheet 결과 형식"]'),'no format dropdown');
  check(split.querySelectorAll('[data-direction]').length===8&&split.querySelector('[data-direction=se] img').src.includes('sprite-frame'),'direction display');
  split.querySelector('[aria-label="SpriteSheet 신규 생성"]').click();
  const dialog=detail.querySelector('dialog[open]'),form=dialog.querySelector('form'),fields=form.querySelectorAll('input');
  check(dialog.querySelector('header.npc-i2v-preview-header h2')?.id===dialog.getAttribute('aria-labelledby'),'shared request header');
  const field=fields[0].closest('.prop-form-field'),mode=form.querySelector('select');
  check(field&&mode.closest('.prop-form-field')&&getComputedStyle(fields[0]).fontFamily===getComputedStyle(mode).fontFamily,'shared field typography');
  check(form.querySelector('footer button[type=submit]')?.classList.contains('npc-one-stop-submit'),'shared primary action in footer');
  const isNarrow=matchMedia('(max-width:640px)').matches;
  check(getComputedStyle(form.querySelector('.one-stop-location')).gridTemplateColumns.split(' ').length===(isNarrow?1:2)&&
   dialog.scrollWidth<=dialog.clientWidth,'responsive request field grid');
  fields[0].value='회전 베기';fields[1].checked=false;fields[1].dispatchEvent(new Event('change'));form.querySelector('textarea').value='바깥에서 크게 벤다.';
  form.requestSubmit();
  for(let i=0;i<25&&!posted;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(posted.requestType==='npc.animation.spritesheet','request type');
  check(JSON.stringify(posted.payload)===JSON.stringify({schemaVersion:'ngs.npc-animation-spritesheet.v1',projectId:'binari',
   npcId:npc.id,name:'회전 베기',portraitName:'standard-combat',variants:['pixel'],motionPrompt:'바깥에서 크게 벤다.'}),'request body');
  for(let i=0;i<50&&dialog.isConnected;i++)await new Promise(resolve=>setTimeout(resolve,5));
  posted=null;
  split.querySelector('[aria-label="SpriteSheet 신규 생성"]').click();
  const v2vForm=detail.querySelector('dialog[open] form'),pick=[...v2vForm.querySelectorAll('select')];
  check(getComputedStyle(pick[1].parentElement).display==='none','V2V group hidden in portrait mode');
  pick[0].value='v2v';pick[0].dispatchEvent(new Event('change'));
  check(pick[1].value===v2vItemId&&pick[3].value==='standard-representative','one complete V2V group, default representative');
  check(getComputedStyle(v2vForm.querySelector('textarea').parentElement).display==='none'&&getComputedStyle(v2vForm.querySelector('fieldset')).display==='none','no variants or prompt in V2V mode');
  check(v2vForm.textContent.includes('1024×1024 한 장')&&!v2vForm.textContent.includes('4열×2행'),'single sheet only');
  check([...pick[2].options].map(x=>x.value).join() === '16,12,9','three sampling grids');
  pick[2].value='12';
  v2vForm.requestSubmit();
  for(let i=0;i<25&&!posted;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(posted?.requestType==='npc.animation.spritesheet'&&JSON.stringify(posted.payload)===JSON.stringify({
   schemaVersion:'ngs.npc-animation-spritesheet.v1',projectId:'binari',npcId:npc.id,name:'서진 중년 B09-걷기',
   portraitName:'standard-representative',v2vItemId,v2vFrameCount:12}),'one exact V2V request');
  for(let i=0;i<50&&v2vForm.isConnected;i++)await new Promise(resolve=>setTimeout(resolve,5));
  posted=null;
  const retry=split.querySelector('[data-direction=se] figcaption button');
  retry.click();
  const directionForm=detail.querySelector('dialog[open] form');
  check(!posted&&directionForm.textContent.includes('선택한 형식만 교체'),'direction confirmation before submit');
  directionForm.requestSubmit();
  for(let i=0;i<25&&!posted;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(posted?.requestType==='npc.animation.spritesheet'&&posted.payload.selectedDirection==='se'&&posted.payload.replaceItemId===id&&posted.payload.expectedFrameSha256.length===16&&
   posted.payload.variants.join(',')==='quarter'&&posted.payload.motionPrompt==='짧은 베기','one exact scoped request reuses source inputs');
  for(let i=0;i<50&&directionForm.isConnected;i++)await new Promise(resolve=>setTimeout(resolve,5));
  posted=null;
  split.querySelector('[data-direction=se] button').click();
  const editor=detail.querySelector('.npc-spritesheet-editor[open]'),screen=editor.querySelector('.npc-spritesheet-edit-canvas');
  const byText=text=>[...editor.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===text);
  for(let i=0;i<200&&!byText('일시정지');i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(!!byText('일시정지'),'frame loop starts');
  byText('일시정지').click();
  const viewport=editor.querySelector('.npc-spritesheet-viewport'),stage=screen.getBoundingClientRect(),bounds=editor.getBoundingClientRect();
  check((innerWidth>=1000?stage.width===602:stage.width<602)&&screen.width===301&&screen.height===259,'2x preview when space permits, unchanged frame pixels: '+[innerWidth,innerHeight,stage.width,stage.height,screen.width,screen.height].join('/'));
  check(Math.abs(stage.width/stage.height-301/259)<0.02,'responsive preview preserves aspect');
  check(viewport.scrollWidth<=viewport.clientWidth+1&&viewport.scrollHeight<=viewport.clientHeight+1&&
   editor.scrollWidth<=editor.clientWidth+1&&editor.scrollHeight<=editor.clientHeight+1&&bounds.bottom<=innerHeight,'preview and controls fit without scrolling: '+[innerWidth,innerHeight,viewport.scrollWidth,viewport.clientWidth,viewport.scrollHeight,viewport.clientHeight,editor.scrollWidth,editor.clientWidth,editor.scrollHeight,editor.clientHeight,bounds.bottom].join('/'));
  check(editor.textContent.includes('원본 1207×1039px')&&editor.textContent.includes('프레임 301×259px'),'actual source and frame dimensions');
  const grid=editor.querySelector('.npc-spritesheet-guide'),g=grid.getContext('2d');
  check(grid.width===602&&grid.height===518&&g.getImageData(301,15,1,1).data[3]>g.getImageData(321,15,1,1).data[3]&&g.getImageData(501,15,1,1).data[3]>g.getImageData(321,15,1,1).data[3],'centered 10px and 100px grids');
  check(!!byText('재생').querySelector('svg')&&!byText('재생').textContent,'icon-only controls');
  const key=k=>screen.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}));
  editor.querySelector('[aria-label="1번 프레임"]').click();
  byText('선택 프레임 새로 뽑기').click();
  const redraw=editor.querySelector('dialog[open]'),redrawPrompt=redraw.querySelector('textarea'),redrawSubmit=redraw.querySelector('button[type=submit]');
  check(redraw.textContent.includes('앞 프레임은 사용하지 않아요')&&redrawPrompt.required,'first frame prompt');
  redrawPrompt.value='더 묵직한 준비 자세';
  redrawPrompt.dispatchEvent(new KeyboardEvent('keydown',{key:'d',bubbles:true}));
  check(editor.querySelector('[aria-label="1번 프레임"]').getAttribute('aria-pressed')==='true','D inside prompt does not scrub');
  redraw.querySelector('form').requestSubmit();
  for(let i=0;i<100&&(!posted||redrawSubmit.disabled);i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(posted?.requestType==='npc.animation.spritesheet.frame.redraw'&&posted.payload.content.previousSha256===null&&posted.payload.target.path.endsWith('/raw-0.png'),'first redraw posts no predecessor');
  for(const b of redraw.querySelectorAll('button'))if(b.textContent==='닫기')b.click();
  for(let i=0;i<100&&redraw.isConnected;i++)await new Promise(resolve=>setTimeout(resolve,5));
  posted=null;
  const pixels=screen.getContext('2d'),alpha=(ctx,x,y)=>ctx.getImageData(x,y,1,1).data[3];
  check(alpha(pixels,11,10)===255&&alpha(pixels,31,10)===0,'first frame view');
  const xScale=editor.querySelector('[data-axis=scaleX]'),yScale=editor.querySelector('[data-axis=scaleY]');
  const setScale=(input,n)=>{input.value=String(n);input.dispatchEvent(new Event('input',{bubbles:true}));};
  const baseline=pixels.getImageData(0,0,screen.width,screen.height).data;
  setScale(xScale,160);setScale(yScale,65);setScale(xScale,75);setScale(yScale,200);
  setScale(xScale,100);setScale(yScale,100);
  check(pixels.getImageData(0,0,screen.width,screen.height).data.every((v,i)=>v===baseline[i]),'uncommitted scale toggles recover exact source pixels');
  screen.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true}));
  screen.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true,bubbles:true}));
  check(alpha(pixels,11,10)===0&&alpha(pixels,31,10)===255,'first frame moved');
  screen.dispatchEvent(new KeyboardEvent('keydown',{key:'ㅁ',code:'KeyA',bubbles:true}));check(editor.querySelector('[aria-label="16번 프레임"]').getAttribute('aria-pressed')==='true','A wraps from first to last');
  key('D');check(editor.querySelector('[aria-label="1번 프레임"]').getAttribute('aria-pressed')==='true','D wraps from last to first');
  key('d');
  check(alpha(pixels,11,10)===255&&alpha(pixels,31,10)===0,'second frame unchanged');
  screen.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',shiftKey:true,bubbles:true}));
  check(alpha(pixels,11,10)===0&&alpha(pixels,11,20)===255,'second frame moved');
  setScale(xScale,110);setScale(yScale,80);
  check(posted===null,'scale edits are local until Apply');
  byText('선택 프레임 앞으로 이동').click();
  check(editor.querySelector('[aria-label="1번 프레임"]').getAttribute('aria-pressed')==='true','selected frame reorders to first');
  editor.querySelector('[aria-label="3번 프레임"]').click();
  byText('선택 프레임 삭제').click();
  check(editor.querySelectorAll('.npc-spritesheet-frame-choice').length===15,'deletion remains in local draft');
  byText('한 번에 적용').click();
  for(let i=0;i<200&&!posted;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(posted?.requestType==='file.update','official edit request');
  const p=posted.payload;
  check(p.target.path===npc.id+'/spritesheets/'+id+'/se/quarter/frames'&&p.target.kind==='spritesheet'&&p.expected.officialRequestId===id&&p.content.basis.length===16,'pinned exact sprite target');
  check(p.content.frames.length===15&&p.content.frames[0].index===1&&p.content.frames[0].y===10&&p.content.frames[0].scaleX===110&&p.content.frames[0].scaleY===80&&p.content.frames[1].index===0&&p.content.frames[1].x===20&&!p.content.frames.some(r=>r.index===2),'one batch includes all offsets order and deletion');
  for(let i=0;i<50&&!editor.querySelector('[role=status]').textContent.includes('접수');i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(editor.querySelector('[role=status]').textContent.includes('접수'),'request status');
  posted=null;
  byText('닫기').click();byText('저장하지 않고 닫기')?.click();
  for(let i=0;i<25&&detail.querySelector('.npc-spritesheet-editor');i++)await new Promise(resolve=>setTimeout(resolve,5));
  const previewPanel=document.createElement('div');document.body.append(previewPanel);
  const baseOnly={...data,spriteAnimations:[base]};
  mountNpcSpritesheet(baseOnly,previewPanel,controller.signal,{readLatest:async()=>baseOnly,submit:async command=>{
   posted=command;return new Response(JSON.stringify({officialRequestId:id,status:'registered'}),{status:201});
  }});
  previewPanel.querySelector('[data-direction=se] button').click();
  const baseEditor=previewPanel.querySelector('.npc-spritesheet-editor[open]');
  check(baseEditor,'independent base preview opens');
  const up=[...baseEditor.querySelectorAll('button')].find(b=>b.textContent==='2배 업스케일 요청');
  check(up,'standalone upscale action available');
  for(let i=0;i<200&&up.disabled;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(!up.disabled,'base direction enables standalone upscale');
  up.click();check(posted===null,'opening dialog does not submit');
  baseEditor.querySelector('dialog[open] form').requestSubmit();
  for(let i=0;i<200&&!posted;i++)await new Promise(resolve=>setTimeout(resolve,5));
  check(posted?.requestType==='npc.animation.spritesheet.upscale','new formal request type');
  check(posted.payload.sourceItemId===baseId&&posted.payload.direction==='se'&&posted.payload.name==='V2V 원본 · 2배'&&
   posted.payload.sourceFrameSha256.join()===baseFrames.map(f=>f.sha256).join(),'exact ordered frame hashes and source');
  el('result').textContent='PASS';
 }catch(error){el('result').textContent=error.message;}finally{controller.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(url.pathname==='/api/npc-workspace'){
   res.setHeader('Content-Type','image/svg+xml');
   const size=url.searchParams.get('media')?.includes('request.official.'+'d'.repeat(64))?'width="512" height="512"':'width="301" height="259"';
   return res.end('<svg xmlns="http://www.w3.org/2000/svg" '+size+'><rect x="10" y="10" width="4" height="4"/></svg>');
  }
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+url.pathname,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/?projectId=binari&catalogArea=npcs&item=npc.fixture&npcTab=spritesheet';
 for(const [width,height] of [[1200,1100],[500,900],[720,650]]){
  const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
   '--user-data-dir='+profile,'--window-size='+width+','+height,'--virtual-time-budget=12000','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
  assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
 }
});
