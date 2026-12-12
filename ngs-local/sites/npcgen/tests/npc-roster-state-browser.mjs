import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {verifyChromeFixture} from './chrome-ready-fixture.mjs';
import {createImageFramePresenter} from '../build/animation-frame-player.mjs';
import {npcAnimationCatalogRows,npcRosterPage} from '../build/local-npc-workspace-ui.mjs';

test('NPC pagination applies search and grouping first, opens selected page and clamps shrinking lists',()=>{
 const rows=Array.from({length:53},(_,i)=>({id:'npc.'+i,name:'항목 '+i,role:i===50?'검색역할':'',chapters:i%2?['c']:[]}));
 const first=npcRosterPage(rows);
 assert.equal(first.rows.length,25);
 assert.equal(first.total,3);
 assert.deepEqual(first.rows.map(x=>x.id),rows.filter(x=>!x.chapters.length).slice(0,25).map(x=>x.id));
 const selected=npcRosterPage(rows,'',null,'npc.51');
 assert.equal(selected.number,3);
 assert.ok(selected.rows.some(x=>x.id==='npc.51'));
 assert.deepEqual(npcRosterPage(rows,'검색역할',3),{number:1,total:1,rows:[rows[50]]});
});

test('animation roster keeps named results separate and groups only legacy media by pose and motion',()=>{
 const legacy={posePreset:'idle',presetId:'walk'},version={id:'first',name:'회랑 걷기',...legacy};
 const rows=npcAnimationCatalogRows({animationCatalog:[version,{...version,id:'second'}],
  frameSets:[legacy],animations:[{...legacy,direction:'e'},{...legacy,posePreset:'combat',direction:'n'}]});
 assert.deepEqual(rows.map(row=>row.key),['named:first','named:second','legacy:idle:walk','legacy:combat:walk']);
 assert.equal(rows[2].frameSets.length,1);
 assert.equal(rows[2].animations.length,1);
 assert.equal(rows[3].animations.length,1);
});

