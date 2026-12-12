import {actorPath} from './actor-contract.mjs';
import {mapDecorPinKey} from './map-contract.mjs';
import {propImageVariantArt} from './assembly-sprite-layout.mjs';
import {isAssemblyPlaybackBeat,storyPlayBeats,storyPortrait} from './assembly-story-play.mjs';
import {validCinematicSequenceResult} from './cinematic-sequence-contract.mjs';

const mediaPaths=new Set(['/api/background-workspace','/api/prop-workspace','/api/npc-workspace',
 '/api/cinematic-workspace','/api/audio-workspace']);
const q=(path,projectId,opts={})=>path+'?'+new URLSearchParams({projectId,...opts});
const key=url=>{
 if(typeof url!=='string'||!url.startsWith('/api/'))throw Error('ASSEMBLY_PRELOAD_URL_INVALID');
 const entry=new URL(url,'https://ngs.invalid');entry.searchParams.sort();
 if(entry.origin!=='https://ngs.invalid'||entry.hash||entry.username||entry.password)throw Error('ASSEMBLY_PRELOAD_URL_INVALID');
 return entry.pathname+entry.search;
};

function pinnedMedia(id){
 const url=new URL(id,'https://ngs.invalid'),q=url.searchParams;
 const hash=/^[0-9a-f]{64}$/u;
 return ['sha256','image','medium','mediumSha256'].some(k=>hash.test(q.get(k)??''))||
  url.pathname==='/api/cinematic-workspace'&&q.has('frame')&&/^request\.official\.[0-9a-f]{64}$/u.test(q.get('sequence')??'');
}
export function createAssemblyReplayMedia(revokeUrl=url=>URL.revokeObjectURL(url)){
 let scope=null,files=new Map();
 return {
  select(next){
   if(scope===next)return files;
   for(const f of files.values())revokeUrl(f.url);
   scope=next;files=new Map();
   return files;
  },
  dispose(){this.select(null);}
 };
}

const retryableReadStatus=new Set([502,503,504]);
function retryDelay(ms,signal){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted();
  const abort=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
  signal?.addEventListener('abort',abort,{once:true});
 });
}
export async function retryAssemblyRead(read,{signal,delays=[180,450,900],onRetry}={}){
 for(let attempt=0;;attempt++){
  signal?.throwIfAborted();
  try{return await read();}
  catch(error){
   signal?.throwIfAborted();
   if(!retryableReadStatus.has(error?.status)||attempt>=delays.length)throw error;
   onRetry?.(delays[attempt],error);
   await retryDelay(delays[attempt],signal);
  }
 }
}

export function activeAssemblyBeats(story,flow){
 const all=storyPlayBeats(story),out=new Map();
 for(const t of flow?.triggers??[]){
  const start=all.findIndex(b=>b.id===t.fromBeatId),end=all.findIndex(b=>b.id===t.toBeatId);
  if(start<0||end<start)throw Error('ASSEMBLY_PRELOAD_STORY_RANGE');
  for(const b of all.slice(start,end+1))if(isAssemblyPlaybackBeat(b))out.set(b.id,b);
 }
 return [...out.values()];
}

