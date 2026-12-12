/** Shared edit-mode UI. The caller supplies an already-authorized single-item or batch intake. */
const el=(doc,tag,cls,text)=>{
 const node=doc.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;
 return node;
};

export async function submitCatalogSelections(rows,submitOne){
 const accepted=[],failed=[];
 for(const row of rows)try{await submitOne(row);accepted.push(row.id);}catch{failed.push(row.id);}
 return {accepted,failed};
}

const icons=Object.freeze({
 create:'M12 5v14M5 12h14',
 edit:'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z',
 refresh:'M20 4v5h-5m5 0a8 8 0 1 0 .5 5',
 previous:'m15 18-6-6 6-6',
 next:'m9 18 6-6-6-6',
});
function decorateIcon(control,label,shape){
 const doc=control.ownerDocument,ns='http://www.w3.org/2000/svg';
 const icon=doc.createElementNS(ns,'svg'),path=doc.createElementNS(ns,'path');
 for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'17',height:'17',fill:'none',stroke:'currentColor',
  'stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))icon.setAttribute(key,value);
 path.setAttribute('d',shape);icon.append(path);control.replaceChildren(icon);
 control.setAttribute('aria-label',label);control.title=label;
 return control;
}
export function styleCategoryCreate(control,label){
 control.classList.add('category-roster-button','category-roster-icon','category-roster-create');
 return decorateIcon(control,label,icons.create);
}
export function styleCategoryEdit(control){
 control.classList.add('category-roster-button','category-roster-icon');
 control.setAttribute('aria-pressed','false');
 return decorateIcon(control,'목록 편집',icons.edit);
}
export function styleCategoryMediaResize(control,label,downscale=false){
 control.classList.add('category-roster-button','category-roster-icon');
 return decorateIcon(control,label,downscale?'M12 4v13m-5-5 5 5 5-5M5 16v4h14v-4':'M12 17V4m-5 5 5-5 5 5M5 16v4h14v-4');
}
export function styleCategoryRefresh(control){
 control.classList.add('category-roster-button','category-roster-icon');
 return decorateIcon(control,'목록 새로고침',icons.refresh);
}
export function createCatalogRegenerateButton(doc,label,onClick,signal){
 const control=el(doc,'button','category-roster-button category-roster-icon');
 control.type='button';
 control.addEventListener('click',onClick,{signal});
 return decorateIcon(control,label,icons.refresh);
}
export function createCatalogLinkIcon(doc,label,href){
 const control=el(doc,'a','category-roster-button category-roster-icon');
 control.href=href;
 return decorateIcon(control,label,'M13 5h6v6m0-6-9 9m1-7H5v12h12v-6');
}
export function appendCatalogDetailAction(panel,button){
 if(!button)return;
 const actions=el(panel.ownerDocument,'div','category-roster-actions catalog-detail-panel-actions');
 actions.append(button);panel.append(actions);
}
export function appendCategoryRefresh(tools,href,{refresh,signal}={}){
 const control=el(tools.ownerDocument,refresh?'button':'a');
 if(refresh){
  control.type='button';
  control.addEventListener('click',async()=>{
   if(control.disabled||signal?.aborted)return;
   control.disabled=true;control.setAttribute('aria-busy','true');
   try{await refresh();}
   finally{control.disabled=false;control.removeAttribute('aria-busy');}
  },{signal});
 }else control.setAttribute('href',href);
 tools.append(styleCategoryRefresh(control));
 return control;
}
export function mountCategorySearch(items,query,label,signal){
 query.classList.add('npc-search','category-roster-search');
 query.setAttribute('aria-label',label);
 const previous=items.previousElementSibling;
 (previous?.classList.contains('catalog-roster-edit-status')?previous:items).before(query);
 signal?.addEventListener('abort',()=>query.remove(),{once:true});
 return query;
}

/** Shared list presentation. The category owns the order, labels and destinations. */
export function setCatalogRosterCurrent(link,current){
 if(current)link.setAttribute('aria-current','page');
 else link.removeAttribute('aria-current');
}
export function createCatalogRosterRow(doc,{title,subtitle,href,current=false}){
 const entry=el(doc,'li'),link=el(doc,'a','request-item npc-roster-entry');
 link.href=href;
 link.append(el(doc,'strong','',title));
 if(subtitle)link.append(el(doc,'span','meta',subtitle));
 setCatalogRosterCurrent(link,current);
 entry.append(link);
 return {entry,link};
}

