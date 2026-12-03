import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssemblySceneState} from '../build/assembly-scene-state.mjs';

const config = {
  rules: [
    {event: 'prop.state', targetId: 'water:bowl', state: 'filled', set: ['filled']},
    {event: 'prop.state', targetId: 'water:bowl', state: 'filled', set: ['wet', 'filled']},
    {event: 'puzzle.completed', targetId: 'water', set: ['waterDone']},
    {event: 'story.completed', targetId: 'reveal', set: ['sceneDone']},
  ],
  waypoints: [{portalId: 'well-return', requires: ['filled', 'waterDone']},
    {portalId: 'door', requires: ['sceneDone']}],
};
const makeStorage = () => {
  const records = new Map();
  return {writes: 0, getItem: k => records.get(k) ?? null,
    setItem(k, v) { this.writes += 1; records.set(k, v); }};
};

test('exact event matches set monotonically and waypoint conditions require all flags', () => {
  const storage = makeStorage();
  const scene = createAssemblySceneState({config, storage, key: 'rev1'});
  assert.equal(scene.permits('unrelated'), true);
  assert.equal(scene.permits('well-return'), false);
  assert.equal(scene.emit('prop.state', 'other:bowl', 'filled').changed, false);
  assert.equal(scene.emit('prop.state', 'water:bowl').changed, false);
  assert.equal(scene.emit('prop.state', 'water:bowl', 'empty').changed, false);
  assert.deepEqual(scene.emit('prop.state', 'water:bowl', 'filled').flags, ['filled', 'wet']);
  assert.equal(scene.emit('prop.state', 'water:bowl', 'filled').changed, false);
  assert.equal(storage.writes, 1);
  assert.equal(scene.permits('well-return'), false);
  assert.equal(scene.emit('puzzle.completed', 'water').changed, true);
  assert.equal(scene.permits('well-return'), true);
  assert.equal(scene.permits('door'), false);
  assert.equal(scene.emit('story.completed', 'reveal').changed, true);
  assert.equal(scene.permits('door'), true);
});

test('restores scoped state and detached checkpoints; reset restores scoped initial state', () => {
  const storage = makeStorage();
  const options = {config, storage, key: 'rev1', initial: {flags: ['wet', 'foreign'], checkpoint: null}};
  const scene = createAssemblySceneState(options);
  const checkpoint = {regionId: 'yard', avatar: {x: 34, y: 81}, visited: ['well']};
  scene.saveCheckpoint(checkpoint);
  checkpoint.avatar.x = 99;
  scene.snapshot().checkpoint.visited.push('other');
  scene.emit('puzzle.completed', 'water');
  assert.deepEqual(createAssemblySceneState(options).snapshot(), {
    flags: ['wet', 'waterDone'], checkpoint: {regionId: 'yard', avatar: {x: 34, y: 81}, visited: ['well']},
  });
  assert.deepEqual(createAssemblySceneState({...options, key: 'rev2'}).snapshot(), {flags: ['wet'], checkpoint: null});
  assert.deepEqual(scene.reset(), {flags: ['wet'], checkpoint: null});
  assert.deepEqual(createAssemblySceneState(options).snapshot(), {flags: ['wet'], checkpoint: null});
});

test('bad storage is nonfatal and unknown stored flags never enter runtime', () => {
  const storage = makeStorage();
  const options = {config, storage, key: 'rev1'};
  storage.setItem('rev1', 'broken');
  assert.deepEqual(createAssemblySceneState(options).snapshot(), {flags: [], checkpoint: null});
  storage.setItem('rev1', '{"flags":["alien","wet","wet","door"],"checkpoint":null}');
  assert.deepEqual(createAssemblySceneState(options).snapshot(), {flags: ['wet'], checkpoint: null});
  const blocked = createAssemblySceneState({...options, storage: {
    getItem() { throw new Error('disabled'); }, setItem() { throw new Error('full'); },
  }});
  assert.equal(blocked.emit('story.completed', 'reveal').changed, true);
  assert.equal(blocked.permits('door'), true);
  assert.deepEqual(blocked.saveCheckpoint({regionId: 'door'}).checkpoint, {regionId: 'door'});
});

test('checkpoints must be bounded data, reject invalid updates without discarding the last good checkpoint', () => {
  const scene = createAssemblySceneState({config});
  scene.saveCheckpoint({regionId: 'yard'});
  const cyclic = {};
  cyclic.self = cyclic;
  for (const value of [[], {cyclic}, {text: 'x'.repeat(33000)}, {value: Infinity},
    {value() {}}, {get x() { throw new Error('getter should not run'); }}, {sparse: Array(2)}]) {
    assert.throws(() => scene.saveCheckpoint(value), TypeError);
  }
  assert.deepEqual(scene.snapshot().checkpoint, {regionId: 'yard'});
  assert.equal(scene.saveCheckpoint(null).checkpoint, null);
});
