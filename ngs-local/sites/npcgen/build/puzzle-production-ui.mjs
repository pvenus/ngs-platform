import {decorationsLoader,propImageVariantArt} from './assembly-sprite-layout.mjs';
import {mapDecorPinKey} from './map-contract.mjs';
import {fileUpdateSchema,fileUpdateType,validFileUpdate} from './file-update-envelope.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {mapStartRoot} from './map-start-contract.mjs';
import {puzzleAssetRoles,puzzleDesigns,puzzleRecipeTarget,validPuzzleRecipe,stablePuzzleData} from './puzzle-production-contract.mjs';

const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const b=(text,f)=>{const n=el('button',text);n.type='button';n.onclick=f;return n;};
const label=(title,input)=>{const n=el('label',title+' ');n.append(input);return n;};
const qs=(projectId,p={})=>new URLSearchParams({projectId,...p});
function dropdown(options,value,f){
 const n=el('select');
 for(const [id,title] of options){const o=el('option',title);o.value=id;n.append(o);}
 n.value=value??'';n.onchange=()=>f(n.value);return n;
}
function box(...children){const n=el('div');n.style.cssText='display:flex;gap:.65rem;align-items:center;flex-wrap:wrap;margin:.6rem 0';n.append(...children);return n;}
const cataloguePath=projectId=>'/api/map-start?'+qs(projectId,{puzzles:'1'});
export const readPuzzleProduction=(request,projectId,signal)=>request(cataloguePath(projectId),{signal}).then(r=>r.puzzleRecipes??null);