const rosterPageSize=25;
export function paginateCatalogRoster(rows,requestedPage=null,selected=null){
 const total=Math.max(1,Math.ceil(rows.length/rosterPageSize));
 const index=rows.findIndex(row=>row.id===selected);
 const preferred=requestedPage??(index<0?1:Math.floor(index/rosterPageSize)+1);
 const number=Math.min(total,Math.max(1,preferred));
 return {number,total,rows:rows.slice((number-1)*rosterPageSize,number*rosterPageSize)};
}
export function mountCatalogRosterPager(search,{label='목록 페이지',changePage,selectAll,signal}){
 const doc=search.ownerDocument,bar=el(doc,'nav','concept-roster-pager'),count=el(doc,'output');
 bar.hidden=true;bar.setAttribute('aria-label',label);count.setAttribute('aria-live','polite');
 const control=(direction,name,delta)=>{
  const button=el(doc,'button','category-roster-button category-roster-icon');
  button.type='button';button.dataset.page=direction;
  decorateIcon(button,name,icons[direction]);
  button.addEventListener('click',()=>changePage(delta),{signal});
  return button;
 };
 const previous=control('previous','이전 페이지',-1),next=control('next','다음 페이지',1);
 if(selectAll)bar.append(selectAll);
 bar.append(previous,count,next);search.after(bar);
 signal?.addEventListener('abort',()=>bar.remove(),{once:true});
 return ({number,total,rows})=>{
  bar.dataset.empty=String(!rows.length);
  bar.hidden=!rows.length&&(!selectAll||selectAll.hidden);
  previous.disabled=number<=1;next.disabled=number>=total;
  count.textContent=number+' / '+total;
 };
}

/** Top-level catalog action row. Nested rosters opt in without changing delete rules. */
export function mountCategoryRosterToolbar(tools){
 const doc=tools.ownerDocument;
 const destructive=el(doc,'span','category-roster-delete'),actions=el(doc,'span','category-roster-actions');
 tools.classList.add('category-roster-toolbar');
 tools.replaceChildren(destructive,actions);
 tools.hidden=false;
 return {destructive,actions};
}

/** Standard catalog heading, accessible detail tabs and their content panel. */
export function mountCatalogDetailTabs(owner,{title,pages,active,href,idPrefix,label,signal,headingAction,referenceKeys,scrollByRow}){
 const doc=owner.ownerDocument,header=el(doc,'header','npc-detail-heading prop-detail-heading');
 if(title)header.append(el(doc,'h3',null,title));
 else if(headingAction)header.style.justifyContent='flex-end';
 if(headingAction){
  const actions=el(doc,'span','category-roster-actions');actions.append(headingAction);header.append(actions);
 }
 const tabs=el(doc,'nav','npc-detail-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label',label);
 const content=el(doc,'section','npc-tab-panel prop-tab-panel');content.id=idPrefix+'-tab-panel';content.tabIndex=0;
 content.setAttribute('role','tabpanel');content.setAttribute('aria-labelledby',idPrefix+'-tab-'+active);
 const groups=referenceKeys?[
  ['main',pages.flatMap(([key],index)=>referenceKeys.includes(key)?[]:[index])],
  ['references',pages.flatMap(([key],index)=>referenceKeys.includes(key)?[index]:[])]
 ]:null;
 const links=pages.map(([key,title],index)=>{
  const link=el(doc,'a',null,title);link.href=href(key);link.id=idPrefix+'-tab-'+key;link.setAttribute('role','tab');
  link.setAttribute('aria-controls',content.id);link.setAttribute('aria-selected',String(key===active));link.tabIndex=key===active?0:-1;
  link.addEventListener('keydown',event=>{
   const group=groups?.findIndex(([,indices])=>indices.includes(index));
   const indices=groups?.[group]?.[1]??pages.map((_,i)=>i);
   const place=indices.indexOf(index), last=indices.length-1;
   const other=groups?.[event.key==='ArrowUp'?group-1:group+1]?.[1];
   const target=event.key==='Home'?indices[0]:event.key==='End'?indices[last]:
    event.key==='ArrowLeft'?indices[(place+last)%indices.length]:
    event.key==='ArrowRight'?indices[(place+1)%indices.length]:
    event.key==='ArrowUp'||event.key==='ArrowDown'?other?.[Math.min(place,other.length-1)]??null:null;
   if(target!==null){event.preventDefault();links[target].click();}
  },{signal});
  return link;
 });
 const rails=new Map();
 if(groups){
  tabs.classList.add('catalog-detail-tab-rows');
  for(const [key,indices] of groups){
   if(!indices.length)continue;
   const rail=el(doc,'div','catalog-detail-tab-row');rail.dataset.catalogTabRow=key;
   rail.setAttribute('role','presentation');rail.append(...indices.map(i=>links[i]));tabs.append(rail);rails.set(key,rail);
   const remember=()=>scrollByRow?.set(key,rail.scrollLeft);
   rail.addEventListener('scroll',remember,{signal});
   rail.addEventListener('click',remember,{capture:true,signal});
  }
 }else tabs.append(...links);
 owner.replaceChildren(...(header.childElementCount?[header]:[]),tabs,content);
 for(const [key,rail] of rails){
  rail.scrollLeft=scrollByRow?.get(key)??0;
  const selected=rail.querySelector('[aria-selected=true]');
  if(selected){
   const itemBox=selected.getBoundingClientRect(),box=rail.getBoundingClientRect();
   if(itemBox.left<box.left)rail.scrollLeft+=itemBox.left-box.left;
   if(itemBox.right>box.right)rail.scrollLeft+=itemBox.right-box.right;
  }
 }
 return content;
}

