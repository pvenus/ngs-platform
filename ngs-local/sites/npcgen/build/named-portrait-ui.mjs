import {sixRawSchema,eightType,validateEight} from './portrait-eight-contract.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';

export function eightWayPortraitAction(data,owner,submit,intakes){
 const npcId=data.npc.id,refs=data.eightWayReferences??[];
 const el=(tag,txt)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;return n;};
 const trigger=el('button');trigger.type='button';trigger.className='npc-one-stop-trigger';
 trigger.setAttribute('aria-label','6방향 포트레이트 생성');trigger.title='6방향 포트레이트 생성';trigger.setAttribute('aria-haspopup','dialog');
 trigger.disabled=refs.length===0&&!intakes.get(npcId)?.waitingConfirmation;
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'19',height:'19','aria-hidden':'true',fill:'currentColor'}))svg.setAttribute(key,value);
 for(const x of [5,12,19])for(const y of [5,12,19]){
  const dot=document.createElementNS(svg.namespaceURI,'circle');
  dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r',x===12&&y===12?'1.1':'2');svg.append(dot);
 }
 trigger.append(svg);
 let dialog,close=()=>{};
 trigger.addEventListener('click',()=>{
  if(dialog)return;
  const modal=dialog=el('dialog'),title=el('h3','6방향 포트레이트 생성');
  modal.className='npc-one-stop-dialog';modal.setAttribute('aria-label',title.textContent);
  const form=el('form');form.className='one-stop-intake';
  const help=el('p','선택한 포트레이트마다 6방향 원본만 새 결과로 저장해요. 축소·픽셀·스프라이트 처리는 진행하지 않고, 기존 애니메이션용 결과는 그대로 유지해요.');
  help.className='meta';
  const choices=el('fieldset');choices.append(el('legend','기준 포트레이트'));
  const intake=intakes.get(npcId)??createNpcOneStopIntake(submit,{requestType:eightType});
  intakes.set(npcId,intake);
  const selected=[];
  for(const ref of refs){
   const label=el('label'),box=el('input');box.type='checkbox';box.value=ref.id;
   label.append(box,document.createTextNode(' '+ref.name));
   choices.append(label);selected.push({box,ref});box.addEventListener('change',()=>controls());
  }
  const confirm=el('button','생성 요청'),cancel=el('button','닫기'),note=el('p');
  confirm.type='submit';confirm.className='npc-one-stop-submit';cancel.type='button';note.setAttribute('role','status');
  let pending=false;
  function controls(){
   choices.disabled=pending||intake.waitingConfirmation||intake.accepted;
   confirm.disabled=pending||intake.accepted||!intake.waitingConfirmation&&!selected.some(({box})=>box.checked);
   confirm.textContent=intake.waitingConfirmation?'접수 다시 확인':'생성 요청';
  }
  controls();
  close=()=>{if(dialog!==modal)return;dialog=null;modal.close();modal.remove();if(!pending&&!intake.waitingConfirmation)intakes.delete(npcId);};
  cancel.addEventListener('click',close);modal.addEventListener('cancel',event=>{event.preventDefault();close();});
  form.append(help,choices,confirm,cancel,note);modal.append(title,form);owner.append(modal);modal.showModal();
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(pending||intake.accepted)return;
   const portraits=selected.filter(({box})=>box.checked).map(({ref:{id,sha256}})=>({id,sha256}));
   const payload={schemaVersion:sixRawSchema,projectId:'binari',npcId,portraits};
   if(!intake.waitingConfirmation)try{validateEight(payload);}catch{note.textContent='기준 포트레이트를 1~32개 선택해 주세요.';return;}
   pending=true;controls();
   try{const receipt=await intake.send(()=>payload);if(dialog===modal&&receipt)note.textContent='선택한 포트레이트의 6방향 생성 요청을 접수했습니다.';}
   catch(error){if(dialog===modal)note.textContent=error.definitive?'요청을 접수하지 못했습니다.':'접수 응답을 확인하지 못했어요. 같은 접수를 다시 확인해 주세요.';}
   finally{pending=false;if(dialog===modal)controls();else if(!intake.waitingConfirmation)intakes.delete(npcId);}
  });
 });
 return {button:trigger,close:()=>close()};
}
