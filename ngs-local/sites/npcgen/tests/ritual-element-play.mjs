import test from 'node:test';
import assert from 'node:assert/strict';
import {createRitualElementPlaytest} from '../build/ritual-element-play.mjs';
import {puzzleDesigns} from '../build/puzzle-production-contract.mjs';

const actions={bell:2,candle:1,relay:2,blocker:1,goal:1};
for(const {role,title} of puzzleDesigns)test(title+' can be played to completion with the assembly evaluator',()=>{
 const play=createRitualElementPlaytest(role);
 assert.equal(play.read().result.ready,false);
 if(!play.near())assert.equal(play.interact(),false);
 assert.equal(play.move(1,1),false);
 const target=play.stations.get(play.definition.station);
 for(let i=0;i<9&&!play.near();i++){
  const {player}=play.read();
  if(player.x!==target.x)play.move(Math.sign(target.x-player.x),0);
  else play.move(0,Math.sign(target.y-player.y));
 }
 assert.equal(play.near(),true);
 for(let n=0;n<actions[role];n++){
  assert.equal(play.read().result.ready,false);
  assert.equal(play.interact(),true);
 }
 const solved=play.read();
 assert.equal(solved.result.ready,true);
 assert.ok(solved.flow.goals.get('goal').wave.net>=100);
 if(role==='blocker'){
  assert.equal(solved.result.applied[0].applied,true);
  assert.equal(solved.nodes.get('blocker').active,false);
 }
 assert.equal(play.interact(),true);
 assert.equal(play.read().result.ready,false);
 assert.equal(createRitualElementPlaytest(role).read().result.ready,false);
});

test('the candle test uses a seeded start candle, no bell, and fades in real 3D distance',()=>{
 const play=createRitualElementPlaytest('candle');
 assert.equal([...play.stations.values()].some(p=>p.kind==='bell'),false);
 play.configure('active',true);
 play.configure('column',4);
 let flow=play.read().flow;
 assert.equal(flow.segments.get('origin').transfer.phase,'hold');
 assert.ok(Math.abs(flow.segments.get('origin').wave.net-130)<1e-9);
 assert.equal(flow.segments.get('candle').transfer.phase,'boost');
 assert.ok(Math.abs(flow.segments.get('candle').wave.net-187.2)<1e-9);
 play.configure('column',6);
 play.configure('h',4);
 flow=play.read().flow;
 assert.equal(flow.segments.get('origin').transfer.phase,'fade');
 assert.ok(flow.segments.get('origin').wave.net<130);
 play.configure('column',7);
 play.configure('h',6);
 flow=play.read().flow;
 assert.equal(flow.segments.get('origin').transfer.phase,'lost');
 assert.equal(flow.segments.get('candle').wave.net,0);
 play.configure('column',4);
 play.configure('h',1);
 play.configure('source',0);
 assert.equal(play.read().flow.segments.get('candle').wave.net,0);
});

test('the middle candle first detects, then amplifies, then applies distance transfer',()=>{
 const p=createRitualElementPlaytest('candle');
 p.configure('active',true);p.configure('column',4);p.configure('source',50);
 p.configure('minimum',51);p.configure('amplification',20);
 let flow=p.read().flow;
 assert.equal(flow.io.get('candle').input.net,50);
 assert.equal(flow.io.get('candle').output.net,0);
 p.configure('minimum',50);flow=p.read().flow;
 assert.equal(flow.io.get('candle').output.net,60);
 assert.equal(flow.segments.get('candle').wave.net,72);
 p.configure('amplification',0);assert.equal(p.read().flow.io.get('candle').output.net,50);
});