/** Shared media list/detail structure. Category code mounts controls and renders media. */
export function mountCatalogMediaSplit(owner,{title,kind='cinematic-animation'}){
 const doc=owner.ownerDocument,split=el(doc,'section','cinematic-animation-split'),
  list=el(doc,'section','prop-surface cinematic-animation-list'),
  viewer=el(doc,'section','prop-surface cinematic-animation-preview');
 split.dataset.catalogMedia=kind;
 const bar=el(doc,'div','concept-category-heading'),tools=el(doc,'div'),
  rows=el(doc,'ul','prop-animation-list cinematic-versions');
 if(title)bar.append(el(doc,'h4','npc-media-heading',title));
 bar.append(tools);list.append(bar,rows);
 split.append(list,viewer);owner.append(split);
 return {split,list,viewer,tools,rows};
}

/** Standard list shell. Category adapters supply data and authorized actions only. */
export function mountCatalogRosterLayout({items,tools,signal,searchLabel,searchId,searchKey,searchMaxLength=120,paged=true,
 onChange,create,createLabel,refresh,refreshHref,deleteItem,canDelete,modalOwner,confirmDelete=false,deleteMessage,deleteSelection,selectionLabels,hideUnavailableEdit=false}){
 if(paged){
  items.classList.add('category-roster-page-items');
  signal?.addEventListener('abort',()=>items.classList.remove('category-roster-page-items'),{once:true});
 }
 const {destructive,actions}=mountCategoryRosterToolbar(tools);
 const add=create?.(actions);
 if(add){
  const disabledReason=add.disabled?add.title:'';
  actions.append(styleCategoryCreate(add,createLabel||add.getAttribute('aria-label')||add.title||'추가'));
  if(disabledReason)add.title=disabledReason;
 }
 const edit=mountCatalogRosterEdit({
  items,tools:actions,deleteTools:destructive,modalOwner,deleteItem,canDelete,confirmDelete,deleteMessage,deleteSelection,selectionLabels,signal,
 });
 if(!edit&&!hideUnavailableEdit){
  const unavailable=el(items.ownerDocument,'button','prop-control catalog-roster-edit-trigger');
  unavailable.type='button';unavailable.disabled=true;
  styleCategoryEdit(unavailable);
  unavailable.title='이 목록은 아직 선택 삭제를 지원하지 않습니다.';
  actions.append(unavailable);
  signal?.addEventListener('abort',()=>unavailable.remove(),{once:true});
 }
 if(refresh||refreshHref)appendCategoryRefresh(actions,refreshHref,{refresh,signal});
 const search=el(items.ownerDocument,'input');
 search.type='search';search.placeholder=searchLabel;
 if(searchMaxLength!==null)search.maxLength=searchMaxLength;
 if(searchId)search.id=searchId;
 if(searchKey)try{search.value=sessionStorage.getItem(searchKey)??'';}catch{}
 mountCategorySearch(items,search,searchLabel,signal);
 let pageNumber=null;
 const update=paged?mountCatalogRosterPager(search,{signal,selectAll:edit?.pageSelectAll(),changePage:delta=>{
  pageNumber+=delta;onChange();
 }}):null;
 search.addEventListener('input',()=>{
  if(searchKey)try{sessionStorage.setItem(searchKey,search.value);}catch{}
  pageNumber=1;onChange();
 },{signal});
 return {
  get query(){return search.value;},
  page(rows,selected){
   if(!update)return rows;
   const page=paginateCatalogRoster(rows,pageNumber,selected);
   pageNumber=page.number;update(page);return page.rows;
  },
  row({id,title,deleteTitle=title,expected,...options}){
   const row=createCatalogRosterRow(items.ownerDocument,{title,...options});
   edit?.decorate(row.entry,id,deleteTitle,expected);
   return row;
  },
  replace(children){
   items.replaceChildren(...children);edit?.refresh();
  },
 };
}

