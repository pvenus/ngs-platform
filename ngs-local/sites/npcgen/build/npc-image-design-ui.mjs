import {npcImageDesignType,npcImageDesignSchema,validNpcImageDesign,validNpcDesignPin} from './npc-image-design-contract.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';
import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';

const node=(tag,text,css)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(css)el.className=css;return el;};
const labels={original:'NPC 원형 생성',variant:'변형 이미지 생성',portrait:'포트레이트 생성'};
const copy={
 original:'마스터 컨셉과 요청 사항으로 원형을 바로 생성해요. 원형은 원본 탭에 남기고, 배경을 제거한 이미지는 첫 변형으로 고정해요.',
 variant:'변형 이미지 하나를 고르면 그 이미지를 기준으로 새 변형을 만들어요. 기존 이미지는 바꾸지 않아요.',
 portrait:'변형 이미지 하나를 골라 포즈·표정이 다른 포트레이트를 만들어요. 게시된 포트레이트부터 외부에서 사용할 수 있어요.',
};
const pin=row=>({id:row.id,sha256:row.sha256});
const validRows=rows=>(rows??[]).filter(x=>x&&validNpcDesignPin(pin(x)));
export function npcImageDesignButton({kind,owner,submit,intakes,signal,npcId,variants=[],preferred}){
 if(typeof submit!=='function')return null;
 const rows=validRows(variants),key=kind+':'+(npcId??'new');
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
  const requirements=node('textarea');requirements.required=true;requirements.maxLength=2000;requirements.rows=7;
  requirements.placeholder=kind==='original'?'예: 이름: 명선\n차분한 인상, 바랜 회색 옷과 단정한 쪽머리':kind==='variant'?'예: 인상과 옷을 유지하고, 겉옷만 낡은 남색으로':'예: 몸은 반측면, 시선은 아래로. 걱정이 묻는 표정';
  const field=(text,input)=>{const label=node('label',text);label.append(input);return label;};
  const source=node('select');source.required=true;source.append(new Option('참조할 변형을 선택하세요',''));
  for(const row of rows)source.append(new Option(row.name+(row.locked?' · 배경 제거 기준':' '),row.id));
  if(rows.some(row=>row.id===preferred))source.value=preferred;
  else if(rows.length===1)source.value=rows[0].id;
  const send=node('button','생성 요청','npc-one-stop-submit'),cancel=node('button','닫기'),status=node('p','','meta');
  send.type='submit';cancel.type='button';status.setAttribute('role','status');
  let pending=false;
  const update=()=>{
   requirements.disabled=source.disabled=pending||intake.waitingConfirmation||intake.accepted;
   send.disabled=pending||intake.accepted;cancel.disabled=pending;
   send.textContent=intake.waitingConfirmation?'같은 접수 확인':'생성 요청';
  };
  close=()=>{
   if(modal!==dialog)return;modal=null;dialog.close();dialog.remove();
   if(!intake.waitingConfirmation&&!pending)intakes.delete(key);
   if(trigger.isConnected)trigger.focus();
  };
  cancel.addEventListener('click',close);
  dialog.addEventListener('cancel',e=>{e.preventDefault();if(!pending)close();});
  form.append(hint);
  if(kind!=='original')form.append(field('참조 변형 이미지',source));
  form.append(field('요청 사항',requirements),send,cancel,status);
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(pending||intake.accepted)return;
   const ref=rows.find(row=>row.id===source.value);
   const payload={schemaVersion:npcImageDesignSchema,projectId:'binari',kind,intent:requirements.value.trim(),
    ...(kind==='original'?{}:{npcId,source:ref?pin(ref):null})};
   if(!intake.waitingConfirmation&&!validNpcImageDesign(payload)){
    status.textContent='요청 사항과 필요한 참조 변형을 확인해 주세요.';return;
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
function renderImage(host,row){
 if(!row){host.replaceChildren(node('p','게시된 이미지가 없습니다.','meta'));return;}
 const figure=node('figure',undefined,'npc-portrait-card');
 const image=node('img');image.src=row.url;image.alt=row.name;image.loading='lazy';image.decoding='async';
 const open=node('a',undefined,'npc-media-enlarge-trigger');open.href=row.url;open.target='_blank';open.rel='noopener noreferrer';
 open.setAttribute('aria-label',row.name+' 원본 열기');open.append(image);
 figure.append(open,node('figcaption',row.name+(row.locked?' · 배경 제거 기준 (삭제 불가)':'')));
 host.replaceChildren(figure);
}
export function renderNpcDesignOriginal(data,host){
 if(data.design?.unavailable){host.replaceChildren(node('p','원본 자료를 읽지 못했습니다. 기존 포트레이트는 해당 탭에서 볼 수 있어요.','meta'));return;}
 renderImage(host,data.design?.original);
 if(data.design?.original?.legacy)host.append(node('p','보존한 기존 대표 이미지입니다. 새로 생성한 배경 제거 전 원형이 아닙니다.','meta'));
}
export function renderNpcDesignVariants(data,host,{makeAction,signal,refresh}){
 const items=validRows(data.design?.variants);
 const {rows,tools,viewer}=mountCatalogMediaSplit(host,{kind:'npc-design-variants'});
 const details=node('div'),actions=node('div','', 'npc-portrait-actions');viewer.append(details,actions);
 let selected=items[0]?.id,action;
 const list=mountCatalogRosterLayout({items:rows,tools,signal,refresh,hideUnavailableEdit:true,searchLabel:'변형 이미지 검색',
  searchKey:'ngs:npc-design-variants:'+data.npc.id,onChange:paint});
 function paint(){
  const matches=list.page(searchCatalogRoster(items.map(x=>({...x,title:x.name})),list.query,['title']),selected);
  list.replace(matches.length?matches.map(x=>{
   const {entry,link}=list.row({id:x.id,title:x.name,subtitle:x.locked?'배경 제거 기준 · 삭제 불가':undefined,href:'#npc-design-variant',current:x.id===selected});
   link.addEventListener('click',e=>{e.preventDefault();selected=x.id;paint();},{signal});return entry;
  }):[node('li',list.query?'검색 결과가 없습니다.':'게시된 변형 이미지가 없습니다.','meta')]);
  details.id='npc-design-variant';renderImage(details,items.find(x=>x.id===selected));
  if(data.design?.needsMigration)details.append(node('p','기존 이미지는 유지됩니다. 이관이 끝나면 기준 변형을 선택할 수 있어요.','meta'));
  action?.close();action=makeAction(selected);
  if(action)actions.replaceChildren(action.button);
 }
 paint();return ()=>action?.close();
}
