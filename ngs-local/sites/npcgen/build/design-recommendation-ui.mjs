const api='/api/design-recommendation/';
const strategyLabels={stable:'안정',expand:'확장',explore:'탐색'};
const tagLimit=5;
const own=(value,key)=>Object.hasOwn(value,key);
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
function el(tag,label){const node=document.createElement(tag);if(label!==undefined)node.textContent=label;return node;}
function btn(label,action){const node=el('button',label);node.type='button';node.addEventListener('click',action);return node;}
const actionIcons={
 home:'M3 11l9-8 9 8 M5 10v10h5v-6h4v6h5V10',
 results:'M3 4h18v16H3z M3 9h18 M8 9v11 M3 14h18',
 detail:'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
 refine:'M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2z M18 14v6m-3-3h6',
};
function iconButton(label,icon,action){
 const node=btn(undefined,action);
 node.className='design-recommendation-icon';node.title=label;node.setAttribute('aria-label',label);
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
 path.setAttribute('d',actionIcons[icon]);svg.append(path);node.append(svg);
 return node;
}
function option(value,label){const node=el('option',label);node.value=value;return node;}
function labelled(label,control){const node=el('label',label);node.append(control);return node;}
const splitTags=value=>[...new Set(value.split(/[,\n]/u).map(tag=>tag.trim()).filter(Boolean))];
function delay(ms,signal){
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  const stop=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);
  signal.addEventListener('abort',stop,{once:true});
 });
}
function post(body,signal){return {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,trackStatus:false};}

