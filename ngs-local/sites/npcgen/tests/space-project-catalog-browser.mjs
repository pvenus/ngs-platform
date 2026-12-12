import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {refreshAudioResults,normalizeAudioCatalogArea,readAudioCatalogRows} from '../build/local-audio-workspace.mjs';
import {motionPresetGenerateTrigger} from '../build/motion-preset-generate.mjs';
import {mountCatalogRosterLayout,createCatalogRosterRow,mountCatalogRosterPager,setCatalogRosterCurrent,searchCatalogRoster,mountCategoryRosterToolbar,mountCategorySearch,styleCategoryCreate,appendCategoryRefresh} from '../build/catalog-roster-edit.mjs';
import {conceptCanRemove,conceptRosterPage,conceptRosterRows} from '../build/local-concept-category-ui.mjs';
import {cinematicType} from '../build/cinematic-contract.mjs';
import {fileDeleteType,motionFolderDeletePayload} from '../build/prop-folder-delete-contract.mjs';
import {isQueuedRequest,submitQueuedRequest} from '../build/local-request-queue-browser.mjs';
import {createHash} from 'node:crypto';

const source=readFileSync(new URL('../build/local-project-page.js',import.meta.url),'utf8')
 .replace(/^import .*;\n/gm,'').replace(/\nroute\(\);\s*$/,'\n');
const path='/api/space/project-catalog', requestId='space.catalog.11111111-2222-4333-8444-555555555555';
const project={projectId:'binari',name:'비나리',iconUrl:null,needsRefresh:false};
const session={state:'authenticated',backend:'space',readOnly:true};
const pending=()=>Response.json({requestId,status:'pending'},{status:202});
const ready=(projects=[project])=>Response.json({requestId,status:'ready',projects});
function dom(){
 const selectors=new Map(),events=new Map();
 return {children:[],attrs:{},dataset:{},textContent:'',hidden:false,className:'',classList:{add(){},remove(){},toggle(){}},before(){},after(){},
  append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},
  insertBefore(node,existing){const i=this.children.indexOf(node);if(i!==-1)this.children.splice(i,1);
   const at=this.children.indexOf(existing);if(at===-1)this.children.push(node);else this.children.splice(at,0,node);},
  setAttribute(key,value){this.attrs[key]=value;},removeAttribute(key){delete this.attrs[key];},
  querySelector(key){if(!selectors.has(key))selectors.set(key,dom());return selectors.get(key);},closest(){return null;},
  addEventListener(name,handler){events.set(name,handler);},fire(name,...args){events.get(name)?.(...args);},remove(){},
 };
}
function browser(handler,search='',extra={},progressEnabled=false){
 const nodes=new Map(),newNode=()=>Object.assign(dom(),{ownerDocument:document}),node=id=>{if(!nodes.has(id))nodes.set(id,newNode());return nodes.get(id);};
 const calls=[],events=new Map(),syncTimer=new Map();
 let sequence=0;
 const document={querySelector:id=>!progressEnabled&&id.endsWith('-sync-progress')?null:node(id),
  documentElement:{dataset:{audioWorkspace:'enabled'}},createElement:newNode,createElementNS:newNode,
  hidden:false,addEventListener(name,fn,opts){events.set(name,{fn,signal:opts?.signal});}};
 const context={document,location:{search},window:{addEventListener(){}},Intl,URLSearchParams,AbortController,AbortSignal,TextDecoder,performance,
  conceptCanRemove,conceptRosterPage,conceptRosterRows,mountCatalogRosterLayout,createCatalogRosterRow,mountCatalogRosterPager,setCatalogRosterCurrent,searchCatalogRoster,mountCatalogRosterEdit:()=>null,mountCategoryRosterToolbar,mountCategorySearch,styleCategoryCreate,appendCategoryRefresh,mountAudioCatalog:({kind,request,signal})=>readAudioCatalogRows({kind,request,signal}),normalizeAudioCatalogArea,refreshAudioResults,cinematicType,motionPresetGenerateTrigger,setInterval:()=>42,clearInterval(){},
  setTimeout:(fn,ms)=>{
   if(ms===2500){const id=++sequence;syncTimer.set(id,fn);return id;}
   return setTimeout(fn,ms===2000?ms:0);
  },clearTimeout:id=>{if(typeof id==='number')syncTimer.delete(id);else clearTimeout(id);},fetch:async(url,opts)=>{
   calls.push([url,opts.method??'GET',opts.body,opts.headers,opts]);
   return handler(url,opts,calls.length,node);
  },...extra};
 runInNewContext(source,context);
 return {context,calls,node,
  setHidden(value){document.hidden=value;const item=events.get('visibilitychange');if(!item?.signal?.aborted)item?.fn();},
  async nextProgress(){const next=syncTimer.values().next().value;assert.ok(next);await next();},
  pendingProgress:()=>syncTimer.size};
}
test('native hosted session polls one exact ticket and renders only live project rows',async()=>{
 const app=browser((url,opts,n,node)=>{
  if(n===1)return Response.json(session);
  if(n===2)return pending();
  assert.match(node('#status').textContent,/원본 목록을 기다리고/);
  return ready();
 });
 await app.context.load();
 assert.deepEqual(app.calls.map(([url,method,body])=>[url,method,body]),[
  ['/__npcgen_session','GET',undefined],[path,'POST','{}'],[path+'?requestId='+requestId,'GET',undefined],
 ]);
 assert.equal(app.calls[1][3]['Content-Type'],'application/json');
 assert.equal(Object.keys(app.calls[1][3]).length,1);
 const [card]=app.node('#projects').children;
 assert.equal(card.children[0].children[1].textContent,'비나리');
 assert.equal(card.children[0].attrs.href,'/?projectId=binari');
 assert.equal(app.node('#status').textContent,'');
});
test('explicit empty, expired, unavailable and altered ticket never fabricate a local project',async()=>{
 for(const [reply,message] of [
  [()=>ready([]),/확인된 프로젝트가 없습니다/],
  [()=>new Response(null,{status:404}),/응답이 아직 없습니다/],
  [()=>new Response(null,{status:503}),/연결하지 못했습니다/],
  [()=>Response.json({requestId:requestId.replace(/^space\.catalog\.1/,'space.catalog.2'),status:'ready',projects:[project]}),/연결하지 못했습니다/],
  [()=>ready([{...project,iconUrl:'/api/project-folders/icon'}]),/연결하지 못했습니다/],
 ]){
  const app=browser((url,opts,n)=>n===1?Response.json(session):n===2?pending():reply());
  await app.context.load();
  assert.match(app.node('#status').textContent,message);
  assert.deepEqual(app.node('#projects').children,[]);
 }
});
test('local boot remains unchanged and hosted deep links stop before unavailable detail APIs',async()=>{
 const local=browser((url,_opts,n)=>n===1?Response.json({state:'authenticated',contextId:'local',csrfToken:'owned'}):
  Response.json({projects:[]}));
 await local.context.load();
 assert.deepEqual(local.calls.map(([url,method])=>[url,method]),[
  ['/__npcgen_session','GET'],['/api/project-folders','GET'],['/api/project-folders/discover','GET'],
 ]);
 const space=browser(()=>Response.json(session),'?projectId=binari');
 await space.context.loadWorkspace(new URLSearchParams('?projectId=binari'));
 assert.deepEqual(space.calls.map(([url,method])=>[url,method]),[['/__npcgen_session','GET']]);
 assert.match(space.node('#workspace-status').textContent,/프로젝트 목록만 연결/);
});

