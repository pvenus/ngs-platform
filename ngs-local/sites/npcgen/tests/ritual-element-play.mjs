import test from 'node:test';
import assert from 'node:assert/strict';
import {createRitualElementPlaytest} from '../build/ritual-element-play.mjs';
import {candleTransferAt,ritualDistanceFalloff,ritualDefaults} from '../build/ritual-grid.mjs';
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
 if(role==='candle'){
  assert.equal(play.interact(),false);
  assert.equal(play.configure('active',true),false);
  play.configure('source',350);
  assert.equal(play.read().result.ready,true);
  assert.equal(play.read().flow.io.get('candle').candle.detected,true);
  play.configure('source',0);
  assert.equal(play.read().result.ready,false);
  assert.equal(play.read().flow.io.get('candle').candle.detected,false);
  return;
 }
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
 play.configure('source',350);
 play.configure('column',4);
 let flow=play.read().flow;
 assert.equal(flow.segments.get('origin').transfer.phase,'fade');
 assert.ok(Math.abs(flow.segments.get('origin').wave.net-350*candleTransferAt(2).ratio)<1e-9);
 assert.ok(Math.abs(flow.segments.get('candle').wave.net-350*candleTransferAt(2).ratio*1.2*candleTransferAt(4).ratio)<1e-9);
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
 p.configure('column',4);p.configure('source',100);
 p.configure('minimum',69);p.configure('amplification',20);
 let flow=p.read().flow;
 const input=100*candleTransferAt(2).ratio;
 assert.ok(Math.abs(flow.io.get('candle').input.net-input)<1e-9);
 assert.equal(flow.io.get('candle').output.net,0);
 p.configure('minimum',68);flow=p.read().flow;
 assert.ok(Math.abs(flow.io.get('candle').output.net-input*1.2)<1e-9);
 assert.ok(Math.abs(flow.segments.get('candle').wave.net-input*1.2*candleTransferAt(4).ratio)<1e-9);
 p.configure('amplification',0);assert.ok(Math.abs(p.read().flow.io.get('candle').output.net-input)<1e-9);
 p.configure('amplification',-20);
 assert.ok(Math.abs(p.read().flow.io.get('candle').output.net-input*.8)<1e-9);
 assert.equal(p.read().flow.io.get('candle').candle.detected,true);
 p.configure('amplification',-100);
 assert.equal(p.read().flow.io.get('candle').output.net,0);
 assert.equal(p.read().flow.io.get('candle').candle.detected,true);
 p.configure('source',0);
 assert.equal(p.read().flow.io.get('candle').candle.detected,false);
});

test('candle uses the bell field falloff from the first unit and softly reaches zero',()=>{
 let previous=Infinity;
 const rules={...ritualDefaults,loss:.02};
 for(let i=0;i<=800;i++){
  const d=i/100,{ratio,phase}=candleTransferAt(d,rules);
  assert.equal(ratio,ritualDistanceFalloff(rules,d,7));
  assert.equal(phase,d<7?'fade':'lost');
  assert.ok(i>700?ratio===0:ratio<previous);
  previous=ratio;
 }
 assert.ok(candleTransferAt(6.99).ratio>0&&candleTransferAt(6.99).ratio<.001);
 assert.equal(candleTransferAt(7).ratio,0);
});
