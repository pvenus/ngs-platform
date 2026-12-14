const nativeFetch=window.fetch.bind(window), status=document.querySelector('#viewer-state');
const connect=document.querySelector('#viewer-link'), sync=document.querySelector('#viewer-sync');
const projectStatus=document.querySelector('#status');
const allowRemote=new Set(['/__npcgen_session','/api/requests','/api/ngs-sync-progress']);
const types={ready:'ngs-viewer.ready.v1',request:'ngs-viewer.request.v1',response:'ngs-viewer.response.v1'};
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');

const config=await (await nativeFetch('/__viewer/config',{cache:'no-store'})).json();
const key=config.guardKey, space=config.spaceOrigin, modern=config.backend==='browser';
const storageKey='ngs-viewer.bridge-nonce.v1';
const port=Number(location.port)||config.port||5281;
let nonce=sessionStorage.getItem(storageKey),popup,ready=false,booted=false,syncing=false,timer=null,deadline;
let reset=Promise.resolve(),sessionRetry=null,backgroundCatalogSha=config.backgroundListingSha??config.backgroundCatalogSha??null,documentCatalogSha=config.documentCatalogSha??null;
const sessionChanged=()=>{if(booted)window.dispatchEvent(new Event('ngs-session-changed'));};
const startUi=async()=>{if(!booted){booted=true;await import('/local-project-page.js');}};
function catalogChanged(view){
 const sha=view.backgroundListingSha??view.backgroundCatalogSha??null,docs=view.documentCatalogSha??null;
 if(sha===backgroundCatalogSha&&docs===documentCatalogSha)return;
 const area=new URLSearchParams(location.search).get('catalogArea');
 if(booted&&(sha!==backgroundCatalogSha&&area==='background-layers'||docs!==documentCatalogSha)){
  // Do not discard someone’s current edit when a new result arrives.
  if(document.querySelector('dialog[open], [aria-modal="true"]:not([hidden])'))return;
  sessionChanged();
 }
 backgroundCatalogSha=sha;documentCatalogSha=docs;
}
const showNoProject=()=>{if(!booted&&projectStatus)projectStatus.textContent='아직 열 수 있는 프로젝트가 없어요. Space를 연결해 저장된 사본을 확인하세요.';};
if(config.backend&&!config.committed)showNoProject();
const pending=new Map();
function update(text){if(status.textContent!==text)status.textContent=text;}
function syncProgress(p){
 if(!p||p.phase==='discovering')return 'Space와 로컬 R2/D1의 동기화 대상 폴더를 확인하는 중…'+(p?.retries?' · 목록 조회 재시도 '+p.retries+'회 ('+p.error+')':'');
 const done='로컬 R2/D1 · 폴더 '+p.completedFolders+'/'+p.totalFolders+' 완료';
 if(p.phase==='finalizing')return done+' · 로컬 목록 확인 중…';
 const folder=p.folder||'프로젝트 루트';
 if(p.phase==='category-wait')return done+' · 다음 폴더: '+folder+' (폴더 그룹 전환 대기)';
 if(p.phase==='retrying')return done+' · '+folder+' · 재시도 '+p.retries+'회 ('+p.error+')';
 const retry=p.retries?' · 재시도 '+p.retries+'회'+(p.error?' ('+p.error+')':''):'';
 if(p.phase==='transferring')return done+' · '+folder+' · 변경 파일 '+p.completedFiles+'/'+p.totalFiles+
  (p.failedFiles?' · 실패 '+p.failedFiles+'개':'')+retry;
 return done+' · '+folder+' · 변경분 확인 중…'+retry;
}
function rejectAll(reason){for(const p of pending.values())p.stop(Error(reason));}
async function local(path,input,raw=false,extra={}){
 const headers={'x-ngs-viewer-key':key,'Content-Type':raw?'application/octet-stream':'application/json',...extra};
 const response=await nativeFetch('/__viewer/'+path,{method:'POST',headers,cache:'no-store',body:raw?input:JSON.stringify(input)});
 if(!response.ok)throw Error((await response.json().catch(()=>null))?.error??'VIEWER_LOCAL_UNAVAILABLE');
 return response.json();
}
let bridgeWorkspaceProtocol=4;
function remote(path,method='GET',headers={},body,signal){
 if(!ready||!popup||popup.closed)return Promise.reject(Error('VIEWER_SPACE_LINK_REQUIRED'));
 if(signal?.aborted)return Promise.reject(signal.reason);
 return new Promise((resolve,reject)=>{
  const id=random();
  const stop=error=>{
   if(!pending.has(id))return;
   pending.delete(id);clearTimeout(timeout);signal?.removeEventListener('abort',onAbort);
   if(error)reject(error);
  };
  const onAbort=()=>stop(signal.reason??Error('VIEWER_REQUEST_CANCELED'));
  const timeout=setTimeout(()=>stop(Error(method==='POST'?'VIEWER_SPACE_REQUEST_UNCERTAIN':'VIEWER_SPACE_READ_TIMEOUT')),30_000);
  pending.set(id,{stop,deliver(message){
   stop();
   if(!Number.isInteger(message.status)||message.status<200||message.status>599||!(message.body instanceof ArrayBuffer)){
    reject(Error('VIEWER_SPACE_RESPONSE_INVALID'));return;
   }
   const init={status:message.status,headers:message.headers};
   resolve(new Response([204,205,304].includes(message.status)?null:message.body,init));
  }});
  signal?.addEventListener('abort',onAbort,{once:true});
  try{popup.postMessage({type:types.request,nonce,id,method,path,headers,...(body===undefined?{}:{body}),...(path==='/__npcgen_session'&&method==='GET'?{workspaceProtocol:bridgeWorkspaceProtocol}:{})},space);}
  catch(e){stop(e);}
 });
}
const fetchWithLocalRecommendation=(input,init)=>{
 const request=new Request(input,init),url=new URL(request.url);
 if(url.origin===location.origin&&url.pathname.startsWith('/api/design-recommendation/')){
  const headers=new Headers(request.headers);headers.set('x-ngs-viewer-key',key);
  return nativeFetch(new Request(request,{headers}));
 }
 return nativeFetch(input,init);
};
if(config.backend==='codex'){
 window.fetch=fetchWithLocalRecommendation;
 connect.hidden=true;sync.disabled=false;
 sync.addEventListener('click',()=>void local('sync/now',{}).catch(()=>{}));
 const poll=async()=>{
  try{
   const s=await (await nativeFetch('/__viewer/status',{cache:'no-store'})).json();
   if(s.state==='completed')update('로컬 R2/D1 파일 '+s.files+'개 · 변경 '+s.changed+'개 · 실패 '+s.failed+'개');
   else if(s.error==='VIEWER_CODEX_CONNECTION_REQUIRED'||s.error==='VIEWER_SPACE_SIGN_IN_REQUIRED')
    update('Codex 연결 필요. Codex 앱과 비나리 Space MCP 연결을 확인하세요. 기존 로컬 R2/D1 사본은 보존됩니다.');
   else if(s.state==='failed')update('동기화 실패. 기존 로컬 R2/D1 사본은 보존됩니다.');
   else update(s.progress?syncProgress(s.progress):'Codex MCP로 Space 파일을 동기화하는 중…');
   catalogChanged(s);
   if(s.committed&&!booted){booted=true;await import('/local-project-page.js');}
  }catch{update('로컬 Viewer 서비스에 연결할 수 없어요.');}
  setTimeout(()=>void poll(),2000);
 };
 void poll();
}else{
window.addEventListener('message',event=>{
 if(event.origin!==space||!event.source||!event.data||event.data.nonce!==nonce||!nonce)return;
 if(popup&&event.source!==popup)return;
 if(modern&&!popup&&event.source.opener!==window)return;
 if(event.data.type===types.response&&popup)pending.get(event.data.id)?.deliver(event.data);
 if(event.data.type!==types.ready||ready)return;
 bridgeWorkspaceProtocol=[5,6].includes(event.data.workspaceProtocol)?event.data.workspaceProtocol:4;
 popup=event.source; ready=true; sync.disabled=false;clearTimeout(deadline);
 if(modern)sessionChanged();
 void refresh();
});

window.fetch=async (input,init)=>{
 const request=new Request(input,init);
 const url=new URL(request.url,location.origin);
 if(url.origin!==location.origin||!allowRemote.has(url.pathname))return fetchWithLocalRecommendation(request);
 const session=modern&&url.pathname==='/__npcgen_session'&&request.method==='GET'&&!url.search;
 const localSession=()=>nativeFetch('/__viewer/local-session',{cache:'no-store',signal:request.signal});
 const retrySession=()=>{
  if(sessionRetry!==null||!ready)return;
  sessionRetry=setTimeout(()=>{sessionRetry=null;if(ready)sessionChanged();},5000);
 };
 if(modern&&!ready){
  if(session)return localSession();
  return Response.json({error:'VIEWER_SPACE_LINK_REQUIRED'},{status:503});
 }
 let r;
 try{
  r=await remote(url.pathname+url.search,request.method,Object.fromEntries([...request.headers].filter(([name])=>
    ['content-type','accept','x-npcgen-csrf','x-npcgen-frontend-context'].includes(name))),
    request.method==='GET'||request.method==='HEAD'?undefined:await request.text(),request.signal);
 }catch(error){
  if(!session||request.signal.aborted)throw error;
  retrySession();return localSession();
 }
 if(session&&(r.status===401||r.status===403)){detach(true);return r;}
 if(session&&r.status>=500){retrySession();return localSession();}
 if(session){clearTimeout(sessionRetry);sessionRetry=null;}
 return r;
};

connect.addEventListener('click',()=>{
 const wasReady=ready;
 rejectAll('VIEWER_SPACE_LINK_CHANGED');ready=false;sync.disabled=true;
 // Reconnecting is not signing out. Retain the verified, read-only
 // snapshot; the real Space grant is checked before replacing it.
 reset=local(modern?'sync/detach':'disconnect',{}).catch(()=>{});
 clearTimeout(sessionRetry);sessionRetry=null;
 if(modern&&wasReady)sessionChanged();
 nonce=random();sessionStorage.setItem(storageKey,nonce);
 popup=window.open(space+'/viewer/bridge#'+nonce+'.'+port,'ngs-viewer-space-'+port,'popup,width=540,height=620');
 if(!popup){update('팝업이 차단됐어요. 팝업을 허용한 뒤 다시 연결하세요.');return;}
 update('Space 창에서 팀 계정으로 로그인하고 연결을 승인하세요.');
 clearTimeout(deadline);
 deadline=setTimeout(()=>{if(!ready)update('Space 승인 대기 중이에요. 로그인한 뒤 필요하면 다시 연결하세요.');},20_000);
});
sync.addEventListener('click',()=>void refresh());

async function relay(id,job){
 let status=503,bytes=new ArrayBuffer(0),headers={};
 try{
  const r=await remote(job.path);
  status=r.status;
  bytes=await r.arrayBuffer();
  for(const name of ['x-ngs-file-size','x-ngs-file-sha256','x-ngs-file-offset']){
   const value=r.headers.get(name);
   if(value!==null)headers[name]=value;
  }
 }catch{}
 await local('sync/reply?'+new URLSearchParams({id,job:job.id}),bytes,true,
  {'x-ngs-viewer-upstream-status':String(status),...headers});
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const schedule=()=>{timer=setTimeout(()=>void refresh(),modern?300_000:60_000);};
function detach(revoked=false){
 const wasReady=ready;
 clearTimeout(sessionRetry);sessionRetry=null;
 ready=false;popup=null;sync.disabled=true;clearTimeout(timer);
 rejectAll('VIEWER_SPACE_LINK_REQUIRED');
 reset=local(revoked?'disconnect':'sync/detach',{}).catch(()=>{});
 if(wasReady)void reset.then(()=>{if(!ready)sessionChanged();});
 update(revoked?'Space 로그인이나 팀 권한을 다시 확인해 주세요.':'Space 연결 창이 닫혔어요. 기존 로컬 사본은 볼 수 있고 새 동기화·요청은 다시 연결하면 됩니다.');
}
if(modern){
 const watch=()=>{
  if(ready&&popup?.closed)detach();
  setTimeout(watch,1000);
 };
 setTimeout(watch,1000);
 if(config.committed)void startUi().catch(()=>{update('로컬 사본 화면을 열지 못했어요.');});
}
async function refresh(){
 if(syncing||!ready)return;
 syncing=true; sync.disabled=true;connect.disabled=true;clearTimeout(timer);
 try{
  await reset;
  if(!ready)return;
  update('Space 파일과 로컬 R2/D1 사본을 비교하는 중…');
  const {id}=await local('sync/start',{});
  const inflight=new Set();
  let installed;
  for(;;){
   const step=await local('sync/poll',{id});
   if(modern){catalogChanged(step);if(step.committed)await startUi();}
   if(step.state==='completed'){installed=step.result;break;}
   if(step.state==='failed')throw Error(step.error??'VIEWER_SPACE_SYNC_FAILED');
   if(step.state==='paused'){update('업데이트를 위해 로컬 동기화를 멈췄어요.');schedule();return;}
   if(!popup||popup.closed)throw Error('VIEWER_SPACE_ACCESS_LOST');
   if(modern)update(syncProgress(step.progress));
   for(const job of step.jobs){
    const task=relay(id,job).catch(()=>{});
    inflight.add(task);void task.finally(()=>inflight.delete(task));
   }
   if(inflight.size)await Promise.race([...inflight,delay(500)]);
   else await delay(modern?500:120);
  }
  update('Space 연결됨 · 로컬 R2/D1 파일 '+installed.files+'개 · 변경 '+installed.changed+'개'+
   (installed.failed?' · 실패 '+installed.failed+'개 (다음 동기화에서 다시 시도)':''));
  await startUi();schedule();
 }catch(e){
  if(e.message==='VIEWER_SPACE_ACCESS_LOST'||!popup||popup.closed){
   if(modern)detach(e.message==='VIEWER_SPACE_ACCESS_LOST');
   else{
    ready=false;popup=null;void local('disconnect',{}).catch(()=>{});
    update('Space 연결이 끊겼어요. 다시 로그인하고 연결해주세요.');
   }
  }else if(e.message==='VIEWER_SPACE_FOLDER_SYNC_REQUIRED'){
   update('Space 연결은 됐지만 폴더 동기화는 새 Space 배포가 필요해요.');
  }else{
   update('동기화를 완료하지 못했어요. 기존 로컬 R2/D1 파일은 보존됩니다. 잠시 뒤 다시 시도하세요.');
   schedule();
  }
 }finally{syncing=false;sync.disabled=!ready;connect.disabled=false;}
}
if(nonce)update('열려 있는 Space 연결 창을 찾는 중…');
else if(config.committed)update('저장된 로컬 R2/D1 자료 표시 중 · 새 동기화와 정식 요청은 Space 연결이 필요합니다.');
}