test('authenticated local queue displays pending rows on demand, then removes acknowledged rows without navigation',async()=>{
 let rows=[{projectId:'binari',requestType:'audio.generate',queuedAt:Date.UTC(2026,10,21)}];
 const app=browser(url=>url==='/__npcgen_session'?Response.json({state:'authenticated',contextId:'local',csrfToken:'owned'}):
  url==='/api/requests'?Response.json({requests:rows}):Response.json({projects:[]}));
 await app.context.load();
 const panel=app.node('#local-request-queue');
 assert.equal(panel.hidden,false);
 assert.equal(app.calls.some(([path])=>path==='/api/requests'),false);
 panel.open=true;panel.fire('toggle');
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(panel.querySelector('p').textContent,/등록 대기 1건/);
 assert.match(panel.querySelector('ul').children[0].textContent,/binari · BGM 생성/);
 rows=[];panel.fire('toggle');
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(panel.querySelector('p').textContent,/대기 중인 요청이 없습니다/);
 assert.deepEqual(panel.querySelector('ul').children,[]);
 panel.open=false;panel.fire('toggle');
});

const readyReplica={state:'authenticated',backend:'space',readOnly:false,queueEnabled:true,requestWritable:false,
 contextId:'space.'+'a'.repeat(64),csrfToken:'b'.repeat(64)};
test('Space replica reads its own project and BGM lists without legacy compare or apply',async()=>{
 const app=browser(url=>{
  if(url==='/__npcgen_session')return Response.json(readyReplica);
  if(url==='/api/project-folders')return Response.json({projects:[project]});
  if(url==='/api/audio-workspace?projectId=binari')return Response.json({results:[]});
  throw Error('unexpected '+url);
 });
 await app.context.load();
 assert.deepEqual(app.calls.map(([url,method])=>[url,method]),[
  ['/__npcgen_session','GET'],['/api/project-folders','GET'],
 ]);
 assert.equal(app.node('#projects').children[0].children[0].attrs.href,'/?projectId=binari&catalogArea=bgm');
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=audio'));
 assert.deepEqual(app.calls.slice(2).map(([url,method])=>[url,method]),[
  ['/__npcgen_session','GET'],['/api/project-folders','GET'],['/api/audio-workspace?projectId=binari','GET'],
 ]);
 assert.equal(app.node('#workspace-status').textContent,'');
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=npcs'));
 assert.match(app.node('#workspace-status').textContent,/아직 Space에 연결되지 않았습니다/);
});

