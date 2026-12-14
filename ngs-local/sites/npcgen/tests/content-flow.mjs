import test from 'node:test';
import assert from 'node:assert/strict';
import {composeContentFlow,flowKey,scopeStoryFlow,groupedFlowLinks} from '../build/content-flow-model.mjs';
const oid=x=>'request.official.'+x.repeat(64);
const pin=x=>({id:x,revision:1});
const doc=(storyId,title,extra={})=>({storyId,title,revision:1,...extra});
test('graph uses exact references, scopes by story, and can traverse multiple stories without duplicating a shared node',()=>{
 const a=oid('a'),b=oid('b'),c=oid('c'),chapter=oid('d'),line=oid('e'),art=oid('f'),actor=oid('1'),voice=oid('2'),npc='npc.fixture';
 const graph=composeContentFlow({
  stories:{stories:[doc(a,'첫 이야기',{references:[{...pin(c),kind:'character-overview'}],bindings:{actors:[{actorId:actor}]}}),
   doc(b,'후속 이야기',{references:[{...pin(c),kind:'character-overview'}]})],
   variants:[doc(chapter,'첫 챕터',{design:{kind:'chapter',story:pin(a)}}),
    doc(line,'대사',{design:{kind:'dialogue',chapter:pin(chapter),story:pin(a)}})]},
  characters:{characters:[doc(c,'명선'),doc(oid('3'),'명선')]},
  directions:{directions:[{officialRequestId:art,title:'연출',storyOwnerId:a,storyDirection:{storyId:chapter,revision:1}}]},
  actor:{actors:[{actorId:actor,settings:{name:'Actor',npcId:npc,tts:{id:voice}}}]},
  npc:{npcs:[{id:npc,name:'NPC'}]},voice:{results:[{id:voice,title:'음색'}]},
 });
 let scope=scopeStoryFlow(graph,[flowKey('story',a)]);
 assert.ok(scope.has(flowKey('chapter',chapter))&&scope.has(flowKey('dialogue',line))&&scope.has(flowKey('direction',art))&&scope.has(flowKey('voice',voice)));
 assert.ok(!scope.has(flowKey('story',b))&&!scope.has(flowKey('character',oid('3'))));
 assert.equal(groupedFlowLinks(graph,flowKey('story',a),scope).get('참조·원본').get(flowKey('character',c)).node.title,'명선');
 assert.equal(groupedFlowLinks(graph,flowKey('story',a),scope).get('하위 콘텐츠').size,1);
 assert.equal(groupedFlowLinks(graph,flowKey('story',a),scope).get('독립 생성 결과').size,2);
 scope=scopeStoryFlow(graph,[flowKey('story',a),flowKey('story',b)]);
 assert.ok(scope.has(flowKey('story',b)));
 assert.equal([...scope].filter(x=>x===flowKey('character',c)).length,1);
});
test('orphaned published dialogue and direction preserve provenance without inferring a live link',()=>{
 const a=oid('a'),b=oid('b'),d=oid('d');
 const graph=composeContentFlow({stories:{stories:[],variants:[doc(d,'대사',{design:{kind:'dialogue',story:pin(a),chapter:pin(b)}})]}});
 const groups=groupedFlowLinks(graph,flowKey('dialogue',d));
 assert.equal(groups.get('생성 당시 참조').size,2);
 assert.equal([...groups.get('생성 당시 참조').values()].every(r=>!r.node),true);
 assert.equal(graph.stories.length,0);
});


test('Story background connections use only explicit stable catalog IDs',()=>{
 const a=oid('a'),b=oid('b'),yard='background.layers.'+'1'.repeat(64),other='background.layers.'+'2'.repeat(64);
 const graph=composeContentFlow({stories:{stories:[doc(a,'굿 이야기',{backgroundReferences:[yard,yard]}),doc(b,'뒤 이야기')]},
  layer:{sets:[{id:yard,title:'굿마당'},{id:other,title:'굿마당'}]}});
 const root=flowKey('story',a),linked=flowKey('layer',yard),unlinked=flowKey('layer',other),scope=scopeStoryFlow(graph,[root]);
 assert.equal(graph.edges.filter(e=>e.from===linked&&e.to===root).length,1);
 assert.ok(scope.has(linked)&&!scope.has(unlinked)&&!scopeStoryFlow(graph,[flowKey('story',b)]).has(linked));
});
