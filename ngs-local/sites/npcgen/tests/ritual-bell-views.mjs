import test from 'node:test';
import assert from 'node:assert/strict';
import {createRitualElementPlaytest} from '../build/ritual-element-play.mjs';
import {bellViewModel,measureBellReceivers} from '../build/ritual-bell-views.mjs';

test('both sections show the same genuine field at their shared point',()=>{
 const game=createRitualElementPlaytest('bell'),view=height=>{
  const {nodes,flow}=game.read();return bellViewModel(nodes.get('bell'),flow.field,height);
 };
 game.configure('heading',0);
 assert.deepEqual(view(1).sample('xz',3,0),view(1).sample('xy',3,1));
 assert.ok(view(1).sample('xz',3,0).power>0);
 assert.equal(view(1).sample('xz',-3,0).power,0);
 assert.ok(view(1).sample('xy',3,4).power<view(1).sample('xy',3,1).power);
 assert.ok(Math.abs(view(1).sample('xy',3,4).distance-Math.sqrt(18))<1e-9);
 game.configure('heading',90);
 assert.equal(view(1).sample('xz',3,0).power,0);
 assert.deepEqual(view(1).sample('xz',0,3),view(1).sample('xy',3,1));
 game.configure('range',1);
 assert.ok(view(1).effective<2);
 assert.equal(view(1).sample('xz',0,3).power,0);
 game.configure('range',10);
 game.configure('h',5);
 assert.ok(view(0).sample('xz',0,3).power<view(5).sample('xz',0,3).power);
 game.configure('strength',20);
 assert.ok(view(5).sample('xz',0,3).power<20);
 game.configure('active',false);
 assert.equal(view(5).sample('xz',0,3).power,0);
});

test('one opening angle governs plan, elevation and actual links',()=>{
 const play=createRitualElementPlaytest('bell');
 play.configure('heading',0);
 play.configure('spread',60);
 const get=()=>{
  const {nodes,flow}=play.read();
  return {view:bellViewModel(nodes.get('bell'),flow.field,1),flow};
 };
 const tight=get().view;
 assert.equal(tight.sample('xz',3,2).power,0);
 assert.equal(tight.sample('xy',3,3).power,0);
 play.configure('spread',120);
 const wide=get().view;
 const horizontal=wide.sample('xz',3,2),vertical=wide.sample('xy',3,3);
 assert.ok(horizontal.power>0&&vertical.power>0);
 assert.ok(Math.abs(horizontal.power-vertical.power)<1e-9);
 play.configure('h',6);
 play.configure('spread',60);
 assert.equal(get().flow.segments.get('bell').reason,'방향 밖');
 play.configure('spread',120);
 assert.ok(get().flow.segments.get('bell').wave.net>0);
 play.configure('spread',360);
 assert.ok(get().view.sample('xy',0,1).power>0);
});

test('test board uses one world unit per column and compares true per-point intensities',()=>{
 const game=createRitualElementPlaytest('bell');
 game.configure('heading',0);
 const {nodes,flow}=game.read(),bell=nodes.get('bell');
 assert.equal(nodes.get('goal').at.x-bell.at.x,6);
 const pts=measureBellReceivers(bell,flow.field);
 assert.ok(pts[0].power>pts[1].power&&pts[1].power>0);
 assert.equal(pts[2].power,0);
 assert.equal(pts[3].power,0);
 game.configure('spread',120);
 const changed=game.read();
 const values=measureBellReceivers(changed.nodes.get('bell'),changed.flow.field);
 assert.ok(values[2].power>0&&values[3].power>0);
 assert.equal(values[0].distance,pts[0].distance);
});