export async function mountPuzzleProduction({items,tools,detail,projectId,request,submit,signal}){
 const content=el('section'),status=el('p','제작한 퍼즐과 프랍 목록을 불러오고 있어요.');
 status.setAttribute('role','status');detail.replaceChildren(el('h3','퍼즐 제작'),status,content);
 let head,props=[],draft,dirty=false,pending,sending=false,refreshTimer,retry;
 const media=decorationsLoader(request,projectId);
 try{
  const rows=await Promise.all([readPuzzleProduction(request,projectId,signal),request('/api/prop-workspace?'+qs(projectId),{signal})]);
  if(signal?.aborted)return;
  [head]=rows;props=rows[1].props??[];
 }catch(e){if(!signal?.aborted)status.textContent='퍼즐 제작 목록을 읽지 못했어요. '+e.message;return;}
 signal?.addEventListener('abort',()=>clearTimeout(refreshTimer),{once:true});
 const say=message=>{status.textContent=message;};
 const fresh=()=>{
  if(dirty&&!window.confirm('저장하지 않은 리소스 연결을 닫을까요?'))return;
  const design=puzzleDesigns[0],key='puzzle-'+crypto.randomUUID();
  draft={id:key,title:'',design:{id:design.id,revision:design.revision},
   resources:Object.fromEntries(Object.keys(puzzleAssetRoles).map(k=>[k,{on:null,off:null}]))};
  dirty=true;say('설계도를 고르고 실제 그래픽을 연결하세요. 맵 배치와 효과 수치는 여기서 수정하지 않아요.');render();
 };
 const open=row=>{
  if(dirty&&!window.confirm('저장하지 않은 리소스 연결을 닫을까요?'))return;
  draft=structuredClone(row);dirty=false;say('게시된 제작 퍼즐 r'+head.revision+'을 열었어요.');render();
 };
 async function verify(){
  if(!pending||signal?.aborted)return;
  try{
   const latest=await readPuzzleProduction(request,projectId,signal);
   if(signal?.aborted)return;
   if(latest?.revision>pending.previous){
    const completed=stablePuzzleData(latest.content)===pending.canonical;
    const selected=draft?.id;
    head=latest;pending=null;
    if(completed){dirty=false;draft=head.content.recipes.find(r=>r.id===selected);say('퍼즐 제작이 게시됐어요. 조립 플레이에서 가져올 수 있어요.');}
    else say('다른 변경이 먼저 게시됐어요. 이 편집 내용은 남겼습니다.');
    render();return;
   }
  }catch{}
  if(!signal?.aborted)refreshTimer=setTimeout(verify,3500);
 }
 async function publish(remove=false){
  if(!submit||sending||pending||!draft)return;
  if(!remove&&!validPuzzleRecipe(draft)){say('이름과 필수 그래픽 연결을 확인하세요.');return;}
  if(remove&&!window.confirm('제작 목록에서 이 퍼즐만 제거할까요? 이미 조립한 맵은 저장된 퍼즐을 유지해요.'))return;
  const recipes=(head?.content.recipes??[]).filter(r=>r.id!==draft.id);
  if(!remove)recipes.push(structuredClone(draft));
  const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:mapStartRoot,path:puzzleRecipeTarget,kind:'metadata'},
   expected:{revision:head?.revision??0,officialRequestId:head?.officialRequestId??null},content:{recipes}};
  if(!validFileUpdate(payload)){say('제작 카탈로그의 저장 규격을 확인하세요.');return;}
  const key=stablePuzzleData(payload);
  if(retry?.key!==key)retry={key,id:'puzzle-production:'+crypto.randomUUID()};
  sending=true;render();
  try{
   const r=await submit({requestType:fileUpdateType,idempotencyKey:retry.id,payload}),data=await r.json();
   if(!isQueuedRequest(r,data))throw Error('공식 저장 요청이 접수되지 않았어요.');
   pending={previous:payload.expected.revision,canonical:stablePuzzleData(payload.content)};
   say('공식 저장 요청 접수. 게시를 확인하는 중이에요.');void verify();
  }catch(e){say(e.message);}
  finally{sending=false;if(!signal?.aborted)render();}
 }
 function asset(p){
  const n=el('span');if(!p)return n;
  void media.load([{prop:p}]).then(cache=>{
   if(signal?.aborted)return;
   const source=cache.get(mapDecorPinKey(p));
   const frame=propImageVariantArt(source)?.pixel??source?.pixel;
   if(!frame){n.textContent='그래픽 미리보기 없음';return;}
   const img=el('img');img.alt='선택한 프랍 미리보기';img.src=frame.url;img.style.cssText='width:58px;height:58px;object-fit:contain';n.replaceChildren(img);
  });
  return n;
 }
 function render(){
  const make=b('새 퍼즐 제작',fresh);make.disabled=!submit||!!pending||sending;
  tools.replaceChildren(make);
  items.replaceChildren(...(head?.content.recipes??[]).map(row=>{
   const li=el('li'),button=b(row.title,()=>open(row));button.disabled=sending||!!pending;li.append(button);return li;
  }));
  if(!items.children.length)items.append(el('li','아직 게시된 제작 퍼즐이 없어요.'));
  if(!draft){content.replaceChildren(el('p','설계도에 리소스를 연결해 퍼즐을 만든 뒤, 조립 플레이에서 통째로 가져오세요.'));return;}
  const title=el('input');title.value=draft.title;title.maxLength=80;
  title.oninput=()=>{draft.title=title.value.trim();dirty=true;save.disabled=!submit||!!pending||sending||!validPuzzleRecipe(draft);};
  const design=box(label('퍼즐 이름',title),label('설계도',dropdown(puzzleDesigns.map(r=>[r.id,r.title]),draft.design.id,id=>{
   const d=puzzleDesigns.find(x=>x.id===id);draft.design={id:d.id,revision:d.revision};dirty=true;render();
  })));
  const slots=el('section');slots.append(el('h4','그래픽 리소스 연결'));
  const required=puzzleDesigns.find(d=>d.id===draft.design.id)?.required??[];
  for(const [role,name] of Object.entries(puzzleAssetRoles)){
   const row=box(el('strong',name+(required.includes(role)?' · ON 필수':'')));
   for(const [slot,labelText] of [['on','ON 그래픽'],['off','OFF 그래픽']]){
    const selected=draft.resources[role][slot];
    const choices=[['','연결 안 함'],...props.map(r=>[r.propId,r.title??r.propId])];
    if(selected&&!choices.some(c=>c[0]===selected.propId))choices.push([selected.propId,selected.propId+' · 고정됨']);
    const control=dropdown(choices,selected?.propId,v=>{
     const p=props.find(x=>x.propId===v);
     draft.resources[role][slot]=p?{propId:p.propId,revision:p.revision,sha256:p.sha256}:null;
     dirty=true;render();
    });
    control.disabled=sending||!!pending;row.append(label(labelText,control),asset(selected));
   }
   slots.append(row);
  }
  const save=b(pending?'게시 확인 중…':'제작 퍼즐 공식 저장',()=>void publish());
  save.disabled=!submit||!!pending||sending||!validPuzzleRecipe(draft);
  const remove=b('제작 목록에서 제거',()=>void publish(true));
  remove.disabled=!submit||!!pending||sending||!head?.content.recipes.some(r=>r.id===draft.id);
  content.replaceChildren(design,slots,box(save,remove));
 }
 say(head?'게시된 퍼즐 제작 목록 r'+head.revision:'새 제작 퍼즐을 만들 수 있어요.');render();
}
