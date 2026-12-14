import {setTimeout as delay} from 'node:timers/promises';
import {pullSpaceToP2,pullSpaceToObject,viewerFolderPaused} from './sync.mjs';

/** Single pull loop, independent of the browser and request relay. */
export function backgroundViewerSync({mirror,replica,remote,intervalMs=300_000,categoryGapMs=30_000,sleep=delay,schedule=setTimeout,cancel=clearTimeout,onSnapshot=()=>{},onManifest=()=>{},onAuthorizedIndex=()=>{},onBackgroundLayers=()=>{},onDocuments=()=>{},onState=()=>{}}){
 let granted=null;
 let control=null,timer=null,closed=false,pending=null,paused=false,gap=null;
 const arm=()=>{
  cancel(timer);
  timer=schedule(start,intervalMs);
  timer?.unref?.();
 };
 const start=()=>{
  if(closed||paused||pending)return pending;
  cancel(timer);
  control=new AbortController();
  const {signal}=control;
  pending=Promise.resolve().then(async()=>{
   onState({state:'running'});
   try{
    const result=await (replica?pullSpaceToObject:pullSpaceToP2)({mirror,replica,signal,folderMode:Boolean(replica),shouldPause:()=>paused,onAuthorizedIndex,onBackgroundLayers,onDocuments,betweenCategories:async()=>{
     if(!(categoryGapMs>0)||paused)return;
     const waiting=new AbortController();gap=waiting;
     try{await sleep(categoryGapMs,undefined,{signal:AbortSignal.any([signal,waiting.signal])});}
     catch(error){if(!waiting.signal.aborted||signal.aborted)throw error;}
     finally{gap=null;}
    },onProgress:progress=>onState({state:'running',progress}),onManifest:manifest=>{
     onManifest(manifest);
     if(granted?.some(r=>!manifest.resources.includes(r))){granted=null;onSnapshot(null);}
    },remote:async path=>{
     let response;
     try{response=await remote(path,{signal});}
     catch(e){
      if(e?.message==='VIEWER_CODEX_CONNECTION_REQUIRED')control.abort(e);
      throw e;
     }
     if(response.status===401||response.status===403){
      onSnapshot(null);control.abort(Error('VIEWER_SPACE_SIGN_IN_REQUIRED'));
      throw signal.reason;
     }
     return response;
    }});
    signal.throwIfAborted();
    const verified=replica?result.snapshot:mirror.snapshot();
    if(verified){granted=verified.resources;onSnapshot(verified);}
    onState({state:'completed',files:result.files,changed:result.changed,failed:result.failed,removed:result.removed,
     ...(result.syncMode?{syncMode:result.syncMode,completedFolders:result.completedFolders}:{})});
   }catch(e){
    if(closed)return;
    if(e===viewerFolderPaused){onState({state:'paused'});return;}
    onState({state:'failed',error:signal.reason?.message==='VIEWER_SPACE_SIGN_IN_REQUIRED'?
     'VIEWER_SPACE_SIGN_IN_REQUIRED':
     (e?.message==='VIEWER_CODEX_CONNECTION_REQUIRED'||signal.reason?.message==='VIEWER_CODEX_CONNECTION_REQUIRED')?'VIEWER_CODEX_CONNECTION_REQUIRED':'VIEWER_SPACE_SYNC_FAILED'});
   }finally{
    pending=null;control=null;
    if(!closed&&!paused)arm();
   }
  });
  return pending;
 };
 const pause=({atFolderBoundary=false}={})=>{
  if(closed||pending&&(!atFolderBoundary||!replica))return false;
  paused=true;cancel(timer);gap?.abort();return true;
 };
 const isPaused=()=>paused&&!pending&&!closed;
 const resume=()=>{
  if(!paused||closed)return;
  paused=false;if(!pending)arm();
 };
 const close=async()=>{closed=true;cancel(timer);control?.abort(Error('VIEWER_SYNC_CLOSED'));await pending;};
 return {start,pause,isPaused,resume,close};
}
