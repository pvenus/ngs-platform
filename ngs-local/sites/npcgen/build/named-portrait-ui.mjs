import {namedPortraitSchema,namedPortraitType,namedPortraitKeyPattern,validateNamedPortrait} from './named-portrait-contract.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';

export function namedPortraitAction(data,owner,submit,intakes){
 const npcId=data.npc.id;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
 const button=el('button');button.type='button';button.className='npc-one-stop-trigger';
 button.setAttribute('aria-label','포트레이트 추가');button.title='포트레이트 추가';
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const path=document.createElementNS(svg.namespaceURI,'path');
 for(const [k,v] of Object.entries({width:'18',height:'18',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
 path.setAttribute('d','M12 5v14M5 12h14');svg.append(path);button.append(svg);
 button.setAttribute('aria-haspopup','dialog');
 let dialog,close=()=>{};
 button.addEventListener('click',()=>{
  if(dialog)return;
  const intake=intakes.get(npcId)??createNpcOneStopIntake(submit,{requestType:namedPortraitType});
  intakes.set(npcId,intake);
  const modal=dialog=el('dialog'),title=el('h3','포트레이트 추가 생성');
  modal.className='npc-one-stop-dialog';modal.setAttribute('aria-label',title.textContent);
  const form=el('form');form.className='one-stop-intake';
  const name=el('input'),key=el('input'),requirements=el('textarea');
  const label=(text,input)=>{const n=el('label',text);n.append(input);return n;};
  for(const input of [name,key,requirements])input.required=true;
  name.maxLength=100;name.placeholder='예: 전투';
  key.maxLength=48;key.pattern=namedPortraitKeyPattern.slice(1,-1);key.placeholder='예: combat';key.autocapitalize='off';key.spellcheck=false;
  requirements.maxLength=3500;requirements.rows=6;requirements.placeholder='예: 대표 이미지의 복장을 유지하되 검을 낮게 들고 방어 자세를 취합니다.';
  const note=el('p','기획 문서를 먼저 만들고, 그 기획으로 이미지 한 장을 생성합니다. 기존 포트레이트는 바뀌지 않아요.');
  note.className='meta';
  const notice=el('p');notice.className='meta';notice.setAttribute('role','status');
  const send=el('button','생성 요청'),cancel=el('button','닫기');
  send.type='submit';send.className='npc-one-stop-submit';cancel.type='button';
  let pending=false;
  const controls=()=>{
   name.disabled=key.disabled=requirements.disabled=pending||intake.waitingConfirmation||intake.accepted;
   send.disabled=pending||intake.accepted;
   send.textContent=intake.waitingConfirmation?'접수 다시 확인':'생성 요청';
  };
  close=()=>{if(dialog!==modal)return;dialog=null;modal.close();modal.remove();if(!pending&&!intake.waitingConfirmation)intakes.delete(npcId);};
  cancel.addEventListener('click',close);modal.addEventListener('cancel',event=>{event.preventDefault();close();});
  form.append(label('포트레이트 이름',name),label('폴더 키',key),label('포트레이트 기획 요청 사항',requirements),note,send,cancel,notice);
  modal.append(title,form);owner.append(modal);modal.showModal();controls();
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(pending||intake.accepted)return;
   const payload={projectId:'binari',schemaVersion:namedPortraitSchema,npcId,name:name.value.trim(),key:key.value.trim(),requirements:requirements.value.trim()};
   if(!intake.waitingConfirmation){
    try{validateNamedPortrait(payload);}
    catch{notice.textContent='이름과 요청 사항을 입력하고 폴더 키에는 영문 소문자, 숫자, 하이픈 또는 밑줄만 사용해 주세요.';return;}
    if(data.portraitReferences?.some(p=>p.key===payload.key)){notice.textContent='이미 사용 중인 폴더 키입니다.';return;}
   }
   pending=true;controls();
   try{const receipt=await intake.send(()=>payload);if(dialog===modal&&receipt)notice.textContent='정식 생성 요청을 접수했어요. 완료 후 목록을 갱신하면 새 포트레이트를 볼 수 있어요.';}
   catch(error){if(dialog===modal)notice.textContent=error.definitive?'생성 요청을 접수하지 못했어요.':'접수 응답을 확인하지 못했어요. 같은 접수를 다시 확인해 주세요.';}
   finally{pending=false;if(dialog===modal)controls();else if(!intake.waitingConfirmation)intakes.delete(npcId);}
  });
 });
 return {button,close:()=>close()};
}