const browser=[process.env.CHROME_BIN].find(p=>{
 if(!p)return false;try{accessSync(p);return true;}catch{return false;}
});
test('NPC browser keeps search, nodes and scroll across selection and refresh', {skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-roster-test-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <style>aside{width:175px} #items {max-height:120px;overflow:auto} #items a{display:block;height:24px}</style>
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><div class="concept-category-heading"><h3>목록</h3><span id="tools" hidden></span></div><ul id="items"></ul></aside><section id="detail"></section></main>
 <p id="result">running</p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 const el=id=>document.getElementById(id), items=el('items'), detail=el('detail'), workspace=el('workspace');
 const row=i=>({id:'npc.test-'+i,name:i===0?'다른 인물':'서진 '+i,role:'인물',creationTaskId:'creation-'+i,actId:i===39?'act02':'act01',chapters:['chapter01'],scope:'binari/npcs/npc.test-'+i});
 let npcs=Array.from({length:42},(_,i)=>row(i));
 npcs[0]={...npcs[0],creationTaskId:null};
 const deleted=[];
 let rosterReads=0,detailReads=0;
 const params=new URLSearchParams(location.search);
 const control=new AbortController(), fail=message=>{throw Error(message);};
 const until=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}fail('condition timed out');};
 const read=async url=>{
  const id=new URL(url,location.origin).searchParams.get('npcId');
  const base={actId:'act01',chapters:[{id:'chapter01',label:'1'}],npcs:[...npcs]};
  if(!id){rosterReads++;return base;}
  detailReads++;
  return {...base,npc:npcs.find(n=>n.id===id),planning:[]};
 };
 try{
  await loadNpcFolder({search:params,projectId:'binari',signal:control.signal,request:read,post:async()=>fail('no sync calls are sent'),
   note:()=>{},items,detail,workspace,listTools:el('tools'),deleteItem:async row=>{deleted.push(row.id);},submitOneStop:params.get('basic')==='1'?()=>fail('no requests are sent'):undefined,basicPortraitRequests:false});
  if(workspace.querySelector('.npc-hierarchy-nav'))fail('Act filter should not render');
  if([...items.querySelectorAll('h4')].some(x=>x.textContent==='등장'))fail('appearance heading should not render');
  const create=document.querySelector('.npc-one-stop-trigger');
  if(params.get('basic')==='1'){
   if(!create||create.getAttribute('aria-label')!=='NPC 원형 생성')fail('Direct original trigger missing');
   create.click();
   const modal=document.querySelector('.npc-one-stop-dialog');
   if(!modal?.open||!modal.textContent.includes('마스터 컨셉')||!modal.textContent.includes('배경을 제거한 이미지')||
      modal.querySelectorAll('textarea').length!==1||modal.querySelector('select,input')||modal.textContent.includes('모션 프리셋 선택'))
    fail('Original intake must have only one authored brief');
   modal.querySelector('button[type="button"]').click();
  }else if(create)fail('Basic unavailable must not fall back to legacy');
  const input=document.querySelector('#npc-search'), toolbar=el('tools');
  const left=toolbar.querySelector('.category-roster-delete');
  const right=toolbar.querySelector('.category-roster-actions');
  const edit=right.querySelector('[aria-label="목록 편집"]');
  const refresh=right.querySelector('[aria-label="목록 새로고침"]');
  if(!edit||!refresh||!left.firstElementChild.hidden||toolbar.parentElement.nextElementSibling!==input)
   fail('toolbar order or initial delete visibility');
  const pager=input.nextElementSibling,master=pager.querySelector('.catalog-roster-select-all input');
  if(!master||!master.parentElement.hidden)fail('master selection must start hidden');
  edit.click();
  if(master.parentElement.hidden||master.disabled)fail('master selection not available in edit mode');
  const protectedCheckbox=items.querySelector('input[type="checkbox"]:disabled:not([hidden])');
  if(!protectedCheckbox||protectedCheckbox.getAttribute('aria-label')!=='다른 인물 선택')fail('protected rows must show a disabled checkbox');
  input.value='다른';input.dispatchEvent(new Event('input'));
  if(master.parentElement.hidden||!master.disabled||master.checked)fail('master must be disabled when only protected rows are visible');
  input.value='없는 이름';input.dispatchEvent(new Event('input'));
  if(pager.hidden||!master.disabled)fail('editing empty page must keep master visibly disabled');
  input.value='';input.dispatchEvent(new Event('input'));
  items.querySelector('input[type="checkbox"]:disabled:not([hidden])').click();
  if(!left.firstElementChild.disabled||deleted.length)fail('protected row became a deletion target');
  const checkbox=items.querySelector('input[type="checkbox"]:not([hidden]):not(:disabled)');
  if(left.firstElementChild.hidden||!left.firstElementChild.disabled||!checkbox)fail('edit mode did not expose selection');
  checkbox.click();
  if(!master.indeterminate||master.checked)fail('partial page selection must be indeterminate');
  master.click();
  if(master.indeterminate||!master.checked||items.querySelectorAll('input[type="checkbox"]:checked').length!==24||deleted.length)
   fail('master selection must select only eligible current-page rows without deleting');
  pager.querySelector('[data-page="next"]').click();
  if(master.checked||master.indeterminate||items.querySelectorAll('input[type="checkbox"]:checked').length||deleted.length)
   fail('master selection leaked into another page');
  pager.querySelector('[data-page="previous"]').click();
  if(!master.checked||items.querySelectorAll('input[type="checkbox"]:checked').length!==24)fail('page selection was not retained');
  master.click();
  if(master.checked||master.indeterminate||items.querySelectorAll('input[type="checkbox"]:checked').length)fail('master did not clear the current page');
  items.querySelector('input[type="checkbox"]:not([hidden]):not(:disabled)').click();
  const [remove,actions]=[left.firstElementChild,right].map(x=>x.getBoundingClientRect());
  if(left.firstElementChild.disabled||remove.right>actions.left||actions.right>toolbar.getBoundingClientRect().right+.5)
   fail('selected delete is unavailable or overlaps actions at 175px');
  if(create&&getComputedStyle(create).fontFamily!==getComputedStyle(edit).fontFamily)fail('toolbar fonts differ');
  left.firstElementChild.click();
  await until(()=>deleted.length===1&&left.firstElementChild.hidden);
  if(deleted[0]!=='npc.test-1'||document.querySelector('dialog[open]'))fail('selected mock deletion was not submitted directly');
  input.value='서진';input.dispatchEvent(new Event('input'));
  const list=items.querySelector('li ul');items.scrollTop=300;
  const scroll=items.scrollTop;if(scroll<=0)fail('fixture must scroll');
  const reads=rosterReads;
  items.querySelector('a[href*="npc.test-18"]').click();
  await until(()=>detail.querySelector('h3')?.textContent==='서진 18');
  if(items.querySelector('li ul')!==list||items.scrollTop!==scroll||input.value!=='서진'||rosterReads!==reads)fail('selection reloaded roster or changed position');
  if(items.querySelector('[aria-current="page"]')?.textContent!=='서진 18인물')fail('active marker incorrect');
  if(toolbar.parentElement.querySelector('h3').hidden!==true||refresh.tagName!=='BUTTON'||
   pager.querySelector('output')?.textContent!=='1 / 2'||items.querySelectorAll('.npc-roster-entry').length!==25||
   pager.querySelector('[data-page="previous"]')?.disabled!==true)fail('pagination or hidden heading incorrect');
  const nextPage=pager.querySelector('[data-page="next"]');
  if(nextPage.getAttribute('aria-label')!=='다음 페이지'||!nextPage.querySelector('svg'))fail('shared pager icon is missing');
  nextPage.click();
  if(pager.querySelector('output').textContent!=='2 / 2'||items.querySelectorAll('.npc-roster-entry').length!==16||
   pager.querySelector('[data-page="next"]').disabled!==true)fail('second page incorrect');
  items.querySelector('a[href*="npc.test-39"]').click();
  await until(()=>detail.querySelector('h3')?.textContent==='서진 39');
  items.scrollTop=180;
  const pageTwoScroll=items.scrollTop,previousDetailReads=detailReads,selectedUrl=location.href;
  npcs=npcs.filter(n=>n.id!=='npc.test-40').concat(row(60)).map(n=>n.id==='npc.test-39'?{...n,name:'서진 39 수정'}:n);
  refresh.click();
  await until(()=>detail.querySelector('h3')?.textContent==='서진 39 수정');
  if(!items.querySelector('a[href*="npc.test-60"]')||items.querySelector('a[href*="npc.test-40"]')||
    items.scrollTop!==pageTwoScroll||input.value!=='서진'||
    pager.querySelector('output').textContent!=='2 / 2')fail('refresh lost filter, scroll, page or deleted row');
  if(detailReads!==previousDetailReads+1||location.href!==selectedUrl||!items.querySelector('a[href*="npc.test-39"][aria-current="page"]'))
   fail('refresh did not update only the same selected detail');
  el('result').textContent='PASS';
 }catch(e){el('result').textContent=e.message;}
 finally{control.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(url.pathname)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  const file=new URL('../build'+url.pathname,import.meta.url);
  createReadStream(file).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 for(const basic of [0,1]){
  const url='http://127.0.0.1:'+server.address().port+'/?projectId=binari&catalogArea=npcs&item=npc.test-1&basic='+basic;
  const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
   '--user-data-dir='+profile,'--virtual-time-budget=4000','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
  assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
 }
});

