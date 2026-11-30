import {eightExpansionSchema,eightType,validateEight,directionRepairType,directionRepairSchema,validateDirectionRepair} from './portrait-eight-contract.mjs';
import {namedPortraitDirectSchema,namedPortraitType,namedPortraitKeyPattern,validateNamedPortrait} from './named-portrait-contract.mjs';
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
  const note=el('p','입력한 요청 사항으로 별도 기획 문서 없이 중앙 원본 1장만 만들어요. 방향별 이미지가 필요하면 중앙 원본을 확인한 뒤 8방향 생성을 요청하세요.');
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
  form.append(label('포트레이트 이름',name),label('폴더 키',key),label('포트레이트 요청 사항',requirements),note,send,cancel,notice);
  modal.append(title,form);owner.append(modal);modal.showModal();controls();
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(pending||intake.accepted)return;
   const payload={projectId:'binari',schemaVersion:namedPortraitDirectSchema,npcId,name:name.value.trim(),key:key.value.trim(),requirements:requirements.value.trim()};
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

export function eightWayPortraitAction(data,owner,submit,intakes){
 const npcId=data.npc.id,refs=data.eightWayReferences??[];
 const el=(tag,txt)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;return n;};
 const trigger=el('button');trigger.type='button';trigger.className='npc-one-stop-trigger';
 trigger.setAttribute('aria-label','8방향 포트레이트 생성');trigger.title='8방향 포트레이트 생성';trigger.setAttribute('aria-haspopup','dialog');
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
  const modal=dialog=el('dialog'),title=el('h3','8방향 포트레이트 생성');
  modal.className='npc-one-stop-dialog';modal.setAttribute('aria-label',title.textContent);
  const form=el('form');form.className='one-stop-intake';
  const help=el('p','선택한 포트레이트마다 방향 원본 8장을 생성하고, 기존 중앙 원본을 더해 9장씩 ¼ 축소와 픽셀 후처리를 진행해요. 중앙 원본은 바꾸지 않아요. 결과를 확인한 뒤 애니메이션을 요청하세요.');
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
   const payload={schemaVersion:eightExpansionSchema,projectId:'binari',npcId,portraits};
   if(!intake.waitingConfirmation)try{validateEight(payload);}catch{note.textContent='기준 포트레이트를 1~32개 선택해 주세요.';return;}
   pending=true;controls();
   try{const receipt=await intake.send(()=>payload);if(dialog===modal&&receipt)note.textContent='선택한 포트레이트의 8방향 생성 요청을 접수했습니다.';}
   catch(error){if(dialog===modal)note.textContent=error.definitive?'요청을 접수하지 못했습니다.':'접수 응답을 확인하지 못했어요. 같은 접수를 다시 확인해 주세요.';}
   finally{pending=false;if(dialog===modal)controls();else if(!intake.waitingConfirmation)intakes.delete(npcId);}
  });
 });
 return {button:trigger,close:()=>close()};
}

export function directionRepairAction(data,owner,submit,intakes,signal){
 const make=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
 const labels={n:'위',ne:'오른쪽 위',e:'오른쪽',se:'오른쪽 아래',s:'아래',sw:'왼쪽 아래',w:'왼쪽',nw:'왼쪽 위'};
 const reverse={n:'s',ne:'sw',e:'w',se:'nw',s:'n',sw:'ne',w:'e',nw:'se'};
 let close=()=>{};
 signal?.addEventListener('abort',()=>close(),{once:true});
 const pin=(source,direction)=>data.portraits.find(p=>p.expansion&&p.posePreset===source&&p.direction===direction&&p.referenceType==='portrait')?.sha256;
 return {close:()=>close(),forTile(pose,direction){
  if(!labels[direction])return null;
  const sourceId=pose.startsWith('named-')?pose:'standard-'+pose;
  const group=data.portraitExpansionStates?.find(x=>x.sourceId===sourceId&&x.complete);
  const targetSha=pin(pose,direction);
  if(!group||!targetSha)return null;
  const btn=make('button','↻'),title=labels[direction]+' 포트레이트 재생성';
  btn.type='button';btn.className='catalog-roster-icon';btn.title=title;
  btn.setAttribute('aria-label',title);btn.setAttribute('aria-haspopup','dialog');
  btn.addEventListener('click',()=>{
   close();
   const key=[data.npc.id,sourceId,direction,targetSha].join(':');
   const intake=intakes.get(key)??createNpcOneStopIntake(submit,{requestType:directionRepairType});
   intakes.set(key,intake);
   const modal=make('dialog'),form=make('form'),pick=make('select'),prompt=make('textarea'),
    note=make('p'),refLabel=make('label','참고 방향'),intentLabel=make('label','수정 요청 사항');
   const send=make('button','정식 재생성 요청'),cancel=make('button','닫기');
   modal.className='npc-one-stop-dialog';form.className='one-stop-intake';
   modal.setAttribute('aria-label',title);note.setAttribute('role','status');prompt.maxLength=1000;prompt.required=true;prompt.rows=5;
   for(const [d,label] of Object.entries(labels))if(d!==direction&&pin(pose,d)){const opt=make('option',label);opt.value=d;pick.append(opt);}
   if(Array.from(pick.options).some(o=>o.value===reverse[direction]))pick.value=reverse[direction];
   send.type='submit';send.className='npc-one-stop-submit';cancel.type='button';
   let pending=false;
   function state(){pick.disabled=prompt.disabled=pending||intake.waitingConfirmation||intake.accepted;send.disabled=pending||intake.accepted;
    send.textContent=intake.waitingConfirmation?'접수 다시 확인':'정식 재생성 요청';}
   close=()=>{if(!modal.isConnected)return;modal.close();modal.remove();if(!pending&&!intake.waitingConfirmation)intakes.delete(key);};
   cancel.addEventListener('click',close);modal.addEventListener('cancel',e=>{e.preventDefault();close();});
   refLabel.append(pick);intentLabel.append(prompt);
   form.append(refLabel,intentLabel,make('p','선택한 한 방향만 바뀝니다. 원본, 1/4 축소, 픽셀판이 모두 준비된 뒤 교체돼요.'),send,cancel,note);
   modal.append(make('h3',title),form);owner.append(modal);modal.showModal();state();
   form.addEventListener('submit',async e=>{
    e.preventDefault();if(pending||intake.accepted)return;
    const {sourceId,sourceSha256,officialRequestId}=group;
    const payload={schemaVersion:directionRepairSchema,projectId:'binari',npcId:data.npc.id,
      portrait:{sourceId,sourceSha256,officialRequestId},target:{direction,sha256:targetSha},
      reference:{direction:pick.value,sha256:pin(pose,pick.value)},requirements:prompt.value.trim().replace(/\s+/gu,' ')};
    if(!intake.waitingConfirmation)try{validateDirectionRepair(payload);}catch{note.textContent='참고 방향과 수정 요청을 입력해 주세요.';return;}
    pending=true;state();
    try{const receipt=await intake.send(()=>payload);if(receipt)note.textContent='한 방향 재생성 요청을 접수했어요.';}
    catch(error){note.textContent=error.definitive?'요청을 접수하지 못했어요.':'접수 응답을 확인하지 못했어요. 같은 접수를 다시 확인해 주세요.';}
    finally{pending=false;if(modal.isConnected)state();else if(!intake.waitingConfirmation)intakes.delete(key);}
   });
  },{signal});
  return btn;
 }};
}
