import {mountContentFlow} from './content-flow-ui.mjs';
import {submitQueuedRequest} from './local-request-queue-browser.mjs';

const query=new URLSearchParams(location.search),projectId=query.get('projectId')??'binari';
const status=document.querySelector('#content-flow-status'),view=document.querySelector('#content-flow-view');
const ctrl=new AbortController(),{signal}=ctrl;
addEventListener('pagehide',event=>{if(!event.persisted)ctrl.abort();});
const request=async url=>{
 const response=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',signal});
 if(!response.ok)throw Object.assign(Error('FLOW_READ_FAILED'),{status:response.status});
 return response.json();
};
const navigate=extra=>'/content-flow-page.html?'+new URLSearchParams({projectId,...extra});

async function open(){
 if(projectId!=='binari'){status.textContent='이 프로젝트는 콘텐츠 흐름이 연결되어 있지 않습니다.';return;}
 try{
  const session=await request('/__npcgen_session');
  const hosted=session.backend==='space';
  if(session.state!=='authenticated'||hosted&&(session.workspaceReady!==true||session.readOnly)){
   status.textContent='현재 프로젝트 자료를 읽을 수 없습니다. 프로젝트에서 먼저 로그인해 주세요.';return;
  }
  const cid=session.contextId,csrf=session.csrfToken;
  const allowed=(!hosted||session.requestWritable===true)&&typeof cid==='string'&&cid&&typeof csrf==='string'&&csrf;
  const jsonPost=body=>({method:'POST',headers:{'Content-Type':'application/json','X-NPCGen-Csrf':csrf,
   'X-NPCGen-Frontend-Context':cid},body:JSON.stringify(body)});
  const submit=allowed?command=>submitQueuedRequest(command,{jsonPost,signal}):undefined;
  view.hidden=false;status.textContent='';
  await mountContentFlow({detail:view,projectId,request,submit,signal,item:query.get('item'),session,hosted,navigate});
 }catch{
  if(!signal.aborted)status.textContent='콘텐츠 흐름을 열지 못했습니다. 새로고침하거나 프로젝트 연결을 확인해 주세요.';
 }
}
void open();
