export const mechanicKinds=['cut','paint','assemble','connect','kite-flight'];
export const mechanicLabels={'cut':'자르기','paint':'채색','assemble':'조립','connect':'연결','kite-flight':'연날리기'};
export function detachMechanics(content){
 if(!content)return {legacy:content,scenes:[],mounts:[]};
 const scenes=(content.puzzleScenes??[]).filter(s=>s.puzzle?.type==='mechanics');
 const {puzzleMounts:mounts=[],...rest}=content;
 if(scenes.length){
  rest.puzzleScenes=rest.puzzleScenes.filter(s=>s.puzzle?.type!=='mechanics');
  if(!rest.puzzleScenes.length)delete rest.puzzleScenes;
  const members=new Set(scenes.flatMap(s=>s.states.map(q=>q.id)));
  for(const key of ['mapArrivals','mapBindings'])if(Array.isArray(rest[key]))
   rest[key]=rest[key].filter(q=>!members.has(q.stateId));
 }
 return {legacy:rest,scenes,mounts};
}
export function attachMechanics(legacy,scenes=[],mounts=[]){
 return {...legacy,...(scenes.length?{puzzleScenes:[...legacy.puzzleScenes??[],...scenes]}:{}),...(mounts.length?{puzzleMounts:mounts}:{})};
}
export function openMechanicsEditor(doc,graph,commit,dialogues=[]){
 const draft=structuredClone(graph.mechanicsScenes??[]),mounts=structuredClone(graph.puzzleMounts??[]);
 const el=(tag,text)=>{const a=doc.createElement(tag);if(text!==undefined)a.textContent=text;return a;};
 const dialog=el('dialog'),form=el('section'),status=el('p');
 const uuid=prefix=>prefix+'-'+(prefix==='state'?doc.defaultView.crypto.randomUUID():doc.defaultView.crypto.randomUUID().replaceAll('-',''));
 const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
 const field=(title,control)=>{const l=el('label',title+' ');l.append(control);return l;};
 const input=(val,apply)=>{const c=el('input');c.value=val??'';c.oninput=()=>apply(c.value);return c;};
 const select=(values,val,apply)=>{const s=el('select');s.append(el('option','선택'));s.firstChild.value='';
  for(const [id,title] of values){const o=el('option',title);o.value=id;s.append(o);}
  if(val&&!values.some(([id])=>id===val)){const o=el('option',val+' (연결 확인)');o.value=val;s.append(o);}
  s.value=val??'';s.onchange=()=>apply(s.value);return s;
 };
 let parsers=[];
 const json=(value,apply)=>{const c=el('textarea');c.rows=4;c.value=JSON.stringify(value,null,2);
  parsers.push(()=>apply(JSON.parse(c.value)));return c;};
 const items=arr=>arr.map(o=>[o.id,o.title??o.id]);
 const host=items(graph.states.filter(s=>s.parentId));
 const props=items(graph.mapObjects?.props??[]);
 function render(){
  parsers=[];form.replaceChildren();
  for(const scope of draft){
   const p=scope.puzzle.params, box=el('fieldset'), states=items(scope.states);
   box.append(el('legend',scope.title),field('씬 ID',input(scope.id,v=>scope.id=v)),field('제목',input(scope.title,v=>scope.title=v)),
    field('진입',select(states,scope.entryStateId,v=>scope.entryStateId=v)),field('완료',select(states,scope.completionStateId,v=>scope.completionStateId=v)));
   const entry=scope.states.find(s=>s.id===scope.entryStateId);
   if(entry)box.append(field('진입 플레이 액터 프레임',select([['$default','조립 기본'],...items(graph.playerActorFrames??[])],
    entry.playerActorFrameId??'$default',v=>{if(v&&v!=='$default')entry.playerActorFrameId=v;else delete entry.playerActorFrameId;})));
   for(const state of scope.states){
    const row=el('div');row.append(field('상태 이름',input(state.title,v=>state.title=v)),
     btn('상태 삭제',()=>refresh(()=>{scope.states=scope.states.filter(s=>s!==state);})));
    box.append(row);
   }
   box.append(btn('상태 추가',()=>refresh(()=>scope.states.push({id:uuid('state'),title:'새 퍼즐 상태',x:200,y:180}))));
   const dialogueChoices=dialogues.map(d=>[d.key,d.title]);
   for(const binding of scope.dialogueBindings){
    const row=el('fieldset'),first=binding.lines[0],last=binding.lines.at(-1);
    const match=dialogues.find(d=>d.lines.some(l=>l.ref.dialogueId===first?.dialogueId&&l.ref.revision===first.revision&&l.ref.officialRequestId===first.officialRequestId));
    const source=select(dialogueChoices,match?.key,()=>range(false)),seat=el('div');
    function range(keep){
     const d=dialogues.find(x=>x.key===source.value);
     const choices=d?.lines.map(l=>[l.ref.lineId,l.label])??[];
     const save=()=>{const i=choices.findIndex(x=>x[0]===from.value),j=choices.findIndex(x=>x[0]===to.value);
      if(i>=0&&j>=i)binding.lines=d.lines.slice(i,j+1).map(x=>structuredClone(x.ref));};
     const from=select(choices,keep?first?.lineId:'',save),to=select(choices,keep?last?.lineId:'',save);
     seat.replaceChildren(field('시작 줄',from),field('끝 줄',to));
     if(!d)seat.append(el('span',first?'기존 대사 연결 유지 · 원본 리비전 확인':'연결한 스토리의 게시 대사를 선택하세요.'));
    }
    row.append(el('legend','대사 연결'),field('상태',select(states,binding.stateId,v=>binding.stateId=v)),
      field('표시 방식',select([['portrait','포트레이트'],['billboard','빌보드']],binding.presentation,v=>binding.presentation=v)),
      field('대사 원본',source),seat,btn('대사 연결 삭제',()=>refresh(()=>scope.dialogueBindings.splice(scope.dialogueBindings.indexOf(binding),1))));
    box.append(row);range(true);
   }
   box.append(btn('대사 연결 추가',()=>refresh(()=>scope.dialogueBindings.push({id:uuid('dialogue'),stateId:scope.entryStateId,trigger:'onEnter',presentation:'portrait',lines:[]}))));
   for(const e of p.propEffects??[]){
    const row=el('fieldset'),statesOfProp=el('span');
    const show=()=>{const known=(p.placements??[]).find(x=>x.placementId===e.placementId)?.states??[];
     statesOfProp.replaceChildren(field('도달할 프랍 상태',known.length?select(items(known),e.propState,v=>e.propState=v):input(e.propState,v=>e.propState=v)));};
    row.append(el('legend','프랍 상태 효과'),field('퍼즐 상태',select(states,e.stateId,v=>e.stateId=v)),
      field('배치 프랍',select(props,e.placementId,v=>{e.placementId=v;show();})),statesOfProp,
      btn('효과 삭제',()=>refresh(()=>p.propEffects.splice(p.propEffects.indexOf(e),1))));
    box.append(row);show();
   }
   box.append(btn('프랍 상태 효과 추가',()=>refresh(()=>(p.propEffects??=[]).push({stateId:scope.completionStateId,placementId:'',propState:''}))));

   for(const placement of p.placements??[]){
    const row=el('fieldset');row.append(el('legend','퍼즐 전용 프랍 배치'),
     field('배치 프랍',select(props,placement.placementId,v=>placement.placementId=v)),
     field('너비',input(placement.size.width,v=>placement.size.width=Number(v))),
     field('높이',input(placement.size.height,v=>placement.size.height=Number(v))),
     field('충돌',select([['none','없음'],['box','사각형']],placement.collision,v=>placement.collision=v)),
     field('시작 프랍 상태',select(items(placement.states),placement.initialState,v=>placement.initialState=v)),
     field('프랍 상태 목록 (JSON)',json(placement.states,v=>placement.states=v)),
     btn('배치 삭제',()=>refresh(()=>p.placements.splice(p.placements.indexOf(placement),1))));
    box.append(row);
   }
   box.append(btn('퍼즐 전용 프랍 배치 추가',()=>refresh(()=>(p.placements??=[]).push({
    placementId:'',size:{width:100,height:100},collision:'none',initialState:'available',
    states:[{id:'available',disabled:false}]}))));
   for(const m of p.mechanics){
    const row=el('div');
    row.append(field('퍼즐 동작 ID',input(m.id,v=>m.id=v)),field('종류',select(mechanicKinds.map(k=>[k,mechanicLabels[k]]),m.kind,v=>m.kind=v)),
      field('상태',select(states,m.stateId,v=>m.stateId=v)),field('배치 프랍',select(props,m.placementId,v=>m.placementId=v)),
      field('완료 신호',input(m.completedSignal,v=>m.completedSignal=v)),field('실패 신호',input(m.failedSignal,v=>{if(v)m.failedSignal=v;else delete m.failedSignal;})),
      field('설정 (JSON)',json(m.settings,v=>m.settings=v)),btn('동작 삭제',()=>refresh(()=>p.mechanics.splice(p.mechanics.indexOf(m),1))));
    box.append(row);
   }
   box.append(btn('동작 추가',()=>refresh(()=>p.mechanics.push({id:uuid('mechanic'),stateId:scope.entryStateId,placementId:'',kind:'cut',settings:{},completedSignal:'completed'}))));
   for(const edge of scope.transitions){
    const t=edge.trigger,row=el('div'),signals=p.mechanics.flatMap(m=>[m.completedSignal,m.failedSignal].filter(Boolean).map(s=>[JSON.stringify([m.id,s]),m.id+' · '+s]));
    row.append(field('출발 상태',select(states,edge.from,v=>edge.from=v)),field('도착 상태',select(states,edge.to,v=>edge.to=v)),
      field('전이 신호',select([['dialogue','대사 완료'],...signals],t?.type==='dialogue-complete'?'dialogue':t?.type==='puzzle-signal'?JSON.stringify([t.puzzleId,t.signal]):'',v=>{
        if(!v)delete edge.trigger;else if(v==='dialogue')edge.trigger={type:'dialogue-complete'};
        else{const [puzzleId,signal]=JSON.parse(v);edge.trigger={type:'puzzle-signal',puzzleId,signal};}
      })),btn('전이 삭제',()=>refresh(()=>scope.transitions.splice(scope.transitions.indexOf(edge),1))));box.append(row);
   }
   box.append(btn('전이 추가',()=>refresh(()=>scope.transitions.push({from:scope.entryStateId,to:scope.completionStateId}))),
    btn('퍼즐 씬 삭제',()=>refresh(()=>{draft.splice(draft.indexOf(scope),1);for(let i=mounts.length-1;i>=0;i--)if(mounts[i].puzzleSceneId===scope.id)mounts.splice(i,1);})));
   form.append(box);
  }
  for(const m of mounts){
   const row=el('fieldset');row.append(el('legend','퍼즐 씬 진입 연결'),field('연결 ID',input(m.id,v=>m.id=v)));
   for(const [key,title,choices] of [['puzzleSceneId','퍼즐 씬',items(draft)],['stateId','출발 상태',host],
    ['triggerProp','발동 프랍',props],['returnStateId','복귀 상태',host],['continuationStateId','이어서 진행할 상태',host]])
    row.append(field(title,select(choices,m[key],v=>m[key]=v)));
   row.append(btn('연결 삭제',()=>refresh(()=>mounts.splice(mounts.indexOf(m),1))));form.append(row);
  }
 }
 function refresh(apply){try{parsers.forEach(fn=>fn());apply();status.textContent='';render();}catch(e){status.textContent='JSON 입력 확인: '+e.message;}}
 dialog.append(el('h2','동작 퍼즐 씬'),status,form,
  btn('퍼즐 씬 추가',()=>refresh(()=>{const entry=uuid('state'),end=uuid('state');draft.push({
   id:uuid('puzzle-scene'),title:'동작 퍼즐',entryStateId:entry,completionStateId:end,
   states:[{id:entry,title:'진입',x:0,y:0},{id:end,title:'완료',x:220,y:0}],transitions:[],dialogueBindings:[],
   puzzle:{type:'mechanics',params:{mechanics:[]}}});})),
  btn('진입 연결 추가',()=>refresh(()=>mounts.push({id:uuid('mount'),puzzleSceneId:draft[0]?.id??'',stateId:'',triggerProp:'',returnStateId:'',continuationStateId:''}))),
  btn('적용',()=>refresh(()=>{commit(draft,mounts);dialog.close();})),btn('취소',()=>dialog.close()));
 doc.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});render();dialog.showModal();
}
