import {retryAssemblyRead} from '../build/assembly-play-preload.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createAssemblyPlayPreload} from '../build/assembly-play-preload.mjs';
import {nativeCinematicPlayback} from '../build/cinematic-sequence-contract.mjs';

const id=letter=>'request.official.'+letter.repeat(64),sha='c'.repeat(64),projectId='binari';
const p='/api/background-workspace?projectId=binari&image='+sha,bgm={id:id('a'),sha256:sha};
const actorFrame='/api/npc-workspace?projectId=binari&npcId=test&frame=0';
const clipId=id('b');
const result=(sequenceId=clipId,bytes=69)=>({sequence:{
 schemaVersion:'ngs.cinematic-sequence-result.v1',projectId,officialRequestId:sequenceId,
 sourceSha256:sha,width:160,height:160,masterFps:16,frameCount:81,
 frames:Array.from({length:81},(_,index)=>({index,sha256:sha,bytes})),playback:nativeCinematicPlayback(81)
}});
const body=(size=69,type='image/png')=>new Response(new Uint8Array(size),{headers:{'Content-Type':type}});

test('preload bounds fanout, deduplicates ordered-equivalent PNGs, wraps exact JSON, and rewires all downloaded URLs before play',async()=>{
 const controller=new AbortController();
 const received=new Map(),status=[],revoked=[];let active=0,peak=0,read=0,made=0;
 const loader=createAssemblyPlayPreload({signal:controller.signal,parallel:3,onProgress:v=>status.push(v),
  request:async url=>{assert.match(url,/sequence=/);read++;return result();},
  fetchMedia:async (url,{signal})=>{active++;peak=Math.max(peak,active);await wait(1,undefined,{signal});active--;
   received.set(url,(received.get(url)??0)+1);return body(69,url.includes('/api/audio')?'audio/wav':undefined);},
  makeUrl:()=>`blob:${++made}`,revokeUrl:url=>revoked.push(url)
 });
 const config={regions:[{src:p,pixelSrc:p,spiritSrc:'/api/background-workspace?image='+sha+'&projectId=binari'}]};
 const original={fps:20,urls:[actorFrame]},player={clip:()=>original};
 await loader.readPlaybackMedia({active:{bgm,outro:{clips:[{sequenceId:clipId}],bgm}},story:null,player,projectId,config});
 assert.equal(received.size,84);
 assert.equal(peak,3);assert.equal(read,1);
 assert.equal(max(received.values()),1);
 assert.equal(config.regions[0].src,config.regions[0].spiritSrc);
 assert.match(player.clip('walk','w',{sight:true}).urls[0],/^blob:/u);
 assert.equal(original.urls[0],actorFrame);
 await loader.request('/api/cinematic-workspace?sequence='+clipId+'&projectId='+projectId);
 assert.equal(read,1,'playing uses the exact JSON snapshot');
 assert.deepEqual(status.at(-1),{phase:'media',completed:84,total:84,bytes:84*69});
 assert.throws(()=>loader.assetUrl('/api/background-workspace?image=missing'),/NOT_READY/u);
 assert.equal(revoked.length,0);controller.abort();assert.equal(revoked.length,84);
 assert.throws(()=>loader.assetUrl(actorFrame),/Abort/u);
});
function max(iter){return Math.max(...iter);}

test('a missing result or navigation abort leaves the old configuration intact and revokes temporary media',async()=>{
 const c=new AbortController(),revoked=[],config={regions:[{src:p},{src:'/api/background-workspace?image='+'e'.repeat(64)}]};
 const fail=createAssemblyPlayPreload({request:async()=>({}),signal:c.signal,parallel:1,mediaRetryDelays:[0],
  fetchMedia:async u=>u.includes('e'.repeat(64))?new Response(null,{status:503}):body(),
  makeUrl:()=> 'blob:temporary',revokeUrl:u=>revoked.push(u)});
 await assert.rejects(fail.readPlaybackMedia({config,active:{},projectId}),{status:503});
 assert.equal(config.regions[0].src,p);assert.deepEqual(revoked,['blob:temporary']);
 let calls=0,release;
 const fetchMedia=async (_,{signal})=>{calls++;return await new Promise((resolve,reject)=>{
  release=()=>resolve(body());signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 });};
 const n=new AbortController(),loader=createAssemblyPlayPreload({request:async()=>({}),signal:n.signal,parallel:1,fetchMedia});
 const doing=loader.readPlaybackMedia({config,active:{},projectId});
 await Promise.resolve();
 n.abort();release?.();await assert.rejects(doing,/Abort/u);
 assert.equal(calls,1);
});

test('strict byte length and memory bound keep incomplete content out of play',async()=>{
 const c=new AbortController();
 const config={regions:[{src:p}]};
 const build=error=>createAssemblyPlayPreload({request:async()=>result(),signal:c.signal,parallel:1,
  fetchMedia:async()=>body(10),maxBytes:error==='size'?200:9,makeUrl:()=> 'blob:bad',revokeUrl:()=>{}});
 await assert.rejects(build('total').readPlaybackMedia({config,active:{},projectId}),/TOO_LARGE/u);
 await assert.rejects(build('size').readPlaybackMedia({active:{outro:{clips:[{sequenceId:clipId}],bgm}},projectId}),/ASSET_SIZE/u);
 assert.equal(config.regions[0].src,p);
});