test('Space exposes the same 60-second audio controls under the existing write grant',async()=>{
 for(const requestWritable of [false,true]){
  const app=browser(url=>{
   if(url==='/__npcgen_session')return Response.json({...readyReplica,workspaceReady:true,requestWritable,...(requestWritable?{audioFullLengthEnabled:true}:{})});
   if(url==='/api/project-folders')return Response.json({projects:[project]});
   if(url==='/api/audio-workspace?projectId=binari')return Response.json({results:[]});
   throw Error('unexpected '+url);
  },'',{
   mountAudioCatalog:settings=>{
    assert.equal(settings.kind,'bgm');
    assert.equal(settings.allowFullLength,requestWritable);
    assert.equal(settings.autoRefreshSeconds,60);
    for(const method of ['submit','loadConcepts'])
     assert.equal(typeof settings[method],requestWritable?'function':'undefined');
    return readAudioCatalogRows(settings);
   },
  });
  await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=audio'));
  assert.equal(app.node('#workspace-status').textContent,'');
  assert.ok(app.calls.every(([,method])=>method==='GET'));
 }
});

test('Space initial empty replica retries only authorized reads and stops when the project card arrives',async()=>{
 const session={state:'authenticated',backend:'space',readOnly:false,queueEnabled:true,requestWritable:false,
  contextId:'space.'+'a'.repeat(64),csrfToken:'b'.repeat(64)};
 const app=browser((url,opts,n,node)=>{
  if(n===1)return Response.json(session);
  assert.equal(url,'/api/project-folders');
  assert.equal(opts.method,undefined);
  assert.equal(opts.body,undefined);
  if(n===2)return Response.json({projects:[]});
  assert.match(node('#status').textContent,/파일을 기다리는 중/);
  if(n===3)return new Response(null,{status:503});
  return Response.json({projects:[project]});
 });
 await app.context.load();
 assert.deepEqual(app.calls.map(([url,method])=>[url,method]),[
  ['/__npcgen_session','GET'],['/api/project-folders','GET'],['/api/project-folders','GET'],['/api/project-folders','GET'],
 ]);
 assert.equal(app.node('#projects').children[0].children[0].attrs.href,'/?projectId=binari&catalogArea=bgm');
 assert.equal(app.node('#status').textContent,'');
});

test('Space initial empty refresh is bounded and immediately stops after authorization is revoked',async()=>{
 const session={state:'authenticated',backend:'space',readOnly:false,queueEnabled:true,requestWritable:false,
  contextId:'space.'+'a'.repeat(64),csrfToken:'b'.repeat(64)};
 const empty=()=>Response.json({projects:[]});
 const waiting=browser((url,opts,n)=>n===1?Response.json(session):empty());
 await waiting.context.load();
 assert.equal(waiting.calls.length,14); // session, initial read, at most 12 repeat reads.
 assert.match(waiting.node('#status').textContent,/아직 도착하지 않았습니다/);
 const revoked=browser((url,opts,n)=>n===1?Response.json(session):n===2?empty():new Response(null,{status:403}));
 await revoked.context.load();
 assert.equal(revoked.calls.length,3);
 assert.deepEqual(revoked.node('#projects').children,[]);
});

test('ready Space opens the same default project and shared NPC viewer without a browser sync call',async()=>{
 const calls=[];
 const scope='binari/npcs',config={...readyReplica,workspaceReady:true};
 const app=browser((url,opts)=>{
  assert.equal(opts.method,undefined);
  if(url==='/__npcgen_session')return Response.json(config);
  if(url==='/api/project-folders')return Response.json({projects:[project]});
  if(url==='/api/npc-workspace?projectId=binari')return Response.json({npcs:[{id:'npc.test',scope:scope+'/npc.test'}]});
  throw Error('unexpected '+url);
 },'',{loadNpcFolder:async settings=>{
  calls.push(settings);
  await settings.request('/api/npc-workspace?projectId=binari');
  const result=await settings.post('compare',{scope});
  assert.equal(result.groups.length,0);
  await assert.rejects(()=>settings.post('refresh',{scope,folder:''}),/SPACE_BROWSER_DOWNLOAD_FORBIDDEN/);
  settings.note('');
 }});
 await app.context.load();
 assert.equal(app.node('#projects').children[0].children[0].attrs.href,'/?projectId=binari');
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=npcs'));
 assert.equal(calls.length,1);assert.equal(calls[0].projectId,'binari');
 assert.equal(calls[0].submitOneStop,undefined);assert.equal(calls[0].submitPlanning,undefined);
 assert.deepEqual(app.calls.slice(2).map(([url,method])=>[url,method]),[
  ['/__npcgen_session','GET'],['/api/project-folders','GET'],['/api/npc-workspace?projectId=binari','GET'],
 ]);
 assert.equal(app.node('#workspace-status').textContent,'');
});

