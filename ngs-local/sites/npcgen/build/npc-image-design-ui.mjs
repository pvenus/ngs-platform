import {npcImageDesignType,npcImageDesignSchema,validNpcImageDesign,validNpcDesignPin,npcDesignPortraitId,npcDesignHash,validNpcPropReference,npcOriginalIdentityFields,npcOriginalNotesLimit,composeNpcOriginalIntent,npcPortraitNameLimit,validNpcPortraitName} from './npc-image-design-contract.mjs';
import {propSlug,propWorkspacePath} from './prop-workspace-contract.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';
import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';

const node=(tag,text,css)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(css)el.className=css;return el;};
const labels={original:'NPC 원형 생성',variant:'변형 이미지 생성',portrait:'포트레이트 생성'};
const copy={
 original:'캐릭터의 필수 설정을 입력해 주세요. 화풍은 마스터 컨셉을 따르고, 추가 요청은 포즈·표정·상황·구도에만 써요.',
 variant:'변형 이미지 하나를 고르면 그 이미지를 기준으로 새 변형을 만들어요. 기존 이미지는 바꾸지 않아요.',
 portrait:'생성되는 포트레이트는 후보로 저장돼요. 대표는 비교 뒤 직접 지정해 주세요.',
};
const pin=row=>({id:row.id,sha256:row.sha256});
const validRows=rows=>(rows??[]).filter(x=>x&&validNpcDesignPin(pin(x)));
export function npcPortraitSourceRows(data){
 const rows=[];
 for(const asset of data.portraits??[]){
  if(asset.referenceType!=='portrait'||asset.direction&&asset.direction!=='center')continue;
  try{
   const url=new URL(asset.url,document.baseURI);
   const row={id:asset.id,sha256:url.searchParams.get('sha256'),name:asset.label??asset.id};
   if(url.origin===new URL(document.baseURI).origin&&url.pathname==='/api/npc-workspace'&&
      url.searchParams.get('npcId')===data.npc.id&&url.searchParams.get('media')===row.id&&
      npcDesignPortraitId(row.id)&&validNpcDesignPin(pin(row),'portrait')&&!rows.some(x=>x.id===row.id))rows.push(row);
  }catch{/* Noncanonical UI rows cannot be requested. */}
 }
 return rows;
}
function attachPropReference(form,field,read,update,life){
 const group=node('fieldset'),parent=node('select'),variant=node('select'),preview=node('img'),status=node('p','','meta');
 group.append(node('legend','프랍 레퍼런스 (선택)'));
 parent.name='propReferenceFamily';variant.name='propReferenceVariant';
 preview.alt='선택한 프랍 변형 이미지';preview.hidden=true;preview.width=112;preview.height=112;preview.style.objectFit='contain';
 status.setAttribute('aria-live','polite');
 group.append(field('프랍 선택',parent),field('변형 이미지 선택',variant),preview,status);
 form.append(group);
 const matches=(row,id)=>row?.sourceProp&&(row.sourceProp.propId===id||row.familyProp?.propId===id);
 const usable=row=>propSlug(row?.propId)&&Number.isSafeInteger(row.revision)&&row.revision>0&&npcDesignHash(row.sha256);
 let rows=[],choices=[],sequence=0,selected=null;
 const reset=()=>{parent.replaceChildren(new Option('없음',''));variant.replaceChildren(new Option('변형 이미지 선택 안 함',''));};
 reset();
 function paint(){
  selected=null;preview.hidden=true;preview.removeAttribute('src');sequence++;
  choices=rows.filter(x=>matches(x,parent.value));
  variant.replaceChildren(new Option('변형 이미지 선택 안 함',''),...choices.map(x=>new Option(x.title??x.propId,x.propId)));
  status.textContent=parent.value&&!choices.length?'게시된 변형 이미지가 없어요.':'';
  update();
 }
 parent.addEventListener('change',paint,{signal:life});
 variant.addEventListener('change',async()=>{
  const version=++sequence,row=choices.find(x=>x.propId===variant.value);
  selected=null;preview.hidden=true;preview.removeAttribute('src');
  status.textContent=row?'선택한 이미지를 불러오는 중…':'';
  update();
  if(!row)return;
  try{
   const {prop}=await read({propId:row.propId,revision:String(row.revision),sha256:row.sha256},life);
   if(life.aborted||version!==sequence)return;
   const media=prop?.media?.detail;
   if(prop?.propId!==row.propId||prop.source?.revision!==row.revision||prop.source?.sha256!==row.sha256||
      !matches(prop,parent.value)||media?.mediaType!=='image/png'||typeof media.url!=='string')throw Error();
   const url=new URL(media.url,document.baseURI),params=url.searchParams;
   const candidate={propId:row.propId,revision:row.revision,sha256:row.sha256,imageSha256:params.get('asset')};
   if(url.origin!==new URL(document.baseURI).origin||url.pathname!==propWorkspacePath||
      params.get('projectId')!=='binari'||params.get('propId')!==row.propId||params.get('revision')!==String(row.revision)||
      params.get('sha256')!==row.sha256||!validNpcPropReference(candidate))throw Error();
   selected=candidate;preview.src=url.href;preview.hidden=false;status.textContent='';
  }catch{if(!life.aborted&&version===sequence)status.textContent='이미지를 확인하지 못했어요. 다시 선택하거나 참조 없이 진행해 주세요.';}
  finally{if(!life.aborted&&version===sequence)update();}
 },{signal:life});
 status.textContent='프랍 목록을 불러오는 중…';
 Promise.resolve().then(()=>read({},life)).then(catalog=>{
  if(life.aborted)return;
  if(!Array.isArray(catalog?.props))throw Error();
  rows=catalog.props.filter(usable);
  const parents=new Set(rows.filter(x=>x.sourceProp).flatMap(x=>[x.sourceProp.propId,x.familyProp?.propId]));
  parent.append(...rows.filter(x=>parents.has(x.propId)).map(x=>new Option((x.title??x.propId)+(x.sourceProp?' · 변형':''),x.propId)));
  status.textContent=parent.options.length>1?'':'선택 가능한 프랍 변형이 없어요.';
 }).catch(()=>{if(!life.aborted)status.textContent='프랍 목록을 불러오지 못했어요. 참조 없이 진행할 수 있어요.';});
 return {get selected(){return selected;},get unresolved(){return Boolean(variant.value)&&!selected;},
  lock(locked){parent.disabled=locked;variant.disabled=locked||!parent.value;}};
}
export function npcImageDesignButton({kind,owner,submit,intakes,signal,npcId,variants=[],portraits=[],preferred,readPropReference}){
 if(typeof submit!=='function')return null;
 const designRows=validRows(variants),portraitRows=kind==='portrait'?portraits.filter(x=>npcDesignPortraitId(x?.id)&&validNpcDesignPin(pin(x),'portrait')):[];
 const rows=[...designRows,...portraitRows],key=kind+':'+(npcId??'new');
 const trigger=node('button','+','npc-one-stop-trigger');trigger.type='button';
 trigger.setAttribute('aria-label',labels[kind]);trigger.setAttribute('aria-haspopup','dialog');trigger.title=labels[kind];
 if(kind!=='original'&&!rows.length)trigger.disabled=true;
 let modal,close=()=>{};
 trigger.addEventListener('click',()=>{
  if(modal)return;
  const intake=intakes.get(key)??createNpcOneStopIntake(submit,{requestType:npcImageDesignType});
  intakes.set(key,intake);
  const dialog=modal=node('dialog',undefined,'npc-one-stop-dialog');
  const form=node('form',undefined,'one-stop-intake'),title=node('h3',labels[kind]),hint=node('p',copy[kind],'meta');
  dialog.setAttribute('aria-label',title.textContent);
  const original=kind==='original',profile=new Map();
  const requirements=node('textarea');requirements.name='requestNotes';requirements.required=!original;
  requirements.maxLength=original?npcOriginalNotesLimit:2000;requirements.rows=original?3:7;
  requirements.placeholder=original?'예: 상체는 반측면, 낮은 시선과 담담한 표정':kind==='variant'?'예: 아이를 안고 서 있는 모습, 겉옷은 낡은 남색으로':'예: 몸은 반측면, 시선은 아래로. 걱정이 묻는 표정';
  const field=(text,input)=>{const label=node('label',text);label.append(input);return label;};
  const portraitName=kind==='portrait'?node('input'):null;
  if(portraitName){
   portraitName.type='text';portraitName.name='name';portraitName.required=true;portraitName.maxLength=npcPortraitNameLimit;
   portraitName.placeholder='예: 연주 · 걱정스러운 표정';
  }
  const source=node('select');source.required=true;source.append(new Option('참조 이미지 선택',''));
  for(const [label,group] of [['변형 이미지',designRows],['포트레이트',portraitRows]]){
   if(!group.length)continue;
   const section=node('optgroup');section.label=label;
   for(const row of group)section.append(new Option(row.name+(row.locked?' · 배경 제거 기준':''),row.id));
   source.append(section);
  }
  const suggested=typeof preferred==='function'?preferred():preferred;
  if(rows.some(row=>row.id===suggested))source.value=suggested;
  else if(rows.length===1)source.value=rows[0].id;
  const send=node('button','생성 요청','npc-one-stop-submit'),cancel=node('button','닫기'),status=node('p','','meta');
  send.type='submit';cancel.type='button';status.setAttribute('role','status');
  const referenceLife=new AbortController();
  let pending=false,propReference;
  const update=()=>{
   const locked=pending||intake.waitingConfirmation||intake.accepted;
   requirements.disabled=source.disabled=locked;
   if(portraitName)portraitName.disabled=locked;
   for(const input of profile.values())input.disabled=locked;
   propReference?.lock(locked);
   send.disabled=pending||intake.accepted||(!intake.waitingConfirmation&&Boolean(propReference?.unresolved));cancel.disabled=pending;
   send.textContent=intake.waitingConfirmation?'같은 접수 확인':'생성 요청';
  };
  close=()=>{
   if(modal!==dialog)return;modal=null;referenceLife.abort();dialog.close();dialog.remove();
   if(!intake.waitingConfirmation&&!pending)intakes.delete(key);
   if(trigger.isConnected)trigger.focus();
  };
  cancel.addEventListener('click',close);
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!pending)close();});
  form.append(hint);
  if(portraitName)form.append(field('포트레이트 이름',portraitName));
  if(original){
   const fields=node('div',undefined,'one-stop-basic npc-original-identity-fields');
   for(const {id,label,max,placeholder} of npcOriginalIdentityFields){
    const input=node('input');input.type='text';input.name=id;input.required=true;input.maxLength=max;input.placeholder=placeholder;
    profile.set(id,input);fields.append(field(label,input));
   }
   form.append(fields);
  }else form.append(field(kind==='variant'?'참조 변형 이미지':'참조 이미지',source));
  if(kind==='variant'&&typeof readPropReference==='function')propReference=attachPropReference(form,field,readPropReference,update,referenceLife.signal);
  form.append(field(original?'추가 요청 (선택)':'요청 사항',requirements),send,cancel,status);
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(pending||intake.accepted)return;
   const ref=rows.find(row=>row.id===source.value);
   let intent=requirements.value.trim();
   if(original&&!intake.waitingConfirmation){
    try{intent=composeNpcOriginalIntent(Object.fromEntries([...profile].map(([id,input])=>[id,input.value])),intent);}
    catch{status.textContent='캐릭터 필수 설정과 입력 길이를 확인해 주세요.';return;}
   }
   if(!intake.waitingConfirmation&&propReference?.unresolved)return;
   const name=portraitName?.value.trim();
   if(portraitName&&!intake.waitingConfirmation&&!validNpcPortraitName(name)){
    status.textContent='포트레이트 이름을 한 줄로 입력해 주세요.';portraitName.focus();return;
   }
   const payload={schemaVersion:npcImageDesignSchema,projectId:'binari',kind,intent,
    ...(portraitName?{name}:{}),
    ...(original?{}:{npcId,source:ref?pin(ref):null}),...(propReference?.selected?{propReference:propReference.selected}:{})};
   if(!intake.waitingConfirmation&&!validNpcImageDesign(payload)){
    status.textContent='요청 사항과 선택한 참조 이미지를 확인해 주세요.';return;
   }
   pending=true;update();
   try{
    const receipt=await intake.send(()=>payload);
    if(modal===dialog&&receipt)status.textContent='정식 생성 요청을 접수했어요. 게시가 끝나면 목록을 새로고침해 주세요.';
   }catch(error){
    if(modal===dialog)status.textContent=error.definitive?'생성 요청을 접수하지 못했어요. 참조와 요청 사항을 확인해 주세요.':'접수 응답을 확인하지 못했어요. 같은 접수를 다시 확인해 주세요.';
   }finally{pending=false;if(modal===dialog)update();else if(!intake.waitingConfirmation)intakes.delete(key);}
  });
  dialog.append(title,form);owner.append(dialog);dialog.showModal();update();
 },{signal});
 signal?.addEventListener('abort',()=>close(),{once:true});
 return {button:trigger,close:()=>close()};
}
export function npcRepresentativeSelectButton({owner,submit,intakes,signal,npcId,row}){
 if(typeof submit!=='function'||!validNpcDesignPin(pin(row),'representative'))return null;
 const button=node('button','대표로 지정','npc-portrait-actions');button.type='button';
 const status=node('span',undefined,'meta');status.setAttribute('role','status');
 const wrapper=node('div');wrapper.append(button,status);
 const key='representative:'+npcId+':'+row.id;
 button.addEventListener('click',()=>{
  if(button.disabled||owner.querySelector('dialog[data-npc-representative]'))return;
  const dialog=node('dialog',undefined,'npc-one-stop-dialog');
  dialog.dataset.npcRepresentative='true';
  const heading=node('h3','이 후보를 대표로 지정할까요?');
  const text=node('p',row.name+' 이미지가 이 NPC의 대표 참조로 연결됩니다.');
  const confirm=node('button','대표 지정 요청'),cancel=node('button','취소');
  confirm.type=cancel.type='button';dialog.append(heading,text,confirm,cancel);
  dialog.setAttribute('aria-label',heading.textContent);
  const close=()=>{dialog.close();dialog.remove();};
  cancel.addEventListener('click',close);
  dialog.addEventListener('close',()=>{dialog.remove();if(button.isConnected)button.focus();},{once:true});
  signal?.addEventListener('abort',close,{once:true});
  confirm.addEventListener('click',async()=>{
   if(confirm.disabled)return;confirm.disabled=true;cancel.disabled=true;
   const intake=intakes.get(key)??createNpcOneStopIntake(submit,{requestType:npcImageDesignType});intakes.set(key,intake);
   const payload={schemaVersion:npcImageDesignSchema,projectId:'binari',kind:'representative',
    intent:'대표 포트레이트 지정',npcId,source:pin(row)};
   try{await intake.send(()=>payload);button.disabled=true;status.textContent='대표 지정 요청을 접수했어요. 완료 후 목록을 새로고침해 주세요.';close();}
   catch(error){text.textContent=error.definitive?'지정 요청을 접수하지 못했어요.':'접수 응답을 확인하지 못했어요. 같은 요청을 다시 확인해 주세요.';confirm.disabled=false;cancel.disabled=false;}
  });
  owner.append(dialog);dialog.showModal();cancel.focus();
 },{signal});
 return wrapper;
}