export function mountCatalogRosterEdit({items,tools,deleteTools,modalOwner=items.parentElement,deleteItem,canDelete=()=>true,confirmDelete=true,signal,deleteMessage,deleteSelection,selectionLabels={}}){
 if((typeof deleteItem!=='function'&&typeof deleteSelection!=='function')||!tools||!modalOwner||signal.aborted)return null;
 const doc=items.ownerDocument,selected=new Map(),boxes=new Map();
 let active=false,busy=false,opened=null,selectAllControl;
 const create=(...args)=>el(doc,...args);
 const controls=create('span','catalog-roster-edit-tools');
 const toggle=create('button','prop-control catalog-roster-edit-trigger');toggle.type='button';
 if(deleteTools)styleCategoryEdit(toggle);
 else{decorateIcon(toggle,'목록 편집',icons.edit);toggle.setAttribute('aria-pressed','false');}
 const remove=create('button','prop-control prop-animation-delete');remove.type='button';remove.hidden=true;if(deleteTools)remove.classList.add('category-roster-button');
 const notice=create('p','meta catalog-roster-edit-status');notice.hidden=true;notice.setAttribute('role','status');
 controls.append(toggle);(deleteTools??controls).append(remove);tools.append(controls);tools.hidden=false;items.before(notice);

 function eligibleOnPage(){
  return [...boxes].filter(([input,row])=>items.contains(input)&&canDelete(row)).map(([,row])=>row);
 }
 function pageSelectAll(){
  if(selectAllControl)return selectAllControl.label;
  const label=create('label','catalog-roster-select-all'),input=create('input');
  input.type='checkbox';label.title=selectionLabels.selectAll??'이 페이지의 삭제 가능한 항목만 선택';
  label.append(input,create('span',null,'전체 선택'));
  selectAllControl={label,input};label.hidden=true;
  input.addEventListener('change',()=>{
   if(!active||busy||input.disabled)return;
   for(const row of eligibleOnPage()){
    if(input.checked)selected.set(row.id,row);else selected.delete(row.id);
   }
   refresh();
  },{signal});
  return label;
 }
 function refresh(){
  toggle.setAttribute('aria-pressed',String(active));toggle.disabled=busy;remove.hidden=!active;remove.disabled=busy||!selected.size;
  const action=selectionLabels.action??'선택 삭제';
  remove.textContent=selected.size?action+' ('+selected.size+')':action;
  for(const [input,row] of boxes){
   if(!items.contains(input)){boxes.delete(input);continue;}
   input.hidden=!active;input.disabled=busy||!canDelete(row);input.checked=selected.has(row.id)&&!input.disabled;
   input.parentElement.classList.toggle('catalog-roster-edit-row',active);
  }
  if(selectAllControl){
   const {label,input}=selectAllControl,page=eligibleOnPage();
   const count=page.filter(row=>selected.has(row.id)).length;
   label.hidden=!active;input.disabled=busy||!page.length;
   const bar=label.parentElement;
   if(bar?.dataset.empty==='true')bar.hidden=!active;
   input.checked=!!page.length&&count===page.length;
   input.indeterminate=count>0&&count<page.length;
  }
 }
 function decorate(li,id,title,expected){
  const row={id,title,...(expected?{expected}: {})};
  const permitted=canDelete(row),input=create('input','catalog-roster-checkbox');
  if(!permitted)selected.delete(id);
  input.type='checkbox';input.hidden=!active;input.disabled=busy||!permitted;input.checked=permitted&&selected.has(id);
  input.setAttribute('aria-label',title+' 선택');
  input.addEventListener('change',()=>{if(!active||busy||input.disabled)return;if(input.checked)selected.set(id,row);else selected.delete(id);refresh();},{signal});
  li.prepend(input);li.classList.toggle('catalog-roster-edit-row',active);boxes.set(input,row);
 }
 toggle.addEventListener('click',()=>{if(busy)return;active=!active;if(!active)selected.clear();refresh();},{signal});
 async function submitSelections(list){
  if(busy||signal.aborted)return;
  busy=true;refresh();
  try{
   if(deleteSelection){
    try{
     await deleteSelection(list);
     if(signal.aborted)return;
     selected.clear();active=false;notice.hidden=false;
     notice.textContent=selectionLabels.accepted??'수정 요청을 접수했습니다. 게시되면 목록에 반영됩니다.';
    }catch(error){
     if(signal.aborted)return;
     notice.hidden=false;
     notice.textContent=error?.code==='CATALOG_SELECTION_STALE'?'다른 메타 수정이 게시되었습니다. 목록을 새로고침한 뒤 다시 선택해 주세요.':
      selectionLabels.failed??'수정 요청을 접수하지 못했습니다. 다시 시도해 주세요.';
    }
    return;
   }
   const {accepted,failed}=await submitCatalogSelections(list,row=>{
    if(signal.aborted)throw Error('CATALOG_VIEW_CHANGED');
    return deleteItem(row);
   });
   if(signal.aborted)return;
   for(const id of accepted)selected.delete(id);
   notice.hidden=false;notice.textContent=accepted.length+'건 접수'+(failed.length?' · '+failed.length+'건 접수 실패':'')+'. 삭제가 게시되면 목록에 반영됩니다.';
   if(!failed.length)active=false;
  }finally{busy=false;if(!signal.aborted)refresh();}
 }
 remove.addEventListener('click',()=>{
  if(busy||opened||!selected.size)return;
  const list=[...selected.values()];
  if(!confirmDelete){void submitSelections(list);return;}
  const dialog=create('dialog','prop-workspace-dialog');opened=dialog;
  const h=create('h3',null,selectionLabels.heading??'선택한 항목 전체 삭제');h.id='catalog-delete-title';
  dialog.setAttribute('aria-labelledby',h.id);
  const names=create('ul','catalog-roster-delete-targets');
  for(const row of list)names.append(create('li',null,row.title));
  const buttons=create('div','prop-actions'),cancel=create('button','prop-control','취소'),
   confirm=create('button','prop-control prop-animation-delete',selectionLabels.confirm??'삭제 요청');
  cancel.type=confirm.type='button';buttons.append(cancel,confirm);
  dialog.append(h,create('p','meta',deleteMessage??'원본과 하위 결과가 삭제됩니다. 파일 또는 폴더마다 별도 삭제 요청을 접수합니다.'),names,buttons);
  const close=()=>{
   if(opened!==dialog)return;
   opened=null;if(dialog.open)dialog.close();dialog.remove();
   if(!signal.aborted)(active?remove:toggle).focus();
  };
  modalOwner.append(dialog);dialog.addEventListener('close',close,{once:true});
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)close();});
  cancel.addEventListener('click',close,{signal});
  confirm.addEventListener('click',async()=>{
   if(busy||signal.aborted)return;
   confirm.disabled=cancel.disabled=true;
   try{await submitSelections(list);}
   finally{close();}
  },{signal});
  dialog.showModal();cancel.focus();
 },{signal});
 signal.addEventListener('abort',()=>{opened?.remove();opened=null;controls.remove();remove.remove();notice.remove();boxes.clear();},{once:true});
 return {decorate,refresh,pageSelectAll};
}


