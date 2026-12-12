import {conceptMarkdown} from './local-concept-category-ui.mjs';
import {storyTypes,storySchemas,storyPath,storyBeatKinds,emptyStoryBindings,storyAssetId,storyNpcId,validStoryRecord,validStoryRequest} from './story-contract.mjs';
import {actorPath,validActorRecord} from './actor-contract.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {createCatalogRegenerateButton,mountCatalogRosterLayout,mountCatalogDetailTabs,mountCatalogMediaSplit,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {cinematicSourceGenerateType,cinematicSourceGenerateSchema,validCinematicSourceGenerate} from './cinematic-sequence-contract.mjs';
import {readAudioCatalogRows} from './local-audio-workspace.mjs';

export function storyUpdatePayload(row,script,bindings){
 return {schemaVersion:storySchemas[1],projectId:row.projectId,storyId:row.storyId,
  expectedRevision:row.revision,expectedOfficialRequestId:row.officialRequestId,script,bindings};
}

export function storyCharacterRefsPayload(row,characterReferences){
 return {schemaVersion:storySchemas[1],projectId:row.projectId,storyId:row.storyId,
  expectedRevision:row.revision,expectedOfficialRequestId:row.officialRequestId,characterReferences};
}

export async function mountStoryWorkspace({items,detail,tools,projectId,request,submit,navigate,item,signal,assembly=false,storyTab,storyChapter,storyVariant,deleteStory,contained=false}){
 const doc=detail.ownerDocument;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const btn=(text,type='button')=>{const b=el('button',text,'prop-control');b.type=type;return b;};
 const field=(label,input)=>{const l=el('label',label,'prop-form-field');l.append(input);return l;};
 const option=(label,value)=>{const n=el('option',label);n.value=value;return n;};
 const text=(value,max,multiple=false)=>{const n=el(multiple?'textarea':'input');n.value=value;n.maxLength=max;n.required=true;if(multiple)n.rows=3;return n;};
 const select=(options,value='')=>{const n=el('select');n.append(...options.map(([id,label])=>option(label,id)));n.value=value;return n;};
 const q=(path,other={})=>path+'?'+new URLSearchParams({projectId,...other});
 const content=el('section'),message=el('p',undefined,'meta');message.setAttribute('role','status');
 detail.replaceChildren(content,message);
 const pages=[['story','스토리'],['characters','등장인물'],['chapter','챕터'],['dialogue','대사'],['direction','연출']];
 let page=pages.some(([key])=>key===storyTab)?storyTab:'story',chapterPick=storyChapter??'',variantPick=storyVariant??'';
 let rows=[],variants=[],directions=[],characterDocs=[],current=item??null,closing,readError=false,viewLife;
 const pin=r=>({id:r.storyId,revision:r.revision,officialRequestId:r.officialRequestId});
 const characterRefs=row=>(row?.references??[]).filter(r=>r.kind.startsWith('character-'));
 const same=(a,b)=>a?.id===b?.id&&a?.revision===b?.revision&&a?.officialRequestId===b?.officialRequestId;
 function address(id,key='story',chapter='',variant=''){
  const url=new URL(navigate({item:id}),doc.baseURI);
  if(key!=='story')url.searchParams.set('storyTab',key);
  if(chapter)url.searchParams.set('storyChapter',chapter);
  if(variant)url.searchParams.set('storyVariant',variant);
  return url.href;
 }
 function pick(id,key='story',chapter='',variant=''){
  current=id;page=key;chapterPick=chapter;variantPick=variant;
  if(!contained)globalThis.history?.replaceState(null,'',address(id,key,chapter,variant));show();
 }
 function linkTo(node,fn,life){node.addEventListener('click',e=>{
  if(e.button||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey)return;
  e.preventDefault();fn();
 },{signal:life});}
 const npcNames=new Map();
 const add=btn('+');
 const layout=mountCatalogRosterLayout({items,tools,signal,create:submit&&!assembly?()=>add:undefined,
  createLabel:'스토리 생성 요청',searchLabel:'스토리 검색',searchId:'story-search',searchKey:'ngs:story-search:'+projectId+':'+assembly,
  onChange:draw,refresh:load,deleteItem:deleteStory?({id,expected})=>deleteStory({storyId:id,...expected}):undefined,canDelete:({expected})=>Boolean(expected),confirmDelete:true,deleteMessage:'선택한 스토리 원문을 공용 삭제 요청으로 처리합니다. 다른 문서와 연결돼 있으면 삭제가 중단됩니다.'});
 function draw(){
  const standalone=assembly?[]:variants.filter(r=>r.design.kind==='dialogue'&&!rows.some(x=>x.storyId===r.design.story.id));
  const orphanDirections=assembly?[]:directions.filter(r=>!rows.some(x=>x.storyId===r.storyOwnerId));
  const standaloneDirections=orphanDirections.map(r=>({...r,independentDirection:true,storyId:r.officialRequestId}));
  const sliced=layout.page(searchCatalogRoster([...(assembly?rows.filter(x=>x.script):rows),...standalone,...standaloneDirections].map(r=>({...r,id:r.storyId})),layout.query,['title']),current);
  layout.replace(sliced.length?sliced.map(r=>{
   const row=layout.row({id:r.id,expected:r.independentDirection?undefined:pin(r),title:r.title,subtitle:r.independentDirection?'독립 연출 이미지':(r.design?.kind==='dialogue'?'독립 대사 · ':'')+'리비전 '+r.revision,href:navigate({item:r.id}),current:r.id===current});
   row.link.addEventListener('click',event=>{
    if(event.button||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
    event.preventDefault();if(assembly){current=r.id;globalThis.history?.replaceState(null,'',navigate({item:r.id}));show();}else pick(r.id);
   },{signal});
   return row.entry;
  }):[el('li',readError?'스토리 목록을 읽지 못했습니다.':'게시된 스토리가 없습니다.','meta')]);
 }
 function show(){
  viewLife?.abort();viewLife=new AbortController();
  const life=AbortSignal.any([signal,viewLife.signal]);
  const row=rows.find(r=>r.storyId===current&&(!assembly||r.script));
  draw();
  const standalone=!row&&!assembly&&variants.find(r=>r.storyId===current&&r.design.kind==='dialogue');
  if(standalone){
   content.replaceChildren(el('h3',standalone.title),el('p','독립 대사 · 리비전 '+standalone.revision,'meta'));
   renderCopy(content,standalone,{showDialogue:true});return;
  }
  const standaloneDirection=!row&&!assembly&&directions.find(r=>r.officialRequestId===current);
  if(standaloneDirection){
   const img=el('img');img.alt=standaloneDirection.title;img.src=q(storyPath,{view:'directions',direction:current});img.style.maxWidth='100%';
   content.replaceChildren(el('h3',standaloneDirection.title),el('p','독립 연출 이미지','meta'),img);return;
  }
  if(!row){content.replaceChildren(el('h3',assembly?'스토리 조립':'스토리 설계'),el('p',assembly?'스토리 설계에서 게시된 대본을 선택해 연결하세요.':'새 스토리를 요청하면 주요 사건과 인물의 선택을 메인 스토리 원문 1개로 작성합니다.','meta'));return;}
  if(!assembly){designView(row,life);return;}
  const heading=el('h3',row.title),revision=el('p','리비전 '+row.revision,'meta');
  const action=btn(assembly?'연결 수정':'대본 메타 수정');action.hidden=!submit;
  action.addEventListener('click',()=>assembly?void bind(row):edit(row),{signal});
  const ai=btn('대본 수정 요청');ai.hidden=assembly||!submit;
  ai.addEventListener('click',()=>revise(row),{signal});
  const roleMap=new Map(row.script.roles.map(r=>[r.id,r.label]));
  const roles=el('ul');
  for(const r of row.script.roles){
   const npc=row.cast?.find(v=>v.id===r.id)?.npcId;
   roles.append(el('li',r.label+' · '+r.description+(assembly?' ('+(row.bindings.actors.some(v=>v.roleId===r.id)?'Actor 연결됨':'미연결')+')':npc?' · NPC 기획 연결: '+(npcNames.get(npc)??npc):'')));
  }
  const synopsis=el('section'),outline=el('ol',undefined,'story-beats');
  synopsis.append(el('h4','시놉시스 · 상황과 연출'),el('p','플레이 중에는 표시하지 않는 장면 설명입니다.','meta'),outline);
  const beats=el('ol',undefined,'story-beats');
  let act;
  for(const beat of row.script.beats){
   if(beat.kind!=='dialogue'){
    const head=beat.direction.split('\n',1)[0];
    if(beat.kind==='direction'&&/^제?\s*\d+막(?:[. :·]|$)/u.test(head)){
     act=el('ol',undefined,'story-beats');
     const card=el('li',undefined,'story-beat');
     card.append(el('h5',head),el('p',beat.direction.slice(head.length).trim(),'story-copy meta'),act);outline.append(card);
    }else{
     const note=el('li',undefined,'story-beat');
     note.append(el('strong',beat.kind==='cinematic'?'시네마틱 연출':'상황'),el('p',beat.direction,'story-copy'));
     if(assembly&&beat.kind==='cinematic')note.append(el('p',row.bindings.cinematics.some(v=>v.beatId===beat.id)?'리소스 연결됨':'리소스 미연결','meta'));
     (act??outline).append(note);
    }
    continue;
   }
   const card=el('li',undefined,'story-beat');
   card.append(el('strong',storyBeatKinds[beat.kind]+(beat.roleId?' · '+roleMap.get(beat.roleId):'')));
   const performance=el('details');performance.append(el('summary','연기 메모'),el('p',beat.direction,'story-copy meta'));
   card.append(el('p',beat.text,'story-copy'),performance);
   if(assembly)card.append(el('p',row.bindings.tts.some(v=>v.beatId===beat.id)?'음성 연결됨':'음성 미연결','meta'));
   beats.append(card);
  }
  content.replaceChildren(heading,revision,action,ai,el('h4','등장 역할'),roles,synopsis,el('h4','대사'),beats,el('h4','생성 요청'),el('p',row.intent,'story-copy meta'));
 }
 async function load(){
  try{
   const value=await request(q(storyPath));
   if(!Array.isArray(value?.stories)||value.stories.some(r=>!validStoryRecord(r)))throw Error('STORY_LIST_INVALID');
   if(value.variants!==undefined&&(!Array.isArray(value.variants)||value.variants.some(r=>!validStoryRecord(r)||!r.design)))throw Error('STORY_VARIANTS_INVALID');
   rows=value.stories;variants=value.variants??[];readError=false;
   if(!assembly){
    try{
     const docs=await request(q(storyPath,{view:'characters'}));
     characterDocs=[...(docs?.characters??[]),...(docs?.plans??[])].filter(x=>x.character&&validStoryRecord(x));
    }catch{characterDocs=[];}
   }
  }catch{readError=true;}
  if(signal.aborted)return;
  if(!assembly){
   try{
    const data=await request(q(storyPath,{view:'directions'}));
    if(!Array.isArray(data?.directions))throw Error('DIRECTION_LIST_INVALID');
    directions=data.directions;
   }catch{directions=[];}
  }
  if(signal.aborted)return;
  if(!rows.some(r=>r.storyId===current&&(!assembly||r.script))&&
     (assembly||!variants.some(r=>r.storyId===current&&r.design.kind==='dialogue')&&!directions.some(r=>r.officialRequestId===current)))
   current=rows.find(r=>!assembly||r.script)?.storyId??(!assembly?(variants.find(r=>r.design.kind==='dialogue')?.storyId??directions[0]?.officialRequestId):null)??null;
  show();
 }
 function dialog(title,requestType){
  if(signal.aborted||!submit)return null;
  closing?.();
  const dialog=el('dialog',undefined,'actor-frame-picker actor-editor story-editor'),form=el('form'),body=el('div'),status=el('p',undefined,'meta');
  dialog.setAttribute('aria-label',title);status.setAttribute('role','status');
  const send=btn(requestType===storyTypes[2]?'재생성 요청 보내기':requestType===storyTypes[1]?'수정 요청 보내기':'생성 요청 보내기','submit'),cancel=btn('닫기');
  let pending=false,closed=false,commandKey,commandBody,make;
  const returnFocus=doc.activeElement;
  const close=()=>{
   if(closed)return;closed=true;
   signal.removeEventListener('abort',close);
   if(dialog.open)dialog.close();dialog.remove();closing=null;
   if(!signal.aborted&&returnFocus?.isConnected)returnFocus.focus();
  };
  closing=close;
  signal.addEventListener('abort',close,{once:true});
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!pending)close();});cancel.addEventListener('click',close);
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(pending)return;
   const payload=make?.();if(!(requestType===cinematicSourceGenerateType?validCinematicSourceGenerate(payload):validStoryRequest(payload,requestType))){status.textContent='필수 값, 역할 연결 또는 요청 길이를 확인해 주세요.';return;}
   const fingerprint=JSON.stringify(payload);
   if(commandBody!==fingerprint){commandKey=browserRequestId();commandBody=fingerprint;}
   pending=true;send.disabled=cancel.disabled=true;status.textContent='요청을 보내고 있습니다.';
   try{
    const res=await submit({requestType,idempotencyKey:commandKey,payload});
    const value=await res.json().catch(()=>null);if(closed||signal.aborted)return;
    if(isQueuedRequest(res,value)){close();message.textContent='정식 요청을 접수했습니다. 게시가 끝난 뒤 목록을 갱신해 주세요.';return;}
    status.textContent=res.status===409?'다른 메타 수정이 게시되었습니다. 새로고침 후 다시 시도하세요.':'정식 요청을 접수하지 못했습니다.';
   }catch{if(!closed)status.textContent='요청 상태를 확인하지 못했습니다. 같은 내용으로 다시 시도할 수 있습니다.';}
   finally{pending=false;send.disabled=cancel.disabled=false;}
  });
  form.append(el('h3',title),body,status,send,cancel);dialog.append(form);doc.body.append(dialog);dialog.showModal();
  return {body,status,send,submitWith:fn=>{make=fn;}};
 }
 function create(){
  const d=dialog('스토리 생성 요청',storyTypes[0]);if(!d)return;
  const title=text('',100),intent=text('',4000,true);intent.rows=6;
  d.body.append(field('제목',title),field('메인 스토리 요청 사항',intent),
   el('p','세계관, 주요 사건, 주인공의 선택과 결말 방향을 적어 주세요. 세부 챕터와 대사는 나중에 따로 만듭니다.','meta'));
  const refs=referenceEditor(d);
  d.submitWith(()=>({schemaVersion:storySchemas[0],projectId,title:title.value.trim(),intent:intent.value.trim(),...refs()}));

  title.focus();
 }
 add.addEventListener('click',create,{signal});
 function revise(row){
  const d=dialog('스토리 재생성 요청',storyTypes[2]);if(!d)return;
  const instructions=text('',4000,true);instructions.rows=6;
  d.body.append(field('수정 요청 사항',instructions),el('p','현재 메인 스토리를 바탕으로 같은 원문의 리비전을 갱신합니다. 기존 챕터·대사 결과는 바뀌지 않습니다.','meta'));
  const draft=[],refs=referenceEditor(d,row.references??[],row.storyId);
  instructions.value='주요 사건과 인물의 선택을 간결한 메인 스토리로 다시 구성해 주세요.';
  d.submitWith(()=>({schemaVersion:storySchemas[2],projectId,storyId:row.storyId,
   expectedRevision:row.revision,expectedOfficialRequestId:row.officialRequestId,instructions:instructions.value.trim(),cast:draft,...refs()}));
  instructions.focus();
 }
 function referenceEditor(d,initial=[],...excluded){
  const addOnly=d.addOnly===true,limit=d.limit??16;
  const ordered=structuredClone(initial),box=el('section'),list=el('ol');
  const descriptions={story:'스토리',chapter:'챕터',dialogue:'대사','character-overview':'캐릭터 개요','character-plan':'캐릭터 기획'};
  const referenceKind=x=>x.character?'character-'+x.character.kind:x.design?.kind??'story';
  const pool=[...rows,...variants,...characterDocs].filter(x=>!excluded.includes(x.storyId));
  const selector=select([['','참조할 게시본 선택']]);
  const add=btn('참조 추가');
  if(!addOnly)box.append(el('h4','이전 스토리 참조 (선택)'),el('p','위에서 아래 순서로 이어집니다. 스토리 참조는 위에서 아래로 이어지고, 캐릭터 개요와 기획은 해당 인물의 설정으로 쓰입니다.','meta'),
   field('스토리·챕터·대사',selector),add);
  const character=select([['','캐릭터 선택'],...characterDocs.filter(x=>x.character.kind==='overview').map(x=>[x.storyId,x.title])]);
  const planChoices=el('div'),includeOverview=el('input'),addCharacter=btn('선택한 참조 추가');
  includeOverview.type='checkbox';includeOverview.checked=true;
  const available=()=>characterDocs.filter(x=>x.character.kind==='plan'&&x.character.base.id===character.value);
  const checked=new Set();
  if(characterDocs.length){
   box.append(el('h5','캐릭터 설계 참조'),field('캐릭터',character),field('개요도 참조',includeOverview),planChoices);
   if(!addOnly)box.append(addCharacter);
   character.addEventListener('change',()=>{checked.clear();includeOverview.checked=true;paintCharacter();});
   includeOverview.addEventListener('change',updateCharacterAction);
  }
  if(!addOnly)box.append(list);
  function paintCharacter(){
   const overviewAdded=ordered.some(x=>x.id===character.value);
   includeOverview.disabled=!character.value||overviewAdded;
   if(overviewAdded)includeOverview.checked=false;
   planChoices.replaceChildren(...available().map(row=>{
    const input=el('input');input.type='checkbox';input.checked=checked.has(row.storyId)||ordered.some(x=>x.id===row.storyId);
    input.disabled=ordered.some(x=>x.id===row.storyId);
    input.addEventListener('change',()=>{if(input.checked)checked.add(row.storyId);else checked.delete(row.storyId);updateCharacterAction();});
    return field(row.title+(row.character.base.revision!==characterDocs.find(x=>x.storyId===character.value)?.revision?' (이전 개요 기준)':''),input);
   }));
   updateCharacterAction();
  }
  function selectedCharacter(){
   const base=pool.find(x=>x.storyId===character.value);
   return base?[...(includeOverview.checked?[base]:[]),...available().filter(x=>checked.has(x.storyId))]
    .filter(x=>!ordered.some(r=>r.id===x.storyId)):[];
  }
  function updateCharacterAction(){
   const count=selectedCharacter().length;
   addCharacter.disabled=!count||ordered.length+count>limit;
   if(addOnly)d.send.disabled=addCharacter.disabled;
  }
  addCharacter.addEventListener('click',()=>{
   const selected=selectedCharacter();
   if(ordered.length+selected.length>limit)return;
   ordered.push(...selected.map(x=>({...pin(x),kind:referenceKind(x)})));
   checked.clear();paint();
  });
  function paint(){
   const selected=selector.value;
   selector.replaceChildren(option('참조할 게시본 선택',''),...pool.filter(x=>!x.character&&!ordered.some(r=>r.id===x.storyId))
    .map(x=>option(descriptions[referenceKind(x)]+' · '+x.title+' r'+x.revision,x.storyId)));
   selector.value=Array.from(selector.options).some(o=>o.value===selected)?selected:'';
   add.disabled=!selector.value||ordered.length>=16;
   paintCharacter();
   list.replaceChildren(...ordered.map((ref,i)=>{
    const current=pool.find(x=>x.storyId===ref.id),row=el('li');
    const up=btn('위로'),down=btn('아래로'),remove=btn('참조 제거');
    up.disabled=i===0;down.disabled=i===ordered.length-1;
    up.addEventListener('click',()=>{[ordered[i-1],ordered[i]]=[ordered[i],ordered[i-1]];paint();});
    down.addEventListener('click',()=>{[ordered[i+1],ordered[i]]=[ordered[i],ordered[i+1]];paint();});
    remove.addEventListener('click',()=>{ordered.splice(i,1);paint();});
    row.append(el('span',descriptions[ref.kind]+' · '+(current?.title??'게시본 없음')+' r'+ref.revision+
      (!current||!same(ref,pin(current))?' · 기준이 바뀜. 제거 후 다시 선택해 주세요.':'')),up,down,remove);return row;
   }));
  }
  selector.addEventListener('change',()=>{add.disabled=!selector.value||ordered.length>=16;});
  add.addEventListener('click',()=>{
   const chosen=pool.find(x=>x.storyId===selector.value);
   if(chosen&&ordered.length<16&&!ordered.some(r=>r.id===chosen.storyId)){
    ordered.push({...pin(chosen),kind:referenceKind(chosen)});paint();
   }
  });
  paint();d.body.append(box);
  return ()=>{
   const selected=addOnly?selectedCharacter():[];
   if(addOnly&&(!selected.length||ordered.length+selected.length>limit))return {};
   const references=[...ordered,...selected.map(x=>({...pin(x),kind:referenceKind(x)}))];
   return references.length?{references:structuredClone(references)}:{};
  };
 }
 function renderCopy(owner,row,{showDialogue=false}={}){
  if(row.references?.length){
   const all=[...rows,...variants,...characterDocs],list=el('ol');
   const labels={story:'스토리',chapter:'챕터',dialogue:'대사','character-overview':'캐릭터 개요','character-plan':'캐릭터 기획'};
   for(const ref of row.references){
    const source=all.find(x=>x.storyId===ref.id);
    list.append(el('li',labels[ref.kind]+' · '+(source?.title??'게시본 없음')+' r'+ref.revision+(!source||!same(ref,pin(source))?' · 이전 기준':'')));
   }
   owner.append(el('h4','참조 순서'),list);
  }
  if(typeof row.markdown==='string'){
   owner.append(conceptMarkdown(row.markdown));
   const original=el('details');original.append(el('summary','마크다운 원문'),el('pre',row.markdown,'story-copy'));
   owner.append(original);return;
  }
  if(!row.design&&!showDialogue){
   const sections=['# '+row.title];
   if(row.script.roles.length)sections.push('## 등장인물\n'+row.script.roles.map(role=>'- '+role.label+': '+role.description.replace(/\n+/gu,' ')).join('\n'));
   sections.push(...row.script.beats.filter(b=>b.kind!=='dialogue').map(b=>b.direction));
   const markdown=sections.join('\n\n');
   owner.append(conceptMarkdown(markdown));
   const original=el('details');original.append(el('summary','마크다운 원문'),el('pre',markdown,'story-copy'));
   owner.append(original);return;
  }
  if(row.script.roles.length){
   const roles=el('ul');
   for(const role of row.script.roles){
    const npc=row.cast?.find(c=>c.id===role.id)?.npcId;
    roles.append(el('li',role.label+' · '+role.description+(npc?' · NPC 기획: '+(npcNames.get(npc)??npc):'')));
   }
   owner.append(el('h4','등장인물'),roles);
  }
  const beats=el('ol',undefined,'story-beats');
  const labels=new Map(row.script.roles.map(r=>[r.id,r.label]));
  for(const b of row.script.beats){
   if(!showDialogue&&b.kind==='dialogue')continue;
   const line=el('li',undefined,'story-beat');
   if(b.kind==='dialogue')line.append(el('strong',labels.get(b.roleId)),el('p',b.text,'story-copy'),el('p',b.direction,'story-copy meta'));
   else line.append(el('p',b.direction,'story-copy'));
   beats.append(line);
  }
  owner.append(beats);
 }
 function derive(row,chapter=null){
  const label=chapter?'대사':'챕터';
  const d=dialog(label+' 버전 생성',storyTypes[3]);if(!d)return;
  const title=text('',100),intent=text('',4000,true);intent.rows=5;
  title.placeholder=chapter?'예: 명선 오프닝 · 고백 버전':'예: 프롤로그 · 여섯 방울';
  intent.placeholder=chapter?'예: 후반의 고백은 짧게, 침묵을 남겨 주세요.':'예: 마마의 첫 징후부터 손목의 무구를 물려받는 장면까지.';
  d.body.append(el('p','기준: '+row.title+' r'+row.revision+(chapter?' / '+chapter.title+' r'+chapter.revision:''),'meta'),
   field('버전 이름',title),field('생성 요청 사항',intent));
  const basis=chapter??row;
  const existing=(basis.script?.roles??[]).slice(0,16).map(role=>({...role,description:role.description.slice(0,300),
   npcId:basis.cast?.find(r=>r.id===role.id)?.npcId??null}));
  const cast=castEditor(d,existing);
  const inherited=new Map(characterRefs(row).map(ref=>[ref.id,ref]));
  for(const ref of characterRefs(chapter))inherited.set(ref.id,ref);
  const refs=referenceEditor(d,[...inherited.values()],row.storyId,chapter?.storyId);
  d.submitWith(()=>({schemaVersion:storySchemas[3],projectId,title:title.value.trim(),intent:intent.value.trim(),cast,...refs(),
   design:{kind:chapter?'dialogue':'chapter',story:pin(row),chapter:chapter?pin(chapter):null}}));
  title.focus();
 }
 function storyboard(chapter){
  const d=dialog('연출 이미지 생성',cinematicSourceGenerateType);if(!d)return;
  const title=text('',120),brief=text('',1000,true);
  const shot=select([['','핵심 장면 선택'],...chapter.script.beats.map((b,i)=>[b.id,(i+1)+'. '+b.direction.split('\n')[0].slice(0,95)])]);
  shot.required=true;
  d.body.append(el('p','기준: '+chapter.title+' r'+chapter.revision+' · 캐스팅 전 연출 보드입니다. NPC 초상은 참조하지 않습니다.','meta'),
   field('이미지 이름',title),field('핵심 장면',shot),field('촬영·연출 요청 사항',brief));
  brief.placeholder='예: 뒤에서 본 두 사람의 거리와 문턱을 강조. 왼쪽은 비워 두기.';
  d.submitWith(()=>({schemaVersion:cinematicSourceGenerateSchema,projectId,title:title.value.trim(),prompt:brief.value.trim(),
   references:{backgroundSha256:null,characters:[],story:{storyId:chapter.storyId,revision:chapter.revision,beatIds:[shot.value]}}}));
  title.focus();
 }
 function characterView(panel,row,life){
  const refs=characterRefs(row),otherCount=(row.references?.length??0)-refs.length,limit=16-otherCount;
  const published=new Map(characterDocs.map(x=>[x.storyId,x]));
  const entries=refs.map(ref=>({...ref,title:published.get(ref.id)?.title??'게시본을 찾을 수 없음',
   type:ref.kind==='character-plan'?'기획':'개요'}));
  panel.append(el('p','선택한 캐릭터 설계는 스토리 전체의 생성 참고 자료입니다. 역할과 일대일로 연결하지 않습니다.','meta'));
  const {viewer,tools,rows:items}=mountCatalogMediaSplit(panel,{title:'캐릭터 참조',kind:'story-characters'});
  const create=submit?()=>{
   const add=btn('+');
   add.disabled=!characterDocs.length||refs.length>=limit;
   if(add.disabled)add.title=refs.length>=limit?'전체 스토리 참조는 최대 16개입니다.':'선택할 캐릭터 설계 게시본이 없습니다.';
   add.addEventListener('click',()=>{
    const d=dialog('캐릭터 참조 추가',storyTypes[1]);if(!d)return;
    d.send.textContent='추가 요청 보내기';
    const choose=referenceEditor({...d,addOnly:true,limit},refs,row.storyId);
    d.submitWith(()=>{
     const {references}=choose();if(!references)return null;
     return storyCharacterRefsPayload(row,references);
    });
   },{signal:life});
   return add;
  }:undefined;
  const roster=mountCatalogRosterLayout({items,tools,signal:life,create,createLabel:'캐릭터 참조 추가',
   hideUnavailableEdit:true,searchLabel:'캐릭터 참조 검색',searchKey:'ngs:story-characters:'+row.storyId,refresh:load,onChange:drawRefs});
  function drawRefs(){
   const matches=searchCatalogRoster(entries,roster.query,['title','type']);
   const subset=roster.page(matches,variantPick);
   roster.replace(subset.length?subset.map(ref=>{
    const entry=roster.row({id:ref.id,title:ref.title,subtitle:ref.type+' · 참조 r'+ref.revision,
     href:address(row.storyId,'characters','',ref.id),current:ref.id===variantPick});
    linkTo(entry.link,()=>pick(row.storyId,'characters','',ref.id),life);
    return entry.entry;
   }):[el('li',roster.query.trim()?'검색 결과가 없습니다.':'연결된 캐릭터 설계가 없습니다.','meta')]);
  }
  drawRefs();
  const selected=entries.find(ref=>ref.id===variantPick);
  if(!selected){viewer.append(el('p','목록에서 캐릭터 참조를 선택해 주세요.','meta'));return;}
  const found=published.get(selected.id),latest=found&&{...pin(found),kind:selected.kind};
  viewer.append(el('h4',selected.title),el('p',selected.type+' · 참조 r'+selected.revision+
   (!found?' · 현재 게시본 없음':!same(selected,latest)?' · 최신 게시본 r'+found.revision:''),'meta'));
  if(found){
   const characterId=found.character.base?.id??found.storyId;
   const url=new URL(navigate({catalogArea:'character-design',item:characterId,
    characterTab:found.character.kind==='plan'?'plan':undefined,
    characterPlan:found.character.kind==='plan'?found.storyId:undefined}),doc.baseURI);
   const source=el('a','캐릭터 설계 열기','prop-control');source.href=url.href;viewer.append(source);
  }
  if(!submit)return;
  const edit=btn('참조 편집');
  edit.addEventListener('click',()=>{
   edit.hidden=true;
   const form=el('form'),controls=el('div'),notice=el('p',undefined,'meta');
   notice.setAttribute('role','status');
   const draft=structuredClone(refs);
   const save=btn('수정 요청 보내기','submit'),cancel=btn('취소');
   const refresh=btn('최신 게시본으로 갱신'),up=btn('위로'),down=btn('아래로'),remove=btn('참조 연결 해제');
   let pending=false,admitted=false,lastBody=null,key;
   const index=()=>draft.findIndex(x=>x.id===selected.id);
   function redraw(){
    const i=index(),row=draft[i];
    notice.textContent=row?'참조 r'+row.revision+' · 목록 순서 '+(i+1)+'/'+draft.length:'저장하면 이 스토리에서만 참조가 해제됩니다.';
    const locked=pending||admitted;
    refresh.disabled=locked||!row||!latest||same(row,latest);
    up.disabled=locked||i<=0;down.disabled=locked||i<0||i===draft.length-1;remove.disabled=locked||i<0;
    save.disabled=locked||JSON.stringify(draft)===JSON.stringify(refs);cancel.disabled=pending;
   }
   const move=delta=>{const i=index(),to=i+delta;if(i<0||!draft[to])return;
    [draft[i],draft[to]]=[draft[to],draft[i]];redraw();};
   up.addEventListener('click',()=>move(-1),{signal:life});down.addEventListener('click',()=>move(1),{signal:life});
   refresh.addEventListener('click',()=>{const i=index();if(i>=0&&latest){draft[i]=latest;redraw();}},{signal:life});
   remove.addEventListener('click',()=>{const i=index();if(i>=0){draft.splice(i,1);redraw();}},{signal:life});
   cancel.addEventListener('click',()=>{form.remove();edit.hidden=false;edit.focus();},{signal:life});
   form.addEventListener('submit',async event=>{
    event.preventDefault();if(save.disabled)return;
    const payload=storyCharacterRefsPayload(row,draft);
    if(!validStoryRequest(payload,storyTypes[1])){notice.textContent='참조를 확인해 주세요.';return;}
    const fingerprint=JSON.stringify(payload);
    if(lastBody!==fingerprint){lastBody=fingerprint;key=browserRequestId();}
    pending=true;redraw();notice.textContent='요청을 보내고 있습니다.';
    try{
     const response=await submit({requestType:storyTypes[1],idempotencyKey:key,payload});
     const value=await response.json().catch(()=>null);
     if(life.aborted)return;
     admitted=isQueuedRequest(response,value);
     pending=false;redraw();
     if(admitted){
      message.textContent='정식 요청을 접수했습니다. 게시가 끝난 뒤 목록을 갱신해 주세요.';
      notice.textContent='접수됨 · 게시 반영 대기';cancel.disabled=true;
     }else notice.textContent=response.status===409?'다른 메타 수정이 게시되었습니다. 새로고침 후 다시 시도하세요.':'정식 요청을 접수하지 못했습니다.';
    }catch{if(!life.aborted){pending=false;redraw();notice.textContent='요청 상태를 확인하지 못했습니다. 같은 내용으로 다시 시도할 수 있습니다.';}}
   },{signal:life});
   controls.append(refresh,up,down,remove);form.append(controls,notice,save,cancel);viewer.append(form);redraw();cancel.focus();
  },{signal:life});
  viewer.append(edit);
 }
 function designView(row,life){
  const chapters=variants.filter(x=>x.design.kind==='chapter'&&x.design.story.id===row.storyId);
  const chapter=chapters.find(x=>x.storyId===chapterPick)??null;
  const headingAction=submit&&page==='story'?createCatalogRegenerateButton(doc,'스토리 재생성',()=>revise(row),life):null;
  const panel=mountCatalogDetailTabs(content,{headingAction,title:row.title,pages,active:page,
    href:key=>address(row.storyId,key,key==='story'?'':chapterPick),idPrefix:'story-design',label:'스토리 설계 상세',signal:life});
  for(const link of content.querySelectorAll('[role=tab]')){
   const key=pages.find(([id])=>link.id.endsWith('-'+id))?.[0];
   if(key)linkTo(link,()=>{pick(row.storyId,key,key==='story'?'':chapterPick);content.querySelector('[aria-selected=true]')?.focus();},life);
  }
  if(page==='story'){
   panel.append(el('p','메인 스토리 원문 · 리비전 '+row.revision,'meta'));
   renderCopy(panel,row);panel.append(el('h4','생성 요청'),el('p',row.intent,'story-copy meta'));return;
  }
  if(page==='characters'){characterView(panel,row,life);return;}
  if(page!=='chapter'){
   const names=chapters.map(x=>[x.storyId,x.title+' · r'+x.revision]);
   const chooser=select([['','챕터 선택'],...names],chapter?.storyId??'');
   chooser.addEventListener('change',()=>pick(row.storyId,page,chooser.value),{signal:life});
   panel.append(field('참조 챕터 버전',chooser));
   if(!chapter)panel.append(el('p','새 '+(page==='dialogue'?'대사':'연출 이미지')+'를 생성할 때만 챕터를 선택해 주세요.','meta'));
  }
  const label={chapter:'챕터',dialogue:'대사',direction:'연출 이미지'}[page];
  const {viewer,tools,rows:items}=mountCatalogMediaSplit(panel,{title:label+' 목록',kind:'story-'+page});
  const create=submit&&(page==='chapter'||chapter)?()=>{
   const b=btn('+');b.addEventListener('click',()=>page==='direction'?storyboard(chapter):derive(row,page==='dialogue'?chapter:null),{signal:life});return b;
  }:undefined;
  let choices=page==='chapter'?chapters:page==='dialogue'?variants.filter(x=>x.design.kind==='dialogue'&&x.design.story.id===row.storyId):
   directions.filter(x=>x.storyOwnerId===row.storyId).map(x=>({...x,id:x.officialRequestId}));
  const nested=mountCatalogRosterLayout({items,tools,signal:life,create,createLabel:label+' 버전 생성',
   searchLabel:label+' 검색',searchKey:'ngs:story-design:'+row.storyId+':'+page+':'+(chapter?.storyId??''),refresh:load,onChange:drawChoices,deleteItem:page!=='direction'&&deleteStory?({id,expected})=>deleteStory({storyId:id,...expected}):undefined,confirmDelete:true});
  function drawChoices(){
   const selectedId=page==='chapter'?chapterPick:variantPick;
   const selected=choices.find(x=>x.id===selectedId||x.storyId===selectedId);
   const matches=searchCatalogRoster(choices.map(x=>({...x,id:x.storyId??x.id})),nested.query,['title','intent']);
   const subset=nested.page(matches,selectedId);
   nested.replace(subset.length?subset.map(x=>{
    const nextChapter=page==='chapter'?x.id:chapterPick,nextVariant=page==='chapter'?'':x.id;
    const link=nested.row({id:x.id,title:x.title,expected:x.revision?pin(x):undefined,subtitle:x.revision?'리비전 '+x.revision:undefined,
     href:address(row.storyId,page,nextChapter,nextVariant),current:x.id===selectedId});
    linkTo(link.link,()=>pick(row.storyId,page,nextChapter,nextVariant),life);
    return link.entry;
   }):[el('li',nested.query.trim()?'검색 결과가 없습니다.':'게시된 '+label+'가 없습니다.','meta')]);
   viewer.replaceChildren();
   if(!selected){viewer.append(el('p','목록에서 '+label+'를 선택해 주세요.','meta'));return;}
   viewer.append(el('h4',selected.title));
   if(page==='direction'){
    const img=el('img');img.alt=selected.title;img.src=q(storyPath,{view:'directions',direction:selected.id});img.style.maxWidth='100%';
    viewer.append(img);return;
   }
   const base=selected.design.story;
   viewer.append(el('p',(page==='dialogue'?'생성 당시 참조: ':'기준 ' )+'스토리 r'+base.revision+(selected.design.chapter?' · 챕터 r'+selected.design.chapter.revision:'')+
    (page!=='dialogue'&&!same(base,pin(row))?' · 이전 스토리 기준':''),'meta'));
   renderCopy(viewer,selected,{showDialogue:page==='dialogue'});
  }
  drawChoices();

 }
 function castEditor(d,initial,npcRequired=false){
  const values=structuredClone(initial),section=el('section'),notes=el('p',undefined,'meta');
  let choices=[];
  d.body.append(el('h4','등장인물과 NPC 기획'),el('p','NPC를 연결하면 인물개요와 말투를 참고합니다. 이 선택은 Actor나 음원을 연결하지 않습니다.','meta'),notes,section);
  function paint(){
   const addRole=btn('등장인물 추가');addRole.disabled=values.length>=16;
   addRole.addEventListener('click',()=>{let n=1;while(values.some(r=>r.id==='role-'+n))n++;values.push({id:'role-'+n,label:'',description:'',npcId:null});paint();});
   section.replaceChildren(...values.map((r,i)=>{
    const block=el('div',undefined,'story-beat'),name=text(r.label,100),description=text(r.description,300,true),remove=btn('등장인물 제거');
    name.placeholder='예: 주인공, 마을 아이';description.placeholder='예: 소리를 먼저 듣고 서진을 말리는 역할';
    name.addEventListener('input',()=>{r.label=name.value.trim();});
    description.addEventListener('input',()=>{r.description=description.value.trim();});
    const options=[['',npcRequired?'참조 NPC 선택':'NPC 연결 안 함'],...choices];
    if(r.npcId&&!options.some(([id])=>id===r.npcId))options.push([r.npcId,'기존 연결 · '+r.npcId]);
    const npc=select(options,r.npcId??'');npc.required=npcRequired;
    npc.addEventListener('change',()=>{r.npcId=npc.value||null;});
    remove.addEventListener('click',()=>{values.splice(i,1);paint();});
    block.append(field('역할 이름',name),field('장면에서의 역할',description),field('참조 NPC 기획',npc),remove);
    return block;
   }),addRole);
  }
  if(npcRequired&&!values.length)values.push({id:'role-1',label:'',description:'',npcId:null});
  paint();notes.textContent='NPC 목록을 읽고 있습니다.';
  const current=()=>section.isConnected&&!signal.aborted;
  // Update select options only, so typing and focus are not interrupted by loading.
  Promise.resolve().then(()=>request(q('/api/npc-workspace'))).then(value=>{
   if(!Array.isArray(value?.npcs))throw Error('NPC_LIST_INVALID');
   choices=value.npcs.filter(v=>storyNpcId(v.id)).map(v=>[v.id,v.name||v.id]);
   for(const [id,name] of choices)npcNames.set(id,name);
   if(!current())return;
   notes.textContent=choices.length?'':'선택할 NPC가 아직 없어요. 연결 없이 진행할 수 있습니다.';
   [...section.querySelectorAll('select')].forEach((control,i)=>{
    const chosen=values[i]?.npcId??'';
    control.replaceChildren(option(npcRequired?'참조 NPC 선택':'NPC 연결 안 함',''),...choices.map(([id,label])=>option(label,id)));
    if(chosen&&!choices.some(([id])=>id===chosen))control.append(option('기존 연결 · '+chosen,chosen));
    control.value=chosen;
   });
  }).catch(()=>{if(current())notes.textContent='NPC 목록을 읽지 못했어요. 연결 없이 진행할 수 있습니다.';});
  return values;
 }
 function edit(row){
  const d=dialog('대본 메타 수정',storyTypes[1]);if(!d)return;
  const draft=structuredClone(row.script),roles=el('section'),beats=el('section');
  d.body.append(roles,beats);
  const remap=()=>({
   actors:row.bindings.actors.filter(v=>draft.roles.some(r=>r.id===v.roleId)),
   cinematics:row.bindings.cinematics.filter(v=>draft.beats.some(b=>b.id===v.beatId&&b.kind==='cinematic')),
   tts:row.bindings.tts.filter(v=>{
    const before=row.script.beats.find(b=>b.id===v.beatId),next=draft.beats.find(b=>b.id===v.beatId);
    return next?.kind==='dialogue'&&next.roleId===before?.roleId&&next.text===before.text&&next.direction===before.direction;
   }),
  });
  d.submitWith(()=>storyUpdatePayload(row,draft,remap()));
  const addId=(prefix,list)=>{let id=1;while(list.some(r=>r.id===prefix+id))id++;return prefix+id;};
  const track=(input,obj,key)=>input.addEventListener('input',()=>{obj[key]=input.value.trim();});
  function paint(){
   const addRole=btn('역할 추가'),addBeat=btn('진행 항목 추가');
   addRole.disabled=draft.roles.length>=32;addBeat.disabled=draft.beats.length>=128;
   addRole.addEventListener('click',()=>{const id=addId('role-',draft.roles);draft.roles.push({id,label:'',description:''});paint();});
   addBeat.addEventListener('click',()=>{const id=addId('beat-',draft.beats);draft.beats.push({id,kind:'direction',roleId:null,text:'',direction:''});paint();});
   roles.replaceChildren(el('h4','등장 역할'),...draft.roles.map((r,i)=>{
    const block=el('div',undefined,'story-beat'),name=text(r.label,100),desc=text(r.description,1000,true),remove=btn('역할 제거');
    track(name,r,'label');track(desc,r,'description');name.addEventListener('change',paint);
    remove.disabled=draft.beats.some(b=>b.roleId===r.id);remove.addEventListener('click',()=>{draft.roles.splice(i,1);paint();});
    block.append(field('역할 이름',name),field('역할 설명',desc),remove);return block;
   }),addRole);
   beats.replaceChildren(el('h4','장면 진행'),el('p','항목을 제거하거나 유형을 바꾸면 연결이 해제됩니다. 대사·감정 지시·화자를 바꾸면 해당 음원 연결만 이번 저장에서 해제되며 음원 파일은 남습니다.','meta'),...draft.beats.map((b,i)=>{
    const block=el('div',undefined,'story-beat'),kind=select(Object.entries(storyBeatKinds),b.kind),dir=text(b.direction,1000,true);
    kind.addEventListener('change',()=>{b.kind=kind.value;if(b.kind!=='dialogue'){b.text='';b.roleId=null;}else b.roleId=draft.roles[0]?.id??null;paint();});
    track(dir,b,'direction');
    block.append(el('strong',String(i+1)),field('유형',kind));
    if(b.kind==='dialogue'){
     const role=select([['','역할 선택'],...draft.roles.map(r=>[r.id,r.label||r.id])],b.roleId??''),line=text(b.text,4000,true);
     role.addEventListener('change',()=>{b.roleId=role.value||null;});track(line,b,'text');
     block.append(field('화자',role),field('실제 대사',line));
    }
    block.append(field(b.kind==='dialogue'?'감정·상황 (낭독되지 않음)':'연출·지문',dir));
    const up=btn('위로'),down=btn('아래로'),remove=btn('항목 제거');
    up.disabled=i===0;down.disabled=i===draft.beats.length-1;remove.disabled=draft.beats.length<=1;
    const shift=delta=>{const j=i+delta;[draft.beats[i],draft.beats[j]]=[draft.beats[j],draft.beats[i]];paint();};
    up.addEventListener('click',()=>shift(-1));down.addEventListener('click',()=>shift(1));
    remove.addEventListener('click',()=>{draft.beats.splice(i,1);paint();});
    block.append(up,down,remove);return block;
   }),addBeat);
  }
  paint();
 }
 async function bind(row){
  const d=dialog('스토리 연결 수정',storyTypes[1]);if(!d)return;
  d.status.textContent='연결할 리소스를 읽고 있습니다.';d.send.disabled=true;
  const p=await Promise.allSettled([request(q(actorPath)),request(q('/api/cinematic-workspace',{grouped:'2'})),readAudioCatalogRows({kind:'tts',request,signal})]);
  if(signal.aborted||!d.body.isConnected)return;
  const [a,c,t]=p.map(x=>x.status==='fulfilled'?x.value:null);
  const actors=(Array.isArray(a?.actors)?a.actors:[]).filter(validActorRecord).map(r=>[r.actorId,r.settings.name]);
  const cinemas=new Map();
  for(const scene of Array.isArray(c?.scenes)?c.scenes:[]){
   for(const id of [...(scene.sequences??[]),...(scene.clips??[])]){
    if(storyAssetId(id))cinemas.set(id,scene.animationTitles?.[id]??((scene.title||'영상')+' · '+id.slice(-8)));
   }
  }
  const tts=(Array.isArray(t)?t:[]).filter(v=>v.ttsKind==='dialogue'&&v.story?.id===row.storyId&&storyAssetId(v.id));
  const speechPins=new Map(await Promise.all(row.script.beats.filter(b=>b.kind==='dialogue').map(async b=>[b.id,await sha256Hex(new TextEncoder().encode(b.text))])));
  if(signal.aborted||!d.body.isConnected)return;
  d.status.textContent=p.some(x=>x.status==='rejected')?'일부 목록을 읽지 못했습니다. 기존 연결을 확인하고 저장해 주세요.':'';
  const changes=emptyStoryBindings();
  const control=(section,label,options,chosen,write)=>{
   const list=[['','연결 안 함'],...options];
   if(chosen&&!list.some(([id])=>id===chosen))list.push([chosen,'기존 연결 (현재 목록에 없음)']);
   const n=select(list,chosen);section.append(field(label,n));write(n.value);n.addEventListener('change',()=>write(n.value));
  };
  const replace=(key,field,id,value)=>{changes[key]=changes[key].filter(r=>r[field]!==id);if(value)changes[key].push({[field]:id,...value});};
  const headings=label=>{const n=el('section',undefined,'story-beat');n.append(el('h4',label));d.body.append(n);return n;};
  const roleSection=headings('등장 역할 → Actor'),cinemaSection=headings('시네마틱 연출 → 영상'),ttsSection=headings('대사 → TTS');
  const selectedTts=new Map(row.bindings.tts.map(v=>[v.beatId,v.voiceId+'#'+v.sha256]));
  let initial=true;
  function paintTts(){
   ttsSection.replaceChildren(el('h4','대사 → TTS'),
    el('p','현재 Actor·대사·감정 지시가 모두 일치하는 음원만 표시합니다. Actor를 바꾸면 해당 대사의 기존 연결은 이번 저장에서 해제되며 음원 파일은 남습니다.','meta'));
   for(const beat of row.script.beats.filter(b=>b.kind==='dialogue')){
    const actorId=changes.actors.find(r=>r.roleId===beat.roleId)?.actorId;
    const previousActorId=row.bindings.actors.find(r=>r.roleId===beat.roleId)?.actorId;
    const role=row.script.roles.find(r=>r.id===beat.roleId);
    const matches=tts.filter(v=>actorId&&v.actorId===actorId&&v.lineId===beat.id&&
      v.lineTextSha256===speechPins.get(beat.id)&&v.direction===beat.direction)
     .map(v=>[v.id+'#'+v.sha256,v.title]);
    const chosen=selectedTts.get(beat.id)??'';
    const canPreserve=actorId&&actorId===previousActorId&&!tts.some(v=>v.id+'#'+v.sha256===chosen);
    const pick=matches.some(([id])=>id===chosen)||canPreserve?chosen:'';
    control(ttsSection,(role?.label??'')+': '+beat.text,matches,pick,v=>{
     selectedTts.set(beat.id,v);
     const [voiceId,sha256]=v.split('#');replace('tts','beatId',beat.id,v?{voiceId,sha256}:null);
    });
   }
  }
  for(const role of row.script.roles)control(roleSection,role.label,actors,row.bindings.actors.find(r=>r.roleId===role.id)?.actorId??'',v=>{
   replace('actors','roleId',role.id,v?{actorId:v}:null);
   if(!initial)paintTts();
  });
  for(const beat of row.script.beats.filter(b=>b.kind==='cinematic')){
   control(cinemaSection,beat.direction,[...cinemas],row.bindings.cinematics.find(r=>r.beatId===beat.id)?.cinematicId??'',v=>replace('cinematics','beatId',beat.id,v?{cinematicId:v}:null));
  }
  initial=false;paintTts();
  d.submitWith(()=>storyUpdatePayload(row,row.script,changes));d.send.disabled=false;
 }
 await load();
}
