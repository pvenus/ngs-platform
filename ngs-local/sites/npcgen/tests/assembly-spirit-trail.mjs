import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssemblySpiritTrail} from '../build/assembly-spirit-trail.mjs';

const points = [
  {id: 'first', regionId: 'yard', x: 40, y: 70, binding: {name: 'footprint'}},
  {id: 'second', regionId: 'yard', x: 50, y: 60},
  {id: 'door', regionId: 'house', x: 55, y: 35, binding: {name: 'trace'}},
];
const yard = {regionId: 'yard', spiritSight: true};
const house = {regionId: 'house', spiritSight: true};

test('cinematic gate and spiritual sight gate both visibility and interaction', () => {
  const trail = createAssemblySpiritTrail({points});
  assert.equal(trail.active('yard', true), null);
  assert.deepEqual(trail.inspect('first', yard), {ok: false, reason: 'locked'});
  trail.unlock();
  assert.equal(trail.active('yard', false), null);
  assert.deepEqual(trail.inspect('first', {...yard, spiritSight: false}), {ok: false, reason: 'sight-off'});
  assert.deepEqual(trail.active('yard', true), points[0]);
  assert.deepEqual(trail.inspect('second', yard), {ok: false, reason: 'wrong-point'});
  assert.equal(trail.inspect('first', yard).next.id, 'second');
  assert.deepEqual(trail.inspect('first', yard), {ok: false, reason: 'wrong-point'});
  trail.unlock();
  assert.equal(trail.active('yard', false), null);
  assert.equal(trail.active('yard', true).id, 'second');
});

test('cross-region trail reveals the final trace in its region and completes exactly once', () => {
  const calls = [];
  const trail = createAssemblySpiritTrail({points, startLocked: false, onComplete(point) {
    calls.push(point);
    assert.deepEqual(trail.inspect('door', house), {ok: false, reason: 'complete'});
  }});
  assert.equal(trail.inspect('first', yard).complete, false);
  assert.equal(trail.inspect('second', yard).complete, false);
  assert.equal(trail.active('yard', true), null);
  assert.equal(trail.active('house', true).id, 'door');
  assert.deepEqual(trail.inspect('door', yard), {ok: false, reason: 'wrong-region'});
  assert.deepEqual(trail.inspect('door', house), {ok: true, point: points[2], next: null, complete: true});
  assert.equal(trail.active('house', true), null);
  assert.equal(trail.inspect('door', house).ok, false);
  assert.deepEqual(calls, [points[2]]);
  assert.deepEqual(trail.reset(), {locked: false, index: 0, complete: false});
  assert.equal(trail.active('yard', true).id, 'first');
});

test('reset relocks, points are isolated from mutation and malformed points fail fast', () => {
  const input = structuredClone(points);
  const trail = createAssemblySpiritTrail({points: input});
  trail.unlock();
  input[0].binding.name = 'mutated';
  trail.active('yard', true).binding.name = 'also mutated';
  assert.equal(trail.active('yard', true).binding.name, 'footprint');
  assert.deepEqual(trail.reset(), {locked: true, index: 0, complete: false});
  assert.throws(() => createAssemblySpiritTrail({points: [points[0], points[0]]}), TypeError);
  assert.throws(() => createAssemblySpiritTrail({points: [{...points[0], x: 101}]}), TypeError);
  assert.throws(() => createAssemblySpiritTrail({points: new Array(1)}), TypeError);
  const empty = createAssemblySpiritTrail({points: [], startLocked: false});
  assert.equal(empty.active('yard', true), null);
  assert.equal(empty.inspect('first', yard).reason, 'complete');
});
