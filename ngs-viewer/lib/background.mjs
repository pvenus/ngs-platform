import {documentSyncCategories} from '../../ngs-local/sites/npcgen/build/story-sync-index.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {pullSpaceToP2,pullSpaceToObject,pullStoriesOnly,viewerFolderPaused} from './sync.mjs';

/** Single pull loop, independent of the browser and request relay. */
export function backgroundViewerSync({mirror,replica,remote,getSnapshot,onStoryFolder,intervalMs=300_000,storyIntervalMs=30_000,categoryGapMs=30_000,sleep=delay,schedule=setTimeout,cancel=clearTimeout,onSnapshot=()=>{},onManifest=()=>{},onAuthorizedIndex=()=>{},onBackgroundLayers=()=>{},onDocuments=()=>{},onState=()=>{}}){
 let granted=null;
 let control=null,timer=null,storyTimer=null,closed=false,pending=null,paused=false,gap=null,storyPending=null,storyControl=null;
 const arm=()=>{
  cancel(timer);
  timer=schedule(start,intervalMs);
  timer?.unref?.();
 };
 const start=()=>{
  if(closed||paused||pending)return pending;
  if(storyPending)return storyPending.finally(()=>{if(!closed&&!paused)start();});
  cancel(timer);
  control=new AbortController();
  const {signal}=control;
  pending=Promise.resolve().then(async()=>{
   onState({state:'running'});
   try{
    const result=await (replica?pullSpaceToObject:pullSpaceToP2)({mirror,replica,signal,getSnapshot,onStoryFolder,folderMode:Boolean(replica),shouldPause:()=>paused,onAuthorizedIndex,onBackgroundLayers,onDocuments,betweenCategories:async()=>{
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
 const armStories=()=>{
  if(closed||paused||!replica||!getSnapshot||!onStoryFolder)return;
  cancel(storyTimer);
  storyTimer=schedule(()=>{
   if(closed||paused||pending||storyPending){armStories();return;}
   storyControl=new AbortController();
   const {signal}=storyControl;
   storyPending=(async()=>{
    for(const category of documentSyncCategories){
     if(signal.aborted)break;
     try{await pullStoriesOnly({replica,remote,signal,getSnapshot,onStoryFolder,category});}
     catch(error){
      if(['VIEWER_SPACE_HTTP_401','VIEWER_SPACE_HTTP_403','VIEWER_CODEX_CONNECTION_REQUIRED'].includes(error?.message))throw error;
     }
    }
   })().catch(error=>{
    if(['VIEWER_SPACE_HTTP_401','VIEWER_SPACE_HTTP_403','VIEWER_CODEX_CONNECTION_REQUIRED'].includes(error?.message)){
     granted=null;onSnapshot(null);
    }
   }).finally(()=>{storyPending=null;storyControl=null;armStories();});
  },storyIntervalMs);
  storyTimer?.unref?.();
 };
 armStories();
 const pause=({atFolderBoundary=false}={})=>{
  if(closed||pending&&(!atFolderBoundary||!replica))return false;
  paused=true;cancel(timer);cancel(storyTimer);storyControl?.abort(viewerFolderPaused);gap?.abort();return true;
 };
 const isPaused=()=>paused&&!pending&&!storyPending&&!closed;
 const resume=()=>{
  if(!paused||closed)return;
  paused=false;armStories();if(!pending)arm();
 };
 const close=async()=>{closed=true;cancel(timer);cancel(storyTimer);control?.abort(Error('VIEWER_SYNC_CLOSED'));storyControl?.abort(Error('VIEWER_SYNC_CLOSED'));await Promise.allSettled([pending,storyPending]);};
 return {start,pause,isPaused,resume,close};
}
