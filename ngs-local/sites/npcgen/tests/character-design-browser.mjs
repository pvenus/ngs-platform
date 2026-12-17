import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const chrome=process.env.CHROME_BIN;
function available(){try{accessSync(chrome);return true;}catch{return false;}}
test('Character Design browser edits one overview, creates plans, and gives the Story form multiple exact pins',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'story-workspace-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><aside id="tools"></aside><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {mountCharacterDesign} from '/character-design-ui.mjs';
 import {mountStoryWorkspace} from '/story-workspace-ui.mjs';
 import {characterPlanFolderDeletePayload} from '/prop-folder-delete-contract.mjs';
 const get=id=>document.getElementById(id),oid=n=>'request.official.'+n.repeat(64);
 const [id,p1,p2]=['a','b','c'].map(oid), source={id,revision:1,officialRequestId:id};
 const character={schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId:id,officialRequestId:id,revision:1,title:'명선',intent:'무당 할머니',
  character:{kind:'overview',category:null,base:null,sourceNpcId:'npc.myeongseon'},
  script:{roles:[{id:'myeongseon',label:'명선',description:'할머니'}],beats:[{id:'identity',kind:'direction',roleId:null,text:'',direction:'## 말투\\n단단하고 따스하다.'}]},bindings:{actors:[],cinematics:[],tts:[]}};
 const {script:oldScript,bindings:oldBindings,...charIdentity}=character;
 const plan=(id,title)=>({...charIdentity,storyId:id,officialRequestId:id,title,markdown:'# '+title+'\\n\\n기획 본문',character:{kind:'plan',category:id===p1?'말투':null,base:source,sourceNpcId:null}});
 const docs={characters:[{...charIdentity,markdown:'## 말투\\n단단하고 따스하다.'}],plans:[plan(p1,'1안 · 단단하게'),plan(p2,'2안 · 끊어 읽기')]};
 let h=new AbortController(),sent=[],deleted=[];
 const args=()=>({items:get('items'),detail:get('detail'),tools:get('tools'),projectId:'binari',signal:h.signal,
  request:async path=>path.includes('view=characters')?docs:path.includes('npc-workspace')?{npcs:[{id:'npc.myeongseon',name:'명선',representativePortraitSha256:'a'.repeat(64)},{id:'npc.stage2',name:'2단계 명선',representativePortraitSha256:'b'.repeat(64)}]}:{stories:[]},
  navigate:({item})=>'#'+item,submit:async command=>{sent.push(command);return Response.json({queueId:'ngs.local.00000000-0000-4000-8000-000000000000',status:'queued'},{status:202});}});
 const dialog=()=>document.querySelector('dialog[open]');
 const will=async f=>{for(let i=0;i<60;i++){if(f())return true;await new Promise(r=>setTimeout(r,17));}return false;};
 const click=(root,name)=>[...root.querySelectorAll('button')].find(x=>x.textContent===name).click();
 const check=(x,message)=>{if(!x)throw Error(message);};
 const set=(e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}));};
 try{
  await mountCharacterDesign(args());
  check([...get('detail').querySelectorAll('[role=tab]')].map(x=>x.textContent).join('/')==='개요/기획/이미지','tabs');
  const rowLabels=key=>[...get('detail').querySelectorAll('[data-catalog-tab-row="'+key+'"] [role=tab]')].map(a=>a.textContent).join('/');
  check(rowLabels('main')==='개요/기획'&&rowLabels('references')==='이미지','character image must be in the second row');
  check(get('detail').querySelector('.concept-markdown').textContent.includes('단단하고 따스하다.')&&!get('detail').querySelector('details'),'markdown view must render directly');
  check(!get('detail').querySelector('.npc-detail-heading h3')&&get('items').textContent.includes('명선'),'duplicate character heading still visible or title lost from list');
  const overviewPanel=get('detail').querySelector('[role=tabpanel]');
  check(!overviewPanel.textContent.includes('개요 원문 · 리비전')&&overviewPanel.childElementCount===2,'overview should show only its action and Markdown');
  const regenButton=get('detail').querySelector('[role=tabpanel] .catalog-detail-panel-actions [aria-label="개요 재생성"]');
  check(regenButton?.querySelector('svg path')?.getAttribute('d')==='M12 3H5v18h14V12M12 3v5h3M8 13h4m-4 4h7M19 3l.9 2.1L22 6l-2.1.9L19 9l-.9-2.1L16 6l2.1-.9Z'&&regenButton.title==='개요 재생성','overview regeneration icon');
  regenButton.click();dialog().querySelector('textarea').value='노년의 목소리 설명만 보완';
  click(dialog(),'정식 요청 보내기');check(await will(()=>sent.length===1&&!dialog()),'regen');
  check(sent[0].payload.source.id===id&&sent[0].payload.source.revision===1&&sent[0].payload.action==='regenerate','one overview pin');
  get('detail').querySelector('#character-design-tab-plan').click();
  check(get('detail').textContent.includes('1안')&&get('detail').textContent.includes('2안'),'versions');
  check(!get('detail').textContent.includes('기획 버전 목록')&&!get('detail').textContent.includes('카테고리'),'flat list');
  [...get('detail').querySelectorAll('.cinematic-animation-list a')].find(x=>x.textContent.includes('1안')).click();
  const version=get('detail').querySelector('.cinematic-animation-preview');
  check(version.childElementCount===2&&version.lastElementChild.classList.contains('concept-markdown')&&
   version.textContent.includes('기획 본문')&&version.textContent.split('1안 · 단단하게').length===2&&!version.textContent.includes('기준 개요'),
   'planning pane duplicated title, showed provenance or did not render the Markdown source');

  get('detail').querySelector('[aria-label="기획 추가"]').click();
  check(dialog().querySelectorAll('input').length===1,'no category field');
  const title=dialog().querySelector('input');title.value='3안';dialog().querySelector('textarea').value='격정을 절제';
  click(dialog(),'정식 요청 보내기');check(await will(()=>sent.length===2&&!dialog()),'plan');
  check(sent[1].payload.action==='plan'&&!Object.hasOwn(sent[1].payload,'category')&&sent[1].payload.source.id===id,'plan parent without category');
  const planRegen=get('detail').querySelector('.cinematic-animation-preview .catalog-detail-panel-actions [aria-label="기획 재생성"]');
  check(planRegen?.querySelector('svg path').getAttribute('d')===regenButton.querySelector('svg path').getAttribute('d'),'planning regenerated icon must equal overview icon');
  planRegen.click();
  check(dialog()?.querySelector('input').readOnly&&dialog().querySelector('input').value.includes('1안'),'plan identity must be read-only');
  dialog().querySelector('textarea').value='쉬는 부분만 수정';
  click(dialog(),'정식 요청 보내기');check(await will(()=>sent.length===3&&!dialog()),'plan regeneration request');
  check(sent[2].payload.action==='regenerate-plan'&&sent[2].payload.parentId===id&&sent[2].payload.source.id===p1&&sent[2].payload.source.revision===1,'plan regeneration used the wrong source or parent');
  h.abort();h=new AbortController();
  const storyId='request.official.'+'f'.repeat(64);
  const main={schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId,officialRequestId:storyId,
    revision:1,title:'게시된 이야기',intent:'첫 장면',markdown:'# 이야기'};
  const inputs=args();
  await mountStoryWorkspace({...inputs,request:async path=>path.includes('view=characters')?docs:
    path.includes('view=directions')?{directions:[]}:path.startsWith('/api/story-workspace')?{stories:[main]}:inputs.request(path)});
  get('tools').querySelector('[aria-label="스토리 생성 요청"]').click();
  check(dialog().querySelectorAll('select').length===2&&dialog().querySelector('[type=checkbox]')?.disabled,'new Story should offer optional character references without automatically selecting a character');
  dialog().querySelector('input').value='새 이야기';dialog().querySelector('textarea').value='프롤로그';
  click(dialog(),'생성 요청 보내기');
  check(await will(()=>sent.length===4&&!dialog()),'initial story composition');
  check(sent[3].requestType==='story.generate'&&!Object.hasOwn(sent[3].payload,'references'),'initial story wrote a character ref');
  get('detail').querySelector('[aria-label="스토리 재생성"]').click();
  dialog().querySelector('textarea').value='게시된 원문에 기획의 말투를 반영';
  set(dialog().querySelectorAll('select')[1],id);
  const [overview,one]=dialog().querySelectorAll('[type=checkbox]');
  overview.click();one.click();click(dialog(),'선택한 참조 추가');click(dialog(),'재생성 요청 보내기');
  check(await will(()=>sent.length===5&&!dialog()),'existing story revision lost pinned design inputs');
  check(sent[4].payload.references.length===1&&sent[4].payload.references[0].id===p1,'revision must retain exact plan pin as a generation input');
  h.abort();h=new AbortController();
  await mountCharacterDesign({...args(),characterTab:'image'});
  check(get('detail').textContent.includes('연결된 NPC가 없습니다.'),'legacy source NPC became an image link');
  const emptyEdit=get('detail').querySelector('[aria-label="목록 편집"]');
  check(emptyEdit&&!emptyEdit.disabled,'empty references must still expose the standard edit control');
  emptyEdit.click();
  const emptyUnlink=[...get('detail').querySelectorAll('button')].find(x=>x.textContent==='선택 연결 해제');
  check(emptyUnlink&&!emptyUnlink.hidden&&emptyUnlink.disabled,'empty edit should disable unlink without hiding its control');
  emptyEdit.click();
  get('detail').querySelector('[aria-label="NPC 설계 참조 추가"]').click();
  check(await will(()=>dialog().querySelectorAll('input[type=checkbox]').length===2),'NPC selection is not multiple');
  for(const pick of dialog().querySelectorAll('input[type=checkbox]'))pick.click();
  set(dialog().querySelector('select'),'npc.stage2');
  click(dialog(),'추가 요청 보내기');
  check(await will(()=>sent.length===6&&!dialog()),'NPC image request');
  check(sent[5].payload.action==='link-npc'&&sent[5].payload.imageNpcIds.join(',')==='npc.stage2,npc.myeongseon'&&sent[5].payload.source.revision===1,'representative and second NPC did not preserve order or revision');
  docs.characters[0].character={...docs.characters[0].character,imageNpcIds:['npc.myeongseon','npc.stage2']};
  h.abort();h=new AbortController();
  await mountCharacterDesign({...args(),characterTab:'image'});
  check(await will(()=>get('detail').querySelector('img')),'representative image not shown');
  check(get('detail').querySelectorAll('img').length===1&&get('detail').querySelector('img').src.includes('portrait%2Frepresentative%2Fportrait'),'more than one or wrong portrait');
  const action=get('detail').querySelector('[role=tabpanel] .catalog-detail-panel-actions a[aria-label="NPC 설계 열기"]');
  check(action?.href.includes('catalogArea=npcs')&&action.href.includes('item=npc.myeongseon'),'NPC detail icon route missing');
  const imageList=get('detail').querySelector('[data-catalog-media="character-images"] .cinematic-animation-list');
  check(imageList.textContent.includes('명선')&&imageList.textContent.includes('2단계 명선')&&imageList.textContent.includes('대표'),'all linked NPCs and representative badge must appear in the list');
  const other=[...imageList.querySelectorAll('ul a')].find(a=>a.textContent==='2단계 명선');
  check(new URL(other.href).searchParams.get('characterImage')==='npc.stage2','individual image links need a reproducible selection');
  other.click();
  check(await will(()=>get('detail').querySelector('img')?.alt==='2단계 명선 대표 포트레이트'),'click must show the selected NPC portrait in the detail pane');
  check(get('detail').querySelector('[aria-label="NPC 설계 열기"]').href.includes('item=npc.stage2'),'selected NPC detail link did not change');
  click(get('detail'),'대표로 지정');
  check(await will(()=>sent.length===7)&&sent[6].payload.imageNpcIds.join(',')==='npc.stage2,npc.myeongseon','representative change should keep every linked NPC');
  const images=get('detail').querySelector('[data-catalog-media="character-images"]');
  images.querySelector('.catalog-roster-edit-trigger').click();
  images.querySelectorAll('.catalog-roster-checkbox').forEach(box=>box.click());
  click(images,'선택 연결 해제 (2)');
  check(dialog()?.textContent.includes('원본은 삭제되지 않습니다.'),'confirmation must say what is preserved');
  click(dialog(),'연결 해제 요청');
  check(await will(()=>sent.length===8&&!dialog())&&sent[7].payload.action==='link-npc'&&!sent[7].payload.imageNpcIds.length,'must unlink both in one metadata request');
  check(docs.characters[0].character.imageNpcIds.length===2,'client must not mutate canonical data before publication');

  h.abort();h=new AbortController();
  await mountCharacterDesign({...args(),characterTab:'plan',deletePlan:async row=>deleted.push(characterPlanFolderDeletePayload(row))});
  const tab=get('detail').querySelector('[role=tabpanel]');
  tab.querySelector('.catalog-roster-edit-trigger').click();
  const checks=tab.querySelectorAll('.catalog-roster-checkbox');
  check(checks.length===2,'common list selection does not cover plans');
  checks.forEach(box=>box.click());
  click(tab,'선택 삭제 (2)');
  check(dialog()?.textContent.includes('1안')&&dialog()?.textContent.includes('2안')&&!deleted.length,'selection must confirm before enqueue');
  click(dialog(),'삭제 요청');
  check(await will(()=>deleted.length===2&&!dialog()),'one common delete per plan');
  check(deleted.every((p,i)=>p.target.root==='canonical-files/binari/character-plans'
   &&p.target.path===id+'/plans/'+[p1,p2][i]&&p.expected.revision===1&&p.expected.officialRequestId===[p1,p2][i]),
   'delete request missing exact owner, plan or current pin');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent=e.message;}finally{h.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
  if(path==='/api/npc-workspace'){res.setHeader('Content-Type','image/png');return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b1uoAAAAASUVORK5CYII=','base64'));}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