// Paths are declared by the category, not interpreted from the search term.
export function searchCatalogRoster(rows,query,paths,{predicate=()=>true}={}){
 const normalize=value=>value.trim().normalize('NFC').toLocaleLowerCase();
 const needle=typeof query==='string'?normalize(query):'';
 const selectors=needle?paths.map(path=>path.split('.')):[];
 return (rows??[]).filter(row=>predicate(row)&&(!needle||selectors.some(parts=>{
  let current=row;
  for(const key of parts){
   if(!current||typeof current!=='object'||!Object.hasOwn(current,key))return false;
   current=current[key];
  }
  return typeof current==='string'&&normalize(current).includes(needle);
 })));
}
// Common references are links, never a deletion of the source asset.
export function mountCatalogReferenceRoster(owner,{kind,label,searchKey,signal,create,deleteSelection,refresh,draw}){
 const {viewer,tools,rows:items}=mountCatalogMediaSplit(owner,{kind});
 const list=mountCatalogRosterLayout({items,tools,signal,create,createLabel:label+' 참조 추가',
  deleteSelection,confirmDelete:true,hideUnavailableEdit:true,searchLabel:label+' 검색',searchKey,refresh,onChange:draw,
  deleteMessage:'선택한 연결만 끊습니다. 원본은 삭제되지 않습니다.',
  selectionLabels:{action:'선택 연결 해제',selectAll:'이 페이지의 연결만 선택',heading:'선택한 '+label+' 연결 해제',
   confirm:'연결 해제 요청',accepted:'메타 수정 요청을 접수했습니다. 게시된 뒤 목록을 갱신해 주세요.'}});
 return {viewer,list};
}