test('published playback retries temporary read errors but not authorization or permanent pins',async()=>{
 let attempts=0;
 const signal=new AbortController().signal;
 const payload=await retryAssemblyRead(async()=>{
  if(++attempts<2)throw Object.assign(Error('temporary'),{status:503});
  return {backgrounds:[]};
 },{signal,delays:[0]});
 assert.equal(attempts,2);assert.deepEqual(payload,{backgrounds:[]});
 const denied=Object.assign(Error('denied'),{status:403});
 await assert.rejects(retryAssemblyRead(async()=>{attempts++;throw denied;},{signal,delays:[0]}),error=>error===denied);
 assert.equal(attempts,3);
});

test('all preload lanes pause together on 503 and completed files are not read again',async()=>{
 const paths=['a','b','c','d'].map(ch=>'/api/background-workspace?image='+ch.repeat(64));
 const reads=new Map();let paused=0;
 const loader=createAssemblyPlayPreload({request:async()=>({}),signal:new AbortController().signal,parallel:2,
  mediaRetryDelays:[30,50],makeUrl:()=> 'blob:ok',fetchMedia:async url=>{
   const n=(reads.get(url)??0)+1;reads.set(url,n);
   if(url===paths[1]&&n===1){paused=Date.now();return new Response(null,{status:503});}
   if(url===paths[0])await wait(8);
   if(url===paths[2]||url===paths[3])assert.ok(Date.now()-paused>=25);
   return body();
  }});
 await loader.readPlaybackMedia({projectId,active:{},config:{regions:paths.map(src=>({src}))}});
 assert.deepEqual(paths.map(x=>reads.get(x)),[1,2,1,1]);
});

test('each retry pass reads only the previous pass failures, stops on success, and caps retries at five',async()=>{
 const paths=['a','b','c'].map(ch=>'/api/background-workspace?image='+ch.repeat(64));
 const passes=[],calls=[],attempts=new Map(),controller=new AbortController();
 const loader=createAssemblyPlayPreload({request:async()=>({}),signal:controller.signal,parallel:1,
  onProgress:p=>{if(p.retryRound)passes.push([p.retryRound,p.retryCount]);},
  mediaRetryDelays:[0,0,0,0,0],makeUrl:()=> 'blob:ready',fetchMedia:async url=>{
   calls.push(url);const count=(attempts.get(url)??0)+1;attempts.set(url,count);
   if((url===paths[0]&&count<3)||(url===paths[1]&&count<2))return new Response(null,{status:503});
   return body();
  }});
 await loader.readPlaybackMedia({projectId,active:{},config:{regions:paths.map(src=>({src}))}});
 assert.deepEqual(calls,[...paths,paths[0],paths[1],paths[0]]);
 assert.ok(passes.some(([r,n])=>r===1&&n===2));
 assert.ok(passes.some(([r,n])=>r===2&&n===1));
 let tries=0;
 const terminal=createAssemblyPlayPreload({request:async()=>({}),signal:controller.signal,parallel:1,
  mediaRetryDelays:[0,0,0,0,0,0],fetchMedia:async()=>{tries++;return new Response(null,{status:503});}});
 await assert.rejects(terminal.readPlaybackMedia({projectId,active:{},config:{regions:[{src:paths[0]}]}}),{status:503});
 assert.equal(tries,6,'initial read plus five retry passes');
});

test('published play identifies the missing required dialogue portrait without hiding authorization errors',async()=>{
 const npcId='npc.gyeol',actorId=id('e'),storyId=id('f');
 const story={schemaVersion:'ngs.story-metadata.v1',projectId,storyId,officialRequestId:storyId,revision:1,title:'굿판',intent:'연출',
  script:{roles:[{id:'gyeol',label:'결',description:'수호령'}],beats:[{id:'line',kind:'dialogue',roleId:'gyeol',text:'아저씨.',direction:'낮게 말한다.'}]},
  bindings:{actors:[{roleId:'gyeol',actorId}],cinematics:[],tts:[{beatId:'line',voiceId:id('a'),sha256:sha}]}};
 const active={storyFlow:{triggers:[{fromBeatId:'line',toBeatId:'line'}]}};
 const actor={schemaVersion:'ngs.actor-metadata.v1',projectId,actorId,officialRequestId:actorId,revision:1,
  settings:{name:'결',npcId,tts:null,motions:[]},intent:'요청',characterNotes:'메모'};
 const voices=[];
 for(const status of [404,404,403]){
  const loader=createAssemblyPlayPreload({signal:new AbortController().signal,request:async url=>{
   if(url.startsWith('/api/actor-workspace?'))return {actors:[actor]};
   assert.ok(url.includes(npcId));
   throw Object.assign(Error('portrait error'),{status});
  },fetchMedia:async url=>{voices.push(url);return body(69,'audio/wav');},makeUrl:()=> 'blob:voice'});
  const play=loader.readPlaybackMedia({active,story,projectId});
  if(status===404)await assert.rejects(play,{message:'ASSEMBLY_DIALOGUE_PORTRAIT_MISSING',actorName:'결'});else await assert.rejects(play,{status:403});
 }
 assert.equal(voices.length,0);
});