// Canonical request identity and validation still belong to the caller's existing submission adapter.
export function recommendationValues(fields,values){
 if(!object(values))throw Error('RECOMMENDATION_VALUES_INVALID');
 const definitions=new Map(fields.map(field=>[field.key,field]));
 for(const key of Object.keys(values))if(definitions.get(key)?.recommendable!==true)throw Error('RECOMMENDATION_FIELD_NOT_EDITABLE');
 const entries=[];
 for(const field of fields){
  const value=field.recommendable&&own(values,field.key)?values[field.key]:field.value;
  if(value===undefined||value===''){
   if(field.required)throw Error((field.label||field.key)+' 항목을 확인해 주세요.');
   if(value!==undefined)entries.push([field.key,value]);
   continue;
  }
  const type=field.type;
  if(type==='number'||type==='integer'){
   if(typeof value!=='number'||!Number.isFinite(value)||(type==='integer'&&!Number.isInteger(value))||
      (field.minimum!==undefined&&value<field.minimum)||(field.maximum!==undefined&&value>field.maximum))throw Error('RECOMMENDATION_FIELD_INVALID');
  }else if(type==='boolean'){
   if(typeof value!=='boolean')throw Error('RECOMMENDATION_FIELD_INVALID');
  }else if(typeof value!=='string'||(field.required&&!value.trim())||
     (field.maxLength&&Array.from(value).length>field.maxLength))throw Error((field.label||field.key)+' 항목을 확인해 주세요.');
  if(field.pattern&&typeof value==='string'&&!new RegExp(field.pattern,'u').test(value))throw Error((field.label||field.key)+' 형식을 확인해 주세요.');
  if(Array.isArray(field.options)&&!field.options.some(choice=>choice.value===value))throw Error('RECOMMENDATION_OPTION_INVALID');
  entries.push([field.key,value]);
 }
 return Object.fromEntries(entries);
}
export function normalizeRecommendationBatch(response,expectedVersion,fields,count,submissionSchema){
 if(!object(response)||typeof response.batchId!=='string'||!response.batchId||
    response.formVersion!==expectedVersion||(submissionSchema&&response.submissionSchema!==submissionSchema)||!Array.isArray(response.candidates)||
    response.candidates.length!==count)throw Error('RECOMMENDATION_RESPONSE_INVALID');
 const ids=new Set();
 return {...response,candidates:response.candidates.map(candidate=>{
  if(!object(candidate)||typeof candidate.id!=='string'||!candidate.id||ids.has(candidate.id)||
     !object(candidate.display)||typeof candidate.display.title!=='string'||
     typeof candidate.display.summary!=='string'||!Array.isArray(candidate.display.tags)||
     candidate.display.tags.some(tag=>typeof tag!=='string')||!object(candidate.display.filters))
   throw Error('RECOMMENDATION_RESPONSE_INVALID');
  ids.add(candidate.id);
  return {id:candidate.id,display:candidate.display,request:recommendationValues(fields,candidate.values)};
 })};
}
function designSummary(display){
 const keywords=Array.isArray(display.summaryKeywords)?
  display.summaryKeywords.filter(value=>typeof value==='string'&&value.trim()):[];
 return el('p',keywords.length?keywords.join(' · '):display.summary);
}
export function recommendationTagGroups(candidates,ranking){
 const counts=new Map();
 for(const {display} of candidates)for(const tag of new Set(display.tags.slice(0,tagLimit)))counts.set(tag,(counts.get(tag)??0)+1);
 const recommended=[...new Set(Array.isArray(ranking)?ranking:[])].filter(tag=>counts.has(tag)).slice(0,tagLimit);
 const other=[...counts].filter(([tag])=>!recommended.includes(tag)).sort((a,b)=>b[1]-a[1]).map(([tag])=>tag);
 return {recommended,other};
}
const facets=display=>{
 const tags=display.tags.slice(0,tagLimit).map(value=>({key:'tag:'+value,label:value,group:'태그'}));
 const extras=Object.entries(display.filters).flatMap(([type,value])=>(Array.isArray(value)?value:[value])
   .filter(item=>typeof item==='string'&&item.length)
   .map(item=>({key:'filter:'+type+':'+item,label:type==='strategy'?(strategyLabels[item]??item):item,group:type==='strategy'?'추천 방식':type})));
 return [...tags,...extras];
};
export function matchesRecommendation(display,selected){
 const available=new Set(facets(display).map(facet=>facet.key));
 const groups=new Map();
 for(const key of selected){
  // Recommended and other tags are one facet: match any selected tag.
  const group=key.startsWith('tag:')?'tag':key.split(':',2).join(':');
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(key);
 }
 return [...groups.values()].every(keys=>keys.some(key=>available.has(key)));
}
function editor(field,value){
 let control,read;
 if(Array.isArray(field.options)){
  control=el('select');
  if(!field.required)control.append(option('', '선택 안 함'));
  field.options.forEach((choice,index)=>control.append(option(String(index),choice.label)));
  const i=field.options.findIndex(choice=>choice.value===value);control.value=i<0?'':String(i);
  read=()=>control.value===''?'':field.options[Number(control.value)].value;
 }else if(field.type==='boolean'){
  control=el('input');control.type='checkbox';control.checked=value===true;read=()=>control.checked;
 }else if(field.type==='number'||field.type==='integer'){
  control=el('input');control.type='number';control.step=field.type==='integer'?'1':'any';control.value=value??'';
  if(field.minimum!==undefined)control.min=String(field.minimum);
  if(field.maximum!==undefined)control.max=String(field.maximum);
  read=()=>control.value===''?'':control.valueAsNumber;
 }else{
  control=el(field.type==='input'?'input':'textarea');control.value=value??'';
  if(control.tagName==='TEXTAREA')control.rows=2;
  if(field.maxLength)control.maxLength=field.maxLength;
  if(field.pattern&&control.tagName==='INPUT')control.pattern=field.pattern;
  read=()=>control.value;
 }
 control.required=field.required===true&&field.type!=='boolean';
 return {control,read};
}

