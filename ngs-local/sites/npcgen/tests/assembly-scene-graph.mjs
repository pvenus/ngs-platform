import assert from 'node:assert/strict';
import test from 'node:test';
import {npcCenterPortraitAssets,sceneActorPortraitOptions} from '../build/scene-dialogue-lines.mjs';
import {reciprocalMapRoutes,sceneTransitionResources,sceneTransitionDiagnostics,describeSceneTransition,puzzleSceneGroups,puzzleSceneBoundary} from '../build/assembly-scene-editor.mjs';
import {validSceneTransitionTrigger} from '../build/file-update-envelope.mjs';
import {mountAssemblySceneGraph} from '../build/assembly-scene-graph.mjs';

class Element {
 constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.children=[];this.events={};this.attrs={};}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
 closest(tag){return this.tag===tag?this:this.parent?.closest(tag);}
 setAttribute(name,value){this.attrs[name]=value;}
 addEventListener(name,fn){this.events[name]=fn;}
 querySelector(){return null;}
 fire(name){this.events[name]?.({preventDefault(){}});}
 all(matches){return this.children.flatMap(n=>[...(matches(n)?[n]:[]),...n.all(matches)]);}
}
const doc={createElement:tag=>new Element(tag,doc),createTextNode:text=>Object.assign(new Element('text',doc),{textContent:text})};
const fixture = {
 flow:{triggers:[{id:'intro',kind:'region.enter',targetId:'gate',fromBeatId:'first',toBeatId:'first'}]},
 graph:{regions:[{id:'gate',name:'대문'},{id:'yard',name:'마당'}],connections:[{id:'return',from:'yard',to:'gate',label:'돌아가기'}]},
 story:{script:{beats:[{id:'first',text:'시작 장면'}]}},
 puzzles:[{id:'water',type:'binari.ritual-well-water-demo'}],
 canEdit:true,
};
function view(overrides={}){
 const root = doc.createElement('div');
 const results=[], triggers=[];
 mountAssemblySceneGraph(root,{...fixture,onChange:v=>results.push(v),onSelectTrigger:i=>triggers.push(i),...overrides});
 const byText=text=>root.all(e=>e.tag==='button'&&e.textContent===text)[0];
 const form=()=>root.all(e=>e.tag==='form')[0];
 const set=(index,value)=>{const el=form().all(e=>e.tag==='select')[index];el.value=value;el.fire('change');};
 return {root,results,triggers,byText,form,set,submit:()=>form().fire('submit')};
}

test('scene flow edits use real trigger ids and cannot leave a dangling waypoint flag',()=>{
 const {root,results,triggers,byText,form,set,submit}=view();
 root.all(e=>e.className==='sg-card')[0].fire('click');
 assert.deepEqual(triggers,[0]);
 byText('상태 규칙 추가').fire('click');
 set(0,'story.completed');set(1,'intro');
 form().all(e=>e.tag==='input')[0].value='invalid.flag';submit();
 assert.equal(results.length,0);
 form().all(e=>e.tag==='input')[0].value='opened';submit();
 assert.deepEqual(results.at(-1),{rules:[{event:'story.completed',targetId:'intro',set:['opened']}],waypoints:[]});
 byText('웨이포인트 조건 추가').fire('click');set(0,'return');
 form().all(e=>e.tag==='input')[0].checked=true;submit();
 assert.deepEqual(results.at(-1).waypoints,[{portalId:'return',requires:['opened']}]);
 byText('스토리 연출을 끝내면 · 트리거 1 · first').fire('click');
 byText('이 조건 삭제').fire('click');
 assert.equal(results.length,2);
 assert.match(root.all(e=>e.attrs.role==='status')[0].textContent,/opened/u);
});

test('prop transitions and read-only overview preserve the persisted metadata',()=>{
 const {results,byText,form,set,submit}=view();
 byText('상태 규칙 추가').fire('click');
 set(1,'water:bowl');set(2,'carried-empty');
 form().all(e=>e.tag==='input')[0].value='bowl-picked';submit();
 assert.deepEqual(results.at(-1).rules,[{event:'prop.state',targetId:'water:bowl',state:'carried-empty',set:['bowl-picked']}]);
 const preview=view({canEdit:false,flow:{...fixture.flow,sceneState:results.at(-1)}});
 assert.equal(preview.byText('상태 규칙 추가'),undefined);
 assert.ok(preview.root.all(e=>e.tag==='code'&&e.textContent==='bowl-picked').length);
});

test('only explicitly selected reciprocal map portal pairs are displayed independently of states',()=>{
 const portals=[
  {id:'12',from:'a',to:'b'},{id:'21',from:'b',to:'a'},
  {id:'23',from:'b',to:'c'},{id:'32',from:'c',to:'b'},
  {id:'13',from:'a',to:'c',sceneOnly:true},{id:'31',from:'c',to:'a'},
 ];
 const maps=['a','b','c'].map(bundleId=>({bundleId,backgroundId:'bg-'+bundleId}));
 const refs=['12','23','32','13','31'].map(id=>({kind:'warp',id,stateId:'unrelated'}));
 assert.deepEqual(reciprocalMapRoutes(portals,refs,maps),[{from:'b',to:'c',forward:'23',returnPortal:'32'}]);
 assert.deepEqual(reciprocalMapRoutes(portals,refs,maps.slice(0,2)),[]);
});