test('a replay reuses verified immutable files but refreshes manifests and drops cached files on revision change',async()=>{
 const {createAssemblyReplayMedia}=await import('../build/assembly-play-preload.mjs');
 const revoked=[],replay=createAssemblyReplayMedia(url=>revoked.push(url));
 const unpinned='/api/background-workspace?projectId=binari&image=not-pinned';
 const reqs=[],downloads=[];let serial=0;
 async function once(revision){
  const controller=new AbortController();
  const loader=createAssemblyPlayPreload({signal:controller.signal,retainedMedia:replay.select(revision),
   request:async url=>{reqs.push(url);return result();},
   fetchMedia:async url=>{downloads.push(url);return body();},
   makeUrl:()=> 'blob:'+ ++serial,revokeUrl:url=>revoked.push(url)});
  const cfg={regions:[{src:p},{src:unpinned}]};
  await loader.readPlaybackMedia({active:{outro:{clips:[{sequenceId:clipId}],bgm}},projectId,config:cfg});
  const src=cfg.regions[0].src;controller.abort();return src;
 }
 const first=await once('r1');
 const firstCount=downloads.length;
 const second=await once('r1');
 assert.equal(second,first);assert.equal(downloads.length,firstCount+1);
 assert.equal(reqs.length,2);assert.deepEqual(downloads.slice(firstCount),[unpinned.replace('?projectId=binari&image=not-pinned','?image=not-pinned&projectId=binari')]);
 assert.ok(!revoked.includes(first));assert.ok(revoked.length===2);
 assert.notEqual(await once('r2'),first);
 assert.ok(revoked.includes(first));replay.dispose();
 assert.equal(revoked.length,serial);
});

test('map background preload fetches only retained PNG slots, rewrites both tracks, and reuses them on same-revision replay',async()=>{
 const retainedMedia=new Map(),controller=new AbortController(),calls=[];
 const frame=index=>({index,bytes:69,url:'/api/cinematic-workspace?projectId='+projectId+'&sequence='+clipId+'&frame='+index});
 const setup=()=>({regions:[{src:p,loops:{pixel:{frames:[frame(0),frame(3),frame(10)]},spiritual:{frames:[frame(3)]}}}]});
 const loader=()=>createAssemblyPlayPreload({signal:controller.signal,request:async()=>({}),retainedMedia,
  fetchMedia:async url=>{calls.push(url);return body();},makeUrl:()=> 'blob:map-'+calls.length,revokeUrl:()=>{}});
 const config=setup();await loader().readPlaybackMedia({active:{},projectId,config});
 assert.deepEqual(calls.filter(x=>x.includes('frame')).map(x=>Number(new URL(x,'https://example.org').searchParams.get('frame'))).sort((a,b)=>a-b),[0,3,10]);
 assert(config.regions[0].loops.pixel.frames.every(f=>f.url.startsWith('blob:')));
 assert.equal(config.regions[0].loops.pixel.frames[1].url,config.regions[0].loops.spiritual.frames[0].url);
 const reopen=setup();await loader().readPlaybackMedia({active:{},projectId,config:reopen});
 assert.equal(calls.length,4);
 assert.deepEqual(reopen.regions[0].loops,config.regions[0].loops);
 controller.abort();
});

test('preload fetches the inspected PIN original in addition to the visible scale, without changing catalog URLs',async()=>{
 const {mapDecorPinKey}=await import('../build/map-contract.mjs');
 const {decorationPortraitCandidates}=await import('../build/assembly-sprite-layout.mjs');
 const controller=new AbortController(),received=[];
 const prop={propId:'broken-jar',revision:2,sha256:sha},key=mapDecorPinKey(prop);
 const url=name=>'/api/prop-workspace?asset='+name+'&projectId=binari&propId=broken-jar&revision=2&sha256='+sha;
 const original={detail:{url:url('detail')},variants:new Map([[20,{pixel:{url:url('scale')}}]])};
 const config={graph:{decorations:[{id:'jar',regionId:'yard',anchor:{x:400,y:500},inspectPortrait:true,visibility:'pixel',imageScalePercent:20,prop}]},
  decorArt:new Map([[key,original]])};
 const loader=createAssemblyPlayPreload({signal:controller.signal,parallel:1,request:async()=>({}),fetchMedia:async path=>{received.push(path);return body();},
  makeUrl:()=> 'blob:'+received.at(-1),revokeUrl:()=>{}});
 await loader.readPlaybackMedia({active:{},projectId,config});
 assert.deepEqual(new Set(received),new Set([url('detail'),url('scale')]));
 assert.equal(original.detail.url,url('detail'));
 let image;
 decorationPortraitCandidates(config.graph.decorations,config.decorArt,'yard',false,(_title,art)=>{image=art.url;})[0].activate();
 assert.equal(image,'blob:'+url('detail'));
 controller.abort();
});
