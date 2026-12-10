import test from 'node:test';
import assert from 'node:assert/strict';
import {createRitualElementPlaytest} from '../build/ritual-element-play.mjs';
import {bellViewModel} from '../build/ritual-bell-views.mjs';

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