test('NPC portrait entry page shares the media list, keeps representative intact and submits only pinned selected groups',{skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-portrait-media-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css">
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><h3>목록</h3><span id="tools"></span><ul id="items"></ul></aside>
 <section id="detail"></section></main><p id="result">running</p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 const el=id=>document.getElementById(id), control=new AbortController(), sent=[], requests=[];
 const check=(x,m)=>{if(!x)throw Error(m);};
 const ref=(pose,referenceType,direction='center')=>({posePreset:pose,referenceType,direction,
  portraitName:pose==='named-calm'?'마음 가다듬기':undefined,production:pose==='named-calm',
  url:'/api/npc-workspace?media='+[pose,referenceType,direction].join('-')});
 const npc={id:'npc.test-1',name:'서진',creationTaskId:'creation-1'};
 const baseline={id:'cutout-'+'8'.repeat(64),sha256:'5'.repeat(64),name:'고정 컷아웃',locked:true,url:'/api/npc-workspace?media=baseline'};
 const variant={id:'variant-'+'7'.repeat(64),sha256:'6'.repeat(64),name:'회색 옷 변형',url:'/api/npc-workspace?media=variant'};
 const design={original:{id:'original',sha256:'9'.repeat(64),name:'원형',url:'/api/npc-workspace?media=origin'},variants:[baseline,variant]};
 const portraits=[ref('representative','portrait'),ref('idle','portrait'),ref('idle','quarter'),ref('named-calm','portrait'),
  ref('named-calm','quarter'),ref('named-calm','pixel'),ref('named-calm','pixel','n'),ref('named-calm','sprite-pixel','n'),
  ...['center','n','ne','e','se','s','sw','w','nw'].map(d=>({...ref('representative','pixel',d),expansion:true})),
  ...['se','nw'].map(d=>({...ref('named-calm','portrait',d),expansion:true,sha256:(d==='se'?'a':'b').repeat(64)}))];
 const refs=[{id:'standard-representative',sha256:'a'.repeat(64),name:'대표'},
  {id:'standard-idle',sha256:'b'.repeat(64),name:'아이들'},{id:'named-calm',sha256:'c'.repeat(64),name:'마음 가다듬기'}];
 const pin={sourceId:'named-calm',sourceSha256:'c'.repeat(64),officialRequestId:'request.official.'+'d'.repeat(64)};
 let nextDirection=false,completeDirections=false;
 const itemId='animation.'+'1'.repeat(64),expected={officialRequestId:'request.official.'+'2'.repeat(64),sha256:'3'.repeat(64)};
 const read=async url=>{
  const q=new URL(url,location.origin).searchParams;
  if(q.get('tab')==='motion-presets')return {schemaVersion:'ngs.motion-selection-catalog.v1',presets:[
    {presetId:'walk',posePreset:'idle',assetSetSha256:'e'.repeat(64),label:'걷기'},
    {presetId:'run',posePreset:'idle',assetSetSha256:'d'.repeat(64),label:'달리기'}]};
  const frames={posePreset:'idle',presetId:'walk',directions:[{direction:'s',fps:12,frameCount:1,frames:[
   {index:0,pixelUrl:'/api/npc-workspace?media=frame-walk',alphaUrl:'/api/npc-workspace?media=alpha-walk',rawUrl:'/api/npc-workspace?media=raw-walk'}]}]};
  const namedFrames={...frames,directions:completeDirections?['n','ne','e','se','s','sw','w','nw'].map(direction=>({...frames.directions[0],direction})):
    nextDirection?[...frames.directions,{...frames.directions[0],direction:'n'}]:frames.directions};
  return q.has('npcId')?{npc,npcs:[npc],planning:[],portraits,design,
   frameSets:[frames],animations:[{posePreset:'combat',presetId:'sword-attack',direction:'s',url:'/api/npc-workspace?media=legacy-mp4'}],
   animationCatalog:[{id:itemId,name:'회랑에서 걷기',posePreset:'idle',presetId:'walk',frameSets:[namedFrames],directionCount:namedFrames.directions.length,totalDirections:8,expected}],
   eightWayReferences:refs,portraitExpansionStates:[
    {...pin,complete:true,repairable:true},{sourceId:'standard-representative',sourceSha256:'a'.repeat(64),officialRequestId:'request.official.'+'e'.repeat(64),complete:true},
    {sourceId:'standard-idle',sourceSha256:'b'.repeat(64),officialRequestId:'request.official.'+'a'.repeat(64),complete:false}]}:{npcs:[npc]};
 };
 const until=async predicate=>{const location=Error().stack;for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw Error('timeout '+String(location).split(String.fromCharCode(10))[2]);};
 try{
  await loadNpcFolder({search:new URLSearchParams(location.search),projectId:'binari',signal:control.signal,request:read,
   note:()=>{},items:el('items'),detail:el('detail'),workspace:el('workspace'),listTools:el('tools'),
   submitOneStop:async command=>{
    requests.push(command);
    return new Response(JSON.stringify({officialRequestId:'request.official.fixture',status:'registered'}),
     {status:201,headers:{'Content-Type':'application/json'}});
   },namedPortraitRequests:true,
   deletePortrait:async target=>{sent.push(target);}});
  let split=el('detail').querySelector('[data-catalog-media="npc-portraits"]'),
   viewer=split.querySelector('.cinematic-animation-preview'),list=split.querySelector('.cinematic-animation-list');
  const getSplit=()=>{split=el('detail').querySelector('[data-catalog-media="npc-portraits"]');
   viewer=split.querySelector('.cinematic-animation-preview');list=split.querySelector('.cinematic-animation-list');};
  check(split.children[0]===list&&split.children[1]===viewer,'media columns not shared');
  const tab=el('detail').querySelector('#npc-tab-portraits');
  check(split.getBoundingClientRect().top-tab.getBoundingClientRect().bottom<=1.5,
   'portrait tab must have no extra gap to its detail panel');
  check(!list.querySelector('.npc-media-heading')&&!viewer.querySelector('.npc-portrait-compass-heading h4'),'portrait list and detail headings must be hidden');
  check(viewer.querySelectorAll('.npc-portrait-representative img').length===1&&!viewer.querySelector('.npc-portrait-reference')
   &&!viewer.querySelector('[data-direction]'),'representative should show one intact original');
  check(!viewer.querySelector('[aria-label="6방향 포트레이트 생성"]'),'six-way generation must not appear on center portrait tab');
  list.querySelector('[aria-label="포트레이트 생성"]').click();
  let form=el('workspace').querySelector('dialog[open] form');
  check(form.querySelector('select')?.options.length===3&&!form.querySelector('input'),'portrait intake must pick a design variant, not a storage ID');
  form.querySelector('select').value=variant.id;
  form.querySelector('textarea').value='차분하게 바라보는 얼굴';
  form.requestSubmit();
  await until(()=>requests.length===1&&form.querySelector('[role="status"]').textContent.includes('접수'));
  check(requests[0].requestType==='npc.design.generate'&&requests[0].payload.kind==='portrait'&&
    requests[0].payload.source.id===variant.id&&requests[0].payload.source.sha256===variant.sha256,'portrait derivation must pin the selected variant');
  form.querySelector('button[type="button"]').click();
  el('detail').querySelector('#npc-tab-variants').click();
  await until(()=>Boolean(el('detail').querySelector('[data-catalog-media="npc-design-variants"]')));
  check(el('detail').textContent.includes('삭제 불가'),'cutout must be visibly locked');
  const variantMenu=el('detail').querySelector('[data-catalog-media="npc-design-variants"]');
  check(!variantMenu.querySelector('[aria-label="목록 편집"]'),'variation list must not expose a destructive operation while no delete contract is available');
  el('detail').querySelector('[aria-label="변형 이미지 생성"]').click();
  const derivativeForm=el('workspace').querySelector('dialog[open] form');
  check(derivativeForm.querySelector('select').value===baseline.id,'locked cutout must be selectable as the first reference');
  derivativeForm.querySelector('textarea').value='같은 인상, 색만 옅은 회색';
  derivativeForm.requestSubmit();
  await until(()=>requests.length===2&&derivativeForm.querySelector('[role="status"]').textContent.includes('접수'));
  const derivation=requests.pop();
  check(derivation.requestType==='npc.design.generate'&&derivation.payload.kind==='variant'&&
    derivation.payload.source.id===baseline.id&&derivation.payload.source.sha256===baseline.sha256,'variation request must pin the chosen source');
  derivativeForm.querySelector('button[type="button"]').click();
  el('detail').querySelector('#npc-tab-six').click();
  await until(()=>Boolean(el('detail').querySelector('[aria-label="6방향 포트레이트 생성"]')));
  getSplit();
  viewer.querySelector('[aria-label="6방향 포트레이트 생성"]').click();
  form=el('workspace').querySelector('dialog[open] form');
  check(form.textContent.includes('중앙 원본은 바꾸지 않아요')&&form.textContent.includes('결과를 확인한 뒤 애니메이션'),'eight-way staging help missing');
  form.querySelector('[value="standard-idle"]').click();form.querySelector('[value="named-calm"]').click();
  form.requestSubmit();
  await until(()=>requests.length===2&&form.querySelector('[role="status"]').textContent.includes('접수'));
  check(requests[1].requestType==='npc.portrait.eight-way'&&requests[1].payload.schemaVersion==='ngs.npc-portrait-six-way.v1','eight-way must use staged v2');
  check(requests[1].payload.portraits.length===2&&requests[1].payload.portraits[0].sha256==='b'.repeat(64)&&
   requests[1].payload.portraits[1].sha256==='c'.repeat(64),'eight-way must preserve pinned multi-select');
  form.querySelector('button[type="button"]').click();
  list.querySelector('[data-pose-preset="named-calm"]').click();
  const grid=viewer.querySelector('.npc-portrait-compass'),picker=viewer.querySelector('select');
  const bar=picker.parentElement.getBoundingClientRect(), pr=picker.getBoundingClientRect(),
   er=viewer.querySelector('[aria-label="6방향 포트레이트 생성"]').getBoundingClientRect();
  check(pr.left<=bar.left+1&&er.right>=bar.right-1&&pr.right<er.left,'portrait variants must align left and eight-way align right');
  check(grid.children.length===7&&grid.classList.contains('npc-portrait-diamond')&&!grid.querySelector('[data-direction="e"],[data-direction="w"]'),'portrait must have 6 directions plus center, no E/W');
  const rowTop=d=>grid.querySelector('[data-direction="'+d+'"]').getBoundingClientRect().top;
  check(rowTop('n')<rowTop('ne')&&rowTop('ne')<rowTop('center')&&rowTop('center')<rowTop('se')&&rowTop('se')<rowTop('s'),'portrait is not staggered in a diamond');
  check([...picker.options].map(x=>x.value).join(',')==='portrait,quarter,pixel,sprite-quarter,sprite-pixel','variant choices incorrect');
  picker.value='pixel';picker.dispatchEvent(new Event('change'));
  check(grid.dataset.referenceType==='pixel'&&grid.querySelector('[data-direction="n"] img').getAttribute('src').includes('pixel-n'),'pixel variant not applied');
  check(picker.querySelector('[value="sprite-quarter"]').disabled&&!picker.querySelector('[value="sprite-pixel"]').disabled,'sprite choices must follow file availability');
  picker.value='sprite-pixel';picker.dispatchEvent(new Event('change'));
  check(grid.dataset.referenceType==='sprite-pixel'&&grid.querySelector('[data-direction="n"] img').getAttribute('src').includes('sprite-pixel-n'),'sprite pixel variant not applied');
  check(grid.querySelectorAll('[aria-label$="포트레이트 재생성"]').length===2,'show repair only for the pinned directional originals');
  const one=el('detail').querySelector('[data-direction="se"] button[aria-label="오른쪽 아래 포트레이트 재생성"]');
  check(one,'single-direction control missing');
  one.click();
  form=el('workspace').querySelector('dialog[open] form');
  check(form?.querySelector('button[type="submit"]').textContent==='확인'&&requests.length===2,'opening must not submit');
  check(!form.querySelector('select,textarea'),'repair must use the same center input without custom overrides');
  form.querySelector('button[type="button"]').click();
  check(requests.length===2&&!el('workspace').querySelector('dialog[open]'),'cancel must not submit');
  one.click();form=el('workspace').querySelector('dialog[open] form');
  form.requestSubmit();
  await until(()=>requests.length===3&&!form.isConnected);
  check(requests[2].requestType==='npc.portrait.regenerate-direction'&&requests[2].payload.target.direction==='se'&&
    !Object.hasOwn(requests[2].payload,'reference')&&JSON.stringify(requests[2].payload.portrait)===JSON.stringify(pin),'confirmation must submit exactly the pinned target');
  requests.pop();
  el('detail').querySelector('#npc-tab-portraits').click();
  await until(()=>Boolean(el('detail').querySelector('[aria-label="포트레이트 생성"]')));
  getSplit();
  list.querySelector('[aria-label="목록 편집"]').click();
  const locked=list.querySelector('[aria-label="대표 선택"]');
  check(locked?.disabled&&!locked.hidden,'existing representative stays protected');
  list.querySelector('[aria-label="마음 가다듬기 선택"]').click();
  list.querySelector('.category-roster-delete button').click();
  check(!sent.length,'delete submitted before confirmation');
  viewer.closest('[role="tabpanel"]').querySelector('dialog .prop-animation-delete').click();
  await until(()=>sent.length===1);
  check(sent[0].npcId===npc.id&&sent[0].sourceId==='named-calm'&&sent[0].sourceSha256==='c'.repeat(64),'delete identity or SHA not pinned');
  check(list.querySelector('[data-pose-preset="named-calm"]'),'pending deletion hid a published row');
  const jump=[...viewer.querySelectorAll('button')].find(b=>b.textContent==='8방향 확정 후 애니메이션');
  check(!jump,'portrait detail must not duplicate the animation action');
  el('detail').querySelector('#npc-tab-animations').click();
  await until(()=>Boolean(el('detail').querySelector('[aria-label="애니메이션 신규 생성"]')));
  const anim=el('detail').querySelector('[data-catalog-media="npc-animations"]'),
   animList=anim.querySelector('.cinematic-animation-list'),animPanel=anim.querySelector('.npc-animation-catalog-detail');
  const animationTab=el('detail').querySelector('#npc-tab-animations');
  check(!animList.querySelector('.npc-media-heading'),'animation list title must not repeat the tab');
  check(anim.getBoundingClientRect().top-animationTab.getBoundingClientRect().bottom<=1.5,'animation tab must have no extra gap');
  check(animPanel.textContent.includes('1/8 방향 준비')&&!animPanel.querySelector('.npc-animation-scale-actions'),'partial row must play without resize actions');
  nextDirection=true;window.dispatchEvent(new Event('focus'));
  await until(()=>animPanel.textContent.includes('2/8 방향 준비'));
  check(el('detail').querySelector('[data-catalog-media="npc-animations"]')===anim,'incremental refresh must keep list shell');
  check(animList.querySelector('[aria-label="목록 편집"]').disabled&&animList.querySelector('[aria-label="목록 새로고침"]'),
   'animation toolbar must not pretend delete is implemented');
  const search=animList.querySelector('#npc-animation-search');
  check(search.nextElementSibling.matches('.concept-roster-pager')&&search.nextElementSibling.nextElementSibling.matches('ul'),
   'animation tools must use search, pager, rows order');
  check(animList.querySelectorAll('[data-animation-id]').length===3&&animPanel.textContent.includes('회랑에서 걷기'),
   'named and legacy sets must coexist');
  check(!animPanel.querySelector('#npc-animation-variant')&&animPanel.querySelector('#npc-animation-percent')&&animPanel.querySelector('#npc-animation-interval'),
   'named animation should keep timing settings without a redundant frame picker');
  check(animPanel.querySelector('.npc-animation-compass')?.dataset.referenceType==='raw','named playback must remain raw');
  animList.querySelector('[data-animation-id="combat:sword-attack"]').click();
  check(animPanel.querySelector('video')?.getAttribute('aria-label').includes('검 공격'),'existing MP4 is not selectable');
  search.value='회랑';search.dispatchEvent(new Event('input'));
  check(animList.querySelectorAll('[data-animation-id]').length===1,'animation name search incorrect');
  animList.querySelector('[data-animation-id="'+itemId+'"]').click();
  check(!animPanel.querySelector('.npc-animation-scale-actions'),'partial row enabled resize');
  completeDirections=true;window.dispatchEvent(new Event('focus'));
  await until(()=>animPanel.querySelectorAll('.npc-animation-direction[data-direction]').length===8);
  check(!animPanel.querySelector('[aria-label="1/4 다운스케일링 요청"],[aria-label="2× 업스케일링 요청"],.npc-animation-scale-actions'),
   'standalone scale buttons must not be present even on a complete direction set');
  animList.querySelector('[aria-label="애니메이션 신규 생성"]').click();
  form=el('workspace').querySelector('dialog[open] form');
  const choice=form.querySelector('[aria-label="6방향 기준 포트레이트"]'),preset=form.querySelector('[aria-label="모션 프리셋"]'),
   name=form.querySelector('[aria-label="애니메이션 이름"]'),submitButton=form.querySelector('button[type="submit"]');
  const boxes=[...form.querySelectorAll('[aria-label="생성할 버전"] input[type="checkbox"]')];
  check(choice.options.length===3&&choice.value===''&&boxes.length===2&&boxes.every(x=>x.checked),
   'only completed portrait options should appear, with both presentations enabled');
  await until(()=>preset.options.length===3);
  check(!form.querySelectorAll('fieldset')[1].hidden&&!preset.disabled&&preset.value==='','the preset selector must be visible independently');
  preset.value='run';preset.dispatchEvent(new Event('change'));
  name.value='회랑 달리기';name.dispatchEvent(new Event('input'));
  check(submitButton.disabled,'a portrait is required');
  choice.value='1';choice.dispatchEvent(new Event('change'));
  check(preset.value==='run'&&!submitButton.disabled,'changing the portrait cleared the separate preset');
  boxes[0].click();boxes[1].click();
  check(submitButton.disabled,'no presentation must not submit');
  boxes[1].click();check(!submitButton.disabled,'one presentation should submit');
  form.requestSubmit();
  await until(()=>requests.length===3);
  const submitted=requests[2].payload;
  check(requests[2].requestType==='npc.animation.generate-named'&&submitted.schemaVersion==='ngs.npc-animation.generate.v4'&&
   JSON.stringify(submitted.portrait)===JSON.stringify(pin)&&!JSON.stringify(submitted).includes('회랑 걷기')&&submitted.motionSelection.length===1&&
   JSON.stringify(submitted.presentations)==='["pixel"]'&&JSON.stringify(submitted).includes('회랑 달리기'),'animation must bind the confirmed expansion and one motion name');
  el('result').textContent='PASS';
 }catch(e){el('result').textContent=e.message;}finally{control.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(url.pathname==='/api/npc-workspace'){
   res.setHeader('Content-Type','image/png');res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+VrS4AAAAASUVORK5CYII=','base64'));return;
  }
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+url.pathname,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/?projectId=binari&catalogArea=npcs&item=npc.test-1&npcTab=portraits';
 const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
  '--user-data-dir='+profile,'--virtual-time-budget=4000','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});

test('frame presentation keeps the last image visible while the next decodes or fails',async()=>{
 const queued=[];
 const images=[1,2].map(()=>({dataset:{presented:'false'},getAttribute(){return this.src;},
  decode(){return new Promise((resolve,reject)=>queued.push({resolve,reject}));}}));
 const frame=createImageFramePresenter(images),front=()=>images.filter(image=>image.dataset.presented==='true').map(image=>image.src);
 const first=frame.stage('a');queued.shift().resolve();(await first)();
 assert.deepEqual(front(),['a']);
 const pending=frame.stage('b');assert.deepEqual(front(),['a']);
 queued.shift().reject();assert.equal(await pending,null);assert.deepEqual(front(),['a']);
 const older=frame.stage('c'),newer=frame.stage('d');
 queued.shift().resolve();assert.equal((await older)(),false);assert.deepEqual(front(),['a']);
 queued.shift().resolve();assert.equal((await newer)(),true);assert.deepEqual(front(),['d']);
});

test('Chrome NPC playback retains visible frame at 100 ms until offscreen decoding completes',{skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-buffer-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset=utf-8><link rel=stylesheet href=/local-project-page.css><main></main><output id="buffer-test-result">pending</output>
 <script type=module>
 import {renderNpcAnimations} from '/local-npc-workspace-ui.mjs';
 const controller=new AbortController(),out=document.getElementById('buffer-test-result');
 const check=(value,message)=>{if(!value)throw Error(message);};
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const until=async (predicate,stage)=>{for(let n=0;n<500;n++){if(predicate())return;await delay(10);}throw Error('timed out: '+stage);};
 // Headless --dump-dom virtual time does not reliably present compositor frames.
 requestAnimationFrame=fn=>setTimeout(()=>fn(performance.now()),16);
 cancelAnimationFrame=clearTimeout;
 const decode=HTMLImageElement.prototype.decode;
 const held=[];let decoded=0;
 HTMLImageElement.prototype.decode=async function(){
  await decode.call(this);
  if(++decoded>1)await new Promise(resolve=>held.push(resolve));
 };
 try{
  const frames=[0,1,2].map(index=>({index,rawUrl:'/api/npc-workspace?projectId=binari&npcId=npc.fixture&media=x'+index}));
  const data={npc:{name:'서진'},frameSets:[{posePreset:'idle',presetId:'walk',directions:[{direction:'n',fps:24,frameCount:3,frames}]}]};
  renderNpcAnimations(data,document.querySelector('main'),controller.signal,{percent:100,intervalMs:100},Promise.resolve([]),{single:true,named:true});
  check(!document.querySelector('#npc-animation-variant'),'named result still shows a redundant frame picker');
  const cell=document.querySelector('[data-direction=n]'),front=()=>cell.querySelector('img[data-presented=true]');
  await until(()=>front(),'initial frame decode');
  const playback=document.querySelector('.npc-animation-transport [aria-pressed]');
  if(playback.getAttribute('aria-pressed')==='false')playback.click();
  await until(()=>held.length>0,'next frame held');
  const before=front(),first=before.src;
  await delay(180);
  check(front()===before&&front().src===first&&getComputedStyle(before).visibility==='visible','front disappeared or changed during decoding');
  check(cell.dataset.frameIndex==='0','counter advanced before frame was ready');
  const back=cell.querySelector('img[data-presented=false]');
  check(back!==before&&back.src!==first&&getComputedStyle(back).visibility==='hidden','pending frame is visible');
  held.shift()();
  await until(()=>front()===back&&cell.dataset.frameIndex!=='0','decoded frame committed');
  check(cell.querySelectorAll('img[data-presented=true]').length===1,'multiple frames are visible');
  out.textContent='PASS';
 }catch(error){out.textContent=error.message;}
 finally{controller.abort();}
 </script>`;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOYsGDDfwAGhALgHvog9AAAAABJRU5ErkJggg==','base64');
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
  if(path==='/api/npc-workspace')return res.writeHead(200,{'Content-Type':'image/png'}).end(png);
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type',path.endsWith('.css')?'text/css':'text/javascript');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());

 await verifyChromeFixture(t,{browser,profile,selector:'#buffer-test-result',url:'http://127.0.0.1:'+server.address().port+'/'});
});

test('NPC tabs render before metadata and I2V unloads old video on page and tab navigation',{skip:!browser},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'npc-loading-chrome-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset=utf-8>
 <main id="workspace"><h2 class="project-content-heading">NPC</h2><aside><div class="concept-category-heading"><h3>목록</h3><span id="tools" hidden></span></div><ul id="items"></ul></aside><section id="detail"></section></main>
 <output id="result">running</output><p id="status"></p>
 <script type="module">
 import {loadNpcFolder} from '/local-npc-workspace-ui.mjs';
 const el=id=>document.getElementById(id),control=new AbortController(),check=(ok,msg)=>{if(!ok)throw new Error(msg);};
 const until=async predicate=>{for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw Error('condition timed out');};
 // Hold the media at "not yet decoded" until the test explicitly completes a clip.
 const src=new WeakMap();
 Object.defineProperty(HTMLMediaElement.prototype,'src',{configurable:true,get(){return src.get(this)||'';},
  set(url){src.set(this,url);this.dataset.clip=url;}});
 const nativeRemove=HTMLMediaElement.prototype.removeAttribute;
 HTMLMediaElement.prototype.removeAttribute=function(name){
  if(name==='src'){src.delete(this);delete this.dataset.clip;}
  return nativeRemove.call(this,name);
 };
 let release,previousSignal;
 const npc={id:'npc.fixture',name:'서진',chapters:[]},base={npcs:[npc],chapters:[]};
 const clips=Array.from({length:27},(_,i)=>({id:'clip-'+i,name:'클립 '+i,url:'/video-'+i+'.mp4'}));
 const request=(url,{signal}={})=>{
  if(!new URL(url,location.origin).searchParams.has('npcId'))return Promise.resolve(base);
  previousSignal=signal;
  return new Promise(resolve=>{release=()=>resolve({...base,npc,i2vAnimations:clips,planning:[]});});
 };
 const status=el('status'), items=el('items'), detail=el('detail');
 try{
  const init=loadNpcFolder({search:new URLSearchParams(location.search),projectId:'binari',signal:control.signal,request,
   note:(text,_,context)=>{status.textContent=[context,text].filter(Boolean).join(' · ');},items,detail,workspace:el('workspace'),listTools:el('tools')});
  check(status.textContent.includes('NPC 목록 메타데이터'),'roster loading status absent');
  await until(()=>release);
  check(el('npc-tab-i2v').getAttribute('aria-selected')==='true'&&status.textContent.includes('서진 · I2V · 목록과 메타데이터'),
   'tab shell did not appear while detail metadata was pending');
  check(!detail.querySelector('video'),'video attached before metadata');
  release();await init;
  const first=[...detail.querySelectorAll('video')];
  check(first.length===25&&first.every(v=>!v.src),'25 cards must mount before starting MP4 loads');
  await until(()=>first.some(v=>v.src));
  check(first.filter(v=>v.src).length===3,'initial loads were not limited to three');
  first[0].dispatchEvent(new Event('loadeddata'));
  check(first.filter(v=>v.src).length===4&&status.textContent.includes('1/25'),'next clip and progress did not advance');
  detail.querySelector('[data-page="next"]').click();
  check(first.every(v=>!v.src),'old page kept MP4 sources');
  const second=[...detail.querySelectorAll('video')];
  check(second.length===2&&second.every(v=>!v.src),'second page did not wait for its layout');
  await until(()=>second.some(v=>v.src));
  const oldRead=previousSignal;
  el('npc-tab-planning').click();
  check(oldRead.aborted&&second.every(v=>!v.src),'tab switch did not abort old detail and clips');
  check(el('npc-tab-planning').getAttribute('aria-selected')==='true'&&status.textContent.includes('서진 · 기획 · 목록과 메타데이터'),
   'new tab shell or loading status did not appear before new metadata');
  release();
  await until(()=>!detail.hasAttribute('aria-busy'));
  check(!detail.querySelector('video'),'late I2V work changed the new tab');
  el('result').textContent='PASS';
 }catch(error){el('result').textContent=error.message;}finally{control.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+'/?projectId=binari&catalogArea=npcs&item=npc.fixture&npcTab=i2v';
 const {stdout}=await promisify(execFile)(browser,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=5500','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
 assert.match(stdout,/<output id="result">PASS<\/output>/,stdout.match(/<output id="result">.*?<\/output>/)?.[0]);
});
