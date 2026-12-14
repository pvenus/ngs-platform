import {backgroundLayerFamily} from './background-layer-workspace-ui.mjs';
import {appendBackgroundImageReview,baseDepthAssets} from './background-layer-comparison-ui.mjs';
import {conceptMarkdown} from './local-concept-category-ui.mjs';
import {composeContentFlow,flowCatalogs,flowReadUrl,groupedFlowLinks,scopeStoryFlow,flowKey} from './content-flow-model.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {mountStoryWorkspace} from './story-workspace-ui.mjs';
import {readPropDesignOriginal} from './prop-document-ui.mjs';
import {mountCharacterDesign} from './character-design-ui.mjs';
import {groupNpcCenterPortraits,renderNpcPortraitPanel} from './local-npc-workspace-ui.mjs';
import {createCatalogLinkIcon,createCatalogRosterRow,setCatalogRosterCurrent} from './catalog-roster-edit.mjs';

const storyContentTabs=[['chapter','챕터'],['dialogue','대사'],['direction','연출']];
const characterContentTabs=[['plan','기획']];
const groupsOrder=['참조·원본','생성 당시 참조','하위 콘텐츠','독립 생성 결과','이 항목을 쓰는 곳'];
const labels={story:'스토리',chapter:'챕터',dialogue:'대사',direction:'연출 이미지',character:'캐릭터 개요',plan:'캐릭터 기획'};
const formalTypes={
 'story.generate':'스토리','story.derive':'챕터·대사','cinematic.source.generate':'연출 이미지','character.design':'캐릭터',
};
export async function mountContentFlow({detail,projectId,request,submit,signal,item,session,hosted=false,navigate,pollMs=14000}){
 const doc=detail.ownerDocument,win=doc.defaultView;
 const el=(tag,cls,text)=>{const x=doc.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
 const btn=(s,title=s)=>{const b=el('button','flow-control',s);b.type='button';b.title=title;b.setAttribute('aria-label',title);return b;};
 const q=(area,params={})=>{const p=new URLSearchParams({projectId,catalogArea:area});for(const [k,v] of Object.entries(params))if(v)p.set(k,v);return '/?'+p;};
 const shell=el('div','flow-page'),head=el('header','flow-toolbar'),status=el('p','flow-status');
 status.setAttribute('role','status');
 const chooser=el('select','flow-select');chooser.setAttribute('aria-label','보기 기준 스토리');
 const refresh=btn('새로고침'),zoomOut=btn('−','축소'),zoomIn=btn('+','확대'),reset=btn('100%','캔버스 위치와 확대 초기화');
 const resetFrames=btn('프레임 원위치');
 const tools=el('div','flow-tools');tools.append(refresh,zoomOut,reset,zoomIn,resetFrames);
 const actions=el('footer','flow-actions'),summary=el('div','flow-summary');
 actions.setAttribute('aria-label','콘텐츠 추가');
 const board=el('div','flow-board');board.tabIndex=0;board.setAttribute('aria-label','콘텐츠 연결 캔버스');
 const hint=el('p','flow-canvas-hint','휠 버튼을 누르고 끌면 판 이동 · 프레임 테두리 좌클릭으로 상세 보기, 좌클릭 드래그로 개별 이동 · 휠 스크롤·핀치로 확대');
 hint.id='flow-canvas-hint';board.setAttribute('aria-describedby',hint.id);
 const graphArea=el('div','flow-world');board.append(graphArea);
 const workspace=el('div','flow-workspace'),left=el('section','flow-workspace-overview');
 const inspector=el('aside','flow-inspector');inspector.id='flow-inspector';inspector.tabIndex=-1;
 inspector.setAttribute('aria-label','선택한 콘텐츠 상세');
 const divider=el('div','flow-divider');divider.tabIndex=0;divider.setAttribute('role','separator');
 divider.setAttribute('aria-orientation','vertical');divider.setAttribute('aria-label','상세 보기 너비 조절');
 divider.setAttribute('aria-controls',inspector.id);divider.setAttribute('aria-valuemin','35');divider.setAttribute('aria-valuemax','78');
 let paneWidth=64,dividerPointer=null;
 function setPaneWidth(value){
  paneWidth=Math.round(Math.max(35,Math.min(78,value)));
  workspace.style.setProperty('--flow-overview-share',paneWidth+'%');divider.setAttribute('aria-valuenow',String(paneWidth));
 }
 function measurePane(event){
  const rect=workspace.getBoundingClientRect();
  if(rect.width>0)setPaneWidth((event.clientX-rect.left)*100/rect.width);
 }
 divider.addEventListener('pointerdown',event=>{
  if(event.button!==0)return;
  event.preventDefault();divider.focus({preventScroll:true});dividerPointer=event.pointerId;
  try{divider.setPointerCapture(event.pointerId);}catch{}
  measurePane(event);
 },{signal});
 divider.addEventListener('pointermove',event=>{if(dividerPointer===event.pointerId)measurePane(event);},{signal});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])divider.addEventListener(type,event=>{
  if(dividerPointer===event.pointerId)dividerPointer=null;
 },{signal});
 divider.addEventListener('dblclick',()=>setPaneWidth(64),{signal});
 divider.addEventListener('keydown',event=>{
  const delta={ArrowLeft:-4,ArrowRight:4}[event.key];
  if(delta){event.preventDefault();setPaneWidth(paneWidth+delta);}
  else if(['Home','End'].includes(event.key)){event.preventDefault();setPaneWidth(event.key==='Home'?35:78);}
 },{signal});
 setPaneWidth(64);left.append(hint,board,actions);workspace.append(left,divider,inspector);
 const pendingArea=el('div','flow-pending');pendingArea.setAttribute('aria-live','polite');
 const label=el('label','flow-selector');label.append(el('span','','스토리 선택'),chooser);
 head.append(label,tools);shell.append(head,summary,pendingArea,status,workspace);detail.replaceChildren(shell);
 const state={},failures=new Set();
 const storageKey='ngs-flow-pending:'+projectId;
 let graph=composeContentFlow(state),selected=item??null,zoom=1,loading=false,timer,readAgain=false,drawer=null,stopWire=null,selectedDetail=null,detailTrigger=null,storyContentTab='chapter';
 let pending=[];
 const npcDetails=new Map();
 let portraitDispose;
 try{pending=JSON.parse(win.sessionStorage.getItem(storageKey)??'[]').filter(x=>typeof x?.id==='string'&&Number.isFinite(x?.since));}catch{}
 const putPending=()=>{try{win.sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}};
 function statusText(text){status.textContent=text;}
 let panX=0,panY=0;
 function paintCamera(){
  graphArea.style.transform=`translate(${panX}px,${panY}px) scale(${zoom})`;
  board.style.backgroundPosition=`${panX}px ${panY}px`;
  board.style.backgroundSize=`${16*zoom}px ${16*zoom}px`;
  reset.textContent=Math.round(zoom*100)+'%';
 }
 function updateZoom(value,x=board.clientWidth/2,y=board.clientHeight/2,toX=x,toY=y){
  const next=Math.max(.35,Math.min(2.5,value)),ratio=next/zoom;
  panX=toX-(x-panX)*ratio;panY=toY-(y-panY)*ratio;zoom=next;paintCamera();
 }
 function home(){panX=0;panY=0;zoom=1;paintCamera();}
 function selectStory(id,changeUrl=false){
  selected=id;storyContentTab='chapter';clearInspector();
  if(changeUrl){
   const url=navigate(id?{item:id}:{});
   win.history.replaceState(win.history.state,'',url);
  }
  render();home();
 }
 
 function iconButton(label,pathData){
  const b=btn('',label),ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),path=doc.createElementNS(ns,'path');
  b.classList.add('flow-icon-button');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');
  svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
  path.setAttribute('d',pathData);svg.append(path);b.append(svg);return b;
 }
 function card(node,{relation='',pins='',onOpen=openExpanded}={}){
  if(!node){
   const placeholder=el('article','flow-card');placeholder.append(el('span','flow-tag','게시본 없음'),el('strong','',relation),
    el('span','flow-card-meta','원본 자료를 확인할 수 없음'));return placeholder;
  }
  const row=el('button','flow-card flow-selectable-row');row.type='button';
  row.setAttribute('aria-controls',inspector.id);row.dataset.flowDetail=node.key;
  row.setAttribute('aria-pressed',String(selectedDetail===node.key));
  row.append(el('span','flow-tag',node.type+(node.revision?' · r'+node.revision:'')),el('span','flow-card-title',node.title));
  if(relation)row.append(el('span','flow-card-meta',relation));
  if(pins)row.append(el('span','flow-card-pin',pins));
  row.addEventListener('click',()=>onOpen(node,row),{signal});
  return row;
 }
 function addButton(kind,context){
  const b=btn('+ '+labels[kind]+' 추가',labels[kind]+' 추가');
  if(['dialogue','direction'].includes(kind)&&context?.chapters?.length===0){b.disabled=true;b.title='먼저 챕터를 게시해야 합니다.';}
  b.addEventListener('click',()=>void openIntake(kind,context),{signal});return b;
 }
 function renderPending(){
  const now=Date.now();pendingArea.replaceChildren();
  for(const row of pending.slice(0,8)){
   const time=now-row.since>10*60*1000?'아직 게시본을 확인하지 못함':'접수됨 · 게시 반영 대기';
   pendingArea.append(el('p','flow-pending-chip',row.label+' · '+time));
  }
 }
 const storyScope=()=>scopeStoryFlow(graph,selected?[flowKey('story',selected)]:[]);
 const ownChapters=(scope)=>[...scope].filter(k=>{const row=graph.nodes.get(k);return row?.kind==='chapter'&&row.raw.design?.story?.id===selected;});
 function render(){
  stopWire?.();stopWire=null;
  const root=selected?graph.nodes.get(flowKey('story',selected)):null,scope=storyScope(),chapters=ownChapters(scope);
  chooser.replaceChildren();
  const empty=el('option','','스토리 선택');empty.value='';chooser.append(empty);
  for(const node of graph.stories){const option=el('option','',node.title);option.value=node.id;chooser.append(option);}
  chooser.value=selected??'';
  summary.replaceChildren();actions.replaceChildren();graphArea.replaceChildren();
  if(submit&&session?.storyEnabled===true){
   actions.append(addButton('story',null));
   if(root){
    const context={root,current:root,chapters};
    actions.append(addButton('character',context));
   }
  }
  if(root){
   summary.append(el('span','',root.title),el('span','','챕터 '+chapters.length+'개'),el('span','','연결 콘텐츠 '+Math.max(0,scope.size-1)+'개'));
   renderStoryFrame(root,scope);
  }else graphArea.append(el('p','flow-empty',loading?'게시된 콘텐츠를 읽고 있습니다.':'선택할 스토리가 없습니다.'));
  renderPending();
 }
 function appendPropOriginal(container,node,label='원본',onRead){
  const status=el('p','flow-card-meta','게시된 '+label+' 이미지를 읽고 있습니다.');
  container.append(status);
  void readPropDesignOriginal(request,projectId,node.id,signal,{normalized:label==='변형'}).then(({url,title,normalizedUrl})=>{
   if(signal.aborted||!status.isConnected)return;
   const picture=el('img','flow-expanded-image');picture.alt=title+' '+label;picture.src=url;status.replaceWith(picture);
   onRead?.(normalizedUrl);
  },()=>{if(!signal.aborted&&status.isConnected)status.textContent='게시된 '+label+' 이미지를 읽지 못했습니다.';});
 }
 function inspectPropVariant(node,trigger){
  if(signal.aborted)return;
  clearInspector();selectedDetail=node.key;detailTrigger=trigger;
  trigger.setAttribute('aria-pressed','true');
  const header=el('header','flow-expanded-head'),title=el('h3','',node.title);
  const close=iconButton('상세 닫기','M6 6l12 12M18 6 6 18');
  const body=el('section','flow-prop-variant-inspection');
  header.append(title,close);inspector.replaceChildren(header,body);inspector.scrollTop=0;
  if(node.normalizedUrl){
   const picture=el('img','flow-expanded-image');picture.alt=node.title;picture.src=node.normalizedUrl;
   body.append(el('p','flow-card-meta','기본 후처리본 · 삭제할 수 없음'),picture);
  }else appendPropOriginal(body,node,'변형');
  close.addEventListener('click',()=>clearInspector(true),{once:true});
 }
 function propVariantRow(variant){
  const row=el('li');row.append(card(variant,{onOpen:inspectPropVariant}));return row;
 }
 function propVariantList(variants,panel){
  panel.replaceChildren();
  if(!variants.length){panel.append(el('p','flow-card-meta','게시된 변형 이미지가 없습니다.'));return;}
  const list=el('ul','flow-portrait-list');
  list.append(...variants.map(propVariantRow));
  panel.append(list);
 }
 function appendPublishedContent(copy,node){
  const row=node.raw,roles=row.script?.roles??[],beats=row.script?.beats??[];
  if(typeof row.markdown==='string'&&row.markdown.trim())copy.append(conceptMarkdown(row.markdown));
  if(roles.length){
   copy.append(el('h4','','등장인물'));
   const roster=el('ul');for(const role of roles)roster.append(el('li','',role.label+(role.description?' · '+role.description:'')));
   copy.append(roster);
  }
  if(beats.length){
   const roleNames=new Map(roles.map(x=>[x.id,x.label]));
   copy.append(el('h4','',node.kind==='dialogue'?'대사와 지문':'게시 원문'));
   for(const beat of beats){
    const block=el('div','flow-expanded-beat');
    if(beat.kind==='dialogue')block.append(el('strong','',roleNames.get(beat.roleId)??'대사'),el('p','story-copy',beat.text));
    if(beat.direction)block.append(conceptMarkdown(beat.direction));
    copy.append(block);
   }
  }
  if(node.kind==='prop')appendPropOriginal(copy,node);
  if(node.kind==='layer'){
   const image=backgroundPicture(row.assets?.find(a=>a.id==='original'),node.title+' 원본');
   if(image)copy.append(image);
  }
  if(node.kind==='direction'){
   const img=el('img','flow-expanded-image');img.alt=node.title;
   img.src='/api/story-workspace?'+new URLSearchParams({projectId,view:'directions',direction:node.id});
   copy.append(img);
  }
  if(['bgm','effect','voice','speech'].includes(node.kind)&&typeof row.url==='string'&&row.url.startsWith('/api/audio-workspace?')){
   const audio=el('audio','flow-expanded-audio');audio.controls=true;audio.preload='none';audio.src=row.url;copy.append(audio);
  }
  for(const [label,value] of [['설명',row.description],['설정',row.characterNotes],['프롬프트',row.prompt],
   ['구성',row.summary],['길이',Number.isFinite(row.durationSeconds)?row.durationSeconds+'초':null]]){
   if(typeof value==='string'&&value.trim())copy.append(el('h4','',label),el('p','story-copy',value));
  }
  if(!copy.childElementCount)copy.append(el('p','flow-card-meta','이 항목에서 공개된 본문은 없습니다.'));
  if(row.intent){
   const brief=el('details','flow-expanded-brief');brief.append(el('summary','','제작 요청'),el('p','story-copy',row.intent));copy.append(brief);
  }
 }
 const backgroundAssetUrl=sha256=>typeof sha256==='string'&&/^[a-f0-9]{64}$/u.test(sha256)?
  '/api/background-layers?'+new URLSearchParams({projectId,assetSha256:sha256}):null;
 function backgroundPicture(asset,title){
  const url=backgroundAssetUrl(asset?.sha256);if(!url)return null;
  const image=el('img','flow-expanded-image');image.alt=title;image.loading='lazy';image.src=url;
  return image;
 }
 function inspectBackground(node,set,trigger,{composite=false}={}){
  if(signal.aborted)return;
  clearInspector();
  detailTrigger=trigger;
  const header=el('header','flow-expanded-head'),meta=el('div'),actions=el('div','flow-story-heading-actions');
  meta.append(el('p','flow-tag',composite?'3단 레이어':'배경 원본'),el('h3','',set.title??node.title));
  const close=iconButton('상세 닫기','M6 6l12 12M18 6 6 18');
  actions.append(createCatalogLinkIcon(doc,'배경 레이어 열기',q('background-layers',{item:set.id,layerTab:composite?'base':'image'})),close);
  header.append(meta,actions);
  const body=el('section','flow-background-inspection');
  if(composite){
   const review=new AbortController();
   portraitDispose=()=>review.abort();
   appendBackgroundImageReview({owner:body,set,signal:AbortSignal.any([signal,review.signal]),assetUrl:backgroundAssetUrl,includeOriginal:false});
  }else{
   const image=backgroundPicture(set.assets?.find(a=>a.id==='original'),(set.title??node.title)+' · 원본');
   body.append(image??el('p','flow-card-meta','게시된 이미지를 찾을 수 없습니다.'));
  }
  inspector.replaceChildren(header,body);inspector.scrollTop=0;
  close.addEventListener('click',()=>clearInspector(true),{once:true});
 }
 function backgroundLayerList(node,panel){
  const family=backgroundLayerFamily(state.layer?.sets??[],node.raw,'base');
  const versions=family.rows.filter(set=>baseDepthAssets(set)?.every(asset=>backgroundAssetUrl(asset.sha256)));
  panel.replaceChildren();
  if(!versions.length){panel.append(el('p','flow-card-meta','게시된 3단 레이어가 없습니다.'));return;}
  const list=el('ul','flow-portrait-list flow-background-version-list');
  for(const set of versions){
   const title=set.id===family.source?.id?'기준 3단 레이어 · '+set.title:set.title;
   const row=createCatalogRosterRow(doc,{title,href:q('background-layers',{item:set.id,layerTab:'base'}),current:false});
   row.link.dataset.backgroundVersion=set.id;
   row.link.setAttribute('aria-controls',inspector.id);
   row.link.addEventListener('click',event=>{
    if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    inspectBackground(node,set,row.link,{composite:true});
    setCatalogRosterCurrent(row.link,true);
   },{signal});
   list.append(row.entry);
  }
  panel.append(list);
 }
 function clearInspector(restoreFocus=false){
  portraitDispose?.();portraitDispose=null;
  const trigger=detailTrigger;selectedDetail=null;detailTrigger=null;
  if(trigger?.matches('[data-flow-image-row]'))trigger.setAttribute('aria-pressed','false');
  for(const b of graphArea.querySelectorAll('[data-flow-detail]'))b.setAttribute('aria-pressed','false');
  for(const link of graphArea.querySelectorAll('[data-background-version][aria-current]'))setCatalogRosterCurrent(link,false);
  inspector.replaceChildren(el('h3','','상세 보기'),el('p','flow-card-meta','왼쪽에서 프레임 테두리나 항목을 선택하세요.'));
  inspector.scrollTop=0;
  if(restoreFocus&&trigger?.isConnected)trigger.focus({preventScroll:true});
 }
 function openExpanded(clicked,trigger){
  if(signal.aborted)return;
  clearInspector();
  const node=graph.nodes.get(clicked.key)??clicked;
  selectedDetail=node.key;detailTrigger=trigger;
  for(const b of graphArea.querySelectorAll('[data-flow-detail]'))b.setAttribute('aria-pressed',String(b.dataset.flowDetail===node.key));
  const header=el('header','flow-expanded-head'),title=el('h3','',node.title);
  const close=iconButton('상세 닫기','M6 6l12 12M18 6 6 18');
  const body=el('div','flow-expanded-body'),copy=el('section','flow-expanded-copy'),related=el('aside','flow-expanded-relations');
  title.id='flow-expanded-title';
  const headText=el('div');headText.append(el('p','flow-tag',node.type+(node.revision?' · r'+node.revision:'')),title);
  header.append(headText,close);body.append(copy,related);
  appendPublishedContent(copy,node);
  related.append(el('h4','','연결된 콘텐츠'));
  // Relationships stay in this single enlarged view, without changing canvas focus.
  const scope=storyScope(),groups=groupedFlowLinks(graph,node.key,scope);
  for(const name of groupsOrder){
   const group=groups.get(name);if(!group?.size)continue;
   related.append(el('h5','',name));const rows=el('ul');
   for(const link of group.values()){
    const label=[...link.labels].join(' · '),title=link.node?.title??'게시본 없음';
    const text=title+(label?' · '+label:'')+(link.pins.size?' · '+[...link.pins].join(' · '):'');
    const item=el('li');
    if(link.node){
     const disclosure=el('details','flow-expanded-related-item');
     disclosure.append(el('summary','',text));item.append(disclosure);
     disclosure.addEventListener('toggle',()=>{
      if(disclosure.open&&disclosure.childElementCount===1){
       const content=el('section','flow-expanded-related-copy');appendPublishedContent(content,link.node);disclosure.append(content);
      }
     });
    }else item.textContent=text;
    rows.append(item);
   }
   related.append(rows);
  }
  if(related.childElementCount===1)related.append(el('p','flow-card-meta','확인된 연결이 없습니다.'));
  inspector.replaceChildren(header,body);inspector.scrollTop=0;
  close.addEventListener('click',()=>clearInspector(true),{once:true});
 }
 function readNpcPortraits(npcId){
  if(!npcDetails.has(npcId)){
   const job=request('/api/npc-workspace?'+new URLSearchParams({projectId,npcId}),{signal}).then(data=>{
    if(data?.npc?.id!==npcId||!Array.isArray(data.portraits))throw Error('NPC_PORTRAITS_UNAVAILABLE');
    return data;
   }).catch(err=>{if(npcDetails.get(npcId)===job)npcDetails.delete(npcId);throw err;});
   npcDetails.set(npcId,job);
  }
  return npcDetails.get(npcId);
 }
 const poseLabels={representative:'대표',idle:'아이들',combat:'전투'};
 function characterImageInspector(title,trigger){
  clearInspector();detailTrigger=trigger;
  if(trigger.matches('[data-flow-image-row]'))trigger.setAttribute('aria-pressed','true');
  const header=el('header','flow-expanded-head'),caption=el('h3','',title);
  const close=iconButton('상세 닫기','M6 6l12 12M18 6 6 18');
  header.append(caption,close);
  const body=el('section','flow-portrait-detail');
  inspector.replaceChildren(header,body);inspector.scrollTop=0;
  close.addEventListener('click',()=>clearInspector(true),{once:true});
  return body;
 }
 function openPortrait(data,folder,trigger){
  const body=characterImageInspector(folder.name??poseLabels[folder.pose]??folder.pose,trigger);
  portraitDispose=renderNpcPortraitPanel(data,body,{signal,poses:new Map([[data.npc.id,folder.pose]]),detailOnly:true,display:'center'});
 }
 function inspectCharacterImage(node,trigger){
   const body=characterImageInspector(node.title+' 이미지',trigger);
   const image=representativeImage(node.id,'flow-expanded-image');
   if(image){body.append(image);return;}
   const status=el('p','flow-card-meta','포트레이트를 불러오는 중입니다.');body.append(status);
   void readNpcPortraits(node.id).then(data=>{
    if(signal.aborted||!body.isConnected)return;
    const folders=groupNpcCenterPortraits(data),folder=folders.find(x=>x.pose==='representative')??folders[0];
    if(!folder){status.textContent='게시된 포트레이트가 없습니다.';return;}
    status.remove();
    portraitDispose=renderNpcPortraitPanel(data,body,{signal,poses:new Map([[data.npc.id,folder.pose]]),detailOnly:true,display:'center'});
   },()=>{if(body.isConnected)status.textContent='포트레이트를 읽지 못했습니다.';});
 }
 function characterImageList(npcId,panel){
  panel.replaceChildren();
  if(!npcId){panel.append(el('p','flow-card-meta','연결된 NPC가 없습니다.'));return;}
  const list=el('ul','flow-portrait-list');
  const note=el('p','flow-card-meta','포트레이트를 불러오는 중입니다.');
  panel.append(note,list);
  void readNpcPortraits(npcId).then(data=>{
   if(signal.aborted||!note.isConnected)return;
   const folders=groupNpcCenterPortraits(data);
   if(!folders.length){note.textContent='게시된 포트레이트가 없습니다.';return;}
   note.remove();
   for(const folder of folders){
    const item=el('li'),control=el('button','flow-card flow-selectable-row');
    control.append(el('span','flow-card-title',folder.name??poseLabels[folder.pose]??folder.pose));
    control.type='button';control.dataset.flowImageRow='';control.setAttribute('aria-pressed','false');control.setAttribute('aria-controls',inspector.id);
    control.addEventListener('click',()=>openPortrait(data,folder,control),{signal});
    item.append(control);list.append(item);
   }
  }).catch(()=>{if(note.isConnected)note.textContent='포트레이트 목록을 읽지 못했습니다.';});
 }
 function representativeImage(npcId,className){
  const npc=(state.npc?.npcs??[]).find(x=>x.id===npcId&&!['deleted','archived'].includes(x.status));
  const sha256=npc?.representativePortraitSha256;
  if(typeof sha256!=='string'||! /^[a-f0-9]{64}$/u.test(sha256))return null;
  const image=el('img',className);
  image.alt=(npc.name??npcId)+' 대표 포트레이트';image.loading='lazy';
  image.src='/api/npc-workspace?'+new URLSearchParams({projectId,npcId,media:'portrait/representative/portrait',sha256});
  image.addEventListener('error',()=>image.replaceWith(el('p','flow-card-meta','대표 포트레이트를 읽지 못했습니다.')),{once:true,signal});
  return image;
 }
 function fixedRepresentative(npcId){
  const image=representativeImage(npcId);if(!image)return null;
  const figure=el('figure','flow-character-representative');
  figure.append(image);return figure;
 }
 function frameTabs({id,heading,definitions,active,onSelect,rowsByKind}){
  const inner=el('div','flow-story-content'),tabs=el('div','flow-story-tabs'),panel=el('section','flow-story-subframe');
  tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label',heading);
  panel.id=id+'-panel';panel.setAttribute('role','tabpanel');panel.tabIndex=0;
  inner.append(tabs,panel);
  const buttons=new Map();
  for(const [kind,label] of definitions){
   const tab=btn(rowsByKind.has(kind)?label+' '+rowsByKind.get(kind).length:label,label);
   tab.id=id+'-'+kind;tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel.id);
   tab.addEventListener('click',()=>activate(kind),{signal});
   tab.addEventListener('keydown',event=>{
    const order=definitions.map(([key])=>key),i=order.indexOf(kind);
    const next={ArrowLeft:order[(i+order.length-1)%order.length],ArrowRight:order[(i+1)%order.length],Home:order[0],End:order.at(-1)}[event.key];
    if(next){event.preventDefault();activate(next);buttons.get(next).focus();}
   },{signal});
   buttons.set(kind,tab);tabs.append(tab);
  }
  function activate(kind){
   for(const [key,button] of buttons){button.setAttribute('aria-selected',String(key===kind));button.tabIndex=key===kind?0:-1;}
   panel.setAttribute('aria-labelledby',buttons.get(kind).id);
   onSelect(kind,panel);
  }
  activate(active);return inner;
 }
 const frameStorage=id=>'ngs-flow-frame-positions:'+projectId+':'+id;
 function framePositions(id){
  try{
   const rows=JSON.parse(win.sessionStorage.getItem(frameStorage(id))??'[]');
   return new Map(rows.filter(([key,p])=>typeof key==='string'&&Number.isFinite(p?.x)&&Number.isFinite(p?.y)));
  }catch{return new Map();}
 }
 function bindFrame({node,frame,positions,story,redraw,onOpen=openExpanded}){
  const edge=el('span','flow-frame-perimeter');
  edge.dataset.flowFramePerimeter='';edge.setAttribute('aria-hidden','true');
  frame.prepend(edge);frame.dataset.flowFrame=node.key;
  frame.tabIndex=0;frame.setAttribute('role','group');
  frame.setAttribute('aria-label',node.title+' 프레임');
  frame.setAttribute('aria-keyshortcuts',onOpen?'Enter Space ArrowLeft ArrowRight ArrowUp ArrowDown Home':'ArrowLeft ArrowRight ArrowUp ArrowDown Home');
  if(onOpen)frame.setAttribute('aria-controls',inspector.id);
  let drag=null;
  const position=()=>positions.get(node.key)??{x:0,y:0};
  const draw=()=>{const {x,y}=position();frame.style.transform=`translate(${x}px,${y}px)`;redraw();};
  const persist=()=>{try{win.sessionStorage.setItem(frameStorage(story.id),JSON.stringify([...positions]));}catch{}};
  const set=(x,y)=>{positions.set(node.key,{x,y});draw();};
  const open=()=>onOpen?.(node,frame);
  draw();
  function onPerimeter(e){
   const target=e.target;
   if(!target?.closest||target.closest('[data-flow-frame]')!==frame||target.closest('a,button,input,select,label,textarea,summary,[role="button"],[role="tab"],[contenteditable]'))return false;
   if(target===edge)return true;
   const r=frame.getBoundingClientRect(),x=e.clientX,y=e.clientY;
   if(x<r.left||x>r.right||y<r.top||y>r.bottom)return false;
   // Work in screen pixels so the entire outline remains easy to grab at low zoom.
   return Math.min(x-r.left,r.right-x,y-r.top,r.bottom-y)<=Math.min(12,r.width/5,r.height/5);
  }
  frame.addEventListener('pointermove',e=>{
   if(!drag&&e.pointerType!=='touch')frame.classList.toggle('flow-frame-edge-hover',onPerimeter(e));
  },{signal});
  frame.addEventListener('pointerleave',()=>frame.classList.remove('flow-frame-edge-hover'),{signal});
  frame.addEventListener('pointerdown',e=>{
   if(drag||e.button!==0||!onPerimeter(e))return;
   e.stopPropagation();e.preventDefault();frame.focus({preventScroll:true});
   drag={id:e.pointerId,clientX:e.clientX,clientY:e.clientY,start:position(),zoom,moved:false};
   // The visible border is a narrow hit target, not the drag surface.
   // Track the gesture even if the browser retargets events to frame content.
   win.addEventListener('pointermove',track,{capture:true,signal});
   win.addEventListener('pointerup',finish,{capture:true,signal});
   win.addEventListener('pointercancel',finish,{capture:true,signal});
   win.addEventListener('blur',finish,{signal,once:true});
   try{frame.setPointerCapture(e.pointerId);}catch{}
  },{signal});
  function move(e){
   const dx=e.clientX-drag.clientX,dy=e.clientY-drag.clientY;
   if(!drag.moved&&Math.hypot(dx,dy)<5)return;
   drag.moved=true;frame.classList.add('flow-frame-drag');
   set(drag.start.x+dx/drag.zoom,drag.start.y+dy/drag.zoom);
  }
  function track(e){
   if(drag?.id!==e.pointerId)return;
   if(!edge.isConnected){finish();return;}
   e.stopPropagation();move(e);
  }
  function finish(e){
   if(!drag||e?.type!=='blur'&&e&&drag.id!==e.pointerId)return;
   win.removeEventListener('pointermove',track,true);
   win.removeEventListener('pointerup',finish,true);
   win.removeEventListener('pointercancel',finish,true);
   win.removeEventListener('blur',finish);
   const released=e?.type==='pointerup'&&edge.isConnected;
   if(released){e.stopPropagation();move(e);}
   const moved=drag.moved;drag=null;frame.classList.remove('flow-frame-drag');
   if(moved&&edge.isConnected)persist();else if(released&&!moved)open();
  }
  frame.addEventListener('keydown',e=>{
   if(e.target!==frame)return;
   const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   if(direction){
    e.preventDefault();const {x,y}=position(),step=e.shiftKey?56:16;set(x+direction[0]*step,y+direction[1]*step);persist();
   }else if(e.key==='Home'){
    e.preventDefault();positions.delete(node.key);draw();persist();
   }else if(onOpen&&(e.key==='Enter'||e.key===' ')){
    e.preventDefault();if(!e.repeat)open();
   }
  },{signal});
 }
 function renderStoryFrame(story,scope){
  const full=el('div','flow-story-frame-board'),frame=el('section','flow-peer-frame flow-story-frame');
  const head=el('header','flow-peer-heading flow-center');
  const fields=el('div');fields.append(el('span','flow-tag','스토리 · r'+story.revision),el('h3','',story.title));
  const positions=framePositions(story.id);let redrawConnected=()=>{};
  bindFrame({node:story,frame,positions,story,redraw:()=>redrawConnected()});head.append(fields);frame.append(head);
  const scoped=[...scope].map(k=>graph.nodes.get(k)).filter(Boolean);
  const records=new Map(storyContentTabs.map(([kind])=>[kind,scoped.filter(node=>node.kind===kind&&
    (kind==='direction'?node.raw.storyOwnerId===story.id:node.raw.design?.story?.id===story.id))]));
  function paintStoryTab(kind,panel){
   storyContentTab=kind;panel.dataset.storyContent=kind;
   if(kind==='chapter')panel.dataset.relationship='하위 콘텐츠';else delete panel.dataset.relationship;
   const rows=records.get(kind),label=labels[kind];
   const header=el('header','flow-group-heading');
   header.append(el('h4','',label+' 목록'));
   if(submit&&session?.storyEnabled===true)header.append(addButton(kind,{root:story,current:story,chapters:ownChapters(scope)}));
   panel.replaceChildren(header);
   if(rows.length){
    const stack=el('div','flow-story-card-list');
    for(const node of rows)stack.append(card(node));panel.append(stack);
   }else panel.append(el('p','flow-card-meta','게시된 '+label+'가 없습니다.'));
  }
  const inner=frameTabs({id:'flow-story-content',heading:'스토리 콘텐츠',definitions:storyContentTabs,
   active:storyContentTab,rowsByKind:records,onSelect:paintStoryTab});
  const pins=[...groupedFlowLinks(graph,story.key,scope).get('참조·원본')?.values()??[]]
   .filter(r=>['character','plan'].includes(r.node?.kind)||[...r.labels].some(label=>label.startsWith('캐릭터')));
  const pairs=[],characters=new Map();
  for(const ref of pins){
   const node=ref.node,parent=node?.kind==='plan'?graph.nodes.get(flowKey('character',node.raw.character?.base?.id)):node;
   if(!parent)continue;
   const entry=characters.get(parent.key)??{node:parent,overview:null,plans:[]};
   if(node.kind==='plan')entry.plans.push(ref);else entry.overview=ref;
   characters.set(parent.key,entry);
  }
  full.append(frame);
  if(characters.size)full.style.setProperty('--flow-character-count',String(characters.size));
  else full.classList.add('flow-story-only');
  let characterRow=0;
  for(const {node,overview,plans} of characters.values()){
   characterRow++;
   const target=el('section','flow-peer-frame flow-character-frame'),heading=el('header','flow-peer-heading');
   const label=el('div');label.append(el('span','flow-tag','캐릭터 · r'+node.revision),el('h3','',node.title));
   bindFrame({node,frame:target,positions,story,redraw:()=>redrawConnected()});
   heading.append(label);target.append(heading);
   if(!overview)target.append(el('p','flow-card-meta','기획만 참조됨'));
   else if(overview.pins.size)target.append(el('p','flow-card-pin',[...overview.pins].join(' · ')));
   const ownedPlans=scoped.filter(plan=>plan.kind==='plan'&&plan.raw.character?.base?.id===node.id);
   const pinnedPlans=new Map(plans.map(ref=>[ref.node.id,ref]));
   const context={root:story,current:node,chapters:ownChapters(scope)};
   target.append(frameTabs({id:'flow-char-'+node.id,heading:node.title+' 콘텐츠',definitions:characterContentTabs,
    active:'plan',rowsByKind:new Map([['plan',ownedPlans]]),onSelect:(kind,panel)=>{
     panel.classList.add('flow-character-plan-group');
     const bar=el('header','flow-group-heading');
     bar.append(el('h4','','기획 목록'));
     if(submit&&session?.storyEnabled===true)bar.append(addButton('plan',context));
     panel.replaceChildren(bar);
     if(!ownedPlans.length){panel.append(el('p','flow-card-meta','게시된 기획이 없습니다.'));return;}
     const stack=el('div','flow-story-card-list');
     for(const plan of ownedPlans){
      const pin=pinnedPlans.get(plan.id);
      stack.append(card(plan,{relation:pin?'이 스토리에 참조됨':'',pins:pin?[...pin.pins].join(' · '):''}));
     }
     panel.append(stack);
    }}));
   target.dataset.relationship='참조·원본';target.dataset.characterTarget=node.key;full.append(target);
   // Each edge is based on a stored overview pin or the pinned plan's exact parent ID.
   pairs.push({key:node.key,source:frame,target,index:characterRow-1,total:characters.size});
   const imageIds=node.raw.character?.imageNpcIds??[];
   if(imageIds.length){
    full.classList.add('flow-with-images');
    const column=el('div','flow-character-image-column');
    column.style.setProperty('--flow-pair-row',String(characterRow));
    target.style.setProperty('--flow-pair-row',String(characterRow));
    for(const [index,npcId] of imageIds.entries()){
     const npc=graph.nodes.get(flowKey('npc',npcId)),imageKey=node.key+':image:'+npcId;
     const imageFrame=el('section','flow-peer-frame flow-character-image-frame');
     imageFrame.dataset.characterImage=npcId;
     const name=npc?.title??'연결된 NPC를 찾을 수 없음',head=el('header','flow-peer-heading'),meta=el('div');
     meta.append(el('span','flow-tag',index===0?'캐릭터 이미지 · 대표':'캐릭터 이미지'),el('h3','',name));
     bindFrame({node:{key:imageKey,title:name+' 이미지'},frame:imageFrame,positions,story,
      redraw:()=>redrawConnected(),onOpen:npc?(_,trigger)=>inspectCharacterImage(npc,trigger):null});
     head.append(meta);imageFrame.append(head);
     const representative=fixedRepresentative(npcId);
     if(representative)imageFrame.append(representative);
     imageFrame.append(frameTabs({id:'flow-image-'+node.id+'-'+index,heading:name+' 이미지',
      definitions:[['image','이미지']],active:'image',rowsByKind:new Map(),
      onSelect:(_,panel)=>characterImageList(npcId,panel)}));
     column.append(imageFrame);
     pairs.push({key:imageKey,source:target,target:imageFrame,index,total:imageIds.length,image:true});
    }
    full.append(column);
   }
  }
  const backgrounds=[...new Set(story.raw.backgroundReferences??[])].map(id=>graph.nodes.get(flowKey('layer',id))).filter(Boolean);
  if(backgrounds.length){
   full.classList.add('flow-with-backgrounds');
   const column=el('div','flow-background-column');
   full.append(column);
   for(const [index,node] of backgrounds.entries()){
    const target=el('section','flow-peer-frame flow-background-frame'),header=el('header','flow-peer-heading'),meta=el('div');
    target.dataset.backgroundTarget=node.key;
    meta.append(el('span','flow-tag','배경'+(node.revision?' · r'+node.revision:'')),el('h3','',node.title));
    const original=node.raw.assets?.find(asset=>asset.id==='original');
    bindFrame({node,frame:target,positions,story,redraw:()=>redrawConnected(),onOpen:(record,trigger)=>inspectBackground(record,record.raw,trigger)});
    header.append(meta);target.append(header);
    const picture=backgroundPicture(original,node.title+' 원본');
    const figure=el('figure','flow-background-original');
    figure.append(picture??el('p','flow-card-meta','게시된 원본 이미지가 없습니다.'));
    target.append(figure,frameTabs({id:'flow-background-'+node.id,heading:node.title+' 레이어',
     definitions:[['three-layers','3단 레이어']],active:'three-layers',rowsByKind:new Map(),
     onSelect:(_,panel)=>backgroundLayerList(node,panel)}));
    column.append(target);
    pairs.push({key:node.key,source:frame,target,index,total:backgrounds.length,background:true});
   }
  }
  const propDocs=[...new Set(story.raw.propDocumentReferences??[])].map(id=>graph.nodes.get(flowKey('propDocument',id))).filter(Boolean);
  if(propDocs.length){
   const deck=el('div','flow-prop-deck');
   const heading=(target,node,key=node.key)=>{
    const header=el('header','flow-peer-heading'),meta=el('div');
    meta.append(el('span','flow-tag',node.type+(node.revision?' · r'+node.revision:'')),el('h3','',node.title));
    bindFrame({node:{...node,key},frame:target,positions,story,redraw:()=>redrawConnected(),onOpen:(_,trigger)=>openExpanded(node,trigger)});
    header.append(meta);target.append(header);
   };
   for(const [index,node] of propDocs.entries()){
    const lane=el('div','flow-prop-lane'),target=el('section','flow-peer-frame flow-prop-document-frame');
    target.dataset.propDocumentTarget=node.id;heading(target,node);lane.append(target);
    // A linked variant belongs to its source frame, not a second top-level frame.
    const ids=[...new Set((node.raw.propDocument?.imagePropIds??[]).map(id=>{
     const row=graph.nodes.get(flowKey('prop',id))?.raw;
     const source=(row?.familyProp??row?.sourceProp)?.propId;
     return source&&graph.nodes.has(flowKey('prop',source))?source:id;
    }))];
    pairs.push({key:node.key,source:frame,target,index,total:propDocs.length,propDocument:true});
    const images=el('div','flow-prop-images');
    for(const [imageIndex,id] of ids.entries()){
     const design=graph.nodes.get(flowKey('prop',id));
     if(!design)continue;
     const image=el('section','flow-peer-frame flow-prop-image-frame'),key=node.key+':'+design.key;
     image.dataset.propImageTarget=id;heading(image,design,key);
     const original=el('figure','flow-prop-original');image.append(original);
     const variants=(state.prop?.props??[]).filter(row=>(row.familyProp??row.sourceProp)?.propId===id)
      .map(row=>graph.nodes.get(flowKey('prop',row.propId))).filter(Boolean);
     let variantPanel,fixed;
     const drawVariants=()=>propVariantList(fixed?[fixed,...variants]:variants,variantPanel);
     image.append(frameTabs({id:'flow-prop-image-'+node.id+'-'+id,heading:design.title+' 변형 이미지',
      definitions:[['variants','변형 이미지']],active:'variants',rowsByKind:new Map(),
      onSelect:(_,panel)=>{variantPanel=panel;drawVariants();}}));
     appendPropOriginal(original,design,'원본',normalizedUrl=>{
      if(!normalizedUrl)return;
      fixed={key:key+':normalized',type:'기본 후처리본',title:'1024 × 1024 후처리본',normalizedUrl};
      const list=variantPanel.querySelector('ul.flow-portrait-list');
      if(list)list.prepend(propVariantRow(fixed));else drawVariants();
     });
     images.append(image);
     pairs.push({key,source:target,target:image,index:imageIndex,total:ids.length,propImage:true});
    }
    lane.append(images);deck.append(lane);
   }
   full.append(deck);
  }
  frame.append(inner);
  graphArea.append(full);
  if(!pairs.length)return;
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
  svg.classList.add('flow-story-reference-wire');svg.setAttribute('aria-hidden','true');
  for(const pair of pairs){
   pair.path=doc.createElementNS(ns,'path');
   if(pair.propDocument)pair.path.dataset.propDocumentReference=pair.key;
   else if(pair.propImage)pair.path.dataset.propImageReference=pair.key;
   else if(pair.image)pair.path.dataset.characterImageReference=pair.key;
   else if(pair.background)pair.path.dataset.backgroundReference=pair.key;
   else pair.path.dataset.characterReference=pair.key;
   svg.append(pair.path);
   const highlight=()=>pair.path.classList.add('is-highlighted');
   const clear=()=>pair.path.classList.remove('is-highlighted');
   pair.target.addEventListener('pointerenter',highlight,{signal});
   pair.target.addEventListener('pointerleave',clear,{signal});
   pair.target.addEventListener('focusin',highlight,{signal});
   pair.target.addEventListener('focusout',clear,{signal});
  }
  full.append(svg);
  function redraw(){
   if(!full.isConnected)return;
   const base=full.getBoundingClientRect();
   if(!base.width||!base.height)return;
   svg.setAttribute('viewBox','0 0 '+base.width+' '+base.height);
   pairs.forEach(({path,source,target,index,total})=>{
    const b=target.getBoundingClientRect(),a=source.getBoundingClientRect(),portion=(index+1)/(total+1);
    const horizontal=b.left>=a.right||b.right<=a.left||!(b.top>=a.bottom||b.bottom<=a.top);
    if(horizontal){
     const toRight=(b.left+b.right)>=(a.left+a.right);
     const x=(toRight?a.right:a.left)-base.left,ex=(toRight?b.left:b.right)-base.left;
     const y=a.top+a.height*portion-base.top,ey=b.top+b.height/2-base.top,mid=(x+ex)/2;
     path.setAttribute('d',`M${x} ${y} C${mid} ${y} ${mid} ${ey} ${ex} ${ey}`);
    }else{
     const toBottom=b.top>=a.bottom;
     const y=(toBottom?a.bottom:a.top)-base.top,ey=(toBottom?b.top:b.bottom)-base.top;
     const x=a.left+a.width*portion-base.left,ex=b.left+b.width/2-base.left,mid=(y+ey)/2;
     path.setAttribute('d',`M${x} ${y} C${x} ${mid} ${ex} ${mid} ${ex} ${ey}`);
    }
   });
  }
  redrawConnected=redraw;
  const observer=typeof win.ResizeObserver==='function'?new win.ResizeObserver(redraw):null;
  observer?.observe(full);observer?.observe(frame);
  for(const {target} of pairs)observer?.observe(target);
  win.addEventListener('resize',redraw);
  const raf=win.requestAnimationFrame(redraw);
  stopWire=()=>{observer?.disconnect();win.removeEventListener('resize',redraw);win.cancelAnimationFrame(raf);};
 }
 async function readCatalog(spec){
  let data=await request(flowReadUrl(spec,projectId));
  if(spec.path==='/api/audio-workspace'){
   const first=data,rows=[...(Array.isArray(first.results)?first.results:[])],seen=new Set();
   let cursor=first.nextCursor;
   while(typeof cursor==='string'&&/^a[12]\./u.test(cursor)&&!seen.has(cursor)&&seen.size<512&&!signal.aborted){
    seen.add(cursor);const response=await request(flowReadUrl(spec,projectId,{cursor}));rows.push(...(response.results??[]));cursor=response.nextCursor;
   }
   data={results:rows};
  }
  if(spec.key==='assembly'&&Array.isArray(data.assemblies)){
   const out=[];
   for(let i=0;i<data.assemblies.length;i+=4){
    const batch=await Promise.all(data.assemblies.slice(i,i+4).map(async row=>{
     try{return (await request(flowReadUrl(spec,projectId,{item:row.assemblyId}))).assembly??row;}catch{return row;}
    }));
    out.push(...batch);
   }
   data={assemblies:out};
  }
  return data;
 }
 function paintGraph(){
  graph=composeContentFlow(state);
  const priorSelection=selected;
  if(!graph.stories.some(n=>n.id===selected)){
   selected=graph.stories[0]?.id??null;if(selected!==priorSelection)clearInspector();
  }
  const found=new Set([...graph.nodes.values()].flatMap(n=>[n.requestId,n.id]).filter(Boolean));
  const unresolved=pending.filter(r=>!found.has(r.id));if(unresolved.length!==pending.length){pending=unresolved;putPending();}
  render();if(priorSelection!==selected)home();
 }
 function planRefresh(){
  clearTimeout(timer);
  if(pending.length&&doc.visibilityState!=='hidden'&&!signal.aborted)
   timer=setTimeout(()=>void refreshData(true),pollMs);
 }
 async function refreshData(onlyPending=false){
  if(signal.aborted)return;
  if(loading){readAgain=true;return;}
  loading=true;refresh.disabled=true;
  if(!onlyPending)npcDetails.clear();
  statusText(onlyPending?'게시된 결과를 확인하는 중…':'스토리와 콘텐츠 연결을 읽는 중…');
  try{
   const specs=onlyPending?flowCatalogs.filter(c=>['stories','characters','directions'].includes(c.key)):flowCatalogs;
   for(let pass=0;pass<specs.length&&!signal.aborted;pass+=4){
    await Promise.all(specs.slice(pass,pass+4).map(async spec=>{
     try{const data=await readCatalog(spec);if(!data||typeof data!=='object')throw Error('FLOW_CATALOG_FORMAT');state[spec.key]=data;failures.delete(spec.key);}
     catch{if(!signal.aborted)failures.add(spec.key);}
    }));
    if(!signal.aborted)paintGraph();
   }
   if(signal.aborted)return;
   statusText(failures.has('stories')?'스토리 목록을 읽지 못했습니다. 다시 조회해 주세요.':
    failures.size?'읽지 못한 카탈로그 '+failures.size+'개가 있습니다. 현재 확인된 연결만 보여줍니다.':'');
  }finally{
   loading=false;refresh.disabled=false;
   if(!signal.aborted){render();if(readAgain){readAgain=false;void refreshData();}else planRefresh();}
  }
 }
 async function remember(command,response){
  const receipt=await response.clone().json().catch(()=>null);
  if(!isQueuedRequest(response,receipt))return false;
  const source=hosted?'space':'local';
  const id='request.official.'+await sha256Hex(new TextEncoder().encode(JSON.stringify(['request.official.v1',source,projectId,receipt.queueId])));
  if(!pending.some(p=>p.id===id)){pending.unshift({id,label:command.payload?.title??formalTypes[command.requestType]??'콘텐츠 요청',since:Date.now()});putPending();}
  renderPending();void refreshData(true);return true;
 }
 function closeDrawer(){if(drawer?.open)drawer.close();}
 async function openIntake(kind,context){
  if(signal.aborted||!submit)return;
  if(drawer?.open){drawer.focus();return;}
  const panel=el('dialog','flow-intake');drawer=panel;
  const header=el('header','flow-intake-heading'),h=el('h3','',labels[kind]+' 정식 요청'),close=btn('닫기');
  h.id='flow-intake-title';panel.setAttribute('aria-labelledby',h.id);header.append(h,close);
  const module=el('div','flow-intake-module'),left=el('aside','flow-intake-list'),roster=el('ul'),tools=el('div'),content=el('div','flow-intake-content');
  left.append(tools,roster);module.append(left,content);panel.append(header,module);doc.body.append(panel);
  const ctrl=new AbortController(),life=AbortSignal.any([signal,ctrl.signal]);
  panel.addEventListener('close',()=>{ctrl.abort();panel.remove();if(drawer===panel)drawer=null;},{once:true});
  close.addEventListener('click',()=>panel.close(),{signal:life});
  const abort=()=>panel.close();signal.addEventListener('abort',abort,{once:true});
  ctrl.signal.addEventListener('abort',()=>signal.removeEventListener('abort',abort),{once:true});
  panel.showModal();
  const wrapped=async command=>{
   const response=await submit(command);
   if(response.status===202)void remember(command,response).then(ok=>{
    if(ok)win.setTimeout(()=>{if(panel.open)panel.close();},100);
   }).catch(()=>{statusText('요청은 접수됐지만 목록에서 결과를 자동 확인하지 못했습니다.');});
   return response;
  };
  const common={items:roster,detail:content,tools,projectId,request,submit:wrapped,signal:life};
  const parent=context?.root?.id,active=context?.current;
  const chapter=active?.kind==='chapter'?active.id:active?.kind==='dialogue'?active.raw.design?.chapter?.id:
   active?.kind==='direction'?active.raw.storyDirection?.storyId:context?.chapters?.length===1?graph.nodes.get(context.chapters[0])?.id:undefined;
  try{
   if(kind==='character'||kind==='plan'){
    await mountCharacterDesign({...common,item:kind==='plan'?active?.id:null,characterTab:kind==='plan'?'plan':'overview',contained:true,
     navigate:extra=>q('character-design',extra)});
   }else{
    await mountStoryWorkspace({...common,item:kind==='story'?null:parent,storyTab:kind==='story'?'story':kind,storyChapter:chapter,
     navigate:extra=>q('story',extra),contained:true});
   }
   if(life.aborted)return;
   const targets={story:'스토리 생성 요청',chapter:'챕터 버전 생성',dialogue:'대사 버전 생성',direction:'연출 이미지 버전 생성',character:'캐릭터 추가',plan:'기획 추가'};
   panel.querySelectorAll('button').forEach(b=>{if(b.getAttribute('aria-label')===targets[kind]&&!b.disabled)b.dataset.flowIntakeAdd='true';});
   panel.querySelector('button[data-flow-intake-add]')?.click();
  }catch{if(!life.aborted)content.replaceChildren(el('p','flow-empty','정식 요청 화면을 읽지 못했습니다.'));}
 }
 chooser.addEventListener('change',()=>selectStory(chooser.value||null,true),{signal});
 refresh.addEventListener('click',()=>void refreshData(),{signal});
 zoomIn.addEventListener('click',()=>updateZoom(zoom*1.18),{signal});zoomOut.addEventListener('click',()=>updateZoom(zoom/1.18),{signal});
 reset.addEventListener('click',home,{signal});
 resetFrames.addEventListener('click',()=>{
  if(!selected)return;
  try{win.sessionStorage.removeItem(frameStorage(selected));}catch{}
  render();
 },{signal});
 const pointers=new Map();
 function localPoint(e){const rect=board.getBoundingClientRect();return {x:e.clientX-rect.left,y:e.clientY-rect.top};}
 function metrics(){
  const [a,b]=pointers.values();if(!a)return null;
  return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(a.x-b.x,a.y-b.y)}:{...a,span:0};
 }
 board.addEventListener('pointerdown',e=>{
  const touch=e.pointerType==='touch';
  if((touch?e.target.closest('a,button,input,select,label'):e.button!==1)||pointers.size>=2)return;
  if(!touch)e.preventDefault();
  pointers.set(e.pointerId,localPoint(e));board.classList.add('flow-drag');
  try{board.setPointerCapture(e.pointerId);}catch{}
 },{signal});
 // The same middle-button gesture must keep panning when the cursor leaves the board.
 board.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();},{signal});
 win.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  e.stopPropagation();
  const before=metrics();pointers.set(e.pointerId,localPoint(e));const after=metrics();
  if(before.span>0&&after.span>0)updateZoom(zoom*after.span/before.span,before.x,before.y,after.x,after.y);
  else {panX+=after.x-before.x;panY+=after.y-before.y;paintCamera();}
 },{signal,capture:true});
 const endPan=e=>{
  if(!pointers.delete(e.pointerId))return;
  if(e.type==='pointerup')e.stopPropagation();
  if(!pointers.size)board.classList.remove('flow-drag');
 };
 for(const type of ['pointerup','pointercancel'])win.addEventListener(type,endPan,{signal,capture:true});
 win.addEventListener('blur',()=>{pointers.clear();board.classList.remove('flow-drag');},{signal});
 board.addEventListener('wheel',e=>{
  e.preventDefault();const {x,y}=localPoint(e),unit=e.deltaMode===1?16:e.deltaMode===2?board.clientHeight:1;
  updateZoom(zoom*Math.exp(-Math.max(-300,Math.min(300,e.deltaY*unit))*.0025),x,y);
 },{signal,passive:false});
 board.addEventListener('keydown',e=>{
  if(e.target!==board)return;
  const step=e.shiftKey?96:32;
  const delta={ArrowLeft:[step,0],ArrowRight:[-step,0],ArrowUp:[0,step],ArrowDown:[0,-step]}[e.key];
  if(delta){e.preventDefault();panX+=delta[0];panY+=delta[1];paintCamera();}
  else if(e.key==='Home'||e.key==='0'){e.preventDefault();home();}
  else if(e.key==='+'||e.key==='='){e.preventDefault();updateZoom(zoom*1.18);}
  else if(e.key==='-'){e.preventDefault();updateZoom(zoom/1.18);}
 },{signal});
 doc.addEventListener('visibilitychange',()=>{if(doc.visibilityState==='visible'&&pending.length)void refreshData(true);else clearTimeout(timer);},{signal});
 signal.addEventListener('abort',()=>{clearTimeout(timer);stopWire?.();closeDrawer();},{once:true});
 home();clearInspector();render();await refreshData();
}