// Keep compressed media as per-play Blob URLs. Rendering consumes these URLs
// instead of asking a service, but decoded canvases still only keep active cuts.
export function createAssemblyPlayPreload({request,signal,onProgress=()=>{},fetchMedia=fetch,
 makeUrl=b=>URL.createObjectURL(b),revokeUrl=u=>URL.revokeObjectURL(u),retainedMedia,parallel=3,maxBytes=768*1024*1024,mediaRetryDelays=[750,2200,4800,8500,12000]}){
 if(!Number.isSafeInteger(parallel)||parallel<1||parallel>8)throw Error('ASSEMBLY_PRELOAD_PARALLEL_INVALID');
 const own=new AbortController(),life=AbortSignal.any([own.signal,signal]);
 const json=new Map(),media=new Map(),blobs=new Map(),sizes=new Map();
 let size=0,completed=0,downloaded=0,released=false,last=0,retryRound=0,retryCount=0,cooldownUntil=0;
 function dispose(){
  if(released)return;
  released=true;own.abort();for(const [id,address] of blobs)if(retainedMedia?.get(id)?.url!==address)revokeUrl(address);
  blobs.clear();sizes.clear();json.clear();media.clear();
 }
 signal.addEventListener('abort',dispose,{once:true});
 if(signal.aborted)dispose();
 const report=(phase,force=false)=>{
  const now=performance.now();
  if(force||now-last>=100){last=now;onProgress({phase,completed,total:media.size,bytes:downloaded,...(retryRound?{retryRound,retryCount}:{} )});}
 };
 const read=(url,opts={})=>{
  const {signal:call,...rest}=opts;
  life.throwIfAborted();call?.throwIfAborted();
  const id=key(url);
  if(!json.has(id))json.set(id,retryAssemblyRead(()=>request(id,{...rest,signal:life,trackStatus:false}),{signal:life}));
  return json.get(id).then(val=>{life.throwIfAborted();call?.throwIfAborted();return val;});
 };
 const register=(url,limit=null)=>{
  if(!url)return url;
  const id=key(url),pathname=id.split('?')[0];
  if(!mediaPaths.has(pathname))throw Error('ASSEMBLY_PRELOAD_URL_INVALID');
  if(!media.has(id)||media.get(id)===null&&limit!==null)media.set(id,limit);
  return url;
 };
 const assetUrl=url=>{
  if(!url)return url;
  life.throwIfAborted();
  const file=blobs.get(key(url));
  if(!file)throw Error('ASSEMBLY_PRELOAD_ASSET_NOT_READY');
  return file;
 };
 async function download(id,expected){
  while(cooldownUntil>Date.now())await retryDelay(cooldownUntil-Date.now(),life);
  const response=await fetchMedia(id,{signal:life,cache:'no-store',redirect:'error'});
  if(response.status!==200){
   void response.body?.cancel().catch(()=>{});
   throw Object.assign(Error('ASSEMBLY_PRELOAD_ASSET_UNAVAILABLE'),{status:response.status});
  }
  const mime=response.headers.get('content-type')??'';
  if(!/^(?:image|audio|video)\//iu.test(mime))throw Error('ASSEMBLY_PRELOAD_ASSET_UNAVAILABLE');
  const pieces=[];
  let received=0;
  function add(value){
   received+=value.byteLength;downloaded+=value.byteLength;size+=value.byteLength;
   if(size>maxBytes)throw Error('ASSEMBLY_PRELOAD_MEDIA_TOO_LARGE');
   if(expected!==null&&received>expected)throw Error('ASSEMBLY_PRELOAD_ASSET_SIZE');
   pieces.push(value);report('media');
  }
  try{
   if(response.body?.getReader){
    const reader=response.body.getReader();
    try{while(true){life.throwIfAborted();const {done,value}=await reader.read();if(done)break;add(value);}}
    catch(error){void reader.cancel().catch(()=>{});throw error;}
    finally{reader.releaseLock();}
   }else add(new Uint8Array(await response.arrayBuffer()));
   life.throwIfAborted();
   if(!received||expected!==null&&received!==expected)throw Error('ASSEMBLY_PRELOAD_ASSET_SIZE');
   blobs.set(id,makeUrl(new Blob(pieces,{type:mime})));sizes.set(id,received);completed++;report('media');
  }catch(error){
   size-=received;downloaded-=received;
   throw error;
  }
 }
 async function readPlaybackMedia({active,story,player,projectId,config,reveals=[]}){
  life.throwIfAborted();
  report('index',true);
  const updates=[],urlSlot=(obj,field)=>{
   const url=obj?.[field];if(url){register(url);updates.push(()=>{obj[field]=assetUrl(url);});}
  };
  const audio=(pin,kind)=>pin&&register(q('/api/audio-workspace',projectId,{...(kind?{kind}:{}),...pin}));
  for(const item of [config,...reveals])if(item){
   for(const region of item.regions??[]){
    for(const field of ['src','pixelSrc','spiritSrc'])urlSlot(region,field);
    for(const track of Object.values(region.loops??{}))for(const frame of track.frames){
     const url=frame.url;register(url,frame.bytes);updates.push(()=>{frame.url=assetUrl(url);});
    }
   }
   for(const field of ['art','spiritArt'])for(const k of Object.keys(item[field]??{}))urlSlot(item[field],k);
   for(const field of ['pixel','cinematic'])urlSlot(item.media?.[field],'url');
   for(const mark of [item.sprinkle,...(item.trail?.points??[]),item.trail?.epilogue])
    for(const field of ['pixel','spirit'])urlSlot(mark?.media,field);
   // Clone the design catalog lanes before swapping URLs. The editor's cached
   // metadata and its durable paths must never be replaced with Blob addresses.
   if(item.decorArt instanceof Map){
    const old=item.decorArt,newArt=new Map();
    for(const decoration of item.graph?.decorations??[]){
     const pin=mapDecorPinKey(decoration.prop);
     const original=old.get(pin);
     if(!original)continue;
     if(!newArt.has(pin)){
      newArt.set(pin,{...original,pixel:original.pixel&&{...original.pixel},cinematic:original.cinematic&&{...original.cinematic},
       detail:original.detail&&{...original.detail},variants:new Map([...original.variants??[]].map(([p,m])=>[p,{pixel:m.pixel&&{...m.pixel},cinematic:m.cinematic&&{...m.cinematic}}]))});
     }
     const art=newArt.get(pin),lane=propImageVariantArt(art,decoration.imageScalePercent);
     if(decoration.inspectPortrait===true)urlSlot(art.detail,'url');
     for(const mode of ['pixel','cinematic'])if(decoration.visibility==='both'||decoration.visibility===mode)urlSlot(lane?.[mode],'url');
    }
    updates.push(()=>{item.decorArt=newArt;});
   }
  }
  audio(active.bgm);
  for(const t of active.storyFlow?.triggers??[])for(const pin of Object.values(t.cinematicBgm??{}))audio(pin);
  audio(active.outro?.bgm);
  if(player){
   const getClip=player.clip,cloned=new Map();
   const provide=(motion,dir,sight)=>{
    const k=motion+':'+dir+':'+sight;
    if(!cloned.has(k)){
     const clip=getClip(motion,dir,{sight});
     const copy=clip?{...clip,urls:[...clip.urls]}:null;
     if(copy)for(const i of copy.urls.keys())urlSlot(copy.urls,i);
     cloned.set(k,copy);
    }
    return cloned.get(k);
   };
   for(const sight of [false,true])
    for(const d of ['n','ne','e','se','s','sw','w','nw'])
     for(const m of ['idle','walk','run','attack','spirit_vision_on','spirit_vision_off'])provide(m,d,sight);
   updates.push(()=>{player.clip=(m,d,{sight=false}={})=>cloned.get(m+':'+d+':'+sight)??null;});
  }
  const beats=activeAssemblyBeats(story,active.storyFlow);
  const cinematicIds=new Set(active.outro?.clips.map(c=>c.sequenceId)??[]);
  const outroIds=new Set(cinematicIds);
  for(const b of beats)if(b.kind==='cinematic')cinematicIds.add(b.cinematicId);
  if(beats.length){
   const {actors}=await read(q(actorPath,projectId));
   const roles=new Set(beats.filter(b=>b.kind==='dialogue').map(b=>b.roleId));roles.add('gyeol');
   const missingPortrait=(name,cause)=>Object.assign(Error('ASSEMBLY_DIALOGUE_PORTRAIT_MISSING',{cause}),{actorName:name});
   const cast=new Map((actors??[]).map(actor=>[actor.actorId,actor])),required=new Map();
   for(const binding of story.bindings.actors)if(roles.has(binding.roleId)){
    const name=story.script.roles.find(r=>r.id===binding.roleId)?.label??binding.roleId;
    const id=cast.get(binding.actorId)?.settings?.npcId;
    if(!id)throw missingPortrait(name);
    required.set(id,name);
   }
   await Promise.all([...required].map(async([id,name])=>{
    let result;
    try{result=await read(q('/api/npc-workspace',projectId,{npcId:id}));}
    catch(error){if(error?.status===404)throw missingPortrait(name,error);throw error;}
    const portrait=storyPortrait(result,projectId,id);
    if(!portrait)throw missingPortrait(name);
    register(portrait);
   }));
   for(const b of beats)if(b.kind==='dialogue'&&b.voice)audio({id:b.voice.voiceId,sha256:b.voice.sha256},'tts');
  }
  // Resolve manifests in a fixed-width worker pool before scheduling blobs.
  let manifestCursor=0;
  const ids=[...cinematicIds];
  await Promise.all(Array.from({length:Math.min(parallel,ids.length)},async()=>{
   while(manifestCursor<ids.length){
    const id=ids[manifestCursor++],path=q('/api/cinematic-workspace',projectId,{sequence:id});
    let state;
    try{state=await read(path);}
    catch(error){
     if(outroIds.has(id)||error?.status!==404)throw error;
     const {scenes}=await read(q('/api/cinematic-workspace',projectId,{grouped:'2'}));
     if(!Array.isArray(scenes)||!scenes.some(s=>s.clips?.includes(id)))throw error;
     register(q('/api/cinematic-workspace',projectId,{clip:id,video:'1'}));continue;
    }
    const seq=state?.sequence;
    if(!validCinematicSequenceResult(seq)||seq.officialRequestId!==id||
      outroIds.has(id)&&(seq.masterFps!==16||seq.frameCount!==81))throw Error('ASSEMBLY_PRELOAD_SEQUENCE_INVALID');
    for(const frame of seq.frames)register(q('/api/cinematic-workspace',projectId,{sequence:id,frame:frame.index}),frame.bytes);
   }
  }));
  let lastError;
  let pending=[...media];
  const delays=mediaRetryDelays.slice(0,5);
  report('media',true);
  try{
   // Reuse only already verified, immutable media on the same published assembly
   // and map. Requests and the manifest registry above are refreshed every run.
   if(retainedMedia){
    for(const [id,entry] of retainedMedia)if(!media.has(id)||(media.get(id)!==null&&media.get(id)!==entry.bytes)){
     revokeUrl(entry.url);retainedMedia.delete(id);
    }
    pending=pending.filter(([id,wanted])=>{
    const entry=retainedMedia.get(id);
    if(!entry||!pinnedMedia(id)||(wanted!==null&&wanted!==entry.bytes))return true;
    size+=entry.bytes;
    if(size>maxBytes)throw Error('ASSEMBLY_PRELOAD_MEDIA_TOO_LARGE');
    sizes.set(id,entry.bytes);blobs.set(id,entry.url);completed++;
    return false;
    });
   }
   for(let round=0;pending.length;round++){
    if(round){
     if(round>delays.length)throw lastError;
     retryRound=round;retryCount=pending.length;
     report('media',true);
     await retryDelay(delays[round-1],life);
    }
    const failed=[];let next=0;
    await Promise.all(Array.from({length:Math.min(parallel,pending.length)},async()=>{
     while(next<pending.length){
      const file=pending[next++];
      try{await download(...file);}
      catch(error){
       life.throwIfAborted();
       if([400,401,403,409,412].includes(error?.status)||error.message==='ASSEMBLY_PRELOAD_MEDIA_TOO_LARGE')throw error;
       failed.push(file);lastError=error;
       if(retryableReadStatus.has(error?.status))cooldownUntil=Math.max(cooldownUntil,Date.now()+Math.min(250,delays[round]??250));
      }
     }
    }));
    pending=failed;
   }
   life.throwIfAborted();
   for(const apply of updates)apply();
   if(retainedMedia){
    for(const [id,entry] of retainedMedia)if(blobs.get(id)!==entry.url){
     revokeUrl(entry.url);retainedMedia.delete(id);
    }
    for(const [id,url] of blobs)if(pinnedMedia(id))retainedMedia.set(id,{url,bytes:sizes.get(id)});
   }
   report('media',true);
  }catch(error){dispose();throw error;}
 }
 return {request:read,assetUrl,readPlaybackMedia,dispose};
}
