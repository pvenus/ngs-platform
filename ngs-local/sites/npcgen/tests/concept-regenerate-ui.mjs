import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {createConceptCategoryActions,conceptDetailOperations} from '../build/local-concept-category-ui.mjs';
import {createCatalogRegenerateButton} from '../build/catalog-roster-edit.mjs';

function miniDOM(){
 const doc={};
 const make=(tag,cls='',text='')=>({
  tag,cls,text,ownerDocument:doc,children:[],attrs:{},events:{},value:'',
  showModal(){this.opened=true;},close(){this.opened=false;},remove(){},focus(){},
  append(...ns){this.children.push(...ns);},
  replaceChildren(...ns){this.children=ns;},
  setAttribute(key,val){this.attrs[key]=val;},
  addEventListener(event,handler){this.events[event]=handler;},
 });
 doc.createElement=make;
 doc.createElementNS=(_,tag)=>make(tag);
 return {doc,make};
}

test('Master Concept uses the shared document regeneration icon with the same accessibility treatment',()=>{
 const {doc}=miniDOM(),previous=globalThis.document;
 globalThis.document=doc;
 try {
  const signal=new AbortController().signal;
  const actions=createConceptCategoryActions({modalOwner:null,projectId:'binari',signal,submit:assert.fail});
  const actual=actions.trigger('update',{target:{id:'world',title:'세계관'}});
  const common=createCatalogRegenerateButton(doc,'재생성 요청',()=>{},signal);
  assert.equal(actual.attrs['aria-label'],common.attrs['aria-label']);
  assert.deepEqual(actual.children[0].children[0].attrs,common.children[0].children[0].attrs);
  assert.equal(typeof actual.events.click,'function');
 } finally {globalThis.document=previous;}
});

test('selected Master Concept detail omits chrome title and Filex badge, retaining the Markdown body and action',async()=>{
 const {make}=miniDOM(),detail=make('section');
 const page=readFileSync(new URL('../build/local-project-page.js',import.meta.url),'utf8');
 const start=page.indexOf(' async function renderDetail(data){');
 const end=page.indexOf(' let genericRows=',start);
 assert.ok(start>=0&&end>start);
 const testRender=runInNewContext(page.slice(start,end)+'\nrenderDetail',{detail,label:'마스터 컨셉',tab:'concept',file:null,item:'world',
  nodeOf:make,conceptDetailOperations,conceptMarkdown:body=>make('article','',body),
  conceptActions:{trigger:(operation,{target})=>{
   assert.equal(operation,'update');assert.equal(target.id,'world');return make('button','','재생성 요청');
  }},
  api:x=>x.file,signal:new AbortController().signal,request:async()=>({markdown:'# 원문 제목\n\n내용'}),
 });
 await testRender({item:{id:'world',label:'현재 제목',title:'현재 제목'},files:[{path:'concept/world/content.md',kind:'markdown'}]});
 const texts=(root)=>[root.text,...root.children.flatMap(texts)];
 assert.ok(texts(detail).includes('재생성 요청'));
 assert.ok(texts(detail).includes('# 원문 제목\n\n내용'));
 assert.ok(!texts(detail).includes('현재 제목'));
 assert.ok(!texts(detail).includes('Filex 사본 · 읽기 전용'));
});

test('Concept create asks for two main inputs, displays concise examples, and submits without required topics',async()=>{
 const {doc,make}=miniDOM(),previous=globalThis.document;
 globalThis.document=doc;
 try{
  const owner=make('main'),sent=[];
  const actions=createConceptCategoryActions({modalOwner:owner,projectId:'binari',signal:new AbortController().signal,
   submit:async request=>{sent.push(request);return Response.json({status:'registered',officialRequestId:'request.official.'+'b'.repeat(64)}, {status:201});}});
  const button=actions.trigger('add',{groups:[{id:'group.planning',title:'기획'}]});
  assert.equal(button.disabled,false);
  button.events.click();
  const [modal]=owner.children;
  assert.equal(modal.opened,true);
  const all=root=>[root,...root.children.flatMap(all)];
  const nodes=all(modal);
  assert.equal(nodes.filter(n=>n.tag==='select').length,0);
  assert.equal(nodes.filter(n=>n.tag==='details').length,1);
  const close=nodes.find(n=>n.textContent==='×');
  assert.equal(close.attrs['aria-label'],'닫기');
  assert.ok(nodes.some(n=>n.tag==='button'&&n.textContent==='요청'));
  assert.ok(!nodes.some(n=>['상위 그룹','큰 줄기','필수 구성 항목','추가 요청 (선택)'].includes(n.textContent)));
  const name=nodes.find(n=>n.tag==='input');
  const purpose=nodes.find(n=>n.tag==='textarea'&&n.required);
  assert.match(name.placeholder,/예:/);
  assert.match(purpose.placeholder,/예:/);
  name.value='조명 기준';purpose.value='창틈의 빛만 살려 주세요.';
  await nodes.find(n=>n.tag==='form').events.submit({preventDefault(){}});
  assert.equal(sent.length,1);
  assert.equal(sent[0].payload.outline,'창틈의 빛만 살려 주세요.');
  assert.equal(sent[0].payload.requirements,'');
  assert.equal(Object.hasOwn(sent[0].payload,'requiredSections'),false);
 }finally{globalThis.document=previous;}
});