function renderImage(host,row,{original=false}={}){
 if(!row){host.replaceChildren(node('p','게시된 이미지가 없습니다.','meta'));return ()=>{};}
 const figure=node('figure',undefined,'npc-portrait-card npc-design-image-preview');
 const image=node('img');image.alt=original?'NPC 원본 이미지':row.name;image.loading='lazy';image.decoding='async';
 const open=node('button',undefined,'npc-media-enlarge-trigger');open.type='button';
 open.setAttribute('aria-label',original?'원본 이미지 확대':row.name+' 이미지 확대');
 open.setAttribute('aria-haspopup','dialog');
 const art=node('div',undefined,'npc-portrait-art');open.append(image);art.append(open);
 const size=node('span',undefined,'prop-preview-dimensions');size.hidden=true;
 const caption=node('figcaption',original?undefined:row.name);caption.append(size);
 const dimensions=()=>image.naturalWidth>0&&image.naturalHeight>0?image.naturalWidth+' × '+image.naturalHeight+' px':'';
 image.addEventListener('load',()=>{size.textContent=dimensions();size.hidden=!size.textContent;});
 image.src=row.url;
 figure.append(caption,art);host.replaceChildren(figure);
 let modal=null;
 const dispose=()=>{if(modal){const d=modal;modal=null;d.close();d.remove();}};
 open.onclick=()=>{
  if(modal)return;
  const dialog=modal=node('dialog',undefined,'npc-media-enlarge npc-design-native-modal');
  dialog.setAttribute('aria-label',original?'NPC 원본 이미지':row.name);
  const header=node('header'),detail=node('span',dimensions(),'prop-preview-dimensions'),close=node('button','닫기','npc-media-enlarge-close');
  close.type='button';header.append(detail,close);
  const stage=node('div',undefined,'npc-design-native-stage'),img=node('img');img.alt=image.alt;img.src=row.url;
  img.addEventListener('load',()=>{detail.textContent=img.naturalWidth+' × '+img.naturalHeight+' px';},{once:true});
  stage.append(img);dialog.append(header,stage);
  close.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(modal===dialog){modal=null;dialog.remove();open.focus({preventScroll:true});}},{once:true});
  document.body.append(dialog);dialog.showModal();close.focus();
 };
 return dispose;
}
export function renderNpcDesignOriginal(data,host){
 if(data.design?.unavailable){host.replaceChildren(node('p','원본 자료를 읽지 못했습니다. 기존 포트레이트는 해당 탭에서 볼 수 있어요.','meta'));return ()=>{};}
 return renderImage(host,data.design?.original,{original:true});
}
export function renderNpcDesignVariants(data,host,{makeAction,deleteVariant,signal,refresh}){
 const items=validRows(data.design?.variants);
 const {rows,tools,viewer}=mountCatalogMediaSplit(host,{kind:'npc-design-variants'});
 const details=node('div');details.id='npc-design-variant';viewer.append(details);
 let selected=items[0]?.id,disposeImage=()=>{};
 const action=makeAction(()=>selected);
 const list=mountCatalogRosterLayout({items:rows,tools,signal,refresh,hideUnavailableEdit:true,searchLabel:'변형 이미지 검색',
  searchKey:'ngs:npc-design-variants:'+data.npc.id,onChange:paint,create:action?()=>action.button:undefined,createLabel:'변형 이미지 생성',
  confirmDelete:true,modalOwner:host,deleteMessage:'선택한 변형 이미지만 삭제합니다. 기준 이미지와 다른 변형은 그대로예요.',
  deleteItem:deleteVariant?row=>deleteVariant({npcId:data.npc.id,id:row.id,sha256:row.expected.sha256}):undefined,
  canDelete:row=>row.id.startsWith('variant-')&&Boolean(row.expected)});
 function paint(){
  const matches=list.page(searchCatalogRoster(items.map(x=>({...x,title:x.name})),list.query,['title']),selected);
  list.replace(matches.length?matches.map(x=>{
   const {entry,link}=list.row({id:x.id,title:x.name,subtitle:x.locked?'배경 제거 기준 · 삭제 불가':undefined,
    href:'#npc-design-variant',current:x.id===selected,expected:pin(x)});
   link.addEventListener('click',e=>{e.preventDefault();selected=x.id;paint();},{signal});return entry;
  }):[node('li',list.query?'검색 결과가 없습니다.':'게시된 변형 이미지가 없습니다.','meta')]);
  disposeImage();disposeImage=renderImage(details,items.find(x=>x.id===selected));
  if(data.design?.needsMigration)details.append(node('p','기존 이미지는 유지됩니다. 이관이 끝나면 기준 변형을 선택할 수 있어요.','meta'));
 }
 paint();return ()=>{disposeImage();action?.close();};
}
