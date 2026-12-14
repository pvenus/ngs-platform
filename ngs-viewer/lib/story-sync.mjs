/** Story folder jobs operate on one scope, and never read siblings' files. */
import {setImmediate as yieldToViewer} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {storySyncFolder,storyFolderFor,storyManifestDigest,validStorySyncToken,validStoryDigest,storyChildIsComplete} from '../../ngs-local/sites/npcgen/build/story-sync-index.mjs';
const digest=rows=>storyManifestDigest(x=>createHash('sha256').update(x).digest('hex'),rows);
const storyPath=p=>p.startsWith('stories/');
const invalid=()=>Error('VIEWER_STORY_SYNC_INVALID');
const pinnedVersion=v=>Number.isSafeInteger(v)&&v>=0;
const tokenOf=x=>({cursor:x.cursor,sha256:x.sha256});
export function readStorySync(raw){
 if(raw===undefined)return undefined;
 if(!raw||Object.keys(raw).sort().join(',')!=='folders,token'||
    raw.token!==null&&!validStorySyncToken(raw.token)||!raw.folders||Array.isArray(raw.folders))throw invalid();
 const entries=Object.entries(raw.folders);
 if(entries.length>32768||entries.some(([path,v])=>!storySyncFolder(path)||!v||
    Object.keys(v).sort().join(',')!=='sha256,version'||!(v.sha256===null||validStoryDigest(v.sha256))||!pinnedVersion(v.version)))throw invalid();
 return {token:raw.token,folders:Object.fromEntries(entries)};
}
// Keep the verified disk snapshot available to the UI while the separate
// sync lookup is built. Only a complete draft enters the cache.
const prepared=new WeakMap();
export function prepareStoryMemory(baseline,{pause=yieldToViewer}={}){
 if(!baseline)return Promise.resolve({rows:new Map(),pins:new Map(),legacy:[]});
 const key=baseline.storySync??baseline;
 let pending=prepared.get(key);
 if(pending)return pending;
 pending=(async()=>{
  await pause();
  const rows=new Map(),pins=new Map(Object.entries(baseline.storySync?.folders??{})),legacy=[];
  let steps=0;
  for(const row of baseline.files??[]){
   if(++steps%256===0)await pause();
   if(!storyPath(row.path))continue;
   const folder=storyFolderFor(row.path);
   if(!folder){legacy.push(row);continue;}
   if(!rows.has(folder))rows.set(folder,[]);
   rows.get(folder).push(row);
  }
  for(const [folder,files] of rows){
   if(++steps%32===0)await pause();
   if(!pins.has(folder))pins.set(folder,{sha256:digest(files),version:baseline.version});
  }
  return {rows,pins,legacy};
 })().catch(error=>{prepared.delete(key);throw error;});
 prepared.set(key,pending);
 return pending;
}
export async function refreshStoryFolders({baseline,remote,signal,pull,checkpoint,onFolder=()=>{},concurrency=3}){
 if(!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>3)throw invalid();
 const memory=await prepareStoryMemory(baseline);
 signal?.throwIfAborted();
 const old=baseline?.storySync??{token:null,folders:{}};
 const q=new URLSearchParams();
 if(old.token){q.set('since',old.token.cursor);q.set('digest',old.token.sha256);}
 let reply;
 try{reply=await remote('/api/viewer/story-sync/v1/index'+(q.size?'?'+q:''),{signal});}
 catch(error){if(error?.message==='VIEWER_RELAY_ROUTE_DENIED')throw Error('VIEWER_STORY_INDEX_REQUIRED');throw error;}
 if([400,404].includes(reply.status))throw Error('VIEWER_STORY_INDEX_REQUIRED');
 if(reply.status!==200)throw Error('VIEWER_SPACE_HTTP_'+reply.status);
 const manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(reply.bytes));
 if(!manifest||Object.keys(manifest).sort().join(',')!=='cursor,folders,reset,sha256'||!validStorySyncToken(tokenOf(manifest))||
    typeof manifest.reset!=='boolean'||!Array.isArray(manifest.folders)||manifest.folders.length>32768||
    !old.token&&!manifest.reset)throw invalid();
 const entries=new Map();
 for(const row of manifest.folders){
  if(!row||Object.keys(row).sort().join(',')!=='path,sha256'||!storySyncFolder(row.path)||
     !(row.sha256===null&&!manifest.reset||validStoryDigest(row.sha256))||entries.has(row.path))throw invalid();
  entries.set(row.path,row.sha256);
 }
 const {legacy}=memory,rows=new Map(memory.rows),pins=new Map(memory.pins);
 // Unindexed historical rows remain readable locally; skip legacy transfer.
 if(manifest.reset)for(const f of new Set([...rows.keys(),...pins.keys()]))if(!entries.has(f))entries.set(f,null);
 if(!manifest.reset&&old.token?.sha256===manifest.sha256&&entries.size)throw invalid();
 const jobs=[...entries].filter(([folder,expected])=>!pins.has(folder)||pins.get(folder).sha256!==expected);
 let written=0,removed=0,failed=0,next=0;
 const view=token=>{
  const storySync={token,folders:Object.fromEntries(pins)};
  const result={files:[...legacy,...[...rows.values()].flat()],storySync};
  prepared.set(storySync,Promise.resolve({rows:new Map(rows),pins:new Map(pins),legacy}));
  return result;
 };
 const run=async()=>{
  for(;;){
   signal?.throwIfAborted();
   const i=next++;
   if(i>=jobs.length)return;
   const [folder,expected]=jobs[i];
   try{
    const payload=await pull(folder,{expected,signal});
    if(payload.failed)throw invalid();
    const files=payload.snapshot.files;
    if(!Array.isArray(files)||files.some(row=>storyFolderFor(row.path)!==folder)||!storyChildIsComplete(folder,files)||
       (files.length?digest(files):null)!==expected)throw invalid();
    const version=payload.snapshot.version;
    if(!pinnedVersion(version))throw invalid();
    rows.set(folder,files);
    pins.set(folder,{sha256:expected,version});
    written+=payload.written;removed+=payload.removed;
    // Safe to publish this folder now, keeping the prior cursor until all
    // scopes in the delta succeed. Successful siblings do not run again.
    await onFolder(view(old.token),signal);
   }catch(e){
    signal?.throwIfAborted();
    if(e?.message==='VIEWER_SPACE_HTTP_401'||e?.message==='VIEWER_SPACE_HTTP_403')throw e;
    failed++;
   }
  }
 };
 const settled=await Promise.allSettled(Array.from({length:Math.min(jobs.length,concurrency)},run));
 const aborted=settled.find(x=>x.status==='rejected');
 if(aborted)throw aborted.reason;
 // With no work this returns the prior stored list without listing R2/D1.
 const result=view(failed?old.token:tokenOf(manifest));
 return {...result,written,removed,failed,version:jobs.length?await checkpoint():baseline?.version??0};
}
export function expectedStoryRows(folder,rows,expected){
 if(!Array.isArray(rows)||rows.some(row=>storyFolderFor(row.path)!==folder)||!storyChildIsComplete(folder,rows)||
    (rows.length?digest(rows):null)!==expected)throw invalid();
}