export function mountCatalogReferencePicker(owner,{label,limit=Infinity,signal,onChange,alternateScope}){
 const doc=owner.ownerDocument,search=el(doc,'input'),wrap=el(doc,'label','prop-form-field',label+' 검색'),
  group=el(doc,'fieldset'),rows=el(doc,'div','story-character-picker-list'),count=el(doc,'p','meta');
 search.type='search';search.placeholder=label+' 이름으로 검색';count.setAttribute('aria-live','polite');
 wrap.append(search);group.append(el(doc,'legend',null,'추가할 '+label+' 선택'),rows,count);owner.append(wrap,group);
 const selected=new Set();let entries=[],controls=new Map(),message='목록을 불러오는 중입니다.',enabled=false,pageNumber=1;
 const updatePage=mountCatalogRosterPager(wrap,{label:label+' 선택 페이지',signal,changePage:delta=>{pageNumber+=delta;draw();}});
 let alternates;
 if(alternateScope){
  const scope=el(doc,'label','catalog-reference-scope');
  alternates=el(doc,'input');alternates.type='checkbox';scope.append(alternates,el(doc,'span',null,alternateScope.label));
  group.insertBefore(scope,rows);
  alternates.addEventListener('change',()=>{pageNumber=1;draw();state();},{signal});
 }
 const inScope=entry=>!alternateScope||alternates.checked||alternateScope.primary(entry);
 const summary=el(doc,'p','meta catalog-reference-picker-count');summary.setAttribute('aria-live','polite');group.insertBefore(summary,rows);
 function state(){
  for(const [id,{input}] of controls){input.checked=selected.has(id);input.disabled=!input.checked&&selected.size>=limit;}
  const hidden=[...selected].filter(id=>!inScope(controls.get(id)?.entry)).length;
  count.textContent=selected.size+'개 선택'+(hidden?' · 현재 범위 밖 '+hidden+'개 포함':'');onChange?.([...selected]);
 }
 function draw(){
  const scoped=entries.filter(inScope),found=searchCatalogRoster(scoped,search.value,['title','id']);
  const page=paginateCatalogRoster(found,pageNumber);
  pageNumber=page.number;updatePage(page);
  summary.textContent=enabled?(search.value.trim()?'검색 결과 '+found.length+'개 · 전체 '+scoped.length+'개':'전체 '+scoped.length+'개'):'';
  rows.replaceChildren(...(page.rows.length?page.rows.map(x=>controls.get(x.id).row):[el(doc,'p','meta',enabled&&scoped.length?'검색 결과가 없습니다.':message)]));
  rows.scrollTop=0;
 }
 search.addEventListener('input',()=>{pageNumber=1;draw();},{signal});
 draw();state();
 return {focus:()=>search.focus(),selected:()=>[...selected],setDisabled:disabled=>{search.disabled=group.disabled=disabled;},
  setEntries(values,emptyMessage='추가할 항목이 없습니다.'){
   entries=values;message=emptyMessage;enabled=true;
   controls=new Map(entries.map(entry=>{
    const input=el(doc,'input','catalog-roster-checkbox'),row=el(doc,'label');input.type='checkbox';
    row.append(input,el(doc,'span',null,entry.title));
    input.addEventListener('change',()=>{if(input.checked&&selected.size<limit)selected.add(entry.id);else if(!input.checked)selected.delete(entry.id);state();},{signal});
    return [entry.id,{input,row,entry}];
   }));
   for(const id of selected)if(!controls.has(id))selected.delete(id);
   draw();state();
  }};
}