test('Space ready concept and 8-direction motion use the same shared project-detail views',async()=>{
 const reads=[],config={...readyReplica,workspaceReady:true};
 const clip='motion-presets/idle/assets/n/video.mp4';
 const app=browser((url,opts)=>{
  assert.equal(opts.method,undefined);reads.push(url);
  if(url==='/__npcgen_session')return Response.json(config);
  if(url==='/api/project-folders')return Response.json({projects:[project]});
  const q=new URL(url,'http://fixture').searchParams;
  if(q.get('tab')==='concept'){
   if(q.get('file'))return Response.json({markdown:'# 세계관'});
   const item={id:'world',label:'세계관',title:'세계관',scope:'binari/concept/world'};
   return Response.json({items:[item],item,files:[{path:'concept/world/content.md',kind:'markdown'}]});
  }
  if(q.get('tab')==='motion-presets'){
   const item={id:'idle',label:'아이들',scope:'binari/motion-presets/idle'};
   return Response.json({items:[item],item,motionPreset:{directions:[{direction:'n',path:clip}]}});
  }
  throw Error('unexpected '+url);
 },'',{conceptMarkdown:body=>({renderedMarkdown:body})});
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=concept&item=world'));
 assert.equal(app.node('#concept-category-tools').hidden,false);
 assert.equal(app.node('#workspace-detail').children[2].children[0].renderedMarkdown,'# 세계관');
 assert.ok(reads.some(url=>url.includes('tab=concept&item=world&file=')));
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=motion-presets&item=idle'));
 const compass=app.node('#workspace-detail').children[2];
 assert.equal(compass.children.length,9);
 assert.equal(compass.children.filter(node=>!!node.dataset.direction).length,8);
 assert.match(compass.children[1].children[1].children[0].src,/tab=motion-presets&item=idle&file=/);
 assert.ok(app.calls.every(([_,method])=>method==='GET'));
});

test('Space workspaceReady is not a write grant, but a verified project participant uses common intake',async()=>{
 for(const requestWritable of [false,true]){
  const config={...readyReplica,workspaceReady:true,requestWritable};
  const seen=[];
  const app=browser((url,opts)=>{
   assert.equal(opts.method,undefined);
   if(url==='/__npcgen_session')return Response.json(config);
   if(url==='/api/project-folders')return Response.json({projects:[project]});
   throw Error('unexpected '+url);
  },'',{loadNpcFolder:async settings=>seen.push([settings.submitOneStop,settings.submitPlanning])});
  await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=npcs'));
  assert.equal(typeof seen[0][0],requestWritable?'function':'undefined');
  assert.equal(seen[0][0],seen[0][1]);
 }
 const malformed={...readyReplica,workspaceReady:'true'};
 const refused=browser(()=>Response.json(malformed));
 await refused.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=npcs'));
 assert.deepEqual(refused.calls.map(([url])=>url),['/__npcgen_session']);
});

const progressPath='/api/ngs-sync-progress?projectId=binari';
const progressActive={state:'syncing',fileName:'abc.png',percent:67,completed:10,total:100,failed:0};
const progressIdle={state:'idle',fileName:null,percent:null,completed:0,total:0,failed:0};
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
const projectAuth={state:'authenticated',contextId:'local',csrfToken:'owned'};
const activeSpaceProgress={...readyReplica,workspaceReady:true};

test('authenticated Local and Space render a file meter and distinct complete count from the same GET',async()=>{
 for(const session of [projectAuth,activeSpaceProgress]){
  let row=progressActive;
  const app=browser((url,opts)=>{
   if(url==='/__npcgen_session')return Response.json(session);
   if(url==='/api/project-folders')return Response.json({projects:[project]});
   if(url==='/api/project-workspace?projectId=binari&tab=motion-presets')return Response.json({items:[]});
   assert.equal(url,progressPath);
   assert.equal(opts.method,undefined);assert.equal(opts.credentials,'same-origin');assert.equal(opts.cache,'no-store');
   assert.equal(opts.redirect,'error');
   return Response.json(row);
  },'',{},true);
  await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=motion-presets'));
  await nextTurn();
  const slot=app.node('#workspace-sync-progress');
  assert.equal(slot.hidden,false);
  assert.deepEqual(slot.children[0].children[0].children.map(n=>n.textContent),['동기화 중','abc.png','67%','완료 10/100']);
  assert.equal(slot.children[0].children[1].value,67);
  row={...progressActive,state:'partial',fileName:null,percent:null,failed:90};
  await app.nextProgress();
  assert.deepEqual(slot.children[0].children[0].children.map(n=>n.textContent),['일부 파일 미완료','완료 10/100','실패 90']);
  assert.equal(slot.children[0].children.length,1);
  row=progressIdle;
  await app.nextProgress();
  assert.equal(slot.hidden,true);
  assert.equal(slot.children.length,0);
 }
});