test('emotion choices share the portrait tab list and reject design assets and other NPCs',()=>{
 const id='npc.design-test';
 const row=(media,posePreset,extra={})=>({referenceType:'portrait',direction:'center',posePreset,
   url:'/api/npc-workspace?'+new URLSearchParams({npcId:id,media,sha256:'a'.repeat(64)}),...extra});
 const rep=row('portrait/representative/portrait','representative');
 const alias=row('named-portrait/design-test','named-design-test');
 const named=row('named-portrait/joy','named-joy');
 const variant=row('design/original','design');
 const dir=row('portrait-production/joy/ne/portrait','named-joy',{direction:'ne'});
 const data={npc:{id},portraits:[rep,alias,named,dir],design:{original:variant}};
 assert.deepEqual(npcCenterPortraitAssets(data),[rep,named]);
 assert.deepEqual(sceneActorPortraitOptions(id,data).map(r=>r.media),['portrait/representative/portrait','named-portrait/joy']);
 assert.deepEqual(sceneActorPortraitOptions('other',data),[]);
});

test('authored scene trigger discriminators are strict and deliberate missing references stay inspectable',()=>{
 for(const trigger of [{type:'dialogue-complete'},{type:'prop-state',propId:'prop-1',state:'seen'},
      {type:'prop-button',slotId:'role-a'},{type:'puzzle-signal',puzzleId:'market',signal:'purchase-open'}])
  assert.equal(validSceneTransitionTrigger(trigger),true);
 for(const bad of [null,{type:'dialogue-complete',to:'extra'},{type:'prop-button',slotId:''},
      {type:'prop-state',propId:'x',state:'../invalid'},{type:'puzzle-signal',puzzleId:'market'}])
  assert.equal(validSceneTransitionTrigger(bad),false);
 const prop={id:'cloth-a',title:'갈색 속싸개'};
 const button={index:1,label:'사기',action:{type:'market-buy'}};
 const opt={id:'market',graphControl:true,entryStateId:'entry',props:[{id:prop.id,inspection:{buttons:[button]}}],
     stateBridge:{unlock:{allowPreview:true},previewRoles:[{reactionId:'slot-a',buttonIndex:1,propId:prop.id}]}};
 const fromProp={from:'entry',to:'reaction',trigger:{type:'prop-button',slotId:'slot-a'}};
 const wrong={from:'entry',to:'another',trigger:{type:'prop-button',slotId:'unknown-slot'}};
 const g={states:[],mapObjects:{props:[prop]},dialogueBindings:[{stateId:'reaction'}],
   transitions:[fromProp,wrong],playback:{actions:[{type:'memory',params:opt}]}};
 const source=sceneTransitionResources(g);
 assert.match(describeSceneTransition(fromProp,source).label,/갈색 속싸개 · #1 사기/u);
 assert.equal(describeSceneTransition(fromProp,source).problem,null);
 assert.match(describeSceneTransition(wrong,source).problem,/슬롯/u);
 const broken=sceneTransitionDiagnostics(g,source);
 assert.equal(broken.length,5);
 assert(broken.some(e=>e.from==='reaction'&&e.problem.includes('대사 완료')));
 g.transitions.push({from:'reaction',to:'entry',trigger:{type:'dialogue-complete'}});
 assert.equal(sceneTransitionDiagnostics(g).length,4);
});

test('puzzle-scene frame derives actual host-local state ownership and leaves external boundary edges intact',()=>{
 const common=['origin','entry','reply','done','return','outside','other-entry','other-done'].map(id=>({id,parentId:'host',title:id}));
 const edge=(from,to,trigger)=>({from,to,...(trigger?{trigger}:{})});
 const graph={states:common,transitions:[edge('origin','entry'),edge('entry','reply',{type:'prop-button',slotId:'slot-a'}),
  edge('reply','entry',{type:'dialogue-complete'}),edge('reply','done',{type:'puzzle-signal',puzzleId:'market',signal:'purchase-complete'}),
  edge('reply','other-entry',{type:'dialogue-complete'}),edge('done','return'),edge('reply','outside')],
  playback:{actions:[{type:'memory',stateId:'origin',params:{id:'market',entryStateId:'entry',completionStateId:'done',returnStateId:'return',graphControl:true}},
   {type:'memory',stateId:'outside',params:{id:'other',entryStateId:'other-entry',completionStateId:'other-done',graphControl:true}}]}};
 const [market,other]=puzzleSceneGroups(graph);
 assert.deepEqual([...market.members],['entry','reply','done']);
 assert.equal(market.completionReachable,true);
 const owners=new Map([...market.members].map(id=>[id,market]).concat([...other.members].map(id=>[id,other])));
 assert.equal(puzzleSceneBoundary(graph.transitions[0],owners).valid,true);
 assert.equal(puzzleSceneBoundary(graph.transitions[5],owners).valid,true);
 assert.equal(puzzleSceneBoundary(graph.transitions[4],owners).valid,false);
 assert.equal(puzzleSceneBoundary(graph.transitions[6],owners).valid,false);
 assert.equal(puzzleSceneBoundary(graph.transitions[1],owners),null);
});
