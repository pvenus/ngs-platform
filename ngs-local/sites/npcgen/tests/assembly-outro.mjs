import test from 'node:test';
import {assemblyStoryFinished} from '../build/assembly-story-play.mjs';
import assert from 'node:assert/strict';
import {assemblyOutroEnvelope,assemblyOutroClipDuration} from '../build/assembly-outro.mjs';
test('outro music fades over three seconds at the montage boundaries, not at the source song ending',()=>{
 const duration=49100;
 assert.equal(assemblyOutroEnvelope(0,duration),0);
 assert.equal(assemblyOutroEnvelope(1500,duration),.5);
 assert.equal(assemblyOutroEnvelope(3000,duration),1);
 assert.equal(assemblyOutroEnvelope(duration-3000,duration),1);
 assert.equal(assemblyOutroEnvelope(duration-1500,duration),.5);
 assert.equal(assemblyOutroEnvelope(duration,duration),0);
 assert.equal(assemblyOutroEnvelope(1500,3000),1);
});
test('outro only resumes after the final story cue has completed and applies fades outside/inside a native clip as authored',()=>{
 const flow={finishAfterTriggerId:'puddle',triggers:[{id:'puddle'}]};
 assert.equal(assemblyStoryFinished(flow,{index:1,activeId:null}),true);
 assert.equal(assemblyStoryFinished(flow,{index:1,activeId:'puddle'}),false);
 assert.equal(assemblyStoryFinished(flow,{index:0,activeId:null}),false);
 const media=81000/(16*.6);
 assert.equal(assemblyOutroClipDuration(media,{inMs:500,outMs:500,overlap:true}),media);
 assert.equal(assemblyOutroClipDuration(media,{inMs:500,outMs:500,overlap:false}),media+1000);
});

test('finished-stage outro opens one black modal, plays two exact clips with one music track, and restarts cleanly',
 {skip:!process.env.CHROME_BIN},async t=>{
 const {createServer}=await import('node:http'),{execFile}=await import('node:child_process');
 const {promisify}=await import('node:util'),{mkdtemp,readFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os'),{join}=await import('node:path');
 const root=new URL('../build/',import.meta.url);
 const html=`<!doctype html><link rel="stylesheet" href="/local-project-page.css"><button id="unrelated">Game input</button><main></main><p id="result">pending</p>
 <script type="module">
 import {mountAssemblyOutro} from '/assembly-outro.mjs';
 import {nativeCinematicPlayback} from '/cinematic-sequence-contract.mjs';
 const assert=(condition,note)=>{if(!condition)throw Error(note);};
 const doc=document,main=doc.querySelector('main'),status=doc.querySelector('#result'),abort=new AbortController(),seen=[],rates=[];
 const id=s=>'request.official.'+s.repeat(64),sha='c'.repeat(64),fade={inMs:400,outMs:400,overlap:true};
 const clips=[{sequenceId:id('a'),playbackRate:.5,fade},{sequenceId:id('b'),playbackRate:.7,fade,titleCard:{title:'비나리',subtitle:'BINARI'}}];
 const frames=Array.from({length:81},(_,index)=>({index,sha256:sha,bytes:69}));
 let wall=0,restarts=0,autoplays=0;
 const seenCards=[];
 const nativePlay=HTMLMediaElement.prototype.play,nativePause=HTMLMediaElement.prototype.pause;
 // Use the real frame decoding, canvas, dialog and animation batching; replace only
 // the test clock and audio transport so this portable fixture takes under a second.
 window.requestAnimationFrame=fn=>setTimeout(()=>{wall+=500;fn(wall);},1);
 window.cancelAnimationFrame=clearTimeout;
 HTMLMediaElement.prototype.play=function(){
  autoplays++;assert(this.src.includes(id('d'))&&this.src.includes(sha),'wrong score selected');return Promise.resolve();
 };
 HTMLMediaElement.prototype.pause=function(){};
 const audioVolume=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'volume');
 Object.defineProperty(HTMLMediaElement.prototype,'volume',{...audioVolume,set(value){rates.push(value);audioVolume.set.call(this,value);}});
 try{
  const observer=new MutationObserver(()=>{
   const d=main.querySelector('dialog'),i=d?.dataset.outroClipId;
   if(i&&seen.at(-1)!==i){seen.push(i);const title=d?.querySelector('.assembly-outro-title-card');seenCards.push(title?[title.querySelector('h2').textContent,title.querySelector('p').textContent]:null);}
  });
  observer.observe(main,{subtree:true,attributes:true,attributeFilter:['data-outro-clip-id']});
  await mountAssemblyOutro({parent:main,outro:{clips,bgm:{id:id('d'),sha256:sha}},projectId:'binari',signal:abort.signal,
   request:async path=>{const req=new URL(path,location.href),sequenceId=req.searchParams.get('sequence');return {sequence:{
    schemaVersion:'ngs.cinematic-sequence-result.v1',projectId:'binari',officialRequestId:sequenceId,sourceSha256:sha,width:160,height:160,masterFps:16,frameCount:81,frames,playback:nativeCinematicPlayback(81)}};},
   onRestart:()=>{restarts++;abort.abort();},onComplete:()=>{assert(main.querySelector('dialog').open,'not modal');}});
  const dlg=main.querySelector('dialog');
  assert(dlg.dataset.outroComplete==='true','not completed');assert(seen.join()===clips.map(c=>c.sequenceId).join(),'wrong clip order');
  assert(seenCards.length===2&&seenCards[0]===null&&seenCards[1].join(' ')==='비나리 BINARI','wrong title card text or timing');
  assert(autoplays>=1&&rates[0]===0&&rates.at(-1)===0&&Math.max(...rates)===.35,'wrong score envelope');
  assert(getComputedStyle(dlg).backgroundColor==='rgb(0, 0, 0)','not black');
  dlg.querySelector('.assembly-outro-restart').click();assert(restarts===1&&!main.querySelector('dialog'),'dialog not cleaned up');observer.disconnect();status.textContent='PASS';
 }catch(error){status.textContent=error.message;}
 </script>`;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOYsGDDfwAGhALgHvog9AAAAABJRU5ErkJggg==','base64');
 const server=createServer(async(req,res)=>{
  try{
   const path=new URL(req.url,'http://127.0.0.1').pathname;
   if(path==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;}
   if(path==='/api/cinematic-workspace'){res.setHeader('content-type','image/png');res.end(png);return;}
   if(path==='/api/audio-workspace'){res.writeHead(204).end();return;}
   if(!/^\/[a-z0-9.-]+\.(?:mjs|css)$/u.test(path)){res.writeHead(404).end();return;}
   res.setHeader('content-type',path.endsWith('.css')?'text/css':'text/javascript');
   res.end(await readFile(new URL(path.slice(1),root)));
  }catch{res.writeHead(404).end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const profile=await mkdtemp(join(tmpdir(),'ngs-outro-browser-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--no-first-run','--disable-background-networking','--user-data-dir='+profile,
  '--virtual-time-budget=8000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:30000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