test('authorized empty hosted catalog shows MCP progress without fabricating a project card',async()=>{
 const app=browser((url,opts)=>{
  assert.equal(opts.method,undefined);
  if(url==='/__npcgen_session')return Response.json(activeSpaceProgress);
  if(url==='/api/project-folders')return Response.json({projects:[]});
  if(url===progressPath)return Response.json(progressActive);
  throw Error('unexpected '+url);
 },'',{},true);
 await app.context.load();
 assert.equal(app.node('#projects').children.length,0);
 assert.equal(app.node('#home-sync-progress').hidden,false);
 assert.equal(app.node('#home-sync-progress').children[0].children[0].children[1].textContent,'abc.png');
});

test('visibility stops progress polling; errors clear stale rows and authorization revocation stops project polling',async()=>{
 let fail=null, row={...progressActive,fileName:'..\/internal/secret.png'};
 const app=browser(url=>{
  if(url==='/__npcgen_session')return Response.json(activeSpaceProgress);
  if(url==='/api/project-folders')return Response.json({projects:[project]});
  if(url.startsWith('/api/project-workspace?'))return Response.json({items:[]});
  assert.equal(url,progressPath);
  return fail?new Response(null,{status:fail}):Response.json(row);
 },'',{},true);
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=motion-presets'));
 await nextTurn();
 const slot=app.node('#workspace-sync-progress');
 assert.equal(slot.hidden,true);
 row=progressActive;await app.nextProgress();
 assert.equal(slot.hidden,false);
 app.setHidden(true);
 assert.equal(app.pendingProgress(),0);
 app.setHidden(false);await nextTurn();
 assert.equal(app.pendingProgress(),1);
 fail=503;
 await app.nextProgress();assert.equal(slot.hidden,false);
 await app.nextProgress();assert.equal(slot.hidden,true);
 fail=403;
 await app.nextProgress();assert.equal(app.pendingProgress(),0);assert.equal(slot.hidden,true);
});

test('published motion originals are read-only and only the roster FBX action creates a preset',async()=>{
 for(const hosted of [false,true]){
  const config=hosted?{...readyReplica,workspaceReady:true,requestWritable:true}:projectAuth;
  const row={id:'walk',label:'걷기'};
  const directions=['n','ne','e','se','s','sw','w','nw'].map(direction=>({
   direction,path:'motion-presets/walk/directions/'+direction+'.mp4',
  }));
  const app=browser((url,opts)=>{
   assert.equal(opts.method,undefined);
   if(url==='/__npcgen_session')return Response.json(config);
   if(url==='/api/project-folders')return Response.json({projects:[project]});
   return Response.json({items:[row],item:row,motionPreset:{presetId:row.id,label:row.label,directions}});
  });
  await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=motion-presets&item=walk'));
  const detail=app.node('#workspace-detail').children;
  assert.equal(detail.length,3,'no registration form in the detail');
  assert.equal(detail[2].children.filter(card=>card.dataset.direction).length,8);
  const add=app.node('#concept-category-tools').children[1].children[0];
  assert.equal(add.attrs['aria-label'],'모션 프리셋 추가');
  assert.equal(add.disabled,false);
 }
});

test('a published 2D variant is labeled and keeps its directional preview without a conversion form',async()=>{
 const config={...readyReplica,workspaceReady:true,requestWritable:true};
 const id='walk-2d',path='motion-presets/assets/'+'a'.repeat(64)+'.mp4';
 const row={id,label:'걷기 2D'};
 const app=browser((url,opts)=>{
  assert.equal(opts.method,undefined);
  if(url==='/__npcgen_session')return Response.json(config);
  if(url==='/api/project-folders')return Response.json({projects:[project]});
  return Response.json({items:[row],item:row,motionPreset:{presetId:id,label:row.label,directions:[{direction:'n',path}],
   variant:{kind:'2d',sourcePresetId:'walk',sourcePresetHash:'b'.repeat(64)}}});
 });
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=motion-presets&item='+id));
 const [title,sub,marker,compass]=app.node('#workspace-detail').children;
 assert.equal(title.textContent,'걷기 2D');
 assert.match(marker.textContent,/2D 마네킹 변환 결과 .* 원본 프리셋: walk/);
 assert.equal(compass.children.length,9);
 assert.match(compass.children[1].children[1].children[0].src,/item=walk-2d&file=/);
});