export function mountDesignRecommendation(owner,{before,adapter,request,signal}){
 const trigger=btn('✦',open);trigger.className='concept-category-trigger concept-category-icon design-recommendation-open';
 trigger.setAttribute('aria-label','디자인 추천');trigger.setAttribute('aria-haspopup','dialog');trigger.disabled=true;
 if(before?.parentNode)before.before(trigger);else owner.append(trigger);
 let connected=false,checking=false,current=null;
 async function refreshStatus(){
  if(checking||signal?.aborted)return;checking=true;
  try{connected=(await request(api+'status',{signal,trackStatus:false}))?.connected===true;}
  catch{connected=false;}
  finally{checking=false;trigger.disabled=!connected;trigger.title=connected?'디자인 추천':'추천 서비스 또는 Codex 연결을 확인하세요.';}
 }
 void refreshStatus();const poll=setInterval(refreshStatus,8000);
 function dispose(){clearInterval(poll);current?.close();trigger.remove();}
 if(signal?.aborted)dispose();else signal?.addEventListener('abort',dispose,{once:true});
 function open(){
  if(!connected||current||signal?.aborted)return;
  const dialog=el('dialog');dialog.className='npc-one-stop-dialog design-recommendation-dialog';
  const title=adapter.title??'디자인 추천 요청';dialog.setAttribute('aria-label',title);
  const life=new AbortController();const header=el('header'),headerActions=el('div');
  headerActions.className='design-recommendation-header-actions';
  const home=iconButton('추천 홈','home',showHome);home.hidden=true;
  const resultsButton=iconButton('결과보기','results',()=>showResults(true));resultsButton.hidden=true;
  headerActions.append(home,resultsButton,btn('닫기',close));header.append(el('h2',title),headerActions);
  const form=el('form');form.className='one-stop-intake';
  const settings=el('fieldset');const section=el('section');section.className='one-stop-section one-stop-planning';
  const mode=el('select');mode.append(option('new','신규 설계'));
  if(typeof adapter.loadReferences==='function')mode.append(option('reference','레퍼런스 기반 신규 설계'));
  const reference=el('select');reference.append(option('','레퍼런스 선택'));
  const methodGroup=el('div');methodGroup.className='design-recommendation-method';
  const referenceLabel=el('div');referenceLabel.className='design-recommendation-reference';referenceLabel.hidden=true;
  const refNotice=el('p','선택한 이미지는 추천 요청 시 PRS와 Codex에 전달돼요.');
  referenceLabel.append(labelled('기준 레퍼런스',reference),refNotice);
  methodGroup.append(labelled('설계 방식',mode),referenceLabel);
  const notes=el('textarea');notes.rows=3;notes.maxLength=2000;notes.placeholder='예: 장식은 적고 옷자락 움직임이 자연스러운 디자인';
  const tags=el('input');tags.placeholder='예: 직선 실루엣, 낮은 채도';tags.maxLength=400;
  const count=el('input');count.type='number';count.min='1';count.max='30';count.step='1';count.value='3';count.required=true;
  section.append(methodGroup,labelled('요청 사항 (선택)',notes),
   labelled('태그 (선택, 최대 5개, 쉼표로 구분)',tags),labelled('추천 개수 (1–30)',count));
  const recommend=el('button','추천받기');recommend.type='submit';settings.append(section,recommend);form.append(settings);
  const homeNote=el('p');homeNote.setAttribute('role','status');
  const note=el('p');note.setAttribute('role','status');note.hidden=true;
  const result=el('section');result.hidden=true;
  dialog.append(header,form,homeNote,note,result);owner.append(dialog);
  let refs=null,loadingRef=false,busy=false,batch=null,fields=null,input=null,selected=new Set(),runningJob=null;
  const states=new Map(),checked=new Set();
  let refineDialog=null,reviewDialog=null;
  const materialChange=(row,values)=>fields.some(field=>field.recommendable&&!['name','slug'].includes(field.key)&&
   String(values[field.key]??'').trim()!==String(row.request[field.key]??'').trim());
  function close(){
   if(runningJob)void request(api+'recommend-cancel',post({jobId:runningJob},signal)).catch(()=>{});
   closeRefinement();closeReview();life.abort();if(dialog.open)dialog.close();dialog.remove();if(current?.dialog===dialog)current=null;
   if(trigger.isConnected)trigger.focus({preventScroll:true});
  }
  function isLive(){return !life.signal.aborted;}
  function lock(state){busy=state;settings.disabled=state;result.inert=state;home.disabled=state;}
  function clearBatch(){
   batch=null;fields=null;input=null;states.clear();checked.clear();selected=new Set();
   closeReview();result.replaceChildren();
  }
  function showHome(){
   if(busy||!isLive())return;
   form.hidden=false;homeNote.hidden=false;home.hidden=true;
   note.hidden=true;result.hidden=true;resultsButton.hidden=!batch;
   dialog.scrollTop=0;notes.focus({preventScroll:true});
  }
  function showResults(restore=false){
   if(restore&&(busy||!batch))return;
   form.hidden=true;homeNote.hidden=true;home.hidden=false;
   note.hidden=false;result.hidden=false;resultsButton.hidden=true;
   dialog.scrollTop=0;
   if(restore)home.focus({preventScroll:true});
  }
  current={dialog,close};
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  mode.addEventListener('change',async()=>{
   const show=mode.value==='reference';referenceLabel.hidden=!show;reference.required=show;
   if(!show||refs||loadingRef)return;
   loadingRef=true;reference.disabled=true;recommend.disabled=true;homeNote.textContent='기준 레퍼런스를 불러오는 중…';
   try{
    refs=await adapter.loadReferences(life.signal);
    if(!isLive())return;
    for(const row of refs)reference.append(option(row.id,row.label));
    homeNote.textContent=refs.length?'':'선택 가능한 기준 레퍼런스가 없어요.';
   }catch{if(isLive())homeNote.textContent='레퍼런스를 불러오지 못했어요. 설계 방식을 다시 선택해 주세요.';}
   finally{loadingRef=false;reference.disabled=false;recommend.disabled=false;}
  });
  function closeRefinement(){
   if(!refineDialog)return;
   const {popup,source}=refineDialog;
   refineDialog=null;popup.close();popup.remove();
   if(source.isConnected)source.focus({preventScroll:true});
  }
  function refine(row,source){
   if(busy||!batch||!input||refineDialog)return;
   const snapshot=batch,base=input,previous=states.get(row.id),values=previous?.values??row.request;
   const parentValues=Object.fromEntries(fields.filter(field=>field.recommendable&&own(values,field.key))
    .map(field=>[field.key,values[field.key]]));
   const popup=el('dialog');popup.className='npc-one-stop-dialog design-recommendation-refinement';
   popup.setAttribute('aria-label','이 안에서 추가 추천');
   const head=el('header');head.append(el('h2','이 안에서 추가 추천'));
   const refineForm=el('form');refineForm.className='one-stop-intake';
   const amountInput=el('input');amountInput.type='number';amountInput.min='1';amountInput.max='30';
   amountInput.step='1';amountInput.value='3';amountInput.required=true;
   const additions=el('textarea');additions.rows=3;additions.maxLength=1200;
   additions.placeholder='예: 색은 유지하고, 옷자락의 형태만 다르게';
   const go=el('button','추가 추천받기');go.type='submit';
   refineForm.append(el('p','기준 시안: '+row.display.title),labelled('추천 개수 (1–30)',amountInput),
    labelled('추가 추천 요청 사항 (선택)',additions),go,btn('취소',closeRefinement));
   popup.append(head,refineForm);owner.append(popup);refineDialog={popup,source};
   popup.addEventListener('cancel',event=>{event.preventDefault();closeRefinement();});
   refineForm.addEventListener('submit',event=>{
    event.preventDefault();if(!refineForm.reportValidity())return;
    const options={amount:amountInput.valueAsNumber,additional:additions.value.trim()};
    closeRefinement();
    void run({batchId:snapshot.batchId,candidateId:row.id,values:parentValues},base,previous?.modified?undefined:snapshot,options);
   });
   popup.showModal();amountInput.focus();
  }
  async function run(parent,base,rememberParent,options){
   if(busy||!isLive()||(!parent&&(form.hidden||!form.reportValidity())))return;
   const amount=parent?options.amount:Number(count.value);
   if(!Number.isInteger(amount)||amount<1||amount>30){(parent?note:homeNote).textContent='추천 개수를 1~30으로 입력해 주세요.';return;}
   const free=parent?base.tags:splitTags(tags.value);
   if(free.length>tagLimit||free.some(tag=>[...tag].length>60)){(parent?note:homeNote).textContent='태그는 최대 5개, 각 60자 이내로 입력해 주세요.';return;}
   const initialInstructions=parent?base.instructions:notes.value.trim();
   const instructions=parent&&options.additional?[initialInstructions,'추가 추천 요청: '+options.additional].filter(Boolean).join('\n\n'):initialInstructions;
   const previousFilters=selected;
   lock(true);clearBatch();showResults();
   note.textContent='태그 조합을 설계하고 추천안을 만드는 중…';
   note.tabIndex=-1;note.focus({preventScroll:true});dialog.scrollTop=0;
   try{
    let nextFields;
    if(!base){
     const row=mode.value==='reference'?refs?.find(item=>item.id===reference.value):null;
     if(mode.value==='reference'&&!row)throw Error('레퍼런스를 선택해 주세요.');
     nextFields=typeof adapter.fields==='function'?await adapter.fields(row):adapter.fields;
     const ref=row?await row.load(life.signal):undefined;
     base={requestType:adapter.requestType,formVersion:adapter.formVersion,...(adapter.submissionSchema?{submissionSchema:adapter.submissionSchema}:{}),fields:nextFields,...(ref?{reference:ref}:{})};
    }else nextFields=base.fields;
    if(rememberParent)await record(rememberParent,parent.candidateId,previousFilters);
    if(!isLive())return;
    const payload={...base,count:amount,tags:free,instructions,...(parent?{parent}:{})};
    let remote=await request(api+'recommend',post({...payload,delivery:'job'},life.signal));
    if(typeof remote?.jobId==='string'){
     if(!isLive()){
      void request(api+'recommend-cancel',post({jobId:remote.jobId},signal)).catch(()=>{});return;
     }
     runningJob=remote.jobId;
     while(remote?.jobId===runningJob&&isLive()){
      const progress=remote.progress;
      note.textContent=progress?.phase==='draft'
       ?'2/2 추천안 만드는 중 · '+Number(progress.completed||0)+' / '+amount
       :'1/2 태그 조합 설계 중…';
      await delay(1600,life.signal);
      remote=await request(api+'recommend-progress',post({jobId:runningJob},life.signal));
     }
    }
    if(!isLive())return;
    const response=normalizeRecommendationBatch(remote,adapter.formVersion,nextFields,amount,adapter.submissionSchema);
    if(!isLive())return;
    if(typeof adapter.prepare==='function'){
     for(const row of response.candidates){
      row.request=await adapter.prepare(row.request,{batchId:response.batchId,candidateId:row.id});
     }
    }
    if(!isLive())return;
    batch=response;fields=nextFields;input={...base,tags:free,instructions:initialInstructions};draw();
    note.textContent=amount+'개 추천안을 받았어요.';
   }catch(error){
    if(isLive()){
     note.textContent=typeof error?.message==='string'&&/[가-힣]/u.test(error.message)?error.message:'추천을 받지 못했어요. 추천 서비스와 Codex 연결을 확인해 주세요.';
     void refreshStatus();
    }
   }finally{runningJob=null;if(isLive())lock(false);}
  }
  form.addEventListener('submit',event=>{event.preventDefault();void run();});
  function record({batchId,candidates},id,filters=selected){
   const seenCandidateIds=candidates.filter(row=>matchesRecommendation(row.display,filters)).map(row=>row.id);
   if(!seenCandidateIds.includes(id))seenCandidateIds.push(id);
   // Learning failure must not re-open a request already accepted by NGS.
   return request(api+'selection',post({batchId,candidateIds:[id],seenCandidateIds},signal)).catch(()=>null);
  }
  async function send(ids,{single=false,changes}={}){
   if(busy||!batch||!isLive())return;
   lock(true);
   const snapshot=batch;let accepted=0,failed=0,unlearned=0,edited=0;
   try{
    for(const id of ids){
     if(!isLive())break;
     const row=snapshot.candidates.find(item=>item.id===id);if(!row||states.get(id)?.accepted)continue;
     const prior=states.get(id);
     try{
      // An uncertain transport failure retries with the exact same values and candidate identity.
      const values=prior?.pending??changes??row.request;
      states.set(id,{pending:values});
      note.textContent='정식 요청 접수 중… '+(accepted+failed+1)+' / '+ids.length;
      const receipt=await adapter.submit(values,{batchId:snapshot.batchId,candidateId:id});
      if(!receipt)throw Error('접수 응답을 확인하지 못했어요.');
      const modified=materialChange(row,values);
      states.set(id,{accepted:true,values,modified});checked.delete(id);accepted++;
      if(single&&modified)edited++;
      else if(single&&!(await record(snapshot,id)))unlearned++;
     }catch(error){
      failed++;const waiting=!error?.definitive;
      states.set(id,{...(waiting?states.get(id):{}),error:typeof error?.message==='string'&&/[가-힣]/u.test(error.message)
       ?error.message:waiting?'접수 미확인 · 같은 내용으로 다시 확인':'접수 거절 · 내용을 확인하고 다시 요청'});
     }
    }
    if(!isLive())return;
    draw();
    note.textContent='접수 '+accepted+'건'+(failed?' · 미접수/확인 필요 '+failed+'건':'')+
      (edited?' · 수정한 안은 원래 안의 취향으로 기록하지 않았어요.':'')+
      (unlearned?' · 선호 기록을 확인하지 못했어요.':'');
   }finally{if(isLive())lock(false);}
  }
  function closeReview(){
   if(!reviewDialog)return;
   const {popup,source}=reviewDialog;
   reviewDialog=null;popup.close();popup.remove();
   if(source.isConnected)source.focus({preventScroll:true});
  }
  function edit(row,source){
   if(busy||reviewDialog||refineDialog)return;
   const existing=states.get(row.id),accepted=!!existing?.accepted;
   const editable=!accepted&&existing?.pending===undefined;const draft=existing?.values??existing?.pending??row.request;
   const popup=el('dialog');popup.className='npc-one-stop-dialog design-recommendation-review';
   popup.setAttribute('aria-label','개별 요청 검토');
   const head=el('header'),heading=el('h2',row.display.title+' · 정식 요청 검토');
   head.append(heading);
   const pane=el('form');pane.className='one-stop-intake';
   pane.append(designSummary(row.display));
   const panel=el('fieldset');const inputs=[];
   for(const field of fields){
    const value=draft[field.key];
    if(field.recommendable&&editable){
     const {control,read}=editor(field,value);panel.append(labelled(field.label,control));inputs.push([field.key,read]);
    }else if(value!==undefined&&value!==''){
     const shown=field.options?.find(option=>option.value===value)?.label??String(value);
     panel.append(el('p',field.label+': '+shown));
    }
   }
   const error=el('p');error.setAttribute('role','alert');
   if(typeof row.display.direction==='string'&&row.display.direction)pane.append(el('p','디자인 방향: '+row.display.direction));
   pane.append(panel,error);
   if(!accepted){
    const enter=el('button',editable?'정식 요청 보내기':'기존 접수 다시 확인');enter.type='submit';pane.append(enter);
   }
   pane.append(btn('검토 닫기',closeReview));
   pane.addEventListener('submit',event=>{
    event.preventDefault();if(accepted||busy||!pane.reportValidity())return;
    try{const changes=editable?{...draft,...recommendationValues(
      fields.map(field=>field.recommendable?field:{...field,value:draft[field.key]}),
      Object.fromEntries(inputs.map(([key,read])=>[key,read()])))}:draft;
     closeReview();void send([row.id],{single:true,changes});}
    catch(failure){error.textContent=failure.message;}
   });
   popup.append(head,pane);owner.append(popup);reviewDialog={popup,source};
   popup.addEventListener('cancel',event=>{event.preventDefault();closeReview();});
   popup.showModal();heading.tabIndex=-1;heading.focus();
  }
  function draw(){
   result.replaceChildren();if(!batch)return;
   if(Array.isArray(batch.preserved)&&batch.preserved.length){
    result.append(el('p','유지할 요소: '+batch.preserved.filter(value=>typeof value==='string').join(' · ')));
   }
   const tagGroups=recommendationTagGroups(batch.candidates,batch.recommendedTags);
   const tagRanks=new Map(tagGroups.recommended.map((tag,index)=>[tag,index+1]));
   const filters=el('div');filters.className='design-recommendation-filter-panel';
   const summary=el('p');summary.setAttribute('role','status');
   const remaining=batch.candidates.filter(row=>!states.get(row.id)?.accepted);
   const controls=el('div');controls.className='design-recommendation-actions';
   function confirm(ids,{all=false}={}){
    if(busy||!ids.length)return;
    controls.replaceChildren(el('span',(all?'필터와 관계없이 미접수 추천안 ':'체크한 추천안 ')+ids.length+'건을 정식 요청할까요?'),
     btn(all?'전체 요청 확인':'선택 요청 확인',()=>void send(ids,{single:!all&&ids.length===1})),btn('취소',draw));
   }
   for(const [label,tags] of [['추천 태그',tagGroups.recommended],['기타 태그',tagGroups.other]]){
    const grid=el('div');grid.className='design-recommendation-filters';grid.setAttribute('role','group');grid.setAttribute('aria-label',label);
    grid.append(el('strong',label));
    for(const tag of tags){
     const key='tag:'+tag;
     const choice=el('input');choice.type='checkbox';choice.checked=selected.has(key);
     choice.addEventListener('change',()=>{if(choice.checked)selected.add(key);else selected.delete(key);drawRows();});
     const label=labelled(tag,choice);if(tagRanks.has(tag))label.dataset.tagRank=String(tagRanks.get(tag));grid.append(label);
    }
    if(!tags.length)grid.append(el('span','없음'));
    filters.append(grid);
   }
   const frame=el('div');frame.className='design-recommendation-table-wrap';
   result.append(filters,summary,controls,frame);
   function drawRows(){
    const visible=batch.candidates.filter(row=>matchesRecommendation(row.display,selected));
    const eligible=visible.filter(row=>!states.get(row.id)?.accepted);
    const chosen=remaining.filter(row=>checked.has(row.id));
    summary.textContent='표시 '+visible.length+' / '+batch.candidates.length+'개 · 선택 '+chosen.length+'개'+
     (chosen.some(row=>!eligible.includes(row))?' (숨겨진 항목 포함)':'');
    const sendChecked=btn('선택 '+chosen.length+'건 요청',()=>confirm(chosen.map(row=>row.id)));
    sendChecked.disabled=!chosen.length;
    const sendAll=btn('전체 '+remaining.length+'건 요청',()=>confirm(remaining.map(row=>row.id),{all:true}));
    sendAll.disabled=!remaining.length;controls.replaceChildren(sendChecked,sendAll);
    frame.replaceChildren();
    if(!visible.length){frame.append(el('p','선택한 조건에 맞는 추천안이 없어요.'));return;}
    const table=el('table');table.className='design-recommendation-table';table.setAttribute('aria-label','목적별 추천안');
    const head=el('thead'),heading=el('tr'),allCell=el('th');
    const allCheck=el('input');allCheck.type='checkbox';allCheck.disabled=!eligible.length;
    allCheck.setAttribute('aria-label','표시 중인 추천안 전체 선택');
    allCheck.checked=eligible.length>0&&eligible.every(row=>checked.has(row.id));
    allCheck.indeterminate=!allCheck.checked&&eligible.some(row=>checked.has(row.id));
    const allLabel=labelled('전체 선택',allCheck);allLabel.prepend(allCheck);allCell.append(allLabel);allCell.scope='col';
    allCheck.addEventListener('change',()=>{
     for(const row of eligible)if(allCheck.checked)checked.add(row.id);else checked.delete(row.id);
     drawRows();frame.querySelector('thead input')?.focus({preventScroll:true});
    });
    heading.append(allCell);
    for(const value of ['태그','내용 요약','작업']){const th=el('th',value);th.scope='col';heading.append(th);}
    head.append(heading);table.append(head);
    const groups=new Map();
    for(const row of visible){
     const purpose=row.display.filters.purpose;
     const group=typeof purpose==='string'&&purpose.trim()?purpose.trim():strategyLabels[row.display.filters.strategy]??'추천안';
     if(!groups.has(group))groups.set(group,[]);groups.get(group).push(row);
    }
    for(const [group,rows] of groups){
     const body=el('tbody'),divider=el('tr'),caption=el('th',group+' · '+rows.length+'개');
     divider.className='design-recommendation-group';caption.colSpan=4;caption.scope='rowgroup';divider.append(caption);body.append(divider);
     for(const row of rows){
      const tr=el('tr');tr.dataset.recommendationId=row.id;
      const status=states.get(row.id);const checkCell=el('td'),choice=el('input');
      choice.type='checkbox';choice.disabled=!!status?.accepted;choice.checked=checked.has(row.id);
      choice.setAttribute('aria-label',row.display.title+' 선택');
      choice.addEventListener('change',()=>{
       if(choice.checked)checked.add(row.id);else checked.delete(row.id);
       drawRows();for(const node of frame.querySelectorAll('tr[data-recommendation-id]')){
        if(node.dataset.recommendationId===row.id){node.querySelector('input')?.focus({preventScroll:true});break;}
       }
      });checkCell.append(choice);
      const tagCell=el('td'),tagsForRow=row.display.tags.slice(0,tagLimit);
      if(!tagsForRow.length)tagCell.textContent='–';
      for(const tag of tagsForRow){
       const chip=el('span','#'+tag);chip.className='design-recommendation-hashtag';
       if(tagRanks.has(tag)){chip.dataset.tagRank=String(tagRanks.get(tag));chip.title='추천 태그 '+tagRanks.get(tag)+'순위';}
       tagCell.append(chip);
      }
      const summaryCell=el('td');summaryCell.append(el('strong',row.display.title),designSummary(row.display));
      const actions=el('td'),icons=el('div');icons.className='design-recommendation-row-actions';
      if(status?.accepted)actions.append(el('span','접수됨'));
      else if(status?.error)actions.append(el('p',status.error));
      icons.append(iconButton('상세보기','detail',event=>edit(row,event.currentTarget)),
       iconButton('추가 추천','refine',event=>refine(row,event.currentTarget)));
      actions.append(icons);
      tr.append(checkCell,tagCell,summaryCell,actions);body.append(tr);
     }
     table.append(body);
    }
    frame.append(table);
   }
   drawRows();
  }
  dialog.showModal();notes.focus();
 }
 return {button:trigger,close:dispose};
}
