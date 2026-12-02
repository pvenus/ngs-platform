import {storyTypes,storySchemas,storyPath,storyBeatKinds,emptyStoryBindings,storyAssetId,validStoryRecord,validStoryRequest} from './story-contract.mjs';
import {actorPath,validActorRecord} from './actor-contract.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {readAudioCatalogRows} from './local-audio-workspace.mjs';

export function storyUpdatePayload(row,script,bindings){
 return {schemaVersion:storySchemas[1],projectId:row.projectId,storyId:row.storyId,
  expectedRevision:row.revision,expectedOfficialRequestId:row.officialRequestId,script,bindings};
}

export async function mountStoryWorkspace({items,detail,tools,projectId,request,submit,navigate,item,signal,assembly=false}){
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
 let rows=[],current=item??null,closing,readError=false;
 const add=btn('+');
 const layout=mountCatalogRosterLayout({items,tools,signal,create:submit&&!assembly?()=>add:undefined,
  createLabel:'스토리 생성 요청',searchLabel:'스토리 검색',searchId:'story-search',searchKey:'ngs:story-search:'+projectId+':'+assembly,
  onChange:draw,refresh:load});
 function draw(){
  const sliced=layout.page(searchCatalogRoster(rows.map(r=>({...r,id:r.storyId})),layout.query,['title']),current);
  layout.replace(sliced.length?sliced.map(r=>{
   const row=layout.row({title:r.title,subtitle:'리비전 '+r.revision,href:navigate({item:r.id}),current:r.id===current});
   row.link.addEventListener('click',event=>{
    if(event.button||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
    event.preventDefault();current=r.id;globalThis.history?.replaceState(null,'',navigate({item:r.id}));show();
   },{signal});
   return row.entry;
  }):[el('li',readError?'스토리 목록을 읽지 못했습니다.':'게시된 스토리가 없습니다.','meta')]);
 }
 function show(){
  const row=rows.find(r=>r.storyId===current);
  draw();
  if(!row){content.replaceChildren(el('h3',assembly?'스토리 조립':'스토리 설계'),el('p',assembly?'스토리 설계에서 게시된 대본을 선택해 연결하세요.':'새 대본을 요청하면 등장 역할, 대사, 지문, 시네마틱 연출을 작성합니다.','meta'));return;}
  const heading=el('h3',row.title),revision=el('p','리비전 '+row.revision,'meta');
  const action=btn(assembly?'연결 수정':'대본 메타 수정');action.hidden=!submit;
  action.addEventListener('click',()=>assembly?void bind(row):edit(row),{signal});
  const roleMap=new Map(row.script.roles.map(r=>[r.id,r.label]));
  const roles=el('ul');
  for(const r of row.script.roles)roles.append(el('li',r.label+' · '+r.description+(assembly?' ('+(row.bindings.actors.some(v=>v.roleId===r.id)?'Actor 연결됨':'미연결')+')':'')));
  const beats=el('ol',undefined,'story-beats');
  for(const beat of row.script.beats){
   const card=el('li',undefined,'story-beat');
   card.append(el('strong',storyBeatKinds[beat.kind]+(beat.roleId?' · '+roleMap.get(beat.roleId):'')));
   if(beat.kind==='dialogue')card.append(el('p',beat.text,'story-copy'));
   card.append(el('p',(beat.kind==='dialogue'?'감정·상황: ':'')+beat.direction,'story-copy meta'));
   if(assembly&&beat.kind!=='direction')card.append(el('p',
    (beat.kind==='dialogue'?row.bindings.tts:row.bindings.cinematics).some(v=>v.beatId===beat.id)?'리소스 연결됨':'리소스 미연결','meta'));
   beats.append(card);
  }
  content.replaceChildren(heading,revision,action,el('h4','등장 역할'),roles,el('h4','장면 진행'),beats,el('h4','생성 요청'),el('p',row.intent,'story-copy meta'));
 }
 async function load(){
  try{
   const value=await request(q(storyPath));
   if(!Array.isArray(value?.stories)||value.stories.some(r=>!validStoryRecord(r)))throw Error('STORY_LIST_INVALID');
   rows=value.stories;readError=false;
  }catch{readError=true;}
  if(signal.aborted)return;
  if(!rows.some(r=>r.storyId===current))current=rows[0]?.storyId??null;
  show();
 }
 function dialog(title,requestType){
  if(signal.aborted||!submit)return null;
  closing?.();
  const dialog=el('dialog',undefined,'actor-frame-picker actor-editor story-editor'),form=el('form'),body=el('div'),status=el('p',undefined,'meta');
  dialog.setAttribute('aria-label',title);status.setAttribute('role','status');
  const send=btn(requestType===storyTypes[0]?'생성 요청 보내기':'수정 요청 보내기','submit'),cancel=btn('닫기');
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
   const payload=make?.();if(!validStoryRequest(payload,requestType)){status.textContent='필수 값, 역할 연결 또는 요청 길이를 확인해 주세요.';return;}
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
  d.body.append(field('제목',title),field('스토리 브리프',intent),
   el('p','NPC나 Actor를 정하지 않아도 요청할 수 있어요. 실제 대사와 읽는 감정·상황을 따로 작성합니다.','meta'));
  d.submitWith(()=>({schemaVersion:storySchemas[0],projectId,title:title.value.trim(),intent:intent.value.trim()}));
  title.focus();
 }
 add.addEventListener('click',create,{signal});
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