test('Local and Space wire the same Basic NPC capability to shared UI, with no hosted bypass',async()=>{
 for(const hosted of [false,true])for(const available of [false,true]){
  const config={...(hosted?{...readyReplica,workspaceReady:true,requestWritable:true}:projectAuth),
   ...(available?{npcBasicPortraitEnabled:true}:{})};
  const seen=[];
  const app=browser(url=>{
   if(url==='/__npcgen_session')return Response.json(config);
   if(url==='/api/project-folders')return Response.json({projects:[project]});
   throw Error('unexpected '+url);
  },'',{loadNpcFolder:async settings=>seen.push(settings)});
  await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=npcs'));
  assert.equal(seen.length,1);
  assert.equal(seen[0].basicPortraitRequests,available);
 }
});


test('concept hides the generic heading and pages newest-first in 25-row slices',async()=>{
 const rows=Array.from({length:56},(_,i)=>({id:String(i+1),label:'컨셉 '+(i+1)}));
 const app=browser(url=>{
  if(url==='/__npcgen_session')return Response.json({state:'authenticated'});
  if(url.startsWith('/api/project-workspace?'))return Response.json({items:rows,groups:[]});
  return Response.json({projects:[]});
 },'?projectId=binari&catalogArea=concept',{createConceptCategoryActions:()=>({trigger:()=>app.node('#mock-create')})});
 const list=app.node('#workspace-items'),preceding=[];
 list.before=node=>{preceding.push(node);node.after=next=>preceding.push(next);};
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=concept'));
 assert.equal(app.node('#items-title').hidden,true);
 assert.equal(list.children.length,25);
 assert.equal(list.children[0].children[0].children[0].textContent,'컨셉 56');
 assert.equal(list.children.at(-1).children[0].children[0].textContent,'컨셉 32');
 const [search,pager]=preceding;
 assert.equal(search.type,'search');
 assert.equal(pager.attrs['aria-label'],'목록 페이지');
 pager.children[2].fire('click');
 assert.equal(list.children[0].children[0].children[0].textContent,'컨셉 31');
 pager.children[2].fire('click');
 assert.equal(list.children.length,6);
 pager.children[0].fire('click');
 assert.equal(list.children[0].children[0].children[0].textContent,'컨셉 31');
 search.value='컨셉 1';search.fire('input');
 assert.equal(list.children[0].children[0].children[0].textContent,'컨셉 19');
 assert.equal(conceptRosterPage(rows,'',3).rows.length,6);
 assert.equal(conceptRosterPage(rows,'',null,'1').number,3);
 assert.equal(conceptRosterPage(rows,'컨셉 1',3).number,1);
 assert.equal(rows[0].id,'1');
});

test('concept refresh reads only the list and detail for the current session',async()=>{
 const app=browser(url=>{
  if(url==='/__npcgen_session')return Response.json({state:'authenticated'});
  if(url.startsWith('/api/project-workspace?'))return Response.json({items:[{id:'custom',label:'새 항목'}],groups:[]});
  return Response.json({projects:[]});
 },'',{createConceptCategoryActions:()=>({trigger:()=>app.node('#mock-create')})});
 await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=concept'));
 const toolbar=app.node('#concept-category-tools');
 const refresh=toolbar.children[1].children.at(-1);
 const before=app.calls.length;
 assert.equal(refresh.type,'button');
 assert.equal(refresh.attrs.href,undefined);
 refresh.fire('click');
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(app.calls.slice(before).map(([path,method])=>[path,method]),[['/api/project-workspace?projectId=binari&tab=concept','GET']]);
 assert.equal(app.node('#concept-category-tools'),toolbar);
});


test('motion uses the common compact 25-row roster with in-place selection and replica-only refresh',async()=>{
 for(const hosted of [false,true]){
  const rows=Array.from({length:52},(_,i)=>({id:'preset-'+i,label:'Motion '+i}));
  const route='?projectId=binari&catalogArea=motion-presets';
  const app=browser(url=>{
   if(url==='/__npcgen_session')return Response.json(hosted?{...readyReplica,workspaceReady:true,requestWritable:true}:projectAuth);
   if(url==='/api/project-folders')return Response.json({projects:[project]});
   const id=new URL(url,'https://fixture.invalid').searchParams.get('item');
   const item=rows.find(row=>row.id===id);
   return Response.json({items:rows,item,...(item?{motionPreset:{presetId:id,label:item.label,directions:[]}}:{})});
  },route,{window:{addEventListener(){},history:{pushState(){}}}});
  const list=app.node('#workspace-items'),preceding=[],classes=[];
  list.before=node=>{preceding.push(node);node.after=next=>preceding.push(next);};
  list.querySelectorAll=()=>list.children.map(row=>row.children[0]);
  app.node('#project-workspace').classList.toggle=(key,on)=>{if(on)classes.push(key);};
  await app.context.loadWorkspace(new URLSearchParams(route));
  assert.equal(app.node('#items-title').hidden,true);
  assert.ok(classes.includes('catalog-roster-workspace'));
  assert.equal(list.children.length,25);
  assert.match(list.children[0].children[0].className,/request-item npc-roster-entry/);
  const [search,pager]=preceding,toolbar=app.node('#concept-category-tools');
  const refresh=toolbar.children[1].children.at(-1);
  assert.equal(toolbar.children[0].children.length,0);
  assert.equal(toolbar.children[1].children.length,3);
  const unavailableEdit=toolbar.children[1].children[1];
  assert.equal(unavailableEdit.attrs['aria-label'],'목록 편집');
  assert.equal(unavailableEdit.disabled,true);
  const add=toolbar.children[1].children[0];
  assert.equal(add.type,'button');assert.equal(add.disabled,false);
  assert.equal(add.attrs['aria-label'],'모션 프리셋 추가');
  pager.children[2].fire('click');
  assert.equal(list.children[0].children[0].dataset.rosterItem,'preset-25');
  const link=list.children[0].children[0];
  const loadBefore=app.calls.length;
  link.fire('click',{button:0,preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(list.children[0].children[0],link);
  assert.equal(link.attrs['aria-current'],'page');
  assert.equal(app.node('#workspace-detail').children[0].textContent,'Motion 25');
  search.value='Motion 25';search.fire('input');
  assert.equal(list.children.length,1);
  refresh.fire('click');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(search.value,'Motion 25');
  assert.deepEqual(app.calls.slice(loadBefore).map(([path,method])=>[path,method]),Array(2).fill(
   ['/api/project-workspace?projectId=binari&tab=motion-presets&item=preset-25','GET']));
 }
});


test('motion catalog deletion uses canonical pins through common authenticated queue intake',async()=>{
 const pin='b'.repeat(64);
 const rows=[{id:'original',label:'Original'},{id:'variant',label:'Variant',deleteExpected:{presetSha256:pin}}];
 for(const hosted of [false,true]){
  const config={...(hosted?{...readyReplica,workspaceReady:true,requestWritable:true}:projectAuth),motionFolderDeleteEnabled:true};
  let roster,submitted;
  const app=browser((url,opts)=>{
   if(url==='/__npcgen_session')return Response.json(config);
   if(url==='/api/project-folders')return Response.json({projects:[project]});
   if(url==='/api/requests'&&opts.method==='POST'){
    submitted=JSON.parse(opts.body);
    return Response.json({status:'queued',queueId:'ngs.local.00000000-0000-4000-8000-000000000000'},{status:202});
   }
   if(url==='/api/requests')return Response.json({requests:[]});
   return Response.json({items:rows});
  },'',{mountCatalogRosterLayout:settings=>{roster=settings;return mountCatalogRosterLayout(settings);},
   sha256Hex:async bytes=>createHash('sha256').update(bytes).digest('hex'),TextEncoder,isQueuedRequest,fileDeleteType,motionFolderDeletePayload,
   submitQueuedRequest:(command,options)=>submitQueuedRequest(command,{...options,fetcher:app.context.fetch})});
  await app.context.loadWorkspace(new URLSearchParams('?projectId=binari&catalogArea=motion-presets'));
  assert.equal(roster.canDelete({id:'original'}),false);
  const deletable={id:'variant',expected:rows[1].deleteExpected};
  assert.equal(roster.canDelete(deletable),true);
  await roster.deleteItem(deletable);
  assert.equal(submitted.requestType,'file.delete');
  assert.match(submitted.idempotencyKey,/^delete-catalog-folder:[a-f0-9]{64}$/);
  assert.deepEqual(submitted.payload,{schemaVersion:'ngs.file-delete.v1',projectId:'binari',
   target:{root:'canonical-files/binari/motion-presets',path:'variant',kind:'directory'},expected:{presetSha256:pin}});
 }
});

test('project flow and category groups preserve menu order, enabled routes and deep-link selection',async()=>{
 const groups=[
  ['흐름',[['content-flow','콘텐츠 흐름']]],
  ['제작',[['assembly','조립 플레이'],['maps','맵 제작'],['puzzle-production','퍼즐 제작'],['title','타이틀 제작'],['actors','Actor 제작'],['story-assembly','스토리 조립']]],
  ['문서',[['concept','마스터 컨셉'],['story','스토리 설계'],['character-design','캐릭터 설계'],['production','퍼즐 설계']]],
  ['오디오',[['bgm','BGM'],['effect','효과음'],['tts','TTS']]],
  ['이미지',[['npcs','NPC 설계'],['motion-presets','모션 프리셋'],['cinematic','시네마틱 영상'],['ui','UI 제작'],['resources','배경 설계'],['background-layers','배경 레이어'],['props','프랍 설계'],['assembly-props','조립 프랍']]],
 ];
 const legacyAudio=[['audio&audioKind=effect','effect'],['audio&audioKind=tts','tts'],['audio','bgm']];
 const app=browser(url=>Response.json(url==='/__npcgen_session'?{...projectAuth,backend:'local'}:{projects:[],items:[]}));
 const show=route=>app.context.loadWorkspace(new URLSearchParams('projectId=binari'+(route?'&catalogArea='+route:'')));
 const rail=app.node('#project-category-groups'), nav=app.node('#project-categories');
 const selected=()=>rail.children.find(x=>x.attrs['aria-pressed']==='true').attrs['aria-label'];
 const check=(group,entries,active)=>{
  assert.equal(selected(),group);
  assert.equal(nav.attrs['aria-label'],group+' 메뉴');
  assert.deepEqual(nav.children.map(link=>[new URL(link.href,'http://localhost').searchParams.get('catalogArea'),link.children[1].textContent]),entries);
  assert.deepEqual(nav.children.filter(x=>x.attrs['aria-current']==='page').map(x=>new URL(x.href,'http://localhost').searchParams.get('catalogArea')),active?[active]:[]);
 };
 await show();
 assert.deepEqual(rail.children.map(b=>b.attrs['aria-label']),groups.map(([label])=>label));
 check(...groups[2],'concept');
 const initialCalls=app.calls.length;
 for(const [index,[group,entries]] of groups.entries()){
  rail.children[index].fire('click');
  check(group,entries,group==='문서'?'concept':undefined);
 }
 assert.equal(app.calls.length,initialCalls);
 for(const [group,entries] of groups)for(const [route] of entries){
  await show(route);
  check(group,entries,route);
 }
 for(const [route,entry] of legacyAudio){
  await show(route);
  check(...groups[3],entry);
 }
});

test('every workspace shows its own shell and loading status before the session or catalog responds',async()=>{
 for(const [tab,label] of [['npcs','NPC 설계'],['maps','맵 제작'],['tts','TTS']]){
  let allowSession,allowCatalog;
  const connection=new Promise(resolve=>{allowSession=resolve;});
  const catalog=new Promise(resolve=>{allowCatalog=resolve;});
  const app=browser(url=>url==='/__npcgen_session'?connection:Response.json({projects:[]}),
   '?projectId=binari&catalogArea='+tab,{mountMapWorkspace:()=>catalog,mountAudioCatalog:()=>catalog,loadNpcFolder:()=>catalog});
  const work=app.context.loadWorkspace(new URLSearchParams('projectId=binari&catalogArea='+tab));
  assert.equal(app.node('#project-workspace').hidden,false);
  assert.equal(app.node('#area-title').textContent,label);
  assert.equal(app.node('#workspace-detail').children[0].textContent,label);
  assert.deepEqual(app.node('#workspace-items').children,[]);
  assert.equal(app.node('#workspace-status').hidden,false);
  assert.match(app.node('#workspace-status').textContent,/연결을 확인.*서버 응답 대기 중.*초 경과/);
  allowSession(Response.json({state:'authenticated',backend:'local',contextId:'local',csrfToken:'owned'}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(app.node('#workspace-status').textContent,/목록과 메타데이터/);
  allowCatalog();
  await work;
  if(tab!=='npcs'){
   assert.equal(app.node('#workspace-status').textContent,'');
   assert.equal(app.node('#workspace-status').hidden,true);
  }
 }
});

test('workspace loading shows actual bytes and completed responses before the rest of the reads finish',async()=>{
 let completeSecond,completeFirst,paint;
 const second=new Promise(resolve=>{completeSecond=resolve;});
 const stream=new ReadableStream({start(controller){completeFirst=controller;}});
 const app=browser(url=>{
  if(url==='/__npcgen_session')return Response.json({state:'authenticated',backend:'local',contextId:'local',csrfToken:'owned'});
  if(url==='/api/story/one')return new Response(stream);
  if(url==='/api/story/two')return second;
  return Response.json({projects:[]});
 },'?projectId=binari&catalogArea=maps',{
  setInterval:fn=>{paint=fn;return 1;},
  mountMapWorkspace:({request})=>Promise.all([request('/api/story/one'),request('/api/story/two')]),
 });
 const work=app.context.loadWorkspace(new URLSearchParams('projectId=binari&catalogArea=maps'));
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(app.node('#workspace-status').textContent,/맵 제작.*서버 응답 대기/);
 completeFirst.enqueue(new TextEncoder().encode('{"ok":'));
 await new Promise(resolve=>setImmediate(resolve));
 paint();
 assert.match(app.node('#workspace-status').textContent,/응답 0\/2건 · 6 B 수신/);
 completeFirst.enqueue(new TextEncoder().encode('true}'));completeFirst.close();
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(app.node('#workspace-status').textContent,/응답 1\/2건 · 11 B 수신/);
 completeSecond(Response.json({ok:true}));await work;
 assert.equal(app.node('#workspace-status').hidden,true);
});
